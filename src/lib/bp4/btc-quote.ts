// bp4 item 2: Kalshi's own 15-minute Bitcoin quote stored on each btc15 row (register
// 2026-12-26-bp4-btc15-exchange-quote-forward; owner decision 2026-12-26 item 4). One request per btc15 write lists the
// series' markets closing from two hours before the write to the window's end: the open market of the row's window gives
// the quote (kx), the settled ones give the exchange's own results of earlier windows (kxPast), so the comparison can
// pair a row with a quote read by the same write and with the exchange's own outcome. The quote is stored beside the
// estimate and never read into it. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { bp4Params } from "./params.ts";

export type Kx = { ticker: string; close: string; bid: number | null; ask: number | null; last: number | null; strike: number | null; up: boolean; at: string };
export type KxPast = { ticker: string; close: string; result: "yes" | "no" };
export type KxFields = { kx: Kx | null; kxWhy?: string; kxPast: KxPast[]; kxV: string };

const P = bp4Params.btc;

/** The one request's path (after /trade-api/v2), for a write at `now` (ms) in the window ending `settle` (ISO). */
export function btcQuotePath(now: number, settle: string, params = P): string {
  const min = Math.floor(now / 1000) - params.lookBackSec;
  const max = Math.floor(Date.parse(settle) / 1000) + params.closeSlackSec;
  return `/markets?series_ticker=${params.series}&min_close_ts=${min}&max_close_ts=${max}&limit=${params.limit}`;
}

/** A price as a share of a dollar: the "_dollars" string fields first, else the older whole-cent fields. */
function share(dollars: unknown, cents: unknown): number | null {
  const d = typeof dollars === "string" || typeof dollars === "number" ? Number(dollars) : NaN;
  if (Number.isFinite(d) && d >= 0 && d <= 1) return d;
  const c = typeof cents === "number" ? cents : typeof cents === "string" ? Number(cents) : NaN;
  return Number.isFinite(c) && c >= 0 && c <= 100 ? c / 100 : null;
}

/** The same rule as chance-record.ts isUpQuestion (copied, so this file stays free of that module's imports). */
export const isUp = (outcome: string, event: string): boolean => /\b(up|above|higher|rise)\b/i.test(`${outcome} ${event}`) && !/\b(down|below|lower|fall)\b/i.test(outcome);

type Market = { ticker?: unknown; close_time?: unknown; yes_bid_dollars?: unknown; yes_ask_dollars?: unknown; last_price_dollars?: unknown; yes_bid?: unknown; yes_ask?: unknown; last_price?: unknown; floor_strike?: unknown; title?: unknown; yes_sub_title?: unknown; status?: unknown; result?: unknown };

/**
 * The row's fields from the answer read at `at` (ms) for the window ending `settle`. A market of the window is one whose
 * close is within the slack of the window's end. A bid of 0 or an ask of 1 is no quote on that side.
 */
export function btcQuoteFields(json: unknown, settle: string, at: number, params = P): KxFields {
  const markets = (json && typeof json === "object" && Array.isArray((json as { markets?: unknown }).markets) ? (json as { markets: Market[] }).markets : null);
  if (!markets) return { kx: null, kxWhy: "no market list in the answer", kxPast: [], kxV: params.version };
  const end = Date.parse(settle);
  const kxPast: KxPast[] = [];
  let kx: Kx | null = null;
  let why = "no market of the window in the answer";
  for (const m of markets) {
    const ticker = typeof m.ticker === "string" ? m.ticker : "";
    const close = typeof m.close_time === "string" ? Date.parse(m.close_time) : NaN;
    if (!ticker || !Number.isFinite(close)) continue;
    const result = m.result === "yes" || m.result === "no" ? m.result : null;
    if (result && close <= at) kxPast.push({ ticker, close: new Date(close).toISOString(), result });
    if (Math.abs(close - end) > params.closeSlackSec * 1000) continue;
    if (close <= at) { why = "the window's market already closed"; continue; }
    const bid0 = share(m.yes_bid_dollars, m.yes_bid);
    const ask0 = share(m.yes_ask_dollars, m.yes_ask);
    const last0 = share(m.last_price_dollars, m.last_price);
    const strike = typeof m.floor_strike === "number" && Number.isFinite(m.floor_strike) ? m.floor_strike : null;
    const title = typeof m.title === "string" ? m.title : "";
    const sub = typeof m.yes_sub_title === "string" ? m.yes_sub_title : "";
    kx = {
      ticker, close: new Date(close).toISOString(),
      bid: bid0 != null && bid0 > 0 ? bid0 : null, ask: ask0 != null && ask0 < 1 ? ask0 : null, last: last0 != null && last0 > 0 && last0 < 1 ? last0 : null,
      strike, up: isUp(sub || title, title), at: new Date(at).toISOString(),
    };
  }
  kxPast.sort((a, b) => Date.parse(a.close) - Date.parse(b.close));
  return kx ? { kx, kxPast, kxV: params.version } : { kx: null, kxWhy: why, kxPast, kxV: params.version };
}

/** The exchange's chance for a stored quote, by the 12-13 entry's rule: the mid when both sides are stored, else the last price. */
export function kxChance(kx: Pick<Kx, "bid" | "ask" | "last"> | null | undefined): number | null {
  if (!kx) return null;
  const p = kx.bid != null && kx.ask != null ? (kx.bid + kx.ask) / 2 : kx.last;
  return p != null && p >= 0 && p <= 1 ? p : null;
}
