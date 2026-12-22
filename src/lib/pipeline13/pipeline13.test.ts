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
