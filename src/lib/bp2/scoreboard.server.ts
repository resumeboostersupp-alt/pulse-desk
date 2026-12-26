// bp2 (2026-12-26): the round's two read-only routes for the integrator (GET /api/jobs?mode=bp-scoreboard and
// ?mode=bp2-check, cron secret, database window). Store only: nothing is written, no outside host is asked.
//   bp-scoreboard  (register 2026-12-26-bp2-scoreboard-read) the site's own shown chance against the price
//                  (src/lib/bp2/scoreboard.ts): crowd rows only, and only subject, made_at, due_at, quoted, hit and
//                  detail's group, ours and hoursLeft. Never a forward challenger's field, never another kind.
//   bp2-check      props-role-v1's plumbing (register 2026-12-26-bp2-props-role-forward): Props crowd rows by write day
//                  with the version stamp, with oursRole, the share-out speaking, the ratio held, and the silent rows by
//                  reason. Counts only: no hit, no outcome, no score is selected (the test is read on or after 2027-02-16).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { scoreboard, type BoardRow } from "./scoreboard.ts";
import { bp2Params } from "./params.ts";

export async function bpScoreboard(sql: Sql, opts: { group?: string | null } = {}) {
  const t0 = Date.now();
  const rows = await sql<BoardRow>`
    select distinct on (subject) subject,
      to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as made,
      to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due,
      quoted, hit, detail->>'group' as "group",
      case when jsonb_typeof(detail->'ours') = 'number' then (detail->>'ours')::float8 end as ours,
      case when jsonb_typeof(detail->'hoursLeft') = 'number' then (detail->>'hoursLeft')::float8 end as "hoursLeft"
    from estimates where kind = 'crowd'
    order by subject, made_at`;
  const board = scoreboard(rows.map((r) => ({ ...r, quoted: r.quoted == null ? null : Number(r.quoted) })), opts);
  return { ok: true, registerId: "2026-12-26-bp2-scoreboard-read", readAt: new Date(t0).toISOString(), firstRows: rows.length, ms: Date.now() - t0, ...board };
}

export async function bp2Check(sql: Sql, now: number = Date.now()) {
  const since = new Date(now - 14 * 86400_000).toISOString();
  const V = bp2Params.role.version;
  const byDay = await sql<{ day: string; rows: number; stamped: number; spoke: number; changed: number; shareOut: number; held: number; noReport: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where detail->>'roleV' = ${V})::int as stamped,
      count(*) filter (where jsonb_typeof(detail->'oursRole') = 'number')::int as spoke,
      count(*) filter (where jsonb_typeof(detail->'oursRole') = 'number' and jsonb_typeof(detail->'ours') = 'number'
        and abs((detail->>'oursRole')::float8 - (detail->>'ours')::float8) >= 0.005)::int as changed,
      count(*) filter (where (detail->>'roleOut')::float8 > 0)::int as "shareOut",
      count(*) filter (where detail->>'roleWhy' like '%ratio held%')::int as held,
      count(*) filter (where detail->>'roleWhy' like '%no report stored%')::int as "noReport"
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and made_at >= ${since}::timestamptz
    group by 1 order by 1`;
  const silent = await sql<{ why: string; rows: number }>`
    select coalesce(detail->>'roleWhy', '(none)') as why, count(*)::int as rows
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'roleV' = ${V}
      and jsonb_typeof(detail->'oursRole') is distinct from 'number'
    group by 1 order by 2 desc`;
  const ratio = await sql<{ rows: number; p10: number | null; p50: number | null; p90: number | null; lookAhead: number }>`
    select count(*)::int as rows,
      percentile_cont(0.1) within group (order by (detail->>'roleRatio')::float8)::float8 as p10,
      percentile_cont(0.5) within group (order by (detail->>'roleRatio')::float8)::float8 as p50,
      percentile_cont(0.9) within group (order by (detail->>'roleRatio')::float8)::float8 as p90,
      count(*) filter (where detail->>'roleAt' is not null and (detail->>'roleAt')::timestamptz > made_at)::int as "lookAhead"
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and jsonb_typeof(detail->'oursRole') = 'number'`;
  return { ok: true, registerId: bp2Params.role.registerId, version: V, since, byDay, silent, ratio: ratio[0] ?? null, note: "counts only: no grade or score is selected; the test is read on or after 2027-02-16" };
}
