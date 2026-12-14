import { test } from "node:test";
import assert from "node:assert/strict";
import { breadthLine, breadthOf, sparkOf } from "./kpi.ts";

const q = (symbol: string, change: number, price = 10, asOf?: number) => ({ id: symbol, symbol, name: symbol, price, change, asOf });

test("breadth: counts, the middle move, best and worst", () => {
  const b = breadthOf([q("A", 0.02, 10, 5), q("B", -0.01, 10, 9), q("C", 0), q("D", 0.05), q("E", -0.03)]);
  assert.equal(b.priced, 5);
  assert.deepEqual([b.up, b.down, b.flat], [2, 2, 1]);
  assert.equal(b.median, 0);
  assert.equal(b.best?.symbol, "D");
  assert.equal(b.worst?.symbol, "E");
  assert.equal(b.newest, 9);
});

test("breadth: an even count takes the mean of the middle two; unpriced names are left out", () => {
  const b = breadthOf([q("A", 0.01), q("B", 0.03), q("C", 0.02, 0), q("D", Number.NaN)]);
  assert.equal(b.priced, 2);
  assert.ok(Math.abs((b.median ?? 0) - 0.02) < 1e-12);
});

test("a move past 90% is counted as up but never headlined", () => {
  const b = breadthOf([q("SPLIT", 4.0), q("A", 0.03)]);
  assert.equal(b.up, 2);
  assert.equal(b.best?.symbol, "A");
});

test("words and spark", () => {
  assert.equal(breadthLine(breadthOf([])), "No prices yet");
  assert.equal(breadthLine(breadthOf([q("A", 0.01), q("B", -0.01), q("C", 0.02)])), "67% of 3 priced up");
  assert.deepEqual(sparkOf([{ c: 1 }, { c: Number.NaN }, { c: 3 }], 2), [3]);
  assert.deepEqual(sparkOf(null), []);
});

// dataaudit W5, W7 (2026-12-12).
import { freshQuotes, withTick } from "./kpi.ts";
test("a streamed tick with no stored prior close still moves the change with the price", () => {
  // QQQ: regular close 650.10, +1.26% on the day; an after-hours tick at 642.32 kept "+1.26%".
  const row = { id: "QQQ", price: 650.1, change: 0.0126, asOf: 1_000 };
  const t = withTick(row, { price: 642.32, asOf: 2_000 }, undefined);
  assert.equal(t.price, 642.32);
  assert.ok(Math.abs(t.change - (642.32 / (650.1 / 1.0126) - 1)) < 1e-12);
  assert.ok(t.change < 0.001 && t.change > 0, "+0.05%, not +1.26%");
  assert.ok(Math.abs(withTick(row, { price: 642.32, asOf: 2_000 }, 640).change - (642.32 / 640 - 1)) < 1e-12, "a stored prior close wins");
  assert.equal(withTick(row, { price: 1, asOf: 500 }, 640), row, "an older tick is ignored");
  assert.equal(withTick(row, null, 640), row);
});
test("the glance counts only rows printed in the newest session", () => {
  const H = 3600_000;
  const now = Date.parse("2026-12-12T20:00:00Z");
  const rows = [
    { id: "A", symbol: "A", name: "A", price: 1, change: 0.01, asOf: now },
    { id: "B", symbol: "B", name: "B", price: 1, change: -0.01, asOf: now - 2 * H },
    { id: "OLD", symbol: "OLD", name: "Old", price: 1, change: 0.5, asOf: now - 8 * 24 * H },
    { id: "NONE", symbol: "NONE", name: "None", price: 1, change: 0.5 },
  ];
  assert.deepEqual(freshQuotes(rows).map((r) => r.id), ["A", "B"]);
  const b = breadthOf(freshQuotes(rows));
  assert.deepEqual([b.up, b.down], [1, 1]);
  assert.equal(freshQuotes<{ id: string; asOf?: number }>([{ id: "X" }, { id: "Y" }]).length, 2, "no print times at all: the list is kept whole");
});

// dataaudit M25 (2026-12-12): the header showed a morning print while the day's close was stored.
import { newerPrint } from "./kpi.ts";
test("the header takes the newer of the list's print and the chart's", () => {
  const morning = { price: 9.34, change: 0, asOf: Date.parse("2026-12-11T14:30:00Z") };
  const close = { price: 9.29, change: -0.0054, asOf: Date.parse("2026-12-11T21:00:00Z") };
  assert.equal(newerPrint(morning, close), close);
  assert.equal(newerPrint(close, morning), close);
  assert.equal(newerPrint(morning, { ...close, asOf: morning.asOf + 60_000 }), morning, "within the margin the list's print stays");
  assert.equal(newerPrint(null, close), close);
  assert.equal(newerPrint(morning, null), morning);
  assert.equal(newerPrint<{ price: number; asOf?: number | null }>({ price: 9.3, asOf: null }, close)?.price, 9.3, "an unknown time is not overruled");
  assert.equal(newerPrint({ price: 0, asOf: 1 }, null), null);
});

test("a streamed tick clears a row's read-time flag: its time is now a trade's (assets2-a)", () => {
  const row = { id: "X", price: 10, change: 0, asOf: 1_000, readTime: true as const };
  const out = withTick(row, { price: 11, asOf: 2_000 }, 10);
  assert.equal(out.asOf, 2_000);
  assert.equal("readTime" in out, false);
  assert.equal(withTick(row, { price: 9, asOf: 500 }, 10).readTime, true, "an older tick leaves the row as it was");
});
