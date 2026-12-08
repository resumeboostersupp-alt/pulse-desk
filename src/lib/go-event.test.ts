import { test } from "node:test";
import assert from "node:assert/strict";
import { hrefOf, marketLink, sourceLink, testLink } from "./go-event.ts";
import { sectionSlug } from "./palette.ts";
import { CHIP_HELP, feedLineWords, sourceRowFor } from "./feed-chip.ts";

test("a link's address opens the same page and place after a reload", () => {
  assert.equal(hrefOf(testLink("2026-11-30-published-signals")), "/?tab=model#test-2026-11-30-published-signals");
  assert.equal(hrefOf(marketLink("AAPL", "Apple")), "/?tab=markets&s=AAPL&k=equity&n=Apple");
  assert.equal(hrefOf(marketLink("BTC", "Bitcoin", "crypto")), "/?tab=markets&s=BTC-USD&k=crypto&sym=BTC&n=Bitcoin");
  assert.match(hrefOf(sourceLink("FINRA OTC Transparency")), /^\/\?tab=sources#src-finra-otc-transparency$/);
  assert.equal(hrefOf({ tab: "today" }), "/");
});

test("section anchors are stable, short and safe", () => {
  assert.equal(sectionSlug("Dark-pool volume by stock (FINRA)"), "dark-pool-volume-by-stock-finra");
  assert.equal(sectionSlug("  Politicians' trades  "), "politicians-trades");
  assert.ok(sectionSlug("x".repeat(200)).length <= 48);
  assert.equal(sectionSlug("Upcoming catalysts"), sectionSlug("Upcoming catalysts"), "same heading, same address on every load");
});

test("a late feed says whose it is and links to that source's row", () => {
  const w = feedLineWords({ key: "feed:coin-tape:ALGO", text: "feed:coin-tape:ALGO: last read 6 minutes ago, past twice its 1 minutes cadence." }, { "coin-tape": "Coinbase Exchange" });
  assert.deepEqual(w, { source: "Coinbase Exchange", what: "coin tape (ALGO)", text: "last read 6 minutes ago, past twice its 1 minutes cadence." });
  const rows = ["Coinbase Exchange API, api.exchange.coinbase.com", "OKX public API"];
  assert.equal(sourceRowFor("Coinbase Exchange", rows), rows[0]);
  assert.equal(sourceRowFor("OKX", rows), rows[1]);
  assert.equal(sourceRowFor("Nobody", rows), null);
  assert.equal(sourceRowFor(null, rows), null);
  // A line that is not a feed keeps the server's words.
  assert.equal(feedLineWords({ text: "The collector has not run for 3 hours." }, {}).text, "The collector has not run for 3 hours.");
  assert.ok(CHIP_HELP.warn.includes("nothing to do"));
});
