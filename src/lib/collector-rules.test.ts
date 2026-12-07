// The collector's calendar rules. No network, no database.
//
//   node --experimental-strip-types --test src/lib/collector-rules.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { afterClose, coinsToWrite, finishedUtcDay, lastUsableBar, playsSpan, scanDone, sessionDay, spanIndexes, spikesDone } from "./collector-rules.ts";

const at = (iso: string) => Date.parse(iso);

test("H2: the close is New York's plus 20 minutes, in summer and winter, on half days and holidays", () => {
  assert.equal(afterClose(at("2026-12-04T21:10:00Z")), false, "16:10 ET in winter: not settled");
  assert.equal(afterClose(at("2026-12-04T21:20:00Z")), true, "16:20 ET");
  assert.equal(afterClose(at("2026-07-08T20:25:00Z")), true, "16:25 EDT: the old 21:00 UTC rule waited an hour longer");
  assert.equal(afterClose(at("2026-07-08T19:30:00Z")), false, "15:30 EDT, market open");
  assert.equal(afterClose(at("2026-12-24T18:25:00Z")), true, "13:25 ET on a half day");
  assert.equal(afterClose(at("2026-12-25T16:00:00Z")), true, "Christmas: no session at all");
  assert.equal(afterClose(at("2026-12-07T13:59:00Z")), true, "8:59 ET Monday, before the 9:00 cut-off");
  assert.equal(afterClose(at("2026-12-07T14:00:00Z")), false, "9:00 ET Monday: the next session is near");
});

test("the session a run belongs to, and a coin's finished day", () => {
  assert.equal(sessionDay(at("2026-12-05T22:00:00Z")), "2026-12-04", "Saturday belongs to Friday");
  assert.equal(sessionDay(at("2026-12-25T22:00:00Z")), "2026-12-24", "Christmas belongs to Christmas Eve (M3)");
  assert.equal(sessionDay(at("2026-12-04T21:25:00Z")), "2026-12-04");
  assert.equal(finishedUtcDay(at("2026-12-06T00:30:00Z")), "2026-12-05");
  assert.equal(finishedUtcDay(at("2026-12-05T23:30:00Z")), "2026-12-04", "the 5th is still running");
});

test("H1: a scan is done only above 80% of the universe", () => {
  assert.equal(scanDone(1990, 2488), true);
  assert.equal(scanDone(1989, 2488), false);
  assert.equal(scanDone(0, 0), false);
});

test("L16: coin levels use only the finished day they are keyed to; other markets drop bars after the session", () => {
  const days = ["2026-12-03", "2026-12-04", "2026-12-05"];
  assert.equal(lastUsableBar(days, "2026-12-04", true), 1, "the running 5th is dropped");
  assert.equal(lastUsableBar(["2026-12-02", "2026-12-03"], "2026-12-04", true), -1, "no bar for the day: no levels");
  assert.equal(lastUsableBar(days, "2026-12-04", false), 1);
  assert.equal(lastUsableBar(["2026-12-02", "2026-12-03"], "2026-12-04", false), 1, "a stock with an older last bar keeps it");
  assert.equal(lastUsableBar(["2026-12-03", ""], "2026-12-04", false), 1, "an undated bar is kept");
});

test("M7: a ranking list is graded from its month's last session to the next month's last session", () => {
  assert.deepEqual(playsSpan("2026-11"), { from: "2026-11-30", to: "2026-12-31" });
  assert.deepEqual(playsSpan("2027-04"), { from: "2027-04-30", to: "2027-05-28" }, "May 31 2027 is Memorial Day");
  assert.deepEqual(playsSpan("2026-12"), { from: "2026-12-31", to: "2027-01-29" }, "across the year end");
  const days = ["2026-11-27", "2026-11-30", "2026-12-01", "2026-12-30", "2026-12-31", "2027-01-02"];
  assert.deepEqual(spanIndexes(days, "2026-11-30", "2026-12-31"), { i0: 1, i1: 4 });
  assert.deepEqual(spanIndexes(days.slice(0, 4), "2026-11-30", "2026-12-31"), { i0: 1, i1: 3 }, "a series that stops early is read at its last close");
  assert.equal(spanIndexes(["2026-12-01"], "2026-11-30", "2026-12-31"), null, "no close on or before the start");
});

test("M15: spikes are retried until every big mover was read, at most three times", () => {
  assert.equal(spikesDone(null), false);
  assert.equal(spikesDone({ checked: 40, moved: 40, tries: 1 }), true);
  assert.equal(spikesDone({ checked: 12, moved: 40, tries: 1 }), false);
  assert.equal(spikesDone({ checked: 12, moved: 40, tries: 3 }), true);
  assert.equal(spikesDone({ checked: 12, moved: null, tries: 1 }), true, "a list stored before the count was kept");
});

test("coinsToWrite: a coin skipped for a missing close is tried again once others are written (debug 2026-12-07)", () => {
  assert.deepEqual(coinsToWrite([], ["BTC-USD", "ETH-USD"]), { want: true, only: null }, "nothing written yet: every coin");
  const later = coinsToWrite(["BTC-USD"], ["BTC-USD", "ETH-USD"]);
  assert.equal(later.want, true);
  assert.deepEqual([...(later.only ?? [])], ["ETH-USD"], "only the coin that had levels the day before and has none today");
  assert.deepEqual(coinsToWrite(["BTC-USD", "ETH-USD"], ["BTC-USD", "ETH-USD"]), { want: false, only: null }, "all written");
  assert.deepEqual(coinsToWrite(["BTC-USD", "SOL-USD"], ["BTC-USD"]), { want: false, only: null }, "a coin new today is no gap");
});
