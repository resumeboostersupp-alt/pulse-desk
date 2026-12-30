// kpm156: when the version 2 record is written and how it is judged, on made-up rows.
import test from "node:test";
import assert from "node:assert/strict";
import { cellOf, dayDue, gradeMarks, paid, toWrite, type Mark } from "./record.ts";
import { feePerShare } from "../bet-value.ts";

const mark = (o: Partial<Mark> = {}): Mark => ({ venue: "polymarket", eventId: "E", day: "2027-01-10", outcomeId: "x", label: "", closesAt: "2027-02-01T00:00:00.000Z", one: 0.6, two: 0.7, bid: 0.49, ask: 0.51, quoteAt: null, feeRate: 0, leanOne: null, leanTwo: "yes", sources: [{ source: "crypto", kind: "reference", asOf: null, chance: 0.7 }], ...o });

test("once a day from 14:00 UTC; a question the first day, and once more the first later day it leans", () => {
  assert.equal(dayDue(Date.parse("2030-01-02T13:59:00Z"), null), null);
  assert.equal(dayDue(Date.parse("2030-01-02T14:00:00Z"), "2030-01-01"), "2030-01-02");
  assert.equal(dayDue(Date.parse("2030-01-02T18:00:00Z"), "2030-01-02"), null);
  const flat = mark({ leanTwo: null }), lean = mark({ outcomeId: "y" });
  assert.equal(toWrite([flat], new Map()).length, 1);
  assert.equal(toWrite([flat], new Map([["polymarket|E", { leaned: false }]])).length, 0);
  assert.equal(toWrite([flat, lean], new Map([["polymarket|E", { leaned: false }]])).length, 2);
  assert.equal(toWrite([flat, lean], new Map([["polymarket|E", { leaned: true }]])).length, 0);
});

test("a lean pays its result less the price and the fee, on either side", () => {
  const k = mark({ venue: "kalshi", feeRate: null });
  assert.ok(Math.abs(paid(k, "yes", true)! - (1 - 0.51 - feePerShare("kalshi", 0.51, null))) < 1e-12);
  assert.ok(Math.abs(paid(k, "no", true)! - (0 - 0.51 - feePerShare("kalshi", 0.51, null))) < 1e-12);
  assert.equal(paid(k, null, true), null);
  assert.equal(paid(mark({ ask: null }), "yes", true), null);
});

test("one question is one unit; rows without a result or a version 1 chance are left out and counted", () => {
  const rows = [
    mark({ outcomeId: "a", one: 0.5, two: 1 }), mark({ outcomeId: "b", one: 0.5, two: 0, leanTwo: null }), mark({ outcomeId: "c", one: null }), mark({ outcomeId: "d" }),
    mark({ outcomeId: "a", day: "2027-01-12", one: 1, two: 0 }), mark({ eventId: "late", outcomeId: "z", closesAt: "2027-06-16T00:00:00.000Z" }),
  ];
  const g = gradeMarks(rows, new Map([["polymarket|a", true], ["polymarket|b", false], ["polymarket|c", false]]));
  assert.deepEqual([g.rows, g.questions, g.noVersionOne, g.noResult], [5, 1, 1, 1]);
  assert.deepEqual([g.A.questions, g.A.mean, g.A.verdict], [1, 0.25, "too few to tell"]);
  // B: a won (1 less 0.51), c lost (0 less 0.51); d has no result; the later day is not read.
  assert.ok(Math.abs(g.B.mean! - (0.49 - 0.51) / 2) < 1e-9);
  assert.equal(g.by.reference.A.questions, 1);
});

test("the bars: 2.24 errors, both halves, enough questions and dates", () => {
  const units = (f: (i: number) => number, n = 400) => Array.from({ length: n }, (_, i) => ({ v: f(i), date: new Date(Date.UTC(2027, 0, 1 + (i % 80))).toISOString().slice(0, 10) }));
  const noise = (i: number) => ((i * 7919) % 101) / 101 - 0.5;
  assert.equal(cellOf(units((i) => 0.2 + noise(i)), 300).verdict, "passed");
  assert.equal(cellOf(units((i) => noise(i) / 10 - 0.05), 300).verdict, "no");
  assert.equal(cellOf(units((i) => (i % 80 < 40 ? 0.5 : -0.05) + noise(i) / 10), 300).verdict, "no", "one half below zero");
  assert.equal(cellOf(units((i) => 0.2 + noise(i), 299), 300).verdict, "too few to tell");
  assert.equal(cellOf(units(() => 0.2).map((u) => ({ ...u, date: "2027-01-01" })), 300).verdict, "too few to tell");
});
