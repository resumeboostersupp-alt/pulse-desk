// models3 (owner YES 2026-12-25, item A): the one NFL "likelier team" row graded a miss on a tie before the tie rule
// (2026-12-24-models2-nfl-favourite-tie-void) existed, re-marked void under that rule (register
// 2026-12-25-models3-nfl-tie-row-void). Pure: which stored rows the rule reaches, and what each becomes.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { gradeLineRow } from "../models2/nfl-tie.ts";

export const TIE_VOID = {
  registerId: "2026-12-25-models3-nfl-tie-row-void",
  rule: "2026-12-24-models2-nfl-favourite-tie-void",
  ownerYes: "2026-12-25",
  /** The one row the amendment lists: Baltimore at Pittsburgh, 13 to 13, 2026-12-20. */
  subjects: ["2026_15_BAL_PIT"] as const,
} as const;

export type GameRow = { id: number; subject: string; slot: string; hit: boolean | null; graded_at: string | null; outcome: Record<string, unknown> | null; detail: Record<string, unknown> | null };
export type VoidChange = { id: number; subject: string; before: { hit: boolean | null; outcome: Record<string, unknown> | null }; after: { hit: null; outcome: Record<string, unknown> } };
export type VoidPlan = { changes: VoidChange[]; alreadyVoid: number[]; unlisted: string[]; ok: boolean; why: string | null };

/** "home 13, away 13" -> [13, 13]; anything else null. */
export function scoreOf(outcome: Record<string, unknown> | null): [number, number] | null {
  const m = /^home (\d+), away (\d+)$/.exec(String(outcome?.score ?? ""));
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/**
 * The rows the tie rule reaches: graded "line" rows whose stored final score is level. A row still holding a hit is
 * changed (hit null, the rule's own outcome, the stored one kept under `voided.before`); a row this route already
 * voided is counted, never changed again. The plan is ok only when every row it would change is one the amendment
 * lists, so a second tie graded the old way is reported, not touched.
 */
export function tieVoidPlan(rows: GameRow[], at: string): VoidPlan {
  const changes: VoidChange[] = [];
  const alreadyVoid: number[] = [];
  const unlisted: string[] = [];
  for (const r of rows) {
    if (r.slot !== "line" || r.graded_at == null) continue;
    const s = scoreOf(r.outcome);
    if (!s || s[0] !== s[1]) continue;
    const voided = (r.outcome?.voided as { by?: string } | undefined)?.by === TIE_VOID.registerId;
    if (r.hit == null) {
      if (voided) alreadyVoid.push(r.id);
      continue;
    }
    if (!(TIE_VOID.subjects as readonly string[]).includes(r.subject)) {
      unlisted.push(r.subject);
      continue;
    }
    const g = gradeLineRow(s[0], s[1], r.detail?.side);
    changes.push({
      id: r.id,
      subject: r.subject,
      before: { hit: r.hit, outcome: r.outcome },
      after: { hit: null, outcome: { ...g.outcome, voided: { at, by: TIE_VOID.registerId, rule: TIE_VOID.rule, ownerYes: TIE_VOID.ownerYes, before: { hit: r.hit, outcome: r.outcome, gradedAt: r.graded_at } } } },
    });
  }
  const why = unlisted.length ? `a level game the amendment does not list: ${unlisted.join(", ")}` : changes.length > TIE_VOID.subjects.length ? "more rows than the amendment lists" : null;
  return { changes, alreadyVoid, unlisted, ok: why == null, why };
}
