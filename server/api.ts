import type { ScanSnapshot } from "../shared/types";
import { scanPorts, type ScanOutcome } from "./scan.ts";

export { errorMessage } from "./scan.ts";

const CACHE_TTL_MS = 2000;

let cached: ScanOutcome | null = null;
let cachedAt = 0;
let inflight: Promise<ScanOutcome> | null = null;

function outcomeFor(appPort: number): Promise<ScanOutcome> {
  const now = Date.now();
  if (cached && now - cachedAt < CACHE_TTL_MS) return Promise.resolve(cached);
  if (inflight) return inflight;
  inflight = scanPorts(appPort)
    .then((outcome) => {
      cached = outcome;
      cachedAt = Date.now();
      return outcome;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export async function getSnapshot(appPort: number): Promise<ScanSnapshot> {
  const outcome = await outcomeFor(appPort);
  if (outcome.error) throw new Error(outcome.error);
  return outcome.snapshot;
}
