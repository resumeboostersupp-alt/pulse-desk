// e2e3's TypeScript tests (data and formulas end to end, round 3 of 40, 2026-12-25), run from the scripts/**/*.test.mjs
// part of package.json's "test" script so package.json's long line is not edited by several rounds at once. Each file
// runs in its own node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/e2e3/board-cut.test.ts", "src/lib/e2e3/best-grade.test.ts", "src/lib/e2e3/coin-day.test.ts", "src/lib/e2e3/board-day.test.ts", "src/lib/e2e3/options.test.ts"];

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`e2e3 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
