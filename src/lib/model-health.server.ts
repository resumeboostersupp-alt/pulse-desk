// Model health's store read (dataaudit10 stage B): the Track record's scorecard (kept 10 minutes) and the newest
// Data status row per dataset. Store only; no outside request.
import type { Sql } from "./db.ts";
import { modelHealth, healthSummary, type HealthRow } from "./model-health.ts";

export type ModelHealthView = { at: string; summary: string; rows: HealthRow[] };

export async function modelHealthView(sql: Sql, now = Date.now()): Promise<ModelHealthView> {
  const [{ callScorecardCached }, { loadDataStatus }, { DATASETS }] = await Promise.all([import("./call-scorecard.server.ts"), import("./data-status/run.server.ts"), import("./data-status/registry.ts")]);
  const [card, status] = await Promise.all([callScorecardCached(sql, now), loadDataStatus(sql).catch(() => ({ at: null, rows: [], changes: [] }))]);
  const names = new Map(DATASETS.map((d) => [d.id, d.name]));
  const datasets = status.rows.map((r) => ({ id: r.id, name: names.get(r.id) ?? r.id, state: r.state }));
  const rows = modelHealth({ records: card.records, calibrations: card.calibrations, boards: card.models5?.leaderboard ?? [], datasets, now });
  return { at: card.at, summary: healthSummary(rows), rows };
}
