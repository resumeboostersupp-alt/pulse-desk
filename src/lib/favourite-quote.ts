// The money line under each of "The likeliest winners" (owner 2026-12-07: "include the spread on yes and no so we
// know which likely winners would make money"). Pure: no database, no network, so every rule is tested on made-up
// and documented exchange replies (favourite-quote.test.ts).
//
// What is here:
//   - the readers for the quote replies: Kalshi's market object (GET /markets?tickers=…: yes_bid/yes_ask/no_bid/no_ask
//     in dollars, their sizes, close_time and expected_expiration_time) and Polymarket's CLOB books (POST /books, one
//     book per outcome token) beside the gamma market (fee schedule, game start);
//   - the line itself: Yes and No bid/ask in cents, the spread, the depth at the ask, the taker fee, the break-even
//     chance and the return if right, and whether the price's own chance (the middle) clears the break-even;
//   - what makes a quote thin or stale, each reason named (spread, size, age), instead of one blanket chip;
//   - the close and the event date kept apart (a game on 7 December whose market closes on the 21st).
// Nothing here is a forecast, sizes a stake or advises anyone: it shows what the price and the costs imply.
import { kalshiOrderFee, kalshiRateOf } from "./bets.ts";
import { polymarketFee } from "./bets-strategy.ts";

// ------------------------------------------------------------------ the rules, each one named

/** A spread wider than this (4 cents) is hidden from the top list while "hide wide spreads" is on. The owner's example figure. */
export const WIDE_SPREAD = 0.04;
/** A quote read longer ago than this is stale: one missed half-hourly refresh. The same hour predict.ts uses (STALE_QUOTE_MS). */
export const STALE_MS = 60 * 60 * 1000;
/** Fewer contracts (Kalshi) or shares (Polymarket) than this at the best ask is a thin quote: a small order moves the price. */
export const THIN_SIZE = 100;
/**
 * The order the return and break-even are stated for: 100 contracts. Kalshi rounds its fee up to the cent per ORDER,
 * so one contract at 94 cents pays a whole cent (about 0.4 cents unrounded) and a hundred pay 40 cents (39.48 rounded up). The 100-contract
 * figure is the cheapest a buyer can do, so "makes money only if the true chance is above N" holds at every size; the
 * one-contract figure is shown beside it.
 */
export const ORDER_CONTRACTS = 100;
/** Polymarket's highest listed taker rate, used only when a market's own fee schedule could not be read. */
export const POLY_RATE_CEILING = 0.05;

const EPS = 1e-9;
const num = (x: unknown): number | null => {
  const n = typeof x === "string" && x.trim() !== "" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(n) ? n : null;
};
const unit = (x: unknown): number | null => {
  const v = num(x);
  return v != null && v >= 0 && v <= 1 ? v : null;
};
const iso = (x: unknown): string | null => {
  const t = typeof x === "string" ? Date.parse(x) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

// ------------------------------------------------------------------ one quote, both sides

/**
 * Both sides of one binary market as the exchange quotes them, in dollars a share (0.945 is 94.5 cents). A bid is what
 * a buyer stands ready to pay; an ask what a seller wants. null where the side has nobody on it.
 */
export type TwoSidedQuote = {
  yesBid: number | null;
  yesAsk: number | null;
  noBid: number | null;
  noAsk: number | null;
  /** Shares resting at the best Yes ask and the best No ask; null when the reply does not say. */
  yesAskSize: number | null;
  noAskSize: number | null;
  last: number | null;
  /** When the market stops trading, as the exchange gives it. */
  closeTime: string | null;
  /** When the event is expected to be decided (Kalshi expected_expiration_time; Polymarket the game start). */
  eventTime: string | null;
  /** When this quote was read (ISO). */
  readAt: string;
  /** Polymarket only: the market's own taker rate, 0 when it charges none, null when the listing could not be read. */
  feeRate?: number | null;
};

/**
 * Kalshi's market object (GET /markets?tickers=… or /markets/{ticker}) as a two-sided quote. Kalshi quotes both
 * sides: yes_bid_dollars, yes_ask_dollars, no_bid_dollars, no_ask_dollars ("0.9450"), with the older cent fields
 * (yes_bid: 94) still read. Buying No means selling Yes, so the No ask is 1 − the Yes bid; where the reply leaves the
 * No side out, it is worked out that way. Sizes: yes_ask_size_fp (or yes_ask_size) and, for the No ask, the size bid
 * for Yes (yes_bid_size_fp), which is what a No buyer trades against. Null for anything not a market.
 */
export function kalshiQuote(m: unknown, readAt: string): TwoSidedQuote | null {
  if (!m || typeof m !== "object") return null;
  const r = m as Record<string, unknown>;
  if (typeof r.ticker !== "string") return null;
  const dollars = (key: string) => unit(r[`${key}_dollars`]) ?? (num(r[key]) != null ? unit((num(r[key]) as number) / 100) : null);
  // 0 and 1 are "nobody there" on Kalshi (a bid of 0, an ask of 100).
  const side = (x: number | null, isAsk: boolean) => (x == null ? null : isAsk ? (x < 1 ? x : null) : x > 0 ? x : null);
  const yesBid = side(dollars("yes_bid"), false);
  const yesAsk = side(dollars("yes_ask"), true);
  const noBid = side(dollars("no_bid"), false) ?? (yesAsk != null ? round4(1 - yesAsk) : null);
  const noAsk = side(dollars("no_ask"), true) ?? (yesBid != null ? round4(1 - yesBid) : null);
  const size = (key: string) => num(r[`${key}_fp`]) ?? num(r[key]);
  return {
    yesBid,
    yesAsk,
    noBid,
    noAsk,
    yesAskSize: yesAsk != null ? size("yes_ask_size") : null,
    noAskSize: noAsk != null ? size("yes_bid_size") : null,
    last: dollars("last_price"),
    closeTime: iso(r.close_time),
    eventTime: iso(r.expected_expiration_time) ?? iso(r.occurrence_datetime),
    readAt,
  };
}

/** One CLOB book (POST https://clob.polymarket.com/books replies with a list of these): best bid, best ask and the size at the ask. */
export type BookTop = { bid: number | null; ask: number | null; askSize: number | null; bidSize: number | null };

/**
 * Polymarket's CLOB /books reply, by token id. Each book: { asset_id, bids: [{price, size}], asks: [{price, size}] }, prices
 * and sizes as strings. The order of the levels is not relied on: the best bid is the highest, the best ask the lowest.
 */
export function readBooks(body: unknown): Map<string, BookTop> {
  const out = new Map<string, BookTop>();
  for (const b of Array.isArray(body) ? (body as Array<Record<string, unknown>>) : []) {
    if (!b || typeof b !== "object") continue;
    const id = typeof b.asset_id === "string" ? b.asset_id : typeof b.asset_id === "number" ? String(b.asset_id) : "";
    if (!id) continue;
    const levels = (list: unknown) =>
      (Array.isArray(list) ? (list as Array<Record<string, unknown>>) : [])
        .map((l) => ({ price: unit(l?.price), size: num(l?.size) }))
        .filter((l): l is { price: number; size: number } => l.price != null && l.price > 0 && l.price < 1 && l.size != null && l.size > 0);
    const bids = levels(b.bids).sort((x, y) => y.price - x.price);
    const asks = levels(b.asks).sort((x, y) => x.price - y.price);
    out.set(id, { bid: bids[0]?.price ?? null, ask: asks[0]?.price ?? null, bidSize: bids[0]?.size ?? null, askSize: asks[0]?.size ?? null });
  }
  return out;
}

/** The Yes and No token ids of a gamma market (clobTokenIds, a JSON string or a list); null when it has none. */
export function tokensOf(market: unknown): { yes: string; no: string } | null {
  let t: unknown = (market as { clobTokenIds?: unknown } | null)?.clobTokenIds;
  try {
    if (typeof t === "string") t = JSON.parse(t);
  } catch {
    return null;
  }
  return Array.isArray(t) && t.length === 2 && t[0] && t[1] ? { yes: String(t[0]), no: String(t[1]) } : null;
}

/** A gamma market's own taker rate: 0 when fees are off, the schedule's rate when on, null when the listing does not say. */
export function polyRateOf(market: unknown): number | null {
  const m = market as { feesEnabled?: unknown; feeSchedule?: { rate?: unknown; exponent?: unknown } | null } | null;
  if (!m || typeof m !== "object") return null;
  if (m.feesEnabled === false) return 0;
  // The listing's schedule carries an exponent; every live listing read on 2026-12-08 (100 of the busiest) had 1, the
  // rate x p x (1 - p) shape polymarketFee works out. A listing with any other exponent is a different fee curve, so
  // its rate is not read as this one's (math audit 2026-12-08).
  const exp = m.feeSchedule?.exponent;
  if (exp != null && num(exp) !== 1) return null;
  const rate = num(m.feeSchedule?.rate);
  if (m.feesEnabled === true && rate != null && rate >= 0 && rate < 1) return rate;
  return null;
}

/**
 * A Polymarket market as a two-sided quote: the Yes token's book and the No token's book, each read on its own (the
 * No book is a real book on Polymarket, not 1 − Yes, though the two are kept in line by the exchange's matching). A
 * side missing from its own book falls back to the mirror of the other token's (No ask = 1 − Yes bid).
 */
export function polymarketQuote(market: unknown, books: Map<string, BookTop>, readAt: string): TwoSidedQuote | null {
  const tokens = tokensOf(market);
  if (!tokens) return null;
  const y = books.get(tokens.yes);
  const n = books.get(tokens.no);
  if (!y && !n) return null;
  const m = market as Record<string, unknown>;
  const yesBid = y?.bid ?? (n?.ask != null ? round4(1 - n.ask) : null);
  const yesAsk = y?.ask ?? (n?.bid != null ? round4(1 - n.bid) : null);
  const noBid = n?.bid ?? (y?.ask != null ? round4(1 - y.ask) : null);
  const noAsk = n?.ask ?? (y?.bid != null ? round4(1 - y.bid) : null);
  return {
    yesBid,
    yesAsk,
    noBid,
    noAsk,
    yesAskSize: y?.ask != null ? y.askSize : n?.bidSize ?? null,
    noAskSize: n?.ask != null ? n.askSize : y?.bidSize ?? null,
    last: unit(m.lastTradePrice),
    closeTime: iso(m.endDate) ?? iso(m.end_date_iso),
    eventTime: iso(m.gameStartTime) ?? iso(m.eventStartTime),
    readAt,
    feeRate: polyRateOf(market),
  };
}

/**
 * The stored list's quote for one market (Yes bid and ask and their sizes, as the bets table keeps them), used when the
 * live read did not answer. No ask = 1 − Yes bid; the size a No buyer meets is the size bid for Yes.
 */
export function storedQuote(s: { bid: number | null; ask: number | null; bidSize?: number | null; askSize?: number | null; closesAt: string | null; readAt: string | null; feeRate?: number | null }): TwoSidedQuote {
  const bid = s.bid != null && s.bid > 0 && s.bid < 1 ? s.bid : null;
  const ask = s.ask != null && s.ask > 0 && s.ask < 1 ? s.ask : null;
  return {
    yesBid: bid,
    yesAsk: ask,
    noBid: ask != null ? round4(1 - ask) : null,
    noAsk: bid != null ? round4(1 - bid) : null,
    yesAskSize: ask != null ? s.askSize ?? null : null,
    noAskSize: bid != null ? s.bidSize ?? null : null,
    last: null,
    closeTime: s.closesAt,
    eventTime: null,
    readAt: s.readAt ?? "",
    feeRate: s.feeRate,
  };
}

function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

// ------------------------------------------------------------------ the line

export type Thin = "no ask" | "one-sided" | "wide" | "small" | "stale";
export const THIN_WORDS: Record<Thin, string> = {
  "no ask": "nobody is selling the favourite",
  "one-sided": "nobody is bidding for it",
  wide: `buyers and sellers more than ${Math.round(WIDE_SPREAD * 100)} cents apart`,
  small: `fewer than ${THIN_SIZE} on offer at the ask`,
  stale: `quote read over ${Math.round(STALE_MS / 60000)} minutes ago`,
};

export type FavouriteLine = {
  side: "yes" | "no";
  /** The favourite's own bid and ask (its side), in dollars. */
  bid: number | null;
  ask: number | null;
  /** The middle of the favourite's bid and ask: the price's own chance; null without both. */
  mid: number | null;
  spread: number | null;
  /** Shares on offer at the favourite's ask. */
  depth: number | null;
  /** Taker fee per contract on a 100-contract order and on a single contract, in dollars. */
  fee: number | null;
  feeOne: number | null;
  /** Ask plus fee per contract (100-contract order): the chance the favourite must truly have to break even. */
  breakEven: number | null;
  breakEvenOne: number | null;
  /** What a dollar returns if the favourite wins, after the fee (100-contract order, and one contract). */
  returns: number | null;
  returnsOne: number | null;
  /** The middle is below the break-even: at this price, a buyer loses on average if the price's own chance is right. */
  losesOnAverage: boolean | null;
  /** How far the middle sits above (+) or below (−) the break-even, in points of chance. */
  margin: number | null;
  /** The fee basis, for the note: "kalshi", Polymarket at the listing's rate, or at the ceiling because it was not read. */
  feeBasis: "kalshi" | "polymarket listed" | "polymarket ceiling";
  thin: Thin[];
  ageMs: number | null;
};

/**
 * The money line for buying the favourite at the ask. `side` is which side the favourite is ("yes" when the Yes price is
 * the likelier, "no" otherwise). Kalshi's taker fee: ceil(0.07 × C × P × (1 − P)) cents per order (bets.ts
 * kalshiOrderFee); Polymarket's: rate × P × (1 − P) per share at the market's listed rate (bets-strategy.ts polymarketFee).
 * The return is (1 − ask − fee) / (ask + fee): a share pays $1 if right. The break-even is ask + fee, because a share
 * bought for that pays back exactly what it cost on average only if it comes true that often.
 */
export function favouriteLine(venue: string, side: "yes" | "no", q: TwoSidedQuote, now: number): FavouriteLine {
  const bid = side === "yes" ? q.yesBid : q.noBid;
  const ask = side === "yes" ? q.yesAsk : q.noAsk;
  const depth = side === "yes" ? q.yesAskSize : q.noAskSize;
  const mid = bid != null && ask != null && ask >= bid ? (bid + ask) / 2 : null;
  const spread = bid != null && ask != null && ask >= bid ? round4(ask - bid) : null;
  const kalshi = venue === "kalshi";
  const rate = kalshi ? null : q.feeRate ?? POLY_RATE_CEILING;
  const feeFor = (contracts: number): number | null => {
    if (ask == null || !(ask > 0 && ask < 1)) return null;
    if (kalshi) {
      // The series' own rate when the stored row carries one (dataaudit3 item 5), else 0.07.
      const order = kalshiOrderFee(ask, contracts, kalshiRateOf(q.feeRate));
      return order == null ? null : order / contracts;
    }
    return polymarketFee(ask, rate);
  };
  const fee = feeFor(ORDER_CONTRACTS);
  const feeOne = feeFor(1);
  const be = (f: number | null) => (ask != null && f != null ? ask + f : null);
  const ret = (f: number | null) => (ask != null && f != null && ask + f > 0 ? (1 - ask - f) / (ask + f) : null);
  const breakEven = be(fee);
  const readMs = Date.parse(q.readAt);
  const ageMs = Number.isFinite(readMs) ? Math.max(0, now - readMs) : null;
  const thin: Thin[] = [];
  if (ask == null) thin.push("no ask");
  if (bid == null) thin.push("one-sided");
  if (spread != null && spread > WIDE_SPREAD + EPS) thin.push("wide");
  if (ask != null && depth != null && depth < THIN_SIZE) thin.push("small");
  if (ageMs == null || ageMs > STALE_MS) thin.push("stale");
  return {
    side,
    bid,
    ask,
    mid,
    spread,
    depth,
    fee,
    feeOne,
    breakEven,
    breakEvenOne: be(feeOne),
    returns: ret(fee),
    returnsOne: ret(feeOne),
    losesOnAverage: mid != null && breakEven != null ? mid < breakEven - EPS : null,
    margin: mid != null && breakEven != null ? mid - breakEven : null,
    feeBasis: kalshi ? "kalshi" : q.feeRate != null ? "polymarket listed" : "polymarket ceiling",
    thin,
    ageMs,
  };
}

/** The plain verdict under a row. Never "buy": what the price and the costs imply, and nothing more. */
export function verdictOf(line: FavouriteLine): string {
  if (line.breakEven == null) return "Nobody is selling the favourite right now, so there is no price to work from.";
  const n = (line.breakEven * 100).toFixed(1);
  const head = `Makes money only if the true chance is above ${n}%.`;
  if (line.losesOnAverage == null) return `${head} With no bid, the price gives no chance of its own to compare.`;
  return line.losesOnAverage
    ? `${head} The price's own chance (${(line.mid! * 100).toFixed(1)}%) is below what you'd pay: loses on average at this price.`
    : `${head} The price's own chance (${(line.mid! * 100).toFixed(1)}%) is ${(line.margin! * 100).toFixed(1)} points above it; the price is the only estimate here.`;
}

/** Hidden from the top list? Stale quotes are, unless "show thin quotes" is on; wide spreads only while "hide wide" is on. */
export function hiddenRow(line: FavouriteLine, opts: { showThin: boolean; hideWide: boolean }): boolean {
  if (!opts.showThin && (line.thin.includes("stale") || line.thin.includes("no ask"))) return true;
  if (opts.hideWide && (line.spread == null || line.spread > WIDE_SPREAD + EPS)) return true;
  return false;
}

// ------------------------------------------------------------------ the close and the event

export type CloseInfo = {
  /** When trading stops. */
  closeTime: string | null;
  /** When the event is expected to be decided, when the exchange says and it differs from the close by an hour or more. */
  eventTime: string | null;
  /** True when the close is a day or more after the event: the market stays listed until it is settled, not until the game. */
  closesLate: boolean;
};

/**
 * Keeps the close and the event apart. Kalshi game markets close up to two weeks after the game (close_time) while
 * expected_expiration_time is the game; "closes in 14 days" on game day reads as wrong. Only a difference of an hour
 * or more is shown.
 */
export function closeInfo(closeTime: string | null, eventTime: string | null): CloseInfo {
  const c = closeTime ? Date.parse(closeTime) : NaN;
  const e = eventTime ? Date.parse(eventTime) : NaN;
  if (!Number.isFinite(e) || (Number.isFinite(c) && Math.abs(c - e) < 3600000)) return { closeTime, eventTime: null, closesLate: false };
  return { closeTime, eventTime, closesLate: Number.isFinite(c) && c - e >= 86400000 };
}

/**
 * An event or close time as the rest of the site writes times: New York, en-US, marked "ET". The line used the
 * visitor's own zone with no label (a 10:00 ET event read "3:00 PM" in London), and the server's zone on the first
 * render (math audit 2026-12-08).
 */
export function etWhen(iso: string | null): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "–";
  return `${new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET`;
}

/** One row's quote as the board stores it beside the prediction: the line, the close facts and where they came from. */
export type RowQuote = { line: FavouriteLine; quote: TwoSidedQuote; close: CloseInfo; source: "live" | "stored" };
