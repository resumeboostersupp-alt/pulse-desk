// ratings5's TypeScript tests, run from the scripts/**/*.test.mjs part of package.json's "test" script (the learn8
// pattern). Each file runs in its own node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies)
// and without NODE_TEST_CONTEXT, so a failing file fails here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/ratings5/edge.test.ts", "src/lib/ratings5/survivor.test.ts", "src/lib/ratings5/results.test.ts"];

const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`ratings5 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
