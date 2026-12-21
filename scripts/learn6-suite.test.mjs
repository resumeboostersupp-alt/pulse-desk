// learn6's TypeScript tests, run from the scripts/**/*.test.mjs part of package.json's "test" script (2026-12-21):
// package.json is being changed by other builders this round, so this file runs them instead (the lists1 pattern;
// src/lib/test-list.test.ts accepts files a SUITE list names). Each file runs in its own node --test child with the same
// NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/learn/learn6.test.ts", "src/lib/bets-why.test.ts"];

// learn6 (2026-12-21): node --test marks its children with NODE_TEST_CONTEXT, and a grandchild that inherits it reports
// to the runner instead of exiting non-zero, so a failing file here passed. The child runs without it.
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`learn6 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
