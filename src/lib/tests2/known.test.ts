// tests2: the checker must catch planted mistakes of every kind and let clean rows pass. All rows here are made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addDay, checkRow, isTradingDay, KINDS, momentOf, newYork, stockClose, type Input, type Row } from "./known.ts";
import { isHalfDay, isSession, sessionCloseMs } from "../nyse-calendar.ts";

const iso = (ms: number): string => new Date(ms).toISOString();
/** A row written in the evening of Tuesday 2026-12-15 that is graded from that day's close. */
const evening = (inputs: Input[], more: Partial<Row> = {}): Row => ({ id: "made-up", wroteAt: "2026-12-15T23:10:00Z", standsAt: "2026-12-15T21:00:00Z", inputs, ...more });
/** A row about a contract, whose moment is its write. */
const live = (inputs: Input[], more: Partial<Row> = {}): Row => ({ id: "made-up", wroteAt: "2026-12-15T17:00:00Z", inputs, ...more });

const LEAKS: Array<[string, Row, RegExp]> = [
  ["the next day's close", evening([{ kind: "close", what: "close", day: "2026-12-16" }]), /24 hours after/],
  ["the next open", evening([{ kind: "open", what: "open", day: "2026-12-16" }]), /17\.5 hours/],
  ["today's close in a row written at noon", live([{ kind: "close", what: "close", day: "2026-12-15" }]), /4 hours/],
  ["a full day's close on a half day's row", { id: "x", wroteAt: "2026-12-24T23:00:00Z", standsAt: "2026-12-24T18:00:00Z", inputs: [{ kind: "print", what: "a trade at 15:00", at: "2026-12-24T20:00:00Z" }] }, /2 hours/],
  ["the same day's VIX at a commodity's own settlement", { id: "x", wroteAt: "2026-12-15T23:00:00Z", standsAt: iso(newYork("2026-12-15", 14, 30)), inputs: [{ kind: "vix close", what: "fear reading", day: "2026-12-15" }] }, /1\.8 hours/],
  ["a filing accepted after the close", evening([{ kind: "filing", what: "Form 4", at: "2026-12-15T21:31:00Z", day: "2026-12-15" }]), /31 minutes/],
  ["a filing with only its day, used that day", evening([{ kind: "filing", what: "10-Q", day: "2026-12-15" }]), /6 hours/],
  ["a restated figure under the first filing's day", evening([{ kind: "restatement", what: "sales", at: "2027-03-01T22:00:00Z", day: "2026-11-02" }]), /76 days/],
  ["short interest by its settlement day", evening([{ kind: "short interest", what: "days to cover", day: "2026-12-15" }]), /days after/],
  ["futures positions at Friday's settlement", { id: "x", wroteAt: "2026-12-11T19:30:00Z", inputs: [{ kind: "futures positions", what: "producers' positions", day: "2026-12-08" }] }, /60 minutes/],
  ["the clearing house's options volume at the same close", evening([{ kind: "options volume", what: "call share", day: "2026-12-15" }]), /2 hours/],
  ["a forecast by its run time, not its release", live([{ kind: "forecast", what: "12:00 run", at: "2026-12-15T12:00:00Z", delayHours: 6 }]), /60 minutes/],
  ["a station reading taken after the write", live([{ kind: "station reading", what: "high so far", at: "2026-12-15T17:51:00Z" }]), /51 minutes/],
  ["the day's climate report on the day itself", live([{ kind: "daily climate report", what: "high", day: "2026-12-15" }]), /18 hours/],
  ["a quote read after the write", live([{ kind: "quote", what: "best offer", at: "2026-12-15T17:02:00Z" }]), /2 minutes/],
  ["news back-dated by its publisher", live([{ kind: "news", what: "headline", at: "2026-12-15T15:00:00Z", firstSeen: "2026-12-15T18:00:00Z" }]), /60 minutes/],
  ["the stats of a game still being played", live([{ kind: "game stats", what: "rushing yards", at: "2026-12-15T16:00:00Z" }]), /2 hours/],
  ["an injury report from after the write", live([{ kind: "injury report", what: "listed out", at: "2026-12-15T20:30:00Z" }]), /3\.5 hours/],
  ["an earnings date saved after the fact", evening([{ kind: "calendar", what: "report on 2026-12-17", day: "2026-12-17", firstSeen: "2026-12-20T10:00:00Z" }]), /4\.5 days/],
  ["a list of companies built later", { id: "x", wroteAt: "2022-05-02T21:00:00Z", inputs: [{ kind: "company list", what: "today's list", day: "2026-12-02" }] }, /days after/],
  ["a member that had not been announced", evening([{ kind: "index membership", what: "S&P 500", at: "2026-12-18T22:00:00Z" }]), /3 days/],
  ["a result the exchange had not written", live([{ kind: "settlement", what: "the week before", at: "2026-12-16T15:00:00Z" }]), /22 hours/],
  ["a dollar line read on prices a later split moved", { id: "x", wroteAt: "2024-03-01T21:00:00Z", inputs: [{ kind: "split-adjusted level", what: "$1 to $10 band", day: "2025-06-02" }] }, /days after/],
  ["a setting chosen on the days it is judged on", { id: "x", wroteAt: "2025-01-02T21:00:00Z", inputs: [{ kind: "setting chosen", what: "cut at 5%", day: "2025-12-31" }] }, /days after/],
  ["a row written after its game began", live([], { outcomeFrom: "2026-12-15T16:15:00Z" }), /written 45 minutes after its outcome began/],
];

test("every planted leak is caught, once each, and named", () => {
  assert.ok(LEAKS.length >= 10);
  for (const [name, row, said] of LEAKS) {
    const f = checkRow(row);
    assert.equal(f.length, 1, `${name}: ${JSON.stringify(f)}`);
    assert.equal(f[0].problem, "too late", name);
    assert.match(f[0].words, said, name);
  }
});

test("the same rows are clean once the input is the one that was public", () => {
  const clean: Row[] = [
    evening([
      { kind: "close", what: "close", day: "2026-12-15" }, { kind: "vix close", what: "VIX", day: "2026-12-14" }, { kind: "filing", what: "Form 4", at: "2026-12-15T20:59:00Z" },
      { kind: "filing", what: "10-Q", day: "2026-12-14" }, { kind: "short interest", what: "days to cover", day: "2026-11-30" }, { kind: "options volume", what: "call share", day: "2026-12-14" },
      { kind: "short volume", what: "short share", day: "2026-12-14" }, { kind: "calendar", what: "report on 2026-12-17", day: "2026-12-17", firstSeen: "2026-12-01T10:00:00Z" },
      { kind: "company list", what: "list", day: "2026-12-02" }, { kind: "coin day", what: "Bitcoin", day: "2026-12-14" }, { kind: "commodity settle", what: "crude", day: "2026-12-15" }, { kind: "futures positions", what: "producers", day: "2026-12-08" },
      { kind: "split-adjusted level", what: "band", day: "2026-12-15" }, { kind: "setting chosen", what: "cut", day: "2026-12-15" },
    ], { outcomeFrom: "2026-12-16T14:30:00Z" }),
    live([
      { kind: "forecast", what: "06:00 run", at: "2026-12-15T06:00:00Z", delayHours: 6 }, { kind: "station reading", what: "high so far", at: "2026-12-15T16:51:00Z" }, { kind: "daily climate report", what: "yesterday", day: "2026-12-14" },
      { kind: "quote", what: "offer", at: 1797353940000 }, { kind: "news", what: "headline", at: "2026-12-15T15:00:00Z", firstSeen: "2026-12-15T15:20:00Z" }, { kind: "game stats", what: "last week", at: "2026-12-13T18:00:00Z" },
      { kind: "injury report", what: "report", at: "2026-12-15T16:59:00Z" }, { kind: "settlement", what: "last week", at: "2026-12-14T15:00:00Z" }, { kind: "print", what: "trade", at: 1797353000 }, { kind: "stored", what: "chance", at: "2026-12-15T17:00:00Z" },
    ], { outcomeFrom: "2026-12-15T18:00:00Z" }),
  ];
  for (const r of clean) assert.deepEqual(checkRow(r), []);
});

test("a time that cannot be told is its own answer, never clean", () => {
  const bad: Input[] = [
    { kind: "news", what: "no first-seen", at: "2026-12-15T15:00:00Z" }, { kind: "calendar", what: "only the date", day: "2026-12-17" }, { kind: "forecast", what: "no delay", at: "2026-12-15T06:00:00Z" },
    { kind: "quote", what: "a bare day", at: "2026-12-15" }, { kind: "station reading", what: "no zone", at: "2026-12-15T16:00:00" }, { kind: "close", what: "no day" },
  ];
  for (const i of bad) assert.deepEqual(checkRow(live([i])).map((f) => f.problem), ["time not known"], i.what);
  assert.equal(checkRow({ id: "x", wroteAt: null, inputs: [] })[0].problem, "time not known");
  assert.equal(checkRow({ id: "x", wroteAt: "2026-12-15T17:00:00Z", standsAt: "soon", inputs: [] })[0].problem, "time not known");
});

test("half days and the days the clocks change, against the exchange's own hours", () => {
  assert.equal(iso(stockClose("2026-11-27")), "2026-11-27T18:00:00.000Z");
  assert.equal(iso(stockClose("2026-12-24")), "2026-12-24T18:00:00.000Z");
  assert.equal(iso(stockClose("2026-10-30")), "2026-10-30T20:00:00.000Z");
  assert.equal(iso(stockClose("2026-11-02")), "2026-11-02T21:00:00.000Z");
  assert.equal(iso(stockClose("2026-03-06")), "2026-03-06T21:00:00.000Z");
  assert.equal(iso(stockClose("2026-03-09")), "2026-03-09T20:00:00.000Z");
  // The change itself: 01:30 and 03:30 New York on 2026-11-01 are three hours apart, on 2026-03-08 one hour.
  assert.equal((newYork("2026-11-01", 3, 30) - newYork("2026-11-01", 0, 30)) / 3600_000, 4);
  assert.equal((newYork("2026-03-08", 3, 30) - newYork("2026-03-08", 1, 30)) / 3600_000, 1);
});

test("the site's own calendar gives the same close on every day of four years", () => {
  let sessions = 0;
  // The one difference: the day of mourning of 2025-01-09, which the site's calendar says it cannot know (its header).
  const mourning = "2025-01-09";
  assert.deepEqual([isSession(mourning), isTradingDay(mourning)], [true, false]);
  for (let d = "2024-01-01"; d < "2028-01-01"; d = addDay(d)) {
    if (d === mourning) continue;
    assert.equal(isSession(d), isTradingDay(d), d);
    if (!isTradingDay(d)) continue;
    sessions++;
    assert.equal(sessionCloseMs(d), stockClose(d), `${d} half day: ${isHalfDay(d)}`);
  }
  assert.ok(sessions > 990);
});

test("every kind says in words when it is public, and a bare day is never a moment", () => {
  for (const [k, r] of Object.entries(KINDS)) assert.ok(r.publicIs.length > 15, k);
  assert.equal(momentOf("2026-12-15"), null);
  assert.equal(momentOf(1797353), null);
});
