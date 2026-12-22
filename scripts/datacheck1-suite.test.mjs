// datacheck1's TypeScript tests, run from the scripts/**/*.test.mjs part of package.json's "test" script (2026-12-22):
// a one-line package.json entry conflicts with every builder that adds one, so this file runs them instead of a new entry in
// that line (the pipeline4 pattern; src/lib/test-list.test.ts accepts files a SUITE list names). The integrator may
// move SUITE into package.json's second part and delete this file. Each file runs in its own node --test child with the
// same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/datacheck1/pairs.test.ts", "src/lib/datacheck1/feed-readat.test.ts", "src/lib/datacheck1/health-refusal.test.ts", "src/lib/datacheck1/page-answer-why.test.ts", "src/lib/datacheck1/quiet-row.test.ts", "src/lib/datacheck1/standing.test.ts"];

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`datacheck1 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
