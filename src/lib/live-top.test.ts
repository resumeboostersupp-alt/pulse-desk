// The Live tab's top: the market clock line, the pulse lists, sparklines and the last-hour prediction-market moves.
import test from "node:test";
import assert from "node:assert/strict";
import { countdown, marketClock, PULSE, SECTORS, sparkPath } from "./live-top.ts";
import { betMovesOf } from "./live-top.server.ts";

test("market clock: pre-market counts to the open, the session to the close, a Friday evening to Monday's open", () => {
  const pre = marketClock(Date.parse("2026-12-07T13:00:00Z")); // 8:00 ET Monday
  assert.equal(pre.session, "pre");
  assert.equal(pre.next.what, "opens");
  assert.equal(new Date(pre.next.at).toISOString(), "2026-12-07T14:30:00.000Z");
  const reg = marketClock(Date.parse("2026-12-07T15:00:00Z"));
  assert.equal(reg.session, "regular");
  assert.equal(new Date(reg.next.at).toISOString(), "2026-12-07T21:00:00.000Z");
  const fri = marketClock(Date.parse("2026-12-12T00:30:00Z")); // Friday 19:30 ET
  assert.equal(fri.session, "after");
  assert.equal(new Date(fri.next.at).toISOString(), "2026-12-14T14:30:00.000Z");
  const half = marketClock(Date.parse("2026-11-27T15:00:00Z"));
  assert.equal(half.halfDay, true);
  assert.equal(new Date(half.next.at).toISOString(), "2026-11-27T18:00:00.000Z");
  assert.equal(marketClock(Date.parse("2026-12-25T15:00:00Z")).holiday, true);
});

test("countdown words, pulse and sector lists, sparkline", () => {
  assert.equal(countdown(45 * 60_000), "45 min");
  assert.equal(countdown(192 * 60_000), "3 h 12 min");
  assert.equal(countdown(52 * 3600_000), "2 d 4 h");
  assert.equal(countdown(-1), "now");
  assert.ok(PULSE.some((p) => p.id === "^VIX") && PULSE.some((p) => p.id === "BTC-USD"));
  assert.equal(SECTORS.length, 11);
  assert.equal(sparkPath([1]), null);
  assert.equal(sparkPath([1, 2], 10, 10), "M0.0,10.0 L10.0,0.0");
});

test("prediction markets: first and last mid of the hour, biggest move first, flat and one-tick markets dropped", () => {
  const t = (id: string, at: string, bid: number, ask: number) => ({ venue: "kalshi", id, at, bid, ask });
  const m = betMovesOf([t("A", "2026-12-07T15:00:00Z", 0.4, 0.42), t("A", "2026-12-07T15:50:00Z", 0.5, 0.52), t("B", "2026-12-07T15:00:00Z", 0.6, 0.62), t("B", "2026-12-07T15:40:00Z", 0.57, 0.59), t("C", "2026-12-07T15:00:00Z", 0.1, 0.12), t("D", "2026-12-07T15:00:00Z", 0.3, 0.3), t("D", "2026-12-07T15:30:00Z", 0.3, 0.3)]);
  assert.deepEqual(m.map((x) => x.id), ["A", "B"]);
  assert.ok(Math.abs(m[0].move - 0.1) < 1e-12);
  assert.equal(m[0].minutes, 50);
});
