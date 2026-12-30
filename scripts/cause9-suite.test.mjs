// cause9's TypeScript tests (2026-12-30), run from the scripts/**/*.test.mjs part of
// package.json's "test" script so its long line is not edited by several rounds at once. Each file runs in its own
// node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too) plus
// scripts/no-real-fetch.mjs, so no request can leave the machine even if a test forgot its fake network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/cause/state.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));
const guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;

for (const file of SUITE) {
  test(`cause9 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

test("the stored run is the registered one, and no state tilts in it", async () => {
  const { readFileSync } = await import("node:fs"), { ID } = await import("./cause9-state.mjs"), S = await import("../src/lib/cause/state.ts");
  const read = (f) => JSON.parse(readFileSync(new URL(`../research/${f}`, import.meta.url), "utf8")), r = read("cause/round9.json"), names = S.STATES.map((s) => s.id);
  assert.equal(r.registerId, ID); assert.ok(read("register.json").entries.some((e) => e.id === ID));
  assert.deepEqual(Object.keys(r.groups.papers.states), names); assert.deepEqual(Object.keys(r.groups.results.states), [...names, ...S.PAIRS.map((p) => p.join("+"))]);
  for (const g of Object.values(r.groups)) for (const c of Object.values(g.states)) { assert.equal(S.wordOf(c, c.q, c.fallQ, c.tiltQ), c.word); assert.doesNotMatch(c.word, /tilts/); }
});
