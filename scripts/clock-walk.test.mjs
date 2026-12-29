// cicd5 4: the calendar walk's dates.   node --experimental-strip-types --test scripts/clock-walk.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { HEAVY_DAYS, NIGHTS, WALK_DAYS, failedNames, readsClock, specialDays, walkPlan, yearDays } from "./clock-walk-lib.mjs";

const T = Date.parse("2026-12-29T04:17:00Z");
const DAY = 86_400_000;

test("2027's special days: its ten holidays, its one early close, twelve month ends and two clock changes", () => {
  const s = specialDays("2026-12-31");
  const of = (w) => [...s].filter(([, why]) => why.includes(w)).map(([d]) => d);
  assert.deepEqual(of("holiday"), ["2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"]);
  assert.deepEqual(of("early close"), ["2027-11-26"]);
  assert.deepEqual(of("clock change"), ["2027-03-14", "2027-11-07"]);
  assert.equal(of("month end").length, 12);
});

test("every night walks each of the next ten days; a week of nights covers every special day and the days around it", () => {
  const seen = new Set();
  for (let n = 0; n < NIGHTS; n++) {
    const all = walkPlan(T + n * DAY);
    const plan = all.filter((p) => !p.heavy);
    assert.equal(all.length - plan.length, HEAVY_DAYS.length + 1);
    const today = new Date(T + n * DAY).toISOString().slice(0, 10);
    const near = plan.filter((p) => p.why === "next days");
    assert.equal(near.length, WALK_DAYS);
    assert.ok(plan.every((p) => p.at > T + n * DAY), "never the past");
    assert.ok(plan.length <= 45, `${plan.length} dates on ${today}`);
    for (const p of plan) seen.add(p.day);
  }
  const missed = yearDays("2027-01-08").filter((d) => d.day < "2027-12-20" && !seen.has(d.day));
  assert.deepEqual(missed, []);
});

test("three sessions after a special day are walked: the test that failed on 2026-12-29 looked two sessions back", () => {
  const days = yearDays("2027-11-01").map((d) => d.day);
  for (const d of ["2027-11-24", "2027-11-25", "2027-11-26", "2027-11-27", "2027-11-29", "2027-11-30", "2027-12-01"]) assert.ok(days.includes(d), d);
});

test("every coming date is met by the database tests three times before it comes, at three different hours", () => {
  for (let d = 10; d < 40; d++) {
    const day = new Date(T + d * DAY).toISOString().slice(0, 10);
    const met = [];
    for (let n = d - 10; n < d; n++) met.push(...walkPlan(T + n * DAY).filter((p) => p.heavy && p.day === day && p.why === "next days"));
    assert.equal(met.length, 3, day);
    assert.equal(new Set(met.map((p) => (p.at / 3_600_000) % 24)).size, 3, day);
  }
});

test("the hour moves from week to week, through all three", () => {
  const hours = new Set();
  for (let w = 0; w < 3; w++) for (const p of walkPlan(T + w * NIGHTS * DAY)) if (p.day === "2027-06-18" || p.day === "2027-06-17") hours.add(new Date(p.at).getUTCHours());
  for (let n = 0; n < 21; n++) for (const p of walkPlan(T + n * DAY)) if (p.day === "2027-06-18") hours.add(new Date(p.at).getUTCHours());
  assert.deepEqual([...hours].sort((a, b) => a - b), [2, 12, 19]);
});

test("a test that reads the clock is found by its own words, comments aside; failed tests are read from the log", () => {
  assert.ok(readsClock("const t = Date.now();"));
  assert.ok(readsClock("  const today = new Date().toISOString()"));
  assert.ok(!readsClock("// Date.now() is not used\nconst t = Date.parse('2026-12-14')"));
  assert.deepEqual(failedNames("not ok 1 - a test\n  not ok 2 - inner\nnot ok 3 - src/x.test.ts\nok 4 - fine\n"), ["a test", "inner"]);
});
