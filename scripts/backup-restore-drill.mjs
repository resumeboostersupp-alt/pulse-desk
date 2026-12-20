// The monthly backup restore drill (cicd3 drill (d)). Run by .github/workflows/backup-restore-drill.yml after it has
// downloaded and decrypted the newest weekly backup into <dir> (list.json and one <table>.ndjson.gz per table):
//   DRILL_DATABASE_URL=postgres://postgres@localhost:5432/postgres node scripts/backup-restore-drill.mjs <dir> <backup time ISO> <backup run url>
// 1. refuses any database but the runner's own (isThrowawayUrl): never the live one;
// 2. builds the schema from migrations/ in that empty database (scripts/migrate.mjs with MIGRATE=1);
// 3. loads every exported table and counts what landed; 4. writes the verdict to the run summary, exits 1 on a failure
// (a red monthly run is "latest failed" to the upkeep, which opens one issue assigned to the owner).
// Prints counts only: the repository and its logs are public.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { drillMarkdown, drillVerdict, isThrowawayUrl, restoreTable } from "./backup-drill-lib.mjs";

const [dir, backupAt = "", runUrl = ""] = process.argv.slice(2);
const url = process.env.DRILL_DATABASE_URL;
if (!dir || !isThrowawayUrl(url)) {
  console.error("usage: DRILL_DATABASE_URL=<the runner's own postgres> node scripts/backup-restore-drill.mjs <dir> <backup time> <run url>; any other host is refused.");
  process.exit(2);
}
const list = existsSync(join(dir, "list.json")) ? JSON.parse(readFileSync(join(dir, "list.json"), "utf8")) : null;

const mig = spawnSync(process.execPath, [fileURLToPath(new URL("./migrate.mjs", import.meta.url))], { env: { PATH: process.env.PATH, HOME: process.env.HOME, DATABASE_URL: url, MIGRATE: "1" }, encoding: "utf8" });
const applied = (mig.stdout.match(/\[migrate\] applied /g) ?? []).length;
console.log(`schema: ${applied} migrations applied (exit ${mig.status})`);
if (mig.status !== 0) {
  console.error(mig.stderr.slice(-2000));
  const md = `# Backup restore drill: FAILED\n\nThe schema could not be built from migrations/ in the throwaway database (exit ${mig.status}); see the step's log.\n`;
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
const query = (text, params) => client.query(text, params);
const got = {};
for (const t of Array.isArray(list?.tables) ? list.tables : []) {
  const file = join(dir, `${t.table}.ndjson.gz`);
  if (!existsSync(file)) continue;
  const started = Date.now();
  try {
    const r = await restoreTable(query, t.table, file);
    const { rows } = await query(`select count(*)::int as n from "${t.table.replace(/[^a-z0-9_]/g, "")}"`);
    got[t.table] = { lines: r.lines, restored: rows[0].n, unknown: r.unknown };
  } catch (e) {
    got[t.table] = { lines: null, restored: null, unknown: [], error: e instanceof Error ? e.message.slice(0, 200) : "unknown" };
  }
  console.log(`${t.table}: ${got[t.table].restored ?? "?"} of ${got[t.table].lines ?? "?"} rows restored in ${((Date.now() - started) / 1000).toFixed(1)} s${got[t.table].error ? ` (${got[t.table].error})` : ""}`);
}
await client.end();

const v = drillVerdict(list, got, backupAt, Date.now());
const md = drillMarkdown(v, runUrl || "unknown run");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
process.exitCode = v.ok ? 0 : 1;
