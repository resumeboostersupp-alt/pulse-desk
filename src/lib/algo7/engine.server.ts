// algo7 (the learning engine, round 7 of 175): the night's block for the January 2027 looks. The nightly step
// (algo2/nightly.server.ts) reads each look on the first night it is due at its row target, so nobody picks the moment,
// and stores the counts and the self notes in the night's algo_nightly row (summary->'algo7'). The block says whether a
// look was read, never what it showed: that stays in the kept row until its verdict is recorded. Store only.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { algo7Looks } from "./looks.server.ts";
import { algo7Params as A, januaryLooks as J } from "./params.ts";
import { selfNotes7, type LookLine } from "./self.ts";

export async function algo7Store(sql: Sql, now: number = Date.now()): Promise<{ wrote: boolean; note: string }> {
  const night = new Date(now).toISOString().slice(0, 10);
  const [row] = await sql<{ has: boolean }>`select (summary -> ${A.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`;
  if (!row) return { wrote: false, note: `no engine night ${night} stored yet` };
  if (row.has) return { wrote: false, note: `algo7 block already stored for ${night}` };
  const t0 = Date.now();
  const { entries } = await algo7Looks(sql, now);
  const looks: LookLine[] = entries.map((e) => ({ registerId: e.registerId, name: J.names[e.registerId] ?? e.registerId, graded: e.counts.graded, dueDays: e.counts.dueDays, gate: e.gate, kept: e.look ? { date: e.look.date, rows: e.look.cell.rows } : null }));
  const block = { version: A.version, night, at: new Date(now).toISOString(), looks, self: selfNotes7(looks, night), ms: Date.now() - t0 };
  await sql`update algo_nightly set summary = summary || jsonb_build_object(${A.summaryKey}::text, ${JSON.stringify(block)}::jsonb) where night = ${night}::date`;
  return { wrote: true, note: `algo7: ${looks.map((l) => `${l.name} ${l.graded}${l.gate.target == null ? "" : ` of ${l.gate.target}`}${l.kept ? " (look kept)" : ""}`).join(", ")}` };
}
