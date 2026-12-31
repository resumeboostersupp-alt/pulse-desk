// sent5: keeps the day's number of money into bitcoin funds and of the coins' options gauge, and notes when a month of
// the households' survey was first read. Off until /api/jobs?mode=mood-days-on. Called by the feeds' own loaders with
// the answer they have just downloaded, after the feed itself is saved; it never asks a host and never fails a feed.
import type { Sql } from "../db.ts";
import { readSwitch } from "../history/switches.ts";
import { ensureSeries, recordReadings } from "../store/pit.server.ts";
import type { Reading, SeriesSpec } from "../store/pit.ts";
import { monthEnd, type DayValue } from "../sent4/rule.ts";
import { daysDue, KEEP, KEPT, SURVEY, utcDay } from "./keep.ts";

const DAY = 86_400_000;
const IDS = KEPT.map((s) => s.seriesId);
/** What was last looked at, for each database: the same answer on the same day is not laid beside the store again. */
const seen = new WeakMap<object, Map<string, string>>();

const oldest = (now: number) => { const d = new Date(now); d.setUTCFullYear(d.getUTCFullYear() - KEEP.years); return utcDay(d.getTime()); };
async function write(sql: Sql, spec: SeriesSpec, rows: readonly Reading[], now: number): Promise<number> {
  if (!rows.length) return 0;
  const [held] = await sql<{ n: number }>`select count(*)::int as n from observations where series_id = any(${IDS}::text[])`;
  if ((held?.n ?? 0) + rows.length > KEEP.maxRows) return 0;
  await ensureSeries(sql, [spec]);
  const n = await recordReadings(sql, spec, rows, new Date(now).toISOString());
  if (n) await sql`delete from observations where series_id = any(${IDS}::text[]) and period_start < ${oldest(now)}::date`;
  return n;
}

/** Writes the finished days that are not held yet. Returns the rows written; 0 while the switch is off. */
export async function keepDays(sql: Sql, spec: SeriesSpec, days: readonly DayValue[], now: number): Promise<number> {
  const newest = days.filter(([d]) => d < utcDay(now)).at(-1)?.[0];
  if (!newest || !(await readSwitch(sql, "mood-days"))) return 0;
  const book = seen.get(sql) ?? new Map<string, string>(), mark = `${utcDay(now)} ${newest}`;
  if (book.get(spec.seriesId) === mark) return 0;
  const kept = new Set((await sql<{ d: string }>`select distinct period_start::text as d from observations where series_id = ${spec.seriesId}`).map((r) => r.d));
  const due = daysDue(days, kept, now);
  const n = await write(sql, spec, due.map(([d, v]) => ({ periodStart: d, value: v })), now);
  // Looked at in full only when no older day is still waiting for the next read; nothing written means the room is used up.
  if (!n || due.filter(([d]) => !kept.has(d)).length < KEEP.perRead) seen.set(sql, book.set(spec.seriesId, mark));
  return n;
}

/** Whether a day older than the usual answer reaches (`usual` days) is not held yet, so a longer one is worth asking for. False once a longer one was looked at in full today. */
export async function pastMissing(sql: Sql, spec: SeriesSpec, usual: number, now: number): Promise<boolean> {
  if (seen.get(sql)?.get(spec.seriesId)?.startsWith(utcDay(now)) || !(await readSwitch(sql, "mood-days"))) return false;
  const [held] = await sql<{ n: number }>`select count(distinct period_start)::int as n from observations
    where series_id = ${spec.seriesId} and period_start > ${utcDay(now - KEEP.backDays * DAY)}::date and period_start <= ${utcDay(now - usual * DAY)}::date`;
  return (held?.n ?? 0) < KEEP.backDays - usual;
}

/** Notes the survey's newest month with the time it was read. `rows` are [YYYY-MM, value], oldest first. */
export async function keepSurvey(sql: Sql, rows: readonly DayValue[], now: number): Promise<number> {
  const last = rows.at(-1);
  if (!last || !(await readSwitch(sql, "mood-days"))) return 0;
  return write(sql, SURVEY, [{ periodStart: `${last[0]}-01`, periodEnd: monthEnd(last[0]), value: last[1] }], now);
}

/** Runs a keeper beside a feed: at most three seconds, and its failure is logged, never the feed's. */
export async function beside(work: (sql: Sql) => Promise<unknown>, sql?: Sql): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const db = sql ?? (await (await import("@/lib/db")).getSql());
    await Promise.race([work(db), new Promise((r) => { timer = setTimeout(r, 3000); })]);
  } catch (e) {
    console.warn("sent5 keep:", String((e as Error)?.message ?? e).slice(0, 160));
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** When the survey's month was first read, or null: also null when the month before was not noted, for then the day says nothing about its release. */
export async function surveyFirstRead(sql: Sql, month: string): Promise<string | null> {
  const before = `${utcDay(Date.parse(`${month}-01T00:00:00Z`) - DAY).slice(0, 7)}-01`;
  const rows = await sql<{ d: string; at: string }>`select period_start::text as d, to_char(known_at at time zone 'UTC', 'YYYY-MM-DD') as at from observations
    where series_id = ${SURVEY.seriesId} and revision = 0 and period_start in (${before}::date, ${`${month}-01`}::date)`;
  return rows.some((r) => r.d === before) ? rows.find((r) => r.d === `${month}-01`)?.at ?? null : null;
}

/** Counts only: what is held of each series and how much room it takes. */
export async function checkDays(sql: Sql) {
  const rows = await sql<Record<string, unknown>>`select series_id, count(*)::int as rows, min(period_start)::text as first, max(period_start)::text as last,
      count(*) filter (where revision > 0)::int as changed_later, count(*) filter (where known_at < period_end)::int as known_too_early, max(fetched_at)::text as last_written, sum(pg_column_size(o.*))::int as row_bytes
    from observations o where series_id = any(${IDS}::text[]) group by series_id order by series_id`;
  return { on: await readSwitch(sql, "mood-days"), linesOn: await readSwitch(sql, "mood-days-lines"), wanted: IDS, held: rows, limit: KEEP.maxRows };
}

/** The weekly futures positions sent4 could not count, for the count alone: no week after 2022-12-31 leaves the store. */
export async function positionsToCount(sql: Sql): Promise<{ weeks: Record<string, Array<[string, number]>>; notHeld: string[] }> {
  const codes = { "043602": "10-year bonds", "098662": "US dollar index", "133741": "Bitcoin", "146021": "Ether", "13874A": "S&P 500" };
  const rows = await sql<{ code: string; d: string; net: number }>`select distinct on (code, day) code, day::text as d, (fund_long - fund_short)::int as net
    from futures_positions where code = any(${Object.keys(codes)}::text[]) and day <= '2022-12-31'::date order by code, day, read_at desc`;
  const weeks: Record<string, Array<[string, number]>> = {};
  for (const r of rows) (weeks[r.code] ??= []).push([r.d, Number(r.net)]);
  return { weeks, notHeld: Object.entries(codes).flatMap(([c, name]) => (weeks[c] ? [] : [name])) };
}
