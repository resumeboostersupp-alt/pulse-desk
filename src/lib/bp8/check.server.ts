// bp8: the round's read-only check (GET /api/jobs?mode=bp8-check, cron secret, database window). Store only: nothing
// is written, no outside host is asked, and no hit, outcome, grade or score is selected (counts and our own stored
// chances only, so props-role-q-v1's forward record is never read before its checkpoints).
//   days     Props crowd rows by write day: rows, rows stamped props-role-q-v1, rows where it speaks, rows "touched"
//            (a Questionable teammate handed out), the mean and largest move from props-role-v1 on touched rows, and
//            touched rows where it sits below v1 (should be 0: the term only adds share);
//   silent   the reasons it is silent, last 10 days;
//   equal    spoken rows with no Questionable teammate whose chance differs from v1's (should be 0).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { bp8Params } from "./params.ts";

const r4 = (x: number | null | undefined) => (x == null || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 1e4) / 1e4);
const V = bp8Params.roleQ.version;

export async function bp8Check(sql: Sql) {
  const days = await sql<{ day: string; rows: number; stamped: number; spoke: number; touched: number; mv: number | null; mx: number | null; below: number }>`
    select to_char(made_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as rows,
      count(*) filter (where detail->>'roleQV' = ${V})::int as stamped,
      count(*) filter (where jsonb_typeof(detail->'oursRoleQ') = 'number')::int as spoke,
      count(*) filter (where (detail->>'roleQMates')::int >= 1)::int as touched,
      avg(abs((detail->>'oursRoleQ')::float8 - (detail->>'oursRole')::float8)) filter (where (detail->>'roleQMates')::int >= 1 and jsonb_typeof(detail->'oursRole') = 'number') as mv,
      max(abs((detail->>'oursRoleQ')::float8 - (detail->>'oursRole')::float8)) filter (where (detail->>'roleQMates')::int >= 1 and jsonb_typeof(detail->'oursRole') = 'number') as mx,
      count(*) filter (where (detail->>'roleQMates')::int >= 1 and (detail->>'oursRoleQ')::float8 < (detail->>'oursRole')::float8 - 1e-9)::int as below
    from estimates where kind = 'crowd' and detail->>'group' = 'Props' and made_at >= now() - interval '10 days'
    group by 1 order by 1`;
  const silent = await sql<{ why: string; rows: number }>`
    select detail->>'roleQWhy' as why, count(*)::int as rows from estimates
    where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'roleQV' = ${V} and jsonb_typeof(detail->'oursRoleQ') <> 'number'
      and made_at >= now() - interval '10 days'
    group by 1 order by 2 desc limit 12`;
  const [eq] = await sql<{ n: number }>`
    select count(*)::int as n from estimates
    where kind = 'crowd' and detail->>'group' = 'Props' and detail->>'roleQV' = ${V} and jsonb_typeof(detail->'oursRoleQ') = 'number'
      and coalesce((detail->>'roleQMates')::int, 0) = 0 and jsonb_typeof(detail->'oursRole') = 'number'
      and abs((detail->>'oursRoleQ')::float8 - (detail->>'oursRole')::float8) > 1e-9 and made_at >= now() - interval '10 days'`;
  const [news] = await sql<{ rows: number; spoke: number }>`
    select count(*)::int as rows, count(*) filter (where jsonb_typeof(detail->'oursRoleQ') = 'number')::int as spoke
    from estimates where kind = 'props-news' and made_at >= now() - interval '10 days'`;
  return {
    ok: true,
    version: V,
    registerId: bp8Params.roleQ.registerId,
    days: days.map((d) => ({ day: d.day, rows: d.rows, stamped: d.stamped, spoke: d.spoke, touched: d.touched, meanMoveFromV1: r4(d.mv), maxMoveFromV1: r4(d.mx), touchedBelowV1: d.below })),
    silent,
    untouchedDifferFromV1: eq?.n ?? 0,
    newsRows: news ?? { rows: 0, spoke: 0 },
    note: "Counts and our own stored chances only; no settlement is read (the entry's first checkpoint is 2027-01-13).",
  };
}
