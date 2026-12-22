// pipeline11 (brief item 2), read only: is each stock's every store on one share basis? For each pair of stores, the
// stocks whose closes over the same sessions differ by a steady ratio: another share basis, a split one store applied
// and the other did not.
//   GET /api/collect?only=pipeline7&step=basis[&days=120]   (nothing written)
// Marketstack's closes are as traded, so a steady ratio there is expected before a split; the recorded splits in the
// window are listed with the pair groups that match them, so a pair that sees none of them says so.
// pipeline12: the census was blind (0 stocks for every pair, 2026-12-22 14:01Z): it asked for one ratio over the whole
// window, which a split never gives. It now groups each stock's off days by ratio (pipeline12/basis.ts) and says what
// each pair compared (stocks, sessions, first and last day), with `nothing` when it compared none, as reconcile does.
import type { Sql } from "../db.ts";
import { OFF, seenBy, stepsOf, type OffDay, type Recorded } from "../pipeline12/basis.ts";

const PAIRS: ReadonlyArray<{ name: string; a: string; b: string; min: number }> = [
  { name: "scan rows as read (screen_days_adj) / long store on today's basis (closes_daily x adj_factor)", a: "s", b: "c", min: 2 },
  { name: "Marketstack as traded / long store on today's basis", a: "m", b: "c", min: 2 },
  // One newest close per stock: a single session off is listed.
  { name: "every-stock store's newest close (universe_names) / long store", a: "u", b: "c", min: 1 },
];

const WITH = `
  with c as (select symbol, day, close * adj_factor as x from closes_daily where day > $1::date and close > 0),
    s as (select symbol, day, close_adj as x from screen_days_adj where day > $1::date and close > 0),
    m as (select replace(q.symbol, '.', '-') as symbol, e.day, e.close as x from marketstack_queue q join marketstack_eod e on e.symbol = q.ms_symbol where q.scope = 'us' and e.day > $1::date and e.close > 0),
    u as (select replace(symbol, '.', '-') as symbol, price_day as day, price as x from universe_names where venue <> 'foreign' and price > 0 and price_day > $1::date)`;
const JOIN = (a: string, b: string) => `j as (select ${a}.symbol, ${a}.day, ${a}.x / ${b}.x as r from ${a} join ${b} on ${b}.symbol = ${a}.symbol and ${b}.day = ${a}.day)`;
/** Off days fetched per pair at most (each a stock-session that differs by more than 0.2%). */
export const OFF_ROWS = 60_000;

export async function basisCensus(sql: Sql, opts: { days?: number; now?: () => number } = {}): Promise<unknown> {
  const days = Math.max(5, Math.min(400, opts.days ?? 120));
  const now = opts.now ?? Date.now;
  const from = new Date(now() - days * 86_400_000).toISOString().slice(0, 10);
  const out: Record<string, unknown> = { days, from };
  const recorded: Recorded[] = [];
  try {
    const a = await sql.query<{ symbol: string; day: string; factor: number; list: string }>(
      `select replace(symbol, '.', '-') as symbol, effective::text as day, factor, 'price_adjustments ' || kind as list from price_adjustments where effective > $1::date and abs(ln(factor)) > ${OFF}
       union all select replace(symbol, '.', '-'), day::text, factor, 'marketstack_splits' from marketstack_splits where day > $1::date and abs(ln(factor)) > ${OFF}`, [from]);
    for (const r of a) recorded.push({ symbol: String(r.symbol), day: String(r.day).slice(0, 10), factor: Number(r.factor), list: String(r.list) });
  } catch (e) {
    out.recordedError = e instanceof Error ? e.message.slice(0, 200) : "failed";
  }
  const seen: Record<string, string[]> = {};
  for (const p of PAIRS) {
    try {
      const [n] = await sql.query<{ stocks: number; sessions: number; first: string | null; last: string | null }>(`${WITH}, ${JOIN(p.a, p.b)} select count(distinct symbol)::int as stocks, count(*)::int as sessions, min(day)::text as first, max(day)::text as last from j`, [from]);
      const off = (await sql.query<{ symbol: string; day: string; r: number }>(`${WITH}, ${JOIN(p.a, p.b)} select symbol, day::text as day, r from j where r > 0 and abs(ln(r)) > ${OFF} order by symbol, day limit ${OFF_ROWS}`, [from]))
        .map((r): OffDay => ({ symbol: String(r.symbol), day: String(r.day).slice(0, 10), r: Number(r.r) }));
      const steps = stepsOf(off, p.min);
      const compared = { stocks: Number(n?.stocks ?? 0), sessions: Number(n?.sessions ?? 0), first: n?.first ? String(n.first).slice(0, 10) : null, last: n?.last ? String(n.last).slice(0, 10) : null };
      const recordedSeen = recorded.map((s) => ({ s, step: seenBy(s, steps) })).filter((x) => x.step);
      for (const x of recordedSeen) seen[`${x.s.symbol} ${x.s.day}`] = [...(seen[`${x.s.symbol} ${x.s.day}`] ?? []), p.a + "/" + p.b];
      out[p.name] = {
        compared,
        ...(compared.sessions === 0 ? { nothing: `no stock-session is held by both stores after ${from}` } : {}),
        offSessions: off.length, offCapped: off.length >= OFF_ROWS,
        stocks: new Set(steps.map((s) => s.symbol)).size,
        rows: steps.slice(0, 400).map((s) => ({ ...s, split: recorded.find((r) => seenBy(r, [s])) ?? null })),
      };
    } catch (e) {
      out[p.name] = { error: e instanceof Error ? e.message.slice(0, 200) : "failed" };
    }
  }
  // Each recorded split and the pairs that see it. Marketstack against the long store should see every split whose
  // earlier sessions are in the window; one it does not see is listed under `unseen` with the reason unknown.
  const uniq = [...new Map(recorded.map((r) => [`${r.symbol} ${r.day}`, r])).values()];
  out.recordedSplits = { count: uniq.length, seen: uniq.filter((r) => seen[`${r.symbol} ${r.day}`]).map((r) => ({ ...r, by: seen[`${r.symbol} ${r.day}`] })), unseen: uniq.filter((r) => !seen[`${r.symbol} ${r.day}`]).slice(0, 200) };
  return out;
}
