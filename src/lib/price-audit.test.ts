// The shown-price audit's comparator and tolerances (latency round 2026-12-07). Pure, no network.
//   node --experimental-strip-types --test src/lib/price-audit.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { AUDIT_TOLERANCE, barAt, checkChangeBase, checkDelayLabel, compareFix, comparePrice, compareYield, judgeAudit, shownLabel, type Shown } from "./price-audit.ts";
import { ecbFixAt, readSparkSeries } from "./price-audit.server.ts";
import { yieldChangeBp } from "./live-top.ts";

const NOW = Date.parse("2026-12-07T16:00:00Z");
const s = (o: Partial<Shown> & Pick<Shown, "id" | "kind">): Shown => ({ price: 100, prevClose: 99, asOf: NOW - 1000, ...o });

test("tolerances per kind: coins 0.5%, stocks 0.25%, currencies 0.1%, the fix 0.15%, the 10-year 0.06 points", () => {
  assert.deepEqual(AUDIT_TOLERANCE, { coin: 0.005, equity: 0.0025, fx: 0.001, "fx-fix": 0.0015, yield: 0.06 });
  assert.equal(comparePrice(s({ id: "BTC-USD", kind: "coin", price: 100.4 }), { source: "Coinbase", price: 100 }).ok, true);
  assert.equal(comparePrice(s({ id: "BTC-USD", kind: "coin", price: 100.6 }), { source: "Coinbase", price: 100 }).ok, false);
  assert.equal(comparePrice(s({ id: "SPY", kind: "equity", price: 100.2 }), { source: "Pyth Pro", price: 100 }).ok, true);
  assert.equal(comparePrice(s({ id: "SPY", kind: "equity", price: 100.3 }), { source: "Pyth Pro", price: 100 }).ok, false);
  assert.equal(comparePrice(s({ id: "EURUSD=X", kind: "fx", price: 1.0871 }), { source: "Pyth Pro", price: 1.086 }).ok, false);
  assert.match(comparePrice(s({ id: "SPY", kind: "equity" }), { source: "Pyth Pro", price: null }).text, /gave no price/);
});

test("delay labels: a future or Cboe index is never Live and must carry a time at least five minutes old", () => {
  const delayed = checkDelayLabel(s({ id: "ES=F", kind: "future", asOf: NOW - 10 * 60_000 }), NOW)!;
  assert.equal(delayed.ok, true);
  assert.match(delayed.text, /shown Delayed \(10 min old\)/);
  const tooFresh = checkDelayLabel(s({ id: "ES=F", kind: "future", asOf: NOW - 20_000 }), NOW)!;
  assert.equal(tooFresh.ok, false, "a fresh-looking time on a delayed feed would be labelled Live");
  assert.equal(shownLabel(s({ id: "ES=F", kind: "future", asOf: NOW - 20_000 }), NOW).status, "live");
  assert.equal(checkDelayLabel(s({ id: "^VIX", kind: "index", asOf: NOW - 15 * 60_000 }), NOW)!.ok, true);
  assert.equal(checkDelayLabel(s({ id: "SPY", kind: "equity" }), NOW), null);
});

test("change base: a day's change over 25% means the base is wrong; coins have none from Yahoo's close", () => {
  assert.equal(checkChangeBase(s({ id: "SPY", kind: "equity", price: 721.52, prevClose: 728.08 })).ok, true);
  assert.equal(checkChangeBase(s({ id: "SPY", kind: "equity", price: 721.52, prevClose: 72.8 })).ok, false);
  assert.equal(checkChangeBase(s({ id: "SPY", kind: "equity", prevClose: null })).ok, false);
});

test("the ECB fix: Yahoo's minute bar at 14:15 Frankfurt time vs the reference rate", () => {
  assert.equal(new Date(ecbFixAt("2026-12-07")).toISOString(), "2026-12-07T13:15:00.000Z", "CET in winter");
  assert.equal(new Date(ecbFixAt("2026-07-07")).toISOString(), "2026-07-07T12:15:00.000Z", "CEST in summer");
  const at = ecbFixAt("2026-12-07");
  const times = [at - 120_000, at - 60_000, at + 60_000];
  assert.deepEqual(barAt(times, [1.08, 1.087, 1.2], at), { price: 1.087, at: at - 60_000 });
  assert.deepEqual(barAt([at - 10 * 60_000], [1.08], at), { price: null, at: null }, "no bar within three minutes");
  assert.equal(compareFix({ price: 1.087, at }, { rate: 1.0865, day: "2026-12-07" }).ok, true);
  assert.equal(compareFix({ price: 1.0885, at }, { rate: 1.0865, day: "2026-12-07" }).ok, false);
  assert.equal(compareFix({ price: null, at: null }, { rate: 1.0865, day: "2026-12-07" }).ok, true);
});

test("the 10-year: compared only for the same day, within 0.06 points", () => {
  assert.equal(compareYield({ value: 5.022, day: "2026-12-04" }, { y10: 5.01, day: "2026-12-04" }).ok, true);
  assert.equal(compareYield({ value: 5.09, day: "2026-12-04" }, { y10: 5.01, day: "2026-12-04" }).ok, false);
  assert.match(compareYield({ value: 5.09, day: "2026-12-03" }, { y10: 5.01, day: "2026-12-04" }).text, /not for the same day/);
});

test("the 10-year's tile shows its change in basis points, not as a percent of the yield", () => {
  // 5.02% from 5.04%: -2 bp (as a percent of the level it was -0.40%).
  assert.equal(yieldChangeBp(5.02, 5.02 / 5.04 - 1), -2);
  assert.equal(yieldChangeBp(null, 0.01), null);
});

test("the spark reader keeps the page's price, previous close, time and minute series", () => {
  const raw = { spark: { result: [{ symbol: "EURUSD=X", response: [{ meta: { regularMarketPrice: 1.0867, chartPreviousClose: 1.083, regularMarketTime: 1796659200 }, timestamp: [1796659140], indicators: { quote: [{ close: [1.0866] }] } }] }] } };
  const m = readSparkSeries(raw).get("EURUSD=X")!;
  assert.deepEqual([m.shown.price, m.shown.prevClose, m.shown.asOf, m.times[0], m.closes[0]], [1.0867, 1.083, 1796659200000, 1796659140000, 1.0866]);
});

test("the daily check: a miss is amber, never red; no stored audit is amber", () => {
  const items = judgeAudit({ at: "2026-12-07T16:00:00Z", rows: [{ id: "BTC-USD", what: "x", ok: false, check: "price", text: "t" }, { id: "SPY", what: "y", ok: true, check: "change", text: "u" }], notes: [] }, NOW);
  assert.ok(items.every((i) => i.level !== ("red" as string)));
  assert.equal(items.find((i) => i.id === "audit-price-BTC-USD")!.level, "amber");
  assert.match(items[0].text, /1 of 2 checks inside their limits/);
  assert.equal(judgeAudit(null, NOW)[0].level, "amber");
});
