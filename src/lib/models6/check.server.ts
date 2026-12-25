// models6: the round's one read-only check for the integrator (GET /api/jobs?mode=models6-check, cron secret, database
// window). Store only: nothing is written, no outside host is asked. Counts only: no registered challenger's or record's
// outcome is selected (never hits, readings or scores). It prints:
//   forwardLog    the forward weather log (kind weather-fwd) by climate date for the last 21 days: rows per voice, the
//                 NBM and HRRR rows carrying models2's shifted figure (wx-fwd-shift-v1) and the shift's silent reasons,
//                 so a day without the model voices (2026-12-22 and 12-23: crowd and Weather Service rows only) or
//                 without the shifted figure, which leaves wx-ens-v1 silent the next evening, shows by day;
//   forwardNotes  the collector's own "weather forward <date>: ..." notes by climate date from the runs it still keeps
//                 (the reason a voice is missing, named by the models6 note change from its deploy on);
//   propsRefit    the rows a registered refit of the Props calibration or weak3's per-stat recalibration would use
//                 (brief item 4): Props crowd rows written from a current season record (seasonFrom "database",
//                 seasonMissing 0) by stat and due day, written and graded counts only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";

/** models2's shift version (src/lib/models2/params.ts), the only one wx-ens-v1 reads. */
export const SHIFT_VERSION = "wx-fwd-shift-v1";

/** Every "weather forward <date>: ..." note in the runs' note text, by climate date, oldest run first, at most 8 a date. Pure. */
export function forwardNotes(runs: ReadonlyArray<{ at: string; note: string | null }>): Record<string, Array<{ at: string; note: string }>> {
  const out: Record<string, Array<{ at: string; note: string }>> = {};
  for (const r of runs) {
    for (const part of String(r.note ?? "").split(" · ")) {
      const m = part.match(/^\s*weather forward (\d{4}-\d{2}-\d{2})[: ]/);
      if (!m) continue;
      const list = (out[m[1]] ??= []);
      if (list.length < 8) list.push({ at: r.at, note: part.trim().slice(0, 400) });
    }
  }
  return out;
}

export async function models6Check(sql: Sql, now: number = Date.now()) {
  const fromDay = new Date(now - 21 * 86400_000).toISOString().slice(0, 10);
  const log = await sql<{ day: string; crowd: number; nws: number; nbm: number; hrrr: number; shifted: number; graded: number }>`
    select slot::text as day,
      count(*) filter (where subject like '%|crowd')::int as crowd,
      count(*) filter (where subject like '%|nws')::int as nws,
      count(*) filter (where subject like '%|nbm')::int as nbm,
      count(*) filter (where subject like '%|hrrr')::int as hrrr,
      count(*) filter (where detail->'shifted'->>'v' = ${SHIFT_VERSION} and jsonb_typeof(detail->'shifted'->'center') = 'number')::int as shifted,
      count(*) filter (where graded_at is not null)::int as graded
    from estimates where kind = 'weather-fwd' and slot >= ${fromDay} group by 1 order by 1`;
  const why = await sql<{ why: string; n: number }>`
    select detail->>'shiftedWhy' as why, count(*)::int as n from estimates
    where kind = 'weather-fwd' and slot >= ${fromDay} and detail->>'shiftedWhy' is not null group by 1 order by 2 desc`;
  const runs = await sql<{ at: string; note: string | null }>`
    select to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"') as at, note from collector_runs
    where at > now() - interval '14 days' and note like '%weather forward 2%' order by id`;
  const refit = await sql<{ stat: string; due: string; rows: number; graded: number }>`
    select regexp_replace(detail->>'label', '^.*[0-9]\\+ ', '') as stat, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as due,
      count(*)::int as rows, count(*) filter (where graded_at is not null)::int as graded
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'ours' is not null
      and detail->>'seasonFrom' = 'database' and detail->>'seasonMissing' = '0'
    group by 1, 2 order by 2, 1`;
  return {
    ok: true,
    at: new Date(now).toISOString(),
    forwardLog: { byDay: log, shiftedWhy: why },
    forwardNotes: forwardNotes(runs),
    propsRefit: { byStatDay: refit, rows: refit.reduce((a, r) => a + r.rows, 0), graded: refit.reduce((a, r) => a + r.graded, 0) },
  };
}
