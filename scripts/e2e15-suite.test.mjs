// e2e15's TypeScript tests (2026-12-28), run from the scripts/**/*.test.mjs part of
// package.json's "test" script so package.json's long line is not edited by several rounds at once. Each file runs in its
// own node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/e2e15/stock-states.test.ts", "src/lib/e2e15/high-reasons.test.ts", "src/lib/e2e15/old-words.test.ts", "src/lib/e2e15/holds.test.ts", "src/lib/e2e15/parser-stores.test.ts"];

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`e2e15 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
