// pipeline11 (brief item 2), read only: is each stock's every store on one share basis? For each pair of stores, the
// stocks whose closes over the same sessions differ by a steady ratio (the median more than 0.2% from 1, every day
// within 0.5% of the median): another share basis, a split one store applied and the other did not.
//   GET /api/collect?only=pipeline7&step=basis   (nothing written)
// Marketstack's closes are as traded, so a steady ratio there is expected after a split; the split lists' entries in
// the same days are shown beside it to tell the two apart.
import type { Sql } from "../db.ts";

const PAIRS: ReadonlyArray<{ name: string; a: string; b: string }> = [
  { name: "scan rows as read (screen_days_adj) / long store on today's basis (closes_daily x adj_factor)", a: "s", b: "c" },
  { name: "Marketstack as traded / long store on today's basis", a: "m", b: "c" },
  { name: "every-stock store's newest close (universe_names) / long store", a: "u", b: "c" },
];

const SQL = (a: string, b: string) => `
  with c as (select symbol, day, close * adj_factor as x from closes_daily where day > current_date - $1::int and close > 0),
    s as (select symbol, day, close_adj as x from screen_days_adj where day > current_date - $1::int and close > 0),
    m as (select replace(q.symbol, '.', '-') as symbol, e.day, e.close as x from marketstack_queue q join marketstack_eod e on e.symbol = q.ms_symbol where q.scope = 'us' and e.day > current_date - $1::int and e.close > 0),
    u as (select replace(symbol, '.', '-') as symbol, price_day as day, price as x from universe_names where venue <> 'foreign' and price > 0 and price_day > current_date - $1::int),
    j as (select ${a}.symbol, ${a}.day, ${a}.x / ${b}.x as r from ${a} join ${b} on ${b}.symbol = ${a}.symbol and ${b}.day = ${a}.day),
    g as (select symbol, count(*)::int as n, percentile_cont(0.5) within group (order by r) as med, min(r) as lo, max(r) as hi, min(day)::text as first, max(day)::text as last from j group by symbol)
  select * from g where abs(ln(med)) > 0.002 and lo / med > 0.995 and hi / med < 1.005 order by abs(ln(med)) desc limit 400`;

export async function basisCensus(sql: Sql, opts: { days?: number } = {}): Promise<unknown> {
  const days = opts.days ?? 30;
  const out: Record<string, unknown> = { days };
  for (const p of PAIRS) {
    try {
      const rows = await sql.query<{ symbol: string; n: number; med: number; lo: number; hi: number; first: string; last: string }>(SQL(p.a, p.b), [days]);
      out[p.name] = { stocks: rows.length, rows: rows.map((r) => ({ symbol: String(r.symbol), sessions: Number(r.n), ratio: Math.round(Number(r.med) * 1e5) / 1e5, from: String(r.first).slice(0, 10), to: String(r.last).slice(0, 10) })) };
    } catch (e) {
      out[p.name] = { error: e instanceof Error ? e.message.slice(0, 200) : "failed" };
    }
  }
  return out;
}
