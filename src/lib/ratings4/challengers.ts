// ratings4 part c: two challengers to the Signal card's BUY (register 2026-12-22-ratings4-buy-challengers-forward,
// entered before this code and before any outcome). Pure: the collector step writes the formation rows, the Screener
// check reports them beside the incumbent. Neither changes any page: a challenger replaces nothing without the owner.
//   AVOID:   the session's BUYs that are not on the newest likely-laggard list (sessions with a list only).
//   ABSTAIN: the session's BUYs whose joined closes were neither THIN (under 252 sessions in the 430-day window) nor
//            APART (a day the scan's close and the long store's disagreed, or a basis change, in that window).
// Labels, costs and the statistic are the incumbent's (signals/forward.ts): excess over SPY at 20 NYSE sessions after
// costs; per session the cell's mean excess minus all BUYs' mean; Newey-West t with lag 19; pass at 60 graded sessions,
// mean above 0, t 2.0 or more, and the cell keeping at least 80% of the BUYs on average.
import { SESSIONS_NEEDED } from "../closes-daily.ts";
import { normCdf } from "../harness.ts";
import { neweyWest } from "../learn/wl-model.ts";

export const CHALLENGER_ID = "2026-12-22-ratings4-buy-challengers-forward";
export const CHALLENGER_KIND = "ratings4-challenger-day";
export const BAR = { horizon: 20, lag: 19, minSessions: 60, voidUnder: 20, minT: 2, minKept: 0.8, judgeBy: "2027-06-30" } as const;

/** One formation row: [symbol, verdict code, thin, apart, laggard (null: no list stored), formation close]. */
export type ChallengerRow = [string, number, 0 | 1, 0 | 1, 0 | 1 | null, number];
export type Cell = "avoid" | "abstain";

/** The formation rows of one session, from what the collector step already holds (nothing later than the session). */
export function challengerRows(
  buys: ReadonlyArray<{ s: string; code: number; close: number }>,
  sessionsOf: (s: string) => number,
  apart: ReadonlySet<string>,
  laggard: { day: string; symbols: readonly string[] } | null,
  day: string,
): ChallengerRow[] {
  const list = laggard && laggard.day <= day ? new Set(laggard.symbols) : null;
  return buys.map((b) => [b.s, b.code, sessionsOf(b.s) < SESSIONS_NEEDED ? 1 : 0, apart.has(b.s) ? 1 : 0, list ? (list.has(b.s) ? 1 : 0) : null, b.close]);
}

export const keeps = (cell: Cell, r: ChallengerRow): boolean | null => (cell === "avoid" ? (r[4] == null ? null : r[4] === 0) : r[2] === 0 && r[3] === 0);

/**
 * One session's comparison: `excess` maps a symbol to its labelled excess after costs (unlabelled names absent).
 * Null when the cell does not apply to the session (AVOID with no list) or no name is labelled.
 */
export function sessionDiff(cell: Cell, rows: readonly ChallengerRow[], excess: ReadonlyMap<string, number>): { diff: number; kept: number; of: number } | null {
  const all = rows.filter((r) => excess.has(r[0]));
  if (!all.length || (cell === "avoid" && rows.some((r) => r[4] == null))) return null;
  const mine = all.filter((r) => keeps(cell, r) === true);
  if (!mine.length) return null;
  const mean = (xs: readonly ChallengerRow[]) => xs.reduce((a, r) => a + excess.get(r[0])!, 0) / xs.length;
  return { diff: mean(mine) - mean(all), kept: mine.length, of: all.length };
}

export type CellReport = { cell: Cell; graded: number; meanDiff: number | null; t: number | null; keptShare: number | null; verdict: "not judged yet" | "void" | "passes" | "does not pass" };

/** The cell's standing over its graded sessions (oldest first); judged only when due (60 sessions or the date). */
export function cellReport(cell: Cell, sessions: ReadonlyArray<{ diff: number; kept: number; of: number }>, today: string): CellReport {
  const n = sessions.length;
  const nw = n >= 3 ? neweyWest(sessions.map((x) => x.diff), BAR.lag) : null;
  const keptShare = n ? sessions.reduce((a, x) => a + x.kept / x.of, 0) / n : null;
  const due = n >= BAR.minSessions || today >= BAR.judgeBy;
  const t = nw && Number.isFinite(nw.t) ? nw.t : null;
  const verdict = !due ? "not judged yet" : n < BAR.voidUnder ? "void" : nw && nw.mean > 0 && t != null && t >= BAR.minT && (keptShare ?? 0) >= BAR.minKept ? "passes" : "does not pass";
  return { cell, graded: n, meanDiff: nw ? nw.mean : null, t, keptShare, verdict };
}

/**
 * algo12: the entry's "Two cells: Holm over the two", which no code applied. It gives no level or side, so the stricter
 * reading is taken: 0.05, two-sided. A cell not due, void or without a t counts as p = 1.
 */
export function bothCells(avoid: CellReport, abstain: CellReport): { avoid: CellReport; abstain: CellReport } {
  const p = (r: CellReport) => (r.t == null || r.verdict === "not judged yet" || r.verdict === "void" ? 1 : 2 * (1 - normCdf(Math.abs(r.t))));
  const [a, b] = [p(avoid), p(abstain)], low = Math.min(a, b) <= 0.025;
  const word = (r: CellReport, mine: number, other: number): CellReport => (r.verdict === "passes" && !(low && (mine <= other || mine <= 0.05)) ? { ...r, verdict: "does not pass" } : r);
  return { avoid: word(avoid, a, b), abstain: word(abstain, b, a) };
}
