// One shard of the test script (cicd3, 2026-12-20). CI ran package.json's whole "test" script in one job (21.7 min of
// a 24-min job, run 49 of ci.yml on main 2026-12-20) and then again with the clock ahead; split into TEST_SHARDS
// parallel jobs, each runs every part of the script with node's own --test-shard=<i>/<n> (node assigns each test file
// to exactly one shard), so the same files run, in the same way, in a quarter of the wall time.
//   node scripts/test-shard.mjs <i> <n>          (CI's ci-tests job; exits 1 when any part failed)
// scripts/clock-ahead-run.mjs applies the same shard when TEST_SHARD="<i>/<n>" is set.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The parts of the test script, split on its top-level "&&" (the script has no quotes holding one). */
export const parts = (s) => s.split(/\s+&&\s+/).map((p) => p.trim()).filter(Boolean);

/** A "<i>/<n>" shard, checked: 1 <= i <= n <= 16; null for none or a malformed one. */
export function parseShard(v) {
  const m = /^(\d+)\/(\d+)$/.exec(String(v ?? "").trim());
  if (!m) return null;
  const i = Number(m[1]);
  const n = Number(m[2]);
  return i >= 1 && n >= 1 && i <= n && n <= 16 ? { i, n } : null;
}

/** One part of the script with node's --test-shard added right after its --test flag; unchanged when there is none. */
export function shardCommand(cmd, shard) {
  if (!shard) return cmd;
  let done = false;
  const out = cmd.replace(/(^|\s)--test(?=\s|$)/, (m, pre) => {
    done = true;
    return `${pre}--test --test-shard=${shard.i}/${shard.n}`;
  });
  if (!done) throw new Error(`a test part has no --test flag to shard: ${cmd.slice(0, 80)}`);
  return out;
}

export const testScript = () => JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts.test;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const shard = parseShard(`${process.argv[2]}/${process.argv[3]}`);
  if (!shard) {
    console.error("usage: node scripts/test-shard.mjs <i> <n>");
    process.exit(2);
  }
  const list = parts(testScript());
  let failed = 0;
  list.forEach((p, k) => {
    const cmd = shardCommand(p, shard);
    console.log(`\n=== shard ${shard.i}/${shard.n}, part ${k + 1} of ${list.length}: ${cmd.slice(0, 140)}${cmd.length > 140 ? " …" : ""}`);
    // Every part runs even when an earlier one failed, so one run names every failing test.
    const r = spawnSync(cmd, { shell: true, stdio: "inherit" });
    if (r.status !== 0) failed += 1;
  });
  console.log(`\nshard ${shard.i}/${shard.n}: ${failed ? `${failed} of ${list.length} parts failed` : `all ${list.length} parts passed`}`);
  process.exitCode = failed ? 1 : 0;
}
