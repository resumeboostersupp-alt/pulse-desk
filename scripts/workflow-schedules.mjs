// cicd1 (owner 2026-12-21: "A good ci/dc pipeline ensures that I can get real time data right"): the timed data jobs'
// cron lines, for the site's missed-run alarm (src/lib/missed-runs.ts). The site cannot read .github/workflows, so this
// script writes them into src/lib/workflow-schedules.ts, and scripts/missed-runs.test.mjs fails when the two differ.
//   node scripts/workflow-schedules.mjs          prints the table
//   node scripts/workflow-schedules.mjs --write  rewrites src/lib/workflow-schedules.ts
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readWorkflow } from "./actions-upkeep-lib.mjs";

/**
 * Timed workflows that are not data jobs: checks of the code, the alarms and their keepers, housekeeping and the
 * backups. Their lateness is watched elsewhere (the clock's own health item, the silence rule, the upkeep's stall rule).
 */
export const NOT_DATA = new Set([
  "ci.yml",
  "live-check.yml",
  "health-alert.yml",
  "actions-upkeep.yml",
  "rt-clock.yml",
  "branch-cleanup.yml",
  "flaky-ledger.yml",
  "dep-audit.yml",
  "secret-history.yml",
  "backup.yml",
  "backup-restore-drill.yml",
]);

const DIR = new URL("../.github/workflows/", import.meta.url);
export const TABLE_FILE = new URL("../src/lib/workflow-schedules.ts", import.meta.url);

/** Every timed data workflow: its name (GitHub's workflowName), file and cron lines, sorted by file. */
export function buildSchedules(dir = DIR) {
  const out = [];
  for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort()) {
    if (NOT_DATA.has(file)) continue;
    const wf = readWorkflow(readFileSync(new URL(file, dir), "utf8"));
    if (!wf.crons.length) continue;
    out.push({ workflow: wf.name ?? `.github/workflows/${file}`, file, crons: wf.crons });
  }
  return out;
}

export function tableText(rows) {
  const body = rows.map((r) => `  { workflow: ${JSON.stringify(r.workflow)}, file: ${JSON.stringify(r.file)}, crons: ${JSON.stringify(r.crons)} },`).join("\n");
  return `// Written by scripts/workflow-schedules.mjs --write (cicd1); do not edit by hand. The timed data jobs' cron lines (UTC),
// read by src/lib/missed-runs.ts. scripts/missed-runs.test.mjs fails when this differs from .github/workflows.
export type WorkflowSchedule = { workflow: string; file: string; crons: string[] };

export const WORKFLOW_SCHEDULES: WorkflowSchedule[] = [
${body}
];
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = buildSchedules();
  if (process.argv.includes("--write")) {
    writeFileSync(TABLE_FILE, tableText(rows));
    console.log(`wrote ${rows.length} schedules to src/lib/workflow-schedules.ts`);
  } else for (const r of rows) console.log(`${r.file}\t${r.workflow}\t${r.crons.join(" | ")}`);
}
