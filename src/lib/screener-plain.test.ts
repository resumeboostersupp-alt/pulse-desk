import { test } from "node:test";
import assert from "node:assert/strict";
import { cashWords, flagCounts, flagHistory, flagHistoryWords, shortWords, signalsWords, whatHappened } from "./screener-plain.ts";
import { screenResults } from "./screen-results.ts";

test("every flag has its tested record, and none is called up or down", () => {
  for (const f of ["surge", "plunge", "high63", "low63"] as const) {
    const h = flagHistory(f);
    assert.ok(h, f);
    assert.equal(h.horizon, screenResults.horizon);
    assert.ok(h.upAfter > 0 && h.upAfter < 100);
    assert.equal(h.verdict, "no edge");
    assert.match(flagHistoryWords(h), /^higher a week later \d+ times in 100, /);
  }
});

test("the words compare with any stock and never claim a small gap", () => {
  assert.equal(flagHistoryWords({ flag: "surge", upAfter: 56, upAny: 55, cases: 10, horizon: 5, verdict: "no edge" }), "higher a week later 56 times in 100, about the same as any stock (55)");
  assert.match(flagHistoryWords({ flag: "plunge", upAfter: 50, upAny: 55, cases: 10, horizon: 5, verdict: "no edge" }), /a little less often than any stock \(55\), not enough to count/);
});

test("what happened reads as a sentence", () => {
  assert.equal(whatHappened({ flags: ["surge", "high63"], ret1: 0.061, z: 3.21 }), "Jumped 6.1% on the day, 3.2 times its usual daily move and closed at its highest price in 3 months.");
  assert.equal(whatHappened({ flags: ["low63"], ret1: -0.008, z: -0.5 }), "Fell 0.8% on the day and closed at its lowest price in 3 months.");
  assert.equal(whatHappened({ flags: ["plunge"], ret1: -0.12, z: null }), "Dropped 12.0% on the day.");
});

test("signals, short sellers, cash and counts in words", () => {
  assert.deepEqual(signalsWords({ driversAgree: null, driversDir: null }), { text: "not scored", dir: null });
  assert.deepEqual(signalsWords({ driversAgree: 4, driversDir: "bearish" }), { text: "lean down (4 agree)", dir: "down" });
  assert.deepEqual(shortWords(11.2), { text: "11.2 days · many short bets", heavy: true });
  assert.deepEqual(shortWords(null), { text: "–", heavy: false });
  assert.equal(cashWords("growing", 0.86), "up 86%");
  assert.equal(cashWords("shrinking", -0.23), "down 23%");
  assert.equal(cashWords(null, null), "–");
  assert.deepEqual(flagCounts([{ flags: ["surge", "high63"] }, { flags: ["low63"] }]), { surge: 1, plunge: 0, high63: 1, low63: 1 });
});
