// audit34: the two readings models4 left without a program, each one call.
//   /api/jobs?mode=models4-props-read[&go=1]     2026-12-25-models4-props-current-record-read
//   /api/jobs?mode=models4-weather-read[&go=1]   2026-12-25-models4-weather-obs-trail-read
// Without go=1: counts, what is missing and, for the weather reading, its first part (are the trails there?), which needs no
// ending. With go=1: scored once by both programs, kept (kv), and never a second time. While an open test holds the
// contracts the scoring is refused and no ending is asked of the store. Store only; no outside request.
import type { Entry } from "../algo10/calendar.ts";
import type { Sql } from "../db.ts";
import { bundledRegister, heldBy, openTests, type Held } from "./held.ts";
import { aboutMidnight, DATES, propCases, propCell, propsA, propsDay, PROPS_ID, TRAIL_ID, trailA, trailDay, trailUnits, type PropRow, type TrailRow } from "./models4.ts";
import { parts, propsB, trailB } from "./models4-b.ts";
import { OBS_TRAIL_V } from "../models4/obs-trail.ts";

export const KEYS = { props: "models4-props-read", trail: "models4-weather-read" } as const;
type Which = keyof typeof KEYS;
const json = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const iso = (v: unknown) => new Date(v as string).toISOString();
type Raw = Record<string, unknown>;

/** `endings` false: the column is not asked for at all. */
export async function propRows(sql: Sql, endings: boolean): Promise<PropRow[]> {
  const rows = (await sql.query(`select subject, made_at, due_at, graded_at is not null as settled${endings ? ", hit" : ""}, quoted, detail->'ours' as ours, detail->'throughWeek' as week, detail->>'seasonMissing' as missing
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and due_at < ($1::date + 1)::timestamp at time zone 'UTC'`, [DATES.props.last])) as Raw[];
  return rows.map((r) => ({ subject: String(r.subject), made: iso(r.made_at), due: iso(r.due_at), settled: r.settled === true, hit: endings && typeof r.hit === "boolean" ? r.hit : null, quoted: num(r.quoted), ours: num(json(r.ours ?? null)), throughWeek: num(json(r.week ?? null)), seasonMissing: r.missing == null ? null : String(r.missing) }));
}
export async function trailRows(sql: Sql, endings: boolean): Promise<TrailRow[]> {
  const rows = (await sql.query(`select subject, made_at, detail->>'title' as title, detail->>'label' as label, detail->'ours' as ours, graded_at is not null as settled${endings ? ", outcome->>'value' as value" : ""}, detail->'obsTrail' as trail
    from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and detail->>'title' like '% high, 20%' and detail->'obsTrail'->>'v' = $2 and extract(hour from made_at at time zone 'UTC') < 3 and made_at < ($1::date + 1)::timestamp at time zone 'UTC'`, [DATES.trail.last, OBS_TRAIL_V])) as Raw[];
  return rows.map((r) => ({ subject: String(r.subject), made: iso(r.made_at), title: String(r.title), label: String(r.label ?? ""), ours: num(json(r.ours ?? null)), settled: r.settled === true, value: endings ? num(r.value) : null, trail: json<TrailRow["trail"]>(r.trail ?? null) }));
}
/** Part 1 of the weather reading: is the trail on the rows? Counts of what was written; no ending is needed or read. */
export async function plumbing(sql: Sql, day: string) {
  const T = "detail->'obsTrail'", from = `from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and detail ? 'obsTrail' and made_at < ($1::date + 1)::timestamp at time zone 'UTC'`;
  const [c] = (await sql.query(`select count(*)::int as rows, count(*) filter (where ${T}->>'v' = $2)::int as trails,
      count(*) filter (where (${T}->>'reports')::float8 > 0)::int as "withReports", count(*) filter (where (${T}->>'reports')::float8 > 0 and jsonb_typeof(${T}->'temps') = 'array' and ${T}->'temps' <> '[]'::jsonb)::int as "withTemperatures",
      count(*) filter (where (${T}->>'at')::timestamptz > made_at or (${T}->>'latestAt')::timestamptz > made_at)::int as "stampedAfterTheWrite", min(made_at) as first ${from}`, [day, OBS_TRAIL_V])) as Raw[];
  const why = (await sql.query(`select coalesce(detail->>'obsTrailWhy', 'no reason given') as why, count(*)::int as n ${from} and ${T} = 'null'::jsonb group by 1 order by 2 desc, 1`, [day])) as Array<{ why: string; n: number }>;
  return { ...c, silent: why };
}

export type ReadOpts = { now?: number; go?: boolean; register?: Entry[]; open?: (id: string) => boolean; second?: { props?: typeof propsB; trail?: typeof trailB } };
export async function models4Read(sql: Sql, which: Which, opts: ReadOpts = {}): Promise<Record<string, unknown>> {
  const now = opts.now ?? Date.now(), today = new Date(now).toISOString().slice(0, 10), key = KEYS[which], dates = DATES[which];
  const base = { registerId: which === "props" ? PROPS_ID : TRAIL_ID, from: dates.first, lastDay: dates.last };
  if (today < dates.first) return { ok: false, ...base, refused: `Not before ${dates.first}. Nothing was read.` };
  const stored = async () => { const [r] = (await sql.query(`select value from kv where key = $1`, [key])) as Raw[]; return r ? json<Raw>(r.value) : null; };
  const had = await stored();
  if (had) return { ok: true, ...base, already: true, stored: had };
  const entries = opts.register ?? (await bundledRegister()), set = opts.open ? null : await openTests(entries), held: Held = heldBy(which === "props" ? "props" : "weather", entries, opts.open ?? ((id) => set!.has(id)));
  const free = held.open.length === 0, wait = { heldBy: held.open, notBefore: held.notBefore, noDay: held.noDay, afterItsLastDay: held.notBefore != null && held.notBefore > dates.last };

  let day: string, seen: Raw, enough = true;
  if (which === "props") {
    const cell = propCell(await propRows(sql, false));
    day = propsDay(cell);
    const due = cell.filter((r) => r.due.slice(0, 10) <= day);
    seen = { readsRowsDueBy: day, contracts: due.length, settled: due.filter((r) => r.settled).length, dueDays: new Set(due.map((r) => r.due.slice(0, 10))).size, receptions: due.filter((r) => r.subject.startsWith("KXNFLREC-")).length };
    enough = due.some((r) => r.settled);
  } else {
    const rows = await trailRows(sql, false), u = trailUnits(rows);
    day = trailDay(u.dates);
    const mine = u.units.filter((x) => x.date <= day), n = u.dates.filter((d) => d <= day).length;
    enough = n >= DATES.trail.dates;
    seen = { readsDaysTo: day, days: n, daysNeeded: DATES.trail.dates, stationDays: mine.length, settled: mine.filter((x) => x.settled).length, left: u.left, eveningRows: rows.filter(aboutMidnight).length, trailsOnTheRows: await plumbing(sql, day) };
  }
  if (today < day) return { ok: false, ...base, refused: `The first day has too little, so it is read on ${day}.`, seen, wait };
  if (!opts.go) return { ok: true, ...base, seen, free, wait, next: free ? "Look at the counts, then call again with &go=1, once." : `Do not score yet: open tests hold these contracts${held.notBefore ? `, until ${held.notBefore} at the earliest` : ""}.` };
  if (!free) return { ok: false, ...base, refused: `Open tests hold these contracts. Not before ${held.notBefore ?? "their verdicts are written down"}. No ending was read.`, seen, wait };

  let answer: Raw;
  if (!enough) answer = { verdict: "TOO FEW TO TELL", figures: null };
  else {
    let a: unknown, b: unknown;
    if (which === "props") { const rows = await propRows(sql, true); a = propsA(propCases(propCell(rows), day)); b = (opts.second?.props ?? propsB)(rows, day); }
    else { const rows = await trailRows(sql, true); a = trailA(trailUnits(rows).units, day); b = (opts.second?.trail ?? trailB)(rows, day); }
    const differ = parts(a, b);
    if (differ.length) return { ok: false, ...base, refused: "The two programs do not agree. Nothing is kept.", differ, seen };
    answer = { verdict: "descriptive record", figures: a };
  }
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing`, [key, JSON.stringify({ registerId: base.registerId, readAt: new Date(now).toISOString(), afterItsLastDay: today > dates.last, seen, ...answer })]);
  return { ok: true, ...base, already: false, stored: await stored() };
}
