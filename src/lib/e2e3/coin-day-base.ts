// e2e3 (owner yes 2026-12-25, item G: one coin day-change basis, the last 24 hours). Pure.
// Kraken's ticker gives a coin's last trade and its open at 00:00 UTC, never the price 24 hours before, and the board
// asks Kraken nothing else. So the board keeps its own samples of each Kraken coin's price (one per half hour, the last
// 26 hours) and measures the day's change from the sample nearest to 24 hours before. Until one is within 45 minutes
// of that time (the first day after a deploy, or a gap), the row keeps Kraken's own figure and says it is since 00:00 UTC.

/** id -> [time ms, price][], oldest first, at most one per half-hour bucket. */
export type DaySamples = Record<string, Array<[number, number]>>;

export const SAMPLE_BUCKET_MS = 30 * 60_000;
export const SAMPLE_KEEP_MS = 26 * 3600_000;
export const BASE_SLACK_MS = 45 * 60_000;
const DAY_MS = 24 * 3600_000;

const ok = (t: unknown, p: unknown): boolean => typeof t === "number" && Number.isFinite(t) && typeof p === "number" && Number.isFinite(p) && p > 0;

/** Adds samples (one per bucket: the first kept), drops those older than SAMPLE_KEEP_MS or in the future. */
export function addSamples(held: DaySamples, add: Iterable<readonly [string, number, number]>, now: number): DaySamples {
  const out: DaySamples = {};
  const put = (id: string, t: number, p: number) => {
    if (!ok(t, p) || t > now + 60_000 || now - t > SAMPLE_KEEP_MS) return;
    const list = (out[id] ??= []);
    const b = Math.floor(t / SAMPLE_BUCKET_MS);
    if (list.some(([x]) => Math.floor(x / SAMPLE_BUCKET_MS) === b)) return;
    list.push([t, p]);
  };
  for (const [id, list] of Object.entries(held ?? {})) for (const s of Array.isArray(list) ? list : []) put(id, Number(s?.[0]), Number(s?.[1]));
  for (const [id, t, p] of add) put(id, t, p);
  for (const list of Object.values(out)) list.sort((a, b) => a[0] - b[0]);
  return out;
}

/** The sample nearest 24 hours before `now`, within BASE_SLACK_MS; null without one. */
export function base24(samples: DaySamples, id: string, now: number): { at: number; price: number } | null {
  let best: [number, number] | null = null;
  for (const s of samples[id] ?? []) {
    const off = Math.abs(s[0] - (now - DAY_MS));
    if (off <= BASE_SLACK_MS && (!best || off < Math.abs(best[0] - (now - DAY_MS)))) best = s;
  }
  return best ? { at: best[0], price: best[1] } : null;
}

/** Whether at least half of these coins already have a sample in the half hour `now` falls in (weak46). */
export function sampledNow(samples: DaySamples, now: number): boolean {
  const ids = Object.keys(samples), b = Math.floor(now / SAMPLE_BUCKET_MS);
  return ids.length > 0 && ids.filter((id) => samples[id].some(([t]) => Math.floor(t / SAMPLE_BUCKET_MS) === b)).length * 2 >= ids.length;
}

/** Whether these samples give at least half of their coins a price a day before `now` (a newly added coin has none). */
export function coversDay(samples: DaySamples, now: number): boolean {
  const ids = Object.keys(samples);
  return ids.length > 0 && ids.filter((id) => base24(samples, id, now) != null).length * 2 >= ids.length;
}

/**
 * A Yahoo-priced coin's 24-hour change from Coinbase's day summary of the same product (its last trade against its
 * price 24 hours before), when Coinbase's last is within 2% of Yahoo's price (the same coin, read about the same
 * time); null otherwise, and the row keeps Yahoo's since-00:00-UTC figure.
 */
export function coinbase24(yahooPrice: number, cb: { price: number; change: number } | undefined): number | null {
  if (!cb || !(yahooPrice > 0) || !(cb.price > 0) || !Number.isFinite(cb.change) || cb.change <= -1) return null;
  return Math.abs(cb.price / yahooPrice - 1) <= 0.02 ? cb.change : null;
}

/**
 * The same rows with every Kraken coin still counted from 00:00 UTC measured from its sample a day before its read,
 * where the samples now hold one (coin basis fix, owner yes 2026-12-27). The input itself when nothing changes.
 */
export function rebase24<T extends { id: string; price: number; change: number; asOf?: number; venue?: string; dayBasis?: "rolling-24h" | "utc-day" }>(rows: T[], samples: DaySamples): T[] {
  let moved = false;
  const out = rows.map((row) => {
    if (row.venue !== "kraken" || row.dayBasis !== "utc-day" || row.asOf == null) return row;
    const b = base24(samples, row.id, row.asOf);
    if (!b) return row;
    moved = true;
    return { ...row, change: row.price / b.price - 1, dayBasis: "rolling-24h" as const };
  });
  return moved ? out : rows;
}
