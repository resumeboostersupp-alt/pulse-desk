// The roll-clean commodity direction record (2026-12-14-m6-commodity-direction-roll-clean-forward) against an
// in-memory Postgres (PGLite, every migration applied) and fake readers. No network.
//
//   node --experimental-strip-types --test src/lib/roll-clean-direction.server.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { collectRollCleanRecord, gradeRollCleanRecord, readRollCleanTally, ROLL_KIND, type RollDay } from "./roll-clean-direction.server.ts";
import { commodityItems, sessionsAfter, KIND as OLD_KIND } from "./explosive-direction-forward.server.ts";
import { explosiveDirectionLogit } from "./explosive-direction-results.ts";
import type { ExtraRow } from "./tab-extras.server.ts";
import type { AssetStore } from "./explosive-v3.ts";

const FIRST = "2026-12-15";
const reading = { r63: 0.1, r20: null, r20Prev: null, r10: null, r10Prev: null, macdUp: null, rvol: null, obvDiv: null, cmfFlat: null, squeeze: null, higherLows: null, mom12: 0.2, anomaly: null, sd: 0.012 };

function deps(day: string, d1: (id: string, k: number) => number, board: (id: string, k: number, d1: number) => number, readings = true) {
  const items = commodityItems();
  const extras: ExtraRow[] = items.map((i, k) => ({ id: i.id, symbol: i.id, name: i.id, feed: i.feed, group: "Grains", cot: null, vol20: 0.16, changes: { price: 100, lastAt: Date.parse(`${day}T21:00:00Z`), d1: d1(i.id, k), w1: 0, m1: 0, y1: 0, lo52: 80, hi52: 120, place52: 0.5, closes: 252 } }));
  const store: AssetStore = { day, at: `${day}T22:00:00Z`, rows: items.map((i) => ({ id: i.id, name: i.id, group: "commodity", barDay: day, close: 100, reading, flags: {} as never })) };
  return {
    futures: async () => extras,
    board: async () => items.map((i, k) => ({ id: i.id, price: 100, change: board(i.id, k, d1(i.id, k)), asOf: Date.parse(`${day}T21:00:00Z`) })),
    assets: async () => (readings ? store : null),
    vix: async () => null,
    logit: async () => explosiveDirectionLogit,
  };
}
const nowOf = (day: string) => new Date(`${day}T21:30:00Z`);

test("collector: nothing before the first day, written once, waits for readings; a roll is marked and the original record is untouched", async () => {
  const sql = await migratedDb();
  const flat = (_: string, k: number) => (k % 2 ? 0.01 : -0.01);
  assert.match(await collectRollCleanRecord(sql, { now: nowOf("2026-12-14"), deps: deps("2026-12-14", flat, (_i, _k, x) => x) }), /first record is 2026-12-15/);
  assert.match(await collectRollCleanRecord(sql, { now: nowOf(FIRST), deps: deps(FIRST, flat, (_i, _k, x) => x, false) }), /not written yet/);
  // The first item rolls on the first day: bars +3.86%, board -0.06%.
  const d1 = (_: string, k: number) => (k === 0 ? 0.0386 : 0.001);
  const board = (_: string, k: number, x: number) => (k === 0 ? -0.0006 : x);
  assert.match(await collectRollCleanRecord(sql, { now: nowOf(FIRST), deps: deps(FIRST, d1, board) }), /1 roll days, 0 calls written for 2026-12-15/);
  assert.match(await collectRollCleanRecord(sql, { now: nowOf(FIRST), deps: deps(FIRST, d1, board) }), /already written/);
  const [rec] = await sql<{ detail: RollDay }>`select detail from estimates where kind = ${ROLL_KIND} and slot = ${FIRST}`;
  const parsed = (typeof rec.detail === "string" ? JSON.parse(rec.detail) : rec.detail) as RollDay;
  assert.equal(parsed.rows[0].roll, true);
  assert.equal(parsed.rows[0].s, 0);
  assert.ok(parsed.rows.slice(1).every((r) => r.roll === false && r.sd == null && r.s === 0), "no sd before 15 clean sessions");
  const [old] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${OLD_KIND}`;
  assert.equal(old.n, 0);
});

test("after 15 clean sessions an event is called; graded across a roll from the board's change; tallied", async () => {
  const sql = await migratedDb();
  let day = FIRST;
  const days: string[] = [];
  for (let k = 0; k < 30; k++) {
    days.push(day);
    day = sessionsAfter(day, 1);
  }
  const eventDay = days[16];
  const rollDay = days[19];
  for (const d of days) {
    const d1 = (_: string, k: number) => (k === 0 && d === eventDay ? 0.04 : k === 0 && d === rollDay ? 0.05 : d.endsWith("5") || d.endsWith("7") || d.endsWith("9") || d.endsWith("1") || d.endsWith("3") ? 0.01 : -0.01);
    const board = (_: string, k: number, x: number) => (k === 0 && d === rollDay ? 0.002 : x);
    assert.match(await collectRollCleanRecord(sql, { now: nowOf(d), deps: deps(d, d1, board) }), /written for/);
  }
  const [ev] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${ROLL_KIND} and slot = ${eventDay}`;
  const evRec = (typeof ev.detail === "string" ? JSON.parse(ev.detail) : ev.detail) as RollDay;
  const first = evRec.rows[0];
  assert.equal(first.s, 1, "4% against a 1% sd is an event");
  const passed = explosiveDirectionLogit.judge.some((c) => c.cls === "commodity" && c.h === 10 && c.verdict === "PASSED");
  assert.equal(first.call !== 0, passed);
  // Grade everything due by the last day.
  const late = new Date(`${days[29]}T23:30:00Z`);
  for (let k = 0; k < 40; k++) if (/nothing due|waiting/.test(await gradeRollCleanRecord(sql, { now: late }))) break;
  const tally = await readRollCleanTally(sql, days[29]);
  assert.equal(tally.rollDays, 1);
  assert.equal(tally.verdict, "running");
  if (passed && first.call) {
    assert.equal(tally.calls, 1);
  }
});
