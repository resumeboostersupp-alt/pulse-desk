// buys3's TypeScript tests, run from the scripts/**/*.test.mjs part of package.json's "test" script (2026-12-27), so
// package.json stays untouched while other builders change it (the learn6 pattern; src/lib/test-list.test.ts accepts files a
// SUITE list names). Each file runs in its own node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs
// applies to it too), without NODE_TEST_CONTEXT, so a failing file fails here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/buys3/study.test.ts"];

const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`buys3 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
