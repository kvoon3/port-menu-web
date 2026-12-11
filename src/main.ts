import type { PortEntry, ScanSnapshot } from "../shared/types";
import { CardView } from "./card";
import { copyText } from "./lib/clipboard";
import { formatDuration } from "./lib/format";
import { forwardedQuery, forwardedRoute, targetPath, type ForwardMode } from "./lib/url";
import "./styles.css";

const POLL_SECONDS = 5;
const POLL_MS = POLL_SECONDS * 1000;
const COPY_RESET_MS = 1600;
const FORWARD_MODE_KEY = "port-menu:forward-mode";

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

function template(id: string): HTMLTemplateElement {
  return byId<HTMLTemplateElement>(id);
}

function clearChildren(element: Element): void {
  while (element.firstChild) element.removeChild(element.firstChild);
}

const countEl = byId<HTMLElement>("live-count");
const refreshBtn = byId<HTMLButtonElement>("refresh");
const urlForm = byId<HTMLFormElement>("url-editor");
const urlInput = byId<HTMLTextAreaElement>("url-input");
const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".mode-btn"));
const forwardEl = byId<HTMLElement>("forward");
const forwardPathPart = byId<HTMLElement>("forward-path-part");
const forwardPathEl = byId<HTMLElement>("forward-path");
const forwardRoutePart = byId<HTMLElement>("forward-route-part");
const forwardRouteEl = byId<HTMLElement>("forward-route");
const forwardParamsPart = byId<HTMLElement>("forward-params-part");
const forwardParamsEl = byId<HTMLElement>("forward-params");
const pollErrorEl = byId<HTMLElement>("poll-error");
const pollErrorText = byId<HTMLElement>("poll-error-text");
const pollRetryBtn = byId<HTMLButtonElement>("poll-retry");
const stateEl = byId<HTMLElement>("state");
const gridEl = byId<HTMLElement>("grid");
const footerEl = byId<HTMLElement>("footer");
const scanDurationEl = byId<HTMLElement>("scan-duration");
const lanListEl = byId<HTMLElement>("lan-list");

let snapshot: ScanSnapshot | null = null;
let error: string | null = null;
let scanning = false;
let inflight = false;

const cards = new Map<number, CardView>();
const lanButtons = new Map<string, HTMLButtonElement>();
let copiedLan: string | null = null;
let lanTimer: number | undefined;

function readForwardMode(): ForwardMode {
  try {
    return localStorage.getItem(FORWARD_MODE_KEY) === "history" ? "history" : "hash";
  } catch {
    return "hash";
  }
}

let forwardMode: ForwardMode = readForwardMode();

function syncForwardMode(): void {
  for (const button of modeButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === forwardMode));
  }
}

function setForwardMode(mode: ForwardMode): void {
  if (forwardMode === mode) return;
  forwardMode = mode;
  try {
    localStorage.setItem(FORWARD_MODE_KEY, mode);
  } catch {
    // Storage is optional; the mode still applies to this page.
  }
  syncForwardMode();
  renderForward();
  render();
}

function renderForward(): void {
  const route = forwardedRoute(location.hash);
  const params = forwardedQuery(location.search, location.hash);
  const path = forwardMode === "history" ? targetPath(location.pathname, route) : location.pathname;
  const showPath = path !== "/";
  const showRoute = forwardMode === "hash" && route !== "";
  forwardEl.hidden = !showPath && !showRoute && params === "";
  forwardEl.title = `${showPath ? path : ""}${showRoute ? route : ""}${params}`;
  forwardPathPart.hidden = !showPath;
  forwardRoutePart.hidden = !showRoute;
  forwardParamsPart.hidden = params === "";
  renderSegments(forwardPathEl, showPath ? path : "", "path-seg");
  renderSegments(forwardRouteEl, showRoute ? route : "", "route-seg");
  renderParamParts(params);
}

function renderSegments(element: Element, value: string, className: string): void {
  clearChildren(element);
  if (value === "") return;
  const parts = value.split("/");
  for (let i = 1; i < parts.length; i++) {
    element.appendChild(part(className, parts[i] === "" ? "/" : `/${parts[i]}`));
  }
}

function renderParamParts(params: string): void {
  clearChildren(forwardParamsEl);
  if (params === "") return;
  const body = params.startsWith("?") ? params.slice(1) : params;
  for (const pair of body.split("&")) {
    if (pair === "") continue;
    const eq = pair.indexOf("=");
    const chip = document.createElement("span");
    chip.className = "param";
    chip.appendChild(part("param-key", eq === -1 ? pair : pair.slice(0, eq)));
    if (eq !== -1) {
      chip.appendChild(part("param-eq", "="));
      chip.appendChild(part("param-value", pair.slice(eq + 1)));
    }
    forwardParamsEl.appendChild(chip);
  }
}

function part(className: string, text: string): HTMLSpanElement {
  const element = document.createElement("span");
  element.className = className;
  element.textContent = text;
  return element;
}

function setUrlInvalid(invalid: boolean): void {
  urlForm.classList.toggle("invalid", invalid);
  if (invalid) urlInput.setAttribute("aria-invalid", "true");
  else urlInput.removeAttribute("aria-invalid");
}

function resizeUrlInput(): void {
  urlInput.style.height = "auto";
  urlInput.style.height = `${urlInput.scrollHeight}px`;
}

function syncUrlEditor(): void {
  urlInput.value = location.href;
  setUrlInvalid(false);
  resizeUrlInput();
}

function applyUrl(): void {
  const raw = urlInput.value.trim();
  const eligible =
    raw.startsWith("/") || raw.startsWith("#") || raw.startsWith("?") || /^https?:\/\//i.test(raw);
  let next: URL | null = null;
  if (eligible) {
    try {
      next = new URL(raw, location.href);
    } catch {
      next = null;
    }
  }
  if (next === null) {
    setUrlInvalid(true);
    urlInput.focus();
    return;
  }
  // The editor sets the forwarding template, so a pasted URL from any origin
  // contributes its path, query and hash; the origin itself is ignored.
  history.replaceState(null, "", `${next.pathname}${next.search}${next.hash}`);
  syncUrlEditor();
  renderForward();
  render();
}

function handleUrlChange(): void {
  syncUrlEditor();
  renderForward();
  render();
}

function render(): void {
  countEl.textContent = String(snapshot ? snapshot.ports.length : 0);
  refreshBtn.classList.toggle("spinning", scanning);

  const showPollError = error !== null && snapshot !== null;
  pollErrorEl.hidden = !showPollError;
  if (showPollError) pollErrorText.textContent = error ?? "";
  pollRetryBtn.disabled = scanning;

  if (snapshot === null) {
    gridEl.hidden = true;
    footerEl.hidden = true;
    renderState(error !== null ? "error" : "scanning");
    return;
  }

  footerEl.hidden = false;
  scanDurationEl.textContent = `Scanned in ${formatDuration(snapshot.durationMs)}`;
  renderLanList(snapshot.lanUrls);

  if (snapshot.ports.length === 0) {
    gridEl.hidden = true;
    renderState("empty");
    return;
  }

  stateEl.hidden = true;
  clearChildren(stateEl);
  gridEl.hidden = false;
  syncCards(snapshot.ports);
}

function renderState(kind: "scanning" | "error" | "empty"): void {
  stateEl.hidden = false;
  const id = kind === "scanning" ? "scanning-template" : kind === "error" ? "error-template" : "empty-template";
  const fragment = template(id).content.cloneNode(true) as DocumentFragment;
  if (kind === "error") {
    const detail = fragment.querySelector(".state-detail");
    if (detail) detail.textContent = error ?? "";
    const retry = fragment.querySelector("button");
    if (retry) {
      const button = retry as HTMLButtonElement;
      button.disabled = scanning;
      button.textContent = scanning ? "Retrying…" : "Retry";
      button.addEventListener("click", () => void refresh());
    }
  }
  clearChildren(stateEl);
  stateEl.appendChild(fragment);
}

function syncCards(entries: PortEntry[]): void {
  const now = Date.now();
  const wanted = new Set(entries.map((entry) => entry.port));

  for (const [port, card] of cards) {
    if (wanted.has(port)) continue;
    card.destroy();
    card.el.remove();
    cards.delete(port);
  }

  let cursor = 0;
  for (const entry of entries) {
    let card = cards.get(entry.port);
    if (!card) {
      card = new CardView();
      cards.set(entry.port, card);
    }
    card.update(entry, now, forwardMode);
    const child = gridEl.children[cursor] ?? null;
    if (child !== card.el) gridEl.insertBefore(card.el, child);
    cursor++;
  }
}

function tick(): void {
  const now = Date.now();
  for (const card of cards.values()) card.tick(now);
}

function renderLanList(urls: string[]): void {
  const wanted = new Set(urls);
  for (const [url, button] of lanButtons) {
    if (wanted.has(url)) continue;
    button.remove();
    lanButtons.delete(url);
  }

  let cursor = 0;
  for (const url of urls) {
    let button = lanButtons.get(url);
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "lan-url";
      button.addEventListener("click", () => void copyLan(url));
      lanButtons.set(url, button);
    }
    const child = lanListEl.children[cursor] ?? null;
    if (child !== button) lanListEl.insertBefore(button, child);
    cursor++;
  }
  applyLanCopied();
}

function applyLanCopied(): void {
  for (const [url, button] of lanButtons) {
    const copied = url === copiedLan;
    button.textContent = copied ? "Copied" : url;
    button.classList.toggle("copied", copied);
    button.title = copied ? url : `Copy ${url}`;
  }
}

async function copyLan(url: string): Promise<void> {
  if (!(await copyText(url))) return;
  copiedLan = url;
  applyLanCopied();
  window.clearTimeout(lanTimer);
  lanTimer = window.setTimeout(() => {
    copiedLan = null;
    applyLanCopied();
  }, COPY_RESET_MS);
}

async function refresh(): Promise<void> {
  if (inflight) return;
  inflight = true;
  scanning = true;
  render();
  try {
    const response = await fetch("/api/ports", { cache: "no-store" });
    if (!response.ok) {
      const detail = (await response.text()).trim();
      throw new Error(detail || `Scan failed with HTTP ${response.status}`);
    }
    snapshot = (await response.json()) as ScanSnapshot;
    error = null;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  } finally {
    inflight = false;
    scanning = false;
    render();
  }
}

syncForwardMode();
syncUrlEditor();
renderForward();
urlForm.addEventListener("submit", (event) => {
  event.preventDefault();
  applyUrl();
});
urlInput.addEventListener("input", () => {
  setUrlInvalid(false);
  resizeUrlInput();
});
urlInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    applyUrl();
  }
});
for (const button of modeButtons) {
  button.addEventListener("click", () => {
    setForwardMode(button.dataset.mode === "history" ? "history" : "hash");
  });
}
window.addEventListener("hashchange", handleUrlChange);
window.addEventListener("popstate", handleUrlChange);
window.addEventListener("resize", resizeUrlInput);
refreshBtn.addEventListener("click", () => void refresh());
pollRetryBtn.addEventListener("click", () => void refresh());
void refresh();

window.setInterval(tick, 1000);
window.setInterval(() => {
  if (document.visibilityState === "visible") void refresh();
}, POLL_MS);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void refresh();
});
