//   node --experimental-strip-types --test src/lib/collector-budget.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { collectorDeadline, COLLECTOR_BETS_RESERVE_MS, HEAVY_STEPS, isGradingStep, noteState, planStep, quarterHour, runState, STEP_FLOOR_MS, stepOrder, timedNote } from "./collector-budget.ts";
import { TICK_MS, FUNCTION_MAX_MS } from "./function-limits.ts";

const T0 = Date.parse("2026-12-05T21:30:00Z");

test("C1: the collector's share ends before the host's limit, leaving the exchanges their reserve", () => {
  const end = collectorDeadline(T0);
  assert.equal(end, T0 + TICK_MS - COLLECTOR_BETS_RESERVE_MS);
  assert.ok(end - T0 < FUNCTION_MAX_MS);
  assert.equal(collectorDeadline(T0, 10 ** 9), T0, "a reserve larger than the tick leaves nothing, never a past deadline");
});

test("C1: a step does not start without its floor left, and a heavy step keeps to its own ceiling", () => {
  const end = T0 + 60_000;
  assert.deepEqual(planStep("prices", T0, end), { run: true, until: end });
  assert.deepEqual(planStep("scan", T0, end), { run: true, until: end }, "a ceiling never reaches past the run's deadline");
  const long = T0 + 200_000;
  assert.deepEqual(planStep("scan", T0, long), { run: true, until: T0 + HEAVY_STEPS.scan.ceilingMs });
  const late = planStep("scan", end - 30_000, end);
  assert.equal(late.run, false);
  assert.equal(!late.run && late.note, "scan skipped: out of time (30 s left)");
  const gone = planStep("grade btc", end + 5_000, end);
  assert.equal(!gone.run && gone.note, "grade btc skipped: out of time (0.0 s left)");
  assert.equal(planStep("grade btc", end - STEP_FLOOR_MS, end).run, true);
  assert.equal(planStep("x", T0, NaN).run, false, "no deadline means no time, never a run without one");
});

test("C1: grading steps lead on every other run; the collecting steps keep their own order", () => {
  const steps = ["prices", "scan", "spikes", "grade crowd", "settle weather forward", "plays", "grade plays"] as const;
  assert.deepEqual(stepOrder(steps, 0), ["prices", "scan", "spikes", "plays", "grade crowd", "settle weather forward", "grade plays"]);
  assert.deepEqual(stepOrder(steps, 1), ["grade crowd", "settle weather forward", "grade plays", "prices", "scan", "spikes", "plays"]);
  assert.equal(quarterHour(T0) + 1, quarterHour(T0 + 15 * 60_000));
  assert.ok(isGradingStep("grade exams") && isGradingStep("settle weather forward") && !isGradingStep("props gate"));
});

test("timedNote adds the step's time and never prints NaN", () => {
  assert.equal(timedNote("scan stored 2410 of 2488", 41_200), "scan stored 2410 of 2488 (41 s)");
  assert.equal(timedNote("prices 12", 830), "prices 12 (0.8 s)");
  assert.equal(timedNote("prices 12", NaN), "prices 12");
});

test("H3: a note that says the step did not do its work is a failure, a stop for want of time or a source is degraded", () => {
  const failed = ["scan stored 0 of 2488", "spikes: the volume lookups failed", "plays grading skipped: prices did not load", "short interest stopped: FINRA answered 403", "options: cdn.cboe.com refused on 2026-12-01, not asked again", "entries 0", "props book failed: timeout"];
  for (const n of failed) assert.equal(noteState(n), "failed", n);
  const degraded = ["plays skipped: only 812 stocks loaded", "grade crowd skipped: out of time (4.0 s left)", "halts: www.nasdaqtrader.com paused since 2026-12-01T10:00 (answered 403); not asked again until the pause is cleared by hand"];
  for (const n of degraded) assert.equal(noteState(n), "degraded", n);
  const fine = ["scan stored 2410 of 2488", "entries wait for the close", "entries done for this session", "crowd graded 0", "props gate waits its turn", "spikes up to date", "scan done today", "via pinger", "entries 1830"];
  // A blank close at the source skips the coins (degraded), never a failed load.
  assert.equal(noteState("entries 0; 51 coins skipped, the price source has no close for 2026-12-05"), "degraded");
  for (const n of fine) assert.equal(noteState(n), "ok", n);
  assert.equal(runState(fine, false), "ok");
  assert.equal(runState([...fine, degraded[0]], false), "degraded");
  assert.equal(runState([...fine, degraded[0], failed[0]], false), "failed");
  assert.equal(runState(fine, true), "failed");
});
