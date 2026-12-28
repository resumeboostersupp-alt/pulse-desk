// weak4 W5: the crowd grader's pacer cool-off is a wait, and health names the grading step "grade crowd".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { noteState, splitFailures } from "../collector-budget.ts";
import { crowdGradeNote, crowdWaitReason } from "./crowd-wait.ts";

test("the 2026-12-24 note: before, a new failure; after, a wait that is no failure", () => {
  const before = "crowd graded 0; stopped: Kalshi did not answer";
  assert.equal(noteState(before), "failed");
  assert.equal(splitFailures(before).fresh.length, 1);
  const after = crowdGradeNote(0, 0, new Error("Upstream cooling off after a refusal"), false);
  assert.equal(after, "crowd graded 0; partial: Kalshi is cooling off after a refusal, the rest wait for the next run");
  assert.equal(noteState(after), "degraded");
  assert.deepEqual(splitFailures(after).fresh, []);
});

test("a full queue and a 429 are waits; any other stop still fails", () => {
  assert.equal(crowdWaitReason(new Error("Upstream queue is full")), "Kalshi's queue was full");
  assert.equal(crowdWaitReason(new Error("Upstream 429")), "Kalshi asked us to wait (429)");
  assert.equal(crowdWaitReason(new Error("Upstream 500")), null);
  assert.equal(crowdWaitReason(new Error("The operation was aborted due to timeout")), null);
  const failed = crowdGradeNote(2, 1, new Error("Upstream 500"), false);
  assert.equal(failed, "crowd graded 2, 1 void; stopped: Kalshi did not answer (Upstream 500)");
  assert.equal(noteState(failed), "failed");
  assert.equal(crowdGradeNote(3, 0, null, false), "crowd graded 3");
  assert.equal(noteState(crowdGradeNote(3, 0, null, true)), "degraded");
});

test("the grader uses this note (ledger.server.ts gradeCrowd)", () => {
  const src = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8");
  assert.match(src, /crowdGradeNote\(done, voided, read\.error, read\.outOfTime\)/);
});

test("props-gate's stop behind the pacer's cool-off is a wait too (the 2026-12-23 20:08Z Watch red)", async () => {
  const { kalshiWaitReason, partialNote } = await import("../kalshi-grade-pace.ts");
  const note = partialNote("props-gate", 0, kalshiWaitReason(new Error("Kalshi is cooling off after a refusal"))!).replace(/^props-gate graded 0; /, "props-gate ");
  assert.equal(note, "props-gate partial: Kalshi is cooling off, the rest wait for the next run");
  assert.equal(noteState(note), "degraded");
  // audit17 already reads the old "failed: Kalshi is cooling off" wording as degraded, so this
  // pins that both readers agree rather than the pre-audit17 "failed".
  assert.equal(noteState("props-gate failed: Kalshi is cooling off after a refusal"), "degraded", "old wording, read after audit17");
  const src = readFileSync(new URL("../props-gate.server.ts", import.meta.url), "utf8");
  // models11: the wait's note goes through gateWaitNote, which keeps these words (models11.test.ts runs it).
  assert.match(src, /const wait = kalshiWaitReason\(error\);[\s\S]{0,240}?if \(wait\) \{[\s\S]{0,200}?return gateWaitNote\(partialNote\("props-gate", 0, wait\)/);
});
