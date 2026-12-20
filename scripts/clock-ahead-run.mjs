// The time-bomb guard's runner (ops1, 2026-12-19; CI job "clock-ahead"). Runs every part of package.json's "test"
// script with the clock CLOCK_AHEAD_DAYS (default 120) days ahead (scripts/clock-ahead.mjs), each part even when an
// earlier one failed, so one run lists every date-dependent test, not just the first. Exits 1 when any part failed.
//   node scripts/clock-ahead-run.mjs
import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, mkdtempSync, openSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const shim = fileURLToPath(new URL("./clock-ahead.mjs", import.meta.url));
const script = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts.test;
/**
 * Maintenance reminders, not time bombs: tests that fail on purpose when a hand-kept table needs re-reading. The guard
 * lists them (with the real date they will fail CI) and does not fail on them; anything else that fails, fails it.
 * Each is also in docs/OWNER-RUNBOOK.md, "Hand-kept tables".
 */
export const REMINDERS = {
  "the BLS hand table covers the next 60 days for CPI, jobs and PPI (extend it from BLS's schedule when this fails)": "src/lib/catalysts.ts BLS_TABLE: jobs ends 2027-05-07 (CPI 2027-05-12, PPI 2027-05-13): CI fails from 2027-03-09 until it is extended from BLS's published schedule; /api/health shows hand:bls amber from 45 days and red from 14 days before (src/lib/hand-tables.ts)",
  "the network table was checked within the last 60 days (re-read it before it goes stale)": "src/lib/coin-catalysts.ts TABLE_CHECKED 2026-12-06: CI fails from 2027-02-05 until the network upgrade table is re-read; /api/health shows hand:network amber from 45 days and red from 14 days before (src/lib/hand-tables.ts)",
};

// The parts of the test script, and one shard of each (cicd3: CI runs the guard in parallel shards, TEST_SHARD="i/n").
import { parseShard, parts, balancedCommand, readTimings, lanes, quietFile } from "./test-shard.mjs";
export { parts };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = { ...process.env, CLOCK_AHEAD_DAYS: process.env.CLOCK_AHEAD_DAYS || "120", NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${shim}`.trim() };
  const failed = [];
  const reminders = new Set();
  const shard = parseShard(process.env.TEST_SHARD);
  if (process.env.TEST_SHARD && !shard) throw new Error(`TEST_SHARD must be "<i>/<n>", not ${process.env.TEST_SHARD}`);
  // cicd4: the same time-balanced plan and file concurrency as ci-tests (scripts/test-shard.mjs); a part with no file
  // in this shard is left out.
  const timings = process.env.TEST_SHARD_PLAN === "node" ? null : readTimings();
  const list = parts(script)
    .map((p) => balancedCommand(p, shard, timings))
    .filter((c) => c != null)
    .flatMap((c) => lanes(c, process.env.TEST_CONCURRENCY, quietFile));
  list.forEach((cmd, i) => {
    console.log(`\n=== part ${i + 1} of ${list.length} (clock ${env.CLOCK_AHEAD_DAYS} days ahead): ${cmd.slice(0, 120)}${cmd.length > 120 ? " …" : ""}`);
    // Each part's output goes to a file (a test run's output is too big to hold in memory), then to the log.
    const out = join(mkdtempSync(join(tmpdir(), "clock-ahead-")), "out.txt");
    const fd = openSync(out, "w");
    const r = spawnSync(cmd, { shell: true, env, stdio: ["ignore", fd, "inherit"] });
    closeSync(fd);
    const text = readFileSync(out, "utf8");
    // The log gets each failed test's block (its "not ok" line and the 30 lines after) and the part's closing counts.
    const all = text.split("\n");
    const keep = new Set();
    all.forEach((l, j) => {
      if (/^\s*(?:not ok \d+ - |✖ )/.test(l)) for (let k = j; k < Math.min(all.length, j + 31); k++) keep.add(k);
    });
    for (let k = Math.max(0, all.length - 12); k < all.length; k++) keep.add(k);
    console.log([...keep].sort((x, y) => x - y).map((k) => all[k]).join("\n"));
    if (r.status !== 0) {
      // TAP ("not ok N - name", node 22 in CI) or spec ("✖ name (12ms)", newer node); file-level lines left out.
      const names = [...new Set([...text.matchAll(/^\s*not ok \d+ - (.+)$/gm), ...text.matchAll(/^\s*✖ (.+?) \([\d.]+m?s\)$/gm)].map((m) => m[1].trim()))].filter((n) => !/\.(?:ts|mjs)$/.test(n));
      const real = names.filter((n) => !(n in REMINDERS));
      for (const n of names) if (n in REMINDERS) reminders.add(n);
      // A part that failed with no test named (a crash, a load error) is a failure too.
      if (real.length || !names.length) failed.push({ part: i + 1, status: r.status, names: real });
    }
  });
  const lines = failed.length
    ? [`## Time-bomb guard${shard ? ` (shard ${shard.i}/${shard.n})` : ""}: ${failed.length} of ${list.length} test parts failed with the clock ${env.CLOCK_AHEAD_DAYS} days ahead`, "", ...failed.flatMap((f) => [`- part ${f.part} (exit ${f.status}):`, ...f.names.map((n) => `  - ${n}`)])]
    : [`## Time-bomb guard${shard ? ` (shard ${shard.i}/${shard.n})` : ""}: all ${list.length} test parts pass with the clock ${env.CLOCK_AHEAD_DAYS} days ahead`];
  if (reminders.size) lines.push("", "Hand-kept tables due for re-reading within the shifted window (not failures):", ...[...reminders].map((n) => `- ${REMINDERS[n]}`));
  console.log(`\n${lines.join("\n")}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  // exitCode, not exit(): exit() can cut off output still being written to the log.
  process.exitCode = failed.length ? 1 : 0;
}
