// kpm171 (register 2026-12-31-kpm171-listings-that-leave): the stored side of gone.ts. The list refresh (bets.server.ts refreshBets)
// takes listings off by four doors; while the log is on, each one that was traded in the last day is written down with its door.
// No request to anyone, no price, no result. Both switches are OFF until switched on. The deletions themselves do not change.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { subjectOf } from "../bets-board.ts";
import { hasColumn } from "../game-start.server.ts";
import type { Switch } from "../kpm156/reading.server.ts";
import { GONE, goneSays, sharesOf, type Door, type Read, type Run } from "./gone.ts";

export const LOG_SWITCH = "kpm171-log-switch", CONTROLS_SWITCH = "kpm171-controls-switch", RUNS_KEY = "kpm171-gone-runs";
type Row = Record<string, unknown>;
const ms = (x: unknown): number | null => { const t = x == null ? NaN : new Date(x as string).getTime(); return Number.isFinite(t) ? t : null; };
const iso = (t: number) => new Date(t).toISOString();
const readSwitch = async (sql: Sql, key: string): Promise<Switch> => (await import("../kpm156/reading.server.ts")).readSwitch(sql, key);
const setSwitch = async (sql: Sql, key: string, on: boolean): Promise<Switch> => (await import("../kpm156/reading.server.ts")).setSwitch(sql, key, on);
export const goneTable = (sql: Sql): Promise<boolean> => hasColumn(sql, "listings_gone", "door").catch(() => false);

export async function setGone(sql: Sql, what: string | null, on: boolean) {
  if (what !== "log" && what !== "controls") return { ok: false, note: "what must be log (write down the listings that leave) or controls (price-after-buy-counts reads them)" };
  if (on && !(await goneTable(sql))) return { ok: false, note: "migration 0412 has not run" };
  if (on && what === "controls" && !(await readSwitch(sql, LOG_SWITCH)).on) return { ok: false, note: "the log must be on first" };
  return { ok: true, what, ...(await setSwitch(sql, what === "log" ? LOG_SWITCH : CONTROLS_SWITCH, on)) };
}

/** What one refresh does with the listings it takes off. `cols`: what its four deletions return; "id" alone while the log is off. */
export type LeaveLog = { cols: string; note: (door: Door, rows: readonly unknown[]) => Promise<void>; done: () => Promise<void> };
export const NO_LOG: LeaveLog = { cols: "id", note: async () => undefined, done: async () => undefined };
export async function leaveLog(sql: Sql): Promise<LeaveLog> {
  try {
    const sw = await readSwitch(sql, LOG_SWITCH);
    if (!sw.on || !(await goneTable(sql))) return NO_LOG;
    return {
      cols: "id, venue, event_id, event, category, closes_at, seen_at, volume_day",
      note: (door, rows) => noteGone(sql, door, rows as Row[]).catch(() => undefined),
      done: () => countRun(sql, sw).then(() => undefined, () => undefined),
    };
  } catch {
    return NO_LOG;
  }
}

async function noteGone(sql: Sql, door: Door, rows: readonly Row[]): Promise<void> {
  const put = rows.filter((r) => Number(r.volume_day) > 0).map((r) => ({ venue: r.venue, id: r.id, event_id: r.event_id, subject: subjectOf(String(r.category ?? ""), String(r.event ?? "")), closes_at: r.closes_at, seen_at: r.seen_at }));
  for (let i = 0; i < put.length; i += 2000)
    await sql.query(
      `insert into listings_gone (venue, id, event_id, subject, closes_at, seen_at, left_at, door)
       select venue, id, event_id, subject, closes_at, seen_at, now(), $2 from jsonb_to_recordset($1::jsonb) as x(venue text, id text, event_id text, subject text, closes_at timestamptz, seen_at timestamptz)
       on conflict (venue, id) do update set event_id = excluded.event_id, subject = excluded.subject, closes_at = excluded.closes_at, seen_at = excluded.seen_at, left_at = excluded.left_at, door = excluded.door, times = listings_gone.times + 1`,
      [JSON.stringify(put.slice(i, i + 2000)), door]);
}

/** Every listing with a stored price read 60 to 100 minutes ago: is it still listed, and if not, what does the log say. */
const WINDOW_SQL = `select s.venue, s.at, b.id is not null as listed, b.category, b.event, b.closes_at, g.subject, g.closes_at as gone_closes
  from (select venue, id, max(at) as at from bet_snaps where at > $1::timestamptz and at <= $2::timestamptz group by venue, id) s
  left join bets b on b.venue = s.venue and b.id = s.id left join listings_gone g on g.venue = s.venue and g.id = s.id`;
/** Of the listings logged in a day, how many are on the list again, or have left more than once. */
const BACK_SQL = `select count(*)::int as logged, count(*) filter (where g.times > 1 or b.id is not null)::int as back
  from listings_gone g left join bets b on b.venue = g.venue and b.id = g.id where g.left_at > $1::timestamptz`;

const keptRuns = async (sql: Sql): Promise<Run[]> => {
  const [r] = (await sql.query(`select value from kv where key = $1`, [RUNS_KEY])) as Row[], v = typeof r?.value === "string" ? JSON.parse(r.value) : r?.value;
  return Array.isArray(v) ? (v as Run[]) : [];
};

/** After a refresh: the shares, kept for two days of runs; old rows of the log go. */
export async function countRun(sql: Sql, sw: Switch, now = Date.now()): Promise<Run> {
  const raw = (await sql.query(WINDOW_SQL, [iso(now - GONE.toMin * 60_000), iso(now - GONE.fromMin * 60_000)])) as Row[];
  const rows = raw.map((r): Read => ({
    venue: String(r.venue), at: ms(r.at) ?? 0,
    listed: r.listed === true ? { subject: subjectOf(String(r.category ?? ""), String(r.event ?? "")), closesAt: ms(r.closes_at) } : null,
    log: r.subject == null ? null : { subject: String(r.subject), closesAt: ms(r.gone_closes) },
  }));
  const [b] = (await sql.query(BACK_SQL, [iso(now - 24 * 3600_000)])) as Row[];
  const run: Run = { at: iso(now), shares: sharesOf(rows, now, ms(sw.since) ?? now), logged: Number(b?.logged ?? 0), back: Number(b?.back ?? 0) };
  const runs = [...(await keptRuns(sql)), run].slice(-GONE.runs);
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [RUNS_KEY, JSON.stringify(runs)]);
  await sql.query(`delete from listings_gone where left_at < $1::timestamptz`, [iso(now - GONE.keepDays * 24 * 3600_000)]);
  return run;
}

/** A row on the health page while the log is on (amber at worst). It reads what the last refresh counted. */
export async function goneCheck(sql: Sql, now = Date.now()): Promise<{ id: string; ok: boolean; level: "green" | "amber"; ageHours: number | null; limitHours: number; text: string } | null> {
  const sw = await readSwitch(sql, LOG_SWITCH);
  if (!sw.on) return null;
  const last = (await keptRuns(sql)).at(-1) ?? null, since = ms(sw.since) ?? now;
  // Just switched on: the first refresh has not come yet.
  if (!last && now - since < GONE.lateHours * 3600_000) return { id: "listings-that-leave", ok: true, level: "green", ageHours: null, limitHours: GONE.lateHours, text: "Bets that leave our price list: counted from the next refresh on." };
  const s = goneSays(last, now);
  return { id: "listings-that-leave", ok: s.ok, level: s.ok ? "green" : "amber", ageHours: s.ageHours, limitHours: GONE.lateHours, text: s.text };
}

export type GoneFacts = { event: string; subject: string; closesAt: string | null };
/** For price-after-buy-counts while its switch is on: what a listing that has left was, by id. null while the switch is off. */
export async function goneFacts(sql: Sql): Promise<((venue: string, ids: readonly string[]) => Promise<ReadonlyMap<string, GoneFacts>>) | null> {
  if (!(await readSwitch(sql, CONTROLS_SWITCH)).on || !(await goneTable(sql))) return null;
  return async (venue, ids) => {
    const rows = ids.length ? ((await sql.query(`select id, event_id, subject, closes_at from listings_gone where venue = $1 and id = any($2::text[])`, [venue, [...ids]])) as Row[]) : [];
    return new Map(rows.map((r) => { const c = ms(r.closes_at); return [String(r.id), { event: String(r.event_id), subject: String(r.subject), closesAt: c == null ? null : iso(c) }]; }));
  };
}

/** Of the listings with a stored price about 1, 3 and 24 hours ago, how many are no longer listed. Works with the log off. */
const AGES_SQL = `select $1::int as hours, s.venue, count(*)::int as read, count(*) filter (where b.id is null)::int as gone
  from (select distinct venue, id from bet_snaps where at > $2::timestamptz - make_interval(mins => $1::int * 60 + 40) and at <= $2::timestamptz - make_interval(mins => $1::int * 60)) s
  left join bets b on b.venue = s.venue and b.id = s.id group by s.venue order by s.venue`;
export async function goneCounts(sql: Sql, now = Date.now()) {
  const ages: Row[] = [];
  for (const h of [1, 3, 24]) ages.push(...((await sql.query(AGES_SQL, [h, iso(now)])) as Row[]));
  const log = await readSwitch(sql, LOG_SWITCH), controls = await readSwitch(sql, CONTROLS_SWITCH), base = { switches: { log, controls }, goneAfter: ages };
  if (!(await goneTable(sql))) return { ...base, note: "migration 0412 has not run" };
  const day = [iso(now - 24 * 3600_000)], q = async (s: string) => (await sql.query(s, day)) as Row[];
  const runs = await keptRuns(sql);
  return {
    ...base,
    byDoor: await q(`select venue, door, subject, count(*)::int as listings, count(distinct event_id)::int as questions, count(*) filter (where closes_at > left_at)::int as before_their_close, count(*) filter (where left_at - seen_at < interval '1 hour')::int as within_an_hour_of_a_read from listings_gone where left_at > $1::timestamptz group by 1, 2, 3 order by 4 desc`),
    byHour: await q(`select extract(hour from left_at at time zone 'UTC')::int as hour_utc, venue, count(*)::int as listings from listings_gone where left_at > $1::timestamptz group by 1, 2 order by 1, 2`),
    back: ((await q(BACK_SQL))[0] ?? null),
    lastRuns: runs.slice(-6), health: await goneCheck(sql, now),
  };
}
