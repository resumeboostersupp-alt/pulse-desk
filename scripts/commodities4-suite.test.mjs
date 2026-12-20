// commodities4's TypeScript tests, run from the scripts/**/*.test.mjs part of package.json's "test" script (2026-12-20):
// a one-line package.json entry conflicts with every builder that adds one, so this file runs them instead of a new entry in
// that line (the pipeline4 pattern; src/lib/test-list.test.ts accepts files a SUITE list names). The integrator may
// move SUITE into package.json's second part and delete this file. Each file runs in its own node --test child with the
// same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/commodities4.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`commodities4 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
