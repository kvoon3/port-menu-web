# Port Menu

A web version of the Port Menu macOS menu bar app. It finds local dev servers, previews their pages in a card grid, and opens them with the menu's own query string attached.

## Requirements

- macOS, with `lsof` and `ps` available
- Bun 1.4 or newer

Project names come from git roots when available; git is optional.

## Run

```bash
bun install
bun run dev
```

Vite prints a LAN URL, for example `http://192.168.0.8:5173`. On the host, `http://localhost:5173` works too. The server binds `0.0.0.0`.

Production:

```bash
bun run build
bun run start
```

Both modes serve on port `5173`.

## Query forwarding

Open `http://localhost:5173/?token=abc&x=1` and every app you open or preview from the menu receives `?token=abc&x=1`. A banner shows the forwarded query. Hash routers work too. `http://localhost:5173/#/route?b=2` forwards `?b=2`. If the URL has both a query string and a hash query, the menu joins them with `&`, so `?a=1#/route?b=2` forwards `?a=1&b=2`.

Ports below `1024` and Port Menu's own `5173` are excluded. A loopback-only port is previewed only when the menu is opened from the host machine.
