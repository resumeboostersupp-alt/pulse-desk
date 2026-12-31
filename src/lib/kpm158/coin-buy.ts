// kpm158 (register 2026-12-30-kpm158-coins-own-chance-buy-shown): the group "Coins" of the own-chance BUYs, beside Props and
// Weather (buys14/own-buy.ts). It opens only after the live record has a recorded look that PASSES and the first reading kept in
// the store agrees; until then coinBuys (coin-buy.server.ts) answers null and every page draws what it drew before. No setting,
// key or date opens it. Never a stake, an amount or an order. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { centsWord, marketFlags, type Edge, type VerdictMarket } from "../bet-verdict.ts";
import { flagFor } from "../bet-models/mismatch.ts";
import { fillFor, type ShownVerdict } from "../bets6.ts";
import { withEdge } from "../buys14/own-buy.ts";
import { BUY_ENTRY, RULE } from "./ids.ts";
import type { CoinLine } from "./show.ts";

/** `venues`: the exchanges whose own flags paid in the reading that passed. */
export type CoinBuys = { venues: string[]; record: string; lines: ReadonlyMap<string, CoinLine> };
const MIN = 60_000, HOUR = 60 * MIN;

/** The edge of our chance on the quote now, or null when any condition of the entry's `row` is not met. */
export function coinEdge(m: VerdictMarket, buys: CoinBuys, now: number): Edge | null {
  const l = buys.lines.get(`${m.venue}|${m.id}`);
  if (!l || !buys.venues.includes(m.venue) || marketFlags(m, now).veto) return null;
  const made = now - Date.parse(l.at), quote = now - Date.parse(String(m.seenAt ?? "")), left = (Date.parse(l.settles) - now) / HOUR;
  if (!(made >= -MIN && made <= RULE.chanceMin * MIN) || !(quote >= -MIN && quote <= RULE.quoteMin * MIN) || !(left >= RULE.fromHours && left <= RULE.toHours)) return null;
  const f = flagFor(m.venue, l, { bid: m.bid, ask: m.ask, feeRate: m.feeRate ?? null });
  if (!f || fillFor(m, f.side)?.fills !== true) return null;
  return {
    kind: "own", side: f.side, edge: f.edge, price: f.price, fee: f.fee, cost: f.cost,
    reason: `our own chance ${(f.chance * 100).toFixed(1)}% for ${f.side === "yes" ? "Yes" : "No"} (from the coin's own prices, worked out ${Math.max(0, Math.round(made / MIN))} min ago, made without the bet's price) vs ${centsWord(f.cost)} with the fee: ${centsWord(f.edge)} after fees, ${centsWord(f.edgeNear)} at the range's near end`,
  };
}
/** The board's verdict with the group's edge beside its other edges. A veto, a thin book or a disagreement stands. */
export function withCoin(v: ShownVerdict, m: VerdictMarket, buys: CoinBuys, now: number): ShownVerdict {
  if (v.wasCall || (v.call === "NO BET" && v.edges.length)) return v;
  const e = coinEdge(m, buys, now);
  return e ? withEdge(v, m, e, buys.record, BUY_ENTRY) : v;
}
