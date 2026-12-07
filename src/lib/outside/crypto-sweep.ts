// Free-data sweep, Crypto and Options tabs (2026-12-06). Three readers, pure (no request here):
//
//  - CoinPaprika global figures (api.coinpaprika.com/v1/global, no key): total crypto market value, 24-hour volume,
//    Bitcoin's share, and the all-time highs. Shape confirmed with one live request on 2026-12-05. Terms (coinpaprika.com
//    /api, read 2026-12-05): keyless access is for personal use, 20,000 calls a month per address, and every page must
//    carry a "Powered by CoinPaprika" credit (PAPRIKA_CREDIT). This site reads it at most once every 30 minutes.
//  - Kraken Futures analytics, open interest history (futures.kraken.com/api/charts/v1/analytics/{symbol}/
//    open-interest, no key; the site already reads Kraken Futures tickers and funding): daily open, high, low and close
//    of open interest in the BTC and ETH perpetuals, in coins. Shape confirmed live on 2026-12-05 ({ result: {
//    timestamp: [seconds], data: [[open, high, low, close] as strings] } }).
//  - OKX options put/call ratio (www.okx.com/api/v5/rubik/stat/option/open-interest-volume-ratio, no key; the site
//    already reads OKX funding, account ratios and futures open interest): daily put/call ratio of open interest and
//    of volume for BTC and ETH options. Shape confirmed live on 2026-12-05 ({ code: "0", data: [[ms, oiRatio,
//    volRatio] as strings] }, newest first).
//
// Bitfinex derivatives status history was looked at and left out: it is kept minute by minute (a month would be
// 43,000 rows), so no daily open-interest history can be read in one small request.
// Context only; not used in any score.

import { num } from "./feed-parse.ts";

export const PAPRIKA_URL = "https://api.coinpaprika.com/v1/global";
export const PAPRIKA_PAGE = "https://coinpaprika.com/";
export const PAPRIKA_CREDIT = "Powered by CoinPaprika";

export type PaprikaGlobal = {
  marketCap: number;
  volume24h: number;
  btcDominance: number | null;
  coins: number | null;
  marketCapAth: number | null;
  marketCapAthDate: string | null;
  /** Today's market value against the all-time high, percent (negative = below). */
  fromAth: number | null;
  marketCapChange24h: number | null;
  volumeChange24h: number | null;
  updated: string | null;
};

/** The global figures. Null when the market value is missing. Pure. */
export function parsePaprikaGlobal(json: unknown): PaprikaGlobal | null {
  const j = json as Record<string, unknown> | null;
  const cap = num(j?.market_cap_usd);
  const vol = num(j?.volume_24h_usd);
  if (!j || cap == null || cap <= 0 || vol == null) return null;
  const ath = num(j.market_cap_ath_value);
  const upd = num(j.last_updated);
  return {
    marketCap: cap,
    volume24h: vol,
    btcDominance: num(j.bitcoin_dominance_percentage),
    coins: num(j.cryptocurrencies_number),
    marketCapAth: ath,
    marketCapAthDate: typeof j.market_cap_ath_date === "string" ? j.market_cap_ath_date.slice(0, 10) : null,
    fromAth: ath ? Math.round((cap / ath - 1) * 1000) / 10 : null,
    marketCapChange24h: num(j.market_cap_change_24h),
    volumeChange24h: num(j.volume_24h_change_24h),
    updated: upd ? new Date(upd * 1000).toISOString() : null,
  };
}

// ---------------------------------------------------------------- Kraken Futures open interest history

export const KRAKEN_OI_SYMBOLS = [
  { symbol: "PF_XBTUSD", coin: "BTC" },
  { symbol: "PF_ETHUSD", coin: "ETH" },
] as const;
export const KRAKEN_OI_PAGE = "https://futures.kraken.com/";

/** Daily open-interest bars for one perpetual over the last `days` days. */
export function krakenOiUrl(symbol: string, nowMs: number, days = 31): string {
  const since = Math.floor(nowMs / 1000) - days * 86400;
  return `https://futures.kraken.com/api/charts/v1/analytics/${symbol}/open-interest?since=${since}&interval=86400`;
}

export type OiHistory = {
  coin: string; latest: { date: string; close: number };
  /** Percent change from the bar dated nearest 7 and 30 days before the newest (within 12 hours), and those bars' days. */
  change7d: number | null; change30d: number | null; from7d?: string | null; from30d?: string | null;
  /** Range over the bars of the last 30 days (newest included). */
  high30d: number; low30d: number; days: number;
};

/** Daily closes of open interest (coins), newest last in the reply; the week and month change in percent. Pure. */
export function parseKrakenOi(json: unknown, coin: string): OiHistory | null {
  const r = (json as { result?: { timestamp?: unknown; data?: unknown } } | null)?.result;
  if (!r || !Array.isArray(r.timestamp) || !Array.isArray(r.data) || r.timestamp.length !== r.data.length) return null;
  const pts: Array<{ t: number; close: number }> = [];
  r.timestamp.forEach((t, i) => {
    const row = (r.data as unknown[])[i];
    const ts = num(t);
    const close = Array.isArray(row) ? num(row[3]) : null;
    if (ts != null && close != null && close > 0) pts.push({ t: ts, close });
  });
  if (pts.length < 2) return null;
  pts.sort((a, b) => a.t - b.t);
  const last = pts[pts.length - 1];
  // Dated, not counted: the reader asks for 31 days, so the oldest bar is ~31 days back and a missing day would make
  // "7 bars back" 8 days. The bar nearest each target day is used, and its day is shown.
  const near = (days: number) => {
    const target = last.t - days * 86400;
    let best: { t: number; close: number } | null = null;
    for (const p of pts.slice(0, -1)) if (!best || Math.abs(p.t - target) < Math.abs(best.t - target)) best = p;
    return best && Math.abs(best.t - target) <= 12 * 3600 ? best : null;
  };
  const ch = (p: { close: number } | null) => (p ? Math.round((last.close / p.close - 1) * 1000) / 10 : null);
  const dayOf = (p: { t: number } | null) => (p ? new Date(p.t * 1000).toISOString().slice(0, 10) : null);
  const w = near(7), m = near(30);
  const closes = pts.filter((p) => p.t >= last.t - 30 * 86400).map((p) => p.close);
  return {
    coin,
    latest: { date: dayOf(last)!, close: last.close },
    change7d: ch(w),
    change30d: ch(m),
    from7d: dayOf(w),
    from30d: dayOf(m),
    high30d: Math.max(...closes),
    low30d: Math.min(...closes),
    days: pts.length,
  };
}

// ---------------------------------------------------------------- OKX options put/call ratio

export const OKX_OPTION_COINS = ["BTC", "ETH"] as const;
export const OKX_OPTION_PAGE = "https://www.okx.com/trade-option-chain/btc-usd";
export const okxOptionRatioUrl = (ccy: string) => `https://www.okx.com/api/v5/rubik/stat/option/open-interest-volume-ratio?ccy=${ccy}&period=1D`;

export type PutCall = { coin: string; date: string; oiRatio: number; volRatio: number | null; oiRatio7d: number | null; volRatio7d: number | null; oiRatio30d: number | null; /** The day of the row dated nearest 30 days before the newest. */ date30d?: string | null };

/** The newest daily put/call ratios and their 7-day averages; 30 days back for open interest. Pure. */
export function parseOkxOptionRatio(json: unknown, coin: string): PutCall | null {
  const j = json as { code?: unknown; data?: unknown } | null;
  if (!j || String(j.code) !== "0" || !Array.isArray(j.data)) return null;
  const rows: Array<{ t: number; oi: number; vol: number | null }> = [];
  for (const r of j.data) {
    if (!Array.isArray(r)) continue;
    const t = num(r[0]);
    const oi = num(r[1]);
    if (t == null || oi == null) continue;
    rows.push({ t, oi, vol: num(r[2]) });
  }
  if (!rows.length) return null;
  rows.sort((a, b) => b.t - a.t);
  // The 7 days ending on the newest row, by date (not the newest 7 rows, which a missing day stretches to 8).
  const wk = rows.filter((r) => r.t > rows[0].t - 7 * 86_400_000);
  // A month earlier: the row dated nearest 30 days back, within 12 hours; never the oldest row standing in for it.
  const target = rows[0].t - 30 * 86_400_000;
  const month = rows.slice(1).reduce<(typeof rows)[number] | null>((b, r) => (!b || Math.abs(r.t - target) < Math.abs(b.t - target) ? r : b), null);
  const m = month && Math.abs(month.t - target) <= 12 * 3_600_000 ? month : null;
  const avg = (xs: Array<number | null>) => {
    const v = xs.filter((x): x is number => x != null);
    return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 1000) / 1000 : null;
  };
  return {
    coin,
    date: new Date(rows[0].t).toISOString().slice(0, 10),
    oiRatio: rows[0].oi,
    volRatio: rows[0].vol,
    oiRatio7d: avg(wk.map((r) => r.oi)),
    volRatio7d: avg(wk.map((r) => r.vol)),
    oiRatio30d: m?.oi ?? null,
    date30d: m ? new Date(m.t).toISOString().slice(0, 10) : null,
  };
}
