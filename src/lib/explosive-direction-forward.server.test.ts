// The commodity direction forward record (2026-12-07-explosive-direction-commodity-forward) against an in-memory
// Postgres (PGLite, every migration applied) and fake readers. No network.
//
//   node --experimental-strip-types --test src/lib/explosive-direction-forward.server.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./test-pglite.ts";
import { collectDirectionRecord, commodityItems, directionRows, gradeDirection, gradeDirectionRecord, isEventRow, readDirectionTally, sessionsAfter, KIND, type DirDay } from "./explosive-direction-forward.server.ts";
import { explosiveDirectionLogit } from "./explosive-direction-results.ts";
import type { ExtraRow } from "./tab-extras.server.ts";
import type { AssetStore } from "./explosive-v3.ts";

const DAY = "2026-12-08";
const at = (d: string) => Date.parse(`${d}T21:00:00Z`);
const row = (id: string, d1: number, price = 100, day = DAY): ExtraRow => ({ id, symbol: id, name: id, feed: `${id}=F`, group: "Energy", cot: null, vol20: 0.16, changes: { price, lastAt: at(day), d1, w1: 0, m1: 0, y1: 0, lo52: 80, hi52: 120, place52: 0.5, closes: 252 } });
const reading = { r63: 0.1, r20: null, r20Prev: null, r10: null, r10Prev: null, macdUp: null, rvol: null, obvDiv: null, cmfFlat: null, squeeze: null, higherLows: null, mom12: 0.2, anomaly: null, sd: 0.012 };
const store = (day: string, ids: string[]): AssetStore => ({ day, at: `${day}T22:00:00Z`, rows: ids.map((id) => ({ id: `${id}=F`, name: id, group: "commodity", barDay: day, close: 100, reading, flags: {} as never })) });

test("the event is the list's rule from the Futures tab's figures", () => {
  // 16% a year is about 1% a day: 3% is an event, 1% is not; a year's-edge close is.
  assert.equal(isEventRow(row("CL", 0.03)), 1);
  assert.equal(isEventRow(row("CL", -0.03)), -1);
  assert.equal(isEventRow(row("CL", 0.01)), 0);
  assert.equal(isEventRow({ ...row("CL", 0.01), changes: { ...row("CL", 0.01).changes, place52: 0.99 } }), 1);
  assert.ok(commodityItems().every((i) => !["ES", "ZN", "6E", "BTC"].includes(i.id)));
});

test("rows: a call only after an event and only with the after-close reading", () => {
  const extras = [{ ...row("CL", 0.03), id: "CL=F" }, { ...row("GC", 0.03), id: "GC=F" }, { ...row("SI", 0.005), id: "SI=F" }];
  const rows = directionRows(DAY, extras, store(DAY, ["CL"]), 0.5, explosiveDirectionLogit);
  const passed = explosiveDirectionLogit.judge.some((c) => c.cls === "commodity" && c.h === 10 && c.verdict === "PASSED");
  const cl = rows.find((r) => r.id === "CL=F")!;
  assert.equal(cl.s, 1);
  assert.equal(cl.call !== 0, passed);
  assert.equal(rows.find((r) => r.id === "GC=F")!.call, 0, "no reading, no call");
  assert.equal(rows.find((r) => r.id === "SI=F")!.s, 0);
  // A reading from another day is not used.
  assert.equal(directionRows(DAY, extras, store("2026-12-05", ["CL"]), 0.5, explosiveDirectionLogit).find((r) => r.id === "CL=F")!.call, 0);
});

test("grading reads the record written 10 sessions later", () => {
  const rec: DirDay = { registerId: "x", day: DAY, fitAt: "t", rows: [{ id: "CL=F", close: 100, s: 1, p: 0.6, call: 1 }, { id: "GC=F", close: 100, s: -1, p: 0.6, call: -1 }, { id: "SI=F", close: 50, s: 0, p: null, call: 0 }] };
  const later: DirDay = { ...rec, day: sessionsAfter(DAY, 10), rows: [{ id: "CL=F", close: 110, s: 0, p: null, call: 0 }, { id: "SI=F", close: 55, s: 0, p: null, call: 0 }] };
  const g = gradeDirection(rec, later);
  assert.deepEqual(g.calls.map((c) => [c.id, Math.round(c.r * 100) / 100]), [["CL=F", 0.1]]);
});

test("collector: written once after the close, waits for readings, graded from the later record", async () => {
  const sql = await migratedDb();
  const extras = (day: string, d1: number, price: number) => commodityItems().map((i, k) => ({ ...row(i.id, k === 0 ? d1 : 0.001, price, day), id: i.id, feed: i.feed }));
  const ids = commodityItems().map((i) => i.id.replace("=F", ""));
  const deps = (day: string, d1: number, price: number, readings = true) => ({ futures: async () => extras(day, d1, price), assets: async () => (readings ? store(day, ids) : null), vix: async () => null, logit: async () => explosiveDirectionLogit });
  const now = new Date("2026-12-08T22:30:00Z");
  assert.match(await collectDirectionRecord(sql, { now, deps: deps(DAY, 0.04, 100, false) }), /not written yet/);
  assert.match(await collectDirectionRecord(sql, { now, deps: deps(DAY, 0.04, 100) }), /written for 2026-12-08/);
  assert.match(await collectDirectionRecord(sql, { now, deps: deps(DAY, 0.04, 100) }), /already written/);
  assert.match(await collectDirectionRecord(sql, { now: new Date("2026-12-09T15:00:00Z"), deps: deps(DAY, 0.04, 100) }), /waiting for the close|has shut/);
  const later = sessionsAfter(DAY, 10);
  const due = new Date(`${later}T23:30:00Z`);
  assert.match(await gradeDirectionRecord(sql, { now: due }), /waiting for the .* record/);
  assert.match(await collectDirectionRecord(sql, { now: new Date(`${later}T22:30:00Z`), deps: deps(later, 0.001, 105) }), /written for/);
  assert.match(await gradeDirectionRecord(sql, { now: due }), /graded/);
  const t = await readDirectionTally(sql);
  assert.equal(t.written, 2);
  assert.equal(t.graded, 1);
  const [rec] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${KIND}`;
  assert.equal(rec.n, 2);
});
