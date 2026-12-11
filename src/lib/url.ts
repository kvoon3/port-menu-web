export type ForwardMode = "hash" | "history";

function hashQuery(hash: string): string {
  const mark = hash.indexOf("?");
  return mark === -1 ? "" : hash.slice(mark + 1);
}

export function forwardedRoute(hash: string): string {
  if (!hash.startsWith("#/")) return "";
  const mark = hash.indexOf("?");
  const route = mark === -1 ? hash.slice(1) : hash.slice(1, mark);
  return route === "/" ? "" : route;
}

export function forwardedQuery(search: string, hash: string): string {
  const query = hashQuery(hash);
  if (!query) return search;
  if (!search) return `?${query}`;
  return `${search}${search.endsWith("&") ? "" : "&"}${query}`;
}

/** History-router path: the menu's base path plus the hash route. */
export function targetPath(pathname: string, route: string): string {
  const base = pathname === "" ? "/" : pathname;
  if (route === "") return base;
  if (base === "/") return route;
  return `${base.replace(/\/+$/, "")}${route}`;
}

/**
 * Target URL for one port. "hash" swaps the port and keeps path, query and
 * hash untouched, so whichever router the app uses reads its own part.
 * "history" folds the hash route into the path and both query sets into the
 * search string, for apps that never read the hash.
 */
export function targetUrl(port: number, mode: ForwardMode): string {
  const url = new URL(location.href);
  url.port = String(port);
  if (mode === "hash") return url.toString();
  url.pathname = targetPath(url.pathname, forwardedRoute(url.hash));
  url.search = forwardedQuery(url.search, url.hash);
  url.hash = "";
  return url.toString();
}
