// The further exchanges' readers (pure parts and the rules in venue-coins.ts): each venue's all-pairs ticker for the
// board's poll and one pair's daily candles for a coin's chart.
//
// PACE AND MANNERS. Every request goes through politeFetch: one at a time per host across every reader of it (OKX is
// also read by the crypto-derivatives reader; they share its turn), a time limit, no retry, and a refusal (403, 418,
// 429, 451 or a challenge page) holds the host for an hour for everyone and is written down here for a day: the
// venue's coins then show no price ("not read") rather than a stale one, and no other host or client is tried.
// One all-pairs answer a venue is kept two minutes in this server's memory, so the board's 15-second poll costs each
// venue at most one request every two minutes however many coins or viewers there are. Candles are kept 10 minutes.
import { politeFetch } from "./polite-fetch.ts";
import { VENUE_HOST, VENUE_TICKERS_URL, parseVenueCandles, parseVenueTickers, venueCandlesUrl, type CoinVenue, type VenueBar, type VenueTick } from "./venue-coins.ts";

const TICKERS_KEEP_MS = 120_000;
const CANDLES_KEEP_MS = 600_000;
const PAUSE_MS = 86_400_000;
const REFUSED = new Set([403, 418, 429, 451]);
const HEADERS = { Accept: "application/json", "User-Agent": "PulseDesk/1.0" };

type Fetch = typeof fetch;
export type VenueReader = ReturnType<typeof makeVenueReader>;

/** A reader with its own memory (tests make a fresh one with a fake fetch). */
export function makeVenueReader(fetchFn?: Fetch, clock: () => number = Date.now) {
  const paused = new Map<CoinVenue, number>();
  const tickers = new Map<CoinVenue, { at: number; byBase: Map<string, VenueTick> }>();
  const pending = new Map<CoinVenue, Promise<Map<string, VenueTick>>>();
  const candles = new Map<string, { at: number; bars: VenueBar[] }>();

  async function get(venue: CoinVenue, url: string, ms: number): Promise<unknown | null> {
    const now = clock();
    if (now - (paused.get(venue) ?? -Infinity) < PAUSE_MS) return null;
    try {
      const res = await politeFetch(url, { headers: HEADERS, timeoutMs: ms }, fetchFn ? { fetchFn: fetchFn as (url: string, init?: RequestInit) => Promise<Response>, shareHolds: false } : {});
      if (REFUSED.has(res.status)) {
        paused.set(venue, now);
        return null;
      }
      if (res.status !== 200 || /text\/html/i.test(res.headers.get("content-type") ?? "")) return null;
      return (await res.json()) as unknown;
    } catch {
      return null;
    }
  }

  /** The venue's ticks by coin ticker: the kept answer when under two minutes old, else one request. Never throws. */
  async function venueTicks(venue: CoinVenue): Promise<Map<string, VenueTick>> {
    const now = clock();
    const kept = tickers.get(venue);
    if (kept && now - kept.at < TICKERS_KEEP_MS) return kept.byBase;
    const running = pending.get(venue);
    if (running) return running;
    const job = (async () => {
      const json = await get(venue, VENUE_TICKERS_URL[venue], 10_000);
      const rows = json == null ? [] : parseVenueTickers(venue, json);
      // A failed read keeps showing the last answer for up to ten minutes, then nothing.
      if (!rows.length) return kept && clock() - kept.at < 5 * TICKERS_KEEP_MS ? kept.byBase : new Map<string, VenueTick>();
      const byBase = new Map(rows.map((t) => [t.base, t]));
      tickers.set(venue, { at: clock(), byBase });
      return byBase;
    })().finally(() => pending.delete(venue));
    pending.set(venue, job);
    return job;
  }

  /**
   * Last price and change for the asked coins: [board id, venue, pair]. The change is over 24 hours (the venue's own
   * 24-hour open), as the Coinbase rows are; null open gives 0 change left out (the row is skipped, never guessed).
   */
  async function venueDay(items: ReadonlyArray<{ id: string; venue: CoinVenue; pair: string }>): Promise<Map<string, { price: number; change: number; asOf: number }>> {
    const out = new Map<string, { price: number; change: number; asOf: number }>();
    const venues = [...new Set(items.map((i) => i.venue))];
    const maps = new Map<CoinVenue, Map<string, VenueTick>>();
    await Promise.all(venues.map(async (v) => maps.set(v, await venueTicks(v))));
    for (const item of items) {
      const base = item.id.replace(/-USD$/, "");
      const t = maps.get(item.venue)?.get(base);
      // The pair must be the one the build checked: a venue relisting the ticker under another market is not it.
      if (!t || t.pair !== item.pair || t.open == null) continue;
      out.set(item.id, { price: t.last, change: t.last / t.open - 1, asOf: tickers.get(item.venue)?.at ?? clock() });
    }
    return out;
  }

  /** One pair's daily candles, oldest first. [] when the venue did not answer or is paused. */
  async function venueBars(venue: CoinVenue, pair: string): Promise<VenueBar[]> {
    const key = `${venue}|${pair}`;
    const kept = candles.get(key);
    if (kept && clock() - kept.at < CANDLES_KEEP_MS) return kept.bars;
    const json = await get(venue, venueCandlesUrl(venue, pair), 12_000);
    const bars = json == null ? [] : parseVenueCandles(venue, json);
    if (bars.length) candles.set(key, { at: clock(), bars });
    return bars.length ? bars : kept?.bars ?? [];
  }

  /** Candles from any of the venue's candle addresses, bucketed at `bucketMs` (the intraday chart). Not kept here: the caller keeps its own read. [] when the venue did not answer or is paused. */
  async function venueCandlesAt(venue: CoinVenue, url: string, bucketMs: number): Promise<VenueBar[]> {
    const json = await get(venue, url, 12_000);
    return json == null ? [] : parseVenueCandles(venue, json, bucketMs);
  }

  const pausedVenues = (): Array<{ venue: CoinVenue; host: string; since: string }> => [...paused].filter(([, at]) => clock() - at < PAUSE_MS).map(([venue, at]) => ({ venue, host: VENUE_HOST[venue], since: new Date(at).toISOString() }));
  return { venueTicks, venueDay, venueBars, venueCandlesAt, pausedVenues };
}

export const venueReader = makeVenueReader();
