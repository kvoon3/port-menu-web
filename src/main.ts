import type { PortEntry, ScanSnapshot } from "../shared/types";
import { CardView } from "./card";
import { copyText } from "./lib/clipboard";
import { formatDuration } from "./lib/format";
import { forwardedQuery, forwardedRoute } from "./lib/url";
import "./styles.css";

const POLL_SECONDS = 5;
const POLL_MS = POLL_SECONDS * 1000;
const COPY_RESET_MS = 1600;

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
const forwardEl = byId<HTMLElement>("forward");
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

function renderForward(): void {
  const route = forwardedRoute(location.hash);
  const params = forwardedQuery(location.search, location.hash);
  const label = `${route}${params}`;
  if (!label) return;
  forwardEl.hidden = false;
  forwardEl.title = label;
  if (route) {
    forwardRoutePart.hidden = false;
    forwardRouteEl.textContent = route;
  }
  if (params) {
    forwardParamsPart.hidden = false;
    forwardParamsEl.textContent = params;
  }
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
    card.update(entry, now);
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

renderForward();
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
