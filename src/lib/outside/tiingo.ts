// Tiingo end-of-day stock prices, for RESEARCH SCRIPTS ONLY (not an outside reader, and not for showing on the site).
//
// What it is for: daily history that includes companies that no longer trade, so a back-test is not built only from
// the survivors. What the free tier really gives (read 2026-12-02):
//   - https://www.tiingo.com/about/pricing, "Starter" (free): 50 requests an hour, 1,000 requests a day, 500 unique
//     symbols a month, 1 GB a month, 30+ years of price history. Licence: "Internal Use Only ... you may only use the
//     data for your own personal use"; you may not display or share it with others.
//   - https://api.tiingo.com/documentation ("1. General", Basic and Power accounts): "data is for internal and personal use
//     only. You may not redistribute the data in any form." A website or app showing it needs a redistribution
//     licence (sales@tiingo.com). So this helper is for the owner's own research scripts, never a page.
//   - https://www.tiingo.com/documentation/appendix/symbology: "Tiingo supports delisted data for tickers that have
//     not yet been recycled." A delisted ticker whose symbol a newer company now uses gives the newer company (or
//     nothing); delisted symbols ending in a digit are usually stored without price data yet. The pricing page does
//     not say the free tier excludes delisted tickers, and nothing seen says it includes them only on paid plans, so
//     the free tier is taken to cover them; this could not be checked without a token.
//   - The 500-symbols-a-month cap is the binding limit for survivorship work: one research run over a few hundred
//     dead companies uses the month's allowance.
//
// Documented requests (https://www.tiingo.com/documentation/end-of-day):
//   GET https://api.tiingo.com/tiingo/daily/<ticker>                  → meta
//     { ticker, name, exchangeCode, description, startDate, endDate }   (startDate/endDate null = no price data)
//   GET https://api.tiingo.com/tiingo/daily/<ticker>/prices?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD → array of
//     { date, open, high, low, close, volume, adjOpen, adjHigh, adjLow, adjClose, adjVolume, divCash, splitFactor }
// The token goes in the "Authorization: Token <token>" header (https://www.tiingo.com/documentation/general/connecting),
// never in the URL. It is read from process.env.TIINGO_API_TOKEN at call time; with none set nothing is requested.
//
// Every answer is kept in memory for 12 hours (end-of-day data changes once a day). The helper counts its own
// requests and refuses to go past 45 an hour, 950 a day and 480 new symbols a month (a margin under the tier). On a
// 401, 403 or 429 it stops asking Tiingo for the rest of the process.

import { ensureEnvAliases } from "./env-alias.ts";

export const TIINGO_ENV = "TIINGO_API_TOKEN";
const API = "https://api.tiingo.com/tiingo/daily";
const KEEP_MS = 12 * 3600_000;
export const LIMITS = { perHour: 45, perDay: 950, symbolsPerMonth: 480 };

export type TiingoMeta = { ticker: string; name: string | null; exchange: string | null; startDate: string | null; endDate: string | null };
export type TiingoBar = { date: string; open: number; high: number; low: number; close: number; volume: number; adjClose: number; divCash: number; splitFactor: number };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const day = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/** The meta answer. Null when it is not that shape. */
export function parseMeta(json: unknown): TiingoMeta | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const j = json as Record<string, unknown>;
  if (typeof j.ticker !== "string" || !j.ticker) return null;
  return {
    ticker: j.ticker.toUpperCase(),
    name: typeof j.name === "string" ? j.name : null,
    exchange: typeof j.exchangeCode === "string" ? j.exchangeCode : null,
    startDate: day(j.startDate),
    endDate: day(j.endDate),
  };
}

/** The prices answer, oldest first. Rows missing a date or a close are dropped; a non-array gives []. */
export function parseBars(json: unknown): TiingoBar[] {
  if (!Array.isArray(json)) return [];
  const out: TiingoBar[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    if (!r || typeof r !== "object") continue;
    const date = day(r.date);
    const close = num(r.close);
    if (!date || close == null || close <= 0) continue;
    out.push({
      date,
      open: num(r.open) ?? close,
      high: num(r.high) ?? close,
      low: num(r.low) ?? close,
      close,
      volume: num(r.volume) ?? 0,
      adjClose: num(r.adjClose) ?? close,
      divCash: num(r.divCash) ?? 0,
      splitFactor: num(r.splitFactor) ?? 1,
    });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Whether a ticker looks like one Tiingo knows (letters, digits, dot or dash), so nothing odd reaches the URL. */
export function cleanTicker(t: string): string | null {
  const s = String(t ?? "").trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(s) ? s : null;
}

// ---- budget, cache and the stop switch (all in memory; nothing is written to disk) ----
let stopped = false;
let calls: number[] = [];
let symbols = new Map<string, Set<string>>(); // "YYYY-MM" → symbols asked for that month
const cache = new Map<string, { at: number; value: Promise<unknown | null> }>();

/** For tests: forget the cache, the counts and the stop switch. */
export function resetTiingo(): void {
  stopped = false;
  calls = [];
  symbols = new Map();
  cache.clear();
}

export function tiingoStopped(): boolean {
  return stopped;
}

function allowed(symbol: string, now: number): boolean {
  calls = calls.filter((t) => now - t < 86_400_000);
  if (calls.filter((t) => now - t < 3600_000).length >= LIMITS.perHour) return false;
  if (calls.length >= LIMITS.perDay) return false;
  const month = new Date(now).toISOString().slice(0, 7);
  const set = symbols.get(month) ?? new Set<string>();
  if (!set.has(symbol) && set.size >= LIMITS.symbolsPerMonth) return false;
  set.add(symbol);
  symbols.set(month, set);
  calls.push(now);
  return true;
}

async function getJson(path: string, symbol: string, now: number): Promise<unknown | null> {
  ensureEnvAliases();
  const token = process.env[TIINGO_ENV];
  if (!token || stopped) return null;
  const hit = cache.get(path);
  if (hit && now - hit.at < KEEP_MS) return hit.value;
  if (!allowed(symbol, now)) return null;
  const value = (async () => {
    try {
      const res = await fetch(`${API}${path}`, {
        headers: { Authorization: `Token ${token}`, Accept: "application/json", "User-Agent": "PulseDesk/1.0 (personal research)" },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        stopped = true;
        return null;
      }
      if (res.status !== 200) return null;
      const text = await res.text();
      if (/^\s*</.test(text)) return null;
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  })();
  cache.set(path, { at: now, value });
  void value.then((v) => {
    if (v === null && cache.get(path)?.value === value) cache.delete(path);
  });
  return value;
}

/** A ticker's meta (name, exchange, first and last day with prices). Null with no token, on failure or over budget. */
export async function tiingoMeta(ticker: string, now = Date.now()): Promise<TiingoMeta | null> {
  try {
    const t = cleanTicker(ticker);
    if (!t) return null;
    return parseMeta(await getJson(`/${encodeURIComponent(t)}`, t, now));
  } catch {
    return null;
  }
}

/**
 * A ticker's daily bars between two days (YYYY-MM-DD, both included), oldest first. [] with no token, on failure,
 * over budget, or for a ticker with no prices. A delisted ticker's bars stop at its last trading day.
 */
export async function tiingoDaily(ticker: string, startDate: string, endDate: string, now = Date.now()): Promise<TiingoBar[]> {
  try {
    const t = cleanTicker(ticker);
    if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) return [];
    const q = new URLSearchParams({ startDate, endDate });
    return parseBars(await getJson(`/${encodeURIComponent(t)}/prices?${q}`, t, now));
  } catch {
    return [];
  }
}
