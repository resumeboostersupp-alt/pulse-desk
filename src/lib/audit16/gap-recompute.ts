// audit16 (formulas, the cross-exchange gap after fees): the gap list's figures by the site's own functions
// (bets-strategy.ts crossLegs, pairBest, fieldFee) against plain SQL with the exchanges' published fees
// (gap-recompute.server.ts), and the one-winner fields' figure before audit16 (Kalshi's rate unrounded, Polymarket free)
// beside the published one. Pure: gap-recompute.test.ts pins it on made-up rows, the server half reads the stored ones.
import { crossLegs, fieldFee, pairBest } from "../bets-strategy.ts";

/** One stored cross pair with SQL's figures: net after one-contract fees (the list) and pays after 100-contract fees (the board). */
export type GapPairRow = { kId: string; pId: string; kBid: number; kAsk: number; kRate: number | null; pBid: number; pAsk: number; pRate: number | null; sqlNet1: number; sqlPays100: number };
/** One stored one-winner field with SQL's published-fee net and the pre-audit16 net. */
export type FieldRow = { venue: string; event: string; bids: number[]; rates: Array<number | null>; sqlNet: number; oldNet: number };

export type GapCheck = {
  pairs: number;
  gapped: number;
  mismatches: Array<{ kId: string; pId: string; what: "list net" | "board pays"; page: number; recomputed: number }>;
  fields: { checked: number; mismatches: Array<{ venue: string; event: string; page: number; recomputed: number }>; shownPayingBefore: number; payingNow: number; examples: Array<{ venue: string; event: string; oldNet: number; net: number }> };
};

/** A thousandth of a cent: float sums differ below it. */
export const GAP_TOL = 1e-7;

export function compareGaps(pairs: readonly GapPairRow[], fields: readonly FieldRow[]): GapCheck {
  const mismatches: GapCheck["mismatches"] = [];
  let gapped = 0;
  for (const r of pairs) {
    const list = crossLegs(r.kBid, r.kAsk, r.kRate, r.pBid, r.pAsk, r.pRate);
    if (list.gap > 0) {
      gapped++;
      if (!(Math.abs(list.net - r.sqlNet1) <= GAP_TOL)) mismatches.push({ kId: r.kId, pId: r.pId, what: "list net", page: list.net, recomputed: r.sqlNet1 });
    }
    const board = pairBest({ venue: "kalshi", bid: r.kBid, ask: r.kAsk, feeRate: r.kRate }, { venue: "polymarket", bid: r.pBid, ask: r.pAsk, feeRate: r.pRate }, 100);
    if (board && !(Math.abs(board.pays - r.sqlPays100) <= GAP_TOL)) mismatches.push({ kId: r.kId, pId: r.pId, what: "board pays", page: board.pays, recomputed: r.sqlPays100 });
  }
  const fm: GapCheck["fields"]["mismatches"] = [];
  const examples: GapCheck["fields"]["examples"] = [];
  let before = 0;
  let now = 0;
  for (const f of fields) {
    const sum = f.bids.reduce((a, b) => a + b, 0);
    const net = sum - 1 - fieldFee(f.venue, f.bids.map((bid, i) => ({ bid, rate: f.rates[i] ?? null })));
    if (!(Math.abs(net - f.sqlNet) <= GAP_TOL * Math.max(1, f.bids.length))) fm.push({ venue: f.venue, event: f.event, page: net, recomputed: f.sqlNet });
    // Above a billionth of a dollar: a sum of bids can sit a float's width off zero.
    if (f.oldNet > 1e-9) before++;
    if (net > 1e-9) now++;
    if (f.oldNet > 1e-9 && !(net > 1e-9) && examples.length < 12) examples.push({ venue: f.venue, event: f.event.slice(0, 80), oldNet: f.oldNet, net });
  }
  return { pairs: pairs.length, gapped, mismatches: mismatches.slice(0, 50), fields: { checked: fields.length, mismatches: fm.slice(0, 50), shownPayingBefore: before, payingNow: now, examples } };
}
