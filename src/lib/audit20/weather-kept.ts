// audit20 (audit19's ranked list, Grading 1: the next largest named Kalshi request shape after the Economy board's).
//
// /api/health?detail=1 at 13:00Z on 2026-12-24 (24 h of Kalshi requests by endpoint shape, exchange-pacer.ts dayByPath):
// "/markets?event_ticker&status" 414 a day (audit19 read 329 to 375). Its caller is the weather board
// (weather.functions.ts readCity): GET /markets?limit=100&status=open&event_ticker=<e> for each city's next two days, on
// every refresh (the board is kept ten minutes, a minute after a partial read): fourteen a refresh. Its other inputs
// have been kept between reads since audit14 (audit14/weather-inputs.ts); only these price reads were left.
//
// A weather event's contracts (its temperature ranges) are listed when the event opens and all close together, so the
// list does not change while the board shows it; only the prices move. Now each event's open contracts are kept (one
// kv row), and a refresh reads the prices of every kept contract in ONE GET /markets?tickers=... (at most 100 a
// request: two at most for fourteen events of about six ranges), the batch form the bet pages and the Economy board
// (audit19/econ-kept.ts) already use. An event is listed again as before when nothing is kept for it, when the kept
// copy is RELIST_MS old, when its contracts' close time has passed, or when the batch did not return every kept
// contract still open. The rows are built by the same code from the same market fields. Pure; weather.functions.ts
// does the asking and keeping.

export type KeptWeatherEvent = {
  /** When the event's contracts were last listed (ms). */
  at: number;
  /** The open contracts as listed. */
  tickers: string[];
  /** The earliest close among them (ISO), or null. */
  firstClose: string | null;
};
export type KeptWeather = Record<string, KeptWeatherEvent>;

export const WEATHER_KEPT_KEY = "weather-markets-kept";
/** An event's contracts are listed again after this long, whatever else (as the Economy board's lists). */
export const RELIST_MS = 3 * 3600_000;
/** Kalshi's /markets?tickers: at most BATCH_MAX a request, the Economy board's own batch paths (audit19/econ-kept.ts). */
export { BATCH_MAX, batchPaths } from "../audit19/econ-kept.ts";
/** At most this many events are kept (seven cities, two days each, with room for the next day's listing). */
export const KEEP_MAX = 28;

type MarketLike = { ticker?: string; close_time?: string; status?: string };

/** Whether an event's contracts must be listed again now. */
export function relistDue(kept: KeptWeatherEvent | undefined, now: number): boolean {
  if (!kept || !kept.tickers.length) return true;
  if (!(now - kept.at >= 0) || now - kept.at >= RELIST_MS) return true;
  return kept.firstClose != null && Date.parse(kept.firstClose) <= now;
}

/** What to keep from an event's listed open contracts; null when it listed none. */
export function keepFrom(markets: readonly MarketLike[], now: number): KeptWeatherEvent | null {
  const tickers = [...new Set(markets.map((m) => m.ticker).filter((t): t is string => typeof t === "string" && t.length > 0))];
  if (!tickers.length) return null;
  const closes = markets.map((m) => m.close_time).filter((t): t is string => typeof t === "string" && Number.isFinite(Date.parse(t))).sort();
  return { at: now, tickers, firstClose: closes[0] ?? null };
}

/** A market the open-only list would have returned (no status field: taken as open, as the list's own rows). */
const isOpen = (m: MarketLike) => m.status == null || m.status === "active" || m.status === "open";

/**
 * The event's markets from the batch, in the kept order. null when the batch did not return every kept contract, or
 * returned one no longer open (the event is listed again instead, as before).
 */
export function marketsFromBatch<M extends MarketLike>(kept: KeptWeatherEvent, byTicker: ReadonlyMap<string, M>): M[] | null {
  const markets = kept.tickers.map((t) => byTicker.get(t));
  if (markets.some((m) => m == null || !isOpen(m))) return null;
  return markets as M[];
}

/** The kept row as read from kv, with anything malformed dropped. */
export function reviveKept(raw: unknown): KeptWeather {
  const out: KeptWeather = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [eventId, v] of Object.entries(raw as Record<string, unknown>)) {
    const k = v as Partial<KeptWeatherEvent> | null;
    if (!eventId || !k || typeof k !== "object" || typeof k.at !== "number" || !Number.isFinite(k.at)) continue;
    const tickers = Array.isArray(k.tickers) ? k.tickers.filter((t): t is string => typeof t === "string" && t.length > 0) : [];
    if (!tickers.length) continue;
    out[eventId] = { at: k.at, tickers, firstClose: typeof k.firstClose === "string" ? k.firstClose : null };
  }
  return out;
}

/**
 * audit20: how long a series' kept event list (audit14/weather-inputs.ts, kept an hour) is used without asking Kalshi
 * again. The board shows a series' two soonest open events; the list changes only when one of them closes (the next
 * day's event takes its place) or Kalshi lists a later day, which the board does not show until then. So while the
 * two soonest are both listed and neither's contracts have closed (their kept close time, from the markets kept
 * above), the list is kept up to EVENTS_KEEP_MS; otherwise an hour, as before. Two hours, not the kept list's three-hour
 * stale limit, so a failed read still has an hour of the kept list to stand in. Seven lists an hour become seven every
 * two hours, plus one as each shown event closes.
 */
export const EVENTS_KEEP_MS = 2 * 3600_000;
export const EVENTS_KEEP_BASE_MS = 60 * 60_000;
export function eventsKeepMs(events: readonly string[] | null, now: number, closesAt: (eventId: string) => number | null, order: (eventId: string) => number): number {
  if (!events || events.length < 2) return EVENTS_KEEP_BASE_MS;
  const shown = [...events].sort((a, b) => order(a) - order(b)).slice(0, 2);
  const closes = shown.map(closesAt);
  // Both shown events' close must be known (their contracts kept) and still ahead.
  return closes.every((t) => t != null && t > now) ? EVENTS_KEEP_MS : EVENTS_KEEP_BASE_MS;
}

/** Only the events the boards listed this refresh (or, without a list, the newest KEEP_MAX), so the row never grows. */
export function pruneKept(kept: KeptWeather, listed: ReadonlySet<string> | null): KeptWeather {
  const entries = Object.entries(kept).filter(([id]) => !listed || listed.has(id));
  return Object.fromEntries(entries.sort((a, b) => b[1].at - a[1].at).slice(0, KEEP_MAX));
}
