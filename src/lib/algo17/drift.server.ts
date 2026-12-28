// algo17: GET /api/jobs?mode=algo17-dry (cron secret, database window). Read only, store only: asks no host, writes nothing,
// and nothing on a page reads it. For each covered family it says whether the alarm would be on, since when and on how many
// contracts, and what it would hold back. Register 2026-12-28-algo17-drift-alarm-v2-own-chance.
//
// Only a contract's first crowd row is read, and of it only the group, due time, our shown chance, the price and the grade.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { answer, DRIFT, type FirstRow } from "./drift.ts";

export async function readFirstRows(sql: Sql): Promise<FirstRow[]> {
  const rows = await sql<FirstRow>`
    select * from (
      select distinct on (subject) subject, detail->>'group' as "group",
        to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due,
        quoted, case when jsonb_typeof(detail->'ours') = 'number' then (detail->>'ours')::float8 end as ours,
        hit, to_char(graded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "gradedAt"
      from estimates where kind = 'crowd' order by subject, made_at) f
    where "group" = any(${[...DRIFT.families]}::text[])`;
  return rows.map((r) => ({ ...r, quoted: r.quoted == null ? null : Number(r.quoted) }));
}

export async function algo17Dry(sql: Sql, now: number = Date.now()) {
  const rows = await readFirstRows(sql);
  return {
    ok: true, dry: true, wrote: false, registerId: DRIFT.registerId, version: DRIFT.version, at: new Date(now).toISOString(),
    families: DRIFT.families.map((f) => answer(rows, f, now)),
    note: "What the alarm would have said. No page, chance, stored row or test reads this.",
  };
}
