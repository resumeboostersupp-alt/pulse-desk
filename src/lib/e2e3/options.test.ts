// e2e3 pipeline 9 (options): a contract's volume is the current session's, and a chain page that does not answer marks
// the chain as part read. No network.
//   node --experimental-strip-types --test src/lib/e2e3/options.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { fetchChainPages, parseChainPage } from "../outside/alpaca-options.ts";
import { volumeDay } from "../options-flow.ts";

const snap = (barDay: string) => ({
  snapshots: { AAPL261218C00200000: { latestQuote: { ap: 5.2, bp: 5.0, t: `${barDay}T20:59:58Z` }, latestTrade: { p: 5.1, s: 3, t: `${barDay}T20:44:10Z` }, dailyBar: { t: `${barDay}T05:00:00Z`, v: 5000 } } },
});

test("a daily bar from an earlier session gives no volume for today (before: Friday's 5,000 read as Monday's)", () => {
  assert.equal(parseChainPage(snap("2026-12-18"), "2026-12-21").contracts[0].volume, 0);
  assert.equal(parseChainPage(snap("2026-12-21"), "2026-12-21").contracts[0].volume, 5000);
  assert.equal(parseChainPage(snap("2026-12-18")).contracts[0].volume, 5000, "without a day the bar's volume stands, as before");
});

test("a chain page that does not answer leaves the chain marked part read (before: truncated false, totals short)", async () => {
  let n = 0;
  const day = volumeDay(Date.now());
  const fake = (async () => {
    n++;
    if (n === 1) return new Response(JSON.stringify({ ...snap(day), next_page_token: "p2" }), { status: 200, headers: { "Content-Type": "application/json" } });
    return new Response("", { status: 500 });
  }) as unknown as typeof fetch;
  const got = await fetchChainPages({ symbol: "AAPL", spot: 200, expiry: "2026-12-18", band: 0.2 }, { id: "test", secret: "test" } as never, 3, fake);
  assert.equal(got.truncated, true);
  assert.equal(got.requests, 2);
  assert.equal(got.contracts.length, 1);
  assert.equal(got.contracts[0].volume, 5000);
});

test("the Screener's puts per call reads only the newest session's options reads", async () => {
  const { newestFlowDay } = await import("./flow-day.ts");
  assert.equal(newestFlowDay({ AAPL: { day: "2026-12-21" }, XYZ: { day: "2026-12-18" }, OLD: {} }), "2026-12-21");
  assert.equal(newestFlowDay(null), null);
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(new URL("../screen-all.server.ts", import.meta.url), "utf8"), /if \(flowDay && e\.day && e\.day !== flowDay\) continue;/);
});
