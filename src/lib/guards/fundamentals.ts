// Guards on a company's parsed SEC figures before they are kept (pipeline4; called from company-fundamentals.server.ts,
// the one place sec-fundamentals:<SYM> is written, so Undervalued, Under $10, the squeeze watch and the growth card all
// read guarded counts). Pure.
import type { Bad } from "../ingest/door.ts";
import type { SplitLike } from "./jumps.ts";
import { figureProblem } from "./figures.ts";
import { filedSharesGuards, guardProblem, type FiledShares } from "./run.ts";

type CountsLike = {
  shares: { value: number; asOf: string; basis: string } | null;
  quarters: Array<{ end: string; sharesOutstanding: number | null }>;
};

/**
 * The parsed figures with every implausible share count taken out: the headline count when it fails a guard (range, or
 * a step from the count kept before that no split explains and this read does not confirm), and any quarter's count
 * outside the share-count range. Returns the turned-away counts for ingest_quarantine; the rest of the figures are kept.
 */
export function guardFiledCounts<F extends CountsLike>(symbol: string, f: F, prev: { value: number; asOf: string } | null, splits: readonly SplitLike[], held: number | null, now: number): { data: F; bad: Array<Bad<FiledShares>>; heldNow: number | null } {
  const bad: Array<Bad<FiledShares>> = [];
  let shares = f.shares;
  let heldNow: number | null = null;
  if (shares) {
    const row: FiledShares = { symbol, value: shares.value, asOf: shares.asOf, basis: shares.basis };
    const why = guardProblem(filedSharesGuards(prev, splits, held), row, { now });
    if (why) {
      bad.push({ row, reason: why });
      // Only a step is held for confirmation; an impossible count is never confirmed by reading it again.
      if (why.startsWith("guard share-step")) heldNow = shares.value;
      shares = null;
    }
  }
  const quarters = f.quarters.map((q) => {
    if (q.sharesOutstanding == null) return q;
    const why = figureProblem("share-count", q.sharesOutstanding, { now }, "shares");
    if (!why) return q;
    bad.push({ row: { symbol, value: q.sharesOutstanding, asOf: q.end, basis: "quarter" }, reason: `guard share-count: ${why}` });
    return { ...q, sharesOutstanding: null };
  });
  return { data: { ...f, shares, quarters }, bad, heldNow };
}
