// pipeline4's TypeScript tests, run from the scripts/**/*.test.mjs part of package.json's "test" script (2026-12-20):
// package.json was being changed by two other builders at the time, so this file runs them instead of a new entry in
// that line. The integrator may move SUITE into package.json's second part and delete this file. Each file runs in its
// own node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/guards/guards.test.ts", "src/lib/reconcile/reconcile.test.ts", "src/lib/freshness/freshness.test.ts", "src/lib/display-spec.test.ts", "src/lib/lineage.test.ts"];

// learn6 (2026-12-21): node --test marks its children with NODE_TEST_CONTEXT, and a grandchild that inherits it reports
// to the runner instead of exiting non-zero, so a failing file here passed. The child runs without it.
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`pipeline4 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
