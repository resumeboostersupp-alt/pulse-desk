//   node --experimental-strip-types --test src/lib/collector-budget.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { runFailureLabel, splitFailures, stepOfNote, collectorDeadline, COLLECTOR_BETS_RESERVE_MS, HEAVY_STEPS, isGradingStep, noteState, planStep, quarterHour, runState, STEP_FLOOR_MS, stepOrder, timedNote } from "./collector-budget.ts";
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
  // datafound stage A: the first steps lead every run, whichever group goes first.
  const withFirst = ["prices", "grade crowd", "scan", "page answers", "daily check", "plays"];
  assert.deepEqual(stepOrder(withFirst, 0), ["page answers", "daily check", "prices", "scan", "plays", "grade crowd"]);
  assert.deepEqual(stepOrder(withFirst, 1), ["page answers", "daily check", "grade crowd", "prices", "scan", "plays"]);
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

// Bug sweep 3 (2026-12-08): the four steps api.nasdaq.com used to feed said "refused" on every run, so every run was
// stored as failed and /api/health was 503 around the clock; a new failure would have changed nothing.
const NASDAQ_RUN = [
  "via collect route",
  "prices 247 (0.5 s)",
  "cheap growth: sec check: 0 read, 0 with nothing usable; figures stopped: api.nasdaq.com refused this server; accel 2026-12-08 already written (0.1 s)",
  "growth any stopped: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08 (0.0 s)",
  "analyst-insider: api.nasdaq.com refused (403) on 2026-12-08, not asked again until a person clears it (0.0 s)",
  "options flow paused: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08 (0.0 s)",
  "supply shock: 0 searches (0 answered); news.google.com paused since 2026-12-08 (answered 429) (0.1 s)",
].join(" · ");

test("a run failed only by a gated host's standing refusal has no new failure", () => {
  const s = splitFailures(NASDAQ_RUN);
  assert.deepEqual(s.fresh, []);
  assert.deepEqual(s.standing.map((x) => x.step), ["cheap growth", "growth any", "analyst-insider", "options flow"]);
  assert.ok(s.standing.every((x) => x.host === "api.nasdaq.com"));
  assert.match(runFailureLabel(NASDAQ_RUN), /no new failure \(4 steps held by a standing refusal\)/);
});

test("a new failure beside the standing refusals is still a failure", () => {
  const s = splitFailures(`${NASDAQ_RUN} · scan stored 0 of 2488 (41 s) · sec figures failed: connect timeout (3.0 s)`);
  assert.deepEqual(s.fresh.map((x) => x.step), ["scan", "sec figures"]);
  assert.equal(s.standing.length, 4);
  assert.equal(runFailureLabel(`${NASDAQ_RUN} · scan stored 0 of 2488 (41 s)`), ", with a failure in scan");
  assert.equal(runFailureLabel(`${NASDAQ_RUN} · scan stored 0 of 2488 (41 s) · sec figures failed: connect timeout (3.0 s)`), ", with a failure in scan, sec figures");
});

test("a refusal by a host that is not gated, or a real failure in the same note as a gated one, is new", () => {
  // query1.finance.yahoo.com is not on the gated list: its refusal is news.
  assert.deepEqual(splitFailures("scan stopped: query1.finance.yahoo.com refused (429)").fresh.map((x) => x.step), ["scan"]);
  // One part names the gated host, the other failed on its own: the note as a whole is a new failure.
  const mixed = splitFailures("cheap growth: sec check failed: timeout; figures stopped: api.nasdaq.com refused this server");
  assert.equal(mixed.fresh.length, 1);
  assert.equal(mixed.standing.length, 0);
  // A run with nothing failed splits to nothing, and the label falls back to the plain words.
  assert.deepEqual(splitFailures("prices 247 (0.5 s) · scan done today (0.0 s)"), { fresh: [], standing: [] });
  assert.equal(runFailureLabel("prices 247"), ", with a failure (its note names no failing step)");
  assert.equal(stepOfNote("grade squeeze v2 failed: boom"), "grade squeeze v2");
});

test("a step cut short is degraded even when its note says what waits for the next run (bug sweep 3)", () => {
  assert.equal(noteState("warm feeds partial: 1 of 4 due jobs read; 3 wait for the next run (weather live, hazards, rates extra)"), "degraded");
  assert.equal(noteState("db upkeep waits its turn (too little time left in this run)"), "degraded");
  // Routine waits stay ok.
  assert.equal(noteState("props gate waits its turn"), "ok");
  assert.equal(noteState("warm feeds: 6 of 6 due jobs read"), "ok");
  assert.equal(noteState("challenge waits for fund prices of 2026-12-08 (the read is from 2026-12-07)"), "ok");
});

test("the earnings grader's note for a gated host is a standing refusal, not a new failure (bug sweep 3)", () => {
  const s = splitFailures("grade earnings beat stopped: api.nasdaq.com refused and is not asked again until the owner clears it; 2 due and not graded (0.0 s)");
  assert.deepEqual(s.fresh, []);
  assert.deepEqual(s.standing, [{ step: "grade earnings beat", host: "api.nasdaq.com" }]);
});

test("a count of zero failures is not a failure, and a source missed just now with its last figures kept is degraded (2026-12-12)", () => {
  assert.equal(noteState("exploder-forward wrote 2026-12-11: 311 picks of 3116 eligible (3899 read, 0 unknown to the feed, 0 failed) (3.3 s)"), "ok");
  assert.equal(noteState("strategic materials: prices up to date; awards: USAspending.gov could not be read just now; the figures below are the last ones read. (1.0 s)"), "degraded");
  assert.equal(noteState("exploder-forward wrote 2026-12-11: 311 picks (3899 read, 12 failed)"), "failed");
  assert.equal(noteState("the listing could not be read just now and the scan failed"), "failed");
});
