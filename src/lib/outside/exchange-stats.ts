// The last 24 hours of one coin on Coinbase Exchange (priced in US dollars), a public market-data address that needs no
// key. Two requests a coin, kept a minute. If it refuses (403, 418, 429 or 451) it is not asked again for a day.
// Binance's figures stood beside these until 2026-12-28 (src21: Binance refused this site). Context only, no forecast.

export const COINBASE_API = "https://api.exchange.coinbase.com";

export type VenueStats = {
  venue: "Coinbase";
  /** What the price is quoted in. */
  quote: "USD";
  pair: string;
  last: number;
  bid: number | null;
  ask: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  /** Coins traded in the last 24 hours, and their value in the quote currency. */
  volume: number | null;
  quoteVolume: number | null;
  /** Coins traded in the last 30 days (Coinbase gives it). */
  volume30d: number | null;
  /** ISO time of the figure, when the exchange gives one. */
  at: string | null;
  url: string;
};
export type ExchangeStats = { coinbase: VenueStats | null; notes: string[]; at: string };

const pos = (x: unknown): number | null => {
  const v = Number(x);
  return x != null && x !== "" && Number.isFinite(v) && v > 0 ? v : null;
};

/** True for a plain dollar pair, "BTC-USD" (the site's and Coinbase's id). */
export const dollarPair = (id: string): boolean => /^[A-Z0-9]{2,10}-USD$/.test(String(id ?? "").toUpperCase());

/** Coinbase's /stats and /ticker answers for one product. Null without a last price. */
export function parseCoinbase(id: string, stats: unknown, ticker: unknown): VenueStats | null {
  const s = (stats ?? {}) as Record<string, unknown>;
  const t = (ticker ?? {}) as Record<string, unknown>;
  const last = pos(t.price) ?? pos(s.last);
  if (last == null) return null;
  const volume = pos(s.volume) ?? pos(t.volume);
  const time = typeof t.time === "string" && Number.isFinite(Date.parse(t.time)) ? new Date(t.time).toISOString() : null;
  return {
    venue: "Coinbase", quote: "USD", pair: id, last,
    bid: pos(t.bid), ask: pos(t.ask), open: pos(s.open), high: pos(s.high), low: pos(s.low),
    volume, quoteVolume: volume != null ? volume * last : null, volume30d: pos(s.volume_30day), at: time,
    url: `https://exchange.coinbase.com/trade/${id}`,
  };
}

const DAY = 86400_000;
const REFUSED = new Set([403, 418, 429, 451]);

/** A reader with its own memory, so tests can make a fresh one. */
export function makeExchangeStats(fetchImpl: typeof fetch) {
  const paused = new Map<string, number>();
  const kept = new Map<string, { at: number; stats: ExchangeStats }>();
  const get = async (host: "coinbase", url: string, now: number): Promise<unknown | null> => {
    if (now - (paused.get(host) ?? -Infinity) < DAY) return null;
    try {
      const res = await fetchImpl(url, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0 (personal research)" }, signal: AbortSignal.timeout(6000) });
      if (REFUSED.has(res.status)) {
        paused.set(host, now);
        return null;
      }
      if (res.status !== 200) return null;
      return (await res.json()) as unknown;
    } catch {
      return null;
    }
  };
  return async function exchangeStats(idIn: string, now: number = Date.now()): Promise<ExchangeStats | null> {
    const id = String(idIn ?? "").toUpperCase();
    if (!dollarPair(id)) return null;
    const hit = kept.get(id);
    if (hit && now - hit.at < 60_000) return hit.stats;
    const [stats, ticker] = await Promise.all([
      get("coinbase", `${COINBASE_API}/products/${id}/stats`, now),
      get("coinbase", `${COINBASE_API}/products/${id}/ticker`, now),
    ]);
    const notes: string[] = [];
    const coinbase = parseCoinbase(id, stats, ticker);
    if (!coinbase) notes.push(now - (paused.get("coinbase") ?? -Infinity) < DAY ? "Coinbase refused a request, so the site is not asking it again for a day." : "Coinbase gave no figures for this coin just now (it may not list it).");
    const out: ExchangeStats = { coinbase, notes, at: new Date(now).toISOString() };
    if (coinbase) kept.set(id, { at: now, stats: out });
    return out;
  };
}

export const exchangeStats = makeExchangeStats((...a) => fetch(...a));
