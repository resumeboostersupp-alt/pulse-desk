// weak5 W5: the Kalshi graders' causes by run (/api/jobs?runs=graders), on stored note shapes. Pure.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { causeOf, graderCauses } from "./grader-causes.ts";

test("each stored wording reads as its cause", () => {
  // As stored before weak4 (the 35 crowd stops of 12-22..12-24, /api/jobs?runs=failures 09:00Z).
  assert.equal(causeOf("crowd graded 0; stopped: Kalshi did not answer (12.1 s)"), "fault");
  // weak4's wait, bets12's wait, weak5's followed wait, a clean grade, a fault with Kalshi's message.
  assert.equal(causeOf("crowd graded 3; partial: Kalshi is cooling off after a refusal, the rest wait for the next run"), "wait");
  assert.equal(causeOf("props agree graded 0; partial: Kalshi's queue was full, the rest wait for the next run"), "wait");
  assert.equal(causeOf("props-book graded 0; partial: Kalshi's queue was full, met by grade crowd this run, the rest wait for the next run"), "followed");
  assert.equal(causeOf("props agree graded 4 (0.8 s)"), "clean");
  assert.equal(causeOf("crowd graded 0; stopped: Kalshi did not answer (Upstream 503)"), "fault");
  assert.equal(causeOf("props-gate failed: Kalshi 500"), "fault");
  assert.equal(causeOf("props-gate partial: Kalshi is cooling off, the rest wait for the next run"), "wait");
});

test("per grader counts, the last fault, and runs where two or more graders stopped (one named cause after weak5)", () => {
  const rows = [
    { at: "2026-12-24 10:39:00+00", note: "prices 12 · crowd graded 0; partial: Kalshi's queue was full, the rest wait for the next run (8.1 s) · props-book graded 0; partial: Kalshi's queue was full, met by grade crowd this run, the rest wait for the next run · props agree graded 0; partial: Kalshi's queue was full, met by grade crowd this run, the rest wait for the next run" },
    { at: "2026-12-24 10:09:00+00", note: "crowd graded 0; partial: Kalshi's queue was full, the rest wait for the next run · props agree graded 0; partial: Kalshi's queue was full, the rest wait for the next run" },
    { at: "2026-12-24 09:39:00+00", note: "crowd graded 2 · props agree graded 1" },
    { at: "2026-12-24 06:39:17+00", note: "crowd graded 0; stopped: Kalshi did not answer" },
    { at: "2026-12-24 06:00:00+00", note: "started" },
  ];
  const r = graderCauses(rows);
  assert.equal(r.runs, 4);
  assert.deepEqual({ ...r.graders["grade crowd"] }, { clean: 1, wait: 2, followed: 0, fault: 1, lastFault: "crowd graded 0; stopped: Kalshi did not answer", lastFaultAt: "2026-12-24 06:39:17+00" });
  assert.equal(r.graders["grade props agree"].wait, 1);
  assert.equal(r.graders["grade props agree"].followed, 1);
  assert.equal(r.graders["grade props book"].followed, 1);
  assert.equal(r.runsWithTwoOrMoreStops, 2);
  assert.equal(r.runsWithOneNamedCause, 1, "the 10:39Z run: one wait met, two followed");
  assert.match(r.note, /^4 stored runs in the last 48 h; grade crowd: 1 clean, 2 waits, 0 followed, 1 faults;/);
});

test("the route serves it read-only under the jobs secret", () => {
  const route = readFileSync(new URL("../../routes/api/jobs.ts", import.meta.url), "utf8");
  assert.match(route, /params\.get\("runs"\) === "graders"/);
  const get = route.indexOf("GET: async");
  assert.ok(get > 0 && route.indexOf("if (!allowed(request))", get) < route.indexOf('params.get("runs") === "graders"'), "the secret is checked first");
});
