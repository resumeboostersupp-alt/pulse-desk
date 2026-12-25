// models5: the round's one read-only check for the integrator (GET /api/jobs?mode=models5-check, cron secret, database
// window). Store only: nothing is written, no outside host is asked. Counts only: no registered challenger's or
// record's outcome is selected (never hits or scores). It prints:
//   propsSeason  the Props crowd rows by write day: which season copy they read, its week, how old it was at the write,
//                and how many repeat player-threshold pairs carried an identical chance to the due day before (brief
//                item 1: 1,243 of 1,662 identical while the record stood at week 12; a relapse shows here first);
//   injury       the Props crowd rows by write day with weak4's oursInj (inj-props-v1) and this round's oursInj2
//                (inj-props-v2), and the late rows of both versions by game day (written, changed, graded);
//   recal        weak3's per-stat recalibration (2026-12-24-weak3-props-stat-recalibrated-forward): its forward rows
//                (made from 2026-12-24T06:00Z) by stat, written and graded (brief item 2);
//   weather      the Weather crowd rows by write day carrying wx-nws-v1, wx-ens-v1, wx-obs-v1 and the observation
//                trail, and the silent rows by reason (brief item 4).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { models5Params } from "./params.ts";

const P = models5Params.propsInjTeamWeek;
/** weak3's forward rows start here (src/lib/weak3/challengers-params.ts forwardFrom). */
export const RECAL_FROM = "2026-12-24T06:00:00Z";

export type PropsRow = { made: string; due: string; label: string; ours: number | null };

/** Repeat pairs: for each label, its first row per due day; each next due day's row against the one before, counted by that row's write day. Pure. */
export function repeatPairs(rows: PropsRow[]): Array<{ day: string; pairs: number; identical: number }> {
  const byLabel = new Map<string, Map<string, PropsRow>>();
  for (const r of [...rows].sort((a, b) => (a.made < b.made ? -1 : a.made > b.made ? 1 : 0))) {
    if (r.ours == null) continue;
    const days = byLabel.get(r.label) ?? new Map<string, PropsRow>();
    if (!days.has(r.due)) days.set(r.due, r);
    byLabel.set(r.label, days);
  }
  const out = new Map<string, { pairs: number; identical: number }>();
  for (const days of byLabel.values()) {
    const list = [...days.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, r]) => r);
    for (let i = 1; i < list.length; i++) {
      const day = list[i].made.slice(0, 10);
      const c = out.get(day) ?? { pairs: 0, identical: 0 };
      c.pairs += 1;
      if (Math.abs((list[i].ours as number) - (list[i - 1].ours as number)) < 1e-12) c.identical += 1;
      out.set(day, c);
    }
  }
  return [...out.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, c]) => ({ day, ...c }));
}

export async function models5Check(sql: Sql, now: number = Date.now()) {
  const since = new Date(now - 21 * 86400_000).toISOString();
  const season = await sql<{ day: string; rows: number; fromDatabase: number; fromFile: number; unstamped: number; week: number | null; maxAgeH: number | null }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where detail->>'seasonFrom' = 'database')::int as "fromDatabase",
      count(*) filter (where detail->>'seasonFrom' = 'file')::int as "fromFile",
      count(*) filter (where detail->>'throughWeek' is null)::int as unstamped,
      max((detail->>'throughWeek')::int) as week,
      round(max(extract(epoch from (made_at - (detail->>'seasonAt')::timestamptz)) / 3600)::numeric, 1)::float8 as "maxAgeH"
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and made_at >= ${since}::timestamptz group by 1 order by 1`;
  const props = await sql<{ made: string; due: string; label: string; ours: number | null }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') as made, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD') as due,
      detail->>'label' as label, (detail->>'ours')::float8 as ours
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and made_at >= ${since}::timestamptz`;
  const inj = await sql<{ day: string; rows: number; v1: number; v2: number; v2Only: number; differ: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where detail->>'oursInj' is not null)::int as v1,
      count(*) filter (where detail->>'oursInj2' is not null)::int as v2,
      count(*) filter (where detail->>'oursInj2' is not null and detail->>'oursInj' is null)::int as "v2Only",
      count(*) filter (where detail->>'oursInj2' is not null and detail->>'oursInj' is not null and (detail->>'oursInj2')::float8 <> (detail->>'oursInj')::float8)::int as differ
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and made_at >= ${since}::timestamptz group by 1 order by 1`;
  const late = await sql<{ kind: string; slot: string; rows: number; changed: number; graded: number }>`
    select kind, slot::text as slot, count(*)::int as rows, count(*) filter (where (detail->>'changed')::boolean)::int as changed,
      count(*) filter (where graded_at is not null)::int as graded
    from estimates where kind in ('props-inj-late', ${P.lateKind}) group by 1, 2 order by 2, 1`;
  const recal = await sql<{ stat: string; rows: number; graded: number }>`
    select regexp_replace(detail->>'label', '^.*[0-9]\\+ ', '') as stat, count(*)::int as rows, count(*) filter (where graded_at is not null)::int as graded
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'ours' is not null and made_at >= ${RECAL_FROM}::timestamptz
    group by 1 order by 1`;
  const weather = await sql<{ day: string; rows: number; nws: number; ens: number; obs: number; trail: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where detail->>'oursNws' is not null)::int as nws,
      count(*) filter (where detail->>'oursEns' is not null)::int as ens,
      count(*) filter (where detail->>'oursObs' is not null)::int as obs,
      count(*) filter (where jsonb_typeof(detail->'obsTrail') = 'object')::int as trail
    from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and made_at >= ${since}::timestamptz group by 1 order by 1`;
  const silent = await sql<{ field: string; why: string; n: number }>`
    select f.field, f.why, count(*)::int as n from estimates,
      lateral (values ('nws', detail->>'oursNwsWhy'), ('ens', detail->>'oursEnsWhy')) as f(field, why)
    where kind = 'crowd' and detail->>'group' = 'Weather' and made_at >= ${since}::timestamptz and f.why is not null
    group by 1, 2 order by 1, 3 desc`;
  return {
    ok: true,
    at: new Date(now).toISOString(),
    propsSeason: { byDay: season, repeats: repeatPairs(props.map((r) => ({ ...r, ours: r.ours == null ? null : Number(r.ours) }))) },
    injury: { byDay: inj, late },
    recal: { from: RECAL_FROM, byStat: recal },
    weather: { byDay: weather, silent },
  };
}

