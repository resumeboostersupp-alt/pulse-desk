// Alpaca market data, free ("Basic") plan: live stock prices from the IEX exchange only, and option chains on the
// "indicative" feed, which is 15 minutes late. Docs: https://docs.alpaca.markets/reference (market data).
//
// KEYS. Two server-side environment variables, ALPACA_KEY_ID and ALPACA_SECRET_KEY, sent as headers. They are never
// returned by any function here and never sent to the browser. Without both, alpacaKeys() is null and nothing is read.
//
// REFUSALS. 401 (keys not accepted), 403 (the plan does not cover the request) and 429 (too many requests; the free
// plan allows 200 a minute) throw AlpacaRefused. Callers stop reading for a while; no other client or host is tried.
//
// What the free plan does NOT give: the full market's trades (IEX is a few percent of volume, so a thinly traded
// stock's last IEX trade can be old), option open interest, and real-time option quotes.
import type { Chain, ChainContract } from "../options-activity.ts";
import { parseOptionId } from "../options-activity.ts";

export const ALPACA_HOST = "data.alpaca.markets";
export const ALPACA_KEY_NAMES = ["ALPACA_KEY_ID", "ALPACA_SECRET_KEY"] as const;

export type AlpacaKeys = { id: string; secret: string };

export function alpacaKeys(env: Record<string, string | undefined> = process.env): AlpacaKeys | null {
  // The second name in each pair is how the owner saved them on the host (names are case-sensitive there).
  const id = (env.ALPACA_KEY_ID ?? env.Alpaca_Key_Marketdata)?.trim();
  const secret = (env.ALPACA_SECRET_KEY ?? env.Alpaca_secret_key)?.trim();
  return id && secret ? { id, secret } : null;
}

export class AlpacaRefused extends Error {
  status: number;
  constructor(status: number) {
    super(status === 401 ? "Alpaca did not accept the keys (401)" : status === 403 ? "Alpaca's plan does not cover this request (403)" : `Alpaca asked us to slow down (${status})`);
    this.status = status;
  }
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const ms = (v: unknown): number | null => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};

export type AlpacaQuote = { id: string; price: number; prevClose: number | null; asOf: number | null; bid: number | null; ask: number | null };

/** GET /v2/stocks/snapshots answer: one object keyed by symbol. A symbol with no usable last trade is left out. */
export function parseStockSnapshots(json: unknown): AlpacaQuote[] {
  if (!json || typeof json !== "object" || Array.isArray(json)) return [];
  const out: AlpacaQuote[] = [];
  for (const [id, raw] of Object.entries(json as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const s = raw as { latestTrade?: { p?: unknown; t?: unknown }; latestQuote?: { ap?: unknown; bp?: unknown }; prevDailyBar?: { c?: unknown }; dailyBar?: { c?: unknown; t?: unknown } };
    const price = num(s.latestTrade?.p);
    if (price == null || !(price > 0)) continue;
    const prev = num(s.prevDailyBar?.c);
    const bid = num(s.latestQuote?.bp);
    const ask = num(s.latestQuote?.ap);
    out.push({ id, price, prevClose: prev != null && prev > 0 ? prev : null, asOf: ms(s.latestTrade?.t), bid: bid != null && bid > 0 ? bid : null, ask: ask != null && ask > 0 ? ask : null });
  }
  return out;
}

/** One page of GET /v1beta1/options/snapshots/{underlying}. Contracts whose symbol does not parse are left out. */
export function parseOptionSnapshots(json: unknown): { contracts: ChainContract[]; newest: number | null; next: string | null } {
  const top = json && typeof json === "object" ? (json as { snapshots?: unknown; next_page_token?: unknown }) : {};
  const snaps = top.snapshots && typeof top.snapshots === "object" ? (top.snapshots as Record<string, unknown>) : {};
  const contracts: ChainContract[] = [];
  let newest: number | null = null;
  for (const [id, raw] of Object.entries(snaps)) {
    const parsed = parseOptionId(id);
    if (!parsed || !raw || typeof raw !== "object") continue;
    const s = raw as { latestQuote?: { ap?: unknown; bp?: unknown; t?: unknown }; dailyBar?: { v?: unknown }; impliedVolatility?: unknown };
    const volume = num(s.dailyBar?.v);
    const bid = num(s.latestQuote?.bp);
    const ask = num(s.latestQuote?.ap);
    const t = ms(s.latestQuote?.t);
    if (t != null && (newest == null || t > newest)) newest = t;
    const iv = num(s.impliedVolatility);
    contracts.push({
      id,
      expiry: parsed.expiry,
      type: parsed.type,
      strike: parsed.strike,
      // No trade today means no daily bar: zero contracts, not unknown.
      volume: volume != null && volume >= 0 ? volume : 0,
      // The indicative feed carries no open interest.
      openInterest: null,
      iv: iv != null && iv > 0 ? iv : null,
      bid: bid != null && bid >= 0 ? bid : null,
      ask: ask != null && ask > 0 ? ask : null,
    });
  }
  return { contracts, newest, next: typeof top.next_page_token === "string" && top.next_page_token ? top.next_page_token : null };
}

export const CHAIN_DAYS = 45;
export const CHAIN_STRIKE_BAND = 0.25;
export const CHAIN_MAX_PAGES = 3;

/** The chain request: expiries within CHAIN_DAYS and strikes within CHAIN_STRIKE_BAND of the price, 1,000 a page. */
export function chainUrl(symbol: string, spot: number, today: string, pageToken: string | null = null): string {
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + CHAIN_DAYS * 86400_000).toISOString().slice(0, 10);
  const q = new URLSearchParams({ feed: "indicative", limit: "1000", expiration_date_gte: today, expiration_date_lte: until, strike_price_gte: (spot * (1 - CHAIN_STRIKE_BAND)).toFixed(2), strike_price_lte: (spot * (1 + CHAIN_STRIKE_BAND)).toFixed(2) });
  if (pageToken) q.set("page_token", pageToken);
  return `https://${ALPACA_HOST}/v1beta1/options/snapshots/${encodeURIComponent(symbol)}?${q}`;
}

export function snapshotsUrl(symbols: readonly string[]): string {
  return `https://${ALPACA_HOST}/v2/stocks/snapshots?symbols=${symbols.map((s) => encodeURIComponent(s)).join(",")}&feed=iex`;
}

type Fetch = typeof fetch;

async function getJson(url: string, keys: AlpacaKeys, fetchImpl: Fetch, timeoutMs: number): Promise<unknown | null> {
  const res = await fetchImpl(url, { headers: { Accept: "application/json", "APCA-API-KEY-ID": keys.id, "APCA-API-SECRET-KEY": keys.secret }, signal: AbortSignal.timeout(timeoutMs) });
  if (res.status === 401 || res.status === 403 || res.status === 429) {
    await res.body?.cancel().catch(() => undefined);
    throw new AlpacaRefused(res.status);
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  return res.json();
}

/** Live IEX prices for up to 100 plain stock symbols in one request. Throws AlpacaRefused; other failures give []. */
export async function fetchStockSnapshots(symbols: readonly string[], keys: AlpacaKeys, fetchImpl: Fetch = fetch, timeoutMs = 10_000): Promise<AlpacaQuote[]> {
  const plain = symbols.filter((s) => /^[A-Z]{1,5}$/.test(s)).slice(0, 100);
  if (!plain.length) return [];
  const json = await getJson(snapshotsUrl(plain), keys, fetchImpl, timeoutMs);
  return parseStockSnapshots(json);
}

/**
 * One stock's near-dated option chain: one price request, then up to CHAIN_MAX_PAGES chain pages. Null when the stock
 * has no IEX price or no contract parses. `truncated` says pages were left unread, so the call and put totals are low.
 */
export async function fetchChain(symbol: string, keys: AlpacaKeys, today: string, fetchImpl: Fetch = fetch, timeoutMs = 15_000): Promise<{ chain: Chain; truncated: boolean } | null> {
  const [quote] = await fetchStockSnapshots([symbol], keys, fetchImpl, timeoutMs);
  if (!quote) return null;
  const contracts: ChainContract[] = [];
  let newest: number | null = null;
  let token: string | null = null;
  let pages = 0;
  do {
    const page = parseOptionSnapshots(await getJson(chainUrl(symbol, quote.price, today, token), keys, fetchImpl, timeoutMs));
    contracts.push(...page.contracts);
    if (page.newest != null && (newest == null || page.newest > newest)) newest = page.newest;
    token = page.next;
    pages++;
  } while (token && pages < CHAIN_MAX_PAGES);
  if (!contracts.length) return null;
  return { chain: { symbol, spot: quote.price, asOf: newest != null ? new Date(newest).toISOString() : null, contracts }, truncated: token != null };
}
