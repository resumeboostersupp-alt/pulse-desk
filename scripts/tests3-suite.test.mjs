// tests3's TypeScript tests (the audit of all tests, round 3 of 10: the right answer key, 2026-12-31), run from the
// scripts/**/*.test.mjs part of package.json's "test" script, each file in its own child, as tests2-suite.test.mjs does.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/tests3/open-counts.test.ts", "src/lib/tests3/round3c.test.ts", "src/lib/tests3/round3d.test.ts", "src/lib/tests3/round3e.test.ts", "src/lib/tests3/round3f.test.ts", "src/lib/tests3/steady-fit.test.ts", "src/lib/tests3/traded.test.ts"];
const root = fileURLToPath(new URL("..", import.meta.url));
const guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));
// With NODE_TEST_CONTEXT set a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;

for (const file of SUITE) {
  test(`tests3 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
