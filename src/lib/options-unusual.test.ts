// Options round 2, the pure parts: the options card (our own IV, skew, term, moves, gamma exposure, unusual strikes),
// the unusual-trades detector (prints between snapshots, side hint, score, exclusions, filters, clusters), the
// round's tallies, and the Deribit summary. On the saved real Nasdaq SOFI chain (read 2026-12-06, Friday's figures)
// and small hand-built chains. No network, no database.
//
//   node --experimental-strip-types --test src/lib/options-unusual.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseNasdaqChain, type FlowContract } from "./options-flow.ts";
import { atmByExpiry, buildCard, cardDay, DEALER_SIGN, gammaExposure, gammaOf, ivRank, iv30, oiChange, skew25, withIv, IV_RANK_MIN_DAYS } from "./options-card.ts";
import { applyFilters, clustersOf, cryptoOptionsSummary, markSpreads, ownAverage, ownBaseRate, ownJumpRate, partsOf, printsSince, scoreOf, sideHint, snapOf, topBoughtCallClusters, unusualRows, UNUSUAL_RULE, type HistDay, type ReadContext, type UnusualRow } from "./options-unusual.ts";
import { gradeCardDay, tallyClusters, tallyGex, tallyIvRank, tallyStrikes, welch, type CardGradeDay } from "./options-tests.ts";

const ALL = JSON.parse(readFileSync(new URL("./__fixtures__/nasdaq-option-chain-SOFI-all-2026-12-06.json", import.meta.url), "utf8"));
const SOFI = parseNasdaqChain(ALL, "SOFI")!;
const TODAY = "2026-12-04";

const c = (over: Partial<FlowContract> & Pick<FlowContract, "id" | "type" | "strike" | "expiry">): FlowContract => ({ volume: 0, openInterest: null, iv: null, bid: null, ask: null, last: null, change: null, ...over });
const ctx = (over: Partial<ReadContext> = {}): ReadContext => ({ symbol: "SOFI", spot: SOFI.spot, today: TODAY, at: "2026-12-04T21:30:00Z", nyMinute: 16 * 60 + 30, prev: null, prevMinute: null, hist: [], earnings: null, exDividend: null, ...over });

// ------------------------------------------------------------------ the card

test("card on the saved SOFI chain: our own IV, a put skew, the front expiry dearer, moves, ratios and the one unusual strike", () => {
  const card = buildCard({ chain: SOFI, today: TODAY, ivHistory: [], prevOi: null, prevOiDay: null, prevSkew: null, earnings: { date: "2027-01-26", timing: "before the open" } });
  assert.equal(card.spot, 12.925);
  assert.ok(card.iv30! > 0.3 && card.iv30! < 0.9, `iv30 ${card.iv30}`);
  assert.ok(card.ivCount > 100 && card.ivCount < card.contracts);
  assert.ok(card.skew && card.skew.skew > 0, "puts dearer than calls at 25 delta");
  assert.equal(card.term.front?.expiry, "2026-12-11");
  assert.equal(card.term.shape, "inverted");
  assert.equal(card.moveNext?.expiry, "2026-12-11");
  assert.ok(card.moveNext!.move > 0.03 && card.moveNext!.move < 0.12);
  assert.ok(card.moveEarnings && card.moveEarnings.expiry > "2027-01-26", "the straddle of an expiry after the report");
  // Volumes and open interest add up to the chain's own totals.
  assert.equal(card.ratios.callVolume, 129221);
  assert.equal(card.ratios.putVolume, 63817);
  assert.equal(card.ratios.pcVolume, Math.round((63817 / 129221) * 1000) / 1000);
  // Exactly one contract traded over 500 and over 3x its open interest: the Jan 8 $13.50 call (12,141 vs 902).
  assert.deepEqual(card.unusualStrikes.map((u) => [u.id, u.volume, u.openInterest]), [["SOFI270108C00013500", 12141, 902]]);
  assert.equal(card.maxPain?.expiry, "2026-12-11");
  assert.ok(card.expiryShare.length > 0 && card.expiryShare[0].share <= 1);
  assert.ok(card.gex && card.gex.byStrike.length > 0 && Number.isFinite(card.gex.total));
  assert.equal(card.ivRank.rank, null, "no history yet");
  const d = cardDay(card);
  assert.equal(d.ucs, 1);
  assert.equal(d.iv, card.iv30);
});

test("IV rank and percentile need 20 stored days, then read against the stock's own range", () => {
  assert.equal(ivRank(0.5, Array(IV_RANK_MIN_DAYS - 1).fill(0.4)).rank, null);
  const hist = Array.from({ length: 40 }, (_, i) => 0.2 + i * 0.01); // 0.20 .. 0.59
  const r = ivRank(0.4, hist);
  assert.ok(Math.abs(r.rank! - (0.4 - 0.2) / (0.59 - 0.2)) < 1e-9);
  assert.equal(r.pct, 20 / 40);
  assert.equal(ivRank(0.7, hist).rank, 1, "a new high ranks 1");
});

test("30-day IV interpolates total variance between the expiries either side", () => {
  const v = iv30([
    { expiry: "a", dte: 20, strike: 1, iv: 0.4, straddle: null },
    { expiry: "b", dte: 40, strike: 1, iv: 0.5, straddle: null },
  ])!;
  const expect = Math.sqrt((0.16 * 20 + (0.25 * 40 - 0.16 * 20) * 0.5) / 30);
  assert.ok(Math.abs(v - expect) < 1e-12);
});

test("gamma exposure: a lone call counts negative and a lone put positive (dealers short calls, long puts); zero gamma between them", () => {
  assert.equal(DEALER_SIGN.C, -1);
  const mk = (type: "C" | "P", k: number) => ({ ...c({ id: `X${type}${k}`, type, strike: k, expiry: "2027-01-15", openInterest: 1000 }), dte: 30, ivEst: 0.5 });
  const atm = [{ expiry: "2027-01-15", dte: 30, strike: 100, iv: 0.5, straddle: null }];
  assert.ok(gammaExposure([mk("C", 100)], 100, atm)!.total < 0);
  assert.ok(gammaExposure([mk("P", 100)], 100, atm)!.total > 0);
  // Puts below the price, calls above: positive below, negative above; the flip sits between the strikes.
  const g = gammaExposure([mk("P", 95), mk("C", 105)], 100, atm)!;
  assert.ok(g.zeroGamma! > 95 && g.zeroGamma! < 105, `zero gamma ${g.zeroGamma}`);
  const gm = gammaOf(100, 100, 30 / 365, 0.5)!;
  assert.ok(Math.abs(gammaExposure([mk("P", 100)], 100, atm)!.total - gm * 1000 * 100 * 100 * 100 * 0.01) < 1e-6);
});

test("skew needs quoted out-of-the-money strikes on both sides; open interest change lists the largest moves", () => {
  const cs = withIv(SOFI.contracts, SOFI.spot, TODAY);
  const atm = atmByExpiry(cs, SOFI.spot);
  assert.ok(atm.length >= 3 && atm.every((e, i) => i === 0 || e.dte >= atm[i - 1].dte));
  assert.ok(skew25(cs, SOFI.spot));
  assert.equal(skew25(cs.filter((x) => x.type === "C"), SOFI.spot), null);
  const ch = oiChange([[10, 100, 50], [11, 0, 10]], [[10, 40, 50], [12, 5, 0]])!;
  assert.deepEqual(ch, [{ strike: 10, calls: 60, puts: 0 }, { strike: 11, calls: 0, puts: 10 }, { strike: 12, calls: -5, puts: 0 }]);
  assert.equal(oiChange([], null), null);
});

// ------------------------------------------------------------------ the detector

test("side hint: at or above the ask bought, at or below the bid sold, between unknown", () => {
  assert.equal(sideHint({ last: 1.1, bid: 1, ask: 1.1 }), "bought");
  assert.equal(sideHint({ last: 1.2, bid: 1, ask: 1.1 }), "bought");
  assert.equal(sideHint({ last: 1, bid: 1, ask: 1.1 }), "sold");
  assert.equal(sideHint({ last: 1.05, bid: 1, ask: 1.1 }), "unknown");
  assert.equal(sideHint({ last: null, bid: 1, ask: 1.1 }), "unknown");
});

test("prints are the volume added since the previous snapshot; small contracts are left out of a snapshot", () => {
  const a = c({ id: "A", type: "C", strike: 10, expiry: "2027-01-15", volume: 500 });
  const b = c({ id: "B", type: "C", strike: 11, expiry: "2027-01-15", volume: 15 });
  const snap = snapOf([a, b], "t0");
  assert.deepEqual(snap.vol, { A: 500 });
  const later = [{ ...a, volume: 900 }, { ...b, volume: 40 }];
  assert.deepEqual([...printsSince(later, snap)], [["A", 400], ["B", 40]]);
  assert.deepEqual([...printsSince(later, null)], [["A", 900], ["B", 40]]);
});

test("score parts are 0..1 and weighted to 0..100; a missing figure earns nothing", () => {
  const w = UNUSUAL_RULE.weights;
  assert.ok(Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 1) < 1e-12);
  const top = partsOf({ volume: 10_000, openInterest: 100, ownMean: 10, premium: 50_000_000, dte: 3, otm: 0.5, share: 0.9, side: "bought" });
  assert.equal(scoreOf(top), 100);
  const none = partsOf({ volume: 100, openInterest: null, ownMean: null, premium: UNUSUAL_RULE.minPremium, dte: 200, otm: -0.1, share: null, side: "sold" });
  assert.equal(scoreOf(none), 0);
  assert.equal(partsOf({ volume: 100, openInterest: null, ownMean: null, premium: 1, dte: 200, otm: null, share: null, side: "unknown" }).side, UNUSUAL_RULE.sideUnknown);
});

test("SOFI's whole day as one print: candidates pass both floors, the 13.50 call ranks near the top, rows sorted by score", () => {
  const rows = unusualRows(SOFI.contracts, ctx());
  assert.ok(rows.length > 10);
  assert.ok(rows.every((r) => r.print >= UNUSUAL_RULE.minPrint && r.premium >= UNUSUAL_RULE.minPremium));
  assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].score >= r.score));
  const k = rows.findIndex((r) => r.id === "SOFI270108C00013500");
  assert.ok(k >= 0 && k < 5, `rank ${k}`);
  assert.ok(rows.every((r) => r.from === null && r.lateDay === false), "a window from the open is never late day");
  // In a window from the open only exactly equal sizes pair as spread legs.
  for (const r of rows.filter((x) => x.excluded === "spread")) assert.ok(rows.some((o) => o !== r && o.expiry === r.expiry && o.print === r.print));
});

test("exclusions: spread legs in one window, a roll to a later expiry, open interest that fell, a dividend play", () => {
  const base = (over: Partial<UnusualRow>): UnusualRow => ({ symbol: "X", id: "x", type: "C", expiry: "2027-01-15", strike: 10, dte: 30, spot: 10, otm: 0, print: 1000, from: "t0", to: "t1", lateDay: false, dayVolume: 1000, openInterest: 5000, volOi: 0.2, ownMean: null, strikeMean: null, premium: 100_000, share: 0.1, side: "unknown", last: null, bid: null, ask: null, parts: partsOf({ volume: 1, openInterest: 1, ownMean: null, premium: 1, dte: 1, otm: 0, share: 0, side: "unknown" }), score: 1, excluded: null, why: null, earningsBefore: null, earningsDate: null, ...over });
  const rows = [base({ id: "a", strike: 10, print: 1000 }), base({ id: "b", strike: 12, print: 1010 }), base({ id: "c", strike: 14, print: 3000 })];
  markSpreads(rows);
  assert.deepEqual(rows.map((r) => r.excluded), ["spread", "spread", null]);
  // A roll: a closing-sized print and the same size in a later expiry.
  const spot = 10;
  const chain = [
    c({ id: "N1", type: "C", strike: 11, expiry: "2026-12-18", volume: 800, openInterest: 5000, bid: 1, ask: 1.1, last: 1.05 }),
    c({ id: "N2", type: "C", strike: 11, expiry: "2027-01-15", volume: 800, openInterest: 100, bid: 1.5, ask: 1.6, last: 1.55 }),
  ];
  const rolled = unusualRows(chain, { ...ctx(), symbol: "X", spot, prev: { at: "t0", vol: {} }, prevMinute: 600 });
  assert.deepEqual(rolled.map((r) => r.excluded), ["closing", "closing"]);
  // Open interest fell after a stored day it traded: closing.
  const fell = unusualRows([c({ id: "F", type: "C", strike: 11, expiry: "2027-01-15", volume: 600, openInterest: 3000, bid: 1, ask: 1.1, last: 1.1 })], { ...ctx(), symbol: "X", spot, hist: [{ day: "2026-12-03", vol: { F: 900 }, oi: { F: 4000 } }] });
  assert.equal(fell[0].excluded, "closing");
  assert.match(fell[0].why ?? "", /fell from 4,000 to 3,000/);
  // An in-the-money call two days before the ex-date: dividend play.
  const div = unusualRows([c({ id: "D", type: "C", strike: 8, expiry: "2027-01-15", volume: 600, openInterest: 10, bid: 2, ask: 2.1, last: 2.1 })], { ...ctx(), symbol: "X", spot, exDividend: "2026-12-06" });
  assert.equal(div[0].excluded, "dividend");
});

test("own trailing average needs three stored days; late day needs a window that began after 2 pm", () => {
  const hist: HistDay[] = [{ day: "1", vol: { A: 100 }, oi: {} }, { day: "2", vol: {}, oi: {} }, { day: "3", vol: { A: 200 }, oi: {} }];
  assert.deepEqual(ownAverage("A", hist.slice(0, 2)), { mean: null, days: 2 });
  assert.equal(ownAverage("A", hist).mean, 100);
  const chain = [c({ id: "L", type: "C", strike: 14, expiry: "2026-12-11", volume: 900, openInterest: 50, bid: 0.5, ask: 0.55, last: 0.55 })];
  assert.equal(unusualRows(chain, ctx({ nyMinute: 15 * 60 + 20, prev: { at: "t", vol: { L: 100 } }, prevMinute: 14 * 60 + 5 }))[0].lateDay, true);
  assert.equal(unusualRows(chain, ctx({ nyMinute: 15 * 60 + 20, prev: { at: "t", vol: { L: 100 } }, prevMinute: 11 * 60 }))[0].lateDay, false);
});

test("filters, clusters and the daily top list", () => {
  const rows = unusualRows(SOFI.contracts, ctx({ earnings: { date: "2026-12-20", timing: null } }));
  const calls = applyFilters(rows, { type: "C", minPremium: 100_000, maxDte: 30, otmOnly: true });
  assert.ok(calls.every((r) => r.type === "C" && r.premium >= 100_000 && r.dte <= 30 && r.otm! > 0 && !r.excluded));
  assert.ok(applyFilters(rows, { boughtOnly: true }).every((r) => r.side === "bought"));
  assert.ok(applyFilters(rows, { opening: true }).every((r) => r.dayVolume > (r.openInterest ?? Infinity)));
  assert.ok(applyFilters(rows, { beforeEarnings: true }).every((r) => r.expiry > "2026-12-20"));
  assert.equal(applyFilters(rows, { under10: true }).length, 0, "SOFI is above $10");
  assert.equal(applyFilters(rows, { sector: "Finance" }, { SOFI: "Finance" }).length, applyFilters(rows, {}).length);
  const cl = clustersOf(rows);
  assert.deepEqual(cl.map((x) => x.direction).sort(), ["calls", "puts"]);
  assert.ok(cl.every((x) => x.rows === rows.filter((r) => !r.excluded && (r.type === "C") === (x.direction === "calls")).length));
  const top = topBoughtCallClusters([...cl, { ...cl[0], symbol: "NOBUY", direction: "calls", bought: 0, score: 999 }]);
  assert.ok(top.every((x) => x.direction === "calls" && x.bought >= 1));
});

// ------------------------------------------------------------------ the tallies

test("card grading: arms, base, jumps and the index-days; tallies stay 'collecting' until their counts", () => {
  const rows = [
    { symbol: "HI", ivr: 0.9, iv: 0.5, skc: -0.05, ucs: 1, gex: null },
    { symbol: "LO", ivr: 0.1, iv: 0.3, skc: 0.05, ucs: 0, gex: null },
    { symbol: "SPY", ivr: null, iv: 0.16, skc: null, ucs: 0, gex: -5 },
  ];
  const out = new Map([
    ["HI", { r1: 0.01, r5: 0.12, r20: 0.1, rv20: 0.4, abs1: 0.02 }],
    ["LO", { r1: 0, r5: -0.02, r20: 0.02, rv20: 0.3, abs1: 0.01 }],
    ["SPY", { r1: 0, r5: 0.01, r20: 0.02, rv20: 0.12, abs1: 0.01 }],
  ]);
  const g = gradeCardDay("2026-12-07", rows, out);
  assert.equal(g.n, 3);
  assert.equal(g.a.hi.n, 1);
  assert.equal(g.a.hi.rvIv, 0.4 / 0.5);
  assert.equal(g.b.n, 1);
  assert.equal(g.b.up5, 1);
  assert.equal(g.d.length, 1);
  assert.ok(Math.abs(g.d[0].ratio! - 0.01 / (0.16 / Math.sqrt(252))) < 1e-12);
  const days: CardGradeDay[] = [g];
  assert.equal(tallyIvRank(days, "2026-12-30").verdict, "collecting");
  assert.equal(tallyStrikes(days, "2026-12-30").verdict, "collecting");
  assert.equal(tallyGex(days, "2026-12-30").verdict, "collecting");
  assert.equal(tallyGex(days, "2028-01-02").verdict, "TOO FEW TO TELL");
});

test("the clusters tally passes a steady positive excess over SPY and not a noisy one", () => {
  const day = (k: number, ex: number) => ({ day: `2027-01-${String(k).padStart(2, "0")}`, events: Array.from({ length: 25 }, (_, i) => ({ symbol: `S${i}`, r: { 1: 0, 5: 0.01 + ex + (i % 5) * 0.001, 20: 0 }, spy: { 1: 0, 5: 0.01, 20: 0 }, own: { 1: 0, 5: 0, 20: 0 } })) });
  const good = Array.from({ length: 28 }, (_, k) => day(k + 1, 0.02 + (k % 3) * 0.002));
  const t = tallyClusters(good, "2027-02-15");
  assert.equal(t.events, 700);
  assert.equal(t.verdict, "PASS");
  const noisy = Array.from({ length: 28 }, (_, k) => day(k + 1, k % 2 ? 0.05 : -0.05));
  assert.equal(tallyClusters(noisy, "2027-02-15").verdict, "NO EDGE");
  assert.equal(tallyClusters(good.slice(0, 5), "2027-02-15").verdict, "collecting");
  assert.ok(welch([1, 2, 3], [0, 0, 1])!.diff > 0);
});

test("own base rate and jump rate use only windows that end on or before the day", () => {
  const days = Array.from({ length: 40 }, (_, i) => `2026-10-${String(i + 1).padStart(2, "0")}`);
  const closes = days.map((_, i) => 100 * 1.01 ** i);
  const r = ownBaseRate(days, closes, days[20], 5)!;
  assert.ok(Math.abs(r - (1.01 ** 5 - 1)) < 1e-12);
  assert.equal(ownBaseRate(days, closes, days[8], 5), null, "fewer than 10 windows");
  assert.deepEqual(ownJumpRate(days, closes, days[30], 5), { up: 0, down: 0 });
});

// ------------------------------------------------------------------ crypto

test("Deribit book summary: put/call by open interest and volume, skew of the expiry nearest 30 days", () => {
  const now = Date.UTC(2026, 11, 7);
  const exp = "8JAN27";
  const F = 90_000;
  const row = (k: number, t: "C" | "P", iv: number, oi: number, vol: number) => ({ instrument_name: `BTC-${exp}-${k}-${t}`, open_interest: oi, volume: vol, mark_iv: iv, underlying_price: F });
  const rows = [];
  for (let k = 60_000; k <= 120_000; k += 5_000) {
    rows.push(row(k, "C", 50 + Math.max(0, (k - F) / 4000), 100, 10));
    rows.push(row(k, "P", 50 + Math.max(0, (F - k) / 2000), 60, 20));
  }
  const s = cryptoOptionsSummary({ result: rows }, "BTC", now)!;
  assert.equal(s.pcOi, 0.6);
  assert.equal(s.pcVolume, 2);
  assert.equal(s.expiry, "2027-01-08");
  assert.ok(s.skew25! > 0, "puts carry the steeper wing here");
  assert.equal(cryptoOptionsSummary({ result: [] }, "BTC", now), null);
});
