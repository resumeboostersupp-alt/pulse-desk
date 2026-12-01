import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeHealth, type HealthFacts } from "./health.ts";

const good: HealthFacts = { runAgeMin: 12, runOk: true, priceAgeMin: 12, scanAgeDays: 1, playsAsOf: "2026-11", lastFullMonth: "2026-11", hoursIntoMonth: 30 };

test("everything fresh is healthy", () => {
  const h = judgeHealth(good);
  assert.equal(h.ok, true);
  assert.equal(h.checks.length, 5);
});

test("a stalled collector, a failed step and stale prices each fail on their own", () => {
  assert.equal(judgeHealth({ ...good, runAgeMin: 51 }).ok, false);
  assert.equal(judgeHealth({ ...good, runOk: false }).ok, false);
  // The exchange lists: checked only when the caller gives their age, and stale past two hours.
  assert.equal(judgeHealth({ ...good, betsAgeMin: 40 }).ok, true);
  assert.equal(judgeHealth({ ...good, betsAgeMin: 121 }).ok, false);
  assert.equal(judgeHealth({ ...good, betsAgeMin: null }).ok, false);
  assert.equal(judgeHealth({ ...good, priceAgeMin: 200 }).ok, false);
  assert.equal(judgeHealth({ ...good, runAgeMin: null, runOk: null }).ok, false);
});

test("a long weekend is not a fault, a week without a session is", () => {
  assert.equal(judgeHealth({ ...good, scanAgeDays: 4 }).ok, true);
  assert.equal(judgeHealth({ ...good, scanAgeDays: 6 }).ok, false);
});

test("an old ranking is forgiven for the first hours of a new month only", () => {
  assert.equal(judgeHealth({ ...good, playsAsOf: "2026-10", hoursIntoMonth: 2 }).ok, true);
  const late = judgeHealth({ ...good, playsAsOf: "2026-10", hoursIntoMonth: 9 });
  assert.equal(late.ok, false);
  assert.match(late.checks.find((c) => c.id === "ranking")!.text, /should have replaced it/);
});
