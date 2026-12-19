// catboll: the catalyst rows' options move, run-up, verdict and the earnings date check.
//   node --experimental-strip-types --test src/lib/catboll/catalyst-extras.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { daysUntil, earningsCheck, eventVerdict, moveForEvent, runUp, runUpRecord, sessionsBefore } from "./catalyst-extras.ts";

test("options move: the first expiry on or after the session after the event, with a priced straddle", () => {
  // Event Thursday 2026-12-17; the session after is Friday 2026-12-18.
  const rows = [{ expiry: "2026-12-18", move: null }, { expiry: "2026-12-26", move: 0.08 }, { expiry: "2026-12-11", move: 0.03 }, { expiry: "2027-01-15", move: 0.12 }];
  assert.deepEqual(moveForEvent(rows, "2026-12-17"), { expiry: "2026-12-26", move: 0.08 });
  assert.deepEqual(moveForEvent([{ expiry: "2026-12-18", move: 0.05 }], "2026-12-17"), { expiry: "2026-12-18", move: 0.05 });
  assert.equal(moveForEvent([{ expiry: "2026-12-17", move: 0.05 }], "2026-12-17"), null, "an expiry on the event day does not span the reaction");
});

test("run-up: from the session 10 sessions before the event to the last close; 'starts' when that session is ahead", () => {
  assert.equal(sessionsBefore("2026-12-18", 10), "2026-12-04");
  const ok = runUp("2026-12-18", { day: "2026-12-16", close: 110 }, 100);
  assert.equal(ok.from, "2026-12-04");
  assert.equal(ok.started, true);
  assert.ok(Math.abs(ok.change! - 0.1) < 1e-12);
  const ahead = runUp("2027-01-29", { day: "2026-12-16", close: 110 }, null);
  assert.equal(ahead.started, false);
  assert.equal(ahead.change, null);
  assert.equal(daysUntil("2026-12-19", "2026-12-24"), 5);
});

test("verdict: every catalyst row reads NOT A BUY through verdictOf, with a reason naming the record", () => {
  const rec = runUpRecord("not yet run");
  assert.equal(rec.tested, false);
  const e = eventVerdict("earnings", false, rec);
  assert.equal(e.v, -6);
  assert.match(e.why, /no tested buy rule for earnings/);
  const r = eventVerdict("earnings", true, rec);
  assert.equal(r.v, -6);
  assert.match(r.why, /run-up before the event: not tested yet/);
  const passed = eventVerdict("trial", true, runUpRecord("passed"));
  assert.match(passed.why, /tested \(passed\) for move size, not direction/);
  assert.ok(passed.v < 0, "a size pass is not a buy");
});

test("earnings date check: on date within a session either side, moved when further, unseen without a filing", () => {
  const filings = new Map([
    ["AAA", ["2026-12-16"]], // stored 12-17 (Thu): filed the session before, on date
    ["BBB", ["2026-12-30"]], // stored 12-17: 13 days off, moved
    ["CCC", []], // none: unseen
    ["DDD", ["2026-12-18"]], // stored 12-17: the session after, on date
  ]);
  const c = earningsCheck([{ symbol: "AAA", date: "2026-12-17" }, { symbol: "BBB", date: "2026-12-17" }, { symbol: "CCC", date: "2026-12-17" }, { symbol: "DDD", date: "2026-12-17" }, { symbol: "AAA", date: "2026-12-17" }], filings);
  assert.equal(c.checked, 4, "the repeated pair counts once");
  assert.equal(c.onDate, 2);
  assert.equal(c.moved, 1);
  assert.equal(c.unseen, 1);
  assert.equal(c.medianOff, 13);
  assert.deepEqual(c.examples, [{ symbol: "BBB", stored: "2026-12-17", filed: "2026-12-30" }]);
});
