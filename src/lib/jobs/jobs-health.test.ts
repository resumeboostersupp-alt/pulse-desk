// The health page's "jobs" block (jobs-health.ts). Pure.
//
//   node --experimental-strip-types --test src/lib/jobs/jobs-health.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeJobs, skippedFrom, type JobsInput } from "./jobs-health.ts";

const NOW = Date.parse("2026-12-15T12:20:00Z");
const lane = (l: string, over: Partial<JobsInput["last"][number]> = {}) => ({ lane: l, status: "ok", slot: "2026-12-15T12:00:00Z", ms: 140_000, note: "30 steps; none skipped", running: false, killed: false, ageMin: 13, ...over });
const base = (over: Partial<JobsInput> = {}): JobsInput => ({
  mode: { lanes: true, grading: "collector" },
  last: ["grade", "stocks", "feeds", "bets", "house"].map((l) => lane(l)),
  week: [{ lane: "stocks", runs: 336, p50: 150_000, p90: 230_000, failed: 1, killed: 0, withSkips: 4 }],
  grading: [],
  shadow: { windows: 336, wouldSkip: 0, firstSlot: "2026-12-08T12:00:00Z" },
  undeclared: [],
  paused: [],
  ...over,
});

test("green: every lane ran this window; per-lane time, lease and the week are shown; the shadow week is ready", () => {
  const b = judgeJobs(base(), NOW);
  assert.equal(b.level, "green");
  assert.equal(b.lanes.length, 5);
  const stocks = b.lanes.find((l) => l.lane === "stocks")!;
  assert.deepEqual(stocks.last, { slot: "2026-12-15T12:00:00Z", status: "ok", seconds: 140, ageMin: 13, lease: "finished", skipped: [] });
  assert.deepEqual(stocks.week, { runs: 336, p50S: 150, p90S: 230, failed: 1, killed: 0, withSkips: 4 });
  assert.equal(b.shadow.readyToSwitch, true);
  assert.match(b.text, /ready to switch/);
});

test("amber: a late lane, a stopped lease, skipped steps listed, a starved or slow grading step, an undeclared host", () => {
  const b = judgeJobs(
    base({
      last: [lane("grade", { ageMin: 90 }), lane("stocks", { status: "claimed", killed: true, note: null }), lane("feeds", { note: "24 steps; skipped: commodities, govinfo" }), lane("bets"), lane("house")],
      grading: [{ job: "grade plays", runs: 48, starved: 2, p90: 30_000, max: 75_000 }],
      shadow: { windows: 100, wouldSkip: 1, firstSlot: "2026-12-13T00:00:00Z" },
      undeclared: [{ job: "board", host: "api.example.com", requests: 3 }],
    }),
    NOW,
  );
  assert.equal(b.level, "amber");
  assert.equal(b.lanes.find((l) => l.lane === "stocks")!.last!.lease, "stopped by the host");
  assert.deepEqual(b.lanes.find((l) => l.lane === "feeds")!.last!.skipped, ["commodities", "govinfo"]);
  assert.deepEqual(b.grading.starved, [{ step: "grade plays", runs: 2 }]);
  assert.deepEqual(b.grading.overBound, [{ step: "grade plays", maxS: 75, boundS: 60 }]);
  assert.equal(b.shadow.readyToSwitch, false);
  for (const words of [/lane grade has not run/, /stopped by the host/, /skipped for want of time/, /longer than the bound/, /would have skipped a grading step in 1 of 100/, /does not list/]) assert.match(b.text, words);
});

test("lanes off: no lane is late, the text says the single collector runs", () => {
  const b = judgeJobs(base({ mode: { lanes: false, grading: "collector" }, last: [] }), NOW);
  assert.equal(b.level, "green");
  assert.match(b.text, /single collector runs every step/);
});

test("skipped names from a lane's note", () => {
  assert.deepEqual(skippedFrom("38 steps; skipped: scan, plays; 35 grading steps on the single collector (shadow week)"), ["scan", "plays"]);
  assert.deepEqual(skippedFrom("38 steps; none skipped"), []);
  assert.deepEqual(skippedFrom(null), []);
});

test("weak47: a public data host refusing in a row is named from the second refusal, with its next ask", () => {
  const row = (n: number) => ({ host: "api.weather.gov", n, since: "2026-12-29T06:38:36.000Z", next: "2026-12-29T08:38:36.000Z" });
  assert.doesNotMatch(judgeJobs(base({ refusing: [row(1)] }), NOW).text, /in a row/);
  const v = judgeJobs(base({ refusing: [row(2)] }), NOW);
  assert.equal(v.level, "amber");
  assert.match(v.text, /api\.weather\.gov has refused 2 asks in a row \(last 2026-12-29 06:38 UTC\); asked again 2026-12-29 08:38 UTC/);
});
