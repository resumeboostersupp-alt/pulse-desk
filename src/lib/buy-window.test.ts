import assert from "node:assert/strict";
import { test } from "node:test";
import { buyWindow } from "./buy-window.ts";

const at = (iso: string) => new Date(`${iso}T15:00:00Z`);

test("the window is the calendar month after the ranking", () => {
  const w = buyWindow("2026-10", at("2026-11-10"))!;
  assert.equal(w.formed, "2026-10-31");
  assert.equal(w.closes, "2026-11-30");
  assert.equal(w.daysLeft, 20);
  assert.equal(w.state, "open");
});

test("its last day, the day after, and a ranking month still running", () => {
  assert.equal(buyWindow("2026-10", at("2026-11-30"))!.state, "last");
  assert.equal(buyWindow("2026-10", at("2026-12-01"))!.state, "stale");
  assert.equal(buyWindow("2026-10", at("2026-12-01"))!.daysLeft, 0);
  assert.equal(buyWindow("2026-11", at("2026-11-30"))!.state, "early");
});

test("year ends and February are handled, and junk is refused", () => {
  assert.equal(buyWindow("2026-12", at("2027-01-05"))!.closes, "2027-01-31");
  assert.equal(buyWindow("2027-01", at("2027-02-05"))!.closes, "2027-02-28");
  assert.equal(buyWindow("soon", at("2027-02-05")), null);
});
