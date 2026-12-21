// pipeline9 (read only): closes that sit exactly halfway between the closes beside them. Three closes of 2026-12-17 did
// (TK 12.96 between 12.55 and 13.37, HL, NWL). A filled-in average would look like that, and so does chance, so the
// count is set against closes one, two and three cents off the halfway point on the same rows (a smooth spread puts
// about as many there), and against Marketstack's stored bar of the same session. Nothing is changed on it.
//   GET /api/collect?only=audit1&family=midpoints
import type { Sql } from "../db.ts";

export const MIDPOINT_SESSIONS = 60;

/**
 * One row a day, source and price group. `off0`: exactly halfway. `near`: 1, 2 or 3 cents to either side (six places, so
 * near / 6 is what chance gives at one of them; a little low for cheap stocks, whose closes bunch nearer the middle).
 * Only rows with three whole-cent closes, an even sum (else no cent is halfway) and a two-session move over 1%.
 */
export const MIDPOINT_SQL = `
  with sess as (select day, row_number() over (order by day) as k from (select day from closes_daily where day > current_date - 130 group by day having count(*) > $1::int) x),
    s as (select c.symbol, c.day, c.source, c.close, z.k, round(c.close * 100) as b,
        lag(round(c.close * 100)) over w as a, lead(round(c.close * 100)) over w as n, lag(z.k) over w as ka, lead(z.k) over w as kn,
        lag(c.adj_factor) over w as fa, c.adj_factor as f, lead(c.adj_factor) over w as fn,
        greatest(abs(c.close * 100 - round(c.close * 100)), abs(lag(c.close * 100) over w - lag(round(c.close * 100)) over w), abs(lead(c.close * 100) over w - lead(round(c.close * 100)) over w)) as frac
      from closes_daily c join sess z on z.day = c.day window w as (partition by c.symbol order by c.day)),
    t as (select s.*, (2 * b - a - n)::int as off from s
      where ka = k - 1 and kn = k + 1 and k > (select max(k) from sess) - $2::int and fa = f and fn = f and frac < 0.01 and a > 0 and abs(n / a - 1) > 0.01 and mod((a + n)::int, 2) = 0),
    j as (select t.*, (select e.close from marketstack_queue q join marketstack_eod e on e.symbol = q.ms_symbol where q.scope = 'us' and q.symbol in (t.symbol, replace(t.symbol, '-', '.')) and e.day = t.day limit 1) as ms
      from t where abs(off) in (0, 2, 4, 6))
  select t.day::text as day, t.source, t.close < 5 as cheap, count(*)::int as rows,
    count(*) filter (where t.off = 0)::int as off0, count(*) filter (where abs(t.off) in (2, 4, 6))::int as near,
    count(j.ms) filter (where j.off = 0)::int as ms0, count(*) filter (where j.off = 0 and abs(j.ms - j.close) < 0.006)::int as ms0_same,
    count(j.ms) filter (where j.off <> 0)::int as ms_near, count(*) filter (where j.off <> 0 and abs(j.ms - j.close) < 0.006)::int as ms_near_same,
    (array_agg(j.symbol order by j.symbol) filter (where j.off = 0 and abs(j.ms - j.close) >= 0.006))[1:10] as ms0_apart
  from t left join j on j.symbol = t.symbol and j.day = t.day group by 1, 2, 3 order by 1, 2, 3`;

export type MidpointRow = { day: string; source: string; cheap: boolean; rows: number; off0: number; near: number; ms0: number; ms0_same: number; ms_near: number; ms_near_same: number; ms0_apart: string[] | null };
export type MidpointSum = { rows: number; halfway: number; byChance: number; bar: number; barSame: number; nearBar: number; nearBarSame: number };

export function sumMidpoints(rows: readonly MidpointRow[]): MidpointSum {
  const n = (k: "rows" | "off0" | "near" | "ms0" | "ms0_same" | "ms_near" | "ms_near_same") => rows.reduce((a, r) => a + Number(r[k]), 0);
  return { rows: n("rows"), halfway: n("off0"), byChance: Math.round((n("near") / 6) * 10) / 10, bar: n("ms0"), barSame: n("ms0_same"), nearBar: n("ms_near"), nearBarSame: n("ms_near_same") };
}

const by = (rows: readonly MidpointRow[], key: (r: MidpointRow) => string): Record<string, MidpointSum> => {
  const groups = new Map<string, MidpointRow[]>();
  for (const r of rows) groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
  return Object.fromEntries([...groups].map(([k, v]) => [k, sumMidpoints(v)]));
};

export async function readMidpoints(sql: Sql, opts: { minStocks?: number } = {}): Promise<Record<string, unknown>> {
  const rows = await sql.query<MidpointRow>(MIDPOINT_SQL, [opts.minStocks ?? 500, MIDPOINT_SESSIONS]);
  return {
    sessions: new Set(rows.map((r) => r.day)).size,
    all: sumMidpoints(rows),
    byDay: by(rows, (r) => String(r.day).slice(0, 10)),
    bySource: by(rows, (r) => r.source),
    byPrice: by(rows, (r) => (r.cheap ? "under $5" : "$5 and up")),
    barApart: rows.flatMap((r) => (r.ms0_apart ?? []).map((s) => `${s} ${String(r.day).slice(0, 10)}`)).slice(0, 40),
  };
}
