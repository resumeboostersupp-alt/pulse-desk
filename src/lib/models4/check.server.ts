// models4: the round's one read-only check for the integrator (GET /api/jobs?mode=models4-check, cron secret, database
// window). Store only: nothing is written, no outside host is asked. It prints, after the deploy:
//   obsTrail      the Weather crowd rows by write day that carry the observation trail (wx-obs-trail-v1), with today's
//                 temperatures, and the silent ones by reason (register 2026-12-25-models4-weather-obs-trail-read);
//   propsCurrent  the Props crowd rows written from a current season record (throughWeek stored, seasonMissing 0) by
//                 due day: written and graded counts only (register 2026-12-25-models4-props-current-record-read);
//   explosive     the Explosive board's session records of the last 21 days: shortlist, charted, failed and the charts
//                 note where stored, and whether the 80% chart rule lets the session count (models4 W3).
// Counts only: no registered challenger's or record's outcome is selected (never hits or scores).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { OBS_TRAIL_V } from "./obs-trail.ts";

/** The Explosive board's registered count rule: at least this share of the shortlist charted (explosive-board.ts BOARD.countShare). */
export const CHART_SHARE = 0.8;

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export async function models4Check(sql: Sql, now: number = Date.now()) {
  const since = new Date(now - 21 * 86400_000).toISOString().slice(0, 10);
  const trail = await sql<{ day: string; rows: number; withTrail: number; withTemps: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where detail->'obsTrail'->>'v' = ${OBS_TRAIL_V})::int as "withTrail",
      count(*) filter (where jsonb_typeof(detail->'obsTrail'->'temps') = 'array' and jsonb_array_length(detail->'obsTrail'->'temps') > 0)::int as "withTemps"
    from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and detail->'obsTrail' is not null group by 1 order by 1`;
  const whys = await sql<{ why: string; n: number }>`
    select detail->>'obsTrailWhy' as why, count(*)::int as n from estimates
    where kind = 'crowd' and detail->>'group' = 'Weather' and detail->'obsTrail' is not null and detail->'obsTrail' = 'null'::jsonb group by 1 order by 2 desc`;
  const props = await sql<{ due: string; rows: number; graded: number }>`
    select to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as due, count(*)::int as rows, count(*) filter (where graded_at is not null)::int as graded
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'throughWeek' is not null and detail->>'seasonMissing' = '0'
    group by 1 order by 1`;
  const boards = await sql<{ slot: string; detail: unknown }>`select slot::text as slot, detail from estimates where kind = 'explosive-board-day' and slot >= ${since} order by slot`;
  const explosive = boards.map((r) => {
    const d = asJson<{ shortlist?: number; charted?: number; failed?: number; chartsNote?: string | null; version?: string }>(r.detail) ?? {};
    const shortlist = Number(d.shortlist ?? NaN);
    const charted = Number(d.charted ?? NaN);
    return {
      day: String(r.slot).slice(0, 10),
      version: d.version ?? null,
      shortlist: Number.isFinite(shortlist) ? shortlist : null,
      charted: Number.isFinite(charted) ? charted : null,
      failed: typeof d.failed === "number" ? d.failed : null,
      chartsNote: typeof d.chartsNote === "string" ? d.chartsNote : null,
      chartRuleMet: Number.isFinite(shortlist) && Number.isFinite(charted) ? !(shortlist > 0 && charted < CHART_SHARE * shortlist) : null,
    };
  });
  return {
    ok: true,
    at: new Date(now).toISOString(),
    obsTrail: { byDay: trail, silent: whys },
    propsCurrent: props,
    explosive: { sessions: explosive, chartRuleMet: explosive.filter((s) => s.chartRuleMet).length, of: explosive.length },
  };
}
