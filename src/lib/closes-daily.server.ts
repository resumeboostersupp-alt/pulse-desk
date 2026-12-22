// closes_daily: written by the nightly scan from the chart it already downloads, read by the swing steps and the
// health line (rules and reasons: closes-daily.ts). No outside request is made from this file.
//
// WRITING (storeCloses, called at the end of the scan with the bars it read). The first scan after this shipped has
// about 1.2 million rows to write (2,488 stocks, about 500 sessions each), more than fits beside the scan in one
// run, so the work is ordered and time-boxed: first every stock's newest 300 sessions (what the readers need), then
// the older rows with whatever time is left; what does not fit is written by the next night's scan from that night's
// chart. On an ordinary night only the new session is written. Rows go in by the thousand (unnest of three arrays).
// A failure here never fails the scan: the scan's own rows are already stored when this runs.
//
// READING (loadUnion): stored scan closes and the long store's adjusted closes, one series a stock (unionSeries).
// Until migration 0075 is applied the table does not exist: the read then returns the scan's closes alone.
import type { Sql } from "./db.ts";
import { SESSIONS_NEEDED, SOURCE_SPARK, WINDOW_DAYS, addToReport, basisChange, chartRows, emptyReport, rowsToWrite, storeNote, unionSeries, type ChartSeries, type ClosesStats, type Series, type StoredRow, type UnionReport } from "./closes-daily.ts";

export const STATS_KEY = "closes-daily-stats";
export const UNION_KEY = "closes-daily-union";
const BATCH_ROWS = 6000;
const PARALLEL = 3;

/** Rows as three columns (over a million on the first fill: no object a row). */
type Cols = { s: string[]; d: string[]; c: number[] };
const cols = (): Cols => ({ s: [], d: [], c: [] });
const put = (to: Cols, symbol: string, day: string, close: number) => {
  to.s.push(symbol);
  to.d.push(day);
  to.c.push(close);
};

async function insertRows(sql: Sql, rows: Cols, from: number, to: number, newest: string, readAt: string): Promise<void> {
  if (to <= from) return;
  // Only the newest session's row is ever rewritten (a bar read before it finished); every other stored row stays.
  await sql.query(
    `insert into closes_daily (symbol, day, close, volume, adj_factor, source, read_at)
     select t.s, t.d::date, t.c, null, 1, $4, $5::timestamptz from unnest($1::text[], $2::text[], $3::float8[]) as t(s, d, c)
     on conflict (symbol, day) do update set close = excluded.close, adj_factor = 1, source = excluded.source, read_at = excluded.read_at
       where closes_daily.day = $6::date`,
    [rows.s.slice(from, to), rows.d.slice(from, to), rows.c.slice(from, to), SOURCE_SPARK, readAt, newest],
  );
}

/** Writes batches a few at a time; starts no new ones after `until`. Returns how many rows were sent, in order. */
async function writeAll(sql: Sql, rows: Cols, newest: string, readAt: string, until: number): Promise<number> {
  let sent = 0;
  while (sent < rows.s.length && Date.now() < until) {
    const starts: number[] = [];
    for (let k = 0; k < PARALLEL && sent + k * BATCH_ROWS < rows.s.length; k++) starts.push(sent + k * BATCH_ROWS);
    await Promise.all(starts.map((from) => insertRows(sql, rows, from, Math.min(rows.s.length, from + BATCH_ROWS), newest, readAt)));
    sent = Math.min(rows.s.length, sent + starts.length * BATCH_ROWS);
  }
  return sent;
}

export async function readStats(sql: Sql): Promise<ClosesStats | null> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${STATS_KEY}`;
    if (!row) return null;
    return (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as ClosesStats;
  } catch {
    return null;
  }
}

/**
 * The scan's bars into closes_daily. `day`: the session the scan stored (bars after it are dropped, as the scan does).
 * Returns the clause for the scan's note.
 */
export async function storeCloses(sql: Sql, bars: ReadonlyMap<string, ChartSeries>, day: string, opts: { until?: number; now?: Date; universe?: number } = {}): Promise<string> {
  const until = opts.until ?? Infinity;
  const now = opts.now ?? new Date();
  const readAt = now.toISOString();
  // What is stored: each stock's span, and its newest few rows for the basis check.
  const spans = await sql<{ symbol: string; lo: string; hi: string; n: number }>`select symbol, min(day)::text as lo, max(day)::text as hi, count(*)::int as n from closes_daily group by symbol`;
  const span = new Map(spans.map((r) => [r.symbol, { lo: String(r.lo).slice(0, 10), hi: String(r.hi).slice(0, 10), n: Number(r.n) }]));
  const recent = spans.length ? await sql<{ symbol: string; day: string; close: number; adj_factor: number }>`select symbol, day::text as day, close, adj_factor from closes_daily where day > ${day}::date - 12 and day < ${day}::date` : [];
  const recentBy = new Map<string, StoredRow[]>();
  for (const r of recent) recentBy.set(r.symbol, [...(recentBy.get(r.symbol) ?? []), { day: String(r.day).slice(0, 10), close: Number(r.close), factor: Number(r.adj_factor) }]);

  const first = cols();
  const older = cols();
  let basisChanged = 0;
  let basisUnclear = 0;
  // pipeline2, the door (ingest/door.ts DAILY_CLOSE): a bar the source SENT with an impossible close (zero, negative,
  // over the plausible ceiling) is turned away into ingest_quarantine with its reason; a bar with no close (a gap the
  // chart leaves) and bars after the session are not data and are skipped as before.
  const { DAILY_CLOSE, rowProblem } = await import("./ingest/door.ts");
  const doorCtx = { now: now.getTime(), through: day };
  const turnedAway: Array<{ row: { symbol: string; day: string; close: number }; reason: string }> = [];
  for (const [symbol, chart] of bars) {
    for (let i = 0; i < chart.days.length; i++) {
      const c = chart.closes[i];
      if (c == null || chart.days[i] > day) continue;
      const reason = rowProblem(DAILY_CLOSE, { symbol, day: chart.days[i], close: c }, doorCtx);
      if (reason) turnedAway.push({ row: { symbol, day: chart.days[i], close: c }, reason });
    }
    const rows = chartRows(chart, day).filter((r) => !rowProblem(DAILY_CLOSE, { symbol, day: r.day, close: r.close }, doorCtx));
    if (!rows.length) continue;
    const stored = recentBy.get(symbol);
    if (stored?.length) {
      const b = basisChange(stored, new Map(rows.map((r) => [r.day, r.close])));
      if (b.kind === "changed") {
        await sql`update closes_daily set adj_factor = adj_factor * ${b.multiple}::float8 where symbol = ${symbol} and day <= ${b.through}::date`;
        basisChanged++;
      } else if (b.kind === "unclear") basisUnclear++;
    }
    const need = rowsToWrite(rows, span.get(symbol) ?? { lo: null, hi: null });
    let hasDay = false;
    for (const r of need.first) {
      put(first, symbol, r.day, r.close);
      if (r.day === day) hasDay = true;
    }
    // The session being stored is always sent: a bar read before it finished is replaced by the close.
    const last = rows[rows.length - 1];
    if (last.day === day && !hasDay) put(first, symbol, day, last.close);
    for (const r of need.older) put(older, symbol, r.day, r.close);
  }
  if (turnedAway.length) await (await import("./ingest/door.server.ts")).quarantine(sql, DAILY_CLOSE.dataset, SOURCE_SPARK, turnedAway, now.getTime());
  let added = await writeAll(sql, first, day, readAt, until);
  const firstDone = added === first.s.length;
  let olderSent = 0;
  if (firstDone) {
    // Each stock's older rows go newest first, so a write cut short leaves its stored days one unbroken run.
    olderSent = await writeAll(sql, older, day, readAt, until);
    added += olderSent;
  }
  const waitingStocks = new Set<string>(firstDone ? [] : first.s.slice(added));
  for (let i = olderSent; i < older.s.length; i++) waitingStocks.add(older.s[i]);
  const waiting = waitingStocks.size;
  const stats = await countStats(sql, day);
  const out: ClosesStats = { day, at: readAt, rows: stats.rows, stocks: stats.stocks, ready: stats.ready, universe: opts.universe ?? bars.size, added, waiting, basisChanged, basisUnclear };
  await sql`insert into kv (key, value, at) values (${STATS_KEY}, ${JSON.stringify(out)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return storeNote(out);
}

/** How many stocks have the readers' 252 sessions inside the readers' window ending on `day`. */
export async function countStats(sql: Sql, day: string): Promise<{ rows: number; stocks: number; ready: number }> {
  const [r] = await sql<{ rows: number | null; stocks: number; ready: number }>`
    select sum(n)::int as rows, count(*)::int as stocks, count(*) filter (where n >= ${SESSIONS_NEEDED})::int as ready
    from (select symbol, count(*) as n from closes_daily where day > ${day}::date - ${WINDOW_DAYS}::int and day <= ${day}::date group by symbol) x`;
  return { rows: Number(r?.rows ?? 0), stocks: Number(r?.stocks ?? 0), ready: Number(r?.ready ?? 0) };
}

type Agg = { symbol: string; d: string[]; c: number[] };
const toSeries = (r: Agg): Series => ({ d: (r.d ?? []).map((x) => String(x).slice(0, 10)), c: (r.c ?? []).map(Number) });

/**
 * Every stock's closes over the WINDOW_DAYS up to `day`: the scan's stored closes and the long store's, as one
 * series a stock (closes-daily.ts). Grading does not read this: it keeps its registered basis (screen_days alone).
 */
export async function loadUnion(sql: Sql, day: string): Promise<{ series: Map<string, Series>; report: UnionReport; longRead: boolean; apart: Set<string> }> {
  const scan = await sql<Agg>`
    select symbol, array_agg(day::text order by day) as d, array_agg(close order by day) as c
    from screen_days where day > ${day}::date - ${WINDOW_DAYS}::int and day <= ${day}::date group by symbol`;
  let long: Agg[] = [];
  let longRead = true;
  try {
    long = await sql<Agg>`
      select symbol, array_agg(day::text order by day) as d, array_agg(close * adj_factor order by day) as c
      from closes_daily where day > ${day}::date - ${WINDOW_DAYS}::int and day <= ${day}::date group by symbol`;
  } catch {
    longRead = false; // the table is not there yet (migration 0075 not applied): the scan's closes alone
  }
  const longBy = new Map(long.map((r) => [r.symbol, toSeries(r)]));
  const report = emptyReport();
  const series = new Map<string, Series>();
  // ratings4: the stocks with a day the two stores disagreed or a change of basis in the window (the ABSTAIN challenger).
  const apart = new Set<string>();
  for (const r of scan) {
    const l = longBy.get(r.symbol);
    const u = unionSeries(toSeries(r), l);
    addToReport(report, r.symbol, u.count, !!l);
    if (u.count.disagree || u.count.rebased) apart.add(r.symbol);
    series.set(r.symbol, u.series);
    longBy.delete(r.symbol);
  }
  // A stock the long store has and the scan does not (not scanned on any day of the window): its long closes alone.
  for (const [symbol, l] of longBy) series.set(symbol, unionSeries(null, l).series);
  return { series, report, longRead, apart };
}

export async function keepReport(sql: Sql, day: string, report: UnionReport, ranked: number | null = null): Promise<void> {
  await sql`insert into kv (key, value, at) values (${UNION_KEY}, ${JSON.stringify({ day, ranked, ...report })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
}
