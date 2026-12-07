// Order flow for coins, pure (owner 2026-12-06: "for crypto ticker charts it needs to be different then stocks ... buy
// and sell order flows"). No network, no database: parsers for the public answers and the arithmetic on them. The
// loaders, the kv cache and the hourly collector step are in coin-desk.server.ts.
//
// Sources (only hosts the site already reads; shapes checked against one live answer each on 2026-12-06):
//   Coinbase Exchange, api.exchange.coinbase.com (no key)
//     /products/{COIN}-USD/trades?limit=1000 -> [{ trade_id, side, size, price, time }], newest first. Coinbase's
//       `side` is the MAKER's side: "sell" means the resting order sold, so the taker bought. (For BTC 1,000 trades
//       cover well under a minute, so this is a sample of the tape, labelled as such.)
//     /products/{COIN}-USD/book?level=2 -> { bids: [[price, size, orders]], asks: [...], time }, best first.
//     /products/{COIN}-USD/stats -> { open, high, low, last, volume } over 24 hours (volume in coins).
//     /products/{COIN}-USD/candles?granularity=300|3600 -> [[time s, low, high, open, close, volume]], newest first.
//   OKX, www.okx.com (no key)
//     /api/v5/rubik/stat/taker-volume?ccy={COIN}&instType=SPOT&period=1H|1D -> rows [ts ms, sellVol, buyVol] in coins
//       (1H: 720 rows = 30 days; 1D: 180 rows; OKX's days start 00:00 Hong Kong, 16:00 UTC the day before).
//     /api/v5/rubik/stat/contracts/open-interest-volume?ccy={COIN}&period=1D -> rows [ts, oi USD, volume USD].
//     /api/v5/public/funding-rate-history?instId={COIN}-USDT-SWAP&limit=100 -> { fundingRate, fundingTime } per funding interval
//       (8 hours on most perpetuals, 4 or 1 on others; read from the gaps between fundingTime values).
//
// Honesty: every reading here is "Untested — shown as context" until register 2026-12-07-crypto-orderflow-forward
// passes (coin-flow-forward.ts). Nothing here is advice.

export const UNTESTED = "Untested — shown as context, not used in any score.";
export const COINBASE_API = "https://api.exchange.coinbase.com";
export const OKX_API = "https://www.okx.com/api/v5";
export const LARGE_USD = 250_000;
export const WHALE_USD = 1_000_000;

/** Coins the collector keeps an hourly summary for. The forward test reads BTC, ETH and SOL only. */
export const TOP_COINS = ["BTC", "ETH", "SOL", "XRP", "DOGE"] as const;
export const FORWARD_COINS = ["BTC", "ETH", "SOL"] as const;

/** "BTC-USD", "btc", "BTC-USDT" -> "BTC"; null for anything that is not a plain coin code. */
export function coinOf(id: string | null | undefined): string | null {
  const s = String(id ?? "").trim().toUpperCase().replace(/-(USD|USDT|USDC|EUR|GBP)$/, "");
  return /^[A-Z0-9]{2,10}$/.test(s) ? s : null;
}

export const cbUrls = (coin: string) => {
  const p = `${COINBASE_API}/products/${encodeURIComponent(coin)}-USD`;
  return { trades: `${p}/trades?limit=1000`, book: `${p}/book?level=2`, stats: `${p}/stats`, hourly: `${p}/candles?granularity=3600`, fiveMin: (startMs: number, endMs: number) => `${p}/candles?granularity=300&start=${new Date(startMs).toISOString()}&end=${new Date(endMs).toISOString()}` };
};
export const okxUrls = (coin: string) => ({
  taker1H: `${OKX_API}/rubik/stat/taker-volume?ccy=${encodeURIComponent(coin)}&instType=SPOT&period=1H`,
  taker1D: `${OKX_API}/rubik/stat/taker-volume?ccy=${encodeURIComponent(coin)}&instType=SPOT&period=1D`,
  oi1D: `${OKX_API}/rubik/stat/contracts/open-interest-volume?ccy=${encodeURIComponent(coin)}&period=1D`,
  funding: `${OKX_API}/public/funding-rate-history?instId=${encodeURIComponent(coin)}-USDT-SWAP&limit=100`,
});

const n = (x: unknown): number | null => {
  const v = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isFinite(v) ? v : null;
};

// ------------------------------------------------------------------ Coinbase tape sample

export type Trade = { t: number; price: number; size: number; usd: number; taker: "buy" | "sell" };

/** Coinbase trades, oldest first, with the TAKER's side (the opposite of Coinbase's maker `side`). */
export function parseCoinbaseTrades(json: unknown): Trade[] {
  if (!Array.isArray(json)) return [];
  const out: Trade[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    const price = n(r?.price), size = n(r?.size), t = typeof r?.time === "string" ? Date.parse(r.time) : NaN;
    if (price == null || size == null || price <= 0 || size <= 0 || !Number.isFinite(t)) continue;
    const maker = r.side === "buy" ? "buy" : r.side === "sell" ? "sell" : null;
    if (!maker) continue;
    out.push({ t, price, size, usd: price * size, taker: maker === "sell" ? "buy" : "sell" });
  }
  return out.sort((a, b) => a.t - b.t);
}

export type TapeSample = {
  trades: number;
  seconds: number;
  from: string | null;
  to: string | null;
  buyUsd: number;
  sellUsd: number;
  /** (buy - sell) / (buy + sell), -1..1. */
  imbalance: number | null;
  /** Trades of $250k or more, newest first (at most 12). */
  large: Array<{ t: string; taker: "buy" | "sell"; usd: number; price: number; whale: boolean }>;
};

export function tapeSample(trades: readonly Trade[]): TapeSample | null {
  if (!trades.length) return null;
  let buyUsd = 0, sellUsd = 0;
  for (const t of trades) if (t.taker === "buy") buyUsd += t.usd; else sellUsd += t.usd;
  const first = trades[0].t, last = trades[trades.length - 1].t;
  const large = trades.filter((t) => t.usd >= LARGE_USD).sort((a, b) => b.t - a.t).slice(0, 12).map((t) => ({ t: new Date(t.t).toISOString(), taker: t.taker, usd: Math.round(t.usd), price: t.price, whale: t.usd >= WHALE_USD }));
  return { trades: trades.length, seconds: Math.round((last - first) / 1000), from: new Date(first).toISOString(), to: new Date(last).toISOString(), buyUsd, sellUsd, imbalance: buyUsd + sellUsd > 0 ? (buyUsd - sellUsd) / (buyUsd + sellUsd) : null, large };
}

// ------------------------------------------------------------------ Coinbase level-2 book

type Level = [number, number];
export type Book = { bids: Level[]; asks: Level[]; at: string | null };

/** Coinbase level-2 book: [price, size] per level, bids high to low, asks low to high. Null when either side is empty or crossed. */
export function parseCoinbaseBook(json: unknown): Book | null {
  const o = json as { bids?: unknown; asks?: unknown; time?: unknown } | null;
  if (!o || !Array.isArray(o.bids) || !Array.isArray(o.asks)) return null;
  const side = (xs: unknown[]) => xs.map((r) => (Array.isArray(r) ? [n(r[0]), n(r[1])] : [null, null])).filter((r): r is Level => r[0] != null && r[1] != null && r[0] > 0 && r[1] > 0);
  const bids = side(o.bids).sort((a, b) => b[0] - a[0]);
  const asks = side(o.asks).sort((a, b) => a[0] - b[0]);
  if (!bids.length || !asks.length || bids[0][0] >= asks[0][0]) return null;
  return { bids, asks, at: typeof o.time === "string" ? o.time : null };
}

export type BookStats = {
  mid: number;
  bestBid: number;
  bestAsk: number;
  /** Spread in basis points of the mid. */
  spreadBps: number;
  /** Dollars resting within 1% and 2% of the mid on each side, and (bid - ask) / (bid + ask). */
  bid1: number; ask1: number; imbalance1: number | null;
  bid2: number; ask2: number; imbalance2: number | null;
  /** Cumulative depth in dollars at 0.1% steps out to 2% (20 steps each side), for the depth chart. */
  depth: Array<{ pct: number; bidUsd: number; askUsd: number }>;
};

export function bookStats(b: Book): BookStats {
  const bestBid = b.bids[0][0], bestAsk = b.asks[0][0];
  const mid = (bestBid + bestAsk) / 2;
  const within = (lv: Level[], lo: number, hi: number) => lv.reduce((s, [p, q]) => (p >= lo && p <= hi ? s + p * q : s), 0);
  const imb = (x: number, y: number) => (x + y > 0 ? (x - y) / (x + y) : null);
  const bid1 = within(b.bids, mid * 0.99, mid), ask1 = within(b.asks, mid, mid * 1.01);
  const bid2 = within(b.bids, mid * 0.98, mid), ask2 = within(b.asks, mid, mid * 1.02);
  const depth: BookStats["depth"] = [];
  for (let k = 1; k <= 20; k++) {
    const f = k / 1000;
    depth.push({ pct: k / 10, bidUsd: Math.round(within(b.bids, mid * (1 - f), mid)), askUsd: Math.round(within(b.asks, mid, mid * (1 + f))) });
  }
  return { mid, bestBid, bestAsk, spreadBps: ((bestAsk - bestBid) / mid) * 10_000, bid1, ask1, imbalance1: imb(bid1, ask1), bid2, ask2, imbalance2: imb(bid2, ask2), depth };
}

// ------------------------------------------------------------------ OKX taker volume, open interest, funding

export type TakerBar = { t: number; buy: number; sell: number };

const okxRows = (json: unknown): unknown[][] => {
  const o = json as { code?: unknown; data?: unknown } | null;
  if (!o || String(o.code) !== "0" || !Array.isArray(o.data)) return [];
  return (o.data as unknown[]).filter((r): r is unknown[] => Array.isArray(r) && r.length >= 3 && n(r[0]) != null);
};

/** OKX rubik taker volume rows [ts, sellVol, buyVol], oldest first. */
export function parseOkxTaker(json: unknown): TakerBar[] {
  return okxRows(json)
    .map((r) => ({ t: n(r[0])!, sell: n(r[1]), buy: n(r[2]) }))
    .filter((r): r is TakerBar => r.sell != null && r.buy != null && r.sell >= 0 && r.buy >= 0)
    .sort((a, b) => a.t - b.t);
}

/** OKX open interest rows [ts, oi USD, volume USD], oldest first. */
export function parseOkxOi(json: unknown): Array<{ t: number; oiUsd: number }> {
  return okxRows(json)
    .map((r) => ({ t: n(r[0])!, oiUsd: n(r[1]) }))
    .filter((r): r is { t: number; oiUsd: number } => r.oiUsd != null && r.oiUsd >= 0)
    .sort((a, b) => a.t - b.t);
}

/** OKX funding history (rates per funding interval, as shares), oldest first. The interval is not in the reply's
 *  rows as a field: fundingIntervalHours reads it from the gaps between fundingTime values. */
export function parseOkxFunding(json: unknown): Array<{ t: number; rate: number }> {
  const o = json as { code?: unknown; data?: unknown } | null;
  if (!o || String(o.code) !== "0" || !Array.isArray(o.data)) return [];
  return (o.data as Array<Record<string, unknown>>)
    .map((r) => ({ t: n(r?.fundingTime), rate: n(r?.realizedRate) ?? n(r?.fundingRate) }))
    .filter((r): r is { t: number; rate: number } => r.t != null && r.rate != null)
    .sort((a, b) => a.t - b.t);
}

/** An OKX daily row (day starts 00:00 Hong Kong = 16:00 UTC the day before) labelled with the UTC day it mostly covers. */
export const okxDay = (t: number) => new Date(t + 8 * 3600_000).toISOString().slice(0, 10);

/** Taker imbalance (buy - sell) / (buy + sell) of one bar. */
export const takerImbalance = (b: Pick<TakerBar, "buy" | "sell"> | null | undefined): number | null => (b && b.buy + b.sell > 0 ? (b.buy - b.sell) / (b.buy + b.sell) : null);

/** Cumulative volume delta (buy minus sell, coins) over the bars, starting at 0 before the first. */
export function cvd(bars: readonly TakerBar[]): Array<{ t: number; delta: number; cvd: number }> {
  let run = 0;
  return bars.map((b) => {
    run += b.buy - b.sell;
    return { t: b.t, delta: b.buy - b.sell, cvd: run };
  });
}

/** The 24 completed hours before `now` summed (OKX's newest hourly row is still running and is left out). */
export function lastDayTaker(hours: readonly TakerBar[], now: number): { buy: number; sell: number; imbalance: number | null; hours: number } | null {
  const done = hours.filter((h) => h.t + 3600_000 <= now).slice(-24);
  if (!done.length) return null;
  const buy = done.reduce((s, h) => s + h.buy, 0), sell = done.reduce((s, h) => s + h.sell, 0);
  return { buy, sell, imbalance: takerImbalance({ buy, sell }), hours: done.length };
}

/** OI change over `days` days (share), from the newest row to the row dated nearest `days` days before it (within half a
 *  day; a missing day is never stood in for by a row further back). Rows are dated: a gap in OKX's daily list does not
 *  stretch "7 days" to 8. */
export function oiChange(rows: readonly { t: number; oiUsd: number }[], days: number): number | null {
  const ref = oiReference(rows, days);
  return ref ? rows[rows.length - 1].oiUsd / ref.oiUsd - 1 : null;
}

/** The row dated nearest `days` days before the newest (within 12 hours), or null. */
export function oiReference<T extends { t: number; oiUsd: number }>(rows: readonly T[], days: number): T | null {
  if (rows.length < 2) return null;
  const target = rows[rows.length - 1].t - days * 86_400_000;
  let best: T | null = null;
  for (const r of rows.slice(0, -1)) if (!best || Math.abs(r.t - target) < Math.abs(best.t - target)) best = r;
  return best && Math.abs(best.t - target) <= 12 * 3600_000 && best.oiUsd > 0 ? best : null;
}

/** The funding interval in hours, read from the gaps between consecutive funding records (OKX settles most
 *  perpetuals every 8 hours, many every 4 and some every hour); the most common gap, null under two records. */
export function fundingIntervalHours(rows: readonly { t: number }[]): number | null {
  const counts = new Map<number, number>();
  for (let k = 1; k < rows.length; k++) {
    const h = Math.round((rows[k].t - rows[k - 1].t) / 3600_000);
    if (h > 0) counts.set(h, (counts.get(h) ?? 0) + 1);
  }
  let best: number | null = null, n = 0;
  for (const [h, c] of counts) if (c > n || (c === n && best != null && h < best)) [best, n] = [h, c];
  return best;
}

/** A funding rate charged every `hours` hours, restated per 8 hours (how venues and the 0.01% line are compared). */
export const fundingPer8h = (rate: number, hours: number) => (rate * 8) / hours;
/** A funding rate charged every `hours` hours, as a simple yearly rate (8,760 hours a year, not compounded). */
export const fundingPerYear = (rate: number, hours: number) => (rate * 8760) / hours;

/** Mean of the funding records in the last `hours` hours before `now` (share per funding interval: see fundingIntervalHours). */
export function meanFunding(rows: readonly { t: number; rate: number }[], now: number, hours = 168): number | null {
  const xs = rows.filter((r) => r.t <= now && r.t > now - hours * 3600_000);
  return xs.length ? xs.reduce((s, r) => s + r.rate, 0) / xs.length : null;
}

// ------------------------------------------------------------------ Coinbase candles and stats

export type Candle = { t: number; low: number; high: number; open: number; close: number; volume: number };

/** Coinbase candles [time s, low, high, open, close, volume], oldest first. */
export function parseCoinbaseCandles(json: unknown): Candle[] {
  if (!Array.isArray(json)) return [];
  const out: Candle[] = [];
  for (const r of json as unknown[]) {
    if (!Array.isArray(r) || r.length < 6) continue;
    const [t, low, high, open, close, volume] = r.map(n);
    if (t == null || low == null || high == null || open == null || close == null || volume == null || close <= 0) continue;
    out.push({ t: t * 1000, low, high, open, close, volume });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Coinbase /stats: the last price, the price 24 hours ago and the 24-hour volume in dollars (coins x last). */
export function parseCoinbaseStats(json: unknown): { last: number; open: number; volumeUsd: number } | null {
  const o = json as Record<string, unknown> | null;
  const last = n(o?.last), open = n(o?.open), vol = n(o?.volume);
  if (last == null || open == null || vol == null || last <= 0) return null;
  return { last, open, volumeUsd: vol * last };
}

/** The open of the first candle starting at or after `at` and no later than `at + slackMs`; null when none. */
export function priceAt(candles: readonly Candle[], at: number, slackMs = 30 * 60_000): number | null {
  const c = candles.find((x) => x.t >= at && x.t <= at + slackMs);
  return c ? c.open : null;
}

/** The close of the hourly candle that ends exactly at `end` (starts at end - 1h). */
export function hourClose(candles: readonly Candle[], end: number): number | null {
  return candles.find((x) => x.t === end - 3600_000)?.close ?? null;
}
