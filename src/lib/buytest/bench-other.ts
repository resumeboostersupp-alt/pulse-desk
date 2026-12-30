// buytest2: the bench's smaller parts, for markets where the site holds closes only (coins, currencies, commodities) and
// for bets. Rules: research/buytest/bench-rules.md, last two sections. Pure.
// NOT covered, because nothing stored allows it: coins that died, interest on currency pairs, past prices by commodity
// contract (a joined chart is refused, not guessed at), how much stood at a price on Polymarket's lists, and the place of
// a resting order in its line.
import { legFee } from "../bets-strategy.ts";

export const OTHER = { coinWait: 60 * 60_000, quoteWait: 60 * 60_000, shares: 100, cost: { coin: 0.01, "small coin": 0.02, "main currency": 0.0005, currency: 0.002, "thin currency": 0.005, commodity: 0.001 } } as const;
export type CloseRow = { at: number; c: number; contract?: string | null };
export type CloseResult = { state: "bought" | "refused" | "open"; why: string | null; first: number | null; last: number | null; changes: number; before: number | null; after: number | null };

/**
 * REPLACED by runCloses in closes.ts (strat1). It counts rows and not days, takes faulty prints for prices, leaves a call
 * open for ever when its contract stops, and has no opponents. Kept only so that the registered comparison can be run again.
 * One buy held `hold` closes. `rows`: the closes in order. For a commodity each row says which contract was in front that
 * day, and `contracts` holds each contract's own closes by time.
 */
export function priceCloses(kind: "coin" | "currency" | "commodity", rows: readonly CloseRow[], seenAt: number, hold: number, cost: number, contracts: Readonly<Record<string, ReadonlyMap<number, number>>> = {}): CloseResult {
  const out = (state: CloseResult["state"], why: string | null, x: Partial<CloseResult> = {}): CloseResult => ({ state, why, first: null, last: null, changes: 0, before: null, after: null, ...x });
  const i = rows.findIndex((r) => (kind === "coin" ? r.at >= seenAt + OTHER.coinWait : r.at > seenAt));
  if (i < 0) return out("open", "not started");
  const z = i + hold;
  if (z >= rows.length) return out("open", "not over", { first: rows[i].at });
  const once = (1 - cost / 2) / (1 + cost / 2);
  if (kind !== "commodity") { const g = rows[z].c / rows[i].c; return out("bought", null, { first: rows[i].at, last: rows[z].at, before: g - 1, after: g * once - 1 }); }
  if (rows.slice(i, z + 1).some((r) => !r.contract)) return out("refused", "no contract");
  const close = (k: string, at: number) => contracts[k]?.get(at);
  let mine = rows[i].contract as string, p = close(mine, rows[i].at), g = 1, changes = 0;
  if (!p) return out("refused", "no price for the front contract");
  for (let t = i + 1; t <= z; t++) {
    const front = rows[t].contract as string;
    if (front === mine) continue;
    const old = close(mine, rows[t].at), fresh = close(front, rows[t].at);
    if (old && fresh) { g *= old / p; p = fresh; mine = front; changes++; }
  }
  const q = close(mine, rows[z].at);
  if (!q) return out("open", "no price yet", { first: rows[i].at, changes });
  g *= q / p;
  return out("bought", null, { first: rows[i].at, last: rows[z].at, changes, before: g - 1, after: g * once ** (changes + 1) - 1 });
}

export type Quote = { at: number; bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null };
export type Leg = { quotes: readonly Quote[]; seenAt: number; side: "yes" | "no"; venue: string; rate?: number | null; settled?: { at: number; yes: boolean } | null };
export type BetResult = { state: "bought" | "no price" | "no pair" | "open"; at: number | null; price: number | null; shares: number; filled: boolean; group: "all" | "part" | "size not known" | null; fee: number | null; result: number | null; overCost: number | null; overCash: number | null };
const NONE: BetResult = { state: "no price", at: null, price: null, shares: 0, filled: false, group: null, fee: null, result: null, overCost: null, overCash: null };
const bills = (rate: number, from: number, to: number) => (1 + rate) ** ((to - from) / 86_400_000 / 365) - 1;

export function priceBet(x: Leg, rate: number | null = null, most: number = OTHER.shares): BetResult {
  const ok = (p: number | null): p is number => p != null && p > 0 && p < 1;
  const q = x.quotes.find((z) => z.at >= x.seenAt && z.at <= x.seenAt + OTHER.quoteWait && ok(z.bid) && ok(z.ask) && z.bid <= z.ask);
  const there = q ? (x.side === "yes" ? q.askSize : q.bidSize) : null;
  if (!q || there === 0) return NONE;
  const price = x.side === "yes" ? (q.ask as number) : Math.round((1 - (q.bid as number)) * 1e6) / 1e6;
  const shares = there == null ? most : Math.min(most, there), fee = legFee(x.venue, price, x.rate, shares), cost = price + fee;
  const r: BetResult = { ...NONE, state: "open", at: q.at, price, shares, filled: there != null, group: there == null ? "size not known" : there >= most ? "all" : "part", fee };
  if (!x.settled) return r;
  const result = (x.settled.yes === (x.side === "yes") ? 1 : 0) - cost;
  return { ...r, state: "bought", result, overCost: result / cost, overCash: rate == null ? null : result / cost - bills(rate, q.at, x.settled.at) };
}
/** Two halves that pay together: both must be had, for as many shares as the smaller has. */
export function pricePair(a: Leg, b: Leg, rate: number | null = null): BetResult {
  const one = priceBet(a, rate), two = priceBet(b, rate);
  if (one.state === "no price" || two.state === "no price") return { ...NONE, state: "no pair" };
  const shares = Math.min(one.shares, two.shares), x = priceBet(a, rate, shares), y = priceBet(b, rate, shares), filled = x.filled && y.filled;
  const price = (x.price as number) + (y.price as number), fee = (x.fee as number) + (y.fee as number), at = Math.min(x.at as number, y.at as number);
  const r: BetResult = { ...NONE, state: "open", at, price, shares, filled, group: !filled ? "size not known" : shares >= OTHER.shares ? "all" : "part", fee };
  if (!a.settled || !b.settled) return r;
  const result = (x.result as number) + (y.result as number), cost = price + fee;
  return { ...r, state: "bought", result, overCost: result / cost, overCash: rate == null ? null : result / cost - bills(rate, at, Math.max(a.settled.at, b.settled.at)) };
}
/** An order to buy Yes left at `limit`: filled by the first later trade UNDER it. A trade at it proves nothing. */
export const restingFill = (limit: number, placedAt: number, trades: ReadonlyArray<{ at: number; price: number }>): number | null => trades.find((t) => t.at > placedAt && t.price < limit - 1e-9)?.at ?? null;
