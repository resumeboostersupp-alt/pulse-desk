// Polymarket's public trade records: how much money is riding on a question, how busily it traded in the last day,
// how concentrated its holders are, and the largest trades of the last 24 hours. The question's market is found by
// exact title and outcome labels (see polymarket-book.ts); the figures come from Polymarket's public Data API (v2:
// /v2/holders and /v2/trades, no key) and the event's own open-interest and 24-hour volume fields. Facts only: no
// chance, and no suggestion that large traders know better. This site has not tested whether following them pays.
//
// Requests per question: one search, one holders list, one trades list. Open interest for one market costs a
// fourth request (/v2/oi), so it is read from the event, which is the market's own figure when the event has one
// market and the whole event's otherwise (said so in the text).

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { eventUrl, fetchPolymarketMatch, fmtCents, fmtUsd, getJson, offGrid, sideText, type PolyMatch } from "./polymarket-book.ts";

const DATA = "https://data-api.polymarket.com/v2";
/** Holders asked for per outcome; a list shorter than this is every holder. */
export const HOLDER_LIMIT = 1000;
/** Trades asked for: the newest this many at or above the cash threshold. */
export const TRADE_LIMIT = 1000;

const num = (x: unknown): number | null => {
  if (x == null || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

// ---- holders ----

export type HolderSide = {
  /** Shares held by the ten largest holders. */
  top10: number;
  /** Shares held in all, when the list was complete or the other side's complete list stands in for it. */
  total: number;
  /** "exact": every holder was listed; "paired": the other side's full list gave the total; "partial": only the largest HOLDER_LIMIT were listed, so the share is an upper bound. */
  basis: "exact" | "paired" | "partial";
  holders: number;
};

/** The holder groups of /v2/holders, by token id: each holder's net share count, largest first. Pure. */
export function parseHolders(json: unknown): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const data = (json as { data?: unknown })?.data;
  if (!Array.isArray(data)) return out;
  for (const g of data) {
    const token = String((g as { token_id?: unknown })?.token_id ?? "");
    const holders = (g as { holders?: unknown })?.holders;
    if (!token || !Array.isArray(holders)) continue;
    const amounts = out.get(token) ?? [];
    for (const h of holders) {
      const a = num((h as { amount?: unknown })?.amount);
      if (a != null && a > 0) amounts.push(a);
    }
    out.set(token, amounts.sort((a, b) => b - a));
  }
  return out;
}

/**
 * The ten largest holders' share of one side. When that side's list was cut off, the other side's complete list
 * gives the total for an ordinary two-sided market (each Yes share is minted with a No share, and the netted
 * counts the API gives stay equal on both sides). In a linked multi-outcome market that pairing does not hold, so
 * the share is then given as an upper bound. Pure.
 */
export function holderSide(groups: Map<string, number[]>, tokenId: string, otherTokenId: string, negRisk: boolean, limit = HOLDER_LIMIT): HolderSide | null {
  const mine = groups.get(tokenId);
  if (!mine || mine.length === 0) return null;
  const top10 = mine.slice(0, 10).reduce((s, a) => s + a, 0);
  const listed = mine.reduce((s, a) => s + a, 0);
  if (mine.length < limit) return { top10, total: listed, basis: "exact", holders: mine.length };
  const other = groups.get(otherTokenId);
  if (!negRisk && other && other.length > 0 && other.length < limit) {
    const otherTotal = other.reduce((s, a) => s + a, 0);
    if (otherTotal >= listed) return { top10, total: otherTotal, basis: "paired", holders: mine.length };
  }
  return { top10, total: listed, basis: "partial", holders: mine.length };
}

// ---- trades ----

export type Trade = { side: "BUY" | "SELL"; outcome: string; shares: number; price: number; usd: number; time: number };

/** The rows of /v2/trades. Pure. */
export function parseTrades(json: unknown): { trades: Trade[]; hasMore: boolean } {
  const data = (json as { data?: unknown })?.data;
  const hasMore = (json as { pagination?: { has_more?: unknown } })?.pagination?.has_more === true;
  const trades: Trade[] = [];
  for (const r of Array.isArray(data) ? data : []) {
    const row = r as Record<string, unknown>;
    const side = row?.side === "BUY" || row?.side === "SELL" ? row.side : null;
    const shares = num(row?.size);
    const price = num(row?.price);
    const time = num(row?.timestamp);
    const outcome = typeof row?.outcome === "string" ? row.outcome.trim().slice(0, 40) : "";
    if (!side || shares == null || price == null || time == null || !outcome || !(shares > 0) || !(price > 0 && price < 1)) continue;
    trades.push({ side, outcome, shares, price, usd: shares * price, time: time > 1e12 ? time : time * 1000 });
  }
  return { trades, hasMore };
}

/** The cash floor for the trades request: low enough that the day's largest trades pass, high enough that the newest TRADE_LIMIT reach back a day. */
export function tradeFloor(volume24hr: number | null): number {
  const v = volume24hr != null && volume24hr > 0 ? volume24hr : 0;
  return Math.max(50, Math.round(v / 500));
}

export type DayTrades = {
  /** The largest trades in the last 24 hours, largest first (at most three). */
  largest: Trade[];
  /** The trades seen reach back the whole 24 hours. */
  coversDay: boolean;
  /** Hours the trades seen reach back, when they do not cover the day. */
  hoursSeen: number;
};

/** The day's largest trades from the trades seen. Pure. */
export function dayTrades(trades: Trade[], hasMore: boolean, now: number): DayTrades {
  const dayAgo = now - 86400000;
  const inDay = trades.filter((t) => t.time >= dayAgo && t.time <= now + 600000);
  const oldest = trades.reduce((m, t) => Math.min(m, t.time), Infinity);
  const coversDay = !hasMore || oldest < dayAgo;
  return { largest: [...inDay].sort((a, b) => b.usd - a.usd).slice(0, 3), coversDay, hoursSeen: Number.isFinite(oldest) ? Math.max(0, (now - oldest) / 3600000) : 0 };
}

/** "bought $85,000 of No at 31 cents"; `names` turns the API's outcome name into the one this page uses. */
export function tradeText(t: Trade, names: Record<string, string> = {}): string {
  return `${t.side === "BUY" ? "bought" : "sold"} ${fmtUsd(t.usd)} of ${names[t.outcome] ?? t.outcome} at ${fmtCents(t.price, offGrid(t.price))}`;
}

function pct(x: number): string {
  const p = x * 100;
  return `${p >= 10 ? Math.round(p) : Math.round(p * 10) / 10}%`;
}

/** Builds the read from the matched market, its holders and its trades. Pure. */
export function buildFlowRead(args: { question: OutsideQuestion; match: PolyMatch; holders: Map<string, number[]> | null; trades: { trades: Trade[]; hasMore: boolean } | null; floor: number; now: number }): OutsideRead | null {
  const { question, match, holders, trades, floor, now } = args;
  const { event, market } = match;
  const side = sideText(question, market);
  const parts: string[] = [];
  const values: string[] = [];
  // The event's open interest is this market's own only when the event holds no other market, open or closed
  // (closed markets keep their unredeemed shares in the event's figure).
  const single = event.allMarkets === 1 && event.openMarkets === 1;
  const field = question.outcomes.length > 1;
  const otherSide = market.sideName.toLowerCase() === "yes" ? (side === `"Yes"` ? `"No"` : `"No" on ${market.label}`) : market.otherName;

  // Open interest and the day's turnover.
  const oi = event.openInterest != null && event.openInterest > 0 ? event.openInterest : null;
  const vol = market.volume24hr != null && market.volume24hr >= 0 ? market.volume24hr : null;
  if (oi != null && single) {
    parts.push(`About ${fmtUsd(oi)} is riding on this question (open interest: the money tied up in shares not yet paid out).`);
    values.push(`${fmtUsd(oi)} open`);
    if (vol != null) {
      parts.push(`In the last 24 hours ${fmtUsd(vol)} traded, ${vol >= oi ? `more than the whole open interest (${Math.round((vol / oi) * 10) / 10} times)` : `${pct(vol / oi)} of it`}.`);
      values.push(`${fmtUsd(vol)} traded in 24h`);
    }
  } else if (vol != null) {
    parts.push(`In the last 24 hours ${fmtUsd(vol)} traded on ${field ? "this outcome" : "this question"}.`);
    values.push(`${fmtUsd(vol)} traded in 24h`);
    if (oi != null) parts.push(`Polymarket gives open interest (the money tied up in shares not yet paid out) only for the whole event: about ${fmtUsd(oi)} across the ${event.allMarkets} ${field ? "outcomes" : "questions"} filed under it${event.allMarkets > event.openMarkets ? `, ${event.allMarkets - event.openMarkets} of them already closed` : ""}.`);
  }

  // Holders.
  if (holders) {
    const mine = holderSide(holders, market.tokenId, market.otherTokenId, event.negRisk);
    const theirs = holderSide(holders, market.otherTokenId, market.tokenId, event.negRisk);
    const sentence = (h: HolderSide, name: string) =>
      h.basis === "partial"
        ? `the ten largest holders own at most ${pct(h.top10 / h.total)} of the ${name} shares (only the largest ${HOLDER_LIMIT.toLocaleString("en-US")} holders were listed, so the true share is lower)`
        : `the ten largest holders own ${pct(h.top10 / h.total)} of the ${name} shares (${h.basis === "exact" ? `${h.holders.toLocaleString("en-US")} holders in all` : "the total taken from the other side, which is issued in equal number"})`;
    if (mine && mine.total > 0) {
      let s = sentence(mine, side);
      if (theirs && theirs.total > 0) s += `; on the ${otherSide} side ${theirs.basis === "partial" ? "at most " : ""}${pct(theirs.top10 / theirs.total)}`;
      parts.push(`${s.charAt(0).toUpperCase()}${s.slice(1)}.`);
      values.push(`top 10 hold ${mine.basis === "partial" ? "at most " : ""}${pct(mine.top10 / mine.total)} of ${side}`);
    }
  }

  // The day's largest trades.
  if (trades) {
    const day = dayTrades(trades.trades, trades.hasMore, now);
    if (day.largest.length) {
      const names: Record<string, string> = { [market.sideName]: side, [market.otherName]: otherSide };
      const list = day.largest.map((t) => tradeText(t, names));
      const scope = day.coversDay ? "in the last 24 hours" : `in the last ${Math.max(1, Math.round(day.hoursSeen)) === 1 ? "hour" : `${Math.round(day.hoursSeen)} hours`} (the newest ${TRADE_LIMIT.toLocaleString("en-US")} trades of ${fmtUsd(floor)} or more reach back only that far)`;
      parts.push(`The largest single trade ${scope} ${list[0]}${list.length > 1 ? `; the next largest ${list.slice(1).join(" and ")}` : ""}.`);
      values.push(`largest trade ${fmtUsd(day.largest[0].usd)}`);
    } else if (day.coversDay) {
      parts.push(`No trade of ${fmtUsd(floor)} or more went through in the last 24 hours.`);
    }
  }

  if (values.length === 0) return null;
  parts.push("These are plain records of who holds and who traded. A large holder may be hedged elsewhere, and this site has not tested whether following large traders pays.");
  return {
    id: "polymarket-flow",
    source: "Polymarket (public trade records)",
    url: eventUrl(event),
    label: "Money riding on this question, and who holds it",
    value: values.join("; "),
    detail: parts.join(" "),
    asOf: new Date(now).toISOString(),
  };
}

export const readPolymarketFlow: OutsideReader = async (question, now) => {
  try {
    if (question?.venue !== "polymarket") return [];
    const match = await fetchPolymarketMatch(question);
    if (!match) return [];
    const c = encodeURIComponent(match.market.conditionId);
    const floor = tradeFloor(match.market.volume24hr);
    const [holdersJson, tradesJson] = await Promise.all([
      getJson(`${DATA}/holders?condition=${c}&limit=${HOLDER_LIMIT}`),
      getJson(`${DATA}/trades?condition=${c}&limit=${TRADE_LIMIT}&filter_type=CASH&filter_amount=${floor}`),
    ]);
    const holders = holdersJson ? parseHolders(holdersJson) : null;
    const trades = tradesJson && Array.isArray((tradesJson as { data?: unknown }).data) ? parseTrades(tradesJson) : null;
    const read = buildFlowRead({ question, match, holders: holders && holders.size ? holders : null, trades, floor, now });
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readPolymarketFlow;
