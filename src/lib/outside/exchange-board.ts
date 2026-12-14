// Every coin the two exchanges trade against the dollar, at once, for the Crypto tab: Coinbase Exchange (US dollars)
// and Binance (USDT). Two requests in all: Coinbase's all-products 24-hour stats and Binance's all-pairs 24-hour
// ticker. Kept two minutes. A host that refuses (403, 418, 429 or 451) is not asked again for a day; the other host
// is still shown. Context only: nothing here is a forecast, and nothing here changes any prediction on the site.
import { BINANCE_API, COINBASE_API } from "./exchange-stats.ts";
import { EVERY_US_LISTING } from "../every-stock-data.ts";

/** One exchange's last 24 hours for one coin. */
export type Side = { last: number; open: number | null; high: number | null; low: number | null; /** money traded, in the quote currency */ traded: number | null; /** number of trades (Binance only) */ trades: number | null; /** coins traded in 30 days (Coinbase only) */ volume30d: number | null };
export type BoardRow = {
  id: string;
  coin: string;
  coinbase: Side | null;
  binance: Side | null;
  /** Change over the last 24 hours on each exchange, as a share. */
  changeCoinbase: number | null;
  changeBinance: number | null;
  /** Binance's price over Coinbase's, as a share. Null when the two are not one market's prices (gapNote says why). */
  gap: number | null;
  /**
   * Why no gap is given (dataaudit4 M15): "thin" when either side's last print rests on under 10 trades or under $1,000
   * traded in 24 hours (a stale print: HNT on Binance, 1 trade at 4.67 against 0.1865); "apart" when the two differ by
   * more than half (another token under the same ticker, or a dead market: TON 1.60 against 0.77).
   */
  gapNote?: "thin" | "apart";
  /** Where the last price sits in the 24-hour range, 0 (the low) to 1 (the high), from Coinbase, else Binance. */
  inRange: number | null;
  /** Dollars (or USDT) traded in 24 hours on both exchanges together. */
  traded: number | null;
  /** tabs7: the 24-hour swing, (high − low) / low as a share, from the same exchange as inRange. */
  swing?: number | null;
  /** tabs7: whose low, high, place in the range and swing the row shows: Coinbase where it trades the coin, else Binance. */
  rangeFrom?: "coinbase" | "binance" | null;
  /**
   * tabs7-b: the US listing a Binance tokenised share tracks ("NVDA" for NVDAB), or null for a coin. Kept on the board,
   * labelled, and left out of every coin count and total.
   */
  tokenised?: string | null;
};
export type ExchangeBoard = {
  rows: BoardRow[]; notes: string[]; at: string;
  /** Coins only (tokenised shares left out); `coins` is the board's coin count and `tokenised` the shares beside them. */
  counts: { coinbase: number; binance: number; both: number; coins?: number; tokenised?: number };
  totals: { coinbase: number | null; binance: number | null };
};

const US_LISTED = new Set(EVERY_US_LISTING.map((r) => r[0]));

/**
 * tabs7-b: Binance lists tokenised shares as USDT pairs named for the share plus "B" (NVDAB, GOOGLB, MSTRB, SOXLB, SPCXB,
 * ANTB, seen 2026-12-14). A ticker is one when Binance alone trades it (no Coinbase dollar market), it is the stem plus
 * "B", and the stem is a US listing the site knows (EVERY_US_LISTING). Returns the stem, else null. Pure.
 */
export function tokenisedShare(coin: string, coinbase: Side | null, binance: Side | null): string | null {
  if (coinbase || !binance) return null;
  const m = /^([A-Z]{1,5})B$/.exec(coin);
  return m && US_LISTED.has(m[1]) ? m[1] : null;
}

/** The board's counts and dollars traded, coins only: tokenised shares are counted on their own. Pure. */
export function boardTotals(rows: readonly BoardRow[]): Pick<ExchangeBoard, "counts" | "totals"> {
  let coinbase = 0, binance = 0, both = 0, coins = 0, tokenised = 0, cbT = 0, bnT = 0;
  for (const r of rows) {
    if (r.tokenised) {
      tokenised++;
      continue;
    }
    coins++;
    if (r.coinbase) (coinbase++, (cbT += r.coinbase.traded ?? 0));
    if (r.binance) (binance++, (bnT += r.binance.traded ?? 0));
    if (r.coinbase && r.binance) both++;
  }
  return { counts: { coinbase, binance, both, coins, tokenised }, totals: { coinbase: cbT > 0 ? cbT : null, binance: bnT > 0 ? bnT : null } };
}

const pos = (x: unknown): number | null => {
  const v = Number(x);
  return x != null && x !== "" && Number.isFinite(v) && v > 0 ? v : null;
};
const change = (v: Side | null) => (v && v.open ? v.last / v.open - 1 : null);

/** Coinbase's /products/stats answer: every dollar product that traded in the last 24 hours. Pure. */
export function parseCoinbaseAll(json: unknown): Map<string, Side> {
  const out = new Map<string, Side>();
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  for (const [id, v] of Object.entries(json as Record<string, unknown>)) {
    if (!/^[A-Z0-9]{1,12}-USD$/.test(id)) continue;
    const d = ((v ?? {}) as { stats_24hour?: Record<string, unknown> }).stats_24hour ?? {};
    const m = ((v ?? {}) as { stats_30day?: Record<string, unknown> }).stats_30day ?? {};
    const last = pos(d.last);
    const volume = pos(d.volume);
    if (last == null || volume == null) continue;
    out.set(id, { last, open: pos(d.open), high: pos(d.high), low: pos(d.low), traded: volume * last, trades: null, volume30d: pos(m.volume) });
  }
  return out;
}

/** Binance's all-pairs /ticker/24hr answer: every USDT pair that traded, keyed by the site's id ("BTC-USD"). Pure. */
export function parseBinanceAll(json: unknown): Map<string, Side> {
  const out = new Map<string, Side>();
  if (!Array.isArray(json)) return out;
  for (const o of json as Array<Record<string, unknown>>) {
    const m = typeof o?.symbol === "string" ? o.symbol.match(/^([A-Z0-9]{1,12})USDT$/) : null;
    const last = pos(o?.lastPrice);
    const traded = pos(o?.quoteVolume);
    if (!m || last == null || traded == null) continue;
    out.set(`${m[1]}-USD`, { last, open: pos(o.openPrice), high: pos(o.highPrice), low: pos(o.lowPrice), traded, trades: pos(o.count), volume30d: null });
  }
  return out;
}

/** The least a side must have traded in 24 hours for its last print to be compared: trades (Binance counts them) and money. */
export const GAP_MIN_TRADES = 10;
export const GAP_MIN_TRADED = 1000;
/** Past this the two prices are not one market's (a share). */
export const GAP_APART = 0.5;

function gapOf(coinbase: Side | null, binance: Side | null): { gap: number | null; gapNote?: "thin" | "apart" } {
  if (!coinbase || !binance) return { gap: null };
  const thin = (s: Side) => (s.trades != null && s.trades < GAP_MIN_TRADES) || (s.traded != null && s.traded < GAP_MIN_TRADED);
  if (thin(coinbase) || thin(binance)) return { gap: null, gapNote: "thin" };
  const gap = binance.last / coinbase.last - 1;
  return Math.abs(gap) > GAP_APART ? { gap: null, gapNote: "apart" } : { gap };
}

/** The 24-hour swing: (high − low) / low, as a share (0.25 = the high was 25% above the low). Null without both. Pure. */
export function daySwing(v: Side | null): number | null {
  return v && v.high != null && v.low != null && v.low > 0 && v.high >= v.low ? (v.high - v.low) / v.low : null;
}

/** One row from the two exchanges' figures. Pure. */
export function boardRow(id: string, coinbase: Side | null, binance: Side | null): BoardRow {
  const v = coinbase ?? binance;
  const inRange = v && v.high != null && v.low != null && v.high > v.low ? Math.min(1, Math.max(0, (v.last - v.low) / (v.high - v.low))) : null;
  const sum = (coinbase?.traded ?? 0) + (binance?.traded ?? 0);
  return {
    id, coin: id.replace(/-USD$/, ""), coinbase, binance,
    changeCoinbase: change(coinbase), changeBinance: change(binance),
    ...gapOf(coinbase, binance),
    inRange, traded: sum > 0 ? sum : null,
    swing: daySwing(v), rangeFrom: coinbase ? "coinbase" : binance ? "binance" : null,
    tokenised: tokenisedShare(id.replace(/-USD$/, ""), coinbase, binance),
  };
}

/** Every coin either exchange traded, most money traded first. Pure. */
export function buildBoard(cb: Map<string, Side>, bn: Map<string, Side>): BoardRow[] {
  const ids = new Set([...cb.keys(), ...bn.keys()]);
  return [...ids].map((id) => boardRow(id, cb.get(id) ?? null, bn.get(id) ?? null)).sort((a, b) => (b.traded ?? 0) - (a.traded ?? 0) || a.id.localeCompare(b.id));
}

const DAY = 86400_000;
const REFUSED = new Set([403, 418, 429, 451]);

/** A reader with its own memory, so tests can make a fresh one. */
export function makeExchangeBoard(fetchImpl: typeof fetch) {
  const paused = new Map<string, number>();
  let kept: { at: number; board: ExchangeBoard } | null = null;
  const get = async (host: "coinbase" | "binance", url: string, now: number): Promise<unknown | null> => {
    if (now - (paused.get(host) ?? -Infinity) < DAY) return null;
    try {
      const res = await fetchImpl(url, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0 (personal research)" }, signal: AbortSignal.timeout(9000) });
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
  return async function exchangeBoard(now: number = Date.now()): Promise<ExchangeBoard> {
    if (kept && now - kept.at < 120_000) return kept.board;
    const [a, b] = await Promise.all([get("coinbase", `${COINBASE_API}/products/stats`, now), get("binance", `${BINANCE_API}/api/v3/ticker/24hr`, now)]);
    const cb = parseCoinbaseAll(a);
    const bn = parseBinanceAll(b);
    const rows = buildBoard(cb, bn);
    const notes: string[] = [];
    for (const [host, name, n] of [["coinbase", "Coinbase", cb.size], ["binance", "Binance", bn.size]] as const) {
      if (now - (paused.get(host) ?? -Infinity) < DAY) notes.push(`${name} refused a request, so the site is not asking it again for a day.`);
      else if (n === 0) notes.push(`${name} gave no figures just now.`);
    }
    // tabs7-b: counts and dollars are coins only; tokenised shares are counted beside them.
    const board: ExchangeBoard = { rows, notes, at: new Date(now).toISOString(), ...boardTotals(rows) };
    if (rows.length) kept = { at: now, board };
    return board;
  };
}

export const exchangeBoard = makeExchangeBoard((...a) => fetch(...a));
