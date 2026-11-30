import assert from "node:assert/strict";
import { test } from "node:test";
import { marketStatus, type StatusInput } from "./status.ts";
import type { TrendRow } from "./trend.ts";

const stretch = { months: 100, afterUp: 0, afterDown: 0, gap: 0, t: 0 };
const trend: TrendRow = {
  kind: "equity", rule: "avg10", names: 60, from: "1970-10", to: "2026-09", first: stretch, second: stretch,
  always: { yearly: 0.17, swing: 0.18, ratio: 0.97, worstFall: -0.5 },
  trend: { yearly: 0.11, swing: 0.108, ratio: 1.03, worstFall: -0.24 },
  verdict: "no edge",
};
const flat = [100, 100, 100, 100, 100, 100, 100, 100, 100, 100];
const base: StatusInput = { kind: "equity", symbol: "ABC", monthCloses: flat, price: 110, trend, listed: null, left: false, listKnown: true, window: null, listConfirmed: false, entry: "costs" };

test("above the ten-month line is an uptrend, with the live room", () => {
  const s = marketStatus(base);
  assert.equal(s.tone, "clear");
  assert.equal(s.headline, "In an uptrend");
  assert.equal(s.line, 100);
  assert.ok(Math.abs(s.room! - 0.1) < 1e-12);
  assert.equal(s.checks[0].short, "10.0% above its line");
  assert.match(s.checks[0].detail, /cut the worst fall from 50% to 24%/);
});

test("below the line is a caution even on the winners list", () => {
  const s = marketStatus({ ...base, price: 95, listed: { rank: 5, of: 2000, months: 2 }, window: { formed: "", closes: "", daysLeft: 12, state: "open" } });
  assert.equal(s.tone, "caution");
  assert.equal(s.headline, "Below its trend line, though on the winners list");
  assert.equal(s.checks[1].state, "pass");
  assert.match(s.checks[1].short, /window open 12 more days/);
  assert.match(s.checks[1].detail, /a lead, not a proven edge/);
});

test("the list check: dropped, absent, stale and other kinds", () => {
  assert.equal(marketStatus({ ...base, left: true }).checks[1].state, "fail");
  assert.equal(marketStatus(base).checks[1].state, "na");
  assert.equal(marketStatus({ ...base, listed: { rank: 5, of: 2000, months: 1 }, window: { formed: "", closes: "", daysLeft: 0, state: "stale" } }).checks[1].state, "na");
  const coin = marketStatus({ ...base, kind: "crypto", listed: { rank: 1, of: 10, months: 1 } });
  assert.equal(coin.checks[1].short, "Stocks only");
});

test("too little history reads nothing, and never invents a line", () => {
  const s = marketStatus({ ...base, monthCloses: [1, 2, 3] });
  assert.equal(s.tone, "none");
  assert.equal(s.line, null);
  assert.equal(s.checks[0].state, "na");
});

test("entry wording follows what was scored", () => {
  assert.equal(marketStatus(base).checks[2].short, "At the market");
  assert.equal(marketStatus({ ...base, entry: "pays", entryLevel: "98.50" }).checks[2].short, "Resting order near 98.50");
  assert.equal(marketStatus({ ...base, entry: null }).checks[2].state, "na");
});

test("a trend rule that did not earn its place is called a description", () => {
  const weak = { ...trend, trend: { ...trend.trend, worstFall: -0.47 } };
  assert.match(marketStatus({ ...base, trend: weak }).checks[0].detail, /read it as a description only/);
});
