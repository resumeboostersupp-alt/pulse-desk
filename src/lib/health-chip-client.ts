// The header's one health read (pipeline3): the health pill and the feed chip both read /api/health?chip=1 (the
// plain answer plus the feeds block, shared per server for a minute), and the browser asks it once a minute at most
// for both: the two chips, and the same chips mounted again after moving to another tab, share one request. The full
// answer (?detail=1) is read by Data status only.
export const CHIP_URL = "/api/health?chip=1";
export const SHARE_MS = 60_000;

export type ChipRead = { status: number | null; body: unknown };
let last: { at: number; p: Promise<ChipRead> } | null = null;

export function readHealthChip(now: number = Date.now(), get: typeof fetch = fetch): Promise<ChipRead> {
  if (last && now - last.at >= 0 && now - last.at < SHARE_MS) return last.p;
  const p = get(CHIP_URL, { cache: "no-store" })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))
    .catch(() => ({ status: null, body: null }));
  last = { at: now, p };
  return p;
}
