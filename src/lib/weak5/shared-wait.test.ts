// weak5 W5: one shared grading wait for the Kalshi graders (kalshi-grade-pace.ts). Pure: fake readers, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { kalshiWaitReason, partialNote, readSettlements, resetSharedGradeWait, SHARED_WAIT_MS, sharedGradeWait } from "../kalshi-grade-pace.ts";

const T0 = 1_000_000_000_000;
const full = async () => {
  throw new Error("Kalshi queue is full");
};

test("before (no shared wait): each of three graders meets the full queue on its own; after: only the first asks", async () => {
  resetSharedGradeWait();
  let asks = 0;
  const get = async (p: string) => (asks++, full());
  // Before: no grader names itself, so nothing is shared (the old call shape).
  for (let i = 0; i < 3; i++) await readSettlements(get, ["A", "B"], Infinity, () => T0);
  assert.equal(asks, 3);
  assert.equal(sharedGradeWait(T0), null);
  // After: the first grader meets it and notes it; the next two ask nothing and say whose wait they follow.
  asks = 0;
  const first = await readSettlements(get, ["A"], Infinity, () => T0, { step: "grade crowd", follow: true });
  const second = await readSettlements(get, ["B"], Infinity, () => T0 + 5_000, { step: "grade props book", follow: true });
  const third = await readSettlements(get, ["C"], Infinity, () => T0 + 9_000, { step: "grade props agree", follow: true });
  assert.equal(asks, 1);
  assert.equal(first.requests, 1);
  assert.equal(second.requests + third.requests, 0);
  assert.equal(kalshiWaitReason(first.error), "Kalshi's queue was full");
  assert.equal(kalshiWaitReason(second.error), "Kalshi's queue was full, met by grade crowd this run");
  assert.equal(partialNote("props agree", 0, kalshiWaitReason(third.error)!), "props agree graded 0; partial: Kalshi's queue was full, met by grade crowd this run, the rest wait for the next run");
  resetSharedGradeWait();
});

test("the shared wait lasts one run (270 s), keeps the first cause, and a 429 or cool-off is shared in the same words", async () => {
  resetSharedGradeWait();
  const r429 = async () => {
    throw new Error("Upstream 429");
  };
  await readSettlements(r429, ["A"], Infinity, () => T0, { step: "grade crowd", follow: true });
  assert.deepEqual(sharedGradeWait(T0 + 1), { at: T0, reason: "Kalshi asked us to wait (429)", step: "grade crowd" });
  assert.equal(sharedGradeWait(T0 + SHARED_WAIT_MS), null, "the next run asks again");
  let asked = 0;
  const ok = async () => (asked++, { markets: [{ ticker: "A", result: "yes" }] });
  const later = await readSettlements(ok, ["A"], Infinity, () => T0 + SHARED_WAIT_MS, { step: "grade props agree", follow: true });
  assert.equal(asked, 1);
  assert.equal(later.markets.get("A")?.result, "yes");
  const followed = await readSettlements(ok, ["A"], Infinity, () => T0 + 100, { step: "grade props agree", follow: true });
  assert.equal(kalshiWaitReason(followed.error), "Kalshi asked us to wait (429), met by grade crowd this run");
  resetSharedGradeWait();
});

test("a fault is not a wait: not shared, and the next grader asks", async () => {
  resetSharedGradeWait();
  const bad = async () => {
    throw new Error("Kalshi 503");
  };
  const r = await readSettlements(bad, ["A"], Infinity, () => T0, { step: "grade crowd", follow: true });
  assert.equal(kalshiWaitReason(r.error), null);
  assert.equal(sharedGradeWait(T0 + 1), null);
});

test("a test's fake reader (follow false) neither sets nor follows the shared wait; nothing due asks nothing", async () => {
  resetSharedGradeWait();
  await readSettlements(full, ["A"], Infinity, () => T0, { step: "grade props book", follow: false });
  assert.equal(sharedGradeWait(T0 + 1), null);
  await readSettlements(full, ["A"], Infinity, () => T0, { step: "grade crowd", follow: true });
  let asked = 0;
  await readSettlements(async () => (asked++, { markets: [] }), ["A"], Infinity, () => T0 + 1, { step: "grade props agree", follow: false });
  assert.equal(asked, 1, "a fake reader is not held back");
  const none = await readSettlements(full, [], Infinity, () => T0 + 2, { step: "grade props agree", follow: true });
  assert.equal(none.error, null, "with nothing due there is no wait to report");
  resetSharedGradeWait();
});

test("the two props graders pass their step and follow only on the real reader", () => {
  for (const [f, step] of [["src/lib/props-agree.server.ts", "grade props agree"], ["src/lib/props-book-line.server.ts", "grade props book"]]) {
    const src = readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
    assert.ok(src.includes(`{ step: "${step}", follow: !deps.kalshi }`), f);
  }
});
