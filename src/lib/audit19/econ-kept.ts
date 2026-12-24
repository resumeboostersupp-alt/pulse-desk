// audit19 (audit18's ranked list, Grading 2: cut the next largest named Kalshi request shape).
//
// /api/health?detail=1 at 10:36Z on 2026-12-24 (24 h of Kalshi requests by endpoint shape, exchange-pacer.ts dayByPath):
// after the market lists (586), the largest "other" shape was "/events?series_ticker&status", 463 a day (472 at 11:00Z).
// Its largest caller is the Economy board (odds.functions.ts readEconomy): GET /events?status=open&with_nested_markets=true
// &series_ticker=<s> for each of its ten series on every refresh (kept 15 minutes, refreshed by the page answers step in
// the lane windows): ten a refresh. The rest of the shape is the weather board's kept event lists (7 cities, at most one
// each an hour since audit14), the props book and the exam records. The list the Economy board reads changes rarely: each
// series' soonest event and its contracts stay the same until that event closes (days to weeks); only the prices move.
//
// Now each series' soonest event (its ticker, title and contract tickers) is kept in one kv row, and a refresh reads the
// prices of every kept contract in ONE GET /markets?tickers=... (at most 100 a request), the reader the bet pages
// already use. A series' list is read again as before (with its prices, so that refresh needs no batch for it) when
// nothing is kept, when the kept copy is RELIST_MS old (a contract Kalshi adds to a ladder shows within that), when its
// first contract has closed, or when the batch did not return every kept contract. The card is built by the same code
// from the same market fields, so what the page shows is unchanged. Expected: ten requests a refresh become one, plus
// ten list reads every RELIST_MS (dayByPath a day after deploy says by how much the shape fell). Pure; odds.functions.ts
// does the asking and keeping.

export type KeptEconEvent = {
  /** When the series' list was last read (ms). */
  at: number;
  event: { event_ticker: string; title?: string; sub_title?: string };
  /** The event's contracts, as listed. */
  tickers: string[];
  /** The earliest close among them (ISO), or null. */
  firstClose: string | null;
};
export type KeptEcon = Record<string, KeptEconEvent>;

export const ECON_KEPT_KEY = "econ-events-kept";
/** A series' list is read again after this long, whatever else. */
export const RELIST_MS = 3 * 3600_000;
/** Kalshi's /markets?tickers answers at most this many a request (the bet pages' own batches). */
export const BATCH_MAX = 100;

type MarketLike = { ticker?: string; close_time?: string };
type EventLike = { event_ticker?: string; title?: string; sub_title?: string; markets?: MarketLike[] };

/** Whether a series' list must be read again now. */
export function relistDue(kept: KeptEconEvent | undefined, now: number): boolean {
  if (!kept || !kept.tickers.length) return true;
  if (!(now - kept.at >= 0) || now - kept.at >= RELIST_MS) return true;
  return kept.firstClose != null && Date.parse(kept.firstClose) <= now;
}

/** What to keep from a series' listed soonest event (the one the card is built from). */
export function keepFrom(soonest: EventLike, now: number): KeptEconEvent | null {
  const tickers = (soonest.markets ?? []).map((m) => m.ticker).filter((t): t is string => typeof t === "string" && t.length > 0);
  if (!soonest.event_ticker || !tickers.length) return null;
  const closes = (soonest.markets ?? []).map((m) => m.close_time).filter((t): t is string => typeof t === "string" && Number.isFinite(Date.parse(t))).sort();
  return { at: now, event: { event_ticker: soonest.event_ticker, ...(soonest.title != null ? { title: soonest.title } : {}), ...(soonest.sub_title != null ? { sub_title: soonest.sub_title } : {}) }, tickers, firstClose: closes[0] ?? null };
}

/** The batched price reads for these tickers: one path per BATCH_MAX. */
export const batchPaths = (tickers: string[]): string[] => {
  const out: string[] = [];
  for (let i = 0; i < tickers.length; i += BATCH_MAX) out.push(`/markets?limit=${BATCH_MAX}&tickers=${tickers.slice(i, i + BATCH_MAX).map(encodeURIComponent).join(",")}`);
  return out;
};

/**
 * The kept event with the batch's markets in place of the listed ones, in the kept order. null when the batch did not
 * return every kept contract (the series' list is read again instead).
 */
export function eventFromBatch<M extends MarketLike>(kept: KeptEconEvent, byTicker: ReadonlyMap<string, M>): (KeptEconEvent["event"] & { markets: M[] }) | null {
  const markets = kept.tickers.map((t) => byTicker.get(t));
  if (markets.some((m) => m == null)) return null;
  return { ...kept.event, markets: markets as M[] };
}

/** The kept row as read from kv, with anything malformed dropped. */
export function reviveKept(raw: unknown): KeptEcon {
  const out: KeptEcon = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [series, v] of Object.entries(raw as Record<string, unknown>)) {
    const k = v as Partial<KeptEconEvent> | null;
    if (!k || typeof k !== "object" || typeof k.at !== "number" || !Number.isFinite(k.at) || !k.event || typeof k.event.event_ticker !== "string") continue;
    const tickers = Array.isArray(k.tickers) ? k.tickers.filter((t): t is string => typeof t === "string" && t.length > 0) : [];
    if (!tickers.length) continue;
    out[series] = { at: k.at, event: { event_ticker: k.event.event_ticker, ...(typeof k.event.title === "string" ? { title: k.event.title } : {}), ...(typeof k.event.sub_title === "string" ? { sub_title: k.event.sub_title } : {}) }, tickers, firstClose: typeof k.firstClose === "string" ? k.firstClose : null };
  }
  return out;
}
