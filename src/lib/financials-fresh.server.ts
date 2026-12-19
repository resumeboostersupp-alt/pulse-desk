// Stored side of financials-fresh.ts: the last-report map (kv "earnings-reported", written by the catalysts reader) and
// the health count of companies whose shown quarter is older than their last report. Reads only; no outside request.
import type { Sql } from "./db.ts";
import { chaseDue, countStale, reportedOf, type ReportedMap } from "./financials-fresh.ts";

export const REPORTED_KEY = "earnings-reported";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The stored map, or {} when there is none or it cannot be read. */
export async function loadReported(sql: Sql): Promise<ReportedMap> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${REPORTED_KEY}`;
    const v = row ? asJson<ReportedMap>(row.value) : null;
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** Each stored company's newest quarter end (balance sheet or revenue, whichever is later) and when it was read. */
export async function storedQuarters(sql: Sql, prefix: string): Promise<Map<string, { quarterEnd: string | null; readAt: string | null }>> {
  const rows = await sql<{ key: string; q: string | null; b: string | null; read_at: string | null }>`
    select key, value->'figures'->'quarters'->-1->>'end' as q, value->'figures'->'balance'->>'end' as b, value->>'readAt' as read_at
    from kv where key like ${`${prefix}%`}`;
  const out = new Map<string, { quarterEnd: string | null; readAt: string | null }>();
  for (const r of rows) {
    const ends = [r.q, r.b].filter((x): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
    out.set(r.key.slice(prefix.length), { quarterEnd: ends[ends.length - 1] ?? null, readAt: r.read_at });
  }
  return out;
}

/** Companies a figures reader should ask for again now because a newer quarter was reported (financials-fresh chaseDue). */
export async function chaseSet(sql: Sql, prefix: string, nowMs: number): Promise<Set<string>> {
  try {
    const [map, stored] = await Promise.all([loadReported(sql), storedQuarters(sql, prefix)]);
    const out = new Set<string>();
    for (const [s, v] of stored) if (chaseDue(v.quarterEnd, v.readAt, reportedOf(map, s), nowMs)) out.add(s);
    return out;
  } catch {
    return new Set();
  }
}

/**
 * The health count: of the companies with stored figures (the Under $10 reader's and the any-price reader's, the
 * newer quarter of the two per company) and a known last report, how many show a quarter older than that report.
 */
export async function staleFinancials(sql: Sql, today: string): Promise<{ stale: number; checked: number; symbols: string[] }> {
  const [map, a, b] = await Promise.all([loadReported(sql), storedQuarters(sql, "cheap-growth-figs:"), storedQuarters(sql, "growth-any-figs:")]);
  const best = new Map<string, string | null>();
  for (const src of [a, b]) for (const [s, v] of src) { const cur = best.get(s); if (cur == null || (v.quarterEnd && v.quarterEnd > cur)) best.set(s, v.quarterEnd ?? cur ?? null); }
  // The pages show the newer of these and the kept SEC filing copy (growth-any.server.ts figuresFor -> pickFigures); the
  // Nasdaq readers are gated since 2026-12-08, so without the SEC copy this counted a store nobody shows (green1).
  try {
    const [{ secFiguresFor }, { newestQuarter }] = await Promise.all([import("./sec-figures.server.ts"), import("./sec-figures.ts")]);
    const sec = await secFiguresFor(sql, [...best.keys()]);
    for (const [s, v] of sec) {
      const q = newestQuarter(v.figures);
      const cur = best.get(s);
      if (q && (cur == null || q > cur)) best.set(s, q);
    }
  } catch {
    /* the Nasdaq-era quarters stand */
  }
  return countStale([...best].map(([symbol, quarterEnd]) => ({ symbol, quarterEnd })), map, today);
}

/** One stock's cash pile and stale-quarter label from the stored Nasdaq figures (either reader), for the stock page. */
export async function pileFor(sql: Sql, symbol: string, today: string): Promise<{ pile: import("./cash-pile.ts").CashPile | null; quarterEnd: string | null; newerReported: string | null; readAt: string | null } | null> {
  const [{ figuresFor }, { cashPile }, { newerReported }] = await Promise.all([import("./growth-any.server.ts"), import("./cash-pile.ts"), import("./financials-fresh.ts")]);
  const got = (await figuresFor(sql, [symbol])).get(symbol);
  const f = got?.stored.figures;
  if (!f) return null;
  const quarterEnd = [f.quarters?.[f.quarters.length - 1]?.end, f.balance?.end].filter((x): x is string => !!x).sort().pop() ?? null;
  return {
    pile: cashPile(f.flows ?? (f.balance ? [f.balance] : null), today),
    quarterEnd,
    newerReported: newerReported(quarterEnd, reportedOf(await loadReported(sql), symbol), today),
    readAt: got?.stored.readAt ?? null,
  };
}
