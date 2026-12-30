// algo26: "has this game started?", one answer. Pure; every date is made up and handed in.
import test from "node:test";
import assert from "node:assert/strict";
import { beforeStart, lineIsPast, lineWords, startBounds, startOf, startState } from "./game-start.ts";

const at = (s: string) => Date.parse(s);
// 5:05 AM in New York on 30 December 2026 is 10:05 UTC.
const TIMED = "KXKHLGAME-26DEC300505ANHNAG-ANH";
const DAY = "KXNFLGAME-26DEC13BUFGB-BUF";

test("a start in the ticker: more than an hour before, inside the hour, and from the start on", () => {
  const k = { venue: "kalshi", id: TIMED };
  assert.equal(startOf(k), "2026-12-30T10:05:00.000Z");
  assert.equal(startState(k, at("2026-12-30T09:04:59Z")), "ahead");
  assert.equal(startState(k, at("2026-12-30T09:05:00Z")), "inside", "exactly one hour is not more than one hour");
  assert.equal(startState(k, at("2026-12-30T10:04:59Z")), "inside");
  assert.equal(startState(k, at("2026-12-30T10:05:00Z")), "started");
  assert.equal(startState(k, NaN), "unknown");
});

test("the same clock time is another UTC hour in summer", () => {
  assert.equal(startOf({ venue: "kalshi", id: "KXMLBGAME-27JUL041910NYYBOS-NYY" }), "2027-07-04T23:10:00.000Z");
});

test("only the day in the ticker: ahead before that New York day, started after it, not known during it", () => {
  const k = { venue: "kalshi", id: DAY };
  assert.equal(startOf(k), null);
  assert.equal(startState(k, at("2026-12-13T03:59:00Z")), "ahead");
  assert.equal(startState(k, at("2026-12-13T04:00:00Z")), "unknown", "an hour before New York's midnight");
  assert.equal(startState(k, at("2026-12-13T18:00:00Z")), "unknown");
  assert.equal(startState(k, at("2026-12-14T05:00:00Z")), "started");
  // The bookmaker's own start settles the day.
  assert.equal(startState({ ...k, stated: ["2026-12-13T21:25:00Z"] }, at("2026-12-13T18:00:00Z")), "ahead");
  assert.equal(startState({ ...k, stated: ["2026-12-13T21:25:00Z"] }, at("2026-12-13T22:00:00Z")), "started");
});

test("Polymarket: a stated start or nothing; its stated end is never read, and a ticker shape there means nothing", () => {
  assert.equal(startState({ venue: "polymarket", id: "123" }, at("2026-12-13T18:00:00Z")), "unknown");
  assert.equal(startState({ venue: "polymarket", id: TIMED }, at("2026-12-13T18:00:00Z")), "unknown");
  assert.equal(startState({ venue: "polymarket", id: "123", stated: ["2026-12-13T21:00:00Z"] }, at("2026-12-13T18:00:00Z")), "ahead");
});

test("a game put off, or another day's game: the start is not known, so nothing is compared", () => {
  const other = { venue: "kalshi", id: DAY, stated: ["2026-12-20T18:00:00Z"] };
  assert.equal(startBounds(other).known, "clash");
  assert.equal(startState(other, at("2026-12-10T00:00:00Z")), "unknown");
  // Two stated times: up to three hours apart the earlier one; further apart neither.
  assert.equal(startOf({ venue: "polymarket", id: "1", stated: ["2026-12-20T18:15:00Z", "2026-12-20T18:00:00Z", null] }), "2026-12-20T18:00:00.000Z");
  assert.equal(startOf({ venue: "polymarket", id: "1", stated: ["2026-12-20T18:00:00Z", "2026-12-20T21:00:01Z"] }), null);
});

test("an older row: a later line shows the game had not started; a line after the start shows the start is wrong", () => {
  const p = { venue: "polymarket", id: "1", line: "2026-12-20T12:00:00Z" };
  assert.equal(startState(p, at("2026-12-20T11:57:59Z")), "ahead", "the start was at least 58 minutes after the line");
  assert.equal(startState(p, at("2026-12-20T11:58:00Z")), "unknown");
  assert.equal(startState(p, at("2026-12-25T00:00:00Z")), "unknown", "with no latest time it is never called started");
  assert.equal(startBounds({ venue: "kalshi", id: TIMED, line: "2026-12-30T10:00:00Z" }).known, "clash");
  assert.equal(startBounds({ venue: "kalshi", id: DAY, line: "2026-12-15T10:00:00Z" }).known, "clash");
  assert.equal(startState({ venue: "kalshi", id: DAY, line: "2026-12-13T17:00:00Z" }, at("2026-12-13T16:00:00Z")), "ahead");
});

test("the sentence a visitor reads names no flag, gap or buy", () => {
  const k = { venue: "kalshi", id: TIMED };
  assert.equal(lineWords(k, at("2026-12-30T00:00:00Z")), null);
  assert.equal(beforeStart(k, at("2026-12-30T00:00:00Z")), true);
  const said = [lineWords(k, at("2026-12-30T09:30:00Z")), lineWords(k, at("2026-12-30T11:00:00Z")), lineWords({ venue: "polymarket", id: "1" }, 0)];
  assert.match(said[1] ?? "", /line is from before the start/);
  for (const s of said) assert.ok(s && !/\b(flag|gap|buy|mismatch|edge)/i.test(s), s ?? "null");
});

test("a live read on an open page: past from an hour before the start it states; a read with no start is left alone", () => {
  const r = { startsAt: "2026-12-30T10:05:00Z" };
  assert.deepEqual(["2026-12-30T09:00:00Z", "2026-12-30T09:05:00Z", "2026-12-30T12:00:00Z"].map((t) => lineIsPast(r, at(t))), [false, true, true]);
  assert.equal(lineIsPast({}, at("2026-12-30T12:00:00Z")), false);
});
