import type { PageProbe, PortEntry } from "../shared/types";
import { copyText } from "./lib/clipboard";
import { formatUptime } from "./lib/format";
import { targetUrl, type ForwardMode } from "./lib/url";

const MENU_LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1)$/.test(location.hostname);
const COPY_RESET_MS = 1600;

function templateContent(id: string): DocumentFragment {
  const source = document.getElementById(id);
  if (!(source instanceof HTMLTemplateElement)) throw new Error(`Missing #${id}`);
  return source.content.cloneNode(true) as DocumentFragment;
}

function query<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element as T;
}

export class CardView {
  readonly el: HTMLElement;
  private readonly frame: HTMLIFrameElement;
  private readonly note: HTMLElement;
  private readonly noteTitle: HTMLElement;
  private readonly noteLine: HTMLElement;
  private readonly noteSub: HTMLElement;
  private readonly open: HTMLAnchorElement;
  private readonly openLabel: HTMLElement;
  private readonly bindChip: HTMLElement;
  private readonly statusChip: HTMLElement;
  private readonly projectEl: HTMLElement;
  private readonly metaRow: HTMLElement;
  private readonly portEl: HTMLElement;
  private readonly processEl: HTMLElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly copyToast: HTMLElement;

  private branchEl: HTMLElement | null = null;
  private branchNameEl: HTMLElement | null = null;
  private uptimeEl: HTMLElement | null = null;
  private entry: PortEntry | null = null;
  private mode: ForwardMode = "hash";
  private copyTimer: number | undefined;

  constructor() {
    const card = templateContent("card-template").firstElementChild;
    if (!(card instanceof HTMLElement)) throw new Error("Missing card template content");
    this.el = card;

    this.frame = query<HTMLIFrameElement>(card, "iframe");
    this.note = query<HTMLElement>(card, ".preview-note");
    this.noteTitle = query<HTMLElement>(this.note, "strong");
    this.noteLine = query<HTMLElement>(this.note, ".preview-line");
    this.noteSub = query<HTMLElement>(this.note, ".preview-sub");
    this.open = query<HTMLAnchorElement>(card, ".preview-open");
    this.openLabel = query<HTMLElement>(this.open, ".open-label");
    this.bindChip = query<HTMLElement>(card, ".card-bind");
    this.statusChip = query<HTMLElement>(card, ".card-status");
    this.projectEl = query<HTMLElement>(card, ".project");
    this.metaRow = query<HTMLElement>(card, ".meta-row");
    this.portEl = query<HTMLElement>(card, ".port");
    this.processEl = query<HTMLElement>(card, ".process");
    this.copyBtn = query<HTMLButtonElement>(card, ".copy");
    this.copyToast = query<HTMLElement>(card, ".copy-toast");

    this.copyBtn.addEventListener("click", () => void this.copy());
    this.open.addEventListener("click", (event) => this.activate(event));
  }

  update(entry: PortEntry, now: number, mode: ForwardMode): void {
    this.entry = entry;
    this.mode = mode;
    const page = entry.page;
    const reachable = entry.bind === "lan" || MENU_LOOPBACK;
    const embeddable = reachable && page?.kind === "html";
    const url = targetUrl(entry.port, mode);

    this.projectEl.textContent = entry.project;
    this.projectEl.title = entry.project;
    this.portEl.textContent = `:${entry.port}`;
    this.processEl.textContent = entry.process;
    this.bindChip.textContent = entry.bind === "lan" ? "LAN" : "loopback";

    if (entry.branch) this.showBranch(entry.branch);
    else this.hideBranch();
    this.updateUptime(now);

    this.frame.title = `${entry.project} on port ${entry.port}`;
    if (embeddable) {
      if (this.frame.getAttribute("src") !== url) this.frame.src = url;
      this.frame.hidden = false;
      this.note.hidden = true;
    } else {
      this.frame.hidden = true;
      this.frame.removeAttribute("src");
      this.showNote(entry, page);
    }

    this.open.hidden = !reachable;
    if (reachable) {
      this.open.href = url;
      this.open.setAttribute("aria-label", `Open ${entry.project} on port ${entry.port}`);
      this.openLabel.textContent = `Open :${entry.port}`;
    } else {
      this.open.removeAttribute("href");
    }

    this.copyBtn.hidden = !reachable;
    if (reachable) this.copyBtn.setAttribute("aria-label", `Copy URL for ${entry.project}`);

    if (page && page.kind === "html") {
      this.statusChip.hidden = false;
      this.statusChip.textContent = String(page.status);
    } else {
      this.statusChip.hidden = true;
      this.statusChip.textContent = "";
    }
  }

  tick(now: number): void {
    this.updateUptime(now);
  }

  destroy(): void {
    window.clearTimeout(this.copyTimer);
  }

  private showNote(entry: PortEntry, page: PageProbe | null): void {
    this.note.hidden = false;
    if (page?.kind === "html") {
      this.note.classList.remove("striped");
      this.noteTitle.classList.remove("preview-port");
      this.noteTitle.textContent = "Bound to localhost";
      this.noteLine.textContent = "Open this port from the host machine.";
      this.noteSub.hidden = true;
      this.noteSub.textContent = "";
      return;
    }
    this.note.classList.add("striped");
    this.noteTitle.classList.add("preview-port");
    this.noteTitle.textContent = `:${entry.port}`;
    this.noteLine.textContent = "No web page";
    this.noteSub.hidden = false;
    this.noteSub.textContent = page === null ? "No HTTP response" : (page.contentType ?? "No content type");
  }

  private showBranch(name: string): void {
    if (!this.branchEl) {
      const branch = templateContent("branch-template").firstElementChild;
      if (!(branch instanceof HTMLElement)) throw new Error("Missing branch template content");
      this.branchEl = branch;
      this.branchNameEl = query<HTMLElement>(branch, ".branch-name");
      this.metaRow.insertBefore(branch, this.portEl);
    }
    if (this.branchNameEl) this.branchNameEl.textContent = name;
  }

  private hideBranch(): void {
    if (!this.branchEl) return;
    this.branchEl.remove();
    this.branchEl = null;
    this.branchNameEl = null;
  }

  private updateUptime(now: number): void {
    const startedAt = this.entry?.startedAt ?? null;
    if (startedAt === null) {
      if (this.uptimeEl) {
        this.uptimeEl.remove();
        this.uptimeEl = null;
      }
      return;
    }
    if (!this.uptimeEl) {
      const element = document.createElement("span");
      element.className = "uptime";
      this.metaRow.insertBefore(element, this.processEl);
      this.uptimeEl = element;
    }
    this.uptimeEl.textContent = formatUptime(startedAt, now);
  }

  private activate(event: MouseEvent): void {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const href = this.open.href;
    if (!href) return;
    event.preventDefault();
    if (!window.open(href, "_blank")) window.location.assign(href);
  }

  private async copy(): Promise<void> {
    if (!this.entry) return;
    if (await copyText(targetUrl(this.entry.port, this.mode))) this.markCopied();
  }

  private markCopied(): void {
    this.copyToast.hidden = false;
    window.clearTimeout(this.copyTimer);
    this.copyTimer = window.setTimeout(() => {
      this.copyToast.hidden = true;
    }, COPY_RESET_MS);
  }
}
