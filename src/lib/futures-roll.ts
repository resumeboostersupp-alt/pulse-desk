// Roll days in a continuous front-month future (dataaudit3 item 3, dataaudit2 M3). Pure.
//
// WHY. Yahoo's "=F" series is the front contract stitched month to month and NOT adjusted: the day it moves to the next
// contract the series jumps by the gap between the two months (corn on 2026-12-14: Friday's bar was December at
// 427.25, Monday's March at 444, +3.9% that nobody earned). A company's beta and correlation against the series then
// count that jump as a commodity move (synthetic 6% roll every 21 sessions: beta 0.483 -> 0.337, dataaudit2 M3).
//
// WHERE A ROLL CAN FALL. Yahoo does not publish its roll dates and they differ by market (corn moved near December's
// last trade, gold before its first notice), so each listed month gets a window in which the roll falls:
//   physically delivered (grains, softs, metals, live cattle, lumber, aluminium): five weekdays before the first notice
//     day (the last weekday of the month before) to the 17th of the delivery month;
//   energy (crude, gasoline, heating oil, gas): the 15th of the month before to the third weekday of the month itself
//     (Brent: a month earlier, it expires at the end of the second month before);
//   cash settled (feeder cattle, hogs, milk, steel): the whole month to the third weekday of the next.
// THE DAY. In each window at most one day is a roll day: the one whose move stands out from the window's other moves by
// more than ROLL_Z robust standard deviations (1.4826 x the median absolute deviation). The test is on the commodity's
// own move only, so leaving the day out selects on the regressor and leaves the slope (beta) unbiased; the correlation
// is measured over the remaining days. A month whose roll costs nothing (a flat curve) has no day that stands out and
// keeps every day.

import { CASH_SETTLED, COMMODITIES, type CommodityDef } from "./outside/commodities.ts";

export const ROLL_Z = 3;

const ENERGY = new Set(["CL", "BZ", "RB", "HO", "NG"]);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const isWeekday = (t: number) => {
  const d = new Date(t).getUTCDay();
  return d !== 0 && d !== 6;
};
function lastWeekday(y: number, m: number): number {
  let t = Date.UTC(y, m + 1, 0);
  while (!isWeekday(t)) t -= 86400_000;
  return t;
}
function nthWeekday(y: number, m: number, n: number): number {
  let t = Date.UTC(y, m, 1);
  let k = 0;
  for (;;) {
    if (isWeekday(t) && ++k === n) return t;
    t += 86400_000;
  }
}
function weekdaysBack(t: number, n: number): number {
  let k = 0;
  while (k < n) {
    t -= 86400_000;
    if (isWeekday(t)) k++;
  }
  return t;
}

export const defOfSymbol = (symbol: string): CommodityDef | undefined => COMMODITIES.find((c) => c.yahoo === symbol);

export type RollWindow = { month: string; from: string; to: string; mid: string };

/** The windows in which the front-month series of `symbol` may roll, overlapping [fromDay, toDay]. [] for a non-future. */
export function rollWindows(symbol: string, fromDay: string, toDay: string): RollWindow[] {
  const def = defOfSymbol(symbol);
  if (!def?.curve) return [];
  const months = def.curve.months;
  const L = "FGHJKMNQUVXZ";
  const y0 = Number(fromDay.slice(0, 4)) - 1;
  const y1 = Number(toDay.slice(0, 4)) + 1;
  const out: RollWindow[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let m = 0; m < 12; m++) {
      if (!months.includes(L[m])) continue;
      let a: number, b: number;
      if (CASH_SETTLED.has(def.id)) {
        a = Date.UTC(y, m, 1);
        b = nthWeekday(m === 11 ? y + 1 : y, (m + 1) % 12, 3);
      } else if (ENERGY.has(def.id)) {
        const back = def.id === "BZ" ? 2 : 1;
        a = Date.UTC(y, m - back, 15);
        b = def.id === "BZ" ? nthWeekday(new Date(Date.UTC(y, m - 1, 1)).getUTCFullYear(), new Date(Date.UTC(y, m - 1, 1)).getUTCMonth(), 3) : nthWeekday(y, m, 3);
      } else {
        const prev = new Date(Date.UTC(y, m - 1, 1));
        a = weekdaysBack(lastWeekday(prev.getUTCFullYear(), prev.getUTCMonth()), 5);
        b = Date.UTC(y, m, 17);
      }
      const from = iso(a), to = iso(b);
      if (to < fromDay || from > toDay) continue;
      out.push({ month: `${y}-${String(m + 1).padStart(2, "0")}`, from, to, mid: iso(a + (b - a) / 2) });
    }
  }
  return out.sort((p, q) => (p.from < q.from ? -1 : 1));
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};

/**
 * The roll days among a series' daily moves: in each roll window, the one day whose move stands out (ROLL_Z robust
 * standard deviations from the window's other moves), if any. `days[i]` is the session the move `moves[i]` ended on.
 */
export function rollDays(symbol: string, days: readonly string[], moves: readonly number[]): Set<string> {
  const out = new Set<string>();
  if (!days.length) return out;
  for (const w of rollWindows(symbol, days[0], days[days.length - 1])) {
    const idx: number[] = [];
    for (let i = 0; i < days.length; i++) if (days[i] >= w.from && days[i] <= w.to && Number.isFinite(moves[i])) idx.push(i);
    if (idx.length < 6) continue;
    const med = median(idx.map((i) => moves[i]));
    const top = idx.reduce((best, i) => (Math.abs(moves[i] - med) > Math.abs(moves[best] - med) ? i : best), idx[0]);
    const rest = idx.filter((i) => i !== top).map((i) => moves[i]);
    const mr = median(rest);
    const sigma = 1.4826 * median(rest.map((x) => Math.abs(x - mr)));
    if (sigma > 0 && Math.abs(moves[top] - mr) > ROLL_Z * sigma) out.add(days[top]);
  }
  return out;
}
