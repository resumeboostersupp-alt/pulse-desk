// sig24's TypeScript tests (the stored long price history, 2026-12-30), run from the scripts/**/*.test.mjs
// part of package.json's "test" script so its long line is not edited by several rounds at once. Each file runs in its own
// node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too) plus scripts/no-real-fetch.mjs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/sig24/trusted.test.ts", "src/lib/sig24/tested-on.test.ts", "src/lib/sig24/history-fills.test.ts", "src/lib/sig24/universe-clean.test.ts", "src/lib/sig24/reread.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));
const guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;

for (const file of SUITE) {
  test(`sig24 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}
