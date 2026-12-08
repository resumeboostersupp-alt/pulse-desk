// Revenue acceleration, one pure helper for every page that wants it (the Under $10 growth rows and their forward
// test 2026-12-07-cheap-accel-forward now; the Explosive tab's fundamental-inflection ingredient is meant to reuse it
// rather than write a second one). No network, no database, no imports.
//
// Input: a company's quarters, each with its revenue as a RANGE of dollars (lo === hi when the figure is exact). The
// Under $10 reader stores the fifth and older quarters as ranges because Nasdaq's revenue page cuts figures at or over
// $1 million to whole millions; a figure from another source that is exact simply has lo === hi.
//
// Year-on-year growth per quarter: each quarter against the quarter 345 to 385 days before it. With a range on both
// sides the growth is a range too: from lo / yearAgo.hi − 1 to hi / yearAgo.lo − 1.
//
// ACCELERATION ("speeding up"): the year-on-year growth rate rose in each of the last `steps` (default 2) consecutive
// quarters, ending at the newest quarter, and rose over the WHOLE range each time (the newer quarter's lowest possible
// growth above the older quarter's highest possible growth). A step the ranges leave undecided makes the answer
// "unclear", never "speeding up". "Slowing down" is the mirror image. Consecutive means quarter ends 75 to 105 days
// apart; a gap ends the run.

export type RevRange = { lo: number; hi: number };
export type RevQuarter = { end: string; revenue: RevRange | null };

export type YoyPoint = {
  end: string;
  revenue: RevRange | null;
  /** The year-ago quarter's end, when one is on file. */
  yearAgoEnd: string | null;
  /** Point growth (low over low) and the range the figures allow; null without a positive year-ago figure. */
  yoy: number | null;
  yoyLo: number | null;
  yoyHi: number | null;
  /** Revenue now and nil a year ago: growth is not a number but is "from nothing". */
  fromNil: boolean;
};

export type AccelState = "speeding up" | "slowing down" | "mixed" | "unclear" | "too few quarters";

export type Accel = {
  state: AccelState;
  /** Year-on-year growth over the run the state rests on, oldest first (the middle of the range for rounded figures). */
  path: number[];
  /** How many quarters in a row, ending at the newest, the growth rate rose (or fell, when slowing) over the whole range. */
  run: number;
  /** Plain words: "speeding up: 8% → 13% → 21%". */
  text: string;
  /** The quarter the state is as of. */
  end: string | null;
};

const DAY = 86400000;
const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / DAY);
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Steps needed for "speeding up". */
export const ACCEL_STEPS = 2;
/** Quarters this far apart (days) are consecutive. */
export const CONSECUTIVE: readonly [number, number] = [75, 105];
/** A year-ago quarter is this many days before (345 to 385). */
export const YEAR_AGO: readonly [number, number] = [345, 385];

/** Year-on-year growth for each quarter with revenue, oldest first; the newest `max` only. */
export function yoySeries(quarters: readonly RevQuarter[], max = 8): YoyPoint[] {
  const qs = [...quarters].filter((q) => q && typeof q.end === "string").sort((a, b) => (a.end < b.end ? -1 : 1));
  const out: YoyPoint[] = [];
  for (const q of qs) {
    if (!q.revenue) continue;
    const ya = qs.find((p) => {
      const gap = daysBetween(p.end, q.end);
      return gap >= YEAR_AGO[0] && gap <= YEAR_AGO[1];
    });
    const Y = ya?.revenue ?? null;
    const L = q.revenue;
    let yoy: number | null = null;
    let yoyLo: number | null = null;
    let yoyHi: number | null = null;
    let fromNil = false;
    if (Y && Y.lo > 0) {
      yoy = L.lo / Y.lo - 1;
      yoyLo = L.lo / Y.hi - 1;
      yoyHi = L.hi / Y.lo - 1;
    } else if (Y && Y.hi <= 0 && L.lo > 0) fromNil = true;
    else if (Y && Y.hi > 0) {
      // A year-ago figure that could be nil (cut to "$0(m)"): only the low end is known.
      yoyLo = L.lo / Y.hi - 1;
      yoyHi = Infinity;
    }
    out.push({ end: q.end, revenue: L, yearAgoEnd: ya?.end ?? null, yoy, yoyLo, yoyHi, fromNil });
  }
  return out.slice(-max);
}

// The true minus, never "-0%" (math audit 2026-12-08: "speeding up: -25% → -1% → 27%" carried hyphens).
const pctWord = (x: number) => {
  const r = Math.round(x * 100);
  return r < 0 ? `−${-r}%` : `${r}%`;
};
const mid = (p: YoyPoint): number => (p.yoyLo != null && p.yoyHi != null && Number.isFinite(p.yoyHi) ? (p.yoyLo + p.yoyHi) / 2 : (p.yoy ?? (p.yoyLo as number)));

/**
 * Whether revenue growth is speeding up at the newest quarter. `points` from yoySeries (oldest first). A step from one
 * quarter's growth to the next counts as a rise only when the ranges cannot overlap.
 */
export function revenueAcceleration(points: readonly YoyPoint[], steps = ACCEL_STEPS): Accel {
  const pts = [...points].sort((a, b) => (a.end < b.end ? -1 : 1));
  const last = pts[pts.length - 1];
  if (!last) return { state: "too few quarters", path: [], run: 0, text: "too few quarters to tell", end: null };
  // The consecutive tail of quarters that each have a growth range.
  const tail: YoyPoint[] = [];
  for (let k = pts.length - 1; k >= 0; k--) {
    const p = pts[k];
    if (!finite(p.yoyLo) || !finite(p.yoyHi)) break;
    if (tail.length) {
      const gap = daysBetween(p.end, tail[0].end);
      if (gap < CONSECUTIVE[0] || gap > CONSECUTIVE[1]) break;
    }
    tail.unshift(p);
  }
  if (tail.length < steps + 1) return { state: "too few quarters", path: tail.map(mid), run: 0, text: `too few quarters to tell (needs ${steps + 1} in a row with a year-ago figure)`, end: last.end };
  let up = 0;
  let down = 0;
  let undecided = false;
  // Count sure rises (or sure falls) backwards from the newest step.
  for (let k = tail.length - 1; k >= 1; k--) {
    const a = tail[k - 1];
    const b = tail[k];
    const rise = (b.yoyLo as number) > (a.yoyHi as number);
    const fall = (b.yoyHi as number) < (a.yoyLo as number);
    if (rise && down === 0) up += 1;
    else if (fall && up === 0) down += 1;
    else {
      if (!rise && !fall && up + down < steps) undecided = true;
      break;
    }
  }
  // A rounded figure's growth is a range; the path shows the middle of it (exact figures: the figure itself).
  const pathOf = (n: number) => tail.slice(-(n + 1)).map(mid);
  if (up >= steps) {
    const path = pathOf(up);
    return { state: "speeding up", path, run: up, text: `speeding up: ${path.map(pctWord).join(" → ")}`, end: last.end };
  }
  if (down >= steps) {
    const path = pathOf(down);
    return { state: "slowing down", path, run: down, text: `slowing down: ${path.map(pctWord).join(" → ")}`, end: last.end };
  }
  const path = pathOf(steps);
  if (undecided) return { state: "unclear", path, run: Math.max(up, down), text: `unclear (rounded figures): ${path.map(pctWord).join(" → ")}`, end: last.end };
  return { state: "mixed", path, run: Math.max(up, down), text: `no steady trend: ${path.map(pctWord).join(" → ")}`, end: last.end };
}
