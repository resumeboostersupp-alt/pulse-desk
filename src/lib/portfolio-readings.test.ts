// The nine funds' readings (audit C1, C3, M6): the unfinished bar is dropped by the New York calendar, a month ending
// on a weekend counts as finished, and dividends are read from the adjusted closes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PORTFOLIO_ASSETS } from "./portfolio.ts";
import { readingsFrom, type FundBars } from "./portfolio-readings.ts";
import { isSession, nextSession } from "./nyse-calendar.ts";

function sessions(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = isSession(from) ? from : nextSession(from); d <= to; d = nextSession(d)) out.push(d);
  return out;
}

/** Nine funds rising 0.1% a session; `payout` gives one fund a dividend on one day. */
function bars(days: string[], payout?: { k: number; day: string; perShare: number }): FundBars[] {
  return PORTFOLIO_ASSETS.map((_, k) => {
    const raw = new Map<string, number>();
    days.forEach((d, i) => raw.set(d, 100 * 1.001 ** i));
    const adj = new Map(raw);
    if (payout && payout.k === k) {
      // Plain closes after the ex-date fall by the payout; adjusted closes before it are scaled down instead.
      const at = days.indexOf(payout.day);
      for (let i = at; i < days.length; i++) raw.set(days[i], raw.get(days[i])! - payout.perShare);
      for (let i = at; i < days.length; i++) adj.set(days[i], raw.get(days[i])!);
      const factor = 1 - payout.perShare / raw.get(days[at - 1])!;
      for (let i = 0; i < at; i++) adj.set(days[i], raw.get(days[i])! * factor);
    }
    return { adj, raw };
  });
}

test("a bar after the last closed session is left out", () => {
  const days = sessions("2025-10-01", "2026-12-04");
  const r = readingsFrom(bars(days), "2026-12-03")!;
  assert.equal(r.asOf, "2026-12-03");
  const all = readingsFrom(bars(days), "2026-12-04")!;
  assert.equal(all.asOf, "2026-12-04");
});

test("a month whose last session is in counts as finished, even with calendar days left (M6)", () => {
  // January 2027 ends on a weekend; its last session is Friday the 29th.
  const days = sessions("2026-01-02", "2027-01-29");
  const r = readingsFrom(bars(days), "2027-01-29")!;
  // The next check is February's last session, not the 29th that has already passed.
  assert.equal(r.funds[0].checkOn, "2027-02-26");
  // Mid-month the check is this month's last session; May 2027's is the 28th because the 31st is Memorial Day.
  const may = readingsFrom(bars(sessions("2026-03-02", "2027-05-12")), "2027-05-12")!;
  assert.equal(may.funds[0].checkOn, "2027-05-28");
});

test("the trend reads the just-finished month on the last session itself", () => {
  const days = sessions("2026-01-02", "2027-01-29");
  const atEnd = readingsFrom(bars(days), "2027-01-29")!;
  const dayBefore = readingsFrom(bars(days), "2027-01-28")!;
  // The ten-month line moves when January becomes a finished month.
  assert.notEqual(atEnd.funds[0].line, dayBefore.funds[0].line);
});

test("a dividend is found from the adjusted and plain closes, and the daily moves are listed (C2, C3)", () => {
  const days = sessions("2025-10-01", "2026-12-04");
  const r = readingsFrom(bars(days, { k: 5, day: "2026-12-01", perShare: 0.4 }), "2026-12-04")!;
  assert.equal(r.distributions.length, 1);
  assert.equal(r.distributions[0].symbol, PORTFOLIO_ASSETS[5][0]);
  assert.equal(r.distributions[0].day, "2026-12-01");
  assert.ok(Math.abs(r.distributions[0].perShare - 0.4) < 1e-6);
  // The fund is valued at its plain close.
  assert.ok(Math.abs(r.funds[5].price - (100 * 1.001 ** (days.length - 1) - 0.4)) < 1e-9);
  assert.equal(r.dayMoves.length, 60);
  assert.equal(r.dayMoves.at(-1)!.day, "2026-12-04");
  assert.ok(Math.abs(r.dayMoves.at(-1)!.move - r.dayMove!) < 1e-12);
  // With no dividend there is nothing to pay.
  assert.equal(readingsFrom(bars(days), "2026-12-04")!.distributions.length, 0);
});

test("a kept read is dropped once it is behind the newest closed session, after a short wait (C1)", async () => {
  const { keepRead } = await import("./portfolio-readings.ts");
  const t0 = Date.parse("2026-12-04T20:30:00Z");
  // Read at 15:30 ET with Thursday's close as the newest; Friday closes at 16:00.
  assert.equal(keepRead(t0, "2026-12-03", t0 + 30 * 60_000, "2026-12-03"), true); // 16:00, Friday not closed yet
  assert.equal(keepRead(t0, "2026-12-03", t0 + 50 * 60_000, "2026-12-04"), false); // 16:20, Friday closed: read again
  assert.equal(keepRead(t0, "2026-12-04", t0 + 50 * 60_000, "2026-12-04"), true);
  assert.equal(keepRead(t0, "2026-12-04", t0 + 61 * 60_000, "2026-12-04"), false); // over an hour old
});

test("lastSwitch finds the latest month-end where the ten-month reading flipped", async () => {
  const { lastSwitch } = await import("./portfolio-readings.ts");
  const closes = [10, 10, 10, 10, 10, 10, 10, 10, 10, 11, 12, 9, 8, 7];
  const days = closes.map((_, i) => `2026-${String((i % 12) + 1).padStart(2, "0")}-28`);
  const s = lastSwitch(closes, days);
  assert.ok(s);
  assert.equal(s.to, "out");
  assert.equal(s.day, days[11]);
  assert.equal(lastSwitch([1, 2, 3], ["a", "b", "c"]), null);
});
