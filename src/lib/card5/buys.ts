// card5: the arithmetic of 2026-12-31-card5-btc15-after-fees-forward. Pure. Nothing here knows how a window ended but `cellOf` and
// `alsoOf`, which only the judge calls, on its day.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { onceCell, rd, type DayValue, type OnceCell } from "../algo11/cells.ts";
import { kalshiOrderFee } from "../bets.ts";
import { JUDGE, RULE } from "./ids.ts";

export type Side = "yes" | "no";
export type Quote = { bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null };
const EPS = 1e-9;
const num = (x: unknown): number | null => { const n = typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x) : NaN; return Number.isFinite(n) ? n : null; };

/** One market of an exchange answer: its bid and ask with the number on offer. A bid of 0 or an ask of 1 is no quote on that side. */
export function quoteOf(json: unknown, ticker: string): Quote | null {
  const markets = (json as { markets?: unknown } | null)?.markets;
  const m = Array.isArray(markets) ? (markets as Array<Record<string, unknown>>).find((x) => x?.ticker === ticker) : undefined;
  if (!m) return null;
  const bid = num(m.yes_bid_dollars), ask = num(m.yes_ask_dollars), size = (x: unknown) => { const n = num(x); return n != null && n > 0 ? n : null; };
  return { bid: bid != null && bid > 0 && bid < 1 ? bid : null, ask: ask != null && ask > 0 && ask < 1 ? ask : null, bidSize: size(m.yes_bid_size_fp), askSize: size(m.yes_ask_size_fp) };
}
/** The fee on one contract of an order of ten: Kalshi's 7% x price x (1 - price), rounded up to a cent on the order. */
export const feeEach = (price: number): number => (kalshiOrderFee(price, RULE.contracts) ?? 0) / RULE.contracts;
/** What a side costs and how many are on offer: "no" is bought at 1 less the bid. */
export function offer(q: Quote, side: Side): { price: number | null; size: number | null } {
  return side === "yes" ? { price: q.ask, size: q.askSize } : { price: q.bid == null ? null : Math.round((1 - q.bid) * 1e6) / 1e6, size: q.bidSize };
}
const left = (p: number, side: Side, price: number) => (side === "yes" ? p : 1 - p) - price - feeEach(price);
/** The highest whole cent at which the chance still leaves 2 cents after the fee. */
export function payUpTo(p: number, side: Side): number | null {
  for (let c = 99; c >= 1; c--) if (left(p, side, c / 100) >= RULE.leaves - EPS) return c / 100;
  return null;
}
export type Call = { side: Side; price: number; payUpTo: number } | { side: null; why: string };
/** Whether the first price calls for a buy, and of which side. */
export function callOf(p: number, q: Quote): Call {
  if (!(p >= 0 && p <= 1)) return { side: null, why: "no chance of ours" };
  if (q.bid == null || q.ask == null) return { side: null, why: "no bid or no ask" };
  if (q.ask - q.bid > RULE.maxSpread + EPS || q.ask < q.bid) return { side: null, why: "bid and ask too far apart" };
  const open = (["yes", "no"] as const).map((side) => ({ side, ...offer(q, side) })).filter((o) => o.price! >= RULE.minPrice - EPS && o.price! <= RULE.maxPrice + EPS);
  if (!open.length) return { side: null, why: "price outside 5 to 95 cents" };
  const good = open.filter((o) => left(p, o.side, o.price!) >= RULE.leaves - EPS).sort((a, b) => left(p, b.side, b.price!) - left(p, a.side, a.price!));
  if (!good.length) return { side: null, why: "our chance leaves under 2 cents" };
  const best = good.find((o) => o.size != null && o.size >= RULE.contracts), max = best ? payUpTo(p, best.side) : null;
  if (!best) return { side: null, why: "fewer than 10 on offer" };
  return max == null ? { side: null, why: "our chance leaves under 2 cents" } : { side: best.side, price: best.price!, payUpTo: max };
}
/** What the called side costs at the later price, or why nothing is bought. */
export function buyOf(call: { side: Side; payUpTo: number }, later: Quote | null, waitedSec: number | null): { price: number; fee: number } | { price: null; why: string } {
  if (!later || waitedSec == null) return { price: null, why: "no later price" };
  if (waitedSec < RULE.laterFromSec || waitedSec > RULE.laterToSec) return { price: null, why: "later price read too soon or too late" };
  const o = offer(later, call.side);
  if (o.price == null) return { price: null, why: "nothing on offer later" };
  if (o.price > call.payUpTo + EPS) return { price: null, why: "the price had gone" };
  if (o.size == null || o.size < RULE.contracts) return { price: null, why: "fewer than 10 on offer later" };
  return { price: o.price, fee: feeEach(o.price) };
}

// ---------------------------------------------------------------- the judge's day
export type Ended = { day: string; side: Side; firstPrice: number; price: number | null; fee: number | null; yes: boolean; /** our starting price over the bet's target price, less 1 */ off: number | null };
const gain = (r: { side: Side; yes: boolean }, price: number, fee: number) => ((r.side === "yes") === r.yes ? 1 : 0) - price - fee;
type Bought = Ended & { price: number; fee: number };
const bought = (rows: readonly Ended[]) => rows.filter((r): r is Bought => r.price != null && r.fee != null);
export const gains = (rows: readonly Ended[]): DayValue[] => bought(rows).map((r) => ({ day: r.day, d: gain(r, r.price, r.fee) }));
export function cellOf(rows: readonly Ended[]): OnceCell {
  const c = onceCell(gains(rows), { rows: JUDGE.buys, days: JUDGE.days, t: JUDGE.t });
  return { ...c, otherwise: c.meanD != null && c.meanD < 0 && c.t != null && c.t <= JUDGE.losesAt ? "LOSES MONEY" : "DID NOT PASS" };
}
/** Beside the verdict, no bar of its own. `rows`: every call whose window has a result. */
export function alsoOf(rows: readonly Ended[]) {
  const part = (xs: readonly DayValue[]) => { const c = onceCell(xs, { rows: 1, days: 1, t: 0 }); return { buys: c.rows, days: c.dueDays, mean: rd(c.meanD, 4), t: rd(c.t, 2) }; };
  const first = (xs: readonly Ended[]) => part(xs.map((r) => ({ day: r.day, d: gain(r, r.firstPrice, feeEach(r.firstPrice)) })));
  const got = bought(rows), paid = got.reduce((a, r) => a + r.price + r.fee, 0), won = got.reduce((a, r) => a + gain(r, r.price, r.fee), 0);
  const off = got.flatMap((r) => (r.off == null ? [] : [Math.abs(r.off)])).sort((a, b) => a - b);
  const where = (f: (r: Bought) => boolean) => part(gains(got.filter(f)));
  return {
    note: "no verdict; for a contract that pays $1", atFirstPrice: first(got), notBoughtAtFirstPrice: first(rows.filter((r) => r.price == null)),
    perDollarPutIn: paid > 0 ? rd(won / paid, 4) : null, yes: where((r) => r.side === "yes"), no: where((r) => r.side === "no"),
    under20: where((r) => r.price < 0.2), from20to80: where((r) => r.price >= 0.2 && r.price <= 0.8), over80: where((r) => r.price > 0.8),
    startFromTarget: { buys: off.length, middle: rd(off[Math.floor(off.length / 2)], 6), widestTenth: rd(off[Math.floor(off.length * 0.9)], 6) },
  };
}
