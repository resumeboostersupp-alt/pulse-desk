// algo9 (the learning engine, round 9 of 175): the night's block. The nightly step (algo2/nightly.server.ts) reads a due
// look of the morning Weather chance on the first night it is due at its row target, so nobody picks the moment, and
// stores counts, never the figure. algo9Check counts the new rows and the Props rungs. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { openNight, storeBlock, type Night, type Stored } from "../algo10/night.server.ts";
import { paceTo } from "../algo8/looks.ts";
import { selfNotes8, type ShadowLine } from "../algo8/self.ts";
import { algo9Looks } from "./looks.server.ts";
import { algo9Params as A, morningParams as P, rungParams as R } from "./params.ts";
import { fairRung, type Rung } from "./rungs.ts";

const NAMES: Record<string, string> = { [P.accuracyId]: "Weather, written on the morning of the day", [P.feesId]: "Weather, that morning's chance after fees" };

export async function algo9Store(sql: Sql, now: number = Date.now(), open?: Night): Promise<Stored> {
  const n = open ?? (await openNight(sql, now));
  const night = n.night;
  return storeBlock(sql, n, A.summaryKey, async () => {
    const t0 = Date.now();
    const { entries } = await algo9Looks(sql, now);
    const lines: ShadowLine[] = entries.map((e) => ({ registerId: e.registerId, name: NAMES[e.registerId], units: e.counts.units, graded: e.counts.graded, dueDays: e.counts.dueDays, otherReading: e.counts.graded, silent: e.counts.silent, gate: e.gate, pace: e.gate.date ? paceTo(e.counts.graded, e.counts.firstDue, night, e.gate.date) : null, kept: e.look ? { date: e.look.date, rows: e.look.cell.rows } : null }));
    const block = { version: A.version, night, at: new Date(now).toISOString(), looks: lines, self: selfNotes8(lines, { off: null, writes: [] }, night), ms: Date.now() - t0 };
    return { block, note: `algo9: ${lines.map((l) => `${l.name} ${l.graded}${l.gate.target == null ? "" : ` of ${l.gate.target}`}${l.kept ? " (look kept)" : ""}`).join(", ")}` };
  });
}

/** Counts only: the morning rows by day and hour, why any station was silent, and what the Props rungs hold and weigh. */
export async function algo9Check(sql: Sql) {
  const morning = await sql<{ day: string; hour: string; rows: number; stations: number; quoted: number; flagged: number; nbm: number; obs: number; runs: number }>`
    select detail->>'day' as day, detail->>'hour' as hour, count(*) filter (where detail ? 'oursMorning')::int as rows, count(distinct detail->>'station') filter (where detail ? 'oursMorning')::int as stations,
      count(*) filter (where detail ? 'bid')::int as quoted, count(*) filter (where detail ? 'feesSide')::int as flagged, count(*) filter (where jsonb_typeof(detail->'oursMorningNbm') = 'number')::int as nbm,
      count(*) filter (where jsonb_typeof(detail->'oursMorningObs') = 'number')::int as obs, count(*) filter (where jsonb_typeof(detail->'runs') = 'object')::int as runs
    from estimates where kind = ${P.kind} group by 1, 2 order by 1 desc, 2 limit 21`;
  const whys = await sql<{ what: string; why: string | null; n: number }>`
    select 'station' as what, detail->>'why' as why, count(*)::int as n from estimates where kind = ${P.kind} and detail ? 'why' group by 2
    union all select 'bulletin', detail->>'nbmWhy', count(*)::int from estimates where kind = ${P.kind} and detail ? 'nbmWhy' group by 2
    union all select 'reading so far', detail->>'obsWhy', count(*)::int from estimates where kind = ${P.kind} and detail ? 'obsWhy' group by 2 order by 3 desc limit 20`;
  // algo14: which kept bulletin spoke on each day and how old its cycle was at the write (counts and ages only).
  const bulletins = await sql<{ day: string; from: string; rows: number; stations: number; cycle: string; ageHours: number }>`
    select detail->>'day' as day, detail->>'nbmFrom' as "from", count(*)::int as rows, count(distinct detail->>'station')::int as stations, min(detail->>'nbmCycle') as cycle,
      round(max(extract(epoch from made_at - (detail->>'nbmCycle')::timestamptz)) / 3600)::int as "ageHours"
    from estimates where kind = ${P.kind} and detail ? 'nbmFrom' group by 1, 2 order by 1 desc, 2 limit 21`;
  const props = await sql<{ day: string; label: string; avg: unknown; games: unknown; rungs: unknown; bytes: number; all: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, detail->>'label' as label, detail->'pastAverage' as avg, detail->'pastGames' as games, detail->'rungs' as rungs, length((detail->'rungs')::text)::int as bytes, length(detail::text)::int as all
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'rungsV' = ${R.version} order by made_at desc limit 1500`;
  const days = [...new Set(props.map((r) => r.day))].map((day) => {
    const mine = props.filter((r) => r.day === day);
    const held = mine.flatMap((r) => { const rungs = (typeof r.rungs === "string" ? JSON.parse(r.rungs) : r.rungs) as Rung[] | null; return Array.isArray(rungs) && rungs.length ? [{ ...r, rungs }] : []; });
    const fair = held.map((r) => fairRung(r.rungs, Number(r.avg))?.[0] !== Number(/(\d+(?:\.\d+)?)\+/.exec(r.label)?.[1]));
    const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
    return { day, rows: mine.length, withRungs: held.length, underThreeGames: mine.filter((r) => Number(r.games) < R.minGames).length, rungsARow: avg(held.map((r) => r.rungs.length)), lettersARow: avg(held.map((r) => r.bytes)), rowLetters: avg(mine.map((r) => r.all)), fairRungIsAnother: fair.filter(Boolean).length };
  });
  const nights = await sql<{ night: string; block: unknown }>`select night::text as night, summary->'algo9' as block from algo_nightly where (summary -> 'algo9') is not null order by night desc limit 3`;
  return { ok: true, version: A.version, morning, bulletins, whys, props: days, nightsWithBlock: nights, note: "counts only: no outcome is selected" };
}
