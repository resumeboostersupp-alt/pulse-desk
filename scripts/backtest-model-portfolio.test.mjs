import test from "node:test";
import assert from "node:assert/strict";
import { alignSeries, buildCalendar, headline, isRefusal, monthReturns, parseMonthly } from "./backtest-model-portfolio.mjs";

const t = (iso) => Date.parse(`${iso}T05:00:00Z`) / 1000;

test("parseMonthly reads the dividend-adjusted close by month, skipping empty ones", () => {
  const json = { chart: { result: [{ timestamp: [t("2020-01-01"), t("2020-02-01"), t("2020-03-01")], indicators: { adjclose: [{ adjclose: [10, null, 12] }], quote: [{ close: [11, 11, 13] }] } }] } };
  assert.deepEqual([...parseMonthly(json)], [["2020-01", 10], ["2020-03", 12]]);
  assert.equal(parseMonthly({ chart: { result: null } }).size, 0);
});

test("the calendar starts in 2000 and leaves out the newest month", () => {
  assert.deepEqual(buildCalendar(new Set(["1999-12", "2000-02", "2000-01", "2000-03"])), ["2000-01", "2000-02"]);
});

test("series align to the calendar and month returns need both closes", () => {
  const raw = new Map([["A", new Map([["2000-01", 10], ["2000-02", 11]])], ["B", new Map([["2000-02", 5]])]]);
  const series = alignSeries(raw, ["2000-01", "2000-02"]);
  assert.deepEqual(series.get("B"), [null, 5]);
  const r = monthReturns(series, 0);
  assert.equal(r.size, 1);
  assert.ok(Math.abs(r.get("A") - 0.1) < 1e-12);
});

test("a refusal is a 403, a 429 or a web page", () => {
  assert.equal(isRefusal(403, "application/json"), true);
  assert.equal(isRefusal(429, null), true);
  assert.equal(isRefusal(200, "text/html"), true);
  assert.equal(isRefusal(404, "application/json"), false);
});

test("the headline says VOID plainly and otherwise gives both sides and the flaw", () => {
  assert.equal(headline({ void: "the feed refused a request (429)", run: null }), "No history result: the feed refused a request (429).");
  const curve = (yearly, worstFall) => ({ yearly, swing: 0.2, worstFall });
  const text = headline({ verdict: "NO EDGE", why: "the gap was not 2 standard errors above zero in both halves after costs", void: null, run: { whole: { from: "2001-03", to: "2026-10", portfolio: curve(0.25, -0.6), yardstick: curve(0.2, -0.5) } } });
  assert.match(text, /returned 25\.0% a year after costs, 2001 to 2026, against 20\.0%/);
  assert.match(text, /worst fall was 60%, against 50%/);
  assert.match(text, /did not pass its registered test/);
  assert.match(text, /failed are missing/);
});

import { compare, fewInLast, fullUrl, keepComplete, missingMonths } from "./backtest-model-portfolio.mjs";

test("the amendment asks for monthly prices from the earliest month, not range=max", () => {
  const url = fullUrl("BRK-B", 1764700000);
  assert.match(url, /^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/BRK-B\?/);
  assert.match(url, /interval=1mo&period1=0&period2=1764700000/);
  assert.doesNotMatch(url, /range=/);
});

test("the monthly check counts stocks with fewer than 12 of the last 13 month-ends", () => {
  const cal = Array.from({ length: 13 }, (_, k) => `2026-${String(k + 1).padStart(2, "0")}`.replace("2026-13", "2027-01"));
  const full = new Map(cal.map((m) => [m, 1]));
  const quarterly = new Map(cal.filter((_, k) => k % 3 === 0).map((m) => [m, 1]));
  const oneGap = new Map(cal.slice(1).map((m) => [m, 1]));
  assert.equal(fewInLast(new Map([["A", full], ["B", quarterly], ["C", oneGap]]), cal), 1);
});

test("a stock missing any month-end after its first is left out; a late listing is not", () => {
  const cal = ["2000-01", "2000-02", "2000-03", "2000-04"];
  const late = new Map([["2000-03", 1], ["2000-04", 1]]);
  const holed = new Map([["2000-01", 1], ["2000-03", 1], ["2000-04", 1]]);
  const stale = new Map([["2000-01", 1], ["2000-02", 1], ["2000-03", 1]]);
  assert.equal(missingMonths(late, cal), false);
  assert.equal(missingMonths(holed, cal), true);
  assert.equal(missingMonths(stale, cal), true);
  const { kept, left } = keepComplete(new Map([["L", late], ["H", holed], ["S", stale]]), cal);
  assert.deepEqual([...kept.keys()], ["L"]);
  assert.deepEqual(left, ["H", "S"]);
});

test("the comparison says in its first line when the verdicts disagree", () => {
  const r = (verdict) => ({ verdict, why: "w", headline: "h", source: "s", stocks: 1, from: "2001-01", to: "2026-10", split: "2013-12", run: null, placebo: null });
  const same = compare(r("NO EDGE"), 1000, r("NO EDGE"), 1500);
  assert.equal(same.agree, true);
  assert.match(same.firstLine, /same verdict: NO EDGE/);
  const diff = compare(r("NO EDGE"), 1000, r("PASS"), 1500);
  assert.equal(diff.agree, false);
  assert.match(diff.firstLine, /disagree.*said NO EDGE.*says PASS/);
  assert.equal(diff.second.avgRanked, 1500);
});
