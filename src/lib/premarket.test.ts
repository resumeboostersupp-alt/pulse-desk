import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPremarket, inPremarketWindow, nyClock, type LastClose } from "./premarket.ts";

test("New York clock: winter and summer offsets, and the weekend", () => {
  assert.deepEqual(nyClock(Date.parse("2026-12-03T13:07:00Z")), { day: "2026-12-03", minutes: 8 * 60 + 7, weekday: true });
  assert.deepEqual(nyClock(Date.parse("2026-07-01T12:07:00Z")), { day: "2026-07-01", minutes: 8 * 60 + 7, weekday: true });
  assert.equal(nyClock(Date.parse("2026-12-05T13:07:00Z")).weekday, false);
  assert.equal(nyClock(Date.parse("2026-12-03T03:00:00Z")).day, "2026-12-02");
});

test("the window is 8:00 to 9:30 a.m. New York time on weekdays", () => {
  assert.equal(inPremarketWindow(Date.parse("2026-12-03T12:59:00Z")), false);
  assert.equal(inPremarketWindow(Date.parse("2026-12-03T13:00:00Z")), true);
  assert.equal(inPremarketWindow(Date.parse("2026-12-03T14:29:00Z")), true);
  assert.equal(inPremarketWindow(Date.parse("2026-12-03T14:30:00Z")), false);
  assert.equal(inPremarketWindow(Date.parse("2026-07-01T12:07:00Z")), true);
  assert.equal(inPremarketWindow(Date.parse("2026-12-05T13:30:00Z")), false);
});

test("a gap is flagged at 2.5 times the usual move, either way; only this morning's trades count", () => {
  const now = Date.parse("2026-12-03T13:37:00Z");
  const closes = new Map<string, LastClose>([
    ["UP", { close: 100, day: "2026-12-02", usual: 0.02 }],
    ["DOWN", { close: 50, day: "2026-12-02", usual: 0.01 }],
    ["CALM", { close: 100, day: "2026-12-02", usual: 0.02 }],
    ["OLD", { close: 100, day: "2026-12-02", usual: 0.02 }],
    ["NOUSUAL", { close: 100, day: "2026-12-02", usual: null }],
    ["SAMEDAY", { close: 100, day: "2026-12-03", usual: 0.02 }],
  ]);
  const morning = Date.parse("2026-12-03T13:20:00Z");
  const scan = buildPremarket(
    [
      { id: "UP", price: 106, asOf: morning },
      { id: "DOWN", price: 48, asOf: morning },
      { id: "CALM", price: 101, asOf: morning },
      { id: "OLD", price: 120, asOf: Date.parse("2026-12-02T20:59:00Z") },
      { id: "NOUSUAL", price: 120, asOf: morning },
      { id: "SAMEDAY", price: 120, asOf: morning },
      { id: "UNKNOWN", price: 5, asOf: morning },
    ],
    closes,
    now,
    7,
  );
  assert.equal(scan.day, "2026-12-03");
  assert.equal(scan.closeDay, "2026-12-02");
  assert.equal(scan.asked, 7);
  assert.equal(scan.traded, 4);
  assert.deepEqual(scan.rows.map((r) => r.symbol), ["DOWN", "UP"]);
  assert.ok(Math.abs(scan.rows[1].gap - 0.06) < 1e-12);
  assert.ok(scan.rows[0].multiple < -2.5 && scan.rows[1].multiple > 2.5);
});

test("a trade at or after the open is not a pre-market trade", () => {
  const closes = new Map<string, LastClose>([["UP", { close: 100, day: "2026-12-02", usual: 0.02 }]]);
  const scan = buildPremarket([{ id: "UP", price: 110, asOf: Date.parse("2026-12-03T14:30:00Z") }], closes, Date.parse("2026-12-03T14:31:00Z"), 1);
  assert.equal(scan.traded, 0);
  assert.deepEqual(scan.rows, []);
});
