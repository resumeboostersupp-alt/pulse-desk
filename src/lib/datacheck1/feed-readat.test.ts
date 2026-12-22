// datacheck1: /api/feeds at 19:30Z on 2026-12-22 called five Macro sections "never read successfully" (macro-extra:bls,
// releases, claims, eia, stocks). Each had been read: their copies were kept before tabs30 taught the Macro store to write
// "at", so they carry only "readAt" (macro-extra.server.ts STORE_VERSION copies: { v, readAt, data }). The rows below
// are those copies' small fields as FEED_ROWS_SQL selects them (the data left out). Failing first: on main's
// feed-cadence.ts each reads "never read successfully".
import assert from "node:assert/strict";
import { test } from "node:test";
import { FEED_ROWS_SQL, judgeFeed } from "../feed-cadence.ts";

const now = Date.parse("2026-12-22T19:30:06Z");

test("a Macro section kept with readAt only is judged by that time, not as never read", () => {
  const bls = judgeFeed({ key: "macro-extra:bls", value: { readAt: "2026-12-22T13:32:10.000Z" } }, now);
  assert.equal(bls.state, "ok", bls.text);
  assert.equal(bls.readAt, "2026-12-22T13:32:10.000Z");
  assert.match(bls.text, /read 6 hours ago/);
  const eia = judgeFeed({ key: "macro-extra:eia", value: { readAt: "2026-12-18T20:33:00.000Z" } }, now);
  assert.equal(eia.state, "late");
  assert.doesNotMatch(eia.text, /never read/);
  assert.match(eia.text, /last read 4 days ago/);
  // "at" still wins when a copy has both (the store writes the same moment into each).
  const yields = judgeFeed({ key: "macro-extra:yields", value: { at: now - 10 * 60_000, readAt: "2026-12-20T00:00:00.000Z" } }, now);
  assert.equal(yields.state, "ok");
  // A copy with neither is still never read.
  assert.match(judgeFeed({ key: "macro-extra:releases", value: {} }, now).text, /never read successfully/);
});

test("the feeds read selects readAt beside at", () => {
  assert.match(FEED_ROWS_SQL, /'readAt', value->'readAt'/);
});
