import assert from "node:assert/strict";
import { test } from "node:test";
import { eventKey, pickRows, quarterlyRevenue } from "./feed-math.ts";

test("a quarter is never compared with the year-to-date total filed beside it", () => {
  const quarters = quarterlyRevenue([
    { start: "2026-01-01", end: "2026-03-31", val: 100, form: "10-Q", fp: "Q1" },
    { start: "2026-04-01", end: "2026-06-30", val: 110, form: "10-Q", fp: "Q2" },
    { start: "2026-01-01", end: "2026-06-30", val: 210, form: "10-Q", fp: "Q2" },
    { start: "2026-01-01", end: "2026-09-30", val: 331, form: "10-Q", fp: "Q3" },
    { start: "2026-07-01", end: "2026-09-30", val: 121, form: "10-Q", fp: "Q3" },
  ]);
  assert.deepEqual(quarters.map((q) => q.val), [100, 110, 121]);
});

test("the fourth quarter is the full year minus nine months", () => {
  const quarters = quarterlyRevenue([
    { start: "2025-07-01", end: "2025-09-30", val: 90, form: "10-Q" },
    { start: "2025-01-01", end: "2025-09-30", val: 260, form: "10-Q" },
    { start: "2025-01-01", end: "2025-12-31", val: 360, form: "10-K" },
  ]);
  assert.deepEqual(quarters.at(-1), { end: "2025-12-31", val: 100, form: "10-K" });
});

test("a restated figure replaces the one first filed", () => {
  const quarters = quarterlyRevenue([
    { start: "2026-01-01", end: "2026-03-31", val: 100, form: "10-Q", filed: "2026-04-30" },
    { start: "2026-01-01", end: "2026-03-31", val: 98, form: "10-Q", filed: "2027-04-30" },
  ]);
  assert.equal(quarters[0].val, 98);
});

test("events sort by date across a month and a year boundary", () => {
  const ids = ["KXHIGHCHI-26DEC01", "KXHIGHCHI-26NOV30", "KXHIGHCHI-27JAN02", "KXHIGHCHI-26NOV29"];
  assert.deepEqual([...ids].sort((a, b) => eventKey(a) - eventKey(b)), ["KXHIGHCHI-26NOV29", "KXHIGHCHI-26NOV30", "KXHIGHCHI-26DEC01", "KXHIGHCHI-27JAN02"]);
  assert.ok(eventKey("KXGTEMP-26") < eventKey("KXGTEMP-2027"));
  assert.ok(eventKey("KXCPIYOY-26NOV") < eventKey("KXCPIYOY-26DEC"));
});

const row = (label: string, crowd: number) => ({ label, crowd, volume: 0 });

test("a card keeps the crowd favorite when it is the warmest bucket", () => {
  const picked = pickRows([row("43° or below", 0.01), row("44° to 45°", 0.01), row("46° to 47°", 0.03), row("48° to 49°", 0.1), row("50° to 51°", 0.25), row("52° or above", 0.6)]);
  assert.equal(picked.length, 4);
  assert.ok(picked.some((r) => r.label === "52° or above"));
});

test("a ladder of thresholds is centred where the price crosses 50%", () => {
  const picked = pickRows([row("Above 1", 0.97), row("Above 2", 0.9), row("Above 3", 0.7), row("Above 4", 0.4), row("Above 5", 0.1), row("Above 6", 0.02)]);
  assert.deepEqual(picked.map((r) => r.label), ["Above 3", "Above 4", "Above 5", "Above 6"]);
});
