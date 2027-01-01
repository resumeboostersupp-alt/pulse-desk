// audit38: the two programs behind the judge of 2026-12-14-m9-sw2-ensemble-vol-companion: does the swing list's second
// record also beat the other stocks that swing as much as its own? Pure: no store, no clock. Asked only when that record
// has passed by its own rule, on the very sessions it was judged on.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { bothAbove, halves, mean, nwAgain } from "../audit36/sums.ts";
import { neweyWestT } from "../harness.ts";
import type { Day2, Outcome2 } from "../swing2-live.ts";
import { ENSEMBLE_FORWARD_V2_ID, FIRST_RECORD_DAY_V2, reselect, wideEnough } from "../swing2-v2.ts";
import { R2 } from "../swing2.ts";

export const COMPANION = { id: "2026-12-14-m9-sw2-ensemble-vol-companion", parent: ENSEMBLE_FORWARD_V2_ID, from: FIRST_RECORD_DAY_V2, on: "2027-12-31", groups: 5, lag: 20, t: 2 } as const;
export type Session = { rec: Day2; out: Outcome2 };
export type Companion = {
  /** sessions with a graded list row, as the parent counts them; `used` of them give a value */ sessions: number; used: number; kept: number; dropped: number;
  /** of the list's rows, the share in each fifth, the calmest first */ shares: Array<number | null>; mean: number | null; t: number | null; halves: [number | null, number | null]; verdict: "passes" | "does not pass";
};
const finish = (d: readonly number[], t: number | null, x: Pick<Companion, "sessions" | "kept" | "dropped"> & { per: readonly number[] }): Companion => {
  const all = x.per.reduce((a, b) => a + b, 0), m = mean(d), h = halves(d);
  return { sessions: x.sessions, used: d.length, kept: x.kept, dropped: x.dropped, shares: x.per.map((n) => (all ? n / all : null)), mean: m, t, halves: h, verdict: m != null && m > 0 && t != null && t >= COMPANION.t && bothAbove(h) ? "passes" : "does not pass" };
};

/** A list row with no graded stock outside the list in its fifth is dropped and counted. */
export function companionRead(all: readonly Session[]): Companion {
  const d: number[] = [], per = [0, 0, 0, 0, 0];
  let sessions = 0, kept = 0, dropped = 0;
  for (const { rec, out } of [...all].sort((a, b) => (a.rec.day < b.rec.day ? -1 : 1))) {
    const rows = reselect(rec).rows, net = new Map(out.trades.map((t) => [t[0], t[5]])), n = rows.length;
    const ordered = [...rows].sort((a, b) => a[4] / a[3] - b[4] / b[3] || (a[0] < b[0] ? -1 : 1)), fifth = new Map(ordered.map((r, k) => [r[0], Math.floor((COMPANION.groups * k) / n)]));
    const peers: number[][] = [[], [], [], [], []], mine: number[] = [];
    for (const r of rows) if (r[1] === 0 && net.has(r[0])) peers[fifth.get(r[0])!]!.push(net.get(r[0])!);
    const list = rows.filter((r) => r[1] === 1 && net.has(r[0]));
    if (!list.length) continue;
    sessions++;
    for (const r of list) { const k = fifth.get(r[0])!, other = mean(peers[k]!); per[k]!++; if (other == null) dropped++; else { kept++; mine.push(net.get(r[0])! - other); } }
    if (mine.length) d.push(mean(mine)!);
  }
  return finish(d, d.length >= 3 ? neweyWestT(d, COMPANION.lag).t : null, { sessions, kept, dropped, per });
}

/** The same by counting: a stock's place is the number of stocks that swing less. */
export function companionAgain(all: readonly Session[]): Companion {
  const by = new Map<string, number>(), per = [0, 0, 0, 0, 0];
  let sessions = 0, kept = 0, dropped = 0;
  for (const { rec, out } of all) {
    const wide = rec.rows.filter(wideEnough).map((r, k) => ({ s: r[0], size: r[4] / r[3], list: k < R2.top, net: out.trades.find((t) => t[0] === r[0])?.[5] }));
    const placed = wide.map((x) => { const less = wide.filter((y) => y.size < x.size || (y.size === x.size && y.s < x.s)).length; let g = 0; while ((g + 1) * wide.length <= COMPANION.groups * less) g++; return { ...x, g }; }).filter((x) => x.net != null);
    const list = placed.filter((x) => x.list);
    if (list.length) sessions++;
    let sum = 0, n = 0;
    for (const x of list) { per[x.g]!++; const rest = placed.filter((y) => !y.list && y.g === x.g); if (!rest.length) { dropped++; continue; } let other = 0; for (const y of rest) other += y.net!; sum += x.net! - other / rest.length; n++; }
    kept += n;
    if (n) by.set(rec.day, sum / n);
  }
  const d = [...by.keys()].sort().map((k) => by.get(k)!);
  return finish(d, nwAgain(d, COMPANION.lag), { sessions, kept, dropped, per });
}
