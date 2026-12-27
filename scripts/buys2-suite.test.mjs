// buys2's TypeScript tests, run from the scripts/**/*.test.mjs part of package.json's "test" script (2026-12-27):
// package.json is changed by other builders this round, so this file runs them instead (the learn6 pattern;
// src/lib/test-list.test.ts accepts files a SUITE list names). Each file runs in its own node --test child with the same
// NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too), without NODE_TEST_CONTEXT, so a failing file fails here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/learn/buys2.test.ts", "src/lib/filings/history.test.ts"];

const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`buys2 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

test("store reads start only in minutes 0 to 8 of each half hour", async () => {
  const { waitMs } = await import("./buys2-fetch.mjs");
  const at = (s) => waitMs(Date.parse(`2026-12-27T${s}Z`));
  assert.equal(at("20:00:00"), 0);
  assert.equal(at("20:38:59"), 0);
  assert.equal(at("20:09:00"), 21 * 60_000 + 1_000);
  assert.equal(at("20:59:59"), 2_000);
});
