import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { hostname, networkInterfaces } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import type { BindScope, PageProbe, PortEntry, ScanSnapshot } from "../shared/types";

const runFile = promisify(execFile);
const MAX_BUFFER = 2 * 1024 * 1024;
const LSOF_TIMEOUT = 5000;
const PS_TIMEOUT = 5000;
const GIT_TIMEOUT = 3000;
const PROBE_TIMEOUT = 1200;

const DEV_RUNTIMES =
  /^(node|bun|deno|python[\d.]*|ruby|go|java|php|uvicorn|gunicorn|puma|air|mix|elixir|erl|beam\.smp|reflex|cargo|swift|dotnet)$/i;
const SKIP_CWD_NAMES = new Set(["_build", "build", "tmp", "dist", "deps"]);

interface Listener {
  port: number;
  pid: number;
  process: string;
  bind: BindScope;
}

export interface ScanOutcome {
  snapshot: ScanSnapshot;
  error: string | null;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function exec(file: string, args: string[], timeout: number): Promise<string> {
  const { stdout } = await runFile(file, args, {
    timeout,
    maxBuffer: MAX_BUFFER,
    encoding: "utf8",
  });
  return String(stdout);
}

async function execLsof(args: string[], timeout = LSOF_TIMEOUT): Promise<string> {
  try {
    return await exec("/usr/sbin/lsof", args, timeout);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return exec("lsof", args, timeout);
    }
    throw error;
  }
}

async function listListeners(appPort: number): Promise<{ listeners: Listener[]; error: string | null }> {
  const uid = typeof process.getuid === "function" ? String(process.getuid()) : null;
  const args = ["-nP", "-a", "-iTCP", "-sTCP:LISTEN"];
  if (uid) args.push("-u", uid);

  let stdout: string;
  try {
    stdout = await execLsof(args);
  } catch (error) {
    const failure = error as { code?: number | string; stdout?: string | Buffer; stderr?: string | Buffer };
    if (failure.code === 1 && !String(failure.stdout ?? "").trim()) {
      return { listeners: [], error: null };
    }
    const detail = String(failure.stderr ?? "").trim() || errorMessage(error);
    return { listeners: [], error: `lsof failed: ${detail}` };
  }

  const byPort = new Map<number, Listener>();
  for (const line of stdout.split("\n")) {
    const tokens = line.trim().split(/\s+/);
    if (tokens.length < 2 || tokens[tokens.length - 1] !== "(LISTEN)") continue;

    // lsof's NAME column comes right before the "(LISTEN)" state token.
    const parsed = parseListenName(tokens[tokens.length - 2]);
    if (!parsed || parsed.port < 1024 || parsed.port === appPort) continue;

    const pid = Number(tokens[1]);
    if (!Number.isInteger(pid) || pid <= 0) continue;

    const bind: BindScope = isLoopbackHost(parsed.host) ? "loopback" : "lan";
    const existing = byPort.get(parsed.port);
    if (existing) {
      if (bind === "lan") existing.bind = "lan";
    } else {
      byPort.set(parsed.port, { port: parsed.port, pid, process: decodeLsofCommand(tokens[0]), bind });
    }
  }
  return { listeners: [...byPort.values()], error: null };
}

function parseListenName(name: string): { host: string; port: number } | null {
  const match = /^(.*):(\d+)$/.exec(name);
  if (!match) return null;
  const port = Number(match[2]);
  if (!Number.isInteger(port)) return null;
  let host = match[1];
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  return { host, port };
}

function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host === "::1" || host.startsWith("127.");
}

function decodeLsofCommand(command: string): string {
  return command.replace(/\\x([0-9a-fA-F]{2})/g, (match: string, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

async function readCwds(pids: number[]): Promise<Map<number, string>> {
  const cwds = new Map<number, string>();
  if (pids.length === 0) return cwds;
  try {
    const stdout = await execLsof(["-a", "-p", pids.join(","), "-d", "cwd", "-Fn"]);
    let current: number | null = null;
    for (const line of stdout.split("\n")) {
      if (line.startsWith("p")) {
        const pid = Number(line.slice(1));
        current = Number.isInteger(pid) ? pid : null;
      } else if (line.startsWith("n") && current !== null) {
        cwds.set(current, line.slice(1));
        current = null;
      }
    }
  } catch {
    return cwds;
  }
  return cwds;
}

async function readElapsed(pids: number[]): Promise<Map<number, number>> {
  const elapsed = new Map<number, number>();
  if (pids.length === 0) return elapsed;
  try {
    const stdout = await exec("/bin/ps", ["-p", pids.join(","), "-o", "pid=,etime="], PS_TIMEOUT);
    for (const line of stdout.split("\n")) {
      const match = /^\s*(\d+)\s+(\S+)\s*$/.exec(line);
      if (!match) continue;
      const millis = parseEtime(match[2]);
      if (millis !== null) elapsed.set(Number(match[1]), millis);
    }
  } catch {
    return elapsed;
  }
  return elapsed;
}

export function parseEtime(value: string): number | null {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(value.trim());
  if (!match) return null;
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3]);
  const seconds = Number(match[4]);
  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

function findGitRoot(start: string): string | null {
  let dir = start;
  for (;;) {
    if (existsSync(join(dir, ".git"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

async function readBranch(root: string, cache: Map<string, Promise<string | null>>): Promise<string | null> {
  const cached = cache.get(root);
  if (cached) return cached;
  const pending = (async () => {
    try {
      const stdout = await exec("git", ["-C", root, "rev-parse", "--abbrev-ref", "HEAD"], GIT_TIMEOUT);
      const branch = stdout.trim();
      return branch && branch !== "HEAD" ? branch : null;
    } catch {
      return null;
    }
  })();
  cache.set(root, pending);
  return pending;
}

function isDockerProcess(name: string): boolean {
  return /docker|com\.dock|vpnkit/i.test(name);
}

function cwdProjectName(cwd: string | null): string | null {
  if (!cwd) return null;
  const name = basename(cwd);
  if (!name || name === "/" || name.startsWith(".") || SKIP_CWD_NAMES.has(name)) return null;
  return name;
}

async function probePage(port: number): Promise<PageProbe | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`, {
      redirect: "manual",
      signal: AbortSignal.timeout(PROBE_TIMEOUT),
    });
    const contentType = response.headers.get("content-type");
    const kind = contentType?.toLowerCase().includes("text/html") ? "html" : "other";
    await response.body?.cancel().catch(() => {});
    return { status: response.status, contentType, kind };
  } catch {
    return null;
  }
}

export function lanUrls(appPort: number): string[] {
  const urls = new Set<string>();
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    if (!/^(en|eth|wlan|wlp)/.test(name)) continue;
    for (const address of addresses ?? []) {
      if (address.family === "IPv4" && !address.internal) {
        urls.add(`http://${address.address}:${appPort}`);
      }
    }
  }
  const host = hostname();
  urls.add(`http://${host.toLowerCase().endsWith(".local") ? host : `${host}.local`}:${appPort}`);
  return [...urls];
}

export async function scanPorts(appPort: number): Promise<ScanOutcome> {
  const startedAt = Date.now();
  const { listeners, error } = await listListeners(appPort);
  const pids = [...new Set(listeners.map((listener) => listener.pid))];
  const [cwds, elapsed] = await Promise.all([readCwds(pids), readElapsed(pids)]);
  const branches = new Map<string, Promise<string | null>>();
  const now = Date.now();

  const ports = (
    await Promise.all(
      listeners.map(async (listener): Promise<PortEntry | null> => {
        const cwd = cwds.get(listener.pid) ?? null;
        const root = cwd ? findGitRoot(cwd) : null;
        const docker = isDockerProcess(listener.process);
        if (!root && !docker && !DEV_RUNTIMES.test(listener.process)) return null;

        const project = root ? basename(root) : docker ? "Docker" : (cwdProjectName(cwd) ?? listener.process);
        const elapsedMs = elapsed.get(listener.pid);
        const [branch, page] = await Promise.all([
          root ? readBranch(root, branches) : Promise.resolve(null),
          probePage(listener.port),
        ]);
        return {
          port: listener.port,
          process: listener.process,
          project,
          branch,
          bind: listener.bind,
          startedAt: elapsedMs === undefined ? null : now - elapsedMs,
          page,
        };
      }),
    )
  )
    .filter((entry): entry is PortEntry => entry !== null)
    .sort((a, b) => a.port - b.port);

  return {
    snapshot: {
      scannedAt: Date.now(),
      durationMs: Date.now() - startedAt,
      ports,
      lanUrls: lanUrls(appPort),
    },
    error,
  };
}
