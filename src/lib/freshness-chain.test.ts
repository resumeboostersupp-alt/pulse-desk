import assert from "node:assert/strict";
import test from "node:test";
import { batchLag, msText, PAGE_HOLD, STALE_QUOTE_MS, tabChains } from "./freshness-chain.ts";

test("batchLag: the median and largest lag of a batch; closed markets' old quotes and missing times left out", () => {
  const now = 10_000_000;
  assert.deepEqual(batchLag([now - 1000, now - 3000, now - 2000, null], now), { lagMs: 2000, maxMs: 3000, n: 3 });
  assert.deepEqual(batchLag([now - 1000, now - STALE_QUOTE_MS - 1], now, STALE_QUOTE_MS), { lagMs: 1000, maxMs: 1000, n: 1 });
  assert.equal(batchLag([], now), null);
  assert.equal(batchLag([now + 5000], now)?.lagMs, 0, "a quote stamped ahead of the clock is no lag, never negative");
});

test("tabChains: each tab's sources with their measured hops; the slowest of the two delay hops; store age shown, not ranked", () => {
  const chains = tabChains(
    [
      { source: "prices", lagMs: 90_000, maxMs: 300_000, samples: 40, newest: null },
      { source: "bets-kalshi", lagMs: 45_000, maxMs: 60_000, samples: 40, newest: null },
    ],
    { "Stored prices": 600_000, "Kalshi list": 20 * 60_000, "Nightly stock scan": 20 * 3_600_000 },
  );
  const equity = chains.find((c) => c.tab === "equity")!;
  assert.equal(equity.sources.find((s) => s.label === "Stored prices")!.toStoreMs, 90_000);
  assert.equal(equity.sources.find((s) => s.label === "Nightly stock scan")!.storeAgeMs, 20 * 3_600_000);
  assert.deepEqual(equity.slowest, { hop: "source → store", label: "Stored prices", ms: 90_000 });
  const kalshi = chains.find((c) => c.tab === "kalshi")!;
  assert.equal(kalshi.pageHoldMs, PAGE_HOLD.kalshi!.ms);
  assert.equal(kalshi.slowest!.hop, "store → page", "60 s held beats a 45 s read");
  assert.equal(msText(null), "not measured");
  assert.equal(msText(45_000), "45 s");
  assert.equal(msText(90 * 60_000), "90 min");
  assert.equal(msText(5 * 3_600_000), "5.0 h");
});
