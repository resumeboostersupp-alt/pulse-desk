// polish1 item 5: Live › Monitor's "750 of 1,384 markets have a price less than a minute old right now" moves with the
// clock (uiux3: the live check's settle on live/monitor wide, 6.1 s, was that count turning 739 at 5.6 s, after its quotes
// had ended at 4.3 s). The settle size ignores that count's digits, like the ticking "N s ago" ages (TICK_AGE), so
// Live's settle measures its prices; any other count still counts. The page's probe (scripts/smoke.mjs) does the same.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("the live-price count on Live › Monitor does not hold the settle; other counts still do", async () => {
  const { settleSize, LIVE_COUNT } = await import("../../../scripts/smoke-lib.mjs");
  const line = (a: string, b = "1,384") => `Live monitor\n${a} of ${b} markets have a price less than a minute old right now.`;
  assert.equal(settleSize(line("750"), 40), settleSize(line("739"), 40));
  assert.equal(settleSize(line("1,002"), 40), settleSize(line("98"), 40));
  assert.equal(settleSize("Watching 1,384 markets. 750 have a price less than a minute old right now", 40), settleSize("Watching 1,384 markets. 9 have a price less than a minute old right now", 40));
  assert.notEqual(settleSize(line("750", "1,384"), 40), settleSize(line("750", "11,384"), 40), "the number of markets watched is still a change");
  assert.notEqual(settleSize("637 up", 3), settleSize("1637 up", 3), "a count is still a change");
  const probe = readFileSync(new URL("../../../scripts/smoke.mjs", import.meta.url), "utf8");
  assert.ok(probe.includes(`.replace(/${LIVE_COUNT.source}/g, "#")`), "the page's probe measures the same way");
});
