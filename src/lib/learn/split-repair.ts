// learn3 stage B (owner 2026-12-20, "Yes" to repairing the unapplied splits in the training history): the split repair
// step, versioned and logged. A stored Marketstack series on today's share basis (splitAdjusted + cleanAdjusted) still
// shows a step the size of a stored split within 2 sessions of it in 124 series (learn3 run 50572325681: 145 days, e.g.
// AAPL 2014-06-09 7:1 and 2020-08-31 4:1): the split was not applied, or applied twice. This step scales every close
// before such a step by the factor that removes it, and logs each repair with its source, day and factor. It works on a
// copy: no stored row is rewritten. Pure: no I/O.

export const REPAIR_VERSION = 1;
/** A step this big either way is a candidate (learn2 L2.splitMove). */
export const REPAIR_MOVE = 1.6;
/** A stored split within this many sessions of the step (learn2 L2.splitWindow). */
export const REPAIR_WINDOW = 2;
/** The step matches the factor within 5% (learn3 L3.splitMatch). */
export const REPAIR_MATCH = 0.05;

export type RepairKind = "not applied" | "applied twice";
/** One repair: the step's day, the stored split's day and factor, the multiplier put on every earlier close. */
export type Repair = { day: string; splitDay: string; factor: number; multiplier: number; kind: RepairKind; source: string; version: number };

const matches = (r: number, f: number) => {
  if (!(r > 0 && f > 0)) return false;
  const R = Math.max(r, 1 / r), F = Math.max(f, 1 / f);
  return F > 1 && Math.abs(R / F - 1) <= REPAIR_MATCH;
};

/**
 * Repairs one series (days oldest first, closes on one basis). `splits` are the stored split factors by day (any source,
 * named by `source`). `second`: another source's closes by day, when there is one; a step it shows too is left. Returns
 * repaired closes, the volume multiplier per day (shares scale inversely), the log, and the steps left.
 */
/** A second source's step agrees with ours when the two returns are within this log distance (learn3 L3.agree). */
export const REPAIR_AGREE = Math.log(1.25);

export function repairSplits(
  d: readonly string[],
  c: readonly number[],
  splits: ReadonlyMap<string, readonly number[]>,
  source: string,
  second: ReadonlyMap<string, number> | null = null,
): { c: number[]; volScale: number[]; repairs: Repair[]; left: Array<{ day: string; splitDay: string; factor: number }> } {
  const left: Array<{ day: string; splitDay: string; factor: number }> = [];
  const n = d.length;
  const steps: Array<{ i: number; m: number; repair: Repair }> = [];
  const used = new Set<string>();
  for (let i = 1; i < n; i++) {
    const r = c[i] / c[i - 1];
    if (!(r > 0) || !(Math.max(r, 1 / r) >= REPAIR_MOVE)) continue;
    let hit: { day: string; f: number } | null = null;
    for (let j = Math.max(0, i - REPAIR_WINDOW); j <= Math.min(n - 1, i + REPAIR_WINDOW) && !hit; j++) {
      if (used.has(d[j])) continue;
      for (const f of splits.get(d[j]) ?? []) if (matches(r, f)) { hit = { day: d[j], f }; break; }
    }
    if (!hit) continue;
    // a second source with the same step on the same two days: the step is in the market's prices too (or both sources
    // carry it), so it is left as it is and logged as left
    const a = second?.get(d[i - 1]), b = second?.get(d[i]);
    if (a != null && b != null && a > 0 && b > 0 && Math.abs(Math.log(r / (b / a))) < REPAIR_AGREE) { left.push({ day: d[i], splitDay: hit.day, factor: hit.f }); continue; }
    used.add(hit.day);
    const F = Math.max(hit.f, 1 / hit.f);
    // a fall of F at the step: the earlier closes were never divided by F (divide them now, m = F); a rise: they were
    // divided twice (multiply them back, m = 1 / F). `multiplier` logs what each earlier close is multiplied by.
    const m = r < 1 ? F : 1 / F;
    steps.push({ i, m, repair: { day: d[i], splitDay: hit.day, factor: hit.f, multiplier: 1 / m, kind: r < 1 ? "not applied" : "applied twice", source, version: REPAIR_VERSION } });
  }
  // every close before step i is divided by that step's m (a later step's m applies to all closes before it too)
  const out = [...c];
  const volScale = new Array<number>(n).fill(1);
  let k = 1;
  let s = steps.length - 1;
  for (let i = n - 1; i >= 0; i--) {
    while (s >= 0 && steps[s].i > i) { k *= steps[s].m; s--; }
    out[i] = c[i] / k;
    volScale[i] = k;
  }
  return { c: out, volScale, repairs: steps.map((x) => x.repair), left };
}

/** The repaired closes back as they were stored: each logged repair's multiplier taken off every close before its day. */
export function undoRepairs(d: readonly string[], c: readonly number[], repairs: readonly Repair[]): number[] {
  return c.map((x, i) => repairs.reduce((y, r) => (d[i] < r.day ? y / r.multiplier : y), x));
}

/** Yahoo's split-adjusted AAPL daily returns on the two split days (levels-yahoo-AAPL.json, read 2026-12-20), the proof's yardstick. */
export const AAPL_YAHOO: ReadonlyArray<readonly [string, number]> = [["2014-06-09", 0.016], ["2020-08-31", 0.0339]];
