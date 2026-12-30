// cause3's TypeScript tests (2026-12-30: the companies' own papers), run from the scripts/**/*.test.mjs part of
// package.json's "test" script so its long line is not edited by several rounds at once. Each file runs in its own
// node --test child with the same NODE_OPTIONS (so scripts/clock-ahead.mjs applies to it too) plus
// scripts/no-real-fetch.mjs, so no request can leave the machine even if a test forgot its fake network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

export const SUITE = ["src/lib/cause/papers.test.ts", "src/lib/cause/papers.server.test.ts"];

const root = fileURLToPath(new URL("..", import.meta.url));
const guard = fileURLToPath(new URL("./no-real-fetch.mjs", import.meta.url));

// The child must not inherit NODE_TEST_CONTEXT: with it set, a failing child exits 0 and this suite could never fail.
const childEnv = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${JSON.stringify(guard).slice(1, -1)}`.trim() };
delete childEnv.NODE_TEST_CONTEXT;

for (const file of SUITE) {
  test(`cause papers suite: ${file}`, () => {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", file], { cwd: root, encoding: "utf8", env: childEnv, maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
    assert.equal(r.status, 0, `${file} failed:\n${(r.stdout ?? "").slice(-6000)}\n${(r.stderr ?? "").slice(-2000)}`);
  });
}

test("the counts, the lot and the sheet", async () => {
  const { bounds } = await import("./cause3-count.mjs");
  assert.deepEqual(bounds(new Map([["agreement", 1], ["other-events", 2]])), { least: 2, most: 3 });
  assert.deepEqual(bounds(new Map([["earnings", 1], ["other-events", 1]])), { least: 0, most: 1 }, "one paper may be both");
  const { byLot } = await import("./cause3-lot.mjs");
  const all = ["2022-05-04", "2023-05-04", "2024-12-31", "2025-05-05", "2026-12-28"].flatMap((day) => ["AA", "BB", "CC"].map((s) => ({ s, day }))), lot = byLot(all, 2);
  assert.equal(lot.length, 4); assert.ok(lot.every((l) => /^N [A-C]{2} 202[25]-/.test(l)), "closed years and days after the end are out"); assert.deepEqual(byLot([...all].reverse(), 2), lot, "the order given does not matter");
  const { card, lotOf, partOf, readLabels } = await import("./cause3-labels.mjs");
  const pool = lotOf(Array.from({ length: 1000 }, (_, i) => `n${i}`)), learn = partOf(pool, "learn"), aside = partOf(pool, "aside");
  assert.equal(learn.length, 300); assert.equal(aside.length, 300); assert.equal(aside.filter((a) => learn.includes(a)).length, 0); assert.ok(partOf(pool, "twice").every((a) => aside.includes(a)));
  assert.deepEqual(readLabels({ read: { x: ["trial", -1], y: ["other"] } }, ["x", "y"]), [{ a: "x", kind: "trial", way: -1 }, { a: "y", kind: "other", way: 0 }]);
  for (const read of [{ x: ["other"] }, { x: ["nonsense"], y: ["other"] }, { x: ["buyback", 1], y: ["other"] }, { x: ["other"], y: ["other"], z: ["other"] }]) assert.throws(() => readLabels({ read }, ["x", "y"]));
  assert.doesNotMatch(card({ a: "1", items: ["8.01"], rel: true, title: "T", lead: "L", cik: "77", at: "2026-05-04" }), /77|2026-05-04/, "the sheet does not name the company's number or the day");
});
