// kpm186 (register 2027-01-01-kpm186-game-bet-places): bets on coming games that a card could be made for are written into the places
// still empty in requests the regular gap check sends anyway, behind every name that stands there already. Polymarket's stored list
// has no sizes and a card needs one. No request is added and nobody loses a place. No rule for a card is in this file. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { HotQuote } from "../bets-board.ts";
import type { CoinPlaces, Venue } from "../card3/places.ts";
import { feeOf, type CardIn, type Maker } from "../kpm157/card.ts";
import { openKind, RULE } from "../kpm157/kinds.ts";
import type { ShutStore } from "../shut-markets.ts";

/** The entry's figures. Minutes to the start of a game; `line`: a game by the bookmakers' odds, whose card is made right after the check. */
export const GAME = { most: 40, from: 30, to: 24 * 60, line: { from: 15, to: 110 }, /** a list of names older than this is not used */ namesMin: 75 } as const;
const MIN = 60_000, EPS = 1e-9;

export type Group = "hockey" | "basketball" | "odds";
/** One bet: [exchange, name, start in ms, 1 when it would be a card if size and age were good, room at the near end or null]. */
export type Name = [venue: Venue, id: string, start: number, ready: 0 | 1, room: number | null];
const isVenue = (v: string): v is Venue => v === "kalshi" || v === "polymarket";

/** The same question as if its price had been read now and enough shares were for sale: what size and age alone cost. */
export const asIfReady = (x: CardIn, now: number): CardIn => ({ ...x, priceAt: new Date(now).toISOString(), bidSize: 1e6, askSize: 1e6 });
/** The room after the fee at the near end, on the better side; null without a price on both sides. */
export function roomOf(x: Pick<CardIn, "venue" | "low" | "high" | "bid" | "ask" | "feeRate">): number | null {
  if (x.bid == null || x.ask == null || !(x.bid > 0) || !(x.ask < 1) || x.ask < x.bid) return null;
  return Math.max(x.low - x.ask - feeOf(x.venue, x.ask, x.feeRate), x.bid - x.high - feeOf(x.venue, 1 - x.bid, x.feeRate));
}
/** What a card step keeps of its questions: those before a start, at most a day ahead. A kind played during a game is never asked for. */
export function namesOf(list: readonly CardIn[], make: Maker, now: number): Name[] {
  return list.flatMap((x): Name[] => {
    const start = Date.parse(x.startsAt ?? ""), room = roomOf(x);
    if (!isVenue(x.venue) || openKind(x.kind)?.live !== false || !(start > now && start - now <= GAME.to * MIN)) return [];
    return [[x.venue, x.id, start, "card" in make(asIfReady(x, now), now) ? 1 : 0, room == null ? null : Math.round(room * 1e4) / 1e4]];
  });
}

/** The names of this check, by exchange: first what would be a card but for size and age, then the soonest start, then the most room. */
export function gameWants(groups: Partial<Record<Group, readonly Name[]>>, shut: ShutStore, now: number): Record<Venue, string[]> {
  const out: Record<Venue, string[]> = { kalshi: [], polymarket: [] };
  const open = (Object.entries(groups) as Array<[Group, readonly Name[]]>).flatMap(([g, list]) => list.filter(([venue, id, start]) => {
    const left = (start - now) / MIN, { from, to } = g === "odds" ? GAME.line : GAME;
    return isVenue(venue) && !shut[`${venue}|${id}`] && /^[A-Za-z0-9._-]{1,80}$/.test(id) && left >= from && left <= to;
  }));
  open.sort((a, b) => b[3] - a[3] || a[2] - b[2] || (b[4] ?? -9) - (a[4] ?? -9) || (a[1] < b[1] ? -1 : 1));
  for (const [venue, id] of open) if (out[venue].length < GAME.most && !out[venue].includes(id)) out[venue].push(id);
  return out;
}

/** Ours behind whatever stands there, in the shape the gap check already takes. The older places see and count what they always did. */
export function behind(first: CoinPlaces | null, games: CoinPlaces): CoinPlaces {
  return {
    wanted: first?.wanted ?? { kalshi: 0, polymarket: 0 }, asked: first?.asked ?? { kalshi: 0, polymarket: 0 }, quotes: first?.quotes ?? {},
    fill(venue, own) {
      const theirs = first?.fill(venue, own) ?? [];
      return [...theirs, ...games.fill(venue, [...own, ...theirs])];
    },
    hear(venue, id, a) {
      first?.hear(venue, id, a);
      games.hear(venue, id, a);
    },
  };
}

type Priced = Pick<CardIn, "bid" | "ask" | "bidSize" | "askSize"> & { at: string | null };
const same = (a: number | null, b: number | null) => a != null && b != null && Math.abs(a - b) < EPS;
/**
 * A bet's price with our answer beside it. A newer answer stands for price, size and time together. Beside a later read that gave no
 * size, the size of ours stands only on a side whose price is still the same, and only while ours is no older than a price may be.
 */
export function withAnswer<T extends Priced>(x: T, q: HotQuote | undefined, now: number): T {
  const at = Date.parse(q?.at ?? ""), seen = Date.parse(x.at ?? "");
  if (!q || q.bid == null || q.ask == null || !(at <= now + MIN)) return x;
  if (!(seen >= at)) return { ...x, bid: q.bid, ask: q.ask, bidSize: q.bidSize ?? null, askSize: q.askSize ?? null, at: q.at };
  if (now - at > RULE.priceMin * MIN) return x;
  const bidSize = x.bidSize ?? (same(x.bid, q.bid) ? (q.bidSize ?? null) : null), askSize = x.askSize ?? (same(x.ask, q.ask) ? (q.askSize ?? null) : null);
  return bidSize === x.bidSize && askSize === x.askSize ? x : { ...x, bidSize, askSize };
}
