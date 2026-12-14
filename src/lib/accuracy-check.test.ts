// The standing accuracy check's pure parts (dataaudit3 stage C): decoding a server function's answer, the recompute
// rules, the cross-answer comparison and the summary the site keeps.
//
//   node --experimental-strip-types --test src/lib/accuracy-check.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeAnswer, checkAnswer, crossCheckPrices, cleanAccuracy, accuracyLine } from "./accuracy-check.ts";
import { spreadAfterFees } from "./bets-board.ts";

// The shape a deployed server function answered with on 2026-12-14 (seroval JSON), cut to two rows.
const ANSWER = {
  t: 10, i: 0, p: { k: ["result", "error", "context"], v: [
    { t: 9, i: 1, a: [
      { t: 10, i: 2, p: { k: ["id", "kind", "price", "change", "readAt"], v: [{ t: 1, s: "CL=F" }, { t: 1, s: "futures" }, { t: 0, s: 71.2 }, { t: 0, s: -0.004 }, { t: 1, s: "2026-12-14T02:00:00.000Z" }] }, o: 0 },
      { t: 10, i: 3, p: { k: ["id", "kind", "price", "change", "nothing", "same"], v: [{ t: 1, s: "^TNX" }, { t: 1, s: "futures" }, { t: 0, s: 4.18 }, { t: 0, s: 0.01 }, { t: 2, s: 0 }, { t: 4, i: 2 }] }, o: 0 },
    ], o: 0 },
    { t: 2, s: 1 },
    { t: 11, i: 4, p: { k: [], v: [] }, o: 0 },
  ] }, o: 0,
};

test("decodeAnswer reads the envelope's result: numbers, strings, constants, arrays, objects and back-references", () => {
  const v = decodeAnswer(ANSWER) as Array<Record<string, unknown>>;
  assert.equal(v.length, 2);
  assert.deepEqual(v[0], { id: "CL=F", kind: "futures", price: 71.2, change: -0.004, readAt: "2026-12-14T02:00:00.000Z" });
  assert.equal(v[1].nothing, null);
  assert.equal(v[1].same, v[0]);
  assert.deepEqual(decodeAnswer({ plain: 1 }), { plain: 1 });
});

const NOW = Date.parse("2026-12-14T03:00:00Z");

test("a clean answer passes, and the tally says how much was looked at", () => {
  const tally: Record<string, number> = {};
  assert.deepEqual(checkAnswer(decodeAnswer(ANSWER), NOW, tally), []);
  assert.equal(tally.quote, 2);
  assert.equal(tally.time, 1);
});

test("each rule fails on its planted error", () => {
  const rules = (v: unknown, opts = {}) => checkAnswer(v, NOW, {}, undefined, "$", opts).map((f) => `${f.severity}:${f.rule}`);
  assert.deepEqual(rules({ id: "X", kind: "equity", price: 10, change: -1.2 }), ["fail:quote"]);
  assert.deepEqual(rules({ id: "^TNX", kind: "futures", price: 41.8, change: 0 }), ["fail:yield"]);
  assert.deepEqual(rules({ id: "X", kind: "equity", price: 10, change: 0.8 }), ["warn:quote"]);
  assert.deepEqual(rules({ id: "BTC", kind: "crypto", price: 10, change: 0.8 }), []);
  assert.deepEqual(rules({ readAt: "2026-12-15T00:00:00Z" }), ["fail:time"]);
  assert.deepEqual(rules({ chance: 62 }), ["fail:chance"]);
  assert.deepEqual(rules({ summary: { byRule: { chance: 2939 } } }), [], "the check's own count of chance checks is not a chance");
  assert.deepEqual(rules({ x: NaN }), ["fail:number"]);
  assert.deepEqual(rules([{ fair: 0.6 }, { fair: 0.5 }]), ["fail:devig-sum"]);
  assert.deepEqual(rules([{ fair: 0.6 }, { fair: 0.4 }]), []);
  assert.deepEqual(rules({ lo52: 10, hi52: 20, price: 15, place52: 0.9 }), ["fail:range"]);
  assert.deepEqual(rules({ lo52: 10, hi52: 20, price: 15, place52: 0.5 }), []);
  assert.deepEqual(rules({ venue: "kalshi", id: "K", bid: 45, ask: 47, price: 46 }), ["fail:bet-quote", "fail:bet-quote", "fail:bet-quote"]);
  assert.deepEqual(rules({ venue: "kalshi", id: "K", bid: 0.48, ask: 0.47, price: 0.47 }), ["fail:bet-quote"]);
  assert.deepEqual(rules({ venue: "kalshi", id: "K", bid: 0.45, ask: 0.47, price: 0.4 }), ["warn:bet-mid"]);
  assert.deepEqual(rules({ venue: "kalshi", id: "K", bid: 0.45, ask: 0.47, price: 0.46, spread: 0.05 }), ["fail:spread"]);
  assert.deepEqual(rules({ id: "a", price: 0.4, bid: 0.45, ask: 0.42 }, { bets: true }), ["fail:bet-quote"]);
  assert.deepEqual(rules({ id: "a", price: 0.4, bid: 0.45, ask: 0.42 }), []);
});

test("the spread after fees is recomputed with the series' own fee rate", () => {
  const good = spreadAfterFees("kalshi", 0.45, 0.47, 0.035)!;
  const row = { venue: "kalshi", id: "KXINX-1", bid: 0.45, ask: 0.47, price: 0.46, feeRate: 0.035, spreadAfterFees: good };
  assert.deepEqual(checkAnswer(row, NOW), []);
  const atStandard = { ...row, spreadAfterFees: spreadAfterFees("kalshi", 0.45, 0.47, null)! };
  assert.deepEqual(checkAnswer(atStandard, NOW).map((f) => f.rule), ["fee"]);
});

test("one market priced on two answers of a page: a warning past 3%, a failure past 10%", () => {
  const prices = new Map();
  checkAnswer({ id: "AAPL", kind: "equity", price: 200, change: 0 }, NOW, {}, prices, "a");
  checkAnswer({ id: "AAPL", kind: "equity", price: 201, change: 0 }, NOW, {}, prices, "b");
  assert.deepEqual(crossCheckPrices(prices), []);
  checkAnswer({ id: "AAPL", kind: "equity", price: 215, change: 0 }, NOW, {}, prices, "c");
  assert.deepEqual(crossCheckPrices(prices).map((f) => f.severity), ["warn"]);
  checkAnswer({ id: "AAPL", kind: "equity", price: 250, change: 0 }, NOW, {}, prices, "d");
  assert.deepEqual(crossCheckPrices(prices).map((f) => f.severity), ["fail"]);
});

test("the kept summary: known fields only, a level that agrees with its counts, run links on GitHub only", () => {
  const raw = { at: "2026-12-14T02:30:00Z", build: "13050aade5", level: "green", tabs: [{ tab: "futures", answers: 34, checked: 5243, fail: 1, warn: 0, extra: "x" }], checked: 5243, fail: 1, warn: 0, byRule: { quote: 4973, "bad key!": 1 }, failures: [{ tab: "futures", rule: "quote", text: "CL=F change -120%\u0007" }], runUrl: "https://example.com/run", secret: "x" };
  const s = cleanAccuracy(raw, NOW)!;
  assert.equal(s.level, "red");
  assert.deepEqual(Object.keys(s.byRule), ["quote"]);
  assert.equal(s.runUrl, null);
  assert.equal(s.failures[0].text, "CL=F change -120%");
  assert.equal((s as Record<string, unknown>).secret, undefined);
  assert.equal(cleanAccuracy({ ...raw, checked: 0 }, NOW), null);
  assert.equal(cleanAccuracy({ ...raw, at: "2027-01-01T00:00:00Z" }, NOW), null);
  assert.equal(cleanAccuracy("no", NOW), null);
});

test("the line on Data status: red stays red, an old green turns amber, none stored is amber", () => {
  const s = cleanAccuracy({ at: "2026-12-14T02:30:00Z", build: "13050aade5", tabs: [{ tab: "futures", answers: 1, checked: 10 }], checked: 10, fail: 0, warn: 0 }, NOW)!;
  const l = accuracyLine(s, NOW);
  assert.equal(l.level, "green");
  assert.match(l.text, /^Last accuracy check of build 13050aa, 30 minutes ago: all 10 figures recomputed on 1 page agree\.$/);
  assert.equal(accuracyLine(s, NOW + 40 * 3_600_000).level, "amber");
  assert.equal(accuracyLine(null, NOW).level, "amber");
  const red = cleanAccuracy({ ...s, fail: 2, failures: [{ tab: "kalshi", rule: "fee", text: "spread after fees wrong" }] }, NOW)!;
  assert.match(accuracyLine(red, NOW).text, /2 figures wrong of 10 recomputed on 1 page \(first: kalshi, spread after fees wrong\)/);
});
