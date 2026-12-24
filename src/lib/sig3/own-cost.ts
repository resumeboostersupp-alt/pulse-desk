// sig3 (register 2026-12-24-sig3-own-cost-reread, owner yes 2026-12-24): the stock buy records re-read at the site's own
// cost line. Descriptive: it decides nothing, and the registered figures stay as they are.
//   Records charge 1% a round trip under $5 and 0.5% otherwise (screener-opps.ts oppCost, screener-forward.ts cost).
//   The site's own line: 2% under $5, 1% from $5 to under $10, 0.5% at $10 or more.
// Per name: recorded excess + record cost - site cost, both at the session's recorded close.

export const recordCost = (close: number): number => (close < 5 ? 0.01 : 0.005);
export const siteCost = (close: number): number => (close < 5 ? 0.02 : close < 10 ? 0.01 : 0.005);
/** How much more the site's line charges than the record for a name at this close (0 at $10 or more). */
export const extraCost = (close: number): number => siteCost(close) - recordCost(close);

export type Reread = { n: number; under10: number; recorded: number | null; ownCost: number | null };
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r6 = (x: number | null) => (x == null ? null : Math.round(x * 1e6) / 1e6);

/** One group of labelled names ([symbol, excess after the record's cost]) with each name's recorded close. */
export function reread(names: ReadonlyArray<readonly [string, number]>, closeOf: ReadonlyMap<string, number>): Reread {
  const rec: number[] = [];
  const own: number[] = [];
  let under10 = 0;
  for (const [s, x] of names) {
    const c = closeOf.get(s);
    if (!(typeof x === "number" && Number.isFinite(x)) || !(c != null && c > 0)) continue;
    rec.push(x);
    own.push(x - extraCost(c));
    if (c < 10) under10++;
  }
  return { n: rec.length, under10, recorded: r6(mean(rec)), ownCost: r6(mean(own)) };
}

/**
 * A group's mean when the outcome keeps only the mean (Opportunities): the recorded mean less the mean extra cost over
 * the group's labelled names. `exact` when those names number the outcome's own n.
 */
export function rereadMean(recorded: number | null, n: number, labelledCloses: readonly number[]): { recorded: number | null; ownCost: number | null; n: number; under10: number; exact: boolean } {
  const extra = mean(labelledCloses.map(extraCost));
  return { recorded, ownCost: recorded == null || extra == null ? recorded : r6(recorded - extra), n, under10: labelledCloses.filter((c) => c < 10).length, exact: labelledCloses.length === n };
}
