// kpm173 (register 2026-12-31-kpm173-old-prices-and-unused-chances), part A: the Kalshi listings of the page's Best bets list
// whose price is getting old are written into the places still empty in requests the regular gap check sends anyway, after
// that check's own names and after the coin names. No request is added and nobody loses a place. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { CoinPlaces } from "../card3/places.ts";
import type { HotQuote } from "../bets-board.ts";
import { PLAN } from "../reading-plan.ts";

export const BEST_PLACES = { perRequest: 100, /** a price read this recently is not asked for */ freshMin: PLAN.freshMin, /** no more names than this */ most: 80, /** how long an answer is kept */ keepHours: 6 } as const;

/** The names whose newest held price is old enough to ask for, in the list's own order. */
export function dueNames(ids: readonly string[], newestAt: (id: string) => string | null | undefined, now: number): string[] {
  return [...new Set(ids)].filter((id) => {
    const at = Date.parse(newestAt(id) ?? "");
    return /^[A-Za-z0-9._-]{1,80}$/.test(id) && !(now - at < BEST_PLACES.freshMin * 60_000);
  }).slice(0, BEST_PLACES.most);
}

type Side = { bid: number | null; ask: number | null; bidSize?: number | null; askSize?: number | null };
/** An answer as a kept price; null when it has no price on either side, or a bid above its ask. */
export function quoteFrom(a: Side, at: number): HotQuote | null {
  if ((a.bid == null && a.ask == null) || (a.bid != null && a.ask != null && a.bid > a.ask)) return null;
  const price = a.bid != null && a.ask != null ? (a.bid + a.ask) / 2 : (a.bid ?? a.ask);
  return { at: new Date(at).toISOString(), price, bid: a.bid, ask: a.ask, bidSize: a.bidSize ?? null, askSize: a.askSize ?? null };
}

export type BestPlaces = {
  /** Names for the places left in a request that goes anyway, given every name it already carries; none when it is empty. */
  fill: (carried: readonly string[]) => string[];
  /** Kalshi's answer for a listing; ignored unless it is one of ours. */
  hear: (id: string, a: Side) => void;
  wanted: number; asked: number;
  /** The places left in each request, before ours were written in. */
  room: number[];
  quotes: Record<string, HotQuote>;
};
export function bestPlaces(wants: readonly string[], clock: () => number = Date.now): BestPlaces {
  const ours = new Set(wants), sent = new Set<string>();
  const me: BestPlaces = {
    wanted: ours.size, asked: 0, room: [], quotes: {},
    fill(carried) {
      if (!carried.length) return [];
      const have = new Set(carried), room = Math.max(0, BEST_PLACES.perRequest - have.size);
      const ids = [...ours].filter((id) => !have.has(id) && !sent.has(id)).slice(0, room);
      for (const id of ids) sent.add(id);
      me.room.push(room);
      me.asked += ids.length;
      return ids;
    },
    hear(id, a) {
      const q = ours.has(id) ? quoteFrom(a, clock()) : null;
      if (q) me.quotes[id] = q;
    },
  };
  return me;
}

/** The coin places with ours behind them, in the shape the gap check already takes. The coin places themselves see and count what they always did. */
export function behindCoins(coins: CoinPlaces | null, best: BestPlaces): CoinPlaces {
  return {
    wanted: coins?.wanted ?? { kalshi: 0, polymarket: 0 }, asked: coins?.asked ?? { kalshi: 0, polymarket: 0 }, quotes: coins?.quotes ?? {},
    fill(venue, own) {
      const theirs = coins?.fill(venue, own) ?? [];
      return venue === "kalshi" ? [...theirs, ...best.fill([...own, ...theirs])] : theirs;
    },
    hear(venue, id, a) {
      coins?.hear(venue, id, a);
      if (venue === "kalshi") best.hear(id, a);
    },
  };
}

const unit = (x: unknown): number | null => { const v = x == null || x === "" ? NaN : Number(x); return v > 0 && v < 1 ? v : null; };
const size = (x: unknown): number | null => { const v = x == null || x === "" ? NaN : Number(x); return v > 0 && Number.isFinite(v) ? v : null; };
/** The wanted listings among the markets of one page of Kalshi's event list, open ones only. */
export function heardIn(events: ReadonlyArray<{ markets?: ReadonlyArray<Record<string, unknown>> | null }>, wants: ReadonlySet<string>, at: number): Record<string, HotQuote> {
  const out: Record<string, HotQuote> = {};
  for (const e of events) for (const m of e?.markets ?? []) {
    const id = String(m?.ticker ?? "");
    if (!wants.has(id) || (m.status !== "active" && m.status !== "open")) continue;
    const q = quoteFrom({ bid: unit(m.yes_bid_dollars), ask: unit(m.yes_ask_dollars), bidSize: size(m.yes_bid_size_fp), askSize: size(m.yes_ask_size_fp) }, at);
    if (q) out[id] = q;
  }
  return out;
}
/** Kept answers with new ones over them: the later of two, none past its keeping time. */
export function mergeKept(old: Readonly<Record<string, HotQuote>>, fresh: Readonly<Record<string, HotQuote>>, now: number): Record<string, HotQuote> {
  const out: Record<string, HotQuote> = {};
  for (const [id, q] of [...Object.entries(old), ...Object.entries(fresh)]) {
    const t = Date.parse(q?.at ?? "");
    if (now - t < BEST_PLACES.keepHours * 3600_000 && !(out[id] && Date.parse(out[id].at) > t)) out[id] = q;
  }
  return out;
}

export type WhyOld = "Kalshi said it is not trading" | "asked for by name each half hour, no newer price came" | "waits for a place in a request by name" | "on no list that is asked by name";
/** Why a listing's price is old, from the lists as they stand now; the first that fits. */
export function whyOld(id: string, l: { shut: ReadonlySet<string>; asked: ReadonlySet<string>; waiting: ReadonlySet<string> }): WhyOld {
  return l.shut.has(id) ? "Kalshi said it is not trading" : l.asked.has(id) ? "asked for by name each half hour, no newer price came" : l.waiting.has(id) ? "waits for a place in a request by name" : "on no list that is asked by name";
}
