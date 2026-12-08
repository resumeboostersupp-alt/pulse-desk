// Math audit 2026-12-07, area B (bets and sports): each test failed on the code before its fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bandFor, favBandIndex, favScore } from "./sports-slate.ts";
import { sessionsBetween } from "./pm-edge.ts";
import { pickLine, type PickTally } from "./pick-record.ts";

test("a 60-cent favourite is in the 60-70 band and a 70-cent one in 70-80, not the band below", () => {
  assert.equal(favBandIndex(0.6), 1);
  assert.equal(favBandIndex(0.7), 2);
  assert.equal(favBandIndex(0.8), 3);
  assert.equal(favBandIndex(0.9), 4);
  assert.equal(favBandIndex(0.5), 0);
  assert.equal(favBandIndex(0.999), 4);
  assert.equal(favBandIndex(0.5999), 0);
  const s = favScore([{ p: 0.6, y: 1 }, { p: 0.3, y: 0 }]);
  assert.equal(s.bands[0].n, 0, "nothing in 50-60");
  assert.equal(s.bands[1].n, 1, "0.60 is 60-70");
  assert.equal(s.bands[2].n, 1, "0.30 home is a 0.70 away favourite: 70-80");
  const many = favScore(Array.from({ length: 30 }, (_, i) => ({ p: 0.6, y: i % 2 })));
  assert.equal(bandFor(many, 0.6)?.from, 0.6);
});

test("S&P sessions over three days are counted, not spread over nights and weekends", () => {
  // Thursday 2026-12-10 16:00 New York to Sunday 2026-12-13 16:01: only Friday's session lies between.
  const thu = Date.parse("2026-12-10T21:00:00Z");
  const sun = Date.parse("2026-12-13T21:01:00Z");
  assert.ok(Math.abs(sessionsBetween(thu, sun) - 1) < 1e-9, `got ${sessionsBetween(thu, sun)}`);
  // Monday 10:00 to the Wednesday of the next week, 16:00: one whole week (5) plus Mon 10:00-Wed 16:00 (6/6.5 + 2).
  const mon = Date.parse("2026-12-07T15:00:00Z");
  const wedNext = Date.parse("2026-12-16T21:00:00Z");
  assert.ok(Math.abs(sessionsBetween(mon, wedNext) - (5 + 360 / 390 + 2)) < 1e-9, `got ${sessionsBetween(mon, wedNext)}`);
  // No jump at the old three-day mark.
  const a = sessionsBetween(mon, mon + 3 * 86_400_000 - 60_000);
  const b = sessionsBetween(mon, mon + 3 * 86_400_000 + 60_000);
  assert.ok(Math.abs(a - b) < 0.02, `${a} vs ${b}`);
});

test("the sample-size note counts only disagreements where exactly one pick was right", () => {
  const t: PickTally = { group: "Props", events: 50, crowdRight: 25, oursRight: 26, deferred: 0, shownRight: 26, differed: 10, crowdRightWhenDiffered: 4, oursRightWhenDiffered: 5, rows: 50, crowdMiss: 0.2, oursMiss: 0.2 };
  assert.match(pickLine(t), /620 to 780 disagreements where exactly one of the two was right/);
});
