// models1's TypeScript tests (prediction models audit round 1 of 20, 2026-12-24), run from the scripts/**/*.test.mjs part
// of package.json's "test" script, as sig6-suite.test.mjs does (src/lib/test-list.test.ts accepts files a SUITE list
// names). Each file runs in its own node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/models1/weather-nws.test.ts", "src/lib/models1/models1.test.ts"];

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`models1 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
