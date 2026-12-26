// e2e8 (register 2026-12-25-e2e8-gap-spell-two-missed): which gaps raise a browser alert on the gaps page. Pure.
//
// Before: the page kept, per gap key, the first sighting of the spell this browser had seen, and REPLACED that list
// with the gaps open at each look. A gap that one check missed dropped out of the list, and when the next check saw it
// again (same spell or a restarted one) it was "fresh" and alerted again. Now a key this browser has seen is kept for
// KEEP_MS after it was last open, so a gap alerts once per spell this browser has not seen, and a spell that runs on
// across one missed check (the store's rule from e2e8) never alerts twice.

/** How long a gap this browser saw is remembered after it was last open at a look. */
export const KEEP_MS = 24 * 3600_000;

/** Per key: the spell's first sighting this browser saw, and when the key was last open at a look (ms). */
export type SeenMap = Record<string, { first: string; at: number }>;

/** Reads what localStorage held: this shape, or the old one (key to first sighting), dated `now`. */
export function parseSeen(raw: string | null | undefined, now: number): SeenMap {
  if (!raw) return {};
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: SeenMap = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (typeof x === "string") out[k] = { first: x, at: now };
    else if (x && typeof x === "object" && typeof (x as { first?: unknown }).first === "string") {
      const at = Number((x as { at?: unknown }).at);
      out[k] = { first: (x as { first: string }).first, at: Number.isFinite(at) ? at : now };
    }
  }
  return out;
}

type Row = { key: string; first: string; profit: number; kind: string; beats: boolean };

/** The open rows that alert (a spell this browser has not seen, worth at least `min`, a cross pair beating cash) and what to keep. */
export function freshGaps<R extends Row>(seen: SeenMap, rows: readonly R[], min: number, now: number): { fresh: R[]; next: SeenMap } {
  const fresh = rows.filter((row) => seen[row.key]?.first !== row.first && row.profit >= min && (row.kind !== "cross" || row.beats));
  const next: SeenMap = {};
  for (const [k, x] of Object.entries(seen)) if (now - x.at <= KEEP_MS) next[k] = x;
  for (const row of rows) next[row.key] = { first: row.first, at: now };
  return { fresh, next };
}
