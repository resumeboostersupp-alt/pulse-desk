// The collector's lane plan (backend plan phase 1): every step has one lane, every host one owner lane, the exchanges
// one lane only, and no grading step can be starved in any lane. No network, no database.
//
//   node --experimental-strip-types --test src/lib/jobs/lanes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COLLECTOR_BETS_RESERVE_MS, isGradingStep, STEP_FLOOR_MS } from "../collector-budget.ts";
import {
  backoffWindows,
  BETS_STEP,
  EXCHANGE_HOSTS,
  GRADE_MAX_MS,
  hostOwner,
  hostsOf,
  laneReach,
  laneStepDeadline,
  laneSteps,
  LANE_MS,
  LANES,
  laneWindowOpen,
  replayLane,
  shadowGradeCompare,
  SHARED_HOSTS,
  STEP_PLAN,
  windowSlot,
} from "./lanes.ts";

/** The step names of collectorSteps() in ledger.server.ts, in the collector's own order, read from the source. */
function collectorStepNames(): string[] {
  const src = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("export function collectorSteps("), src.indexOf("  // Idle checks for the heavy steps"));
  return [...body.matchAll(/^ {4}(?:"([^"]+)"|([a-z][a-z0-9]*)):/gm)].map((m) => m[1] ?? m[2]);
}

const ORDER = collectorStepNames();

test("the step map is complete: every collector step and the exchanges' run has exactly one lane", () => {
  assert.ok(ORDER.length >= 117, `read ${ORDER.length} steps from ledger.server.ts`);
  assert.equal(new Set(ORDER).size, ORDER.length, "step names are unique");
  const planned = Object.keys(STEP_PLAN);
  assert.deepEqual(ORDER.filter((s) => !STEP_PLAN[s]), [], "steps with no lane");
  assert.deepEqual(planned.filter((s) => s !== BETS_STEP && !ORDER.includes(s)), [], "lane entries for steps that no longer exist");
  assert.equal(STEP_PLAN[BETS_STEP]?.lane, "bets");
  const all = LANES.flatMap((l) => laneSteps(l, ORDER));
  assert.equal(all.length, ORDER.length + 1, "each step in one lane's order, once");
  assert.equal(new Set(all).size, all.length);
  for (const lane of LANES) assert.ok(laneSteps(lane, ORDER).length > 0, `${lane} has steps`);
});

test("each outside host has exactly one owner lane; every host two lanes reach is named in SHARED_HOSTS with its lanes", () => {
  const reach = laneReach();
  const multi = [...reach].filter(([, lanes]) => lanes.size > 1).map(([h]) => h).sort();
  assert.deepEqual(multi, Object.keys(SHARED_HOSTS).sort(), "a new shared host must be named in SHARED_HOSTS (or the step moved to the owner's lane)");
  for (const [host, s] of Object.entries(SHARED_HOSTS)) {
    assert.deepEqual([...reach.get(host)!].sort(), [...s.lanes].sort(), `${host}: lanes as listed`);
    assert.ok(s.lanes.includes(s.owner), `${host}: the owner reaches it`);
  }
  for (const [host, lanes] of reach) {
    const owner = hostOwner(host);
    assert.ok(owner && lanes.has(owner), `${host} has one owner among the lanes that reach it`);
  }
  assert.ok(reach.size > 140, `${reach.size} hosts mapped`);
});

test("the exchanges' hosts belong to the bets lane alone", () => {
  const reach = laneReach();
  for (const host of EXCHANGE_HOSTS) {
    assert.deepEqual([...(reach.get(host) ?? new Set(["bets"]))], ["bets"], host);
    assert.equal(SHARED_HOSTS[host], undefined, `${host} is never shared`);
  }
  // Every step that asks Kalshi is in the bets lane.
  for (const [step, plan] of Object.entries(STEP_PLAN)) if (hostsOf(step).includes("api.elections.kalshi.com")) assert.equal(plan.lane, "bets", step);
});

test("grading goes first in every lane, in the collector's order; the exchanges' run is last in the bets lane", () => {
  for (const lane of LANES) {
    const order = laneSteps(lane, ORDER);
    const firstCollect = order.findIndex((s) => !isGradingStep(s));
    assert.ok(order.slice(firstCollect).every((s) => !isGradingStep(s)), `${lane}: no grading step after a collecting step`);
    const graders = order.filter(isGradingStep);
    assert.deepEqual(graders, ORDER.filter((s) => isGradingStep(s) && STEP_PLAN[s].lane === lane), `${lane}: collector order kept`);
  }
  const bets = laneSteps("bets", ORDER);
  assert.equal(bets.at(-1), BETS_STEP);
});

test("steps that read another step's output in the same run stay in its lane, after it", () => {
  const after: Array<[string, string]> = [
    ["scan", "spikes"], ["scan", "scan wide"], ["squeeze evidence", "squeeze watch"], ["explosive board", "squeeze watch"],
    ["explosive board", "drivers record"], ["explosive board", "drivers views"], ["explosive board", "drivers readings record"],
    ["explosive board", "board"], ["board", "buying windows"], ["news sources", "news events record"],
    ["options flow", "grade options cards"], ["weather forward", "settle weather forward"], ["crowd", "grade crowd"],
    ["exams", "grade exams"], ["props book", "grade props book"], ["props agree", "grade props agree"], ["dfs", "grade dfs"], ["nfl desk", "nfl injury"],
  ];
  for (const [first, second] of after) {
    assert.equal(STEP_PLAN[first].lane, STEP_PLAN[second].lane, `${first} and ${second} share a lane`);
    const order = laneSteps(STEP_PLAN[first].lane, ORDER);
    // A grading step reads rows written in earlier windows, so it may go before its writer (as on the collector's odd runs).
    if (!isGradingStep(second)) assert.ok(order.indexOf(first) < order.indexOf(second), `${first} before ${second}`);
  }
});

test("0 starved grading steps: with every grading step at its declared worst and every collecting step taking all it may", () => {
  for (const g of ORDER.filter(isGradingStep)) assert.ok(GRADE_MAX_MS[g] > 0, `${g} has a declared bound`);
  for (const lane of LANES) {
    const order = laneSteps(lane, ORDER);
    const graders = order.filter(isGradingStep);
    const total = graders.reduce((a, g) => a + GRADE_MAX_MS[g], 0);
    assert.ok(total <= LANE_MS - STEP_FLOOR_MS, `${lane}: grading at its worst (${total / 1000} s) fits the lane`);
    const replay = replayLane(lane, order, (s) => (isGradingStep(s) ? GRADE_MAX_MS[s] : Number.POSITIVE_INFINITY));
    const starved = replay.filter((r) => isGradingStep(r.name) && !r.ran).map((r) => r.name);
    assert.deepEqual(starved, [], `${lane}: no grading step starved`);
  }
});

test("the old collector's starving run, replayed in lanes: 0 grading steps skipped", () => {
  // 2026-12-08 db-audit: 13 grading steps were skipped together when crowd, growth any, options flow and after hours
  // took ~120 s before them. In lanes those steps run in other lanes or after grading.
  const slow: Record<string, number> = { crowd: 40_000, "growth any": 30_000, "options flow": 25_000, "after hours": 30_000, scan: 90_000, plays: 70_000, spikes: 45_000 };
  for (const lane of LANES) {
    const replay = replayLane(lane, laneSteps(lane, ORDER), (s) => (isGradingStep(s) ? Math.min(GRADE_MAX_MS[s], 8_000) : slow[s] ?? 10_000));
    assert.deepEqual(replay.filter((r) => isGradingStep(r.name) && !r.ran).map((r) => r.name), [], lane);
  }
});

test("the bets lane keeps the exchanges' reserve: its run always starts with at least 75 s", () => {
  const deadline = 1_000_000;
  assert.equal(laneStepDeadline("bets", "crowd", deadline), deadline - COLLECTOR_BETS_RESERVE_MS);
  assert.equal(laneStepDeadline("bets", "grade crowd", deadline), deadline);
  assert.equal(laneStepDeadline("bets", BETS_STEP, deadline), deadline);
  assert.equal(laneStepDeadline("stocks", "scan", deadline), deadline);
  const replay = replayLane("bets", laneSteps("bets", ORDER), (s) => (isGradingStep(s) ? GRADE_MAX_MS[s] : Number.POSITIVE_INFINITY));
  const bets = replay.find((r) => r.name === BETS_STEP)!;
  assert.ok(bets.ran && LANE_MS - bets.startMs >= COLLECTOR_BETS_RESERVE_MS, `exchanges start with ${(LANE_MS - bets.startMs) / 1000} s`);
});

test("shadow comparison: replays the collector's graders through the lane plan and names any it would skip", () => {
  const graders = ORDER.filter(isGradingStep);
  let t = 0;
  const timings = graders.map((name) => {
    const row = { name, startMs: t, ms: 3_000, note: `${name} graded 2` };
    t += 3_000;
    return row;
  });
  const fine = shadowGradeCompare(timings, ORDER);
  assert.equal(fine.length, graders.length);
  assert.deepEqual(fine.filter((s) => s.starved), []);
  assert.ok(fine.every((s) => s.collectorStartMs != null && s.laneStartMs != null));
  // A grading step that took the whole lane leaves the ones after it in its lane without time.
  const first = laneSteps("grade", ORDER).filter(isGradingStep)[0];
  const slow = timings.map((r) => (r.name === first ? { ...r, ms: LANE_MS } : r));
  const starved = shadowGradeCompare(slow, ORDER).filter((s) => s.starved);
  assert.ok(starved.length > 0 && starved.every((s) => s.lane === "grade"));
  // A step the collector skipped for time is replayed at its bound and reported with no collector start.
  const skipped = timings.map((r, i) => (i === 0 ? { ...r, note: `${r.name} skipped: out of time (2.0 s left)` } : r));
  assert.equal(shadowGradeCompare(skipped, ORDER).find((s) => s.name === timings[0].name)!.collectorStartMs, null);
});

test("window, slot and backoff", () => {
  assert.equal(laneWindowOpen(new Date("2026-12-08T12:07:00Z")), true);
  assert.equal(laneWindowOpen(new Date("2026-12-08T12:12:59Z")), true);
  assert.equal(laneWindowOpen(new Date("2026-12-08T12:13:00Z")), false);
  assert.equal(laneWindowOpen(new Date("2026-12-08T12:41:00Z")), true);
  assert.equal(windowSlot(Date.parse("2026-12-08T12:41:10Z")), "2026-12-08T12:30:00.000Z");
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(backoffWindows), [0, 0, 1, 3, 3, 3]);
});
