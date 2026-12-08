// The parsers for the Kalshi and Polymarket reads added on 2026-12-07 (owner: "add every kalshi source we can get our
// hands on"). Pure: no network. Every Kalshi read goes through the paced queue in bets-guard (one reader, 400 ms apart)
// from the live site's server only; the shapes below are written from Kalshi's public Trade API v2 documentation and
// checked by the collector after deploy (kalshi-sources.test.ts holds the fixtures).
//
//   GET /markets/trades?ticker=…&limit=…        recent trades on one market (opened market panel)
//   GET /series/{series}                        series metadata: frequency, contract terms, fee type (already read for
//                                               the settlement sources; the same reply, more fields kept)
//   GET /exchange/status                        whether the exchange and trading are up
//   GET /exchange/announcements                 the exchange's own notices
//   GET /exchange/schedule                      maintenance windows
//   CLOB GET /book?token_id=…  (Polymarket)     the Yes token's book, as depth beside Kalshi's
import type { Depth } from "./bets-board.ts";

const num = (x: unknown): number | null => {
  const n = typeof x === "string" && x.trim() !== "" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(n) ? n : null;
};
const iso = (x: unknown): string | null => {
  const t = typeof x === "string" ? Date.parse(x) : typeof x === "number" ? x * (x < 1e12 ? 1000 : 1) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const text = (x: unknown, n = 200) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, n) : "");

// ------------------------------------------------------------------ trades

export type Trade = { at: string; /** Yes price in dollars. */ yes: number; count: number; /** Which side the taker bought. */ taker: "yes" | "no" | null };

/**
 * Kalshi's recent trades (GET /markets/trades?ticker=…): { trades: [{ trade_id, ticker, count | count_fp, yes_price
 * (cents) | yes_price_dollars, no_price…, taker_side, created_time }], cursor }. Newest first, at most `n`.
 */
export function parseKalshiTrades(body: unknown, n = 20): Trade[] {
  const list = (body as { trades?: unknown } | null)?.trades;
  const out: Trade[] = [];
  for (const t of Array.isArray(list) ? (list as Array<Record<string, unknown>>) : []) {
    if (!t || typeof t !== "object") continue;
    const yes = num(t.yes_price_dollars) ?? (num(t.yes_price) != null ? (num(t.yes_price) as number) / 100 : null);
    const count = num(t.count_fp) ?? num(t.count);
    const at = iso(t.created_time);
    if (yes == null || !(yes > 0 && yes < 1) || count == null || !(count > 0) || !at) continue;
    out.push({ at, yes, count, taker: t.taker_side === "yes" ? "yes" : t.taker_side === "no" ? "no" : null });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, n);
}

/** A plain summary of recent trades: how many, how many contracts, the share bought by Yes takers, the price range. */
export function tradeSummary(trades: Trade[]): { n: number; contracts: number; yesShare: number | null; low: number | null; high: number | null } {
  const contracts = trades.reduce((s, t) => s + t.count, 0);
  const sided = trades.filter((t) => t.taker != null);
  const yes = sided.filter((t) => t.taker === "yes").reduce((s, t) => s + t.count, 0);
  const sidedTotal = sided.reduce((s, t) => s + t.count, 0);
  return {
    n: trades.length,
    contracts,
    yesShare: sidedTotal > 0 ? yes / sidedTotal : null,
    low: trades.length ? Math.min(...trades.map((t) => t.yes)) : null,
    high: trades.length ? Math.max(...trades.map((t) => t.yes)) : null,
  };
}

// ------------------------------------------------------------------ series metadata

export type SeriesMeta = { ticker: string; title: string; frequency: string; category: string; contractUrl: string; termsUrl: string; feeType: string; feeMultiplier: number | null };

/** GET /series/{ticker}: { series: { ticker, title, frequency, category, contract_url, contract_terms_url, fee_type, fee_multiplier, settlement_sources } }. */
export function parseSeriesMeta(body: unknown): SeriesMeta | null {
  const s = (body as { series?: Record<string, unknown> } | null)?.series;
  if (!s || typeof s !== "object" || typeof s.ticker !== "string") return null;
  const url = (x: unknown) => (typeof x === "string" && /^https?:\/\//.test(x) ? x : "");
  return {
    ticker: s.ticker,
    title: text(s.title, 160),
    frequency: text(s.frequency, 40),
    category: text(s.category, 60),
    contractUrl: url(s.contract_url),
    termsUrl: url(s.contract_terms_url),
    feeType: text(s.fee_type, 40),
    feeMultiplier: num(s.fee_multiplier),
  };
}

// ------------------------------------------------------------------ the exchange

export type ExchangeState = {
  /** null when the reply did not say. */
  exchangeActive: boolean | null;
  tradingActive: boolean | null;
  resumesAt: string | null;
  announcements: Array<{ at: string | null; kind: string; message: string }>;
  /** Maintenance windows still to come or under way. */
  maintenance: Array<{ from: string; to: string | null }>;
};

/** GET /exchange/status: { exchange_active, trading_active, exchange_estimated_resume_time }. */
export function parseExchangeStatus(body: unknown): Pick<ExchangeState, "exchangeActive" | "tradingActive" | "resumesAt"> {
  const b = (body ?? {}) as Record<string, unknown>;
  return {
    exchangeActive: typeof b.exchange_active === "boolean" ? b.exchange_active : null,
    tradingActive: typeof b.trading_active === "boolean" ? b.trading_active : null,
    resumesAt: iso(b.exchange_estimated_resume_time),
  };
}

/** GET /exchange/announcements: { announcements: [{ type, message, delivery_time, status }] }. Active ones, newest first. */
export function parseAnnouncements(body: unknown, n = 5): ExchangeState["announcements"] {
  const list = (body as { announcements?: unknown } | null)?.announcements;
  return (Array.isArray(list) ? (list as Array<Record<string, unknown>>) : [])
    .filter((a) => a && typeof a === "object" && text(a.message) && (a.status == null || a.status === "active"))
    .map((a) => ({ at: iso(a.delivery_time), kind: text(a.type, 20) || "info", message: text(a.message, 400) }))
    .sort((x, y) => (y.at ?? "").localeCompare(x.at ?? ""))
    .slice(0, n);
}

/** GET /exchange/schedule: { schedule: { maintenance_windows: [{ start_datetime, end_datetime }] } }. Windows not yet over at `now`. */
export function parseMaintenance(body: unknown, now: number): ExchangeState["maintenance"] {
  const list = (body as { schedule?: { maintenance_windows?: unknown } } | null)?.schedule?.maintenance_windows;
  return (Array.isArray(list) ? (list as Array<Record<string, unknown>>) : [])
    .map((w) => ({ from: iso(w?.start_datetime), to: iso(w?.end_datetime) }))
    .filter((w): w is { from: string; to: string | null } => !!w.from && (w.to == null || Date.parse(w.to) > now))
    .sort((a, b) => a.from.localeCompare(b.from))
    .slice(0, 3);
}

/** One plain line for the Kalshi tab, or "" when all is normal and nothing is announced. */
export function exchangeLine(s: ExchangeState, now: number): string {
  const parts: string[] = [];
  if (s.exchangeActive === false) parts.push(`Kalshi says the exchange is closed${s.resumesAt ? `, expected back ${s.resumesAt.slice(0, 16).replace("T", " ")} UTC` : ""}`);
  else if (s.tradingActive === false) parts.push("Kalshi says trading is paused (outside trading hours or halted): quotes may not move");
  const soon = s.maintenance.find((w) => Date.parse(w.from) - now < 2 * 86400000);
  if (soon) parts.push(`maintenance ${Date.parse(soon.from) <= now ? "under way" : `from ${soon.from.slice(0, 16).replace("T", " ")} UTC`}${soon.to ? ` to ${soon.to.slice(0, 16).replace("T", " ")} UTC` : ""}`);
  return parts.join("; ");
}

// ------------------------------------------------------------------ Polymarket's book

/**
 * Polymarket CLOB GET /book?token_id=… for the Yes token: { bids: [{price, size}], asks: [{price, size}] } as the same
 * Depth Kalshi's book is drawn with (best first, running totals). Null when it is not a book.
 */
export function parsePolyBook(body: unknown, levels = 12): Depth | null {
  const b = body as { bids?: unknown; asks?: unknown } | null;
  if (!b || typeof b !== "object" || (!Array.isArray(b.bids) && !Array.isArray(b.asks))) return null;
  const read = (list: unknown) =>
    (Array.isArray(list) ? (list as Array<Record<string, unknown>>) : [])
      .map((l) => ({ price: num(l?.price), size: num(l?.size) }))
      .filter((l): l is { price: number; size: number } => l.price != null && l.price > 0 && l.price < 1 && l.size != null && l.size > 0);
  const run = (xs: Array<{ price: number; size: number }>) => {
    let total = 0;
    return xs.slice(0, levels).map((x) => ({ ...x, total: (total += x.size) }));
  };
  return { bids: run(read(b.bids).sort((x, y) => y.price - x.price)), asks: run(read(b.asks).sort((x, y) => x.price - y.price)) };
}
