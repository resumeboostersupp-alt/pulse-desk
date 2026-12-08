// The status line on each row of the Stocks, Futures, Crypto and Currencies tables (owner 2026-12-07: rows on the live
// stream said "Last print" whenever their market had not traded in the last minute, which read as not live). Four
// honest states instead of one:
//   Live · 12s                      a trade in the last minute;
//   Streaming · last trade 10:57    on the live stream, connected, and simply no trade since (thin pairs, quiet names);
//   Delayed by the exchange · 10:42 futures, non-US cash indexes and non-US listings outside Toronto, which reach Yahoo
//                                   10 to 20 minutes late;
//   Closed · last 4:00 PM ET        the market is shut;
// and "Last print · time" only for a row the stream does not carry (the 15-second poll prices it).
import { nyTime, priceAge, INDEX_SESSIONS, type PriceKind } from "./feed-freshness.ts";
import { exchangeOfListing } from "./world-exchanges.ts";

export type RowTone = "live" | "stream" | "delayed" | "closed" | "poll" | "none";

/**
 * US cash indexes reach Yahoo in real time; every other futures-kind row (futures, world indexes) is exchange-delayed,
 * and so are the world listings of London, Frankfurt, Zurich, Tokyo, Hong Kong, Taipei, Sydney, Mumbai and São Paulo
 * (world-exchanges.ts; Toronto's reach Yahoo in real time).
 */
export function exchangeDelayed(kind: PriceKind, symbol: string): boolean {
  if (kind === "equity") return exchangeOfListing(symbol)?.delayed === true;
  if (kind !== "futures") return false;
  const s = INDEX_SESSIONS[symbol];
  if (s && s.tz === "America/New_York") return false;
  // Treasury yield indexes (^TNX and friends) are delayed as well; futures (=F) always.
  return true;
}

export function rowStatus(input: { asOf: number | null | undefined; kind: PriceKind; symbol: string; live: boolean; streamed: boolean; now: number }): { tone: RowTone; text: string } {
  const { asOf, kind, symbol, live, streamed, now } = input;
  if (asOf == null || !Number.isFinite(asOf) || asOf <= 0) return { tone: "none", text: "No print yet" };
  if (live) return { tone: "live", text: `Live · ${Math.max(0, Math.round((now - asOf) / 1000))}s` };
  const age = priceAge(asOf, kind, now, symbol);
  const when = nyTime(asOf, now);
  if (age.state === "closed") return { tone: "closed", text: `Closed · last ${when}` };
  if (exchangeDelayed(kind, symbol)) return { tone: "delayed", text: `Delayed by the exchange · ${when}` };
  if (streamed) return { tone: "stream", text: `Streaming · last trade ${when}` };
  return { tone: "poll", text: `Last print · ${when}` };
}
