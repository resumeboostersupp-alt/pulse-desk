// buys10: /api/jobs?mode=buys10-figures. Reads only, no outside host, no price: the figures back to 2009 (filing_history,
// worked out by src/lib/filings/xbrl.ts) beside the site's other copy of the same companies' filings (kv
// "sec-fundamentals:<SYMBOL>", worked out by the separate reader src/lib/outside/sec-facts.ts and src/lib/value/facts.ts).
// Two pieces of code reading one source: a difference is a fault in one of them, or a figure filed since.
import type { Sql } from "../db.ts";
import type { Fundamentals } from "../outside/sec-facts.ts";
import { historyFigures, type HistoryRow } from "../filings/history.ts";
import type { ValueFacts } from "../value/facts.ts";
import { daysBetween } from "./inputs.ts";

export type Kept = { data: Fundamentals | null; value?: ValueFacts | null };
export type Pair = { figure: string; end: string; history: number; other: number; same: boolean };
/** Within half of one percent, or $1. */
const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, 0.005 * Math.abs(b));

const lastOf = (rows: readonly HistoryRow[], is: (r: HistoryRow) => boolean): HistoryRow | undefined => { for (let i = rows.length - 1; i >= 0; i--) if (is(rows[i])) return rows[i]; return undefined; };
/** Every figure both copies hold for the same period: the newest twelve months, the newest balance sheet and share count, and up to six past fiscal years. */
export function compareCompany(rows: readonly HistoryRow[], kept: Kept): Pair[] {
  const out: Pair[] = [];
  const at = (end: string | null | undefined) => { const r = end ? lastOf(rows, (x) => Math.abs(daysBetween(x[1], end)) <= 5) : undefined; return r ? historyFigures(r) : null; };
  const put = (figure: string, end: string, a: unknown, b: unknown) => { if (typeof a === "number" && typeof b === "number") out.push({ figure, end, history: a, other: b, same: same(a, b) }); };
  const d = kept.data;
  if (d?.ttm.end) { const h = at(d.ttm.end); if (h) { put("sales, twelve months", d.ttm.end, h.ttm_rev, d.ttm.revenue); put("profit, twelve months", d.ttm.end, h.ttm_ni, d.ttm.netIncome); put("operating cash, twelve months", d.ttm.end, h.ttm_cfo, d.ttm.operatingCashFlow); } }
  if (d?.latest) { const h = at(d.latest.end); if (h) put("equity", d.latest.end, h.equity, d.latest.equity); }
  if (d?.shares) { const r = lastOf(rows, (x) => x[2] === d.shares!.asOf); if (r) put("shares", d.shares.asOf, historyFigures(r).shares_out, d.shares.value); }
  for (const y of kept.value?.years ?? []) { const h = at(y.end); if (h) { put("sales, past year", y.end, h.ttm_rev, y.revenue); put("profit, past year", y.end, h.ttm_ni, y.netIncome); put("equity, past year", y.end, h.equity, y.equity); } }
  return out;
}

export async function figuresCheck(sql: Sql, markets: ReadonlyArray<{ s: string; cap: number }>, take = 30, more = 170): Promise<Record<string, unknown>> {
  const held = await sql<{ cik: string; symbol: string }>`select h.cik, c.symbol from filing_history h join filing_companies c on c.cik = h.cik where h.days > 0 and c.symbol is not null order by h.cik`;
  const cap = new Map(markets.map((m) => [m.s.replace(/[./]/g, "-"), m.cap])), key = (s: string) => s.replace(/[./]/g, "-");
  const big = [...held].sort((a, b) => (cap.get(key(b.symbol)) ?? 0) - (cap.get(key(a.symbol)) ?? 0)).slice(0, take), rest = held.filter((x) => !big.includes(x)), step = Math.max(1, Math.floor(rest.length / more));
  const pick = [...big, ...rest.filter((_, i) => i % step === 0).slice(0, more)];
  const kv = new Map((await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${pick.map((x) => `sec-fundamentals:${key(x.symbol)}`)}::text[])`).map((r) => [String(r.key).slice("sec-fundamentals:".length), (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as Kept]));
  const rows = new Map((await sql<{ cik: string; rows: unknown }>`select cik, rows from filing_history where cik = any(${pick.map((x) => x.cik)}::text[])`).map((r) => [String(r.cik), (typeof r.rows === "string" ? JSON.parse(r.rows) : r.rows) as HistoryRow[]]));
  const tally: Record<string, { compared: number; same: number }> = {}, differ: Array<Record<string, unknown>> = [];
  let companies = 0, clean = 0;
  const largest = big.map((x) => {
    const k = kv.get(key(x.symbol)), p = k ? compareCompany(rows.get(x.cik) ?? [], k) : [];
    return { symbol: x.symbol, compared: p.length, same: p.filter((q) => q.same).length };
  });
  for (const x of pick) {
    const k = kv.get(key(x.symbol)), p = k ? compareCompany(rows.get(x.cik) ?? [], k) : [];
    if (!p.length) continue;
    companies++;
    if (p.every((q) => q.same)) clean++;
    for (const q of p) { const t = (tally[q.figure] ??= { compared: 0, same: 0 }); t.compared++; if (q.same) t.same++; else if (differ.length < 80) differ.push({ symbol: x.symbol, ...q }); }
  }
  // the stricter BUY's newest kept list by sector and size, beside every stock as easy to trade ($20M a day, $5 a share)
  const { readStrictDays } = await import("../buys6/shown.server.ts");
  const list = (await readStrictDays(sql))[0];
  const lean = async (names: readonly string[] | null) => {
    const r = await sql<{ sector: string | null; cap: number | null }>`select sector, cap from screener_rows where kind in ('stock', 'adr') and (${names === null} and dollar_vol >= 2e7 and close >= 5 or symbol = any(${names ?? []}::text[]))`;
    const by: Record<string, number> = {};
    for (const x of r) by[x.sector ?? "not given"] = (by[x.sector ?? "not given"] ?? 0) + 1;
    const n = (lo: number, hi: number) /* $ millions */ => r.filter((x) => x.cap != null && Number(x.cap) >= lo && Number(x.cap) < hi).length;
    return { n: r.length, sectors: Object.fromEntries(Object.entries(by).sort((a, b) => b[1] - a[1])), over200B: n(2e5, Infinity), from10Bto200B: n(1e4, 2e5), from2Bto10B: n(2e3, 1e4), under2B: n(0, 2e3), noSize: r.filter((x) => x.cap == null).length };
  };
  const strictList = list ? { day: list.day, listed: list.names.length, shown: await lean(list.names.map((x) => x[0])), asEasyToTrade: await lean(null) } : null;
  return { ok: true, strictList, note: "No price and no return is read.", held: held.length, asked: pick.length, companies, clean, figures: tally, largest, differ };
}
