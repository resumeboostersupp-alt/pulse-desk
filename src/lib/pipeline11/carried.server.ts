// pipeline11 (amendment 2026-12-21-pipeline11-share-basis rule 7): closes filled from Marketstack on a day it shows
// no trade (volume 0) are the last price carried forward, as Yahoo's own series carries it. They stay filled, and are
// marked with volume 0 so no reader takes them for a trade.
//   GET /api/collect?only=pipeline7&step=carried[&apply=1]   (a dry run unless apply=1; writes in the window only)
import type { Sql } from "../db.ts";

export type CarriedRun = { apply: boolean; filled: number; withBar: number; noTrade: number; marked: number; stocks: number; rows: Array<{ symbol: string; day: string; close: number; marketstackClose: number }> };

const CARRIED_SQL = `
  select c.symbol, c.day::text as day, c.close, e.close as ms_close, e.volume as ms_volume, c.volume
  from closes_daily c join marketstack_queue q on q.scope = 'us' and (q.symbol = c.symbol or q.symbol = replace(c.symbol, '-', '.'))
  join marketstack_eod e on e.symbol = q.ms_symbol and e.day = c.day
  where c.source = 'marketstack-gap'`;

export async function markCarried(sql: Sql, opts: { apply: boolean }): Promise<CarriedRun> {
  const [n] = await sql.query<{ n: number }>("select count(*)::int as n from closes_daily where source = 'marketstack-gap'");
  const rows = await sql.query<{ symbol: string; day: string; close: number; ms_close: number; ms_volume: number | null; volume: number | null }>(CARRIED_SQL);
  const none = rows.filter((r) => r.ms_volume != null && Number(r.ms_volume) === 0);
  const out: CarriedRun = { apply: opts.apply, filled: Number(n?.n ?? 0), withBar: rows.length, noTrade: none.length, marked: 0, stocks: new Set(none.map((r) => r.symbol)).size, rows: none.map((r) => ({ symbol: String(r.symbol), day: String(r.day).slice(0, 10), close: Number(r.close), marketstackClose: Number(r.ms_close) })) };
  const todo = none.filter((r) => r.volume == null);
  if (opts.apply && todo.length) {
    const got = await sql.query<{ n: number }>(
      `with u as (update closes_daily c set volume = 0 from unnest($1::text[], $2::date[]) as t(s, d)
         where c.symbol = t.s and c.day = t.d and c.source = 'marketstack-gap' and c.volume is null returning 1) select count(*)::int as n from u`,
      [todo.map((r) => String(r.symbol)), todo.map((r) => String(r.day).slice(0, 10))],
    );
    out.marked = Number(got[0]?.n ?? 0);
  }
  return out;
}
