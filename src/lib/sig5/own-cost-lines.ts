// sig5 (brief item 4; register 2026-12-24-sig3-own-cost-reread, descriptive): the site's own costs beside the
// Opportunities and every-listing record lines, as sig4 put them on the Best buys card. Each grade keeps its own-cost
// re-read in its outcome (written once with it); the live record keeps their means; the line shows only where the
// record's own figures show (RECORD_SHOW_MIN graded sessions). Decides nothing. Pure.
import { RECORD_SHOW_MIN } from "../screener-best.ts";
import { reread, rereadMean, type Reread } from "../sig3/own-cost.ts";

export { RECORD_SHOW_MIN };
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r6 = (x: number | null) => (x == null ? null : Math.round(x * 1e6) / 1e6);
const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`;
export const COST_WORDS = "2% a round trip under $5, 1% from $5 to $10, 0.5% above, where the record charges 1% under $5 and 0.5% otherwise";

/** Opportunities, one graded session: each group's mean re-read over its labelled tradable names. */
export type OppsOwnCost = { agree: ReturnType<typeof rereadMean>; alone: ReturnType<typeof rereadMean> };
export function oppsOwnCost(
  rows: ReadonlyArray<readonly [string, number, string, number, string | null, ...unknown[]]>,
  labelled: (symbol: string) => boolean,
  out: { agree: { n: number; mean: number | null }; alone: { n: number; mean: number | null } },
): OppsOwnCost {
  const lab = rows.filter((r) => r[4] === "liquid" && labelled(r[0]));
  return {
    agree: rereadMean(out.agree.mean, out.agree.n, lab.filter((r) => r[1] >= 2).map((r) => Number(r[3]))),
    alone: rereadMean(out.alone.mean, out.alone.n, lab.filter((r) => r[1] < 2).map((r) => Number(r[3]))),
  };
}

export type OppsOwnCostSummary = { sessions: number; agree: number | null; alone: number | null; diff: number | null };
/** Over graded sessions that kept a re-read: the mean agreeing, alone and difference at the site's line. */
export function oppsOwnCostSummary(outcomes: ReadonlyArray<{ ownCost?: OppsOwnCost }>): OppsOwnCostSummary | null {
  const xs = outcomes.map((o) => o.ownCost).filter((x): x is OppsOwnCost => !!x);
  if (!xs.length) return null;
  const d = xs.filter((x) => x.agree.ownCost != null && x.alone.ownCost != null).map((x) => x.agree.ownCost! - x.alone.ownCost!);
  return {
    sessions: xs.length,
    agree: r6(mean(xs.map((x) => x.agree.ownCost).filter((v): v is number => v != null))),
    alone: r6(mean(xs.map((x) => x.alone.ownCost).filter((v): v is number => v != null))),
    diff: r6(mean(d)),
  };
}

export function oppsOwnCostLine(s: OppsOwnCostSummary | null | undefined, showMin = RECORD_SHOW_MIN): string | null {
  if (!s || s.sessions < showMin || s.agree == null) return null;
  return `At the site's own trading costs (${COST_WORDS}): agreeing BUYs ${pct(s.agree)} a name vs SPY over 20 sessions${s.alone != null ? `, BUYs alone ${pct(s.alone)}` : ""}${s.diff != null ? `, difference ${pct(s.diff)}` : ""}, over ${s.sessions} sessions. Shown for reading only; the registered figures are judged.`;
}

/** Every-listing record, one graded session: the judged arm (liquid BUYs) re-read; closes from the session's record. */
export function wideOwnCost(names: ReadonlyArray<readonly [string, string, number]>, closes: ReadonlyMap<string, number>): Reread {
  return reread(names.filter((x) => x[1] === "buyLiquid").map((x) => [x[0], x[2]] as const), closes);
}

export type WideOwnCostSummary = { sessions: number; recorded: number | null; ownCost: number | null };
export function wideOwnCostSummary(outcomes: ReadonlyArray<{ ownCost?: Reread }>): WideOwnCostSummary | null {
  const xs = outcomes.map((o) => o.ownCost).filter((x): x is Reread => !!x && x.n > 0 && x.ownCost != null);
  if (!xs.length) return null;
  return { sessions: xs.length, recorded: r6(mean(xs.map((x) => x.recorded!))), ownCost: r6(mean(xs.map((x) => x.ownCost!))) };
}

export function wideOwnCostLine(s: WideOwnCostSummary | null | undefined, showMin = RECORD_SHOW_MIN): string | null {
  if (!s || s.sessions < showMin || s.ownCost == null) return null;
  return ` At the site's own trading costs (${COST_WORDS}): liquid BUYs ${pct(s.ownCost)} a name vs SPY over 20 sessions, over ${s.sessions} sessions (reading only; the registered figure is judged).`;
}
