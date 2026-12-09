import { For, Match, Show, Switch, createSignal, onSettled } from "solid-js";
import type { PageProbe, PortEntry, ScanSnapshot } from "../shared/types";
import { formatDuration, formatUptime } from "./lib/format";
import { forwardedQuery, targetUrl } from "./lib/url";

const POLL_SECONDS = 5;
const POLL_MS = POLL_SECONDS * 1000;
const MENU_LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1)$/.test(location.hostname);
const MENU_QUERY = forwardedQuery(location.search, location.hash);

export default function App() {
  const [snapshot, setSnapshot] = createSignal<ScanSnapshot | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [scanning, setScanning] = createSignal(false);
  const [now, setNow] = createSignal(Date.now());
  const [copiedKey, setCopiedKey] = createSignal<string | null>(null);

  let inflight = false;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  function markCopied(key: string) {
    setCopiedKey(key);
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => setCopiedKey(null), 1600);
  }

  async function copy(text: string, key: string) {
    if (await copyText(text)) markCopied(key);
  }

  async function refresh() {
    if (inflight) return;
    inflight = true;
    setScanning(true);
    try {
      const response = await fetch("/api/ports", { cache: "no-store" });
      if (!response.ok) {
        const detail = (await response.text()).trim();
        throw new Error(detail || `Scan failed with HTTP ${response.status}`);
      }
      setSnapshot((await response.json()) as ScanSnapshot);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      inflight = false;
      setScanning(false);
    }
  }

  onSettled(() => {
    void refresh();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(clock);
      clearInterval(poll);
      clearTimeout(copyTimer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  });

  return (
    <div class="shell">
      <header class="header">
        <div class="brand">
          <GridMark />
          <div>
            <h1>Port Menu</h1>
            <p class="tagline">localhost, organized.</p>
          </div>
        </div>
        <div class="controls">
          <span class="count-pill" title="Live dev servers">
            <span class="pulse" aria-hidden="true" />
            <span class="count">{snapshot()?.ports.length ?? 0}</span>
            <span>live</span>
          </span>
          <button
            type="button"
            class={`refresh${scanning() ? " spinning" : ""}`}
            aria-label="Refresh ports"
            title="Refresh ports"
            onClick={() => void refresh()}
          >
            <RefreshIcon />
          </button>
          <span class="auto-hint">auto {POLL_SECONDS}s</span>
        </div>
      </header>

      <Show when={MENU_QUERY}>
        <div class="forward" title={MENU_QUERY}>
          <span>Forwarding</span>
          <code title={MENU_QUERY}>{MENU_QUERY}</code>
          <span>to every app</span>
        </div>
      </Show>

      <Show when={error() !== null && snapshot() !== null}>
        <div class="poll-error" role="status">
          <span>{error()}</span>
          <button class="btn" type="button" disabled={scanning()} onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      </Show>

      <Show
        when={snapshot()}
        fallback={
          <Show when={error()} fallback={<ScanningState />}>
            {(message) => <ErrorState message={message()} scanning={scanning()} onRetry={() => void refresh()} />}
          </Show>
        }
      >
        {(snap) => (
          <>
            <Show when={snap().ports.length > 0} fallback={<EmptyState />}>
              <main class="grid">
                <For each={snap().ports} keyed={(entry) => entry.port}>
                  {(entry) => (
                    <PortCard
                      entry={entry()}
                      now={now()}
                      copiedKey={copiedKey()}
                      onCopy={(key, text) => void copy(text, key)}
                    />
                  )}
                </For>
              </main>
            </Show>
            <footer class="footer">
              <div class="footer-meta">
                <span>Scanned in {formatDuration(snap().durationMs)}</span>
                <span>refreshes every {POLL_SECONDS}s</span>
              </div>
              <div class="lan-list">
                <For each={snap().lanUrls}>
                  {(url) => (
                    <button
                      type="button"
                      class={`lan-url${copiedKey() === `lan:${url}` ? " copied" : ""}`}
                      title={copiedKey() === `lan:${url}` ? url : `Copy ${url}`}
                      onClick={() => void copy(url, `lan:${url}`)}
                    >
                      {copiedKey() === `lan:${url}` ? "Copied" : url}
                    </button>
                  )}
                </For>
              </div>
            </footer>
          </>
        )}
      </Show>
    </div>
  );
}

function PortCard(props: {
  entry: PortEntry;
  now: number;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
}) {
  const url = targetUrl(props.entry.port);
  const page = (): PageProbe | null => props.entry.page;
  const reachable = () => props.entry.bind === "lan" || MENU_LOOPBACK;
  const embeddable = () => reachable() && page()?.kind === "html";
  const copyKey = () => `port:${props.entry.port}`;

  return (
    <article class="card">
      <div class="preview">
        <Switch
          fallback={
            <div class="preview-note striped">
              <strong class="preview-port">:{props.entry.port}</strong>
              <span>No web page</span>
              <span class="preview-sub">
                {page() === null ? "No HTTP response" : (page()?.contentType ?? "No content type")}
              </span>
            </div>
          }
        >
          <Match when={embeddable()}>
            <iframe
              src={url}
              title={`${props.entry.project} on port ${props.entry.port}`}
              loading="lazy"
              tabindex="-1"
            />
          </Match>
          <Match when={page()?.kind === "html"}>
            <div class="preview-note">
              <strong>Bound to localhost</strong>
              <span>Open this port from the host machine.</span>
            </div>
          </Match>
        </Switch>

        <Show when={reachable()}>
          <a
            class="preview-open"
            href={url}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${props.entry.project} on port ${props.entry.port}`}
          >
            <span class="open-pill">
              Open :{props.entry.port}
              <ArrowIcon />
            </span>
          </a>
        </Show>

        <div class="preview-chips">
          <span class="chip">{props.entry.bind === "lan" ? "LAN" : "loopback"}</span>
          <Show when={page()}>
            {(probe) => (
              <Show when={probe().kind === "html"}>
                <span class="chip status">{probe().status}</span>
              </Show>
            )}
          </Show>
        </div>
      </div>

      <div class="card-info">
        <div class="project-row">
          <span class="live-dot" aria-hidden="true" />
          <span class="project" title={props.entry.project}>
            {props.entry.project}
          </span>
          <Show when={reachable()}>
            <button
              type="button"
              class="copy"
              aria-label={`Copy URL for ${props.entry.project}`}
              title="Copy URL"
              onClick={() => props.onCopy(copyKey(), url)}
            >
              <CopyIcon />
              <Show when={props.copiedKey === copyKey()}>
                <span class="copy-toast">Copied</span>
              </Show>
            </button>
          </Show>
        </div>
        <div class="meta-row">
          <Show when={props.entry.branch}>
            {(branch) => (
              <span class="branch">
                <BranchIcon />
                <span class="branch-name">{branch()}</span>
              </span>
            )}
          </Show>
          <span class="port">:{props.entry.port}</span>
          <Show when={props.entry.startedAt}>
            {(startedAt) => <span class="uptime">{formatUptime(startedAt(), props.now)}</span>}
          </Show>
          <span class="process">{props.entry.process}</span>
        </div>
      </div>
    </article>
  );
}

function ScanningState() {
  return (
    <div class="state" role="status">
      <div class="scan-line" />
      <h2>Scanning local ports</h2>
      <p>Looking for listeners on this machine.</p>
    </div>
  );
}

function ErrorState(props: { message: string; scanning: boolean; onRetry: () => void }) {
  return (
    <div class="state" role="alert">
      <h2>Scan failed</h2>
      <p class="state-detail">{props.message}</p>
      <button class="btn" type="button" disabled={props.scanning} onClick={props.onRetry}>
        {props.scanning ? "Retrying…" : "Retry"}
      </button>
    </div>
  );
}

function EmptyState() {
  return (
    <div class="state">
      <h2>No dev servers listening</h2>
      <p>Start one and it will show up within {POLL_SECONDS} seconds.</p>
    </div>
  );
}

function GridMark() {
  return (
    <svg class="mark" width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#121317" stroke="#23262d" />
      <rect x="7" y="7" width="7" height="7" rx="1.5" fill="#c8f560" />
      <rect x="18" y="7" width="7" height="7" rx="1.5" fill="#5d6470" />
      <rect x="7" y="18" width="7" height="7" rx="1.5" fill="#5d6470" />
      <rect x="18" y="18" width="7" height="7" rx="1.5" fill="#5d6470" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

function BranchIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="8" r="2.5" />
      <path d="M6 8.5v7" />
      <path d="M18 10.5c0 3.5-3.5 5-6 5" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h7" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M7 17 17 7" />
      <path d="M8 7h9v9" />
    </svg>
  );
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "-9999px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}
