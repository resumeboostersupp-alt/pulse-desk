// cause5's TypeScript tests (2026-12-30), run from the scripts/**/*.test.mjs part of
// package.json's "test" script so its long line is not edited by several rounds at once. Each file runs in its own
// node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too) plus
// scripts/no-real-fetch.mjs, so no request can leave the machine even if a test forgot its fake network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/cause/content.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));
const guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;

for (const file of SUITE) {
  test(`cause5 suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

test("the stored run is the registered one: its words follow from its figures, and nothing was left from the next open", async () => {
  const { readFileSync } = await import("node:fs"), { ID } = await import("./cause5-content.mjs"), J = await import("../src/lib/cause/content-judge.ts");
  const read = (f) => JSON.parse(readFileSync(new URL(`../research/${f}`, import.meta.url), "utf8")), r = read("cause/round5.json"), e = read("register.json").entries.find((x) => x.id === ID);
  assert.equal(r.registerId, ID); assert.ok(e); assert.deepEqual(Object.keys(r.features), J.NAMES); assert.deepEqual(r.lines, { ...J.LINES }); assert.equal(e.pairs.split(";").length, J.PAIRS.length);
  for (const f of Object.values(r.features)) { assert.equal(J.apartWord(f.big), f.big.word); assert.equal(J.dayWord(f.day), f.day.word); for (const x of f.left) { assert.equal(J.leftWord(x), x.word); assert.notEqual(x.word, "something was left"); } }
});
