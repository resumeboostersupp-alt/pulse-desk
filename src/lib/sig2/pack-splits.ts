// sig2 (2026-12-23, register 2026-12-23-sig2-pack-label-splits): a listing's pack stores one close a session as traded
// and is never re-based after a split, so a label over a session pair that spans a split compares two share bases (a
// 1-for-10 reverse split reads about +900%). Such a name is left unlabelled, counted and named, never adjusted. Pure.

/** One stored split: its effective day and factor (new shares per old: 2 for a 2-for-1, 0.1 for a 1-for-10). */
export type SplitEvent = { day: string; factor: number };

/** Whether a split with a factor other than 1 took effect after `day` and on or before `horizonDay`. */
export function splitBetween(splits: readonly SplitEvent[] | null | undefined, day: string, horizonDay: string): boolean {
  for (const s of splits ?? []) {
    const d = String(s?.day ?? "").slice(0, 10);
    const f = Number(s?.factor);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(f) || !(f > 0) || Math.abs(f - 1) < 1e-9) continue;
    if (d > day && d <= horizonDay) return true;
  }
  return false;
}

/** Closes for a session pair with the horizon close dropped where a split falls between; the dropped names, sorted. */
export function dropSplitLabels(
  closes: ReadonlyMap<string, [number | null, number | null]>,
  splits: ReadonlyMap<string, readonly SplitEvent[]>,
  day: string,
  horizonDay: string,
): { closes: Map<string, [number | null, number | null]>; split: string[] } {
  const out = new Map<string, [number | null, number | null]>();
  const split: string[] = [];
  for (const [s, c] of closes) {
    if (splitBetween(splits.get(s), day, horizonDay)) {
      out.set(s, [c[0], null]);
      split.push(s);
    } else out.set(s, c);
  }
  return { closes: out, split: split.sort() };
}

/** A label map that also names the names a split left unlabelled (graders read `split` to count them). */
export type LabelMap = Map<string, [number | null, number | null]> & { split?: string[] };

export function labelMap(closes: Map<string, [number | null, number | null]>, split: readonly string[]): LabelMap {
  const m = closes as LabelMap;
  m.split = [...split];
  return m;
}

/** The share of `names` that are decided for a grading wait: labelled, or left out only by a split. */
export function decidedShare(names: readonly string[], closes: ReadonlyMap<string, [number | null, number | null]>, split: readonly string[] = []): number {
  if (!names.length) return 1;
  const sp = new Set(split);
  let n = 0;
  for (const s of names) if (sp.has(s) || (closes.get(s)?.[1] ?? 0) > 0) n++;
  return n / names.length;
}
