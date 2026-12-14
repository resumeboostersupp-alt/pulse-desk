// Writes a models6 results file (src/lib/<name>.ts) from a JSON the models6 Actions job wrote, adding only the run's
// id; never re-scores. node scripts/m6-results-ts.mjs <results.json> <actions run id> <module name> <export name>
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [, , file, runId, mod, exp] = process.argv;
if (!file || !runId || !/^[a-z0-9-]+$/.test(mod ?? "") || !/^[A-Za-z0-9]+$/.test(exp ?? "")) throw new Error("usage: m6-results-ts.mjs <results.json> <run id> <module> <export>");
const r = JSON.parse(readFileSync(file, "utf8"));
const target = fileURLToPath(new URL(`../src/lib/${mod}.ts`, import.meta.url));
writeFileSync(target, `// Written by scripts/m6-results-ts.mjs from the models6 Actions run ${runId} (register ${r.registerId}). Do not edit by hand.\nexport const ${exp} = ${JSON.stringify({ actionsRun: Number(runId), ...r }, null, 1)};\n`);
console.log(`wrote ${target}`);
