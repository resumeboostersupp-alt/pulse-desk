// More coins from more exchanges (owner 2026-12-08 night: "can we try to add more crypto tokens"; feeds round 4).
// Pure: the venues, their public market-data shapes and the listing rules. No request here.
//
// THE VENUES. Five exchanges beside Coinbase and Kraken, each read only through its documented PUBLIC market-data
// API (no key, no account, no terms accepted), one all-pairs request a venue:
//   Bitstamp     https://www.bitstamp.net/api/v2/ticker/                       USD pairs
//   OKX          https://www.okx.com/api/v5/market/tickers?instType=SPOT       USDT pairs (and USD)
//   Crypto.com   https://api.crypto.com/exchange/v1/public/get-tickers        USD pairs (and USDT)
//   KuCoin       https://api.kucoin.com/api/v1/market/allTickers               USDT pairs
//   Gate.io      https://api.gateio.ws/api/v4/spot/tickers                     USDT pairs
// Each answered a plain "PulseDesk/1.0" request with 200 and JSON on 2026-12-08. NOT read, ever: binance.com and
// api.bybit.com (on the refused list) or any mirror of them. Gemini's all-pairs feed carries no volume, so no volume
// floor can be applied from one request; it is not used for listing.
//
// THE RULES for a coin to be added (scripts/build-venue-coins.mjs applies them to one day's reads):
//  1. Not already on the site (the Coinbase and Kraken lists come first; a coin is never listed twice).
//  2. A real market: a USD or USDT pair on the venue with at least MIN_VENUE_USD traded in 24 hours there. The bar is
//     twice the Coinbase/Kraken bar ($250,000) because offshore venues' reported volume is less dependable. On
//     2026-12-08 the rules listed 37 coins at $1,000,000, 71 at $500,000 and 120 at $250,000 (an owner decision).
//  3. ONE canonical coin: the ticker must match a CoinPaprika listing (api.coinpaprika.com/v1/tickers, a host the
//     site already reads) whose own price is within PRICE_MATCH of the venue's price. Tickers are reused across
//     chains and venues; a same-ticker different-token pair fails this check and is left out. The CoinPaprika id is
//     kept as the coin's canonical id, with its name and rank.
//  4. Not a dollar peg (price within 2% of $1 with a day's range under 1%), not a currency, gold token, wrapped or
//     staked copy, leveraged token or tokenised stock.
//  5. One venue a coin: the first of VENUE_ORDER that passes (USD markets before USDT ones), named on screen.
// PRICES. The board's poll reads each venue's all-pairs answer once (kept two minutes; venue-coins.server.ts); the
// daily chart reads that venue's own daily candles. No socket: stream caps are unchanged. A USDT price is shown as
// quoted and the row says so ("in USDT"): it is not converted to dollars.
// Display, search and single pages only: nothing scored, ranked or graded reads these coins.

export type CoinVenue = "bitstamp" | "okx" | "cryptocom" | "kucoin" | "gate";
/** Listing preference: regulated dollar markets first, then USDT venues by how long they have answered this site. */
export const VENUE_ORDER: readonly CoinVenue[] = ["bitstamp", "cryptocom", "okx", "kucoin", "gate"];
export const VENUE_NAME: Record<CoinVenue, string> = { bitstamp: "Bitstamp", okx: "OKX", cryptocom: "Crypto.com", kucoin: "KuCoin", gate: "Gate.io" };
export const VENUE_HOST: Record<CoinVenue, string> = { bitstamp: "www.bitstamp.net", okx: "www.okx.com", cryptocom: "api.crypto.com", kucoin: "api.kucoin.com", gate: "api.gateio.ws" };
export const VENUE_TICKERS_URL: Record<CoinVenue, string> = {
  bitstamp: "https://www.bitstamp.net/api/v2/ticker/",
  okx: "https://www.okx.com/api/v5/market/tickers?instType=SPOT",
  cryptocom: "https://api.crypto.com/exchange/v1/public/get-tickers",
  kucoin: "https://api.kucoin.com/api/v1/market/allTickers",
  gate: "https://api.gateio.ws/api/v4/spot/tickers",
};
export const MIN_VENUE_USD = 500_000;
export const PRICE_MATCH = 0.03;

export type VenueTick = {
  /** The coin's ticker on the venue, upper case. */
  base: string;
  quote: "USD" | "USDT";
  /** The venue's own name for the pair (what its candle endpoint takes). */
  pair: string;
  last: number;
  /** The price 24 hours before (or the venue's day open), when the answer gives one. */
  open: number | null;
  high: number | null;
  low: number | null;
  /** Money traded in 24 hours, in the quote currency. */
  traded: number | null;
};

const num = (x: unknown): number | null => {
  const v = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
};
const BASE = /^[A-Z0-9]{1,12}$/;
const tick = (base: string, quote: string, pair: string, last: unknown, open: number | null, high: unknown, low: unknown, traded: number | null): VenueTick | null => {
  const b = base.toUpperCase();
  const l = num(last);
  if (!BASE.test(b) || (quote !== "USD" && quote !== "USDT") || l == null) return null;
  return { base: b, quote, pair, last: l, open, high: num(high), low: num(low), traded };
};
const times = (a: number | null, b: number | null) => (a != null && b != null ? a * b : null);
/** The price before a percentage change: last / (1 + pct/100). */
const before = (last: number | null, pct: unknown): number | null => {
  const p = typeof pct === "string" || typeof pct === "number" ? Number(pct) : NaN;
  return last != null && Number.isFinite(p) && p > -100 ? last / (1 + p / 100) : null;
};

/** Each venue's all-pairs answer to ticks. An odd shape gives []. A coin with both a USD and a USDT pair keeps the USD one. */
export function parseVenueTickers(venue: CoinVenue, json: unknown): VenueTick[] {
  const out: VenueTick[] = [];
  const push = (t: VenueTick | null) => { if (t) out.push(t); };
  try {
    if (venue === "bitstamp") {
      for (const r of Array.isArray(json) ? (json as Array<Record<string, unknown>>) : []) {
        const m = typeof r?.pair === "string" ? r.pair.match(/^([A-Z0-9]+)\/(USD|USDT)$/) : null;
        if (!m || (r.market_type != null && r.market_type !== "SPOT")) continue;
        const last = num(r.last);
        push(tick(m[1], m[2], `${m[1]}${m[2]}`.toLowerCase(), r.last, num(r.open_24) ?? num(r.open), r.high, r.low, times(num(r.volume), num(r.vwap) ?? last)));
      }
    } else if (venue === "okx") {
      for (const r of ((json as { data?: unknown })?.data as Array<Record<string, unknown>> | undefined) ?? []) {
        const m = typeof r?.instId === "string" ? r.instId.match(/^([A-Z0-9]+)-(USD|USDT)$/) : null;
        if (!m || r.instType !== "SPOT") continue;
        push(tick(m[1], m[2], r.instId as string, r.last, num(r.open24h), r.high24h, r.low24h, num(r.volCcy24h)));
      }
    } else if (venue === "cryptocom") {
      const rows = ((json as { result?: { data?: unknown } })?.result?.data as Array<Record<string, unknown>> | undefined) ?? [];
      for (const r of rows) {
        const m = typeof r?.i === "string" ? r.i.match(/^([A-Z0-9]+)_(USD|USDT)$/) : null;
        if (!m) continue;
        const last = num(r.a);
        // "c" is the 24-hour change as a share (0.0123 = 1.23%).
        const c = typeof r.c === "string" || typeof r.c === "number" ? Number(r.c) : NaN;
        push(tick(m[1], m[2], r.i as string, r.a, last != null && Number.isFinite(c) && c > -1 ? last / (1 + c) : null, r.h, r.l, num(r.vv)));
      }
    } else if (venue === "kucoin") {
      for (const r of ((json as { data?: { ticker?: unknown } })?.data?.ticker as Array<Record<string, unknown>> | undefined) ?? []) {
        const m = typeof r?.symbol === "string" ? r.symbol.match(/^([A-Z0-9]+)-(USD|USDT)$/) : null;
        if (!m) continue;
        const last = num(r.last);
        const rate = typeof r.changeRate === "string" || typeof r.changeRate === "number" ? Number(r.changeRate) : NaN;
        push(tick(m[1], m[2], r.symbol as string, r.last, num(r.open) ?? (last != null && Number.isFinite(rate) && rate > -1 ? last / (1 + rate) : null), r.high, r.low, num(r.volValue)));
      }
    } else if (venue === "gate") {
      for (const r of Array.isArray(json) ? (json as Array<Record<string, unknown>>) : []) {
        const m = typeof r?.currency_pair === "string" ? r.currency_pair.match(/^([A-Z0-9]+)_(USD|USDT)$/) : null;
        if (!m) continue;
        push(tick(m[1], m[2], r.currency_pair as string, r.last, before(num(r.last), r.change_percentage), r.high_24h, r.low_24h, num(r.quote_volume)));
      }
    }
  } catch {
    return [];
  }
  // One row a coin: the dollar pair before the USDT one, then the busier.
  const best = new Map<string, VenueTick>();
  for (const t of out) {
    const cur = best.get(t.base);
    if (!cur || (cur.quote !== "USD" && t.quote === "USD") || (cur.quote === t.quote && (t.traded ?? 0) > (cur.traded ?? 0))) best.set(t.base, t);
  }
  return [...best.values()];
}

export type VenueBar = { t: number; o: number | null; h: number; l: number; c: number; v: number | null };

/** The venue's daily-candles address for a pair (about a year of days). */
export function venueCandlesUrl(venue: CoinVenue, pair: string): string {
  const p = encodeURIComponent(pair);
  if (venue === "bitstamp") return `https://www.bitstamp.net/api/v2/ohlc/${p}/?step=86400&limit=365`;
  if (venue === "okx") return `https://www.okx.com/api/v5/market/candles?instId=${p}&bar=1Dutc&limit=300`;
  if (venue === "cryptocom") return `https://api.crypto.com/exchange/v1/public/get-candlestick?instrument_name=${p}&timeframe=1D&count=300`;
  if (venue === "kucoin") return `https://api.kucoin.com/api/v1/market/candles?type=1day&symbol=${p}`;
  return `https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${p}&interval=1d&limit=365`;
}

/** Bar sizes every one of the venues offers, for the intraday spans: minutes to [OKX, KuCoin, Gate, Bitstamp seconds, Crypto.com]. */
const VENUE_INTERVAL: Record<5 | 30 | 240, { okx: string; kucoin: string; gate: string; bitstamp: number; cryptocom: string }> = {
  5: { okx: "5m", kucoin: "5min", gate: "5m", bitstamp: 300, cryptocom: "5m" },
  30: { okx: "30m", kucoin: "30min", gate: "30m", bitstamp: 1800, cryptocom: "30m" },
  240: { okx: "4Hutc", kucoin: "4hour", gate: "4h", bitstamp: 14400, cryptocom: "4h" },
};
export type VenueBarMinutes = keyof typeof VENUE_INTERVAL;

/** The venue's candles address for a pair at 5-minute, 30-minute or 4-hour bars: the newest `count` bars (300 at most) ending at `now`. */
export function venueIntradayUrl(venue: CoinVenue, pair: string, minutes: VenueBarMinutes, now: number, count = 300): string {
  const p = encodeURIComponent(pair);
  const iv = VENUE_INTERVAL[minutes];
  const n = Math.max(1, Math.min(300, Math.floor(count)));
  if (venue === "bitstamp") return `https://www.bitstamp.net/api/v2/ohlc/${p}/?step=${iv.bitstamp}&limit=${n}`;
  if (venue === "okx") return `https://www.okx.com/api/v5/market/candles?instId=${p}&bar=${iv.okx}&limit=${n}`;
  if (venue === "cryptocom") return `https://api.crypto.com/exchange/v1/public/get-candlestick?instrument_name=${p}&timeframe=${iv.cryptocom}&count=${n}`;
  if (venue === "kucoin") {
    const end = Math.floor(now / 1000) + 60;
    return `https://api.kucoin.com/api/v1/market/candles?type=${iv.kucoin}&symbol=${p}&startAt=${end - n * minutes * 60}&endAt=${end}`;
  }
  return `https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${p}&interval=${iv.gate}&limit=${n}`;
}

/**
 * A venue's candles, oldest first, one a bucket (a repeated bucket keeps the later copy). [] on an odd shape.
 * The bucket is a UTC day for the daily chart; the intraday chart passes its bar length.
 */
export function parseVenueCandles(venue: CoinVenue, json: unknown, bucketMs = 86_400_000): VenueBar[] {
  const rows: Array<[t: unknown, o: unknown, h: unknown, l: unknown, c: unknown, v: unknown]> = [];
  try {
    if (venue === "bitstamp") {
      for (const r of ((json as { data?: { ohlc?: unknown } })?.data?.ohlc as Array<Record<string, unknown>> | undefined) ?? []) rows.push([Number(r.timestamp) * 1000, r.open, r.high, r.low, r.close, r.volume]);
    } else if (venue === "okx") {
      // [ts ms, open, high, low, close, base volume, ...], newest first.
      for (const r of ((json as { data?: unknown })?.data as unknown[][] | undefined) ?? []) rows.push([Number(r[0]), r[1], r[2], r[3], r[4], r[5]]);
    } else if (venue === "cryptocom") {
      for (const r of ((json as { result?: { data?: unknown } })?.result?.data as Array<Record<string, unknown>> | undefined) ?? []) rows.push([Number(r.t), r.o, r.h, r.l, r.c, r.v]);
    } else if (venue === "kucoin") {
      // [time s, open, close, high, low, volume, turnover], newest first.
      for (const r of ((json as { data?: unknown })?.data as unknown[][] | undefined) ?? []) rows.push([Number(r[0]) * 1000, r[1], r[3], r[4], r[2], r[5]]);
    } else {
      // Gate: [time s, quote volume, close, high, low, open, base volume, closed].
      for (const r of Array.isArray(json) ? (json as unknown[][]) : []) rows.push([Number(r[0]) * 1000, r[5], r[3], r[4], r[2], r[6]]);
    }
  } catch {
    return [];
  }
  const byDay = new Map<number, VenueBar>();
  for (const [t, o, h, l, c, v] of rows) {
    const time = typeof t === "number" && Number.isFinite(t) ? Math.floor(t / bucketMs) * bucketMs : NaN;
    const close = num(c);
    if (!Number.isFinite(time) || close == null) continue;
    const hi = Math.max(num(h) ?? close, close);
    const lo = Math.min(num(l) ?? close, close);
    const open = num(o);
    const vol = typeof v === "string" || typeof v === "number" ? Number(v) : NaN;
    byDay.set(time, { t: time, o: open != null ? Math.min(hi, Math.max(lo, open)) : null, h: hi, l: lo, c: close, v: Number.isFinite(vol) && vol >= 0 ? vol : null });
  }
  return [...byDay.values()].sort((a, b) => a.t - b.t);
}

// ------------------------------------------------------------------ the listing rules

/** Currencies, gold tokens and copies of another coin: never listed as coins (as scripts/build-more-coins.mjs). */
export const NOT_COINS: ReadonlySet<string> = new Set([
  "USD", "EUR", "GBP", "AUD", "CAD", "CHF", "JPY", "AED", "SGD", "BRL", "TRY", "MXN",
  "USDT", "USDC", "DAI", "TUSD", "FDUSD", "USDE", "USDD", "PYUSD", "USD1", "USDP", "GUSD", "BUSD", "FRAX", "LUSD", "USDS", "USDG", "RLUSD", "USTC", "USDX", "USDJ", "SUSD", "SUSDE", "USDY", "USD0", "BFUSD", "USDF", "EURC", "EURT", "EURS", "EURI", "EURR", "EURQ", "EURCV", "AEUR",
  "XAUT", "PAXG", "KAU", "KAG",
  "WBTC", "CBBTC", "CBETH", "STETH", "WSTETH", "RETH", "MSOL", "JITOSOL", "LSETH", "WETH", "WBETH", "BETH", "WEETH", "EETH", "TBTC", "BTCB", "SOLVBTC", "LBTC", "WAXL", "OKSOL", "BNSOL", "JUPSOL", "METH", "CMETH", "EZETH", "RSETH", "STSOL", "WBNB", "WTRX", "WAVAX",
]);
/**
 * Leveraged tokens by ticker shape ("BTC3L", "ETH5S": a number then L or S). Word endings such as UP or BEAR are not
 * used: real coins end that way (JUP, SYRUP), and a leveraged token's price never matches its coin's listing anyway.
 */
export const leveragedTicker = (base: string): boolean => /\d+[LS]$/.test(base);
export const tokenisedName = (name: string): boolean => /tokeni[sz]ed|xstock|\bondo\b.*\b(stock|etf)\b|\(ondo\)/i.test(name);
/** A dollar peg by behaviour: within 2% of $1 and a day's range under 1% of the price. */
export const pegged = (t: Pick<VenueTick, "last" | "high" | "low">): boolean => Math.abs(t.last - 1) < 0.02 && (t.high == null || t.low == null || (t.high - t.low) / t.last < 0.01);

export type PaprikaCoin = { id: string; name: string; symbol: string; rank: number; price: number; volume: number | null; cap: number | null };

/** CoinPaprika's /v1/tickers answer to the fields used here; coins without a dollar price are left out. */
export function parsePaprika(json: unknown): PaprikaCoin[] {
  const out: PaprikaCoin[] = [];
  for (const r of Array.isArray(json) ? (json as Array<Record<string, unknown>>) : []) {
    const q = (r?.quotes as { USD?: Record<string, unknown> } | undefined)?.USD;
    const price = num(q?.price);
    const rank = typeof r?.rank === "number" && r.rank > 0 ? r.rank : null;
    if (typeof r?.id !== "string" || typeof r.symbol !== "string" || typeof r.name !== "string" || price == null || rank == null) continue;
    out.push({ id: r.id, name: r.name.trim(), symbol: r.symbol.toUpperCase(), rank, price, volume: num(q?.volume_24h), cap: num(q?.market_cap) });
  }
  return out;
}

/** The CoinPaprika coin a venue's ticker is: same ticker and a price within PRICE_MATCH, the best-ranked when several fit. Null when none. */
export function canonicalCoin(t: Pick<VenueTick, "base" | "last">, bySymbol: ReadonlyMap<string, readonly PaprikaCoin[]>): PaprikaCoin | null {
  const fits = (bySymbol.get(t.base) ?? []).filter((c) => Math.abs(t.last / c.price - 1) <= PRICE_MATCH);
  return fits.sort((a, b) => a.rank - b.rank)[0] ?? null;
}

export type VenueCoin = { id: string; label: string; name: string; venue: CoinVenue; pair: string; quote: "USD" | "USDT"; paprika: string; rank: number; usdVolume: number };
export type LeftOut = Record<"on the site already" | "under the volume bar" | "a currency, peg, gold token or copy" | "leveraged or tokenised stock" | "no matching listed coin at that price" | "listed from an earlier venue", number>;

/**
 * One day's listing: every coin the venues trade that passes the rules, one venue a coin (VENUE_ORDER), busiest first.
 * `onSite` holds the tickers already on the site (Coinbase and Kraken lists). Pure.
 */
export function listVenueCoins(ticks: ReadonlyMap<CoinVenue, readonly VenueTick[]>, paprika: readonly PaprikaCoin[], onSite: ReadonlySet<string>, cap = Infinity): { coins: VenueCoin[]; left: LeftOut } {
  const bySymbol = new Map<string, PaprikaCoin[]>();
  for (const c of paprika) bySymbol.set(c.symbol, [...(bySymbol.get(c.symbol) ?? []), c]);
  const left: LeftOut = { "on the site already": 0, "under the volume bar": 0, "a currency, peg, gold token or copy": 0, "leveraged or tokenised stock": 0, "no matching listed coin at that price": 0, "listed from an earlier venue": 0 };
  const taken = new Map<string, VenueCoin>();
  const takenPaprika = new Set<string>();
  for (const venue of VENUE_ORDER) {
    for (const t of ticks.get(venue) ?? []) {
      if (onSite.has(t.base)) { left["on the site already"]++; continue; }
      if (taken.has(t.base)) { left["listed from an earlier venue"]++; continue; }
      if (NOT_COINS.has(t.base) || pegged(t)) { left["a currency, peg, gold token or copy"]++; continue; }
      if (leveragedTicker(t.base)) { left["leveraged or tokenised stock"]++; continue; }
      if (!((t.traded ?? 0) >= MIN_VENUE_USD)) { left["under the volume bar"]++; continue; }
      const coin = canonicalCoin(t, bySymbol);
      if (!coin) { left["no matching listed coin at that price"]++; continue; }
      if (tokenisedName(coin.name)) { left["leveraged or tokenised stock"]++; continue; }
      // The same coin under a second ticker (a rebrand listed twice) is one coin.
      if (takenPaprika.has(coin.id)) { left["listed from an earlier venue"]++; continue; }
      takenPaprika.add(coin.id);
      taken.set(t.base, { id: `${t.base}-USD`, label: t.base, name: coin.name, venue, pair: t.pair, quote: t.quote, paprika: coin.id, rank: coin.rank, usdVolume: Math.round(t.traded ?? 0) });
    }
  }
  const coins = [...taken.values()].sort((a, b) => b.usdVolume - a.usdVolume || (a.id < b.id ? -1 : 1));
  return { coins: Number.isFinite(cap) ? coins.slice(0, cap) : coins, left };
}
