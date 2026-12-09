// The earnings-text reader's word list and patterns, on sentences written for the test (no filing was read: sec.gov
// is not contacted from this machine). These check the mechanics; how well the list reads real releases is untested.
import { test } from "node:test";
import assert from "node:assert/strict";
import { backlogFrom, demandFrom, driversFrom, guidanceFrom, guidanceRecord, impliedGrowth, sentences } from "./revgrowth-text.ts";

test("sentences split on full stops, not on decimals", () => {
  assert.deepEqual(sentences("Revenue was $39.1 million. We expect more.  Backlog grew."), ["Revenue was $39.1 million.", "We expect more.", "Backlog grew."]);
  assert.deepEqual(sentences(""), []);
});

test("revenue guidance: the range, the period, and whether it was raised, held, cut or withdrawn", () => {
  const g = guidanceFrom("For the fourth quarter of 2026, the Company expects revenue of $41 million to $44 million. The Company raises its full-year 2026 revenue guidance to $140 million to $145 million. Gross margin is expected to be 30% to 32%.");
  assert.equal(g.length, 2);
  assert.deepEqual([g[0].period, g[0].lo, g[0].hi, g[0].action], ["next quarter", 41e6, 44e6, "given"]);
  assert.deepEqual([g[1].period, g[1].lo, g[1].hi, g[1].action], ["full year", 140e6, 145e6, "raised"]);
  assert.match(g[0].quote, /^For the fourth quarter of 2026/);
  // "$1.20 to $1.25 billion": the unit after the second figure applies to both.
  const b = guidanceFrom("We now expect fiscal 2027 net sales of $1.20 to $1.25 billion, lowering our prior outlook.")[0];
  assert.deepEqual([b.lo, b.hi, b.action, b.period], [1.2e9, 1.25e9, "cut", "full year"]);
  assert.equal(guidanceFrom("We reaffirm our full-year revenue guidance of approximately $500 million.")[0].action, "held");
  assert.equal(guidanceFrom("Given the uncertainty, the Company is withdrawing its revenue guidance for the year.")[0].action, "withdrawn");
  // A past result is not guidance; neither is a margin outlook.
  assert.deepEqual(guidanceFrom("Revenue was $39.1 million, up 82% from $21.5 million. We expect gross margin of 30%."), []);
  // What the range implies against the same quarter a year earlier (25.2M): +63% to +75%.
  const implied = impliedGrowth(g[0], 25.234e6)!;
  assert.ok(Math.abs(implied[0] - 0.6248) < 0.001 && Math.abs(implied[1] - 0.7437) < 0.001);
  assert.equal(impliedGrowth(g[0], 0), null);
});

test("backlog, bookings and contracted work are read with their dollar figure", () => {
  const b = backlogFrom("We ended the quarter with a record backlog of $53.3 million, compared to $31 million a year ago. Bookings in the quarter totaled $20 million.");
  assert.deepEqual(b.map((x) => [x.what, x.value]), [["backlog", 53.3e6], ["bookings", 20e6]]);
  assert.deepEqual(backlogFrom("Our backlog remains healthy."), []);
});

test("demand language carries its sentence, and a denied phrase is not counted", () => {
  const f = demandFrom("We saw strong demand across drone customers. Several customers delayed shipments into next year. We have not experienced any cancellations. There is substantial doubt about our ability to continue as a going concern.");
  assert.deepEqual(f.map((x) => [x.label, x.tone]), [["strong demand", "supports"], ["delays or push-outs", "warns"], ["going-concern warning", "warns"]]);
  assert.equal(f[1].quote, "Several customers delayed shipments into next year.");
  assert.deepEqual(demandFrom("We had no cancellations and no supply constraints."), []);
  assert.equal(demandFrom("Collaboration revenue was $160 million from an upfront payment.").filter((x) => x.kind === "one-off").length, 2);
});

test("acquired growth is said to be acquired, and only revenue sentences are read for drivers", () => {
  const d = driversFrom("Revenue increased 40%, of which the acquisition of Acme contributed $12 million. Organic revenue growth was 9%, driven by higher volumes and price increases. Operating expenses rose on higher volumes of hiring.");
  assert.deepEqual(d.map((x) => x.kind), ["acquired", "organic", "price", "volume"]);
  assert.equal(d[0].tone, "warns");
});

test("a company's record against its own guidance", () => {
  const r = guidanceRecord([{ lo: 40, hi: 44, actual: 45 }, { lo: 40, hi: 44, actual: 42 }, { lo: 40, hi: 44, actual: 38 }, { lo: 40, hi: 44, actual: 46 }]);
  assert.deepEqual([r.n, r.above, r.inside, r.below], [4, 2, 1, 1]);
  assert.ok(Math.abs((r.meanMissVsMid as number) - ((45 + 42 + 38 + 46) / 4 / 42 - 1)) < 1e-9);
});
