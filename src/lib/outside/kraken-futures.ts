// Kraken Futures (futures.kraken.com, public, no key), a derivatives venue reachable from the US: the perpetual
// contracts' tickers (mark price, open interest, funding now and predicted) and the hourly funding history for the
// Bitcoin perpetual. Kraken gives funding two ways; "relativeFundingRate" is the share of the position paid each
// hour, which is what is used here (put on an 8-hour footing to compare with other venues). The history file is
// about 1 MB (every hour since launch), so it is read at most once an hour. Two requests per read. Context only.

export const KRAKEN_FUTURES_API = "https://futures.kraken.com/derivatives/api/v3";
export const KRAKEN_SYMBOLS: Array<[string, string]> = [["PF_XBTUSD", "BTC"], ["PF_ETHUSD", "ETH"], ["PF_SOLUSD", "SOL"]];
export const KRAKEN_HISTORY_SYMBOL = "PF_XBTUSD";

export type KrakenPerp = {
  symbol: string;
  coin: string;
  mark: number | null;
  change24h: number | null;
  /** Open interest in coins, and in dollars at the mark price. */
  openInterest: number | null;
  openInterestUsd: number | null;
  volumeUsd24h: number | null;
  /** Funding as an 8-hour share: the current hourly rate times 8, and the predicted next one. */
  funding8h: number | null;
  predicted8h: number | null;
};
export type KrakenFutures = { perps: KrakenPerp[]; /** Bitcoin perpetual funding, 8-hour footing, averaged over the last 24 and 168 hours. */ btcFundingDay: number | null; btcFundingWeek: number | null };

const n = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** /tickers: the listed perpetuals. Pure. */
export function parseKrakenTickers(json: unknown, symbols: Array<[string, string]> = KRAKEN_SYMBOLS): KrakenPerp[] {
  const list = (json as { result?: unknown; tickers?: unknown } | null)?.tickers;
  if (!Array.isArray(list)) return [];
  const out: KrakenPerp[] = [];
  for (const [symbol, coin] of symbols) {
    const t = (list as Array<Record<string, unknown>>).find((x) => x?.symbol === symbol);
    if (!t) continue;
    const mark = n(t.markPrice) ?? n(t.last);
    const oi = n(t.openInterest);
    const rel = n(t.relativeFundingRate);
    const pred = n(t.relativeFundingRatePrediction);
    out.push({
      symbol, coin, mark, change24h: n(t.change24h) != null ? (t.change24h as number) / 100 : null,
      openInterest: oi, openInterestUsd: oi != null && mark != null ? oi * mark : null, volumeUsd24h: n(t.volumeQuote),
      funding8h: rel != null ? rel * 8 : null, predicted8h: pred != null ? pred * 8 : null,
    });
  }
  return out;
}

/** /historical-funding-rates: mean hourly relative rate over the last 24 and 168 readings, on an 8-hour footing. Pure. */
export function parseKrakenFundingHistory(json: unknown): { day: number | null; week: number | null } {
  const rates = (json as { rates?: unknown } | null)?.rates;
  if (!Array.isArray(rates)) return { day: null, week: null };
  const rows = (rates as Array<Record<string, unknown>>)
    .filter((r) => typeof r?.timestamp === "string" && n(r.relativeFundingRate) != null)
    .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
  const mean = (k: number) => {
    const s = rows.slice(-k);
    return s.length >= Math.min(k, 12) && s.length ? (s.reduce((t, r) => t + (r.relativeFundingRate as number), 0) / s.length) * 8 : null;
  };
  return { day: mean(24), week: mean(168) };
}
