// The chain explorer's pure parts on the saved SOFI chain (Nasdaq, read 2026-12-06): packing, our IV and greeks, the
// ladder's unusual marks, per-expiry stats (max pain, straddle band), smile, OI bars, earnings context, "what happened
// after" and the sticky filters.
//   node --experimental-strip-types --test src/lib/options-explorer.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseNasdaqChain, maxPain } from "./options-flow.ts";
import { afterOf, atmIndex, decodePrefs, earningsContext, encodePrefs, expiryStats, greeks, ladderOf, moveBand, oiBars, packChain, priceAt, printKeys, smileOf, unpack, whyParts } from "./options-explorer.ts";
import { UNUSUAL_RULE, type UnusualRow } from "./options-unusual.ts";

const SOFI = parseNasdaqChain(JSON.parse(readFileSync(new URL("./__fixtures__/nasdaq-option-chain-SOFI-all-2026-12-06.json", import.meta.url), "utf8")), "SOFI")!;
const TODAY = "2026-12-07";

test("packing keeps strikes within half the price from today on, and unpacks to the same contracts", () => {
  const p = packChain(SOFI, "2026-12-07T15:00:00Z", "explorer", TODAY);
  assert.equal(p.symbol, "SOFI");
  assert.equal(p.spot, 12.925);
  assert.equal(p.lastTradeOn, "2026-12-04");
  assert.ok(p.c.length > 50 && p.c.length <= SOFI.contracts.length);
  assert.ok(p.c.every(([, , k]) => Math.abs(k / p.spot - 1) <= 0.5));
  const back = unpack(p);
  const orig = SOFI.contracts.find((c) => c.expiry === back[0].expiry && c.strike === back[0].strike && c.type === back[0].type)!;
  assert.deepEqual([back[0].bid, back[0].ask, back[0].last, back[0].volume, back[0].openInterest], [orig.bid, orig.ask, orig.last, orig.volume, orig.openInterest]);
  assert.ok(JSON.stringify(p).length < 60_000, "compact");
});

test("greeks: call delta in (0,1), put = call - 1, gamma positive; IV round-trips through our price", () => {
  const c = greeks("C", 100, 100, 30, 0.4, 0.043)!;
  const p = greeks("P", 100, 100, 30, 0.4, 0.043)!;
  assert.ok(c.delta > 0.5 && c.delta < 0.6);
  assert.ok(Math.abs(p.delta - (c.delta - 1)) < 1e-12);
  assert.ok(c.gamma > 0 && Math.abs(c.gamma - p.gamma) < 1e-12);
  assert.equal(greeks("C", 100, 100, 0, 0.4, 0.04), null, "an expiry today has none");
  const contracts = [{ id: "x", expiry: "2027-01-06", type: "C" as const, strike: 100, bid: 0, ask: 0, last: null, volume: 0, openInterest: 10, iv: null, change: null }];
  const price = priceAt("C", 100, 100, 30, 0.4, 0.05);
  contracts[0].bid = price - 0.01;
  contracts[0].ask = price + 0.01;
  const [r] = ladderOf({ contracts, expiry: "2027-01-06", spot: 100, today: TODAY, rate: 0.05 });
  assert.ok(Math.abs(r.call!.iv! - 0.4) < 0.005, `IV ${r.call!.iv}`);
});

test("the ladder: calls and puts by strike, unusual marks from the rule and from today's prints", () => {
  const cs = unpack(packChain(SOFI, "2026-12-07T15:00:00Z", "explorer", TODAY));
  const expiry = cs[0].expiry;
  const rungs = ladderOf({ contracts: cs, expiry, spot: SOFI.spot, today: TODAY, rate: 0.04, printIds: printKeys([{ type: "P", expiry, strike: 12 } as UnusualRow]) });
  assert.ok(rungs.length > 5);
  assert.ok(rungs.every((r, i) => i === 0 || rungs[i - 1].strike < r.strike));
  const at = atmIndex(rungs, SOFI.spot);
  assert.ok(Math.abs(rungs[at].strike - SOFI.spot) <= Math.min(...rungs.map((r) => Math.abs(r.strike - SOFI.spot))));
  const twelve = rungs.find((r) => r.strike === 12);
  if (twelve?.put) assert.equal(twelve.put.unusual, "print");
  for (const r of rungs) for (const leg of [r.call, r.put]) if (leg && leg.unusual === "rule") assert.ok(leg.volume >= 500 && leg.oi != null && leg.volume >= 3 * Math.max(leg.oi, 1));
});

test("per expiry: max pain matches the shared function; the band is price ± straddle", () => {
  const cs = unpack(packChain(SOFI, "2026-12-07T15:00:00Z", "explorer", TODAY));
  const stats = expiryStats(cs, SOFI.spot, TODAY, 0.04);
  assert.ok(stats.length >= 5);
  const s = stats.find((x) => x.straddle != null)!;
  assert.equal(s.maxPain, maxPain(cs.filter((c) => c.expiry === s.expiry)));
  const band = moveBand(s, SOFI.spot)!;
  assert.ok(Math.abs(band.high - band.low - 2 * s.straddle!) < 1e-9);
  assert.equal(moveBand({ straddle: null }, 10), null);
  const rungs = ladderOf({ contracts: cs, expiry: s.expiry, spot: SOFI.spot, today: TODAY, rate: 0.04 });
  const smile = smileOf(rungs, SOFI.spot);
  assert.ok(smile.every((p) => (p.strike < SOFI.spot ? p.side === "put" : p.side === "call")));
  const bars = oiBars(rungs, SOFI.spot);
  assert.ok(bars.every((b) => Math.abs(b.strike / SOFI.spot - 1) <= 0.25 && b.calls + b.puts > 0));
});

test("earnings context: the first expiry after the report (an after-close report on an expiry day needs the next one)", () => {
  const stats = [
    { expiry: "2026-12-11", dte: 4, contracts: 2, callVolume: 0, putVolume: 0, callOi: 0, putOi: 0, oiCoverage: 1, atmStrike: 10, atmIv: 0.5, straddle: 0.5, straddleAtStrike: 0.5, straddleMethod: "at the strike" as const, maxPain: 10 },
    { expiry: "2026-12-18", dte: 11, contracts: 2, callVolume: 0, putVolume: 0, callOi: 0, putOi: 0, oiCoverage: 1, atmStrike: 10, atmIv: 0.5, straddle: 0.8, straddleAtStrike: 0.8, straddleMethod: "at the strike" as const, maxPain: 10 },
  ];
  const before = earningsContext(stats, 10, { date: "2026-12-11", timing: "before the open" }, [0.05, 0.1, 0.02]);
  assert.equal(before.implied?.expiry, "2026-12-11");
  const after = earningsContext(stats, 10, { date: "2026-12-11", timing: "after the close" }, [0.05, 0.1, 0.02]);
  assert.equal(after.implied?.expiry, "2026-12-18");
  assert.ok(Math.abs(after.implied!.move - 0.08) < 1e-12);
  assert.equal(after.median, 0.05);
  assert.equal(after.above, 1, "only the 10% log move beats ln(1.08)");
  assert.equal(earningsContext(stats, 10, null, []).implied, null);
});

test("what happened after: raw close-to-close 1, 5 and 20 sessions on, null when not yet", () => {
  const closes: Array<[string, number]> = Array.from({ length: 8 }, (_, i) => [`2026-12-${String(7 + i).padStart(2, "0")}`, 100 + i]);
  const a = afterOf(closes, "2026-12-07");
  assert.ok(Math.abs(a[1]! - 0.01) < 1e-12);
  assert.ok(Math.abs(a[5]! - 0.05) < 1e-12);
  assert.equal(a[20], null);
  assert.deepEqual(afterOf(closes, "2026-11-30"), { 1: null, 5: null, 20: null });
});

test("sticky filters round-trip through the address string; junk is ignored", () => {
  const p = { type: "C" as const, minPremium: 100_000, maxDte: 7, sector: "Health Care", otmOnly: true, boughtOnly: true, sort: "score" as const, symbol: "SNDK" };
  const back = decodePrefs(encodePrefs(p));
  assert.deepEqual(back, { ...p });
  assert.equal(encodePrefs({ type: "both", minPremium: 0, maxDte: null }), "");
  assert.deepEqual(decodePrefs("t:X,p:-5,n:not a symbol,zzz"), { type: "both", minPremium: 0, maxDte: null });
});

test("why unusual: each part's points add up to the score", () => {
  const parts = { volOi: 1, ownAvg: 0, premium: 0.5, shortDated: 1, otm: 0.25, share: 0.4, side: 1 };
  const w = whyParts({ parts }, UNUSUAL_RULE.weights);
  const total = w.reduce((a, p) => a + p.points, 0);
  const score = Object.entries(parts).reduce((a, [k, v]) => a + v * UNUSUAL_RULE.weights[k as keyof typeof parts], 0) * 100;
  assert.ok(Math.abs(total - score) < 0.2);
  assert.ok(w.every((p, i) => i === 0 || w[i - 1].points >= p.points));
});
