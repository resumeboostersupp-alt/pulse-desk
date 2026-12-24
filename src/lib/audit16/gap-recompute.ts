// audit16 (formulas, the cross-exchange gap after fees): the gap list's figures by the site's own functions
// (bets-strategy.ts crossLegs, pairBest, fieldFee) against plain SQL with the exchanges' published fees
// (gap-recompute.server.ts), and the one-winner fields' figure before audit16 (Kalshi's rate unrounded, Polymarket free)
// beside the published one. Pure: gap-recompute.test.ts pins it on made-up rows, the server half reads the stored ones.
import { crossAtSize, crossLegs, fieldFee, LIST_CONTRACTS, pairBest } from "../bets-strategy.ts";

/** One stored cross pair with SQL's figures: net after one-contract fees (the list) and pays after 100-contract fees (the board). */
export type GapPairRow = { kId: string; pId: string; kBid: number; kAsk: number; kRate: number | null; pBid: number; pAsk: number; pRate: number | null; sqlNet1: number; sqlPays100: number };
/** One stored one-winner field with SQL's published-fee net and the pre-audit16 net. */
/** audit21: sqlNet is on 100 sets a leg (the list's figure since audit21), sqlNet1 on one set (optional: rows read before audit21 lack it). */
export type FieldRow = { venue: string; event: string; bids: number[]; rates: Array<number | null>; sqlNet: number; sqlNet1?: number; oldNet: number };

export type GapCheck = {
  pairs: number;
  gapped: number;
  mismatches: Array<{ kId: string; pId: string; what: "list net" | "board pays"; page: number; recomputed: number }>;
  fields: { checked: number; mismatches: Array<{ venue: string; event: string; page: number; recomputed: number }>; shownPayingBefore: number; payingNow: number; examples: Array<{ venue: string; event: string; oldNet: number; net: number }>; /** audit21: fields that pay on 100 sets a leg but are eaten on one set (the one figure's evidence, as `sizes` for pairs). */ eatenOnOne?: number };
  /**
   * audit17 (formulas: one figure or two): the list's net is a one-contract order on each leg, the board's pays a
   * 100-contract one; Kalshi rounds each order's fee up to the cent, so one contract pays up to a cent a leg more. How
   * many pairs leave money on one figure and not the other, with up to 12 examples: the evidence for which to show.
   */
  sizes: { listPays: number; boardPays: number; disagree: number; examples: Array<{ kId: string; pId: string; net1: number; pays100: number }> };
  /**
   * audit20 (owner 2026-12-24: one figure): the list's figure (crossAtSize, one order a leg of 100) against the board's
   * (pairBest at 100) on every gapped pair. Both are the same function now, so `differ` is 0 unless one of them moves.
   * `sizes` above stays the one-contract evidence (listPays there counts the hover note's figure).
   */
  oneFigure: { checked: number; differ: number };
};

/** A thousandth of a cent: float sums differ below it. */
export const GAP_TOL = 1e-7;

export function compareGaps(pairs: readonly GapPairRow[], fields: readonly FieldRow[]): GapCheck {
  const mismatches: GapCheck["mismatches"] = [];
  const sizes: GapCheck["sizes"] = { listPays: 0, boardPays: 0, disagree: 0, examples: [] };
  let gapped = 0;
  const oneFigure = { checked: 0, differ: 0 };
  for (const r of pairs) {
    const list = crossLegs(r.kBid, r.kAsk, r.kRate, r.pBid, r.pAsk, r.pRate);
    const best = pairBest({ venue: "kalshi", bid: r.kBid, ask: r.kAsk, feeRate: r.kRate }, { venue: "polymarket", bid: r.pBid, ask: r.pAsk, feeRate: r.pRate }, 100);
    const on1 = list.gap > 0 && list.net > 1e-9;
    const on100 = best != null && best.pays > 1e-9;
    if (on1) sizes.listPays++;
    if (on100) sizes.boardPays++;
    if (on1 !== on100) {
      sizes.disagree++;
      if (sizes.examples.length < 12) sizes.examples.push({ kId: r.kId, pId: r.pId, net1: list.gap > 0 ? list.net : 0, pays100: best?.pays ?? 0 });
    }
    if (list.gap > 0) {
      gapped++;
      // audit20: the list shows the 100-contract figure, so its SQL twin is the 100-contract one.
      const shown = crossAtSize(r.kBid, r.kAsk, r.kRate, r.pBid, r.pAsk, r.pRate)?.net ?? list.net;
      if (!(Math.abs(shown - r.sqlPays100) <= GAP_TOL)) mismatches.push({ kId: r.kId, pId: r.pId, what: "list net", page: shown, recomputed: r.sqlPays100 });
      oneFigure.checked++;
      if (!(best != null && Math.abs(shown - best.pays) <= GAP_TOL)) oneFigure.differ++;
    }
    const board = pairBest({ venue: "kalshi", bid: r.kBid, ask: r.kAsk, feeRate: r.kRate }, { venue: "polymarket", bid: r.pBid, ask: r.pAsk, feeRate: r.pRate }, 100);
    if (board && !(Math.abs(board.pays - r.sqlPays100) <= GAP_TOL)) mismatches.push({ kId: r.kId, pId: r.pId, what: "board pays", page: board.pays, recomputed: r.sqlPays100 });
  }
  const fm: GapCheck["fields"]["mismatches"] = [];
  const examples: GapCheck["fields"]["examples"] = [];
  let before = 0;
  let now = 0;
  let eatenOnOne = 0;
  for (const f of fields) {
    const sum = f.bids.reduce((a, b) => a + b, 0);
    // audit21 (owner yes 2026-12-24): the list's field figure is on LIST_CONTRACTS sets a leg, as its cross pairs' is.
    const legs = f.bids.map((bid, i) => ({ bid, rate: f.rates[i] ?? null }));
    const net = sum - 1 - fieldFee(f.venue, legs, LIST_CONTRACTS);
    if (!(Math.abs(net - f.sqlNet) <= GAP_TOL * Math.max(1, f.bids.length))) fm.push({ venue: f.venue, event: f.event, page: net, recomputed: f.sqlNet });
    if (net > 1e-9 && !(sum - 1 - fieldFee(f.venue, legs) > 1e-9)) eatenOnOne++;
    // Above a billionth of a dollar: a sum of bids can sit a float's width off zero.
    if (f.oldNet > 1e-9) before++;
    if (net > 1e-9) now++;
    if (f.oldNet > 1e-9 && !(net > 1e-9) && examples.length < 12) examples.push({ venue: f.venue, event: f.event.slice(0, 80), oldNet: f.oldNet, net });
  }
  return { pairs: pairs.length, gapped, mismatches: mismatches.slice(0, 50), fields: { checked: fields.length, mismatches: fm.slice(0, 50), shownPayingBefore: before, payingNow: now, examples, eatenOnOne }, sizes, oneFigure };
}
