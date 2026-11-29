import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeTick, previousClose, readFrame } from "./live-feed.ts";

// A record captured from the feed on 2026-11-29: Ether at about 1,652.57.
const SAMPLE = "CgdFVEgtVVNEFT2SzkQYkNnbhsVoIgNVU0QqA0NDQzApOAFFUbkQP0iAgNmKNVUd5s9EXSmJyERlgKMUQX0jwM1EsAGAgNmKNdgBBOABgIDZijXoAYCA2Yo18gEDRVRIgQIAAADAUCadQYkCAAB4X1qER0L1AoCjFEH9AlG5ED8=";

test("a captured record decodes to its symbol, price, time and change", () => {
  const tick = decodeTick(SAMPLE)!;
  assert.equal(tick.id, "ETH-USD");
  assert.ok(Math.abs(tick.price - 1652.57) < 0.01, String(tick.price));
  assert.equal(new Date(tick.time).toISOString().slice(0, 10), "2026-11-29");
  assert.ok(tick.changePercent != null && Math.abs(tick.changePercent - 0.5653) < 0.001, String(tick.changePercent));
  assert.equal(tick.session, 1);
});

test("the previous close is the price with the day's change taken back out", () => {
  const tick = decodeTick(SAMPLE)!;
  const prev = previousClose(tick)!;
  assert.ok(Math.abs(tick.price / prev - 1 - tick.changePercent! / 100) < 1e-9);
  assert.equal(previousClose({ ...tick, changePercent: null }), null);
});

test("a frame is read only when it is a pricing record", () => {
  assert.equal(readFrame(JSON.stringify({ type: "pricing", message: SAMPLE }))?.id, "ETH-USD");
  assert.equal(readFrame(JSON.stringify({ type: "heartbeat" })), null);
  assert.equal(readFrame("not json"), null);
});

test("damaged or empty records give null instead of a wrong price", () => {
  assert.equal(decodeTick(""), null);
  assert.equal(decodeTick("%%%"), null);
  assert.equal(decodeTick(SAMPLE.slice(0, 20)), null);
  assert.equal(decodeTick(btoa("\x0a\x03ABC")), null);
});
