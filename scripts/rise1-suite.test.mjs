// rise1's TypeScript tests (2026-12-30), run from the scripts/**/*.test.mjs part of
// package.json's "test" script so its long line is not edited by several rounds at once. Each file runs in its own
// node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too) plus
// scripts/no-real-fetch.mjs, so no request can leave the machine even if a test forgot its fake network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/rise/newest.test.ts", "src/lib/rise/before.test.ts", "src/lib/rise/themes.test.ts", "src/lib/rise/papers-kinds.test.ts", "src/lib/rise/movers.test.ts", "src/lib/rise/papers.test.ts", "src/lib/rise/beside.test.ts", "src/lib/rise/causes.test.ts", "src/lib/rise/bars.test.ts", "src/lib/rise/rises.test.ts", "src/lib/rise/held.server.test.ts", "src/lib/rise/holders.test.ts", "src/lib/rise/like.test.ts", "src/lib/rise/events.test.ts", "src/lib/rise/gone-test.test.ts", "src/lib/rise/after.test.ts", "src/lib/rise/kinds.test.ts", "src/lib/rise/early.test.ts", "src/lib/rise/waves.test.ts", "src/lib/rise/crashes.test.ts", "src/lib/rise/in-falls.test.ts", "src/lib/rise/accounts.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));
const guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;

for (const file of SUITE) {
  test(`rise1 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
