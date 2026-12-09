export type BindScope = "lan" | "loopback";
export type PageKind = "html" | "other";

export interface PageProbe {
  status: number;
  contentType: string | null;
  kind: PageKind;
}

export interface PortEntry {
  port: number;
  process: string;
  project: string;
  branch: string | null;
  bind: BindScope;
  startedAt: number | null;
  page: PageProbe | null;
}

export interface ScanSnapshot {
  scannedAt: number;
  durationMs: number;
  ports: PortEntry[];
  lanUrls: string[];
}
