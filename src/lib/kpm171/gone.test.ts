// kpm171: the shares, the limits and the hours, by hand-worked cases. Pure, no store, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GONE, goneSays, sharesOf, type Read, type Run } from "./gone.ts";
import { hoursOf, writtenFrom } from "./coins.server.ts";
import { whenOf } from "./games.server.ts";

const NOW = Date.parse("2027-01-12T04:31:00Z"), H = 3600_000, ahead = NOW + 5 * H, past = NOW - 0.1 * H;
const row = (o: Partial<Read>): Read => ({ venue: "polymarket", at: NOW - 1.2 * H, listed: null, log: null, ...o });

test("left early: not a sports bet, close still ahead; gone without a row in the log counts as early, unless read before the log began", () => {
  const rows = [
    row({ listed: { subject: "Politics", closesAt: ahead } }),
    row({ listed: { subject: "Economy", closesAt: null } }),
    row({ listed: { subject: "Sports", closesAt: ahead } }),
    row({ log: { subject: "Sports", closesAt: ahead } }),
    row({ log: { subject: "Crypto", closesAt: past } }),
    row({ log: { subject: "Culture", closesAt: ahead } }),
    row({}),
    row({ venue: "kalshi", listed: { subject: "Weather", closesAt: past } }),
  ];
  const s = sharesOf(rows, NOW, NOW - 2 * H);
  assert.deepEqual(s.polymarket, { read: 7, gone: 4, ahead: 4, early: 2, noLog: 1 });
  assert.deepEqual(s.kalshi, { read: 1, gone: 0, ahead: 0, early: 0, noLog: 0 });
  assert.deepEqual(sharesOf(rows, NOW, NOW - H).polymarket, { read: 7, gone: 4, ahead: 3, early: 1, noLog: 0 }, "a price older than the log says nothing of the log");
});

const run = (early: number, of: number, o: Partial<Run> = {}): Run => ({ at: new Date(NOW - H).toISOString(), shares: { kalshi: { read: 900, gone: 3, ahead: 800, early: 2, noLog: 0 }, polymarket: { read: 1500, gone: 90, ahead: of, early, noLog: 0 } }, logged: 400, back: 3, ...o });
test("the limits: over 5 in 100 is amber, 5 is not, and too few listings say nothing", () => {
  assert.equal(GONE.limit, 0.05);
  assert.equal(goneSays(run(50, 1000), NOW).ok, true);
  assert.equal(goneSays(run(51, 1000), NOW).ok, false);
  assert.match(goneSays(run(51, 1000), NOW).text, /5\.1 in 100 of Polymarket's left before their close/);
  assert.equal(goneSays(run(150, 199), NOW).ok, true);
  assert.equal(goneSays(run(0, 1000, { back: 21 }), NOW).ok, false);
  assert.equal(goneSays(run(0, 1000, { logged: 99, back: 90 }), NOW).ok, true);
  assert.equal(goneSays(run(0, 1000, { at: new Date(NOW - 4 * H).toISOString() }), NOW).ok, false);
  assert.equal(goneSays(null, NOW).ok, false);
});

test("why the first run wrote Polymarket's coin questions and none of Kalshi's: the hour each settles", () => {
  // The first run, 04:31 UTC. Polymarket's daily ones settle at noon in New York, Kalshi's at 5 p.m.
  const noon = Date.parse("2027-01-12T17:00:00Z"), five = Date.parse("2027-01-12T22:00:00Z");
  assert.deepEqual([hoursOf(noon, NOW), hoursOf(five, NOW)], ["in its hours", "before its hours"]);
  assert.deepEqual(writtenFrom(five), { from: "2027-01-12T07:00:00.000Z", to: "2027-01-12T10:00:00.000Z" });
  assert.deepEqual(writtenFrom(noon), { from: "2027-01-12T02:00:00.000Z", to: "2027-01-12T05:00:00.000Z" });
  assert.deepEqual([hoursOf(five, Date.parse("2027-01-12T07:00:00Z")), hoursOf(five, Date.parse("2027-01-12T10:01:00Z")), hoursOf(noon, noon)], ["in its hours", "after its hours", "settled"]);
});

test("a game of the evening before may still be running, so only two days back is called over", () => {
  assert.deepEqual(["2027-01-10", "2027-01-11", "2027-01-12", "2027-01-13"].map((d) => whenOf(d, "2027-01-12")), ["over", "played that day or the evening before", "played that day or the evening before", "still to come"]);
});
