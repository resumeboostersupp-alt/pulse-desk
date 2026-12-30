// What a bet really costs (kpm3-c, 2026-12-30): the price of a share with the exchange's own fee on it, for the size
// that can be had. One function for every surface: the board line, the event card, Questions, the opened question, Best
// bets and each leg of a pair (real-cost.test.ts draws them all from one quote and fails when two differ).
//   - The order is 100 shares, or as many as stand at the best price when that is fewer: past those the price is worse
//     and unknown, unless the book itself is given (`levels`), when the average price through it is used.
//   - The fee is bets-strategy.ts legFee: Kalshi's rate x shares x p x (1 - p), rounded UP to the cent once an order, so
//     a small order pays more a share; Polymarket's listed rate, 5% where the listing gives none.
//   - Where the shares on offer were never read (Polymarket's list has no sizes) it says "size not known".
// Shown figures only: no verdict, record, ranking or grader reads this file. Pure.
import { legFee } from "./bets-strategy.ts";

export const ORDER_SHARES = 100;
export type Level = { price: number; size: number };
export type RealCost = {
  /** The shares it is worked out for. */
  shares: number;
  /** The average price of a share, the fee on it, and the two together: also the chance at which it breaks even. */
  price: number;
  fee: number;
  cost: number;
  /** "all": the whole 100 can be had. "part": only `shares` can. "unknown": nobody told us how many stand there. */
  size: "all" | "part" | "unknown";
};

const EPS = 1e-9;
const ok = (p: number | null | undefined): p is number => p != null && Number.isFinite(p) && p > 0 && p < 1;
/** 1 - bid without floating dust (1 - 0.42 is 0.5800000000000001). */
const other = (p: number) => Math.round((1 - p) * 1e6) / 1e6;

/** One side at one price with `size` shares standing there (null: not read). null when nobody is selling. */
export function realCost(venue: string, price: number | null | undefined, size: number | null | undefined, feeRate: number | null | undefined, order = ORDER_SHARES): RealCost | null {
  if (!ok(price) || !(order > 0)) return null;
  const known = size != null && Number.isFinite(size) && size > 0;
  const shares = known ? Math.min(order, size) : order;
  const fee = legFee(venue, price, feeRate, shares);
  return { shares, price, fee, cost: price + fee, size: !known ? "unknown" : size >= order - EPS ? "all" : "part" };
}

/** The same, walking a book given level by level, best first: the average price, the fee charged on each level's fill. */
export function realCostOfBook(venue: string, levels: readonly Level[] | null | undefined, feeRate: number | null | undefined, order = ORDER_SHARES): RealCost | null {
  const book = (levels ?? []).filter((l) => ok(l.price) && l.size > 0).sort((a, b) => a.price - b.price);
  let shares = 0, paid = 0, fees = 0;
  for (const l of book) {
    const n = Math.min(l.size, order - shares);
    if (!(n > EPS)) break;
    shares += n;
    paid += n * l.price;
    fees += legFee(venue, l.price, feeRate, n) * n;
  }
  if (!(shares > 0)) return null;
  return { shares, price: paid / shares, fee: fees / shares, cost: (paid + fees) / shares, size: shares >= order - EPS ? "all" : "part" };
}

export type SizedQuote = { venue: string; bid: number | null | undefined; ask: number | null | undefined; bidSize?: number | null; askSize?: number | null; feeRate?: number | null };
/** Yes at the ask and No at one dollar less the bid. Both null when the bid is above the ask: that book cannot be read. */
export function realCosts(q: SizedQuote): { yes: RealCost | null; no: RealCost | null } {
  if (ok(q.bid) && ok(q.ask) && q.bid > q.ask + EPS) return { yes: null, no: null };
  return { yes: realCost(q.venue, q.ask, q.askSize, q.feeRate), no: ok(q.bid) ? realCost(q.venue, other(q.bid), q.bidSize, q.feeRate) : null };
}

const cents = (x: number) => `${(x * 100).toFixed(1)}¢`;
const count = (n: number) => (n >= 1 ? Math.floor(n + EPS).toLocaleString("en-US") : n.toFixed(2));
export const sizeSaid = (c: Pick<RealCost, "shares" | "size">): string => (c.size === "all" ? `for ${count(c.shares)} shares` : c.size === "part" ? `for the ${count(c.shares)} on offer` : `for ${count(c.shares)} shares, size not known`);
/** "47.8¢ with the fee, for 100 shares". */
export const realCostWords = (c: RealCost): string => `${cents(c.cost)} with the fee, ${sizeSaid(c)}`;

/** Both sides in one phrase; "" when nobody is selling either. */
export function bothCostWords(q: SizedQuote): string {
  const { yes, no } = realCosts(q);
  if (!yes || !no) return yes ? `Yes ${realCostWords(yes)}` : no ? `No ${realCostWords(no)}` : "";
  if (sizeSaid(yes) === sizeSaid(no)) return `Yes ${cents(yes.cost)}, No ${cents(no.cost)} with the fee, ${sizeSaid(yes)}`;
  return `Yes ${realCostWords(yes)}; No ${realCostWords(no)}`;
}

export const REAL_COST_TITLE = "What a share costs with the exchange's fee, buying 100 or as many as stand at the best price. It is also the chance at which the bet breaks even: it only makes money if it comes true more often than that. Kalshi rounds its fee up to the cent on each order, so a few shares cost more each. Where the exchange's list gives no sizes, the size is not known and a larger order may pay more.";
