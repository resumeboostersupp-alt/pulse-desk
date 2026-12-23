// The roll-clean commodity direction record's pure rules (2026-12-14-m6-commodity-direction-roll-clean-forward).
// No database, no network.
//
//   node --experimental-strip-types --test src/lib/roll-clean-direction.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { binomTail, dayFactor, gradeRollDay, rollCheck, rollCleanEvent, rollCleanSd, rollRows, rollTally, H, ROLL_ID, SD_MIN, type RollDay, type RollRow } from "./roll-clean-direction.server.ts";
import { previousSession } from "./nyse-calendar.ts";
import { sessionsAfter } from "./explosive-direction-forward.server.ts";
import { explosiveDirectionLogit } from "./explosive-direction-results.ts";
import type { ExtraRow } from "./tab-extras.server.ts";
import type { AssetStore } from "./explosive-v3.ts";

const DAY = "2026-12-15";
// 21:30 UTC is 16:30 New York: the futures trade date of 12-15 is still open, so the board's change is live.
const NOW = Date.parse(`${DAY}T21:30:00Z`);
const at = Date.parse(`${DAY}T21:00:00Z`);
const row = (id: string, d1: number, price = 100, place52 = 0.5): ExtraRow => ({ id, symbol: id, name: id, feed: id, group: "Grains", cot: null, vol20: 0.16, changes: { price, lastAt: at, d1, w1: 0, m1: 0, y1: 0, lo52: 80, hi52: 120, place52, closes: 252 } });
const reading = { r63: 0.1, r20: null, r20Prev: null, r10: null, r10Prev: null, macdUp: null, rvol: null, obvDiv: null, cmfFlat: null, squeeze: null, higherLows: null, mom12: 0.2, anomaly: null, sd: 0.012 };
const store = (ids: string[]): AssetStore => ({ day: DAY, at: `${DAY}T22:00:00Z`, rows: ids.map((id) => ({ id, name: id, group: "commodity", barDay: DAY, close: 100, reading, flags: {} as never })) });

/** n earlier sessions of a contract with alternating ±1% clean returns (sd about 1%). */
function history(id: string, n: number, roll: (k: number) => boolean = () => false): Map<string, Map<string, RollRow>> {
  const m = new Map<string, RollRow>();
  let d = DAY;
  for (let k = 0; k < n; k++) {
    d = previousSession(d);
    const x = k % 2 ? 0.01 : -0.01;
    m.set(d, { id, close: 100, barD1: roll(k) ? 0.05 : x, boardD1: x, boardLive: true, roll: roll(k), sd: null, s: 0, p: null, call: 0 });
  }
  return new Map([[id, m]]);
}

test("ZC=F on 2026-12-14: the bars' +3.86% against the board's -0.06% for the same print is a roll day, and never an event", () => {
  const r = row("ZC=F", 0.0386, 444);
  const c = rollCheck(r, { id: "ZC=F", price: 444, change: -0.0006, asOf: at }, NOW);
  assert.equal(c.roll, true);
  assert.equal(c.boardD1, -0.0006);
  assert.equal(c.boardLive, true);
  assert.equal(rollCleanEvent({ ...c, sd: 0.001 }, 0.99), 0, "a roll day is never an event, not even at the year's edge");
});

test("the roll tolerance is the registered 0.2 points; another print or no board quote leaves the day unchecked", () => {
  assert.equal(rollCheck(row("CL=F", 0.0119), { id: "CL=F", price: 100, change: 0.01 }, NOW).roll, false);
  assert.equal(rollCheck(row("CL=F", 0.0121), { id: "CL=F", price: 100, change: 0.01 }, NOW).roll, true);
  assert.equal(rollCheck(row("CL=F", 0.01), { id: "CL=F", price: 101, change: 0.01 }, NOW).roll, null, "0.99% apart is not the same print");
  assert.equal(rollCheck(row("CL=F", 0.01), undefined, NOW).roll, null);
  // Read after 18:00 New York on the print's trade date, a settled session's change may be against its own last trade.
  assert.equal(rollCheck(row("CL=F", 0.01), { id: "CL=F", price: 100, change: 0.01, asOf: at }, Date.parse(`${DAY}T23:30:00Z`)).boardLive, false);
});

test("sd: roll days and missing sessions are left out; fewer than 15 usable gives no sd and so no event", () => {
  const today = { barD1: 0.001, roll: false as const };
  const full = rollCleanSd(DAY, today, history("CL=F", 19).get("CL=F")!);
  assert.ok(full != null && full > 0.009 && full < 0.011, String(full));
  // The 5% roll jumps do not enter: the same sd with 3 roll days among the 19.
  const rolled = rollCleanSd(DAY, today, history("CL=F", 19, (k) => k < 3).get("CL=F")!);
  assert.ok(rolled != null && rolled < 0.012, String(rolled));
  assert.equal(rollCleanSd(DAY, today, history("CL=F", SD_MIN - 2).get("CL=F")!), null);
  assert.equal(rollCleanSd(DAY, today, history("CL=F", 19, (k) => k < 6).get("CL=F")!), null, "13 + today < 15");
});

test("rows: an event on the board's change against the roll-clean sd; the stored fit's call only with the after-close reading", () => {
  const extras = [row("CL=F", 0.03), row("GC=F", 0.03), row("ZC=F", 0.0386, 444)];
  const board = [{ id: "CL=F", price: 100, change: 0.03 }, { id: "GC=F", price: 100, change: 0.03 }, { id: "ZC=F", price: 444, change: -0.0006 }];
  const hist = new Map([...history("CL=F", 19), ...history("GC=F", 19), ...history("ZC=F", 19)]);
  const rows = rollRows(DAY, NOW, extras, board, hist, store(["CL=F"]), 0.5, explosiveDirectionLogit);
  const cl = rows.find((r) => r.id === "CL=F")!;
  assert.equal(cl.s, 1);
  const passed = explosiveDirectionLogit.judge.some((c) => c.cls === "commodity" && c.h === 10 && c.verdict === "PASSED");
  assert.equal(cl.call !== 0, passed);
  assert.equal(rows.find((r) => r.id === "GC=F")!.call, 0, "no reading, no call");
  const zc = rows.find((r) => r.id === "ZC=F")!;
  assert.equal(zc.roll, true);
  assert.equal(zc.s, 0);
  // With no history the first sessions make no events at all.
  assert.ok(rollRows(DAY, NOW, extras, board, new Map(), store(["CL=F"]), 0.5, explosiveDirectionLogit).every((r) => r.s === 0));
});

test("grading chains the 10 sessions, a roll day by the board's change, and leaves a session it cannot chain ungraded", () => {
  const rec: RollDay = { registerId: ROLL_ID, day: DAY, fitAt: "t", rows: [{ id: "ZC=F", close: 430, barD1: 0.03, boardD1: 0.03, boardLive: true, roll: false, sd: 0.01, s: 1, p: 0.6, call: 1 }] };
  const mk = (k: number, x: Partial<RollRow>): RollDay => ({ registerId: ROLL_ID, day: sessionsAfter(DAY, k + 1), fitAt: "t", rows: [{ id: "ZC=F", close: 0, barD1: 0.01, boardD1: 0.01, boardLive: true, roll: false, sd: null, s: 0, p: null, call: 0, ...x }] });
  const after = Array.from({ length: H }, (_, k) => mk(k, k === 4 ? { barD1: 0.0386, boardD1: -0.0006, roll: true } : {}));
  const g = gradeRollDay(rec, after);
  assert.equal(g.calls.length, 1);
  assert.ok(Math.abs(g.calls[0].r - (1.01 ** 9 * 0.9994 - 1)) < 1e-12, "the roll's +3.86% jump is not in the return");
  const late = after.map((d, k) => (k === 4 ? mk(k, { barD1: 0.0386, boardD1: -0.0006, roll: true, boardLive: false }) : d));
  assert.deepEqual(gradeRollDay(rec, late).ungraded, ["ZC=F"]);
  assert.deepEqual(gradeRollDay(rec, after.map((d, k) => (k === 7 ? null : d))).ungraded, ["ZC=F"]);
  assert.equal(dayFactor(undefined), null);
});

test("tally: one call per commodity per 10 sessions, the always-continue baseline, the old record's events on roll days, the verdict", () => {
  const days: Array<{ rec: RollDay; graded: { day: string; calls: Array<{ id: string; call: 1 | -1; s: 1 | -1; r: number }>; ungraded: string[] } | null }> = [];
  let d = DAY;
  for (let k = 0; k < 30; k++) {
    days.push({ rec: { registerId: ROLL_ID, day: d, fitAt: "t", rows: [{ id: "CL=F", close: 1, barD1: 0, boardD1: 0, boardLive: true, roll: k === 3, sd: null, s: 1, p: 0.4, call: -1 }] }, graded: { day: d, calls: [{ id: "CL=F", call: -1, s: 1, r: -0.02 }], ungraded: [] } });
    d = sessionsAfter(d, 1);
  }
  const t = rollTally(days, [{ day: days[3].rec.day, id: "CL=F" }, { day: days[4].rec.day, id: "CL=F" }], "2027-01-31");
  assert.equal(t.calls, 3, "sessions 0, 10 and 20");
  assert.equal(t.correct, 3);
  assert.equal(t.continueShare, 0);
  assert.equal(t.rollDays, 1);
  assert.equal(t.oldEventsOnRollDays, 1);
  assert.equal(t.verdict, "running");
  assert.equal(rollTally(days, [], "2027-12-31").verdict, "TOO FEW TO TELL");
});

test("the exact binomial tail", () => {
  assert.ok(Math.abs(binomTail(0, 10) - 1) < 1e-12);
  assert.ok(Math.abs(binomTail(10, 10) - 1 / 1024) < 1e-12);
  assert.ok(Math.abs(binomTail(8, 10) - 56 / 1024) < 1e-12);
  assert.ok(binomTail(70, 120) < 0.05 && binomTail(68, 120) > 0.05);
});
