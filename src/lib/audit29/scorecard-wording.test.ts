// audit29 (2026-12-28, register 2026-12-28-audit29-weekly-scorecard-shown-wording): the word the weekly scorecard shows
// needs 5 due days and Student's 5% point for that many days; the frozen reading beside it does not move.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cellOf, groupLine, shownCalls, weeklyGroups, type DayAgg } from "../sig17/scorecard.ts";
import { studentCdf } from "../bp7/sequential.ts";

const MON = Date.parse("2026-12-21T00:00:00Z");
const day = (i: number) => new Date(MON + i * 86_400_000).toISOString().slice(0, 10);
/** One day of 20 rows whose summed miss difference (ours minus the price) is `d`. */
const agg = (diffs: number[], n = 20): DayAgg[] => diffs.map((d, i) => ({ group: "Weather", day: day(i), n, sqOurs: 4 + d, sqPrice: 4, voided: 0, waiting: 0 }));
const week = (diffs: number[], n = 20) => weeklyGroups(agg(diffs, n), MON + 6 * 86_400_000).find((g) => g.group === "Weather")!.weeks[0];

test("two days with a t over 2 no longer read as a call, and the frozen reading is still beside it", () => {
  const w = week([1, 1.2]);
  assert.ok(w.t! > 2);
  assert.equal(w.reads, "the price closer");
  assert.equal(w.shown, "too few to read");
  assert.equal(week([1, 1.2, 1.1, 1.05]).shown, "too few to read", "four days");
});

test("on 5, 6 and 7 days the word needs Student's two-sided 5% point for that many days", () => {
  for (const [G, point] of [[5, 2.776], [6, 2.571], [7, 2.447]] as const) {
    assert.ok(Math.abs(2 * (1 - studentCdf(point, G - 1)) - 0.05) < 1e-4, `${G} days`);
    // Spread chosen so that t lands just under and just over the point: diffs m +/- 1 in balance.
    const e = Array.from({ length: G }, (_, i): number => (i === G - 1 && G % 2 ? 0 : i % 2 ? 1 : -1));
    const s = Math.sqrt(e.reduce((a, x) => a + x * x, 0) / (G - 1) / G);
    const at = (t: number, sign = 1) => week(e.map((x) => sign * (t * s) + x));
    assert.equal(at(point - 0.02).shown, "no clear difference");
    assert.equal(at(point - 0.02).reads, "the price closer", "the frozen rule called this one");
    assert.equal(at(point + 0.02).shown, "the price closer");
    assert.equal(at(point + 0.02, -1).shown, "ours closer");
  }
  assert.equal(week([1, 1.2, 1.1, 1.05, 1.15], 5).shown, "too few to read", "25 rows");
  assert.equal(week([0, 0, 0, 0, 0]).shown, "too few to read", "no spread, no t");
});

test("the line above the tables uses the shown word, and the count of changed calls is right", () => {
  const cards = weeklyGroups(agg([1, 1.2]), MON);
  const g = cards.find((c) => c.group === "Weather")!;
  assert.match(groupLine(g), /latest graded week 2026-W52: too few to read\.$/);
  assert.deepEqual(shownCalls(cards), { called: 1, changed: 1, toTooFew: 1, toNoClear: 0 });
  assert.equal(cellOf(agg([1, 1.2])).reads, "the price closer", "the frozen cell is untouched");
});

test("the page draws the shown word and states its rule", () => {
  const page = readFileSync(new URL("../../components/weekly-scorecard.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /w\.reads/);
  assert.doesNotMatch(page, /over two days and \|t\| of 2/);
  assert.match(page, /5 days/);
});
