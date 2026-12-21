// formulas1 (2026-12-21): each formula fixed by the formulas audit, pinned by its hand-worked case (research/formulas1/audit.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { eventSession, eventWindow } from "./sentiment4/events.ts";
import { sessionsOld } from "./universe-wide.ts";
import { sessionsBetween } from "./nyse-calendar.ts";
import { chaseDue, reportIsOut } from "./financials-fresh.ts";
import { endsInUnopenedSession, tradingSessionsBetween } from "./outside/cboe.ts";
import { sessionsBetween as pmSessionsBetween } from "./pm-edge.ts";
import { POLY_RATE_CEILING, takerFeeOne } from "./bets-strategy.ts";
import { PM_TESTS } from "./pm-edge.ts";

test("E1 news event session: the real NYSE close (half day 13:00, summer 20:00 UTC), as registered", () => {
  // 2026-12-24 is a half day: 19:00 UTC is 14:00 New York, an hour after the close, so the item is the next session's.
  assert.equal(eventSession("2026-12-24T19:00:00Z"), "2026-12-28");
  assert.equal(eventSession("2026-12-24T17:59:00Z"), "2026-12-24");
  // Summer: 20:30 UTC is 16:30 EDT, after the close.
  assert.equal(eventSession("2027-04-14T20:30:00Z"), "2027-04-15");
  assert.equal(eventSession("2027-04-14T19:59:00Z"), "2027-04-14");
  // Winter full days are unchanged (21:00 UTC is the close).
  assert.equal(eventSession("2026-12-15T20:59:00Z"), "2026-12-15");
  assert.equal(eventSession("2026-12-15T21:00:00Z"), "2026-12-16");
  // The collector's window for a session runs from the previous session's close to its own.
  assert.deepEqual(eventWindow("2026-12-28"), { from: "2026-12-24T18:00:00.000Z", to: "2026-12-28T21:00:00.000Z" });
  assert.deepEqual(eventWindow("2027-04-15"), { from: "2027-04-14T20:00:00.000Z", to: "2027-04-15T20:00:00.000Z" });
});

test("E2 a stored close's age in sessions: one session old is not the last session's close", () => {
  assert.equal(sessionsOld("2026-12-18", "2026-12-18", sessionsBetween), 0);
  assert.equal(sessionsOld("2026-12-17", "2026-12-18", sessionsBetween), 1);
  assert.equal(sessionsOld("2026-12-04", "2026-12-09", sessionsBetween), 3);
  assert.equal(sessionsOld("2026-12-23", "2026-12-28", sessionsBetween), 2, "12-24 and 12-28; Christmas is no session");
});

test("E3 an earnings report is out by the New York clock and its timing, not the UTC date", () => {
  // 2026-12-22T01:30Z is 2026-12-21 20:30 New York: a report before the open on 12-22 is not out yet.
  assert.equal(reportIsOut("2026-12-22", "before the open", Date.parse("2026-12-22T01:30:00Z")), false);
  assert.equal(reportIsOut("2026-12-22", "before the open", Date.parse("2026-12-22T14:00:00Z")), true);
  // After the close: out from 16:00 New York on the day.
  assert.equal(reportIsOut("2026-12-22", "after the close", Date.parse("2026-12-22T20:00:00Z")), false);
  assert.equal(reportIsOut("2026-12-22", "after the close", Date.parse("2026-12-22T21:05:00Z")), true);
  assert.equal(reportIsOut("2026-12-22", null, Date.parse("2026-12-22T14:00:00Z")), true, "no timing: out on the New York day");
  assert.equal(reportIsOut("2026-12-21", "after the close", Date.parse("2026-12-22T01:30:00Z")), true);
  // The chase starts on the New York day of the report, not five hours early.
  assert.equal(chaseDue("2026-08-01", null, { date: "2026-12-22", fq: null }, Date.parse("2026-12-22T02:00:00Z")), false);
  assert.equal(chaseDue("2026-08-01", null, { date: "2026-12-22", fq: null }, Date.parse("2026-12-22T15:00:00Z")), true);
});

test("E4 the Cboe reader's session count: holidays add nothing, a half day adds 210 of 390 minutes", () => {
  const from = Date.parse("2026-12-21T21:00:00Z"); // Mon 16:00 New York
  const to = Date.parse("2026-12-28T21:00:00Z"); // next Mon 16:00
  // Dec 22, Dec 23 (390 each), Dec 24 (210), Dec 28 (390): 1380 / 390.
  assert.ok(Math.abs(tradingSessionsBetween(from, to) - 1380 / 390) < 1e-9, String(tradingSessionsBetween(from, to)));
  assert.ok(Math.abs(tradingSessionsBetween(from, to) - pmSessionsBetween(from, to)) < 1e-9, "the two copies agree");
  // A summer span (daylight saving) of one full session.
  assert.ok(Math.abs(tradingSessionsBetween(Date.parse("2027-04-13T20:00:00Z"), Date.parse("2027-04-14T20:00:00Z")) - 1) < 1e-9);
  // Settling on Christmas Day or after a half day's close is not "part-way through a session not yet open".
  assert.equal(endsInUnopenedSession(Date.parse("2026-12-23T23:00:00Z"), Date.parse("2026-12-25T15:00:00Z")), false);
  assert.equal(endsInUnopenedSession(Date.parse("2026-12-23T23:00:00Z"), Date.parse("2026-12-24T19:00:00Z")), false);
  assert.equal(endsInUnopenedSession(Date.parse("2026-12-23T23:00:00Z"), Date.parse("2026-12-24T16:00:00Z")), true);
});

test("E5 a Polymarket fee with an unknown rate is charged at the ceiling, as every other fee rule on the site", () => {
  assert.ok(Math.abs(takerFeeOne("polymarket", 0.3, null) - POLY_RATE_CEILING * 0.21) < 1e-12);
  assert.ok(Math.abs(takerFeeOne("polymarket", 0.3, undefined) - POLY_RATE_CEILING * 0.21) < 1e-12);
  assert.equal(takerFeeOne("polymarket", 0.3, 0), 0, "a listing that charges none");
  assert.ok(Math.abs(takerFeeOne("polymarket", 0.3, 0.02) - 0.0042) < 1e-12);
  assert.equal(takerFeeOne("kalshi", 0.3, null), 0.02, "Kalshi unchanged: 1.47c rounded up");
});

test("E6 the edge table does not say 'after fees' for tests that took no fee off", () => {
  const against = (id: string) => PM_TESTS.find((t) => t.id === id)?.against ?? "";
  for (const id of ["2026-11-30-likelier-side", "2026-12-01-bet-trend-attention", "2026-12-01-cheap-yes-forward"]) assert.doesNotMatch(against(id), /after fees/, id);
  assert.match(against("2026-12-02-outside-forward"), /after fees/, "the outside test does take the fee off");
});
