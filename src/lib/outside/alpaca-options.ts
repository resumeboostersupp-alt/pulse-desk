// Alpaca option chains with every field the chain view shows: bid/ask with sizes and quote time, last trade with size
// and time, the day's volume, implied volatility and the greeks, plus the previous day's open interest from Alpaca's
// contracts list. Server-side only; the keys never leave the server (alpacaKeys in alpaca.ts).
//
// WHAT THE FREE ("Basic") PLAN GETS — Alpaca's docs, read 2026-12-06:
//   docs.alpaca.markets/docs/historical-option-data: the indicative feed is "a free derivative of the original OPRA
//   feed"; "the quotes are not actual OPRA quotes, they're just indicative derivatives"; "the trades are also
//   derivatives and they're delayed by 15 minutes". OPRA ("the consolidated BBO feed of OPRA") needs a subscription.
//   docs.alpaca.markets/docs/about-market-data-api: Basic gets the "Indicative Pricing Feed", 200 API calls a minute,
//   200 websocket quotes; Algo Trader Plus ($99 a month) gets the OPRA feed, 10,000 calls a minute, 1,000 quotes.
//   docs.alpaca.markets/reference/optionchain: snapshots carry greeks, impliedVolatility, latestQuote, latestTrade,
//   dailyBar, minuteBar, prevDailyBar — no open interest. Open interest (previous day's) comes from the trading API's
//   /v2/options/contracts list.
// So nothing read here is called real time: quotes are "indicative", trades are 15 minutes late.

import { parseOptionId } from "../options-activity.ts";
import { ALPACA_HOST, AlpacaRefused, type AlpacaKeys } from "./alpaca.ts";

/** The trading API host that lists contracts with open interest. Paper and live keys read the same contract list. */
export const ALPACA_TRADING_HOST = "paper-api.alpaca.markets";
export const OPTIONS_FEED = "indicative" as const;
export const OPTIONS_FEED_LABEL = "Alpaca indicative feed — derived from OPRA, not the consolidated OPRA quote; trades 15 min late";

export type LiveContract = {
  id: string;
  expiry: string;
  type: "C" | "P";
  strike: number;
  bid: number | null;
  ask: number | null;
  bidSize: number | null;
  askSize: number | null;
  /** Time of the quote, ms. */
  quoteAt: number | null;
  last: number | null;
  lastSize: number | null;
  /** Time of the last trade, ms (15 minutes late on the indicative feed). */
  lastAt: number | null;
  /** Contracts traded today; 0 when no daily bar (nothing traded). */
  volume: number;
  prevClose: number | null;
  iv: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  /** Previous day's open interest from the contracts list; null when not read. */
  openInterest: number | null;
  openInterestDate: string | null;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const ms = (v: unknown): number | null => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};
const pos = (v: unknown): number | null => {
  const x = num(v);
  return x != null && x > 0 ? x : null;
};

/**
 * One page of GET /v1beta1/options/snapshots/{underlying}, every field. Contracts whose symbol does not parse are left out.
 * e2e3 (pipeline 9): with `day` (the New York session the volumes are for, options-flow.ts volumeDay), a contract whose
 * daily bar is another session's (it has not traded yet today) has volume 0, not that older session's volume.
 */
export function parseChainPage(json: unknown, day?: string): { contracts: LiveContract[]; next: string | null } {
  const top = json && typeof json === "object" ? (json as { snapshots?: unknown; next_page_token?: unknown }) : {};
  const snaps = top.snapshots && typeof top.snapshots === "object" && !Array.isArray(top.snapshots) ? (top.snapshots as Record<string, unknown>) : {};
  const contracts: LiveContract[] = [];
  for (const [id, raw] of Object.entries(snaps)) {
    const parsed = parseOptionId(id);
    if (!parsed || !raw || typeof raw !== "object") continue;
    const s = raw as {
      latestQuote?: { ap?: unknown; bp?: unknown; as?: unknown; bs?: unknown; t?: unknown };
      latestTrade?: { p?: unknown; s?: unknown; t?: unknown };
      dailyBar?: { v?: unknown; t?: unknown };
      prevDailyBar?: { c?: unknown };
      impliedVolatility?: unknown;
      greeks?: { delta?: unknown; gamma?: unknown; theta?: unknown; vega?: unknown };
    };
    const bid = num(s.latestQuote?.bp);
    const barAt = ms(s.dailyBar?.t);
    const barDay = barAt == null ? null : new Date(barAt).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const volume = day && barDay != null && barDay !== day ? 0 : num(s.dailyBar?.v);
    contracts.push({
      id,
      expiry: parsed.expiry,
      type: parsed.type,
      strike: parsed.strike,
      bid: bid != null && bid >= 0 ? bid : null,
      ask: pos(s.latestQuote?.ap),
      bidSize: num(s.latestQuote?.bs),
      askSize: num(s.latestQuote?.as),
      quoteAt: ms(s.latestQuote?.t),
      last: pos(s.latestTrade?.p),
      lastSize: num(s.latestTrade?.s),
      lastAt: ms(s.latestTrade?.t),
      volume: volume != null && volume >= 0 ? volume : 0,
      prevClose: pos(s.prevDailyBar?.c),
      iv: pos(s.impliedVolatility),
      delta: num(s.greeks?.delta),
      gamma: num(s.greeks?.gamma),
      theta: num(s.greeks?.theta),
      vega: num(s.greeks?.vega),
      openInterest: null,
      openInterestDate: null,
    });
  }
  return { contracts, next: typeof top.next_page_token === "string" && top.next_page_token ? top.next_page_token : null };
}

/** GET /v2/options/contracts answer: symbol -> previous day's open interest and its date. */
export function parseContractsPage(json: unknown): { oi: Map<string, { oi: number; date: string | null }>; next: string | null } {
  const top = json && typeof json === "object" ? (json as { option_contracts?: unknown; next_page_token?: unknown }) : {};
  const list = Array.isArray(top.option_contracts) ? top.option_contracts : [];
  const oi = new Map<string, { oi: number; date: string | null }>();
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const c = raw as { symbol?: unknown; open_interest?: unknown; open_interest_date?: unknown };
    const n = num(c.open_interest);
    if (typeof c.symbol !== "string" || n == null || n < 0) continue;
    oi.set(c.symbol, { oi: n, date: typeof c.open_interest_date === "string" ? c.open_interest_date : null });
  }
  return { oi, next: typeof top.next_page_token === "string" && top.next_page_token ? top.next_page_token : null };
}

/** Puts open interest onto the contracts it belongs to. */
export function withOpenInterest(contracts: readonly LiveContract[], oi: ReadonlyMap<string, { oi: number; date: string | null }>): LiveContract[] {
  return contracts.map((c) => {
    const o = oi.get(c.id);
    return o ? { ...c, openInterest: o.oi, openInterestDate: o.date } : c;
  });
}

export type ChainQuery = {
  symbol: string;
  spot: number;
  /** One expiry (YYYY-MM-DD), or a range of expiries. */
  expiry?: string;
  from?: string;
  until?: string;
  /** Strikes within this fraction of the spot price. */
  band: number;
  pageToken?: string | null;
};

export function chainSnapshotsUrl(q: ChainQuery): string {
  const p = new URLSearchParams({ feed: OPTIONS_FEED, limit: "1000", strike_price_gte: (q.spot * (1 - q.band)).toFixed(2), strike_price_lte: (q.spot * (1 + q.band)).toFixed(2) });
  if (q.expiry) p.set("expiration_date", q.expiry);
  if (q.from) p.set("expiration_date_gte", q.from);
  if (q.until) p.set("expiration_date_lte", q.until);
  if (q.pageToken) p.set("page_token", q.pageToken);
  return `https://${ALPACA_HOST}/v1beta1/options/snapshots/${encodeURIComponent(q.symbol)}?${p}`;
}

export function contractsUrl(symbol: string, expiry: string, spot: number, band: number, pageToken: string | null = null): string {
  const p = new URLSearchParams({ underlying_symbols: symbol, expiration_date: expiry, limit: "10000", strike_price_gte: (spot * (1 - band)).toFixed(2), strike_price_lte: (spot * (1 + band)).toFixed(2) });
  if (pageToken) p.set("page_token", pageToken);
  return `https://${ALPACA_TRADING_HOST}/v2/options/contracts?${p}`;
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

/**
 * Reads up to maxPages chain pages. `truncated` says pages were left unread, or a page did not answer (e2e3: a failed
 * page read as an empty last page, so a part chain looked whole). Volumes are the current session's (volumeDay).
 * Throws AlpacaRefused.
 */
export async function fetchChainPages(q: ChainQuery, keys: AlpacaKeys, maxPages: number, fetchImpl: Fetch = fetch, timeoutMs = 12_000, volumeDayIs?: string): Promise<{ contracts: LiveContract[]; truncated: boolean; requests: number }> {
  const contracts: LiveContract[] = [];
  let token: string | null = null;
  let pages = 0;
  const { volumeDay } = await import("../options-flow.ts");
  const day = volumeDayIs ?? volumeDay(Date.now());
  do {
    const raw = await getJson(chainSnapshotsUrl({ ...q, pageToken: token }), keys, fetchImpl, timeoutMs);
    pages++;
    if (raw == null) return { contracts, truncated: true, requests: pages };
    const page = parseChainPage(raw, day);
    contracts.push(...page.contracts);
    token = page.next;
  } while (token && pages < maxPages);
  return { contracts, truncated: token != null, requests: pages };
}

/** Previous day's open interest for one expiry. Throws AlpacaRefused (the trading host has its own pause). */
export async function fetchOpenInterest(symbol: string, expiry: string, spot: number, band: number, keys: AlpacaKeys, fetchImpl: Fetch = fetch, timeoutMs = 12_000): Promise<Map<string, { oi: number; date: string | null }>> {
  const out = new Map<string, { oi: number; date: string | null }>();
  let token: string | null = null;
  let pages = 0;
  do {
    const page = parseContractsPage(await getJson(contractsUrl(symbol, expiry, spot, band, token), keys, fetchImpl, timeoutMs));
    for (const [k, v] of page.oi) out.set(k, v);
    token = page.next;
    pages++;
  } while (token && pages < 2);
  return out;
}
