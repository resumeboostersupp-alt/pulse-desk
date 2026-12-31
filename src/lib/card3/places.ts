// card3 (register 2026-12-31-card3-coin-bet-places): the empty places of the regular gap check's own requests go to the open
// Bitcoin and Ether bets that can have a card. No request is added and nobody loses a place: this only says which names are
// written into the places left, and keeps what came back for them. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { COIN } from "../card1/coins.ts";
import type { ShutStore } from "../shut-markets.ts";
import type { HotQuote } from "../bets-board.ts";

export const PLACES = { perRequest: 100, keep: 180 } as const;
export type Venue = "kalshi" | "polymarket";
/** `rows` as kpm158 keeps them: "venue|id" to [our chance, low, high, settling moment in ms]. */
export type CoinRows = Readonly<Record<string, readonly [number, number, number, number]>>;
const HOUR = 3600_000;

/** The coin bets that can have a card, by exchange, the most open first; one known to be over is left out. */
export function coinWants(rows: CoinRows, shut: ShutStore, now: number): Record<Venue, string[]> {
  const out: Record<Venue, string[]> = { kalshi: [], polymarket: [] };
  const open = Object.entries(rows).filter(([k, [p, , , end]]) => p > 0 && p < 1 && !shut[k] && end > now + COIN.fromHours * HOUR && end <= now + COIN.toHours * HOUR);
  open.sort(([a, [p]], [b, [q]]) => q * (1 - q) - p * (1 - p) || (a < b ? -1 : 1));
  for (const [k] of open) {
    const bar = k.indexOf("|"), venue = k.slice(0, bar);
    if (venue === "kalshi" || venue === "polymarket") out[venue].push(k.slice(bar + 1));
  }
  return out;
}

type Answer = { bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null };
/** What one gap check may add, and what it brought back. A name is asked once; one the check asks for itself is only listened to. */
export type CoinPlaces = {
  /** Names for the places left beside a request's own; none when it is empty, since then it is not sent. */
  fill: (venue: Venue, own: readonly string[]) => string[];
  /** The exchange's answer for a listing; ignored unless it is one of ours. */
  hear: (venue: Venue, id: string, a: Answer) => void;
  wanted: Record<Venue, number>; asked: Record<Venue, number>;
  quotes: Record<string, HotQuote>;
};
export function coinPlaces(wants: Record<Venue, string[]>, clock: () => number = Date.now): CoinPlaces {
  const ours = { kalshi: new Set(wants.kalshi), polymarket: new Set(wants.polymarket) }, sent = new Set<string>();
  const me: CoinPlaces = {
    wanted: { kalshi: wants.kalshi.length, polymarket: wants.polymarket.length }, asked: { kalshi: 0, polymarket: 0 }, quotes: {},
    fill(venue, own) {
      if (!own.length) return [];
      const have = new Set(own), ids = wants[venue].filter((id) => !have.has(id) && !sent.has(`${venue}|${id}`)).slice(0, Math.max(0, PLACES.perRequest - have.size));
      for (const id of ids) sent.add(`${venue}|${id}`);
      me.asked[venue] += ids.length;
      return ids;
    },
    hear(venue, id, a) {
      if (!ours[venue].has(id) || Object.keys(me.quotes).length >= PLACES.keep) return;
      // A price needs both sides, as a card does.
      if (a.bid == null || a.ask == null || a.ask < a.bid) return;
      me.quotes[`${venue}|${id}`] = { at: new Date(clock()).toISOString(), price: (a.bid + a.ask) / 2, ...a };
    },
  };
  return me;
}
