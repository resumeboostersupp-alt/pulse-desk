// algo10: the calendar of looks (GET /api/jobs?mode=algo10-calendar[&year=2027], cron secret, database window, read only).
// The dates and counts asked come from research/register.json; the rows so far are counts of graded rows by due day. No
// settlement, chance, price or score is selected, and nothing is written: the look routes are asked with dry on.
//   readBy   the route that reads this look when it is due (mode=looks, or the part of it with a name of its own), or null. Null on a due look means a
//            builder must still write or run its judge: say so early.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { JUDGE_FENCE } from "../algo1/params.ts";
import { LOOK_PARTS } from "../algo11/looks.server.ts";
import { ownFees } from "../bp13/own-fees.ts";
import { src7Params } from "../src7/params.ts";
import { stopOf } from "../algo21/stops.ts";
import { countedLooks, looksUnjudged } from "../algo21/counted.server.ts";
import { chanceReady, looksIn, type Entry, type SoFar } from "./calendar.ts";

/** Which stored field marks an entry's rows, for a count: the fence's list, and three entries that judge no new chance. */
const COUNTED: ReadonlyArray<{ registerId: string; field: string; group: string; kind: string }> = [
  ...JUDGE_FENCE.map((f) => ({ registerId: f.registerId, field: f.field, group: f.group, kind: f.kind ?? "crowd" })),
  { registerId: ownFees.weatherId, field: "feesCost", group: "Weather", kind: "crowd" },
  { registerId: ownFees.propsId, field: "feesCost", group: "Props", kind: "crowd" },
  { registerId: src7Params.more.registerId, field: "oursNbm", group: src7Params.more.group, kind: src7Params.more.kind },
];

/** Graded contracts by due day for every counted field: whether there is a yes or no, never which. */
export async function gradedByDay(sql: Sql): Promise<Map<string, SoFar>> {
  const col = (k: "field" | "group" | "kind") => COUNTED.map((c) => c[k]);
  const rows = await sql<{ i: number; day: string; n: number }>`
    select f.i::int as i, to_char(e.due_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(distinct e.subject)::int as n
    from unnest(${col("field")}::text[], ${col("group")}::text[], ${col("kind")}::text[]) with ordinality as f(field, grp, kind, i)
    join estimates e on e.kind = f.kind and (f.kind <> 'crowd' or e.detail->>'group' = f.grp) and jsonb_typeof(e.detail -> f.field) = 'number'
    where e.kind = any(${[...new Set(col("kind"))]}::text[]) and e.made_at < e.due_at and e.hit is not null
    group by 1, 2`;
  const out = new Map<string, SoFar>();
  for (const [i, c] of COUNTED.entries()) {
    const mine = rows.filter((r) => Number(r.i) === i + 1);
    const total = mine.reduce((a, r) => a + Number(r.n), 0);
    // An entry with several fields is as far as its scarcest one.
    const was = out.get(c.registerId);
    if (!was || total < was.rows) out.set(c.registerId, { rows: total, byDay: Object.fromEntries(mine.map((r) => [r.day, Number(r.n)])), group: c.group });
  }
  return out;
}

export type CalendarDeps = { register?: () => Promise<Entry[]>; /** whether an entry still waits for its verdict */ open?: (id: string, entries: Entry[]) => Promise<boolean> };
async function theRegister(): Promise<Entry[]> {
  const raw = (await import("../../../research/register.json?raw")).default as string;
  return (JSON.parse(raw) as { entries: Entry[] }).entries.filter((e) => typeof e?.id === "string");
}
async function stillOpen(id: string, entries: Entry[]): Promise<boolean> {
  const { verdictFor, verdictState } = await import("../test-ledger.ts");
  return verdictState((await verdictFor(id, entries)).verdict) === "open";
}

export async function algo10Calendar(sql: Sql, now: number = Date.now(), year = "2027", deps: CalendarDeps = {}) {
  const today = new Date(now).toISOString().slice(0, 10);
  const entries = await (deps.register ?? theRegister)();
  const named = looksIn(entries, year);
  const isOpen = new Map<string, boolean>();
  for (const id of new Set([...named.looks.map((l) => l.id), ...named.unread])) isOpen.set(id, await (deps.open ?? stillOpen)(id, entries));
  const counts = await gradedByDay(sql);
  const routes = new Map<string, { route: string; graded: number }>();
  // algo11: `looks` reads all of these; an older name is kept where it has one. Of an entry's several cells the scarcest counts.
  for (const [route, read] of LOOK_PARTS)
    for (const e of (await read(sql, now, { dry: true })).entries) routes.set(e.registerId, { route, graded: Math.min(e.counts.graded, routes.get(e.registerId)?.graded ?? Infinity) });
  // algo21: an overlapping test ends at its next look, so its later dates are no looks any more.
  const looks = named.looks.filter((l) => isOpen.get(l.id) && !(l.look > 1 && stopOf(l.id))).map((l) => {
    const r = routes.get(l.id), c = counts.get(l.id);
    // The look route's own count is the entry's own rule; the days give the pace.
    const soFar = r ? { rows: r.graded, byDay: c?.byDay ?? {}, group: c?.group ?? "Props" } : (c ?? null);
    return { ...l, ...(stopOf(l.id) ? { of: 1, endsHere: stopOf(l.id)!.why } : {}), daysLeft: Math.round((Date.parse(l.date) - Date.parse(today)) / 86_400_000), soFar: soFar?.rows ?? null, countedBy: r ? "the entry's own rule" : c ? "graded contracts carrying its field" : null, ...chanceReady(l, soFar, today), readBy: r?.route ?? null };
  });
  // algo21: the tests read at a count, each with its expected day; and what is due in two weeks with nothing to read it.
  const openOf = async (id: string) => isOpen.get(id) ?? (deps.open ?? stillOpen)(id, entries);
  const counted = await countedLooks(sql, now, { entries, open: openOf });
  const unjudged = await looksUnjudged(sql, now, { entries, open: openOf, counted });
  const tally = (of: (l: (typeof looks)[number]) => boolean) => looks.filter(of).length;
  return {
    ok: true, today, year, registerEntries: entries.length,
    summary: { looks: looks.length, entries: new Set(looks.map((l) => l.id)).size, dates: new Set(looks.map((l) => l.date)).size, withRowsSoFar: tally((l) => l.soFar != null), withALookRoute: tally((l) => l.readBy != null), likelyReady: tally((l) => l.chance != null && l.chance >= 0.8), unlikelyReady: tally((l) => l.chance != null && l.chance < 0.2) },
    looks,
    /** Read at a count, or at a count or a date, whichever comes first: the count now, rows a day, the expected day and the judge. */
    counted,
    unjudged,
    /** Judging words that name a date of the year this route could not place: read these by hand. */
    unread: named.unread.filter((id) => isOpen.get(id)),
    note: "Dates and counts asked are read from the register's own words. A later entry that amends an older one's date is not followed. readBy null: no look route reads it; a study or a builder must. Counts only: no settlement, chance or price is selected; nothing is written.",
  };
}
