// algo21 items 4 and 5, the store side: how many units each count-read entry has, and which looks of the next two weeks no
// running judge will read. Counts only: whether a row is graded, never how. Store only; writes nothing.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Entry } from "../algo10/calendar.ts";
import { looksOf } from "../algo10/calendar.ts";
import { judgedBy } from "../algo11/judges.ts";
import { COUNTED_LOOKS, expectedDay, type Counted, type Tally } from "./counted.ts";
import { stopOf } from "./stops.ts";
import { judgesOn, SWITCHED } from "./switch.server.ts";
import { judgeFinder, unjudged, type Due, type Unjudged } from "./warn.ts";

const UNIT = { row: "id", slot: "slot", subject: "subject" } as const;
/** One tally for each entry whose rows are in the estimates store. */
export async function countedTallies(sql: Sql, list: readonly Counted[] = COUNTED_LOOKS): Promise<Map<string, Tally & { gradedSlots: number }>> {
  const mine = list.filter((c) => c.rows);
  if (!mine.length) return new Map();
  // Every kind, unit and filter is written in counted.ts; only the entry's first day is a value.
  const sums = mine.map((c, i) => {
    const r = c.rows!, u = UNIT[r.per], done = r.answered ? "hit is not null" : "graded_at is not null";
    const units = (when?: string) => (r.several ? `coalesce(sum(quoted)${when ? ` filter (where ${when})` : ""}, 0)::int` : `count(distinct ${u})${when ? ` filter (where ${when})` : ""}::int`);
    return `select ${i}::int as i, ${units()} as written, ${units(done)} as graded, ${units("due_at < now()")} as due,
      count(distinct slot)::int as slots, count(distinct slot) filter (where ${done})::int as graded_slots, to_char(min(made_at) at time zone 'UTC', 'YYYY-MM-DD') as first, to_char(max(made_at) at time zone 'UTC', 'YYYY-MM-DD') as last, avg(extract(epoch from due_at - made_at))::float8 / 86400 as lag
      from estimates where kind in (${r.kinds.map((k) => `'${k}'`).join(", ")}) and made_at >= $${i + 1}::timestamptz${r.where ? ` and ${r.where}` : ""}`;
  });
  const rows = await sql.query<Record<string, unknown>>(sums.join(" union all "), mine.map((c) => `${c.id.slice(0, 10)}T00:00:00Z`));
  const marks = list.filter((c) => c.marks);
  if (marks.length) rows.push(...(await markTallies(sql)).map((r) => ({ ...r, i: mine.length + marks.findIndex((c) => c.marks === r.unit) })).filter((r) => r.i >= mine.length));
  mine.push(...marks);
  return new Map(rows.map((r) => [mine[Number(r.i)].id, { written: Number(r.written), graded: Number(r.graded), due: Number(r.due), slots: Number(r.slots), gradedSlots: Number(r.graded_slots), first: r.first == null ? null : String(r.first), last: r.last == null ? null : String(r.last), lagDays: Math.max(0, Number(r.lag ?? 0)) }]));
}

/**
 * The two tests on the daily marks of bets, each at its largest exchange. Cheap bets are counted by any mark at 2 to 20 in
 * 100 a day or more before the close, so this can run a little ahead of the entry's own rule, which reads the last such mark.
 */
async function markTallies(sql: Sql): Promise<Array<Record<string, unknown>>> {
  return sql<Record<string, unknown>>`
    with m as (
      select m.venue, m.id, min(m.day) filter (where m.price between 0.02 and 0.2) as cheap, min(m.day) as day, max(m.day) as last, bool_or(r.yes is not null) as done, coalesce(max(e.event_id), m.id) as event
      from bet_marks m left join bet_results r on r.venue = m.venue and r.id = m.id left join bet_mark_events e on e.venue = m.venue and e.id = m.id
      where m.day >= date '2026-12-02' and m.day <= (m.closes_at - interval '1 day')::date group by 1, 2
    ), per as (
      select 'bet' as unit, count(*)::int as written, count(*) filter (where done)::int as graded, min(cheap) as first, max(last) as last from m where cheap is not null group by venue
      union all select 'event', count(distinct event)::int, count(distinct event) filter (where done)::int, min(day), max(last) from m
    )
    select distinct on (unit) unit, written, graded, written as due, 0 as slots, 0 as graded_slots, to_char(first, 'YYYY-MM-DD') as first, to_char(last, 'YYYY-MM-DD') as last, 0 as lag from per order by unit, graded desc`;
}

/** The entries the look route reads, by name only: the readers are asked over an empty store, so no row is touched. */
export async function routeIds(now: number): Promise<Set<string>> {
  const { allLooks } = await import("../algo11/looks.server.ts");
  const none = Object.assign(async () => [], { query: async () => [] }) as unknown as Sql;
  return new Set((await allLooks(none, now, { dry: true })).entries.map((e) => e.registerId));
}

export type CountedLook = { id: string; needs: number; unit: string; soFar: number | null; perDay: number | null; expected: string | null; /** the entry's own last date, where it names one */ by: string | null; judge: string | null; round: number | null; why: string | null };
export type LooksDeps = { entries: readonly Entry[]; open: (id: string) => boolean | Promise<boolean>; /** already worked out by the caller */ counted?: readonly CountedLook[] };

/** Every open entry read at a count, with its count now, its pace, its expected day and who judges it. */
export async function countedLooks(sql: Sql, now: number, deps: LooksDeps): Promise<CountedLook[]> {
  const today = new Date(now).toISOString().slice(0, 10), tallies = await countedTallies(sql);
  const route = await routeIds(now), other = new Map(judgedBy.flatMap(([j, , ids]) => ids.map((i) => [i, j] as const)));
  const out: CountedLook[] = [];
  for (const c of COUNTED_LOOKS) {
    const e = deps.entries.find((x) => x.id === c.id);
    if (!e || !(await deps.open(c.id))) continue;
    const t = tallies.get(c.id), x = t ? expectedDay(c.needs, t, today, c.rows?.slots, t.gradedSlots, c.rows?.quiet) : null, by = looksOf(e)[0]?.date ?? null;
    out.push({
      id: c.id, needs: c.needs, unit: c.unit, soFar: t ? t.graded : null, perDay: x?.perDay == null ? null : Math.round(x.perDay * 100) / 100, expected: x?.date && by && x.date > by ? by : (x?.date ?? null), by,
      judge: route.has(c.id) ? "looks" : (other.get(c.id) ?? null), round: c.round ?? null, why: c.tally ? `counted by ${c.tally}` : x?.date ? null : !t?.last ? "no row stored yet" : (Date.parse(today) - Date.parse(t.last)) / 86_400_000 > (c.rows?.quiet ?? 10) ? `no new row since ${t.last}: at this pace it is never read at its count` : "too little stored yet to name a day",
    });
  }
  return out.sort((a, b) => ((a.expected ?? a.by ?? "9") < (b.expected ?? b.by ?? "9") ? -1 : 1));
}

/** The looks due within two weeks, dated or counted, that nothing running will read. */
export async function looksUnjudged(sql: Sql, now: number, deps: LooksDeps): Promise<Unjudged[]> {
  const today = new Date(now).toISOString().slice(0, 10), looks: Due[] = [];
  for (const e of deps.entries) {
    // Only a look not yet read matters: of several dates the next one, and none after the end of an overlapping test.
    const next = looksOf(e).filter((l) => !(l.look > 1 && stopOf(e.id)));
    const near = next.find((l) => l.date >= today) ?? next.at(-1);
    if (near && (await deps.open(e.id))) looks.push({ id: e.id, date: near.date, by: "date" });
  }
  for (const c of deps.counted ?? (await countedLooks(sql, now, deps))) if (c.expected) looks.push({ id: c.id, date: c.expected, by: "count" });
  return unjudged(looks, judgeFinder(await routeIds(now), new Set(SWITCHED), await judgesOn(sql), new Set(judgedBy.flatMap(([, , ids]) => ids))), today);
}
