// algo4: keeps the prices of written Props contracts the board no longer shows (offline.ts), called by the Props board
// read (props.functions.ts readProps) with the quotes it already holds. One store read and at most one insert; never
// throws, so the board never waits on or fails for it. Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { offlineRows, type Rung, type Tracked } from "./offline.ts";
import { offlineParams as P } from "./params.ts";

export async function keepOffline(sql: Sql, rungs: ReadonlyMap<string, Rung>, shown: ReadonlySet<string>, readAt: string): Promise<{ tracked: number; wrote: number; error?: string }> {
  try {
    const tracked = await sql<Tracked>`
      select distinct on (subject) subject, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as due
      from estimates where kind = 'crowd' and graded_at is null and due_at > ${readAt}::timestamptz and detail->>'group' = 'Props'
      order by subject, made_at`;
    const rows = offlineRows(tracked, shown, rungs, readAt);
    if (!rows.length) return { tracked: tracked.length, wrote: 0 };
    const got = await sql`
      insert into estimates (kind, subject, slot, due_at, quoted, detail)
      select ${P.kind}, s, l, d::timestamptz, q, j::jsonb
      from unnest(${rows.map((r) => r.subject)}::text[], ${rows.map((r) => r.slot)}::text[], ${rows.map((r) => r.due)}::text[], ${rows.map((r) => r.quoted)}::float8[], ${rows.map((r) => JSON.stringify(r.detail))}::text[]) as t(s, l, d, q, j)
      on conflict (kind, subject, slot) do nothing returning id`;
    return { tracked: tracked.length, wrote: got.length };
  } catch (e) {
    return { tracked: 0, wrote: 0, error: e instanceof Error ? e.message.slice(0, 120) : "unknown" };
  }
}
