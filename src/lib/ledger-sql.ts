// The SQL the Record and Screener pages run, kept apart from ledger.server.ts so ledger-sql.test.ts can run each
// statement against an in-memory Postgres (PGlite) with the real migrations. Every aggregation happens in the
// database with no row limit (audit 2026-12, plumbing M4 and M5; markets C4).
import type { Sql } from "./db.ts";
import { PRICE_BANDS } from "./events.ts";

/** The inner edges of the price bands, for width_bucket: a price below the first edge is band 0, and so on. */
export const BAND_EDGES: number[] = PRICE_BANDS.slice(1).map(([lo]) => lo);
/** Prices outside [0, BAND_TOP) belong to no band, as in bandOf(). */
export const BAND_TOP = PRICE_BANDS[PRICE_BANDS.length - 1][1];

export type BandCell = { band: number; n: number; yes: number; price: number | null };
export type KindCount = { kind: string; graded: number; hits: number; voided: number; waiting: number };

const num = (v: unknown): number => (v == null || !Number.isFinite(Number(v)) ? 0 : Number(v));
const numOrNull = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/** Every band, in order, with empty bands filled in, from rows of (band, n, yes, price). */
export function bandsFrom(rows: Array<{ band: unknown; n: unknown; yes: unknown; price: unknown }>): BandCell[] {
  const out: BandCell[] = PRICE_BANDS.map((_, band) => ({ band, n: 0, yes: 0, price: null }));
  for (const row of rows) {
    const band = Number(row.band);
    if (!out[band]) continue;
    out[band] = { band, n: num(row.n), yes: num(row.yes), price: numOrNull(row.price) };
  }
  return out;
}

/**
 * Settled crowd prices by band, one row per contract per day written (a contract listed for 20 days counts 20 times,
 * so the page calls these "daily prices", not contracts).
 */
export async function crowdBandsDaily(sql: Sql): Promise<BandCell[]> {
  const rows = await sql.query<{ band: number; n: number; yes: number; price: number | null }>(
    `select width_bucket(quoted, $1::float8[]) as band, count(*)::int as n, count(*) filter (where hit)::int as yes, avg(quoted) as price
     from estimates where kind = 'crowd' and hit is not null and quoted >= 0 and quoted < $2
     group by 1 order by 1`,
    [BAND_EDGES, BAND_TOP],
  );
  return bandsFrom(rows);
}

/** The same, counting each contract once: the last price written for it before it closed. */
export async function crowdBandsLast(sql: Sql): Promise<BandCell[]> {
  const rows = await sql.query<{ band: number; n: number; yes: number; price: number | null }>(
    `with last as (
       select distinct on (subject) subject, quoted, hit from estimates
       where kind = 'crowd' and hit is not null and made_at < due_at
       order by subject, made_at desc, id desc
     )
     select width_bucket(quoted, $1::float8[]) as band, count(*)::int as n, count(*) filter (where hit)::int as yes, avg(quoted) as price
     from last where quoted >= 0 and quoted < $2 group by 1 order by 1`,
    [BAND_EDGES, BAND_TOP],
  );
  return bandsFrom(rows);
}

/** Where the site gave its own odds too: both miss scores (Brier) per kind of contract, over every settled row. */
export async function crowdPaired(sql: Sql): Promise<Array<{ group: string; n: number; crowd: number; ours: number }>> {
  const rows = await sql.query<{ grp: string; n: number; crowd: number; ours: number }>(
    `select case when detail->>'group' = 'Climate' then 'Weather' else coalesce(detail->>'group', 'Other') end as grp,
       count(*)::int as n,
       avg(power(quoted - (case when hit then 1 else 0 end), 2)) as crowd,
       avg(power((detail->>'ours')::float8 - (case when hit then 1 else 0 end), 2)) as ours
     from estimates where kind = 'crowd' and hit is not null and quoted is not null and detail->>'ours' is not null
     group by 1 order by 1`,
  );
  return rows.filter((r) => num(r.n) > 0).map((r) => ({ group: String(r.grp), n: num(r.n), crowd: num(r.crowd), ours: num(r.ours) }));
}

/** Per estimate kind: graded (a yes or no), hits, voided (closed without a yes or no) and waiting. */
export async function kindCounts(sql: Sql): Promise<KindCount[]> {
  const rows = await sql.query<{ kind: string; graded: number; hits: number; voided: number; waiting: number }>(
    `select kind,
       count(*) filter (where hit is not null)::int as graded,
       count(*) filter (where hit)::int as hits,
       count(*) filter (where graded_at is not null and hit is null)::int as voided,
       count(*) filter (where graded_at is null)::int as waiting
     from estimates group by kind order by kind`,
  );
  return rows.map((r) => ({ kind: String(r.kind), graded: num(r.graded), hits: num(r.hits), voided: num(r.voided), waiting: num(r.waiting) }));
}

/**
 * The Screener's forward record. Each flag is graded on the next `horizon` STORED SESSIONS' own daily returns,
 * compounded (a split does not disturb a day's own return, while raw stored closes graded one as a crash), and only
 * when the stock has a row on each of those sessions (audit markets C4; `lead(close, 5)` counted rows, not sessions).
 */
export function screenTallySql(horizon: number): string {
  const h = Math.max(1, Math.floor(horizon));
  const product = Array.from({ length: h }, (_, i) => `(1 + lead(ret1, ${i + 1}) over w)`).join(" * ");
  return `
    with sessions as (select day, row_number() over (order by day) as k from (select distinct day from screen_days) d),
    flagged as (
      select s.symbol, s.day, x.k, s.surge, s.plunge, s.high63, s.low63, s.ret1 from screen_days s join sessions x on x.day = s.day
    ),
    later as (
      select surge, plunge, high63, low63, ${product} - 1 as fwd, lead(k, ${h}) over w - k as span
      from flagged window w as (partition by symbol order by day)
    )
    select count(*)::int as n, count(*) filter (where fwd > 0)::int as up, avg(fwd) as avg,
      count(*) filter (where surge)::int as surge_n, count(*) filter (where surge and fwd > 0)::int as surge_up, avg(fwd) filter (where surge) as surge_avg,
      count(*) filter (where plunge)::int as plunge_n, count(*) filter (where plunge and fwd > 0)::int as plunge_up, avg(fwd) filter (where plunge) as plunge_avg,
      count(*) filter (where high63)::int as high_n, count(*) filter (where high63 and fwd > 0)::int as high_up, avg(fwd) filter (where high63) as high_avg,
      count(*) filter (where low63)::int as low_n, count(*) filter (where low63 and fwd > 0)::int as low_up, avg(fwd) filter (where low63) as low_avg
    from later where fwd is not null and span = ${h}`;
}
