// tests2's TypeScript tests (the audit of all tests, round 2 of 10: only what was known, 2026-12-29), run from the
// scripts/**/*.test.mjs part of package.json's "test" script, each file in its own child with the same NODE_OPTIONS plus
// scripts/no-real-fetch.mjs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/tests2/earnings-weeks.test.ts", "src/lib/tests2/future-bars.test.ts", "src/lib/tests2/known.test.ts", "src/lib/tests2/price-basis.test.ts", "src/lib/tests2/rows.test.ts", "src/lib/tests2/strict-next.test.ts", "src/lib/tests2/strict-on-time.test.ts", "src/lib/tests2/swing-on-time.test.ts", "src/lib/tests2/under10-traded.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));
const guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;

for (const file of SUITE) {
  test(`tests2 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
