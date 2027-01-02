import assert from "node:assert/strict";
import { test } from "node:test";
import { believable, separate, smallest, sortOf, type Facts } from "./rule.ts";

const today = "2027-01-02";
const base: Facts = { judge: true, since: "2026-12-10", by: "2027-06-30", needs: 60, ask: { measure: "chance", bar: 2 }, count: { units: 20, ready: 5, days: 20, first: "2026-12-13", last: "2027-01-01", perWeek: 7 } };

test("worked by hand: 60 sessions of a 20-session hold are three cases, and show about 5 points", () => {
  assert.equal(separate(60, 60, { measure: "list", hold: 20 }), 3);
  assert.equal(Math.round(smallest(60, 60, { measure: "list", hold: 20, bar: 2 })! * 100) / 100, 4.92);
  assert.equal(believable({ measure: "list", hold: 60, bar: 2 }), 3);
  // 1,000 bets, ten a day, z 2: each day's ten count as 1.9 times less.
  assert.equal(Math.round(separate(1000, 100, { measure: "money" })), 526);
  assert.equal(Math.round(smallest(1000, 100, { measure: "money", bar: 2 })! * 1000) / 10, 5.8);
  assert.equal(smallest(1000, 100, { measure: "count", bar: 0 }), null);
});

test("each sort is reached, and in the written order", () => {
  const is = (f: Partial<Facts>) => sortOf({ ...base, ...f }, today).sort;
  assert.equal(is({ by: "2028-12-31" }), "will answer");
  assert.equal(is({ by: "2027-03-15" }), "only a large effect");
  assert.equal(is({ needs: 900 }), "cannot answer by its day");
  assert.equal(is({ double: "x" }), "double of another");
  assert.equal(is({ double: "x", judge: false }), "no judge");
  const none = { units: 0, ready: 0, days: 0, first: null, last: null, perWeek: null };
  assert.equal(is({ judge: false, count: none }), "does not collect");
  assert.equal(is({ count: { ...base.count!, last: "2026-12-20" } }), "does not collect");
  assert.equal(is({ count: { ...base.count!, last: "2026-12-20" }, quiet: 45 }), is({ quiet: 45 }));
  assert.notEqual(is({ count: none, since: "2026-12-30" }), "does not collect");
  assert.notEqual(is({ count: none, notYet: "the season opens in March" }), "does not collect");
  assert.equal(is({ aside: "a rule about the data, not a question", judge: false }), "a rule about the data, not a question");
});

test("no count: the calendar is used and said", () => {
  const r = sortOf({ ...base, count: null, planned: { units: 110, days: 110 } }, today);
  assert.equal(r.basis, "calendar");
  assert.equal(sortOf({ ...base, count: null }, today).sort, "not counted");
});
