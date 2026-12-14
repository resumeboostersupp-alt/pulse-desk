// Writes src/lib/bb-squeeze-results.ts from the JSON that scripts/backtest-bb-squeeze.mjs wrote in the models6 Actions
// job (artifact models6-results). Copies the file as it is, adding only the run's id; never re-scores.
//   node scripts/bb-squeeze-results-ts.mjs <bb-squeeze-results.json> <actions run id> [bb-squeeze-report.json <its run id>]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [, , file, runId, report, reportRun] = process.argv;
if (!file || !runId) throw new Error("usage: bb-squeeze-results-ts.mjs <results.json> <run id> [report.json]");
const r = JSON.parse(readFileSync(file, "utf8"));
const out = { registerIds: r.registered, actionsRun: Number(runId), ...r, report: report ? JSON.parse(readFileSync(report, "utf8")) : null };
const target = fileURLToPath(new URL("../src/lib/bb-squeeze-results.ts", import.meta.url));
const [EXP, DIR] = r.registered;
const exp = { registerId: EXP, actionsRun: Number(runId), commit: r.commit, data: r.data, members: r.verdicts.filter((v) => v.id === EXP), expansion: r.expansion, sectors: out.report?.squeezesBySector ?? null, reportRun: reportRun ? Number(reportRun) : null };
const dir = { registerId: DIR, actionsRun: Number(runId), commit: r.commit, data: r.data, members: r.verdicts.filter((v) => v.id === DIR), direction: r.direction, reported20: r.directionReported20, earningsInsideHold: out.report?.earningsInsideHold ?? null, reportRun: reportRun ? Number(reportRun) : null };
const head = `// Written by scripts/bb-squeeze-results-ts.mjs from the models6 Actions run ${runId} (scripts/backtest-bb-squeeze.mjs,\n// register ${EXP} and ${DIR}). Do not edit by hand.\n`;
writeFileSync(target, `${head}export const bbExpansionResults = ${JSON.stringify(exp, null, 1)};\n\nexport const bbDirectionResults = ${JSON.stringify(dir, null, 1)};\n\nexport const bbSqueezeRegisterHash = ${JSON.stringify(r.registerHash)};\n`);
console.log(`wrote ${target}`);
