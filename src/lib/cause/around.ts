// cause6 (2026-12-30-cause6-drug-and-device-news): big one-day rises and falls by one rule, what stood beside them, and
// what a stock did on the days of an event. Pure: sessions and closes in, numbers out.
import { PEERS, PRESENT, middle, touchesHeldBack } from "../rise/rises.ts";
import { tradeable, type Board } from "../rise/like.ts";
import type { Event, Kind } from "./drug-news.ts";
import type { Result } from "./trial-result.ts";

export const LINE = 0.15, HARDLY = 0.05;
export type Move = { i: number; t: number; over: number; main: boolean };
export const PRICE_LINES = { main: [10, 20, 50], small: [1, 5] } as const;
/** Every one-session move of 15% or more over SPY and over the middle one of like-traded stocks, up (1) or down (-1): rises.ts's rule for one session, turned round for falls. */
export function bigMoves(b: Board, spy: ArrayLike<number>, sign: 1 | -1, only: (i: number) => boolean, from = 1): Move[] {
  const N = b.C.length, out: Move[] = [], far = (x: number) => (sign > 0 ? x >= LINE : x <= -LINE);
  for (let t = from; t < b.days.length; t++) {
    const a = t - 1, sp = spy[t] / spy[a];
    if (!(sp > 0) || touchesHeldBack(b.days[a], b.days[t])) continue;
    const who: Record<"main" | "small", number[]> = { main: [], small: [] };
    for (let i = 0; i < N; i++) if (b.C[i][a] > 0 && b.C[i][t] > 0) who[tradeable(b, i, a) ? "main" : "small"].push(i);
    for (const list of ["main", "small"] as const) {
      const ids = who[list], hot = ids.filter((i) => only(i) && far(b.C[i][t] / b.C[i][a] / sp - 1));
      if (!hot.length) continue;
      const dv = (i: number) => (b.D[i][a] > 0 ? b.D[i][a] : 0), s = ids.map(dv).sort((x, y) => x - y), lo = s[Math.floor(s.length / 3)], hi = s[Math.floor((2 * s.length) / 3)];
      const third = (i: number) => (dv(i) < lo ? 0 : dv(i) < hi ? 1 : 2), band = (i: number) => PRICE_LINES[list].filter((x) => b.P[i][a] >= x).length, g = (i: number) => b.C[i][t] / b.C[i][a];
      for (const i of hot) {
        const same = ids.filter((j) => j !== i && third(j) === third(i)), near = same.filter((j) => band(j) === band(i)), peers = near.length >= PEERS ? near : same;
        if (peers.length < PEERS) continue;
        if (far(g(i) / middle(peers.map(g).sort((x, y) => x - y)) - 1)) out.push({ i, t, over: g(i) / sp - 1, main: list === "main" });
      }
    }
  }
  return out;
}
export { PRESENT };

/** What can stand beside a day, in the order it is named. Holds, panels and the first word of a trial are in no register with a day. */
export const BESIDE = [
  ["decision told", "An FDA decision, with the company's own news paper"],
  ["decision", "An FDA decision in the register, no news paper of the company"],
  ["cleared", "A device cleared as like one already sold"],
  ["trial posted", "Results of a trial first posted on ClinicalTrials.gov"],
  ["results", "The company's own quarterly results"],
  ["news paper", "Another news paper of the company, whose words we do not hold"],
  ["other paper", "Another company event (agreement, new chief, deal and so on)"],
] as const;
export type Beside = (typeof BESIDE)[number][0];
/** The first that applies on the day or the trading day before; null when nothing we hold does. */
export const firstOf = (has: ReadonlySet<Beside>): Beside | null => BESIDE.find(([k]) => has.has(k))?.[0] ?? null;

export const DECISIONS: readonly Kind[] = ["new-drug", "new-use", "device-approved", "rejection"];
/** Results of several trials posted on one day: met or missed only when none says otherwise. */
export function together(r: readonly Result[]): Result {
  const told = r.filter((x) => x !== "not told");
  return !told.length ? "not told" : told.every((x) => x === "met") ? "met" : told.every((x) => x === "missed") ? "missed" : "mixed";
}
/** Growth over SPY from the close before the event could be known to the close of the session that could first show it, and to that session's open. */
export function around(e: Pick<Event, "t" | "d">, c: ArrayLike<number>, o: ArrayLike<number>, spy: ArrayLike<number>, spyO: ArrayLike<number>): { move: number; open: number | null } | null {
  const a = Math.min(e.d, e.t) - 1, t = e.t;
  if (a < 0 || !(c[a] > 0) || !(c[t] > 0)) return null;
  return { move: c[t] / c[a] / (spy[t] / spy[a]) - 1, open: o[t] > 0 && spyO[t] > 0 ? o[t] / c[a] / (spyO[t] / spy[a]) - 1 : null };
}
export const bandOf = (x: number): "jumped" | "rose" | "hardly" | "slipped" | "fell" => (x >= LINE ? "jumped" : x <= -LINE ? "fell" : x >= HARDLY ? "rose" : x <= -HARDLY ? "slipped" : "hardly");
