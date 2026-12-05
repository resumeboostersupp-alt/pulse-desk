import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  armTally,
  boardFor,
  chainShape,
  dailyRecord,
  dueAtFor,
  flagsFor,
  forwardReturn,
  gradeBase,
  impliedMove,
  isMonthlyExpiry,
  largestContracts,
  leanOf,
  occVolumeUrl,
  parseCboeChain,
  parseOccVolume,
  parseOptionId,
  replyKind,
  previousWeekday,
  recentWeekdays,
  REGISTERED_ON,
  summariseChain,
  testWritable,
  usualFor,
  volumeVsOi,
  weekClusteredMean,
  weekOf,
  type GradedFlag,
} from "./options-activity.ts";

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");

test("the forward test writes nothing while unregistered, and is registered from 2026-12-02", () => {
  assert.equal(REGISTERED_ON, "2026-12-02");
  assert.equal(testWritable("2026-12-02", new Date("2026-12-02T22:00:00Z"), null), false);
  assert.equal(testWritable("2026-12-01", new Date("2026-12-01T22:00:00Z")), false);
});

test("OCC: the documented whole-market URL", () => {
  assert.equal(
    occVolumeUrl("2026-12-01"),
    "https://marketdata.theocc.com/volume-query?reportDate=20261201&format=csv&volumeQueryType=O&symbolType=ALL&symbol=&reportType=D&accountType=ALL&productKind=ALL&porc=BOTH",
  );
});

test("OCC: a real excerpt is summed per underlying, adjusted products left out, sides halved", () => {
  const d = parseOccVolume(fixture("occ-volume-2026-12-01-excerpt.csv"), "2026-12-01")!;
  assert.equal(d.day, "2026-12-01");
  assert.equal(d.rows, 224);
  assert.ok(d.adjustedRows > 0, "2AAPL rows are adjusted");
  assert.deepEqual(d.volumes.AAPL, [393319, 377543]);
  assert.deepEqual(d.volumes.ATEX, [324, 309]);
  assert.deepEqual(d.volumes.ZYME, [42, 312]);
});

test("OCC: anything off-shape gives null", () => {
  const head = "quantity,underlying,symbol,actype,porc,exchange,actdate";
  assert.equal(parseOccVolume("<html>Just a moment</html>"), null);
  assert.equal(parseOccVolume(head), null, "header alone: holiday or not yet published");
  assert.equal(parseOccVolume(`${head}\n10,AAA,AAA,C,C,CBOE,12/01/2026`, "2026-12-02"), null, "wrong day");
  assert.equal(parseOccVolume(`${head}\n10,AAA,AAA,C,C,CBOE,12/01/2026\n4,AAA,AAA,C,P,CBOE,11/30/2026`), null, "two days");
  assert.equal(parseOccVolume(`${head}\nx,AAA,AAA,C,C,CBOE,12/01/2026`), null);
  assert.deepEqual(parseOccVolume(`${head},\n10,AAA,AAA,C,C,CBOE,12/01/2026\n4,AAA,AAAW,M,P,CBOE,12/01/2026`)!.volumes.AAA, [5, 2]);
});

test("daily record and lean", () => {
  assert.deepEqual(dailyRecord(700, 300), { calls: 700, puts: 300, total: 1000, callShare: 0.7 });
  assert.equal(dailyRecord(0, 0).callShare, null);
  assert.equal(leanOf(0.7), "call-heavy");
  assert.equal(leanOf(0.3), "put-heavy");
  assert.equal(leanOf(0.5), "mixed");
  assert.equal(leanOf(null), "mixed");
});

test("unusual: 3 times the own average over prior 20 sessions, 10 on record, 1,000 contracts", () => {
  const ten = Array(10).fill(400);
  assert.equal(usualFor(1200, ten).unusual, true);
  assert.equal(usualFor(1199, ten).unusual, false);
  assert.equal(usualFor(1200, Array(9).fill(400)).unusual, false, "only 9 sessions");
  assert.equal(usualFor(900, Array(10).fill(100)).unusual, false, "under 1,000 contracts");
  // Only the last 20 count; sessions before first appearance are not counted, absent ones after are zeros.
  const u = usualFor(3000, [...Array(30).fill(5000), ...Array(20).fill(100)]);
  assert.equal(u.sessions, 20);
  assert.equal(u.usual, 100);
  assert.equal(u.multiple, 30);
  const late = usualFor(3000, [null, null, null, 0, 0, 1000, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(late.sessions, 10);
  assert.equal(late.usual, 100);
  assert.equal(late.unusual, true);
});

test("board and flags from stored days", () => {
  const prior = Array.from({ length: 12 }, (_, k) => ({ AAA: [200, 200] as [number, number], BBB: [500, 500] as [number, number], ...(k >= 6 ? { NEW: [10, 10] as [number, number] } : {}) }));
  const today = { AAA: [2400, 400] as [number, number], BBB: [900, 1100] as [number, number], NEW: [5000, 0] as [number, number], ETF: [100, 3000] as [number, number] };
  const board = boardFor(today, prior);
  assert.deepEqual(board.map((r) => r.symbol), ["NEW", "ETF", "AAA", "BBB"]);
  const aaa = board.find((r) => r.symbol === "AAA")!;
  assert.equal(aaa.multiple, 7);
  assert.equal(aaa.unusual, true);
  assert.equal(aaa.lean, "call-heavy");
  assert.equal(board.find((r) => r.symbol === "NEW")!.unusual, false, "only 6 sessions on record");
  assert.equal(board.find((r) => r.symbol === "ETF")!.unusual, false, "never seen before");
  const flags = flagsFor(board, new Set(["AAA", "BBB", "NEW"]));
  assert.deepEqual(flags.call.map((r) => r.symbol), ["AAA"]);
  assert.deepEqual(flags.put, []);
});

test("Cboe: option ids and the (synthetic, unverified) chain shape", () => {
  assert.deepEqual(parseOptionId("AAPL250117C00150000"), { root: "AAPL", expiry: "2025-01-17", type: "C", strike: 150 });
  assert.deepEqual(parseOptionId("BRK.B 261218P00412500"), { root: "BRK.B", expiry: "2026-12-18", type: "P", strike: 412.5 });
  assert.equal(parseOptionId("nonsense"), null);
  const json = JSON.parse(fixture("cboe-chain-synthetic.json"));
  const chain = parseCboeChain(json, "xyz")!;
  assert.equal(chain.symbol, "XYZ");
  assert.equal(chain.spot, 101);
  assert.equal(chain.contracts.length, 7, "the bad symbol is skipped");
  assert.equal(parseCboeChain({ data: { options: [] } }, "XYZ"), null);
  assert.equal(parseCboeChain({ foo: 1 }, "XYZ"), null);
  assert.equal(parseCboeChain(null, "XYZ"), null);
  assert.deepEqual(chainShape(json).dataKeys, ["close", "current_price", "options", "symbol"]);
  assert.deepEqual(chainShape(json).contractKeys, ["ask", "bid", "iv", "last_trade_price", "open_interest", "option", "volume"]);
  // Implied volatility in percent rather than as a decimal is dropped, not shown 100 times too large.
  const pct = structuredClone(json);
  for (const o of pct.data.options) if (typeof o.iv === "number") o.iv *= 100;
  assert.ok(parseCboeChain(pct, "XYZ")!.contracts.every((c) => c.iv == null));
  assert.equal(parseCboeChain({ data: { current_price: "n/a", options: json.data.options } }, "XYZ"), null, "no spot");
});

test("Cboe: volume against open interest, largest contracts, implied move to the nearest monthly", () => {
  const chain = parseCboeChain(JSON.parse(fixture("cboe-chain-synthetic.json")), "XYZ")!;
  assert.equal(volumeVsOi(chain.contracts[0]), 18);
  assert.equal(volumeVsOi(chain.contracts[1]), null, "open interest zero");
  const top = largestContracts(chain, 3);
  assert.deepEqual(top.map((t) => t.id), ["XYZ261204C00100000", "XYZ261218P00100000", "XYZ261218C00100000"]);
  assert.ok(isMonthlyExpiry("2026-12-18"));
  assert.ok(!isMonthlyExpiry("2026-12-04"));
  assert.ok(isMonthlyExpiry("2027-01-15"));
  assert.ok(isMonthlyExpiry("2026-06-18"), "Thursday before a holiday Friday");
  const m = impliedMove(chain, "2026-12-02")!;
  assert.equal(m.expiry, "2026-12-18");
  assert.equal(m.strike, 100);
  assert.equal(m.straddle, 7);
  assert.ok(Math.abs(m.move - 7 / 101) < 1e-12);
  // After the December monthly, the January one is next.
  assert.equal(impliedMove(chain, "2026-12-19"), null, "January has no put quote at 100");
  const s = summariseChain(chain, "2026-12-02T16:00:00Z", "2026-12-02");
  assert.equal(s.calls, 9000 + 1500 + 400 + 20);
  assert.equal(s.puts, 300 + 2500);
  assert.equal(s.largest.length, 5);
});

test("forward return and the same-day base", () => {
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09"];
  const up = { days, closes: [10, 10, 10, 10, 10, 11, 11] };
  const flat = { days, closes: [10, 10, 10, 10, 10, 10, 10] };
  assert.ok(Math.abs(forwardReturn(up, "2026-12-01")! - 0.1) < 1e-12);
  assert.equal(forwardReturn(up, "2026-12-03"), null, "only 4 later sessions");
  assert.equal(forwardReturn(undefined, "2026-12-01"), null);
  const agg = gradeBase("2026-12-01", ["UP", "FLAT", "GONE"], new Map([["UP", up], ["FLAT", flat]]))!;
  assert.equal(agg.n, 2);
  assert.equal(agg.missing, 1);
  assert.ok(Math.abs(agg.mean - 0.05) < 1e-12);
});

test("week clustering, with the next week's overlap", () => {
  assert.equal(weekOf("2026-12-02"), "2026-11-30");
  assert.equal(weekOf("2026-12-06"), "2026-11-30");
  const one = weekClusteredMean([{ day: "2026-12-01", x: 1 }, { day: "2026-12-02", x: 2 }]);
  assert.equal(one.se, null, "one week cannot give a clustered error");
  const obs = [
    { day: "2026-11-02", x: 0.01 },
    { day: "2026-11-03", x: 0.03 },
    { day: "2026-11-09", x: -0.01 },
    { day: "2026-11-16", x: 0.02 },
    { day: "2026-11-23", x: 0.05 },
  ];
  const r = weekClusteredMean(obs);
  assert.equal(r.weeks, 4);
  assert.ok(Math.abs(r.mean! - 0.02) < 1e-12);
  assert.ok(r.se! > 0);
});

test("arm tally: not registered, collecting, void, pass, and the placebo", () => {
  const flags: GradedFlag[] = [];
  const days = recentWeekdays("2027-03-31", 80).reverse();
  for (const [i, day] of days.entries()) for (let k = 0; k < 4; k++) flags.push({ arm: "call", symbol: `S${k}`, day, ret: 0.02 + ((i * 7 + k * 3) % 5) * 0.002, base: 0.0, earnings: k === 0 ? true : null });
  assert.equal(armTally("call", flags, 320, "2027-04-01", null).status, "not registered");
  const reg = "2026-12-02";
  assert.equal(armTally("call", flags.slice(0, 100), 100, "2027-04-01", reg).status, "collecting");
  const pool = new Map(days.map((d, i) => [d, Array.from({ length: 50 }, (_, j) => (((i * 13 + j * 7) % 21) - 10) / 1000)]));
  const t = armTally("call", flags, 320, "2027-04-01", reg, pool);
  assert.equal(t.status, "PASS");
  // Decided once: the 75th flag day brings the count to 300, so the last 5 days (20 flags) are not in the set.
  assert.equal(t.graded, 300);
  assert.equal(t.sessions, 75);
  assert.equal(t.decidedThrough, days[74]);
  assert.equal(t.beatBase, 1);
  assert.equal(t.rose, 1);
  assert.equal(t.earningsShare, 1, "only the known ones count");
  assert.equal(t.earningsKnown, 75);
  assert.ok(t.placeboPassShare! <= 0.1);
  // Flags after the decision day cannot change it, even ones that would sink the mean.
  const late = [...flags, ...Array.from({ length: 400 }, (_, k) => ({ arm: "call" as const, symbol: `L${k}`, day: "2027-06-01", ret: -0.5, base: 0, earnings: null }))];
  assert.equal(armTally("call", late, 720, "2027-07-01", reg, pool).status, "PASS");
  assert.equal(armTally("put", flags, 0, "2027-10-09", reg).status, "collecting", "the end-date decision waits for the last flags' due time");
  assert.equal(armTally("put", flags, 0, "2027-10-10", reg).status, "VOID", "no put flags by the end");
  // Kill condition 2: more than 10% of flags (or base members) without a price voids the arm.
  const noPrice = { flags: Array.from({ length: 40 }, () => ({ arm: "call" as const, day: days[0] })), bases: [] };
  assert.equal(armTally("call", flags, 340, "2027-04-01", reg, pool, noPrice).status, "VOID");
  const fewMissing = { flags: [{ arm: "call" as const, day: days[0] }], bases: days.map((d) => ({ day: d, n: 95, missing: 5 })) };
  const ok = armTally("call", flags, 321, "2027-04-01", reg, pool, fewMissing);
  assert.equal(ok.status, "PASS");
  assert.ok(Math.abs(ok.missingBaseShare! - 0.05) < 1e-12);
  // A pool that always passes voids the arm.
  const rigged = new Map(days.map((d) => [d, [0.05, 0.051, 0.049]]));
  assert.equal(armTally("call", flags, 320, "2027-04-01", reg, rigged).status, "VOID");
});

test("the write window and dates", () => {
  const reg = "2026-12-01";
  assert.equal(testWritable("2026-12-02", new Date("2026-12-02T21:05:00Z"), reg), true);
  assert.equal(testWritable("2026-12-02", new Date("2026-12-02T20:59:00Z"), reg), false, "before the close");
  assert.equal(testWritable("2026-12-02", new Date("2026-12-03T12:59:00Z"), reg), true, "next morning before the open");
  assert.equal(testWritable("2026-12-02", new Date("2026-12-03T13:00:00Z"), reg), false, "the next session is near");
  assert.equal(testWritable("2026-12-04", new Date("2026-12-07T09:00:00Z"), reg), true, "Friday's on Monday morning");
  assert.equal(testWritable("2026-11-30", new Date("2026-11-30T22:00:00Z"), reg), false, "before registration");
  assert.equal(testWritable("2026-12-04", new Date("2026-12-05T18:00:00Z"), reg), true, "Saturday afternoon is before Monday's open");
  assert.equal(testWritable("2026-12-04", new Date("2026-12-07T13:00:00Z"), reg), false, "Monday's open");
  assert.equal(testWritable("2026-12-03", new Date("2026-12-05T02:00:00Z"), reg), false, "Thursday's file on Saturday: Friday's session has passed");
  assert.equal(testWritable("2026-12-02", new Date("2026-12-02T22:00:00Z"), null), false, "never while unregistered");
  assert.equal(previousWeekday("2026-12-07"), "2026-12-04");
  assert.deepEqual(recentWeekdays("2026-12-07", 3), ["2026-12-07", "2026-12-04", "2026-12-03"]);
  assert.equal(dueAtFor("2026-12-02"), "2026-12-11T21:30:00.000Z");
});

test("a Thursday is the monthly expiry only when the third Friday is a holiday; the implied move skips an expiry under 2 days away (audit M20)", () => {
  // December 2026: the third Friday is the 18th and the market is open; Thursday the 17th is a daily expiry, not the monthly.
  assert.ok(!isMonthlyExpiry("2026-12-17"));
  assert.ok(isMonthlyExpiry("2026-12-18"));
  // March 2027: Good Friday is the 26th, a fourth Friday, so the third Friday (19th) stays the monthly.
  assert.ok(isMonthlyExpiry("2027-03-19"));
  assert.ok(!isMonthlyExpiry("2027-03-18"));
  // June 2026: the third Friday (19th) is Juneteenth, so the monthly moves to Thursday the 18th and the Friday is not it.
  assert.ok(isMonthlyExpiry("2026-06-18"));
  assert.ok(!isMonthlyExpiry("2026-06-19"));
  // A straddle on the expiry day itself (or the day before) prices hours, not the month: the next monthly is used.
  const contract = (expiry: string, type: "C" | "P", bid: number, ask: number) => ({ id: `${expiry}${type}`, expiry, type, strike: 100, volume: 10, openInterest: 100, bid, ask, last: null, iv: null });
  const chain = { symbol: "SPY", spot: 100, contracts: [contract("2026-12-18", "C", 0.4, 0.6), contract("2026-12-18", "P", 0.4, 0.6), contract("2027-01-15", "C", 3, 3.2), contract("2027-01-15", "P", 2.8, 3)] };
  assert.equal(impliedMove(chain as unknown as Parameters<typeof impliedMove>[0], "2026-12-15")!.expiry, "2026-12-18");
  assert.equal(impliedMove(chain as unknown as Parameters<typeof impliedMove>[0], "2026-12-17")!.expiry, "2027-01-15");
  assert.equal(impliedMove(chain as unknown as Parameters<typeof impliedMove>[0], "2026-12-18")!.expiry, "2027-01-15");
});

test("a server error page is a failed read to retry, not a refusal; blocks and challenge pages are refusals", () => {
  assert.equal(replyKind(520, "text/html; charset=UTF-8"), "failed", "the Cloudflare 520 page OCC sent on 2026-12-03");
  assert.equal(replyKind(503, "text/html"), "failed");
  assert.equal(replyKind(500, "text/plain"), "failed");
  assert.equal(replyKind(403, "text/html"), "refused");
  assert.equal(replyKind(429, "application/json"), "refused");
  assert.equal(replyKind(451, ""), "refused");
  assert.equal(replyKind(200, "text/html"), "refused", "a challenge page in place of the file");
  assert.equal(replyKind(200, "text/csv"), "ok");
  assert.equal(replyKind(404, "text/plain"), "failed");
  assert.equal(replyKind(404, "text/html"), "failed", "a file not published yet");
});
