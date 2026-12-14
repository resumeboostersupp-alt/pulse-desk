// The "Now" cell on pages that list stored closes (realtime stage A): the streamed price beside the stored one, with
// its age from the trade's own time. "Live" only under a minute old; a stored price never appears here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { nowLabel } from "./now-cell.ts";

/** Wednesday 2026-12-09 10:00 New York time (regular session). */
const WED_10AM = Date.parse("2026-12-09T15:00:00Z");
/** Saturday 2026-12-12 noon New York time. */
const SAT_NOON = Date.parse("2026-12-12T17:00:00Z");
/** Wednesday 2026-12-09 7:00 PM New York time (after the close). */
const WED_7PM = Date.parse("2026-12-10T00:00:00Z");

const tick = (asOf: number, session: number | null = 1, price = 12.5) => ({ price, asOf, session });

test("a trade under a minute old reads Live with its age in seconds", () => {
  const l = nowLabel(tick(WED_10AM - 12_000), WED_10AM, "equity");
  assert.equal(l.state, "live");
  assert.equal(l.price, 12.5);
  assert.equal(l.text, "Live · 12s");
});

test("a trade a minute or more old is never Live: it says when it traded", () => {
  const l = nowLabel(tick(WED_10AM - 60_000), WED_10AM, "equity");
  assert.equal(l.state, "aged");
  assert.match(l.text, /^last trade 9:59 AM ET$/);
});

test("pre-market, after-hours and overnight trades are labelled", () => {
  assert.equal(nowLabel(tick(WED_7PM - 5_000, 2), WED_7PM, "equity").text, "Live · 5s · After hours");
  assert.equal(nowLabel(tick(WED_10AM - 5_000, 0), WED_10AM, "equity").session, "Pre-market");
  assert.equal(nowLabel(tick(WED_10AM - 5_000, 3), WED_10AM, "equity").session, "Overnight");
});

test("no streamed trade: no price, and the reason in plain words", () => {
  const open = nowLabel(null, WED_10AM, "equity");
  assert.equal(open.price, null);
  assert.equal(open.state, "none");
  assert.equal(open.text, "no trade yet");
  assert.equal(nowLabel(null, SAT_NOON, "equity").text, "weekend");
  assert.equal(nowLabel(null, WED_7PM, "equity").text, "market closed");
  // Coins trade every day.
  assert.equal(nowLabel(null, SAT_NOON, "crypto").text, "no trade yet");
});

test("a bad price or time is treated as no trade", () => {
  assert.equal(nowLabel({ price: Number.NaN, asOf: WED_10AM, session: 1 }, WED_10AM, "equity").state, "none");
  assert.equal(nowLabel({ price: 0, asOf: WED_10AM, session: 1 }, WED_10AM, "equity").state, "none");
  assert.equal(nowLabel({ price: 3, asOf: Number.NaN, session: 1 }, WED_10AM, "equity").state, "none");
});

test("a trade dated slightly in the future (clock skew) counts as now", () => {
  assert.equal(nowLabel(tick(WED_10AM + 3_000), WED_10AM, "equity").text, "Live · 0s");
});
