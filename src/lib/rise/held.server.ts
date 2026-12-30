// rise1 item b: what the site holds, by year, for the study of what made stocks go up (/api/jobs?rise=years|gone).
// Counts only, store reads only.
//
// `goneByYear` is the registered scorer of 2026-12-30-rise1-listings-gone-by-year. It reads the Tiingo sample frame's
// first and last days, and like every reader of that store it gives totals: no ticker, price or return leaves this file.
import type { Sql } from "../db.ts";
import { MAX_ROWS } from "../marketstack.ts";
import { HISTORY_FROM } from "./gone-test.ts";

/** Each dated store: its table, the column that says when the thing became public or happened, and which rows. */
const STORES: ReadonlyArray<{ id: string; table: string; day: string; what?: string; where?: string }> = [
  { id: "SEC filings, all forms", table: "sec_filings", day: "filed", what: "cik" },
  { id: "Results (8-K item 2.02)", table: "sec_filings", day: "filed", what: "cik", where: "form = '8-K' and items like '%2.02%'" },
  { id: "Agreements (8-K item 1.01)", table: "sec_filings", day: "filed", what: "cik", where: "form = '8-K' and items like '%1.01%'" },
  { id: "Deals closed (8-K item 2.01)", table: "sec_filings", day: "filed", what: "cik", where: "form = '8-K' and items like '%2.01%'" },
  { id: "Other news (8-K items 7.01, 8.01)", table: "sec_filings", day: "filed", what: "cik", where: "form = '8-K' and (items like '%7.01%' or items like '%8.01%')" },
  { id: "Yearly and quarterly reports", table: "sec_filings", day: "filed", what: "cik", where: "form in ('10-K', '10-Q', '20-F', '40-F')" },
  { id: "Insider forms (Form 4)", table: "sec_filings", day: "filed", what: "cik", where: "form = '4'" },
  { id: "Insider buys and sells read", table: "insider_trades", day: "filed", what: "symbol" },
  { id: "Small-company deals read", table: "small_deals", day: "filed", what: "symbol" },
  { id: "House trades", table: "congress_trades", day: "filing_date" },
  { id: "Senate trades", table: "senate_trades", day: "filed" },
  { id: "Short interest reports", table: "short_interest_reports", day: "settle_date", what: "symbol" },
  { id: "Dividends (Marketstack, not shown)", table: "marketstack_dividends", day: "ex_day", what: "symbol" },
  { id: "Splits (with the long price history, not used as facts)", table: "marketstack_splits", day: "day", what: "symbol" },
  { id: "News headlines", table: "news_items", day: "published", what: "source" },
  { id: "Economic series", table: "observations", day: "period_start", what: "series_id" },
  { id: "New listings (IPO papers)", table: "ipo_filings", day: "filed" },
  { id: "Listings that left or changed", table: "listing_events", day: "day", what: "symbol" },
];

/** Rows and names a year in each store. A store that cannot be read says so and the rest still come. */
export async function yearsHeld(sql: Sql): Promise<Array<{ store: string; years?: Record<string, [rows: number, names: number | null]>; error?: string }>> {
  const out = [];
  for (const s of STORES) {
    try {
      const rows = (await sql.query(`select extract(year from ${s.day})::int as y, count(*)::int as n, ${s.what ? `count(distinct ${s.what})::int` : "null::int"} as names from ${s.table} where ${s.day} >= '2011-01-01'${s.where ? ` and ${s.where}` : ""} group by 1 order by 1`)) as Array<{ y: number; n: number; names: number | null }>;
      out.push({ store: s.id, years: Object.fromEntries(rows.map((r) => [String(r.y), [Number(r.n), r.names == null ? null : Number(r.names)] as [number, number | null]])) });
    } catch (e) {
      out.push({ store: s.id, error: e instanceof Error ? e.message.slice(0, 120) : "failed" });
    }
  }
  return out;
}

export type GoneYear = { year: number; venue: string; trading: number; stoppedSince: number; heldLiving: number; heldStopped: number };
/** Of the stocks trading on 1 July of each year: how many have stopped since, and how many of each the history holds. */
export async function goneByYear(sql: Sql, from = 2011, to = 2026): Promise<GoneYear[]> {
  const rows = await sql<{ y: number; venue: string; n: number; gone: number; held: number; held_gone: number }>`
    select y::int as y, f.venue, count(*)::int as n, count(*) filter (where f.delisted)::int as gone,
      count(*) filter (where b.symbol is not null and not f.delisted)::int as held, count(*) filter (where b.symbol is not null and f.delisted)::int as held_gone
    from generate_series(${from}::int, ${to}::int) as y
    join tiingo_frame f on f.start_day <= make_date(y::int, 7, 1) and f.end_day >= make_date(y::int, 7, 1)
    left join marketstack_bars b on b.symbol = replace(f.ticker, '-', '.') and b.first_day <= make_date(y::int, 7, 1)
    group by 1, 2 order by 1, 2`;
  return rows.map((r) => ({ year: Number(r.y), venue: r.venue, trading: Number(r.n), stoppedSince: Number(r.gone), heldLiving: Number(r.held), heldStopped: Number(r.held_gone) }));
}

/** Totals only. Gone stocks of the research list that traded after our history starts, and how many the directory says have daily prices. */
export async function costOfAll(sql: Sql) {
  const [r] = await sql<Record<string, number>>`
    with gone as (
      select replace(f.ticker, '-', '.') as s, greatest(f.start_day, ${HISTORY_FROM}::date) as a, f.end_day as z from tiingo_frame f where f.delisted and f.end_day >= ${HISTORY_FROM}::date
    ), g as (
      select s, a, z, greatest(1, round((z - a + 1) * 252 / 365.25))::int as days, exists (select 1 from marketstack_tickers t where t.symbol = gone.s and t.us and t.has_eod) as listed,
        exists (select 1 from marketstack_bars b where b.symbol = gone.s) as reused from gone
    )
    select count(*)::int as gone, count(distinct s)::int as tickers, count(*) filter (where listed)::int as listed, count(*) filter (where reused)::int as reused, count(*) filter (where listed and not reused)::int as askable,
      coalesce(sum(ceil(days / ${MAX_ROWS}::float8)), 0)::int as all_requests, coalesce(sum(ceil(days / ${MAX_ROWS}::float8)) filter (where listed and not reused), 0)::int as askable_requests,
      coalesce(sum(days), 0)::int as all_rows, coalesce(sum(days) filter (where listed and not reused), 0)::int as askable_rows
    from g`;
  const [b] = await sql<{ n: number; bytes: number }>`select coalesce(sum(n), 0)::float8 as n, pg_total_relation_size('marketstack_bars')::float8 as bytes from marketstack_bars`;
  const perRow = Number(b.n) > 0 ? Number(b.bytes) / Number(b.n) : null, mb = (rows: number) => (perRow == null ? null : Math.round((rows * perRow) / 1e6));
  return { ...r, bytesPerStoredRow: perRow, allMb: mb(Number(r.all_rows)), askableMb: mb(Number(r.askable_rows)), requestsAre: "one for each 1,000 sessions a company; splits and dividends would add two a company" };
}
