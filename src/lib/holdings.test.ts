import assert from "node:assert/strict";
import { test } from "node:test";
import { gainOn, holdingStatus, parseHoldings, trendUseful } from "./holdings.ts";
import type { TrendRow } from "./trend.ts";

const stretch = { months: 100, afterUp: 0, afterDown: 0, gap: 0, t: 0 };
const trend = (alwaysFall: number, trendFall: number): TrendRow => ({
  kind: "equity", rule: "mom12", names: 10, from: "2001", to: "2026", first: stretch, second: stretch,
  always: { yearly: 0.1, swing: 0.2, ratio: 0.5, worstFall: alwaysFall },
  trend: { yearly: 0.09, swing: 0.12, ratio: 0.75, worstFall: trendFall },
  verdict: "no edge",
});
const base = { kind: "equity", symbol: "ABC", listed: null, left: false, listKnown: true, up12: true, trend: trend(-0.5, -0.25), holdRule: { medianStay: 2, meanStay: 3.8 } };

test("a name on the list is held, and one that just left is an exit", () => {
  assert.equal(holdingStatus({ ...base, listed: { months: 3, rank: 12, of: 2000 } }).state, "hold");
  assert.equal(holdingStatus({ ...base, left: true }).state, "exit");
  // An exit says the edge is gone, and says what dropped-off stocks then did.
  const exit = holdingStatus({ ...base, left: true, leftAfter: { first: 0.003, second: 0.0004, verdict: "no different" } });
  assert.match(exit.why[1], /about the same as the average stock/);
  assert.match(exit.why[1], /not that the stock is expected to fall/);
});

test("an unconfirmed rule is called a lead, with the reason", () => {
  const status = holdingStatus({ ...base, listed: { months: 3, rank: 12, of: 2000 }, confirmed: false, outsideNote: "no edge on complete data." });
  assert.equal(status.headline, "On the list: a lead, not proven");
  assert.ok(status.why.some((line) => line.includes("no edge on complete data")));
});

test("a stock that is neither gets no rule, never a made-up call", () => {
  const status = holdingStatus(base);
  assert.equal(status.state, "none");
  assert.match(status.why[0], /says nothing for or against/);
  assert.match(status.why[0], /only a lead/);
});

test("below the year-ago level is a caution only where the trend rule earned it", () => {
  assert.equal(holdingStatus({ ...base, up12: false }).state, "caution");
  assert.equal(holdingStatus({ ...base, up12: false, trend: trend(-0.5, -0.45) }).state, "none");
  assert.equal(trendUseful(trend(-0.5, -0.45)), false);
  // On the list but below the level: still not an exit, but flagged.
  assert.equal(holdingStatus({ ...base, up12: false, listed: { months: 1, rank: 5, of: 2000 } }).state, "caution");
});

test("without a stored ranking nothing is read as an exit", () => {
  assert.equal(holdingStatus({ ...base, listKnown: false, left: true }).state, "none");
});

test("other markets have no hold or sell rule", () => {
  const status = holdingStatus({ ...base, kind: "crypto", symbol: "BTC", listed: { months: 2, rank: 1, of: 10 } });
  assert.equal(status.state, "none");
});

test("gain and stored lists are read defensively", () => {
  assert.equal(gainOn(100, 110)?.toFixed(2), "0.10");
  assert.equal(gainOn(0, 110), null);
  assert.deepEqual(parseHoldings("not json"), []);
  assert.deepEqual(parseHoldings('{"a":1}'), []);
  assert.equal(parseHoldings('[{"id":"A","symbol":"A","name":"A","kind":"equity","paid":5,"since":"2026-11-30"},{"id":3}]').length, 1);
});
