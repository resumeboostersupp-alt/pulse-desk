// buys10's TypeScript tests, run from the scripts/**/*.test.mjs part of package.json's "test" script (2026-12-28):
// package.json is changed by other builders this round, so this file runs them instead (the learn6 pattern;
// src/lib/test-list.test.ts accepts files a SUITE list names). Each file runs in its own node --test child with the same
// NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too), without NODE_TEST_CONTEXT, so a failing file fails here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/buys10/inputs.test.ts", "src/lib/buys10/ready.test.ts", "src/lib/buys10/fails-trial.test.ts", "src/lib/buys10/fails-trial.server.test.ts", "src/lib/buys10/figures-check.server.test.ts"];

const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`buys10 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

test("the registered quality and value run on made-up companies: finds a planted gain, refuses a partial history, is blind to a gain before the filed day, rejects chance", () => {
  const out = mkdtempSync(join(tmpdir(), "buys10-"));
  try {
    const r = spawnSync(process.execPath, ["--max-old-space-size=3000", "--experimental-strip-types", "scripts/buys10.mjs", "proof", out], { cwd: root, encoding: "utf8", env: { ...childEnv, LEARN_SMOKE: "1", PROOF_NULLS: "1" }, maxBuffer: 64 * 1024 * 1024, timeout: 280_000 });
    assert.equal(r.status, 0, `${(r.stdout ?? "").slice(-3000)}\n${(r.stderr ?? "").slice(-2000)}`);
    const got = JSON.parse(readFileSync(join(out, "buys10-proof.json"), "utf8"));
    assert.deepEqual(Object.values(got.holds), Object.values(got.holds).map(() => true));
    assert.match(got.partial[0], /still loading: 120 of 300/);
    assert.equal(got.partial.length, 1, "the registered trigger alone would have let the partial history score");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
