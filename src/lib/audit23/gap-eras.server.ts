// audit23 (register 2026-12-25-audit23-gap-reading-by-rule): the gap sightings record read by rule, for the read-only
// route /api/collect?only=audit23&step=rules. Selects only.
import type { Sql } from "../db.ts";
import { GAP_RULES, TRANSITION_MS, eraTable, type EraTable } from "./gap-eras.ts";

export async function readGapRules(sql: Sql): Promise<{ at: string; rules: typeof GAP_RULES; transitionHours: number; table: EraTable; since: string | null }> {
  const rows = (await sql.query(`select source, kind, extract(epoch from first_seen) * 1000 as f, extract(epoch from last_seen) * 1000 as l, checks, best_profit from arb_sightings`)) as Array<Record<string, unknown>>;
  const spells = rows.map((x) => ({ source: String(x.source), kind: String(x.kind), firstSeen: Number(x.f), lastSeen: Number(x.l), checks: Number(x.checks) || 1, bestProfit: Number(x.best_profit) || 0 }));
  const first = spells.length ? Math.min(...spells.map((s) => s.firstSeen)) : null;
  return { at: new Date().toISOString(), rules: GAP_RULES, transitionHours: TRANSITION_MS / 3600_000, table: eraTable(spells), since: first == null ? null : new Date(first).toISOString() };
}
