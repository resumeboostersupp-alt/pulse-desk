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
/** The parts of the test script, split on its top-level "&&" (the script has no quotes holding one). */
export const parts = (s) => s.split(/\s+&&\s+/).map((p) => p.trim()).filter(Boolean);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = { ...process.env, CLOCK_AHEAD_DAYS: process.env.CLOCK_AHEAD_DAYS || "120", NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${shim}`.trim() };
  const failed = [];
  const list = parts(script);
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
      failed.push({ part: i + 1, status: r.status, names });
    }
  });
  const lines = failed.length
    ? [`## Time-bomb guard: ${failed.length} of ${list.length} test parts failed with the clock ${env.CLOCK_AHEAD_DAYS} days ahead`, "", ...failed.flatMap((f) => [`- part ${f.part} (exit ${f.status}):`, ...f.names.map((n) => `  - ${n}`)])]
    : [`## Time-bomb guard: all ${list.length} test parts pass with the clock ${env.CLOCK_AHEAD_DAYS} days ahead`];
  console.log(`\n${lines.join("\n")}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  // exitCode, not exit(): exit() can cut off output still being written to the log.
  process.exitCode = failed.length ? 1 : 0;
}
