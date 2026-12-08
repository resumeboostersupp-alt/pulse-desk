// The news coverage engine's collector step (coverage.ts holds the rules). Store only: reads news_items, writes kv
// "coverage-spikes", and once per UTC day after 21:00 UTC writes the forward record for COVERAGE_TEST_ID (estimates
// kind "coverage-spike-day", slot = the day; never rewritten). No outside request.
import { COVERAGE_KEY, COVERAGE_TEST_ID, coverageNote, coverageOf, coverageRecord, coverageStore, type CoverageStore, type DayRow, type NowRow } from "./coverage.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const COVERAGE_RECORD_KIND = "coverage-spike-day";
/** The record for day D is written at the first run at or after 21:00 UTC on D (after the US close). */
export const COVERAGE_RECORD_HOUR_UTC = 21;

const DAY = 86400_000;
const HOUR = 3600_000;

// Every (subject, item) pair: a ticker, coin, sector or kind tag. Items with a believable time only (not in the future).
const SUBJECTS = `
  with items as (
    select coalesce(published, fetched) as t, cluster, tickers, coins, sectors, kinds from news_items
    where fetched >= $1::timestamptz - interval '2 days' and coalesce(published, fetched) >= $1::timestamptz and coalesce(published, fetched) <= $2::timestamptz
  ), subj as (
    select t, cluster, 't:' || x as subject from items, unnest(tickers) x
    union all select t, cluster, 'c:' || x from items, unnest(coins) x
    union all select t, cluster, 's:' || x from items, unnest(sectors) x
    union all select t, cluster, 'k:' || x from items, unnest(kinds) x
  )`;

export async function collectCoverage(sql: Sql, now: number = Date.now()): Promise<string> {
  const todayStart = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`);
  const since = new Date(todayStart - 30 * DAY).toISOString();
  const nowIso = new Date(now).toISOString();
  const q = async <T,>(text: string, params: unknown[]): Promise<T[]> => (await sql.query(text, params)) as unknown as T[];
  const days = await q<{ subject: string; day: string; n: number }>(
    `${SUBJECTS} select subject, to_char(t at time zone 'UTC', 'YYYY-MM-DD') as day, count(distinct cluster)::int as n from subj where t < $3::timestamptz group by 1, 2`,
    [since, nowIso, new Date(todayStart).toISOString()],
  );
  const recent = await q<{ subject: string; n24: number; n1: number }>(
    `${SUBJECTS} select subject, count(distinct cluster)::int as n24, (count(distinct cluster) filter (where t >= $3::timestamptz))::int as n1 from subj where t >= $1::timestamptz group by 1`,
    [new Date(now - DAY).toISOString(), nowIso, new Date(now - HOUR).toISOString()],
  );
  const activeRows = await q<{ day: string }>(
    `select distinct to_char(coalesce(published, fetched) at time zone 'UTC', 'YYYY-MM-DD') as day from news_items where fetched >= $1::timestamptz - interval '2 days' and coalesce(published, fetched) >= $1::timestamptz and coalesce(published, fetched) < $2::timestamptz`,
    [since, new Date(todayStart).toISOString()],
  );
  const active = new Set(activeRows.map((r) => r.day));
  const dayRows: DayRow[] = days.map((r) => ({ subject: r.subject, day: r.day, n: Number(r.n) }));
  const nowRows: NowRow[] = recent.map((r) => ({ subject: r.subject, n24: Number(r.n24), n1: Number(r.n1) }));
  const all = coverageOf(dayRows, nowRows, active, now);
  const store = coverageStore(all, active.size, now);
  await sql`insert into kv (key, value, at) values (${COVERAGE_KEY}, ${JSON.stringify(store)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  let note = coverageNote(store);
  if (new Date(now).getUTCHours() >= COVERAGE_RECORD_HOUR_UTC) {
    const rec = coverageRecord(store, all);
    const due = new Date(now + 9 * DAY).toISOString();
    const wrote = await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${COVERAGE_RECORD_KIND}, ${"all"}, ${rec.day}, ${due}::timestamptz, ${rec.spikes.length}::float8, ${JSON.stringify({ test: COVERAGE_TEST_ID, ...rec })}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
    if (wrote.length) note += `; forward record for ${rec.day} written (${rec.spikes.length} flagged of ${rec.judged.length} ${rec.judged.length === 1 ? "company" : "companies"})`;
  }
  return note;
}

/** One subject's coverage from the stored summary, for a page: null when it is neither a spike nor above its usual. */
export async function coverageFor(sql: Sql, subject: string): Promise<{ at: string; c: CoverageStore["spikes"][number] } | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${COVERAGE_KEY}`;
  const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as CoverageStore | null;
  if (!v || v.v !== 1) return null;
  const c = [...(v.spikes ?? []), ...(v.rising ?? [])].find((x) => x.subject === subject);
  return c ? { at: v.at, c } : null;
}
