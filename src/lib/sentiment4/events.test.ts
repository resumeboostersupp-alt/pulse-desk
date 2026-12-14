import { test } from "node:test";
import assert from "node:assert/strict";
import { bandOf, eventCell, eventSession, eventTally, gradeEvents, pickEvents, type EventDay } from "./events.ts";

test("an item belongs to the first session whose close is after its first fetch", () => {
  assert.equal(eventSession("2026-12-15T14:00:00Z"), "2026-12-15");
  assert.equal(eventSession("2026-12-15T21:30:00Z"), "2026-12-16");
  assert.equal(eventSession("2026-12-19T12:00:00Z"), "2026-12-21", "Saturday goes to Monday");
});

test("pickEvents: kinds, bands, one per (ticker, kind) within the gap, earliest first", () => {
  const c = (id: string, fetched: string, ticker: string, kinds: string[], stance: "positive" | "negative" | "neutral" = "negative", cap: number | null = 50_000) => ({ id, title: id, fetched, ticker, kinds, stance, cap });
  const ev = pickEvents("2026-12-15", [c("b", "2026-12-15T15:00:00Z", "AAA", ["rating"]), c("a", "2026-12-15T13:00:00Z", "AAA", ["rating", "guidance"], "positive"), c("x", "2026-12-15T13:00:00Z", "BBB", ["earnings"]), c("y", "2026-12-15T13:00:00Z", "CCC", ["legal"], "neutral", null), c("z", "2026-12-15T13:00:00Z", "DDD", ["fda"])], new Set(["DDD|fda"]));
  assert.deepEqual(ev.map((e) => [e[0], e[1], e[3], e[4], e[5]]), [["AAA", "rating", 1, "mid", "a"], ["AAA", "guidance", 1, "mid", "a"]]);
  assert.equal(bandOf(5_000), "small");
  assert.equal(bandOf(500_000), "large");
});

test("CAR against SPY from the close before the event session, and the cell signs and nets it", () => {
  const rec: EventDay = { day: "2026-12-16", writtenAt: "", version: 1, events: [["AAA", "rating", "2026-12-16T13:00:00Z", -1, "mid", "n1"], ["BBB", "rating", "2026-12-16T13:00:00Z", 0, "mid", "n2"]] };
  const closes = new Map([
    ["SPY", new Map([["2026-12-15", 100], ["2026-12-16", 101], ["2026-12-22", 102]])],
    ["AAA", new Map([["2026-12-15", 50], ["2026-12-16", 45], ["2026-12-22", 46]])],
    ["BBB", new Map([["2026-12-15", 10], ["2026-12-16", 10]])],
  ]);
  const out = gradeEvents(rec, closes, "x");
  assert.equal(out.car[1][0], Math.round((45 / 50 - 1.01) * 1e5) / 1e5);
  assert.equal(out.car[5][0], Math.round((46 / 50 - 1.02) * 1e5) / 1e5);
  assert.equal(out.car[5][1], null);
  const cell = eventCell("t", [{ rec, out }], 1, () => true);
  assert.equal(cell.events, 1);
  assert.equal(cell.meanNet, Math.round((0.11 - 0.002) * 1e5) / 1e5);
  assert.equal(cell.unsignedNeutral, Math.round((1 - 1.01) * 1e5) / 1e5);
  assert.equal(cell.verdict, "too few to tell");
  assert.equal(eventTally([{ rec, out }]).length, 1 + 15 + 3);
});
