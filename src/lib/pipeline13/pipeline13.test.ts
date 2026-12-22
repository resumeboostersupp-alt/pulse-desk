// pipeline13, pure parts: history waits for the other lanes' unspent shares of today (Marketstack), and the
// conflicting-copies and newest-bar judges.
//   node --experimental-strip-types --test src/lib/pipeline13/pipeline13.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { historyDayFor, laneDayCap, planBudget, KEPT_FROM_HISTORY } from "../marketstack.ts";

const budget = planBudget("professional", "symbol", { us: 12_907, world: 60, histTodo: 71_786, rotate: 49_032 });

test("history no longer spends the closes' and the realtime pass's share of today (read 12-22: 5,197 spent by 05:15 UTC, realtime 0 all month)", () => {
  assert.equal(budget.phase, "backfill");
  const kept = KEPT_FROM_HISTORY.reduce((s, l) => s + laneDayCap(budget.lanes[l]), 0);
  // 00:30 UTC on a session day, nothing spent yet: history may take today's cap less every kept share.
  const early = historyDayFor({ laneMonth: budget.lanes.history, dayCap: 5_197, lanes: budget.lanes, usedToday: {}, usedTodayAll: 0, sessionDay: true, hourUtc: 0 });
  assert.equal(early.kept, kept);
  assert.equal(early.day, 5_197 - kept);
  assert.ok(early.day > 0 && early.day < 5_197);
  // The closes spent their share: only what is still unspent stays kept.
  const daily = laneDayCap(budget.lanes.daily);
  const after = historyDayFor({ laneMonth: budget.lanes.history, dayCap: 5_197, lanes: budget.lanes, usedToday: { daily }, usedTodayAll: daily, sessionDay: true, hourUtc: 4 });
  assert.equal(after.kept, kept - daily);
  assert.equal(after.day, 5_197 - daily - (kept - daily));
  // A weekend keeps nothing for the realtime pass; from 22:00 UTC nothing is kept at all.
  const weekend = historyDayFor({ laneMonth: budget.lanes.history, dayCap: 5_197, lanes: budget.lanes, usedToday: {}, usedTodayAll: 0, sessionDay: false, hourUtc: 3 });
  assert.equal(weekend.kept, kept - laneDayCap(budget.lanes.realtime));
  const late = historyDayFor({ laneMonth: budget.lanes.history, dayCap: 5_197, lanes: budget.lanes, usedToday: { history: 1_000 }, usedTodayAll: 1_200, sessionDay: true, hourUtc: 22 });
  assert.deepEqual(late, { day: 5_197 - 200, kept: 0 });
  // Never below zero, never above the month's lane.
  assert.equal(historyDayFor({ laneMonth: 10, dayCap: 5_197, lanes: budget.lanes, usedToday: {}, usedTodayAll: 0, sessionDay: true, hourUtc: 23 }).day, 10);
  assert.equal(historyDayFor({ laneMonth: budget.lanes.history, dayCap: 100, lanes: budget.lanes, usedToday: {}, usedTodayAll: 0, sessionDay: true, hourUtc: 1 }).day, 0);
});

import { guardDayChange, judgeCopies, judgeJump, skipForRatings, type PriceChecks } from "./price-checks.ts";
import { sessionsBetween } from "../nyse-calendar.ts";
const near = (a: string, b: string) => (a < b ? sessionsBetween(a, b) : sessionsBetween(b, a));

test("a newest-bar jump: an unlisted reverse split, a listed one, a real move, one-tick noise and an uncertain one", () => {
  // CDT-like: 0.019 to 1.35 (71x), shares traded fell from ~2.5M to 40k (money about the same).
  const rs = judgeJump({ day: "2026-12-21", before: 0.019, after: 1.35, volAfter: 40_000, volBefore: [2_500_000, 3_000_000, 2_000_000, 2_600_000, 2_400_000], splits: [], daysNear: near });
  assert.equal(rs.verdict, "share change not listed");
  // SXTC: Marketstack lists 0.04 (1-for-25) on 12-21; 0.0252 to 0.709 is 28x, within 25% of 25.
  assert.equal(judgeJump({ day: "2026-12-21", before: 0.0252, after: 0.709, volAfter: null, volBefore: [], splits: [{ day: "2026-12-21", ratio: 0.04 }], daysNear: near }).verdict, "listed split");
  // A real 4x with shares traded 20x.
  assert.equal(judgeJump({ day: "2026-12-21", before: 1, after: 4, volAfter: 2_000_000, volBefore: [100_000, 100_000, 90_000, 110_000, 100_000], splits: [], daysNear: near }).verdict, "real move");
  assert.equal(judgeJump({ day: "2026-12-21", before: 0.0001, after: 0.0016, volAfter: 1, volBefore: [1], splits: [], daysNear: near }).verdict, "one-tick noise");
  assert.equal(judgeJump({ day: "2026-12-21", before: 0.5, after: 2, volAfter: null, volBefore: [], splits: [], daysNear: near }).verdict, "uncertain");
  // A fall of 25x with the money traded about the same: a split no list holds; a crash with the money traded 40x is not one.
  assert.equal(judgeJump({ day: "2026-12-21", before: 25, after: 1, volAfter: 2_500_000, volBefore: [100_000, 100_000, 100_000, 100_000, 100_000], splits: [], daysNear: near }).verdict, "share change not listed");
  assert.equal(judgeJump({ day: "2026-12-21", before: 4, after: 1, volAfter: 16_000_000, volBefore: [100_000, 100_000, 100_000, 100_000, 100_000], splits: [], daysNear: near }).verdict, "uncertain");
});

test("two copies: another store settles them; a pack step that is a share change sides with the pack; else uncertain", () => {
  assert.equal(judgeCopies("X", { day: "2026-12-18", row: 151.7, pack: 15.17, others: [{ store: "Marketstack", day: "2026-12-17", close: 152.1 }], packJump: null }).verdict, "row right");
  assert.equal(judgeCopies("X", { day: "2026-12-18", row: 151.7, pack: 15.17, others: [{ store: "closes_daily", day: "2026-12-18", close: 15.2 }], packJump: null }).verdict, "pack right");
  const step = judgeJump({ day: "2026-12-14", before: 0.006, after: 0.112, volAfter: 10_000, volBefore: [400_000, 380_000, 500_000, 420_000, 390_000], splits: [], daysNear: near });
  assert.equal(step.verdict, "share change not listed");
  assert.equal(judgeCopies("MECPF", { day: "2026-12-18", row: 0.005, pack: 0.11, others: [], packJump: step }).verdict, "pack right");
  const u = judgeCopies("GLTR", { day: "2026-12-18", row: 151.7, pack: 15.17, others: [], packJump: null });
  assert.equal(u.verdict, "uncertain");
  const checks: PriceChecks = { at: "", rule: "", jumps: { CDT: { ...judgeJump({ day: "2026-12-21", before: 0.019, after: 1.35, volAfter: 40_000, volBefore: [2_500_000], splits: [], daysNear: near }) } }, copies: { GLTR: u } };
  const g = guardDayChange("GLTR", 151.7, 154.23, "2026-12-18", checks);
  assert.equal(g.change, null);
  assert.match(g.note ?? "", /Uncertain price: two Yahoo copies of 2026-12-18 disagree 10x \(151\.7 on the every-stock list, 15\.17/);
  assert.match(skipForRatings("GLTR", checks) ?? "", /Uncertain price/);
  const cdt = guardDayChange("CDT", 1.35, 0.019, "2026-12-21", checks);
  assert.equal(cdt.change, null);
  assert.match(cdt.note ?? "", /71\.05x .*reverse split no list holds yet\. It is not counted as a gain/);
  // Before any census: a >3x move still shows no day change, and says it is unchecked; an ordinary move is untouched.
  assert.match(guardDayChange("QNME", 2.91, 0.057, "2026-12-21", null).note ?? "", /not yet checked/);
  assert.equal(guardDayChange("ABSI", 8.97, 8.94, "2026-12-21", null).change, 8.97 / 8.94 - 1);
  assert.equal(skipForRatings("ABSI", checks), null);
});
