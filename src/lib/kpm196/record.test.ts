import test from "node:test";
import assert from "node:assert/strict";
import { day3Due, gradeMarks3, RECORD3, startOf, toWrite3, type Mark3 } from "./record.ts";

const mark = (i: number, o: Partial<Mark3> = {}): Mark3 => ({ venue: "polymarket", eventId: `E${i}`, day: "2027-02-01", outcomeId: `o${i}`, label: "", sort: "any", closesAt: new Date(Date.UTC(2027, 2, 1 + (i % 60))).toISOString(), two: 0.5, low: 0.5, high: 0.5, bid: 0.39, ask: 0.4, quoteAt: null, feeRate: 0, leanTwo: "yes", leanThree: "yes", why: null, sources: [], ...o });

test("it starts at the later of its day and its switch, and writes once a day from 14:00", () => {
  const day = Date.parse(RECORD3.from), h = 3_600_000;
  assert.equal(startOf({ on: false, since: null }), null);
  assert.equal(startOf({ on: true, since: "2027-01-01T20:00:00Z" }), day);
  assert.equal(startOf({ on: true, since: "2027-01-09T20:00:00Z" }), Date.parse("2027-01-09T20:00:00Z"));
  assert.equal(day3Due(day + 13 * h, day, null), null);
  assert.equal(day3Due(day + 14 * h, day, null), "2027-01-03");
  assert.equal(day3Due(day + 14 * h, day, "2027-01-03"), null);
  assert.equal(day3Due(day - 9 * h, day, null), null, "15:00 UTC the day before is too early");
  assert.equal(day3Due(day + 14 * h, null, null), null);
});
test("a question is written on its first day, and once more when version 3 first leans on it", () => {
  const only2 = mark(1, { leanThree: null });
  assert.equal(toWrite3([only2, mark(2)], new Map()).length, 2);
  assert.equal(toWrite3([mark(3, { leanTwo: null, leanThree: null })], new Map()).length, 0);
  assert.equal(toWrite3([mark(1)], new Map([["polymarket|E1", { leaned: false }]])).length, 1);
  assert.equal(toWrite3([mark(1)], new Map([["polymarket|E1", { leaned: true }]])).length, 0);
  assert.equal(toWrite3([only2], new Map([["polymarket|E1", { leaned: false }]])).length, 0);
});
test("the judge reads one unit a question, leaves out what others hold, and says too few, no or passed", () => {
  const many = Array.from({ length: 120 }, (_, i) => mark(i)), ends = (yes: (i: number) => boolean) => new Map(many.map((m, i) => [`polymarket|${m.outcomeId}`, yes(i)]));
  assert.equal(gradeMarks3(many, ends((i) => i % 10 !== 0)).leans.verdict, "passed");
  const half = gradeMarks3(many, ends((i) => i % 5 < 2));
  assert.deepEqual([half.leans.verdict, Math.abs(half.leans.mean!)], ["no", 0]);
  assert.equal(gradeMarks3(many.slice(0, 99), ends(() => true)).leans.verdict, "too few to tell");
  const coins = gradeMarks3(many.map((m) => ({ ...m, sort: "coins" as const })), ends(() => true));
  assert.deepEqual([coins.leans.questions, coins.leftOut, coins.rows], [0, { coins: 120 }, 0]);
  assert.equal(gradeMarks3([mark(1, { closesAt: "2027-12-16T00:00:00Z" })], ends(() => true)).rows, 0);
});
test("a question with no result on its first day is not moved to a later one, and the leans that went stand apart", () => {
  const rows = [mark(1, { outcomeId: "a" }), mark(1, { outcomeId: "b", day: "2027-02-05" }), mark(2, { leanThree: null })];
  const g = gradeMarks3(rows, new Map([["polymarket|b", true], ["polymarket|o2", false]]));
  assert.deepEqual([g.leans.questions, g.gone.questions, g.gone.mean, g.noResult], [0, 1, -0.4, 1]);
});
