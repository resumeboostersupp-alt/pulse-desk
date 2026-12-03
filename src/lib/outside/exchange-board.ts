// Every coin the two exchanges trade against the dollar, at once, for the Crypto tab: Coinbase Exchange (US dollars)
// and Binance (USDT). Two requests in all: Coinbase's all-products 24-hour stats and Binance's all-pairs 24-hour
// ticker. Kept two minutes. A host that refuses (403, 418, 429 or 451) is not asked again for a day; the other host
// is still shown. Context only: nothing here is a forecast, and nothing here changes any prediction on the site.
import { BINANCE_API, COINBASE_API } from "./exchange-stats.ts";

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
  /** Binance's price over Coinbase's, as a share. */
  gap: number | null;
  /** Where the last price sits in the 24-hour range, 0 (the low) to 1 (the high), from Coinbase, else Binance. */
  inRange: number | null;
  /** Dollars (or USDT) traded in 24 hours on both exchanges together. */
  traded: number | null;
};
export type ExchangeBoard = { rows: BoardRow[]; notes: string[]; at: string; counts: { coinbase: number; binance: number; both: number }; totals: { coinbase: number | null; binance: number | null } };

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

/** One row from the two exchanges' figures. Pure. */
export function boardRow(id: string, coinbase: Side | null, binance: Side | null): BoardRow {
  const v = coinbase ?? binance;
  const inRange = v && v.high != null && v.low != null && v.high > v.low ? Math.min(1, Math.max(0, (v.last - v.low) / (v.high - v.low))) : null;
  const sum = (coinbase?.traded ?? 0) + (binance?.traded ?? 0);
  return {
    id, coin: id.replace(/-USD$/, ""), coinbase, binance,
    changeCoinbase: change(coinbase), changeBinance: change(binance),
    gap: coinbase && binance ? binance.last / coinbase.last - 1 : null,
    inRange, traded: sum > 0 ? sum : null,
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
    const total = (m: Map<string, Side>) => {
      let s = 0;
      for (const v of m.values()) s += v.traded ?? 0;
      return s > 0 ? s : null;
    };
    const board: ExchangeBoard = { rows, notes, at: new Date(now).toISOString(), counts: { coinbase: cb.size, binance: bn.size, both: rows.filter((r) => r.coinbase && r.binance).length }, totals: { coinbase: total(cb), binance: total(bn) } };
    if (rows.length) kept = { at: now, board };
    return board;
  };
}

export const exchangeBoard = makeExchangeBoard((...a) => fetch(...a));
