import solid from "@solidjs/vite-plugin";
import { defineConfig, type Connect, type Plugin } from "vite";
import { errorMessage, getSnapshot } from "./server/api.ts";

export function portMenuApi(port: number): Plugin {
  const handler: Connect.NextHandleFunction = async (request, response, next) => {
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    if (pathname !== "/api/ports") {
      next();
      return;
    }

    response.setHeader("cache-control", "no-store");
    if (request.method !== "GET") {
      response.statusCode = 405;
      response.setHeader("allow", "GET");
      response.setHeader("content-type", "text/plain; charset=utf-8");
      response.end("Method Not Allowed");
      return;
    }

    try {
      const snapshot = await getSnapshot(port);
      response.statusCode = 200;
      response.setHeader("content-type", "application/json; charset=utf-8");
      response.end(JSON.stringify(snapshot));
    } catch (error) {
      response.statusCode = 500;
      response.setHeader("content-type", "text/plain; charset=utf-8");
      response.end(`Scan failed: ${errorMessage(error)}`);
    }
  };

  return {
    name: "port-menu-api",
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [...solid(), portMenuApi(5173)],
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
});
