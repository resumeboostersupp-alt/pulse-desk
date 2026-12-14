// "Big and unusual calls today" (and puts) rebuilt on Alpaca's indicative option feed (options2, owner 2026-12-14:
// "Yes look for another free source"). The table read Nasdaq's option chains until api.nasdaq.com refused the server
// on 2026-12-08. Pure: no network, no database; the reader is options-big.server.ts. Source survey with a verdict per
// source: research/options2-sources.md.
//
// WHAT THE FEED IS. Alpaca's free ("Basic") plan, on the owner's existing key: per contract the day's volume, an
// indicative bid and ask (derived from OPRA, not the consolidated quote), the last trade (15 minutes late), and the
// previous day's open interest from the trading API's contracts list. Daily option bars (since February 2024) give
// each contract's own average volume. Nothing here is called real time.
//
// THE FIVE MEASURES ON EVERY ROW: volume / open interest; volume / the contract's mean daily volume over the prior
// BIG_RULE.avgSessions sessions; premium in dollars (ESTIMATED: volume x mid x 100, the last price without a two-sided
// quote); strike against spot and the expiry; the read time and the source.
//
// HONESTY. Context, not a direction claim: the options lean (calls) passed before costs only and did not pass after a
// 0.5% cost (research/models-6-9-summary.md). Every flag is untested and in no score. No new test is registered; any
// test on these rows must be registered before its first outcome.
import { previousSession } from "./nyse-calendar.ts";
import { ALPACA_HOST } from "./outside/alpaca.ts";
import { ALPACA_TRADING_HOST, OPTIONS_FEED_LABEL, type LiveContract } from "./outside/alpaca-options.ts";

export const BIG_VERSION = "big-alpaca-v1";
export const BIG_SOURCE_LABEL = OPTIONS_FEED_LABEL;
export const BIG_CONTEXT = "Context, not a direction claim: the options lean failed after costs (passed before costs only; not after a 0.5% cost). Untested, in no score. No advice.";

/** Every threshold and budget in one place (the research note quotes them). */
export const BIG_RULE = {
  /** A contract is looked at with at least this many contracts traded today and at least a day left. */
  minVolume: 100,
  /** At most this many contracts per underlying have their own average read (largest estimated premium first). */
  candidates: 40,
  /** (a) volume at least this many times open interest, with at least volOiMinVolume contracts (as the Nasdaq table). */
  volOi: 3,
  volOiMinVolume: 500,
  /** (b) volume at least this many times the contract's own average, with at least avgMinVolume contracts and avgMinDays sessions of history. */
  avgMultiple: 5,
  avgMinVolume: 250,
  avgMinDays: 5,
  avgSessions: 20,
  /** (c) estimated premium at or above this ($); "whale" at or above whale. */
  premium: 250_000,
  whale: 1_000_000,
  /** The chain read: expiries within this many calendar days, strikes within this share of the price. */
  chainDays: 60,
  band: 0.3,
  chainPages: 3,
  oiPages: 2,
  barsPages: 3,
  /** Rows kept per underlying. */
  rowsPerSymbol: 12,
} as const;

export type BigFlag = "vol-oi" | "vs-average" | "premium" | "whale";
export const BIG_FLAG_WORDS: Record<BigFlag, string> = {
  "vol-oi": `Volume ${BIG_RULE.volOi}x open interest`,
  "vs-average": `${BIG_RULE.avgMultiple}x its own average`,
  premium: "Premium $250k+",
  whale: "Whale: premium $1M+",
};

export type BigSide = "at or above the ask" | "at or below the bid" | "between bid and ask" | "unknown";

export type BigRow = {
  symbol: string;
  id: string;
  type: "C" | "P";
  expiry: string;
  daysLeft: number;
  strike: number;
  spot: number;
  /** strike / spot - 1 (above the price is positive). */
  strikeVsSpot: number;
  /** Out of the money by: calls strike / spot - 1, puts 1 - strike / spot; negative = in the money. */
  otm: number;
  volume: number;
  openInterest: number | null;
  oiDate: string | null;
  volOi: number | null;
  /** Mean daily volume over the prior sessions (from the contract's first bar in the window); null when the bars were not read. */
  avgVolume: number | null;
  avgDays: number | null;
  /** volume / avgVolume; null without history (avgDays 0) or without bars. */
  volAvg: number | null;
  price: number | null;
  priceFrom: "mid" | "last" | null;
  /** volume x price x 100, ESTIMATED. */
  premium: number | null;
  bid: number | null;
  ask: number | null;
  last: number | null;
  iv: number | null;
  side: BigSide;
  flags: BigFlag[];
  /** When the site read the chain (ISO), the quote's and the last trade's own times (ms), and the source. */
  readAt: string;
  quoteAt: number | null;
  lastAt: number | null;
  source: string;
};

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const SYMBOL = /^[A-Z]{1,5}(\.[A-Z])?$/;

/** GET /v2/options/contracts for one underlying over an expiry window: previous day's open interest. */
export function contractsRangeUrl(symbol: string, from: string, until: string, spot: number, band: number, pageToken: string | null = null): string {
  const p = new URLSearchParams({ underlying_symbols: symbol, expiration_date_gte: from, expiration_date_lte: until, limit: "10000", strike_price_gte: (spot * (1 - band)).toFixed(2), strike_price_lte: (spot * (1 + band)).toFixed(2) });
  if (pageToken) p.set("page_token", pageToken);
  return `https://${ALPACA_TRADING_HOST}/v2/options/contracts?${p}`;
}

/** GET /v1beta1/options/bars: daily bars for up to 100 contracts. */
export function barsUrl(ids: readonly string[], start: string, end: string, pageToken: string | null = null): string {
  const p = new URLSearchParams({ symbols: ids.slice(0, 100).join(","), timeframe: "1Day", start, end, limit: "10000" });
  if (pageToken) p.set("page_token", pageToken);
  return `https://${ALPACA_HOST}/v1beta1/options/bars?${p}`;
}

export type DayVolume = { day: string; v: number };

/** One page of the bars answer: contract -> [{ day, v }], oldest first as sent. Odd entries are left out. */
export function parseBarsPage(json: unknown): { bars: Map<string, DayVolume[]>; next: string | null } {
  const top = json && typeof json === "object" ? (json as { bars?: unknown; next_page_token?: unknown }) : {};
  const bars = new Map<string, DayVolume[]>();
  const raw = top.bars && typeof top.bars === "object" && !Array.isArray(top.bars) ? (top.bars as Record<string, unknown>) : {};
  for (const [id, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const out: DayVolume[] = [];
    for (const b of list) {
      if (!b || typeof b !== "object") continue;
      const { t, v } = b as { t?: unknown; v?: unknown };
      const day = typeof t === "string" && /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null;
      const vol = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
      if (!day || !Number.isFinite(vol) || vol < 0) continue;
      out.push({ day, v: vol });
    }
    if (out.length) bars.set(id, out);
  }
  return { bars, next: typeof top.next_page_token === "string" && top.next_page_token ? top.next_page_token : null };
}

/** The `n` sessions before `day`, newest first. */
export function priorSessions(day: string, n: number = BIG_RULE.avgSessions): string[] {
  const out: string[] = [];
  let d = day;
  for (let i = 0; i < n; i++) out.push((d = previousSession(d)));
  return out;
}

/**
 * The contract's mean daily volume over `sessions` (newest first). Sessions with no bar count as zero, but only from
 * the contract's first bar inside the window (a contract listed last week is not averaged over a month it did not
 * exist). No bar in the window: { mean: 0, days: 0 } (answered, no history to compare with).
 */
export function averageOf(bars: readonly DayVolume[], sessions: readonly string[]): { mean: number; days: number } {
  const window = new Set(sessions);
  const inside = bars.filter((b) => window.has(b.day));
  if (!inside.length) return { mean: 0, days: 0 };
  const first = inside.map((b) => b.day).sort()[0];
  const counted = sessions.filter((s) => s >= first).length;
  const sum = inside.reduce((a, b) => a + b.v, 0);
  return { mean: sum / counted, days: counted };
}

const midOf = (c: Pick<LiveContract, "bid" | "ask">): number | null => (c.bid != null && c.ask != null && c.ask > 0 && c.ask >= c.bid ? (c.bid + c.ask) / 2 : null);
const priceOf = (c: LiveContract): { price: number | null; from: "mid" | "last" | null } => {
  const m = midOf(c);
  if (m != null) return { price: m, from: "mid" };
  return c.last != null && c.last > 0 ? { price: c.last, from: "last" } : { price: null, from: null };
};
const premiumOf = (c: LiveContract): number | null => {
  const { price } = priceOf(c);
  return price != null && c.volume > 0 ? Math.round(c.volume * price * 100 * 100) / 100 : null;
};

/** The contracts whose own average is worth reading: traded, at least a day left, largest estimated premium first. */
export function candidateIds(contracts: readonly LiveContract[], today: string, cap: number = BIG_RULE.candidates): string[] {
  return contracts
    .filter((c) => c.volume >= BIG_RULE.minVolume && daysBetween(today, c.expiry) >= 1)
    .sort((a, b) => (premiumOf(b) ?? 0) - (premiumOf(a) ?? 0) || b.volume - a.volume || (a.id < b.id ? -1 : 1))
    .slice(0, cap)
    .map((c) => c.id);
}

function sideOf(c: LiveContract): BigSide {
  if (c.last == null || c.bid == null || c.ask == null || !(c.ask > 0) || c.ask < c.bid) return "unknown";
  if (c.last >= c.ask) return "at or above the ask";
  if (c.last <= c.bid) return "at or below the bid";
  return "between bid and ask";
}

/** The flags one row earns. */
export function flagsOfRow(r: Pick<BigRow, "volume" | "openInterest" | "volAvg" | "avgDays" | "premium" | "daysLeft">): BigFlag[] {
  if (r.daysLeft < 1 || r.volume < BIG_RULE.minVolume) return [];
  const out: BigFlag[] = [];
  if (r.volume >= BIG_RULE.volOiMinVolume && r.openInterest != null && r.volume >= BIG_RULE.volOi * r.openInterest) out.push("vol-oi");
  if (r.volAvg != null && r.avgDays != null && r.avgDays >= BIG_RULE.avgMinDays && r.volume >= BIG_RULE.avgMinVolume && r.volAvg >= BIG_RULE.avgMultiple) out.push("vs-average");
  if (r.premium != null && r.premium >= BIG_RULE.premium) out.push(r.premium >= BIG_RULE.whale ? "whale" : "premium");
  return out;
}

/**
 * The flagged rows of one underlying's chain, largest estimated premium first, at most BIG_RULE.rowsPerSymbol.
 * `avg` is null when the bars were not read (the average columns then say so); a contract missing from a read map
 * had no average read (not a candidate).
 */
export function bigRows(symbol: string, contracts: readonly LiveContract[], spot: number, today: string, readAt: string, avg: ReadonlyMap<string, { mean: number; days: number }> | null): BigRow[] {
  const out: BigRow[] = [];
  for (const c of contracts) {
    const daysLeft = daysBetween(today, c.expiry);
    if (c.volume < BIG_RULE.minVolume || daysLeft < 1) continue;
    const { price, from } = priceOf(c);
    const a = avg?.get(c.id) ?? null;
    const avgVolume = a ? Math.round(a.mean * 100) / 100 : null;
    const volAvg = a && a.days > 0 && a.mean > 0 ? Math.round((c.volume / a.mean) * 100) / 100 : null;
    const row: BigRow = {
      symbol,
      id: c.id,
      type: c.type,
      expiry: c.expiry,
      daysLeft,
      strike: c.strike,
      spot,
      strikeVsSpot: c.strike / spot - 1,
      otm: c.type === "C" ? c.strike / spot - 1 : 1 - c.strike / spot,
      volume: c.volume,
      openInterest: c.openInterest,
      oiDate: c.openInterestDate,
      volOi: c.openInterest != null && c.openInterest > 0 ? Math.round((c.volume / c.openInterest) * 100) / 100 : null,
      avgVolume,
      avgDays: a ? a.days : null,
      volAvg,
      price,
      priceFrom: from,
      premium: premiumOf(c),
      bid: c.bid,
      ask: c.ask,
      last: c.last,
      iv: c.iv,
      side: sideOf(c),
      flags: [],
      readAt,
      quoteAt: c.quoteAt,
      lastAt: c.lastAt,
      source: BIG_SOURCE_LABEL,
    };
    row.flags = flagsOfRow(row);
    if (row.flags.length) out.push(row);
  }
  return out.sort((a, b) => (b.premium ?? 0) - (a.premium ?? 0) || b.volume - a.volume || (a.id < b.id ? -1 : 1)).slice(0, BIG_RULE.rowsPerSymbol);
}

/**
 * The order underlyings are read in: the most-traded first, by each one's total option volume at its last read; then
 * the seed list (the fixed liquid list, OCC's busiest, the alert symbols) in its own order. Bad symbols dropped.
 */
export function readOrder(lastTotals: Record<string, number>, seed: readonly string[]): string[] {
  const ranked = Object.entries(lastTotals)
    .filter(([s, v]) => SYMBOL.test(s) && Number.isFinite(v))
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([s]) => s);
  return [...new Set([...ranked, ...seed.map((s) => s.trim().toUpperCase())])].filter((s) => SYMBOL.test(s));
}
