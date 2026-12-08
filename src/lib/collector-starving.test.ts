// Collector round 2026-12-08: grading is never skipped for want of time, and a heavy step with nothing due is not
// counted as starved. Pure: the planning functions of collector-budget.ts and the run statistics of collector-stats.ts.
//   node --experimental-strip-types --test src/lib/collector-starving.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { GRADE_BEFORE, GRADING_RESERVE_MS, HEAVY_STEPS, isGradingStep, planStep, STEP_FLOOR_MS, stepDeadline, stepOrder } from "./collector-budget.ts";
import { collectorStats } from "./collector-stats.ts";

const T0 = Date.parse("2026-12-08T14:00:18Z");

test("a heavy step that says it has nothing due needs only the ordinary floor; due work keeps its own", () => {
  const end = T0 + 37_000; // run 1243: "plays skipped: out of time (37 s left)" while the ranking was fresh
  assert.equal(planStep("plays", T0, end).run, false, "due work still needs its 40 s");
  assert.equal(planStep("plays", T0, end, { idle: true }).run, true);
  assert.equal(planStep("grade plays", T0, T0 + 27_000, { idle: true }).run, true);
  assert.equal(planStep("plays", T0, T0 + STEP_FLOOR_MS - 1, { idle: true }).run, false, "below the ordinary floor nothing starts");
  assert.equal(HEAVY_STEPS["grade crowd"].floorMs, STEP_FLOOR_MS, "grade crowd keeps to its deadline ticker by ticker, so it needs no floor of its own");
});

test("on collecting-first runs grading comes before the slow reads, and the steps ahead of it keep its reserve back", () => {
  const steps = ["prices", "crowd", "grade crowd", "scan", GRADE_BEFORE, "growth any", "grade plays", "options flow", "plays"];
  const even = stepOrder(steps, 0);
  assert.deepEqual(even, ["prices", "crowd", "scan", "grade crowd", "grade plays", GRADE_BEFORE, "growth any", "options flow", "plays"]);
  assert.deepEqual(stepOrder(steps, 1), ["grade crowd", "grade plays", "prices", "crowd", "scan", GRADE_BEFORE, "growth any", "options flow", "plays"]);
  // The collecting steps keep their own order on both runs.
  for (const order of [even, stepOrder(steps, 1)]) assert.deepEqual(order.filter((s) => !isGradingStep(s)), steps.filter((s) => !isGradingStep(s)));
  const end = T0 + 195_000;
  assert.equal(stepDeadline("scan", even, end), end - GRADING_RESERVE_MS);
  assert.equal(stepDeadline("grade crowd", even, end), end);
  assert.equal(stepDeadline("growth any", even, end), end, "after grading, the whole run's time");
  assert.equal(stepDeadline("prices", stepOrder(steps, 1), end), end, "grading first: nothing to keep back");
});

/** Replays one run: each step takes its time from `took` (0 when absent) and is idle when named in `idle`. */
function replay(order: string[], took: Record<string, number>, idle: Set<string>, deadline: number, reserve = true) {
  let now = T0;
  const skipped: string[] = [];
  for (const name of order) {
    const until = reserve ? stepDeadline(name, order, deadline) : deadline;
    let plan = planStep(name, now, until);
    if (!plan.run && reserve && HEAVY_STEPS[name] && idle.has(name) && planStep(name, now, until, { idle: true }).run) continue;
    if (!plan.run) {
      skipped.push(name);
      continue;
    }
    now += took[name] ?? 0;
    void plan;
  }
  return skipped;
}

test("run 1243 replayed: the old plan skipped plays and grade plays with nothing due; the new one skips nothing", () => {
  // Step times from the live run note of 2026-12-08 14:03 (db-audit), in the step order runCollector lists them; the
  // small steps between are folded into catalysts so "plays" is reached with 37 s left, as it was.
  const steps = ["prices", "crowd", "grade crowd", "scan", GRADE_BEFORE, "news sources", "sec history facts", "growth any", "analyst insider", "catalysts", "options flow", "spikes", "plays", "grade plays", "grade cheap", "grade picks", "page answers"];
  const took: Record<string, number> = { crowd: 33_000, [GRADE_BEFORE]: 26_000, "news sources": 3_400, "sec history facts": 4_100, "growth any": 31_000, "analyst insider": 16_000, catalysts: 13_500, "options flow": 31_000, "page answers": 9_000 };
  const idle = new Set(["spikes", "plays", "grade plays"]);
  const deadline = T0 + 195_000;
  // Before: the even-run order put every grading step last, and heavy floors applied whatever was due.
  const oldOrder = [...steps.filter((s) => !isGradingStep(s)), ...steps.filter(isGradingStep)];
  const before = replay(oldOrder, took, idle, deadline, false);
  assert.ok(before.includes("plays") && before.includes("grade plays"), before.join(", "));
  const after = replay(stepOrder(steps, 0), took, idle, deadline);
  assert.deepEqual(after, []);
});

test("a long collecting-first run still grades: grading's reserve is kept from the steps ahead of it", () => {
  const steps = ["prices", "crowd", "scan", "grade crowd", "grade cheap", "grade picks", GRADE_BEFORE, "growth any"];
  // After the close: crowd 77 s and the scan to its 90 s ceiling, the worst seen in a week.
  const took = { crowd: 77_000, scan: 90_000, "grade crowd": 10_000, [GRADE_BEFORE]: 23_000 };
  const deadline = T0 + 195_000;
  const skipped = replay(stepOrder(steps, 0), took, new Set(), deadline);
  assert.deepEqual(skipped.filter(isGradingStep), []);
});

test("collectorStats names what failed each failed run and counts grading skipped for want of time", () => {
  const rows = [
    { ms: 100_000, ok: false, note: "via schedule · prices 247 (0.4 s) · entries 0 (2.1 s) · grade btc skipped: out of time (3.0 s left)" },
    { ms: 90_000, ok: false, note: "via schedule · entries 0 (1.0 s) · scan stored 0 of 2488 (40 s)" },
    { ms: 80_000, ok: true, note: "via schedule · news sources: ftc-press answered 404 (3.4 s) · plays skipped: out of time (37 s left)" },
    { ms: 0, ok: true, note: "started" },
  ];
  const s = collectorStats(rows);
  assert.equal(s.runs, 3);
  assert.equal(s.failed, 2);
  assert.equal(s.starved, 2);
  assert.equal(s.gradingSkipped, 1);
  assert.deepEqual(s.failedBy.map((f) => [f.step, f.times]), [["entries", 2], ["scan stored", 1]]);
  assert.equal(s.failedBy[0].last, "entries 0");
});
