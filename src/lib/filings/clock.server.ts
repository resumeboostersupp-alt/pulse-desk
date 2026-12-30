// The stored SEC times put right (earn3, 2026-12-30; clock.ts says what was wrong; research/earn/round3.md). Routes, run
// by the integrator inside the database window:
//   /api/jobs?clock=dry      how many stored rows are right, late, or without the SEC's own text (named, left out). Reads only.
//   /api/jobs?clock=moves    how many papers of each kind change their session. Reads only: no price, no result.
//   /api/jobs?clock=mend     works a time from the SEC's own text into the column, a chunk at a time, on from where it stopped.
//   /api/jobs?clock=undo     the same the other way: the column as it was before. Run it BEFORE putting an older build back.
//   /api/jobs?clock=status   where a run stands.
// Both ways are a rewrite from accepted_raw, so running one twice changes nothing the second time. A row without the text
// is never guessed. Not touched at all: rows a record wrote (small_deal_entries, estimates), J1's rows (filing_reactions),
// and early_filings, which holds days only and is read again (rise/early.server.ts).
import { hasRawSql, rawLateSql, rawMomentSql } from "./clock.ts";
import { entrySession } from "./define.ts";
import { kindsOf } from "../rise/early.ts";
import { closeMinuteOf, isSession } from "../nyse-calendar.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export type Way = "mend" | "undo";
export const CLOCK_KEY = "filing-clock";
const TABLES = ["sec_filings", "filing_queue", "small_deals", "filing_features", "filing_events"] as const;
type Table = (typeof TABLES)[number];
/** Rows read a chunk, and rows changed in a table before its dead copies are cleared for the next chunks to use. */
const CHUNK: Record<Table, number> = { sec_filings: 20_000, filing_queue: 20_000, small_deals: 5_000, filing_features: 4_000, filing_events: 4_000 };
export const CLEAN_EVERY = 100_000;
/** Changing a row leaves its old copy behind until cleared. A table that has grown by this much in one call stops it. */
export const GROWTH_STOP_BYTES = 90 * 1024 * 1024;
/** sec_filings has a cap of 600 MB, past which no new list is stored: the run stops well before it. */
export const SEC_FILINGS_STOP_BYTES = 580 * 1024 * 1024;

export type State = { way: Way; table: Table; after: string; changed: Partial<Record<Table, number>>; seen: Partial<Record<Table, number>>; sinceClean: number; startedAt: string; ranAt: string; done: boolean };
const parse = (v: unknown): State | null => (typeof v === "string" ? (JSON.parse(v) as State) : (v as State | null)) ?? null;
export async function clockState(sql: Sql): Promise<State | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${CLOCK_KEY}`;
  return r ? parse(r.value) : null;
}
const save = (sql: Sql, s: State) => sql`insert into kv (key, value, at) values (${CLOCK_KEY}, ${JSON.stringify(s)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
const bytesOf = async (sql: Sql, t: Table) => Number((await sql.query<{ b: number }>(`select pg_total_relation_size('${t}')::float8 as b`))[0]?.b ?? 0);

/** The next chunk's last key, and how many rows it holds. Keys repeat in two tables (a paper's versions, its arms): a chunk ends between papers. */
async function chunkEnd(sql: Sql, t: Table, after: string): Promise<{ last: string; n: number } | null> {
  const [r] = await sql.query<{ last: string | null; n: number }>(`select max(accession) as last, count(*)::int as n from (select accession from ${t} where accession > $1 order by accession limit $2) x`, [after, CHUNK[t]]);
  return r?.last ? { last: r.last, n: Number(r.n) } : null;
}

/** One chunk of one table. Returns the rows it changed. */
async function step(sql: Sql, t: Table, way: Way, after: string, last: string): Promise<number> {
  const to = way === "mend" ? rawMomentSql : rawLateSql;
  if (t === "filing_queue" || t === "small_deals") {
    // The SEC's text, copied from the stored list by the paper's own number; only then the time from it.
    await sql.query(`update ${t} x set accepted_raw = f.accepted_raw from sec_filings f where f.accession = x.accession and x.accession > $1 and x.accession <= $2 and x.accepted_raw is null and ${hasRawSql("f")}`, [after, last]);
  }
  if (t === "sec_filings" || t === "filing_queue" || t === "small_deals") {
    return (await sql.query(`update ${t} x set accepted_at = ${to("x")} where x.accession > $1 and x.accession <= $2 and ${hasRawSql("x")} and x.accepted_at is distinct from ${to("x")} returning 1 as one`, [after, last])).length;
  }
  // What was read from a paper: its known time and the first session that opens after it, from the paper's own row.
  const col = t === "filing_features" ? "known_at" : "accepted_at", key = t === "filing_features" ? "version" : "arm";
  const rows = await sql.query<{ accession: string; k: string; at: unknown; was: unknown; entry: string | null }>(
    `select x.accession, x.${key} as k, ${to("q")} as at, x.${col} as was, x.entry_session::text as entry from ${t} x join filing_queue q on q.accession = x.accession where x.accession > $1 and x.accession <= $2 and ${hasRawSql("q")}`, [after, last]);
  const ms = (v: unknown) => (v == null ? Number.NaN : new Date(v as string).getTime());
  const change = rows.map((r) => ({ accession: r.accession, k: r.k, at: new Date(ms(r.at)).toISOString(), entry: entrySession(ms(r.at)), was: r })).filter((r) => ms(r.was.was) !== ms(r.at) || r.was.entry !== r.entry);
  if (change.length) await sql.query(`update ${t} x set ${col} = c.at, entry_session = c.entry from jsonb_to_recordset($1::jsonb) as c(accession text, k text, at timestamptz, entry date) where x.accession = c.accession and x.${key} = c.k`, [JSON.stringify(change.map(({ was: _, ...c }) => c))]);
  return change.length;
}

type Deps = { now?: () => number; open?: () => boolean; clean?: (t: Table) => Promise<void>; growth?: number; secStop?: number; cleanEvery?: number };
/** Works on until the time is up, the window closes, a table grows too much, or all is done. */
export async function runClock(sql: Sql, way: Way, until: number, opts: Deps & { again?: boolean } = {}) {
  const now = opts.now ?? Date.now, open = opts.open ?? (() => true);
  const clean = opts.clean ?? (async (t: Table) => { await sql.query(`vacuum ${t}`); });
  const at = () => new Date(now()).toISOString();
  let s = await clockState(sql);
  if (s?.done && s.way === way && !opts.again) return { ...s, note: "already done; again=1 goes over every row once more (it changes only what is still late)" };
  // The other way round, or again: from the first row.
  if (!s || s.way !== way || s.done) s = { way, table: TABLES[0], after: "", changed: {}, seen: {}, sinceClean: 0, startedAt: at(), ranAt: at(), done: false };
  let note = "";
  const start: Partial<Record<Table, number>> = {};
  for (;;) {
    if (now() > until) { note = "time up: run it again to go on"; break; }
    if (!open()) { note = "the database window closed: run it again in the next one"; break; }
    const t = s.table;
    start[t] ??= await bytesOf(sql, t);
    const end = await chunkEnd(sql, t, s.after);
    if (!end || s.sinceClean >= (opts.cleanEvery ?? CLEAN_EVERY)) {
      // Not cleared: stop here with the count kept, so the next call clears first instead of growing the table on.
      const failed = s.sinceClean ? await clean(t).then(() => null, (e: unknown) => String(e instanceof Error ? e.message : e).slice(0, 160)) : null;
      if (failed) { note = `stopped: the old copies in ${t} could not be cleared (${failed}); run it again`; break; }
      s.sinceClean = 0;
    }
    if (!end) {
      const i = TABLES.indexOf(t);
      if (i === TABLES.length - 1) { s.done = true; note = "done"; break; }
      s.table = TABLES[i + 1];
      s.after = "";
      await save(sql, { ...s, ranAt: at() });
      continue;
    }
    const size = await bytesOf(sql, t);
    if (size > start[t]! + (opts.growth ?? GROWTH_STOP_BYTES) || (t === "sec_filings" && size > (opts.secStop ?? SEC_FILINGS_STOP_BYTES))) {
      note = `stopped: ${t} is ${Math.round(size / 1048576)} MB, from ${Math.round(start[t]! / 1048576)} MB when this call began; what is mended stays mended`;
      break;
    }
    const n = await step(sql, t, way, s.after, end.last);
    s.after = end.last;
    s.changed[t] = (s.changed[t] ?? 0) + n;
    s.seen[t] = (s.seen[t] ?? 0) + end.n;
    s.sinceClean += n;
    await save(sql, { ...s, ranAt: at() });
  }
  s.ranAt = at();
  await save(sql, s);
  return { ...s, note };
}

/** What a mend would change, table by table; the rows without the SEC's text are named by form. Reads only. */
export async function clockDry(sql: Sql) {
  // The queue and the deals take the SEC's text from the stored list, by the paper's own number.
  const count = async (t: Table, listed: boolean) => {
    const text = listed ? `(${hasRawSql("x")} or ${hasRawSql("f")})` : hasRawSql("x"), to = listed ? `coalesce(${rawMomentSql("x")}, ${rawMomentSql("f")})` : rawMomentSql("x");
    return (await sql.query<Record<string, unknown>>(
      `select count(*)::int as rows, count(*) filter (where ${hasRawSql("x")} and x.accepted_at = ${to})::int as right, count(*) filter (where ${text} and (not ${hasRawSql("x")} or x.accepted_at is distinct from ${to}))::int as "toMend",
        count(*) filter (where not ${text} and x.accepted_at is not null)::int as "leftOutNoText", count(*) filter (where not ${text} and x.accepted_at is null)::int as "noTimeAtAll",
        (array_agg(distinct x.form) filter (where not ${text} and x.accepted_at is not null))[1:20] as "formsLeftOut" from ${t} x ${listed ? "left join sec_filings f on f.accession = x.accession" : ""}`))[0];
  };
  const read = async (t: "filing_features" | "filing_events", col: string) => (await sql.query<Record<string, number>>(
    `select count(*)::int as rows, count(*) filter (where ${hasRawSql("f")} and x.${col} is distinct from ${rawMomentSql("f")})::int as "toMend", count(*) filter (where f.accession is null)::int as "paperNotInTheStoredList"
     from ${t} x left join sec_filings f on f.accession = x.accession`))[0];
  const bytes = Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await bytesOf(sql, t)] as const)));
  const [early] = await sql<{ late: number; right: number }>`select count(*) filter (where clock = 1)::int as late, count(*) filter (where clock = 2)::int as right from early_filings`;
  const [react] = await sql<{ late: number; right: number }>`select count(*) filter (where clock = 1)::int as late, count(*) filter (where clock = 2)::int as right from filing_reactions`;
  return {
    sec_filings: await count("sec_filings", false), filing_queue: await count("filing_queue", true), small_deals: await count("small_deals", true),
    filing_features: await read("filing_features", "known_at"), filing_events: await read("filing_events", "accepted_at"), bytes,
    leftAsTheyAre: { early_filings: { onTheLateClock: early.late, readAgain: early.right }, filing_reactions: { onTheLateClock: react.late, onTheRightClock: react.right } }, state: await clockState(sql),
  };
}

export type Moves = { papers: number; /** The first session the news could move, a session late. */ news: number; /** The first session that opens after it, a session late. */ open: number };
/** New York days from 2000 on that are sessions, and the minute each closes. */
function calendar(): { days: string[]; closes: number[] } {
  const days: string[] = [], closes: number[] = [];
  for (let ms = Date.parse("2000-01-01T00:00:00Z"), end = Date.now() + 10 * 86_400_000; ms < end; ms += 86_400_000) {
    const d = new Date(ms).toISOString().slice(0, 10);
    if (isSession(d)) { days.push(d); closes.push(closeMinuteOf(d)!); }
  }
  return { days, closes };
}
/**
 * Papers by kind whose session changes when the time is read right. Every change is one session earlier: a paper from a
 * session's middle (11:00 or 12:00 to the close) was given the next session, one from before 9:30 the next open.
 */
export async function clockMoves(sql: Sql) {
  const { days, closes } = calendar();
  const run = (from: string, group: string) => sql.query<{ g: string; items: string; y: number; papers: number; news: number; open: number }>(`
    with s as (select * from unnest($1::date[], $2::int[]) as s(day, shut)),
    r as (select ${group}, ${rawMomentSql("f")} at time zone 'America/New_York' as t, ${rawMomentSql("f")} at time zone 'UTC' as late ${from}),
    m as (select r.g, r.items, extract(year from r.t)::int as y, r.late::date > r.t::date as past, extract(hour from r.t) * 60 + extract(minute from r.t) as a, extract(hour from r.late) * 60 + extract(minute from r.late) as b, s.shut from r left join s on s.day = r.t::date where r.t is not null)
    select g, items, y, count(*)::int as papers, count(*) filter (where a < shut and (past or b >= shut))::int as news, count(*) filter (where shut is not null and a < 570 and (past or b >= 570))::int as open from m group by 1, 2, 3`, [days, closes]);
  const add = (into: Record<string, Moves>, k: string, r: Moves) => { const m = (into[k] ??= { papers: 0, news: 0, open: 0 }); m.papers += r.papers; m.news += r.news; m.open += r.open; };
  const byKind: Record<string, Moves> = {}, byYear: Record<string, Moves> = {}, insiders: Record<string, Moves> = {}, deals: Record<string, Moves> = {}, warnings: Record<string, Moves> = {};
  for (const r of await run("from sec_filings f", "f.form as g, case when f.form = '8-K' then f.items else '' end as items")) {
    add(byYear, String(r.y), r);
    // A paper with several items is counted under each of its kinds, as the studies count it.
    for (const k of new Set(kindsOf(r.g, r.items))) add(byKind, k, r);
  }
  for (const r of await run("from sec_filings f where exists (select 1 from insider_trades i where i.accession = f.accession and i.code = 'P')", "'purchases' as g, '' as items")) add(insiders, r.g, r);
  for (const r of await run("from small_deals d join sec_filings f on f.accession = d.accession", "d.cls as g, '' as items")) add(deals, r.g, r);
  for (const r of await run("from filing_events e join sec_filings f on f.accession = e.accession", "e.arm as g, '' as items")) add(warnings, r.g, r);
  return { words: "news: the first session the paper could move was one session late. open: the first session opening after it was one session late. Never early.", byKind, byYear, insiders, deals, warnings };
}
