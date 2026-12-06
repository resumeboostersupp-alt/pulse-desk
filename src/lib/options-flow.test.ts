// The options-flow parser, flags, next-day check, read windows, OCC completeness, Deribit big trades and the forward
// tally, on saved real replies (Nasdaq's SOFI chain read 2026-12-06, Deribit's BTC option trades read 2026-12-06).
// No network, no database.
//
//   node --experimental-strip-types --test src/lib/options-flow.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  baseSample,
  bigCryptoTrades,
  bsPrice,
  confirm,
  confirmReadDay,
  eventBeforeExpiry,
  flagChain,
  flagsOf,
  flowTally,
  impliedVol,
  isTestCall,
  maxPain,
  nasdaqChainUrl,
  nasdaqNum,
  neweyWestT,
  nextFlowEvent,
  occQuality,
  oiUpdated,
  parseDeribitInstrument,
  parseDrillDown,
  parseLastTrade,
  parseNasdaqChain,
  readContract,
  sessionReadDay,
  sideGuess,
  summarise,
  type ContractRead,
  type FlowContract,
  type GradedSession,
} from "./options-flow.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8"));
const FIRST_PAGE = fixture("nasdaq-option-chain-SOFI-2026-12-06.json");
const ALL = fixture("nasdaq-option-chain-SOFI-all-2026-12-06.json");

test("figures: commas, dollars and dashes", () => {
  assert.equal(nasdaqNum("1,340"), 1340);
  assert.equal(nasdaqNum("$12.925"), 12.925);
  assert.equal(nasdaqNum("--"), null);
  assert.equal(nasdaqNum(""), null);
  assert.equal(nasdaqNum("N/A"), null);
  assert.equal(nasdaqNum(null), null);
  assert.equal(nasdaqNum("-0.39"), -0.39);
});

test("the last trade line gives the price and its date", () => {
  assert.deepEqual(parseLastTrade("LAST TRADE: $12.925 (AS OF DEC 4, 2026)"), { spot: 12.925, on: "2026-12-04" });
  assert.deepEqual(parseLastTrade("LAST TRADE: $1,234.50 (AS OF Jan 16, 2027)"), { spot: 1234.5, on: "2027-01-16" });
  assert.deepEqual(parseLastTrade(undefined), { spot: null, on: null });
});

test("the drill-down id gives the year, the side and the strike", () => {
  assert.deepEqual(parseDrillDown("/market-activity/stocks/sofi/option-chain/call-put-options/sofi--261211c00005000"), { root: "SOFI", expiry: "2026-12-11", type: "C", strike: 5 });
  assert.deepEqual(parseDrillDown("/x/brk.b--290119p00412500"), { root: "BRK.B", expiry: "2029-01-19", type: "P", strike: 412.5 });
  assert.equal(parseDrillDown("/x/sofi--261311c00005000"), null);
  assert.equal(parseDrillDown(null), null);
});

test("the URL asks for every expiry in one page, pages by offset", () => {
  const u = nasdaqChainUrl("brk-b", 1000);
  assert.match(u, /^https:\/\/api\.nasdaq\.com\/api\/quote\/BRK\.B\/option-chain\?/);
  assert.match(u, /fromdate=all/);
  assert.match(u, /offset=1000/);
  assert.match(u, /money=all/);
});

test("the first-month reply (60 rows) parses: two expiries, headings skipped, dashes as missing", () => {
  const c = parseNasdaqChain(FIRST_PAGE, "sofi")!;
  assert.ok(c);
  assert.equal(c.symbol, "SOFI");
  assert.equal(c.spot, 12.925);
  assert.equal(c.lastTradeOn, "2026-12-04");
  assert.equal(c.rowsRead, 58);
  assert.equal(c.dropped, 0);
  assert.deepEqual([...new Set(c.contracts.map((x) => x.expiry))], ["2026-12-11", "2026-12-18"]);
  const call = c.contracts.find((x) => x.id === "SOFI261211C00005000")!;
  assert.deepEqual([call.type, call.strike, call.volume, call.openInterest, call.bid, call.ask, call.last], ["C", 5, 1, 43, 5.95, 9.95, 8.1]);
  const put = c.contracts.find((x) => x.id === "SOFI261211P00005000")!;
  assert.deepEqual([put.volume, put.openInterest, put.bid, put.ask], [0, 14, null, 0.01]);
});

test("the all-expiries reply: 18 expiries to 2029, years from the id, nothing dropped, no duplicates", () => {
  const c = parseNasdaqChain(ALL, "SOFI")!;
  assert.equal(c.totalRecord, 491);
  assert.equal(c.rowsRead, 473);
  assert.equal(c.dropped, 0);
  const expiries = [...new Set(c.contracts.map((x) => x.expiry))];
  assert.equal(expiries.length, 18);
  assert.equal(expiries[expiries.length - 1], "2029-01-19");
  assert.equal(new Set(c.contracts.map((x) => x.id)).size, c.contracts.length);
  assert.equal(c.contracts.length, 945);
});

test("a row whose id disagrees with its own date or strike is dropped and counted, never guessed", () => {
  const bad = structuredClone(FIRST_PAGE) as { data: { table: { rows: Array<Record<string, unknown>> } } };
  bad.data.table.rows[1].strike = "6.00";
  bad.data.table.rows[2].expiryDate = "Dec 12";
  const c = parseNasdaqChain(bad, "SOFI")!;
  assert.equal(c.dropped, 2);
  assert.equal(c.contracts.some((x) => x.id === "SOFI261211C00005000"), false);
});

test("not the known shape, or no price: null", () => {
  assert.equal(parseNasdaqChain({ data: null, status: { rCode: 400 } }, "X"), null);
  assert.equal(parseNasdaqChain("<html>", "X"), null);
  const noPrice = structuredClone(FIRST_PAGE) as { data: { lastTrade: unknown } };
  noPrice.data.lastTrade = null;
  assert.equal(parseNasdaqChain(noPrice, "X"), null);
});

const contract = (o: Partial<FlowContract>): FlowContract => ({ id: "X", expiry: "2026-12-18", type: "C", strike: 10, volume: 0, openInterest: null, iv: null, bid: null, ask: null, last: null, change: null, ...o });

test("side: bought-side likely only at or above the ask; otherwise unknown", () => {
  assert.equal(sideGuess({ last: 1.2, ask: 1.2, volume: 10 }), "bought-side likely");
  assert.equal(sideGuess({ last: 1.25, ask: 1.2, volume: 10 }), "bought-side likely");
  assert.equal(sideGuess({ last: 1.19, ask: 1.2, volume: 10 }), "unknown");
  assert.equal(sideGuess({ last: 1.3, ask: null, volume: 10 }), "unknown");
  assert.equal(sideGuess({ last: 1.3, ask: 1.2, volume: 0 }), "unknown");
});

test("premium is estimated from the mid, or the last price without a two-sided quote", () => {
  const a = readContract(contract({ volume: 1000, bid: 1, ask: 1.2, last: 1.5 }), 10, "2026-12-07");
  assert.equal(a.priceFrom, "mid");
  assert.ok(Math.abs((a.premium ?? 0) - 1000 * 1.1 * 100) < 1e-6);
  const b = readContract(contract({ volume: 1000, bid: null, ask: 1.2, last: 1.5 }), 10, "2026-12-07");
  assert.equal(b.priceFrom, "last");
  assert.equal(b.premium, 150_000);
  const c = readContract(contract({ volume: 1000 }), 10, "2026-12-07");
  assert.equal(c.premium, null);
  assert.equal(c.priceFrom, null);
});

test("moneyness and days left", () => {
  const call = readContract(contract({ strike: 11, volume: 1 }), 10, "2026-12-07");
  assert.ok(Math.abs((call.otm ?? 0) - 0.1) < 1e-9);
  assert.equal(call.daysLeft, 11);
  const put = readContract(contract({ type: "P", strike: 9, volume: 1 }), 10, "2026-12-07");
  assert.ok(Math.abs((put.otm ?? 0) - 0.1) < 1e-9);
});

const read = (o: Partial<ContractRead>): ContractRead => ({ id: "X", type: "C", expiry: "2026-12-18", strike: 11, volume: 0, openInterest: null, volOi: null, bid: null, ask: null, last: null, price: null, priceFrom: null, premium: null, otm: 0.1, daysLeft: 11, iv: null, side: "unknown", ...o });

test("flags: (a) volume 3x open interest from 500 contracts", () => {
  assert.deepEqual(flagsOf(read({ volume: 600, openInterest: 200 }), null), ["vol-oi"]);
  assert.deepEqual(flagsOf(read({ volume: 499, openInterest: 100 }), null), []);
  assert.deepEqual(flagsOf(read({ volume: 600, openInterest: 201 }), null), []);
  assert.deepEqual(flagsOf(read({ volume: 600, openInterest: null }), null), []);
});

test("flags: (b) premium $250k, whale at $1M", () => {
  assert.deepEqual(flagsOf(read({ volume: 10, premium: 250_000 }), null), ["premium"]);
  assert.deepEqual(flagsOf(read({ volume: 10, premium: 1_000_000 }), null), ["whale"]);
  assert.deepEqual(flagsOf(read({ volume: 10, premium: 249_999 }), null), []);
});

test("flags: (c) a short-dated out-of-the-money burst against its neighbouring strikes", () => {
  assert.deepEqual(flagsOf(read({ volume: 300, daysLeft: 14 }), 50), ["short-burst"]);
  assert.deepEqual(flagsOf(read({ volume: 300, daysLeft: 15 }), 50), []);
  assert.deepEqual(flagsOf(read({ volume: 300, otm: -0.05 }), 50), []);
  assert.deepEqual(flagsOf(read({ volume: 249 }), 10), []);
  assert.deepEqual(flagsOf(read({ volume: 300 }), 61), []);
  assert.deepEqual(flagsOf(read({ volume: 300 }), null), []);
});

test("flags: nothing on a contract expiring today or with no volume", () => {
  assert.deepEqual(flagsOf(read({ volume: 5000, openInterest: 1, premium: 5e6, daysLeft: 0 }), 1), []);
  assert.deepEqual(flagsOf(read({ volume: 0, premium: 5e6 }), 1), []);
});

test("the SOFI chain of Dec 4: the Jan 8 2027 $13.50 call is flagged (12,141 traded on 902 open), and the flags are test calls only when out of the money", () => {
  const c = parseNasdaqChain(ALL, "SOFI")!;
  const flagged = flagChain(c, "2026-12-04");
  const top = flagged.find((f) => f.id === "SOFI270108C00013500")!;
  assert.ok(top);
  assert.deepEqual(top.flags, ["vol-oi", "premium"]);
  assert.equal(top.volume, 12141);
  assert.equal(top.openInterest, 902);
  assert.equal(isTestCall(top), true);
  const itm = flagged.find((f) => f.id === "SOFI290119C00005000")!;
  assert.equal(isTestCall(itm), false);
  assert.ok(flagged.every((f) => f.flags.length > 0 && f.daysLeft >= 1));
  for (let i = 1; i < flagged.length; i++) assert.ok((flagged[i - 1].premium ?? 0) >= (flagged[i].premium ?? 0));
});

test("the per-stock summary: premiums, put/call, open interest near the price, max pain, implied move", () => {
  const c = parseNasdaqChain(ALL, "SOFI")!;
  const s = summarise(c, "2026-12-04", true);
  assert.equal(s.callVolume, 129_221);
  assert.equal(s.putVolume, 63_817);
  assert.ok(s.callPremium > s.putPremium);
  assert.ok(s.putCallPremium! > 0 && s.putCallPremium! < 1);
  assert.equal(s.callHeavyUnusual, false); // 129k calls is not 3x 64k puts
  assert.equal(summarise(c, "2026-12-04", null).callHeavyUnusual, null);
  assert.ok(s.oiByStrike.length > 0 && s.oiByStrike.every((r) => Math.abs(r.strike / s.spot - 1) <= 0.25));
  assert.equal(s.maxPain?.expiry, "2026-12-11");
  assert.ok(s.impliedMove && s.impliedMove.move > 0 && s.impliedMove.move < 0.5);
  assert.equal(s.biggest[0].id, "SOFI270108C00013500");
});

test("max pain: the strike that pays holders least", () => {
  const cs = [
    { type: "C" as const, strike: 10, openInterest: 100 },
    { type: "C" as const, strike: 12, openInterest: 100 },
    { type: "P" as const, strike: 10, openInterest: 300 },
    { type: "P" as const, strike: 12, openInterest: 10 },
  ];
  assert.equal(maxPain(cs), 10);
  assert.equal(maxPain([{ type: "C", strike: 5, openInterest: null }]), null);
});

test("implied volatility recovers the volatility a price was made with", () => {
  const p = bsPrice("C", 100, 105, 30 / 365, 0.45);
  assert.ok(Math.abs((impliedVol("C", p, 100, 105, 30) ?? 0) - 0.45) < 0.001);
  assert.equal(impliedVol("C", 1, 100, 50, 30), null); // below what the call is worth on exercise
  assert.equal(impliedVol("P", 1, 100, 100, 0), null);
});

test("next-day check: open interest up by half the volume is opened, else closed or rolled", () => {
  assert.equal(confirm(1000, 200, 700), "opened (confirmed next day)");
  assert.equal(confirm(1000, 200, 699), "likely closed/rolled");
  assert.equal(confirm(1000, 200, 100), "likely closed/rolled");
  assert.equal(confirm(1000, null, 700), null);
  assert.equal(confirm(1000, 200, null), null);
  assert.equal(confirm(0, 200, 700), null);
});

test("the overnight update has landed only when some open interest changed", () => {
  assert.equal(oiUpdated({ a: 1, b: 2 }, { a: 1, b: 2 }), false);
  assert.equal(oiUpdated({ a: 1, b: 2 }, { a: 1, b: 3 }), true);
  assert.equal(oiUpdated({ a: null }, { a: 3 }), false);
  assert.equal(oiUpdated({}, { a: 3 }), false);
});

test("read windows: session reads after the close until 10:00 UTC; confirmation reads from 14:00 UTC to the close", () => {
  const at = (s: string) => Date.parse(s);
  assert.equal(sessionReadDay(at("2026-12-07T21:30:00Z")), "2026-12-07");
  assert.equal(sessionReadDay(at("2026-12-08T09:59:00Z")), "2026-12-07");
  assert.equal(sessionReadDay(at("2026-12-08T10:00:00Z")), null);
  assert.equal(sessionReadDay(at("2026-12-07T18:00:00Z")), null);
  // A weekend read gives Friday's session.
  assert.equal(sessionReadDay(at("2026-12-05T15:00:00Z")), "2026-12-04");
  assert.equal(confirmReadDay(at("2026-12-08T13:59:00Z")), null);
  assert.equal(confirmReadDay(at("2026-12-08T14:00:00Z")), "2026-12-07");
  assert.equal(confirmReadDay(at("2026-12-08T20:59:00Z")), "2026-12-07");
  assert.equal(confirmReadDay(at("2026-12-08T21:00:00Z")), null);
  // Monday confirms Friday; a holiday confirms nothing.
  assert.equal(confirmReadDay(at("2026-12-07T15:00:00Z")), "2026-12-04");
  assert.equal(confirmReadDay(at("2026-12-25T15:00:00Z")), null);
});

test("OCC completeness: 4,000 underlyings and 70% of the usual rows", () => {
  const prior = Array.from({ length: 20 }, () => 140_000);
  assert.equal(occQuality({ day: "2026-12-07", rows: 141_000, underlyings: 4460 }, prior).status, "complete");
  const short = occQuality({ day: "2026-12-07", rows: 60_000, underlyings: 4460 }, prior);
  assert.equal(short.status, "partial — retry");
  assert.match(short.why ?? "", /60,000 rows/);
  assert.equal(occQuality({ day: "2026-12-07", rows: 141_000, underlyings: 3000 }, prior).status, "partial — retry");
  // Too little history to judge the rows: only the underlying count decides.
  assert.equal(occQuality({ day: "2026-12-07", rows: 10, underlyings: 4460 }, [140_000]).status, "complete");
});

test("Deribit: big trades and blocks from the saved tape, premium in dollars, taker side kept", () => {
  const trades = bigCryptoTrades(fixture("deribit-option-trades-BTC-2026-12-06.json"));
  assert.ok(trades.length >= 7);
  assert.ok(trades.every((t) => t.premiumUsd >= 100_000 || t.block));
  const top = trades[0];
  assert.equal(top.instrument, "BTC-24SEP27-60000-C");
  assert.equal(top.block, true);
  assert.equal(top.direction, "sell");
  assert.ok(Math.abs(top.premiumUsd - 50 * 0.1489 * 44229.86) < 0.01);
  assert.equal(top.expiry, "2027-09-24");
  assert.deepEqual(parseDeribitInstrument("ETH-5JAN27-3000-P"), { coin: "ETH", expiry: "2027-01-05", strike: 3000, type: "P" });
  assert.deepEqual(bigCryptoTrades({ error: "x" }), []);
});

test("the base sample is fixed by the day: at most 300, the same twice, different on another day", () => {
  const members = Array.from({ length: 1000 }, (_, i) => `S${i}`);
  const a = baseSample(members, "2026-12-07");
  assert.equal(a.length, 300);
  assert.deepEqual(a, baseSample([...members].reverse(), "2026-12-07"));
  assert.notDeepEqual(a, baseSample(members, "2026-12-08"));
  assert.deepEqual(baseSample(["B", "A", "A"], "2026-12-07"), ["A", "B"]);
});

test("Newey-West t: a steady positive series has a large t; too short a series has none", () => {
  const nw = neweyWestT([0.01, 0.012, 0.009, 0.011, 0.01, 0.013, 0.008, 0.01], 2)!;
  assert.ok(nw.mean > 0 && (nw.t ?? 0) > 5);
  assert.equal(neweyWestT([1, 2], 1), null);
});

test("the tally: collecting before 250 events, too few to tell after the end date, PASS on a clear edge, NO EDGE on none", () => {
  const sessions = (n: number, perSession: number, edge: number): GradedSession[] =>
    Array.from({ length: n }, (_, i) => {
      const noise = (k: number) => Math.sin(i * 7.1 + k * 3.3) * 0.01;
      return { day: `2027-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, events: Array.from({ length: perSession }, (_, k) => edge + noise(k)), base: Array.from({ length: 30 }, (_, k) => noise(k + 50)) };
    });
  assert.equal(flowTally(sessions(10, 2, 0.05), "2027-06-01").verdict, "collecting");
  assert.equal(flowTally(sessions(10, 2, 0.05), "2028-01-01").verdict, "TOO FEW TO TELL");
  const strong = flowTally(sessions(130, 2, 0.05), "2027-06-01");
  assert.equal(strong.events, 260);
  assert.equal(strong.verdict, "PASS");
  assert.ok((strong.placeboPassShare ?? 1) <= 0.1);
  assert.equal(flowTally(sessions(130, 2, 0), "2027-06-01").verdict, "NO EDGE");
});

test("next catalyst for a flow row: the catalysts row leads, any kind; the earnings card is the fall-back", () => {
  const rec = { symbol: "KO", earningsAt: "2026-12-06T10:00:00Z", dividendsAt: "2026-12-06T10:00:00Z", earnings: { date: "2027-02-10", timing: "before the open" as const, fiscalQuarter: null, consensus: null, confirmed: true, sources: ["Nasdaq", "Finnhub"] }, dividends: { exDate: "2026-12-12", payDate: "2026-12-30", amount: 0.51, declared: null }, split: null, ipoDate: null };
  const e = nextFlowEvent(rec, { date: "2027-02-11", timing: null }, "2026-12-07");
  assert.deepEqual(e && { kind: e.kind, label: e.label, date: e.date, from: e.from }, { kind: "ex-dividend", label: "Ex-dividend", date: "2026-12-12", from: "catalysts" });
  // Ex-dividend passed: the next is the earnings date, confirmed.
  const e2 = nextFlowEvent(rec, null, "2026-12-13");
  assert.equal(e2?.kind, "earnings");
  assert.equal(e2?.confirmed, true);
  // Row missing: the earnings card answers; a past card date answers nothing.
  assert.deepEqual(nextFlowEvent(null, { date: "2027-01-20", timing: "after the market closes" }, "2026-12-07"), { kind: "earnings", label: "Earnings", date: "2027-01-20", timing: "after the market closes", confirmed: null, from: "earnings-outlook" });
  assert.equal(nextFlowEvent(null, { date: "2026-11-01", timing: null }, "2026-12-07"), null);
  assert.equal(nextFlowEvent(null, null, "2026-12-07"), null);
});

test("an event counts before an expiry when earlier, or the same day unless after the close", () => {
  assert.equal(eventBeforeExpiry({ date: "2026-12-10", timing: null }, "2026-12-11"), true);
  assert.equal(eventBeforeExpiry({ date: "2026-12-11", timing: "before the open" }, "2026-12-11"), true);
  assert.equal(eventBeforeExpiry({ date: "2026-12-11", timing: "after the close" }, "2026-12-11"), false);
  assert.equal(eventBeforeExpiry({ date: "2026-12-11", timing: "after the market closes" }, "2026-12-11"), false);
  assert.equal(eventBeforeExpiry({ date: "2026-12-12", timing: null }, "2026-12-11"), false);
  assert.equal(eventBeforeExpiry(null, "2026-12-11"), null);
});
