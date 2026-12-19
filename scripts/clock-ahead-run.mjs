// The time-bomb guard's runner (ops1, 2026-12-19; CI job "clock-ahead"). Runs every part of package.json's "test"
// script with the clock CLOCK_AHEAD_DAYS (default 120) days ahead (scripts/clock-ahead.mjs), each part even when an
// earlier one failed, so one run lists every date-dependent test, not just the first. Exits 1 when any part failed.
//   node scripts/clock-ahead-run.mjs
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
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
    const r = spawnSync(cmd, { shell: true, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 512 * 1024 * 1024 });
    process.stdout.write(r.stdout ?? "");
    if (r.status !== 0) {
      // TAP lines of the failed tests (node --test's default reporter in CI is TAP).
      const names = [...(r.stdout ?? "").matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1]).filter((n) => !/^\/.+\.(?:ts|mjs)$/.test(n));
      failed.push({ part: i + 1, status: r.status, names });
    }
  });
  const lines = failed.length
    ? [`## Time-bomb guard: ${failed.length} of ${list.length} test parts failed with the clock ${env.CLOCK_AHEAD_DAYS} days ahead`, "", ...failed.flatMap((f) => [`- part ${f.part} (exit ${f.status}):`, ...f.names.map((n) => `  - ${n}`)])]
    : [`## Time-bomb guard: all ${list.length} test parts pass with the clock ${env.CLOCK_AHEAD_DAYS} days ahead`];
  console.log(`\n${lines.join("\n")}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  process.exit(failed.length ? 1 : 0);
}
