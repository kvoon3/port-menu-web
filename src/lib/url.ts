export function forwardedRoute(hash: string): string {
  if (!hash.startsWith("#/")) return "";
  const mark = hash.indexOf("?");
  const route = mark === -1 ? hash.slice(1) : hash.slice(1, mark);
  return route === "/" ? "" : route;
}

export function forwardedQuery(search: string, hash: string): string {
  const mark = hash.indexOf("?");
  if (mark === -1) return search;
  const hashQuery = hash.slice(mark + 1);
  if (!hashQuery) return search;
  if (!search) return `?${hashQuery}`;
  return `${search}${search.endsWith("&") ? "" : "&"}${hashQuery}`;
}

export function targetUrl(port: number): string {
  const url = new URL(location.href);
  const search = forwardedQuery(url.search, url.hash);
  const route = forwardedRoute(url.hash);
  url.port = String(port);
  url.pathname = "/";
  url.search = search;
  url.hash = route;
  return url.toString();
}
