// The last 24 hours of one coin on two exchanges, side by side: Coinbase Exchange (priced in US dollars) and
// Binance (priced in the dollar-pegged coin USDT). Both are public market-data endpoints that need no key.
// Two requests to Coinbase and one to Binance per coin, kept a minute. A host that refuses (403, 418, 429 or 451)
// is not asked again for a day; the other host is still shown. Context only: nothing here is a forecast.

export const COINBASE_API = "https://api.exchange.coinbase.com";
export const BINANCE_API = "https://data-api.binance.vision";

export type VenueStats = {
  venue: "Coinbase" | "Binance";
  /** What the price is quoted in. */
  quote: "USD" | "USDT";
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
  /** Coins traded in the last 30 days (Coinbase only). */
  volume30d: number | null;
  /** Number of trades in the last 24 hours (Binance only). */
  trades: number | null;
  /** ISO time of the figure, when the exchange gives one. */
  at: string | null;
  url: string;
};
export type ExchangeStats = { coinbase: VenueStats | null; binance: VenueStats | null; notes: string[]; at: string };

const pos = (x: unknown): number | null => {
  const v = Number(x);
  return x != null && x !== "" && Number.isFinite(v) && v > 0 ? v : null;
};

/** "BTC-USD" (the site's and Coinbase's id) to Binance's pair "BTCUSDT". Null when it is not a plain dollar pair. */
export function binancePair(id: string): string | null {
  const m = String(id ?? "").toUpperCase().match(/^([A-Z0-9]{2,10})-USD$/);
  return m ? `${m[1]}USDT` : null;
}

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
    volume, quoteVolume: volume != null ? volume * last : null, volume30d: pos(s.volume_30day), trades: null, at: time,
    url: `https://exchange.coinbase.com/trade/${id}`,
  };
}

/** Binance's /api/v3/ticker/24hr answer for one pair. Null without a last price. */
export function parseBinance(json: unknown): VenueStats | null {
  const o = (json ?? {}) as Record<string, unknown>;
  const last = pos(o.lastPrice);
  if (last == null || typeof o.symbol !== "string") return null;
  const close = Number(o.closeTime);
  return {
    venue: "Binance", quote: "USDT", pair: o.symbol, last,
    bid: pos(o.bidPrice), ask: pos(o.askPrice), open: pos(o.openPrice), high: pos(o.highPrice), low: pos(o.lowPrice),
    volume: pos(o.volume), quoteVolume: pos(o.quoteVolume), volume30d: null, trades: pos(o.count),
    at: Number.isFinite(close) && close > 0 ? new Date(close).toISOString() : null,
    url: `https://www.binance.com/en/trade/${o.symbol.replace(/USDT$/, "_USDT")}`,
  };
}

/** Binance's price over Coinbase's, as a share (0.001 = Binance 0.1% higher). USDT is not exactly a dollar, so a small gap is normal. */
export function venueGap(s: Pick<ExchangeStats, "coinbase" | "binance">): number | null {
  return s.coinbase && s.binance ? s.binance.last / s.coinbase.last - 1 : null;
}

const DAY = 86400_000;
const REFUSED = new Set([403, 418, 429, 451]);

/** A reader with its own memory, so tests can make a fresh one. */
export function makeExchangeStats(fetchImpl: typeof fetch) {
  const paused = new Map<string, number>();
  const kept = new Map<string, { at: number; stats: ExchangeStats }>();
  const get = async (host: "coinbase" | "binance", url: string, now: number): Promise<unknown | null> => {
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
    const pair = binancePair(id);
    if (!pair) return null;
    const hit = kept.get(id);
    if (hit && now - hit.at < 60_000) return hit.stats;
    const [stats, ticker, day] = await Promise.all([
      get("coinbase", `${COINBASE_API}/products/${id}/stats`, now),
      get("coinbase", `${COINBASE_API}/products/${id}/ticker`, now),
      get("binance", `${BINANCE_API}/api/v3/ticker/24hr?symbol=${pair}`, now),
    ]);
    const notes: string[] = [];
    const coinbase = parseCoinbase(id, stats, ticker);
    const binance = parseBinance(day);
    for (const [host, name, got] of [["coinbase", "Coinbase", coinbase], ["binance", "Binance", binance]] as const) {
      if (got) continue;
      notes.push(now - (paused.get(host) ?? -Infinity) < DAY ? `${name} refused a request, so the site is not asking it again for a day.` : `${name} gave no figures for this coin just now (it may not list it).`);
    }
    const out: ExchangeStats = { coinbase, binance, notes, at: new Date(now).toISOString() };
    if (coinbase || binance) kept.set(id, { at: now, stats: out });
    return out;
  };
}

export const exchangeStats = makeExchangeStats((...a) => fetch(...a));
