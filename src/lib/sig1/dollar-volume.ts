// sig1 (2026-12-23, register 2026-12-23-sig1-laggard-dollar-volume and -insider-cluster-dollar-volume): a stock's
// median daily dollar volume over a window of sessions, from stored rows that carry BOTH a close and a volume of the
// same source (so no share-basis mix is possible). closes_daily stores no volume (every writer inserts null), so a
// rule that read it saw 0 for every stock. A session with no stored volume is missing, never 0. Pure; no store.

/** One stored session: its close and volume from the same row of the same source. */
export type DvRow = { day: string; close: number | null; volume: number | null };

/** Sessions of the window that must carry a stored dollar volume before a median is taken. */
export const MIN_STORED = 10;

/** The usable dollar volumes of `rows` on the sessions of `days` (a close above 0 and a volume of 0 or more). */
export function dollarVolumesOn(rows: readonly DvRow[], days: readonly string[]): number[] {
  const want = new Set(days.map((d) => d.slice(0, 10)));
  const seen = new Set<string>();
  const out: number[] = [];
  for (const r of rows) {
    const d = String(r.day).slice(0, 10);
    if (!want.has(d) || seen.has(d)) continue;
    const c = r.close == null ? NaN : Number(r.close);
    const v = r.volume == null ? NaN : Number(r.volume);
    if (!(c > 0) || !(v >= 0) || !Number.isFinite(v)) continue;
    seen.add(d);
    out.push(c * v);
  }
  return out;
}

export const median = (xs: readonly number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** The median dollar volume over `days`, or null when fewer than MIN_STORED of them carry one. */
export function medianDollarVolume(rows: readonly DvRow[], days: readonly string[], minStored = MIN_STORED): number | null {
  const xs = dollarVolumesOn(rows, days);
  return xs.length >= minStored ? median(xs) : null;
}

/**
 * The better of two sources for one stock: Marketstack's stored rows first; the Screener's pack only when Marketstack
 * holds fewer than MIN_STORED sessions of the window and the pack holds more.
 */
export function pickDollarVolume(ms: readonly DvRow[], pack: readonly DvRow[], days: readonly string[]): { dv: number | null; source: "marketstack" | "pack" | null; stored: number } {
  const a = dollarVolumesOn(ms, days);
  if (a.length >= MIN_STORED) return { dv: median(a), source: "marketstack", stored: a.length };
  const b = dollarVolumesOn(pack, days);
  if (b.length > a.length) return { dv: b.length >= MIN_STORED ? median(b) : null, source: b.length >= MIN_STORED ? "pack" : null, stored: b.length };
  return { dv: null, source: null, stored: a.length };
}
