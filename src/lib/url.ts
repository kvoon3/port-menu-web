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
  url.port = String(port);
  url.pathname = "/";
  url.hash = "";
  url.search = search;
  return url.toString();
}
