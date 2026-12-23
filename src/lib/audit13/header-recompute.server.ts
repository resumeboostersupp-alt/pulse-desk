// audit13 item 2: the store half of header-recompute.ts. For each named stock, its last 400 days of closes_daily (on
// today's share basis, close x adj_factor, as every reader uses them) and the same figures in plain SQL. Store reads
// only; nothing written, no outside host. Reached through the secret-guarded
// GET /api/collect?only=audit1&family=header&s=CCL,AAPL,... (at most 20), in the database window.
import type { Sql } from "../db.ts";
import { compareHeader, type HeaderCheck, type SqlFigures, type StoredClose } from "./header-recompute.ts";

/** The SQL figures for one stock ($1). Written apart from headerFigures on purpose: it must not share its code. */
export const HEADER_SQL = `
  with d as (
    select day, close * coalesce(adj_factor, 1) as c, volume::float8 as v, row_number() over (order by day desc) as k
    from closes_daily where symbol = $1 and close > 0 and day > current_date - 400)
  select (select day::text from d where k = 1) as day,
    (select c from d where k = 1) as price,
    (select c from d where k = 2) as prev,
    (select max(c) from d where k <= 252) as year_high,
    (select min(c) from d where k <= 252) as year_low,
    (select count(*)::int from d where k <= 252) as year_bars,
    (select v from d where k = 1) as volume,
    (select case when count(*) = 30 and count(v) = 30 then avg(v) end from d where k between 2 and 31) as avg30,
    (select c from d where extract(year from day) < (select extract(year from day) from d where k = 1) order by day desc limit 1) as ytd_base`;

const num = (x: unknown): number | null => (x == null ? null : Number.isFinite(Number(x)) ? Number(x) : null);

export async function readHeaderChecks(sql: Sql, symbols: string[]): Promise<{ at: string; symbols: HeaderCheck[]; mismatches: number; note: string }> {
  const out: HeaderCheck[] = [];
  for (const s of symbols) {
    const rows = (await sql.query(`select day::text as day, close * coalesce(adj_factor, 1) as c, volume::float8 as v from closes_daily where symbol = $1 and close > 0 and day > current_date - 400 order by day`, [s])) as Array<{ day: string; c: unknown; v: unknown }>;
    const [q] = (await sql.query(HEADER_SQL, [s])) as Array<Record<string, unknown>>;
    const figures: SqlFigures = { day: (q?.day as string | null) ?? null, price: num(q?.price), prev: num(q?.prev), yearHigh: num(q?.year_high), yearLow: num(q?.year_low), yearBars: Number(q?.year_bars ?? 0), volume: num(q?.volume), avg30: num(q?.avg30), ytdBase: num(q?.ytd_base) };
    const stored: StoredClose[] = rows.map((r) => ({ day: r.day, c: Number(r.c), v: num(r.v) }));
    out.push(compareHeader(s, stored, figures));
  }
  return {
    at: new Date().toISOString(),
    symbols: out,
    mismatches: out.reduce((a, x) => a + x.mismatches, 0),
    note: "The ticker header's figures by its own function (headerFigures) on each stock's stored daily closes, against the same figures in plain SQL. Closes only: no day range; the 52-week high and low are of closes.",
  };
}
