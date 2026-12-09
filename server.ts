import { stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { errorMessage, getSnapshot } from "./server/api.ts";

const HOST = "0.0.0.0";
const PORT = 5173;
const DIST = resolve(import.meta.dir, "dist");
const INDEX = resolve(DIST, "index.html");

function text(body: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", ...headers },
  });
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

function insideDist(path: string): boolean {
  return path === DIST || path.startsWith(DIST + sep);
}

const server = Bun.serve({
  hostname: HOST,
  port: PORT,
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/api/ports") {
      if (request.method !== "GET") {
        return text("Method Not Allowed", 405, { allow: "GET", "cache-control": "no-store" });
      }
      try {
        return Response.json(await getSnapshot(PORT), { headers: { "cache-control": "no-store" } });
      } catch (error) {
        return text(`Scan failed: ${errorMessage(error)}`, 500, { "cache-control": "no-store" });
      }
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return text("Method Not Allowed", 405, { allow: "GET, HEAD" });
    }

    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return text("Bad Request", 400);
    }
    if (pathname.includes("\0")) return text("Bad Request", 400);

    const filePath = resolve(DIST, `.${pathname}`);
    if (!insideDist(filePath)) return text("Forbidden", 403);
    if (await isFile(filePath)) return new Response(Bun.file(filePath));
    if (await isFile(INDEX)) return new Response(Bun.file(INDEX));
    return text("Build not found. Run `bun run build` first.", 503);
  },
});

console.log(`Port Menu listening on http://localhost:${server.port}`);
