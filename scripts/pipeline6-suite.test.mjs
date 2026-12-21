// pipeline6's TypeScript tests, run from the scripts/**/*.test.mjs part of package.json's "test" script (2026-12-21), the
// pipeline5 pattern: no package.json line to conflict with other builders. Each file runs in its own node --test child
// with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/pipeline6.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));

for (const file of SUITE) {
  test(`pipeline6 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
