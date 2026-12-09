export function targetUrl(port: number): string {
  const url = new URL(location.href);
  url.port = String(port);
  url.pathname = "/";
  url.hash = "";
  return url.toString();
}
