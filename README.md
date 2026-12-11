# Port Menu Web

A web version of the Port Menu macOS menu bar app. It finds local dev servers, previews their pages in a card grid, and opens them with the menu's own query string attached.

## Requirements

- macOS, with `lsof` and `ps` available
- Bun 1.4.3 or newer (`bun run build` type checks with `bun check`)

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

## Query and sub-route forwarding

The box above the cards lists what every app receives: the path, the hash route as segments, and each param as a key/value chip. Its `hash`/`history` switch picks how the target URL is built, and the multi-line URL editor above it holds the forwarding template. The editor keeps the path, query, and hash of whatever URL you paste and ignores its origin, so a deployed URL such as `https://api.voischat.cn/vois-app-webview-next/?t=123#/?query=12341234` becomes a template every local port can be opened at.

`hash` mode (the default) swaps only the port and keeps the URL intact, so hash routers and code that reads `location.search` both get their part of a mixed URL: `http://localhost:5173/?t=123#/?query=12341234` opens every app at `http://localhost:3000/?t=123#/?query=12341234`, and a hash sub-route such as `#/subroute/subroute2?tab=2` stays a hash route.

`history` mode is for apps that never read the hash: the hash route moves into the path and both query sets merge into the search string. `http://localhost:5173/?t=123#/devices/fence?hardware-id=441` opens every app at `http://localhost:3000/devices/fence?t=123&hardware-id=441`.

## Browser support

Production builds target Chrome 64+ (ES2018). Browsers without `aspect-ratio` use a padding fallback for previews. Flex `gap` needs Chrome 84+, so older browsers render without those inner gaps. Browsers without ES module support are not supported.

Ports below `1024` and Port Menu's own `5173` are excluded. A loopback-only port is previewed only when the menu is opened from the host machine.
