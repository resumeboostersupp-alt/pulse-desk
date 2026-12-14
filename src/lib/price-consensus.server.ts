// The server's side of the price check (rule and reasons: price-consensus.ts): each source's own latest print for one
// market, read with requests the site already makes elsewhere.
//   US stock:  Alpaca's IEX snapshot (owner's key; data.alpaca.markets) and Yahoo's chart feed (query1.finance.yahoo.com).
//   Coin:      Coinbase Exchange's ticker (api.exchange.coinbase.com) and Kraken's ticker (api.kraken.com), where each
//              trades the coin against the dollar. Coins read from a further exchange (venue-coins.ts) are checked
//              against nothing here: one venue, said as such.
// Pyth's print joins in the browser (it arrives on the page's own live stream; price-check.tsx), so the server makes no
// Pyth request. Every request goes through politeFetch (one at a time per host, a refusal held for an hour for every
// reader); answers are kept 20 seconds per market in this server's memory. A source that does not answer is simply
// absent: it is never replaced by another host. Disagreements are written to price_checks (migration 0074), at most
// one row per market and source every ten minutes.
import { politeFetch } from "./polite-fetch.ts";
import { lastClosedSession, sessionCloseMs } from "./nyse-calendar.ts";
import { checkRows, consolidate, type Consolidated, type PriceClass, type SourcePrint } from "./price-consensus.ts";

const KEEP_MS = 20_000;
const LOG_EVERY_MS = 10 * 60_000;
const UA = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export type PriceCheckView = { id: string; cls: PriceClass; open: boolean; prints: SourcePrint[]; at: number };

const kept = new Map<string, { at: number; view: PriceCheckView }>();
const logged = new Map<string, number>();
const KRAKEN_BASE: Record<string, string> = { BTC: "XBT", DOGE: "XDG" };

async function json(url: string, fetchFn?: Fetch, headers: Record<string, string> = UA): Promise<unknown | null> {
  try {
    const res = await politeFetch(url, { headers, timeoutMs: 8000 }, fetchFn ? { fetchFn, shareHolds: false } : {});
    if (res.status !== 200) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

const pos = (x: unknown): number | null => {
  const v = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isFinite(v) && v > 0 ? v : null;
};

/** Yahoo's chart answer to its last regular-market print. */
export function yahooPrint(raw: unknown, readAt: number): SourcePrint | null {
  const meta = (raw as { chart?: { result?: Array<{ meta?: { regularMarketPrice?: unknown; regularMarketTime?: unknown } }> } } | null)?.chart?.result?.[0]?.meta;
  const price = pos(meta?.regularMarketPrice);
  const t = pos(meta?.regularMarketTime);
  return price == null ? null : { source: "Yahoo", price, asOf: t != null && t > 946_684_800 ? t * 1000 : null, readAt };
}
/** Coinbase Exchange's /products/{id}/ticker answer. */
export function coinbasePrint(raw: unknown, readAt: number): SourcePrint | null {
  const r = raw as { price?: unknown; time?: unknown } | null;
  const price = pos(r?.price);
  const t = typeof r?.time === "string" ? Date.parse(r.time) : NaN;
  return price == null ? null : { source: "Coinbase", price, asOf: Number.isFinite(t) ? t : null, readAt };
}
/** Kraken's /0/public/Ticker answer for one pair: the last trade (c[0]); Kraken gives no trade time here. */
export function krakenPrint(raw: unknown, readAt: number): SourcePrint | null {
  const r = raw as { error?: unknown[]; result?: Record<string, { c?: unknown[] }> } | null;
  if (!r?.result || (Array.isArray(r.error) && r.error.length)) return null;
  const first = Object.values(r.result)[0];
  const price = pos(first?.c?.[0]);
  return price == null ? null : { source: "Kraken", price, asOf: null, readAt };
}

export type PriceCheckDeps = { fetch?: Fetch; now?: () => number; alpaca?: (symbol: string) => Promise<SourcePrint | null>; /** Marketstack's stored close for the last finished session (marketstack.server.ts marketstackClosePrint). Tests pass their own; with a test fetch and none given, it is not read. */ marketstack?: (symbol: string) => Promise<SourcePrint | null>; open?: boolean; sql?: { query: (text: string, params: unknown[]) => Promise<unknown> } | null };

async function alpacaPrint(symbol: string, readAt: number): Promise<SourcePrint | null> {
  try {
    const { alpacaKeys, fetchStockSnapshots } = await import("./outside/alpaca.ts");
    (await import("./outside/env-alias.ts")).ensureEnvAliases();
    const keys = alpacaKeys();
    if (!keys || !/^[A-Z]{1,5}$/.test(symbol)) return null;
    const [q] = await fetchStockSnapshots([symbol], keys, (u, i) => politeFetch(String(u), { headers: ((i as RequestInit | undefined)?.headers ?? {}) as Record<string, string>, timeoutMs: 8000 }));
    return q ? { source: "Alpaca (IEX)", price: q.price, asOf: q.asOf, readAt } : null;
  } catch {
    return null;
  }
}

/** Every source's print for one market. `kind`: "equity" or "crypto" (other kinds have one source and are not checked). */
export async function readPriceCheck(id: string, kind: string, deps: PriceCheckDeps = {}): Promise<PriceCheckView | null> {
  const clock = deps.now ?? Date.now;
  const cls: PriceClass | null = kind === "equity" ? "stock" : kind === "crypto" ? "coin" : null;
  const sym = String(id ?? "").trim().toUpperCase();
  if (!cls || !/^[A-Z0-9.\-]{1,16}$/.test(sym)) return null;
  const key = `${cls}|${sym}`;
  const hit = kept.get(key);
  if (hit && clock() - hit.at < KEEP_MS) return hit.view;
  const prints: SourcePrint[] = [];
  let open = true;
  if (cls === "stock") {
    const { isMarketOpen } = await import("./nyse-calendar.ts");
    open = deps.open ?? isMarketOpen(clock());
    const [a, y] = await Promise.all([
      deps.alpaca ? deps.alpaca(sym) : alpacaPrint(sym, clock()),
      json(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym.replace(/\./g, "-"))}?interval=1m&range=1d`, deps.fetch),
    ]);
    if (a) prints.push(a);
    const yp = yahooPrint(y, clock());
    if (yp) prints.push(yp);
    // A third source when the market is closed (marketstack2, 2026-12-12): Marketstack's end-of-day close, only once
    // its closes have passed the accuracy comparison, and only as a like-for-like witness: when another source's print
    // is from after the close (an after-hours trade), the close is left out, so it can never get that print rejected.
    if (!open && prints.length) {
      const m = await (deps.marketstack ? deps.marketstack(sym) : deps.fetch ? Promise.resolve(null) : import("./marketstack.server.ts").then(async (x) => x.marketstackClosePrint(await (await import("@/lib/db")).getSql(), sym, clock()))).catch(() => null);
      if (m && m.asOf != null && prints.every((p) => (p.asOf ?? p.readAt) <= (m.asOf as number) + 5 * 60_000)) prints.push(m);
    }
  } else {
    const { isKrakenCoin, isPolledCoin, KRAKEN_PAIRS } = await import("./market-lists.ts");
    if (!/^[A-Z0-9]{1,12}-USD$/.test(sym) || isPolledCoin(sym)) return null;
    const base = sym.replace(/-USD$/, "");
    const krakenPair = KRAKEN_PAIRS.get(sym)?.pair ?? `${KRAKEN_BASE[base] ?? base}USD`;
    const [c, k] = await Promise.all([
      isKrakenCoin(sym) ? Promise.resolve(null) : json(`https://api.exchange.coinbase.com/products/${encodeURIComponent(sym)}/ticker`, deps.fetch),
      json(`https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(krakenPair)}`, deps.fetch),
    ]);
    const cp = coinbasePrint(c, clock());
    if (cp) prints.push(cp);
    const kp = krakenPrint(k, clock());
    if (kp) prints.push(kp);
  }
  const view: PriceCheckView = { id: sym, cls, open, prints, at: clock() };
  kept.set(key, { at: clock(), view });
  if (kept.size > 2000) for (const [k2, v] of kept) if (clock() - v.at > KEEP_MS) kept.delete(k2);
  // Keep disagreements for the audit trail (never throws; no store, no row).
  try {
    const c: Consolidated = consolidate(prints, cls, clock(), open, cls === "stock" && !open ? sessionCloseMs(lastClosedSession(clock(), 0)) : null);
    const rows = checkRows(sym, c).filter((r) => clock() - (logged.get(`${r.market}|${r.source}`) ?? 0) > LOG_EVERY_MS);
    if (rows.length) {
      const sql = deps.sql === undefined ? await (await import("@/lib/db")).getSql() : deps.sql;
      if (sql) {
        for (const r of rows) logged.set(`${r.market}|${r.source}`, clock());
        await sql.query(
          `insert into price_checks (market, source, price, consensus, gap, band, verdict, others)
           select x.market, x.source, x.price, x.consensus, x.gap, x.band, x.verdict, x.others from jsonb_to_recordset($1::jsonb) as x(market text, source text, price float8, consensus float8, gap float8, band float8, verdict text, others jsonb)`,
          [JSON.stringify(rows)],
        );
      }
    }
  } catch {
    /* the check is shown either way */
  }
  return view;
}

/** Disagreement counts for the health page: rows kept in the last day, by verdict and by source. Null without the table. */
export async function priceCheckDay(sql: { query: <T>(text: string, params?: unknown[]) => Promise<T[]> }): Promise<{ rows: number; markets: number; rejected: number; bySource: Record<string, number> } | null> {
  try {
    const got = await sql.query<{ source: string; verdict: string; n: number; markets: number }>(`select source, verdict, count(*)::int as n, count(distinct market)::int as markets from price_checks where at > now() - interval '24 hours' group by 1, 2`);
    const bySource: Record<string, number> = {};
    let rows = 0;
    let rejected = 0;
    let markets = 0;
    for (const r of got) {
      rows += r.n;
      markets = Math.max(markets, r.markets);
      if (r.verdict === "rejected") rejected += r.n;
      bySource[r.source] = (bySource[r.source] ?? 0) + r.n;
    }
    return { rows, markets, rejected, bySource };
  } catch {
    return null;
  }
}
