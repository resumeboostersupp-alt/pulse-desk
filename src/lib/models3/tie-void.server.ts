// models3 (owner YES 2026-12-25, item A; register 2026-12-25-models3-nfl-tie-row-void): the route side of the one tie
// row's void. GET /api/jobs?mode=models3-tie-void (cron secret, database window): dry by default, printing the row(s)
// the registered tie rule reaches with each one before and after; &write=1 changes only those, records when and why
// inside the row's outcome (outcome.voided), and a second run changes nothing. Store only; no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { tieVoidPlan, TIE_VOID, type GameRow, type VoidChange } from "./tie-void.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type TieVoidAnswer = { ok: boolean; dry: boolean; registerId: string; rule: string; ownerYes: string; found: number; rows: VoidChange[]; alreadyVoid: number[]; wrote: number; note: string };

export async function tieVoidRun(sql: Sql, opts: { write: boolean; now?: number }): Promise<TieVoidAnswer> {
  const at = new Date(opts.now ?? Date.now()).toISOString();
  const rows = (await sql<{ id: number | string; subject: string; slot: string; hit: boolean | null; graded_at: string | null; outcome: unknown; detail: unknown }>`
    select id, subject, slot, hit, graded_at::text as graded_at, outcome, detail from estimates
    where kind = 'game' and slot = 'line' and graded_at is not null order by id`).map((r): GameRow => ({ ...r, id: Number(r.id), outcome: asJson(r.outcome), detail: asJson(r.detail) }));
  const plan = tieVoidPlan(rows, at);
  const base = { dry: !opts.write, registerId: TIE_VOID.registerId, rule: TIE_VOID.rule, ownerYes: TIE_VOID.ownerYes, found: plan.changes.length, rows: plan.changes, alreadyVoid: plan.alreadyVoid };
  if (!plan.ok) return { ...base, ok: false, wrote: 0, note: `nothing written: ${plan.why}` };
  if (!opts.write) return { ...base, ok: true, wrote: 0, note: plan.changes.length ? `dry: would void ${plan.changes.length} row(s); run again with write=1` : "dry: nothing to void" };
  let wrote = 0;
  for (const c of plan.changes) {
    const got = await sql`update estimates set hit = null, outcome = ${JSON.stringify(c.after.outcome)}::jsonb where id = ${c.id} and kind = 'game' and slot = 'line' and hit is not null returning id`;
    wrote += got.length;
  }
  return { ...base, ok: true, wrote, note: wrote ? `voided ${wrote} row(s) under ${TIE_VOID.rule} (owner yes ${TIE_VOID.ownerYes})` : "nothing to void" };
}
