// buys14: the pure rule (register 2026-12-28-buys14-own-chance-buy-shown). Made-up looks, rows and quotes; injected clocks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { seqEntries } from "../algo11/params.ts";
import type { VerdictMarket } from "../bet-verdict.ts";
import { shownVerdict, type ShownVerdict } from "../bets6.ts";
import { verdictFor } from "../bet-verdict.ts";
import type { Look } from "../bp7/sequential.ts";
import { SEQUENTIAL_LOOKS } from "../bp7/sequential-looks.ts";
import { ownFees, type Flagged } from "../bp13/own-fees.ts";
import { keptRead, OWN_BUY, ownEdge, ownRecord, passOf, since, tickerDay, withOwn, type OwnBuys, type OwnRow } from "./own-buy.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const P = seqEntries.feesProps, W = seqEntries.feesWeather;
const PASS: Look = { checkpoint: 0, date: "2027-02-17", rows: 600, z: 6, otherBarsOk: true };

test("the register: each figure of the rule is the entry's, and each group waits for its own test", () => {
  const e = (JSON.parse(read("../../../research/register.json")) as { entries: Array<Record<string, string>> }).entries.find((x) => x.id === OWN_BUY.registerId)!;
  assert.deepEqual(OWN_BUY.tests, { Weather: ownFees.weatherId, Props: ownFees.propsId });
  assert.deepEqual([W.id, P.id], [ownFees.weatherId, ownFees.propsId]);
  for (const id of Object.values(OWN_BUY.tests)) assert.ok(e.opens.includes(id));
  assert.ok(e.row.startsWith(`${OWN_BUY.version}.`));
  for (const s of [`at most ${OWN_BUY.maxForecastHours} hours ago`, `at most ${OWN_BUY.maxQuoteMin} minutes ago`, `within ${OWN_BUY.maxMove * 100} cents, either way`, "before 04:50 UTC", `more than ${OWN_BUY.minMinutesBefore} minutes before the kickoff`]) assert.ok(e.row.includes(s), s);
  for (const s of [`at least ${OWN_BUY.loss.minRows} graded flags on at least ${OWN_BUY.loss.minDays} due days`, `of ${OWN_BUY.loss.t} or lower`, `every ${OWN_BUY.review.everyDays} days`, `at least ${OWN_BUY.review.minRows} graded`]) assert.ok(e.closes.includes(s), s);
});

test("opens: no look, a failed look, too few, a missed register step and a broken record are no pass; a pass is", () => {
  const on = (looks: Look[] | undefined, today = "2027-03-01", entry: typeof P | typeof W = P) => passOf(entry, looks, today);
  assert.deepEqual(on(undefined), { ok: false, why: "no look recorded" });
  assert.equal(on([]).ok, false);
  assert.equal(on([PASS]).ok, true);
  assert.equal(on([{ ...PASS, z: 0.4 }]).ok, false, "below the boundary");
  assert.equal(on([{ ...PASS, otherBarsOk: false }]).ok, false, "the other bars, the register-wide step among them");
  assert.equal(on([{ ...PASS, z: null }]).ok, false);
  const low = (i: number, date: string, rows: number, more: Partial<Look> = {}): Look => ({ checkpoint: i, date, rows, z: 0.1, otherBarsOk: true, ...more });
  const end = [low(0, "2027-02-17", 600), low(1, "2027-11-17", 2100)];
  assert.match((on([...end, low(2, "2028-02-16", 4000)], "2028-03-01") as { why: string }).why, /DID NOT PASS/);
  assert.match((on([...end, low(2, "2028-02-16", 4000, { z: 6, tooFewDays: true })], "2028-03-01") as { why: string }).why, /TOO FEW TO TELL/);
  // Not readable is not open: short of its target, before its date, ahead of today, or a look added after the pass.
  for (const [looks, today] of [[[{ ...PASS, rows: 499 }], "2027-03-01"], [[{ ...PASS, date: "2027-02-16" }], "2027-03-01"], [[PASS], "2027-02-16"], [[PASS, low(1, "2027-11-17", 2100)], "2027-12-01"]] as Array<[Look[], string]>) assert.match((on(looks, today) as { why: string }).why, /do not read/);
  assert.equal(passOf({ ...P, sequential: { ...P.sequential, alpha: 0.05 } }, [PASS], "2027-03-01").ok, false, "a design changed after registration");
  // Whatever is committed later, neither group is open on the last day before its test's first look.
  for (const [e, day] of [[P, "2027-02-16"], [W, "2027-03-30"]] as const) assert.equal(passOf(e, SEQUENTIAL_LOOKS[e.id], day).ok, false);
});

const CELL = { rows: 600, dueDays: 25, meanD: 0.03, t: 6, z: 6, halves: [0.02, 0.04], barsOk: true };
const KEPT = { registerId: P.id, checkpoint: 0, date: "2027-02-17", readAt: "x", cell: CELL };
test("opens: the kept first reading must be the recorded look and say the same", () => {
  assert.deepEqual(keptRead(P.id, PASS, KEPT), { on: "2027-02-17", mean: 0.03, error: 0.005, bets: 600, days: 25 });
  const bad: unknown[] = [null, {}, true, { open: true }, { ...KEPT, registerId: W.id }, { ...KEPT, checkpoint: 1 }, { ...KEPT, date: "2027-02-18" }, { ...KEPT, cell: null },
    ...[{ rows: 601 }, { z: 5.9 }, { barsOk: false }, { meanD: -0.03 }, { meanD: 0 }, { meanD: null }, { t: null }, { halves: [0.1, -0.01] }, { halves: [0.1, null] }, { halves: [] }, { dueDays: null }].map((x) => ({ ...KEPT, cell: { ...CELL, ...x } }))];
  for (const k of bad) assert.equal(keptRead(P.id, PASS, k), null, JSON.stringify(k));
});

const plus = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
/** `each` bets a day at 50 cents, `wins` of ten won, from the day after `from`. */
const bets = (from: string, days: number, each: number, wins: number): Flagged[] => Array.from({ length: days * each }, (_, i) => ({ day: plus(from, 1 + Math.floor(i / each)), side: "yes", cost: 0.5, yes: (i * 7 + Math.floor(i / each)) % 10 < wins }));

test("closes: a running loss, a later look that loses, and neither on a winner, on too few or on the test's own bets", () => {
  const from = "2027-03-31";
  assert.deepEqual(since([], from, "2028-12-31"), { graded: 0, mean: null, closed: null });
  assert.deepEqual(since(bets("2027-01-01", 60, 20, 1), from, "2027-04-20"), { graded: 0, mean: null, closed: null }, "losses due up to the day of the look were the test's");
  const win = since(bets(from, 200, 10, 6), from, "2027-10-20");
  assert.deepEqual([win.graded, win.closed], [2000, null]);
  const lose = since(bets(from, 30, 20, 3), from, "2027-05-01").closed!;
  assert.deepEqual([lose.by, lose.on], ["running loss", plus(from, 10)], "as soon as there are 100 on 10 days");
  assert.equal(since(bets(from, 9, 40, 3), from, "2027-05-01").closed, null, "nine days are too few");
  assert.equal(since(bets(from, 30, 3, 3), from, "2027-05-01").closed, null, "90 bets are too few");
  // Exactly even: no running loss, but the later look asks for more than nothing.
  const flat = bets(from, 100, 10, 5);
  assert.equal(since(flat, from, plus(from, 90)).closed, null);
  assert.deepEqual([since(flat, from, plus(from, 91)).closed?.by, since(flat, from, plus(from, 91)).closed?.on], ["later look", plus(from, 91)]);
  // Good at first, then bad: the first look's bets do not hide the second's.
  const turned = [...bets(from, 90, 10, 9), ...bets(plus(from, 90), 91, 10, 4)];
  const c = since(turned, from, plus(from, 200));
  assert.ok(c.mean! > 0);
  assert.deepEqual([c.closed?.by, c.closed?.on], ["later look", plus(from, 182)]);
  // Too few at a look: carried to the next one, not judged.
  const thin = bets(from, 200, 2, 4);
  assert.equal(since(thin, from, plus(from, 91)).closed?.by === "later look", false);
  // Closed stays closed when wins follow.
  const back = since([...bets(from, 30, 20, 3), ...bets(plus(from, 30), 60, 20, 10)], from, plus(from, 95));
  assert.deepEqual([back.mean! > 0, back.closed?.on], [true, plus(from, 10)]);
});

const NOW = Date.parse("2027-04-05T01:00:00Z"), H = 3600_000;
const iso = (t: number) => new Date(t).toISOString();
const ROW: OwnRow = { group: "Weather", firstAt: NOW - 50 * 60_000, side: "yes", paid: 0.4, lastAt: NOW - 50 * 60_000, lastSide: "yes", ours: 0.6, kickoffAt: null };
const M: VerdictMarket = { venue: "kalshi", id: "KXHIGHNY-27APR05-B60.5", event: "Highest temperature in NYC", category: "Climate and Weather", price: 0.39, bid: 0.38, ask: 0.4, bidSize: 500, askSize: 500, feeRate: 0.07, closesAt: "2027-04-06T04:59:00Z", seenAt: iso(NOW - 10 * 60_000), volumeDay: 900 };
const PROP: OwnRow = { ...ROW, group: "Props", kickoffAt: iso(NOW + 5 * H) }, PM = { ...M, id: "KXNFLREC-27APR05KCBUF-KCKELCE87-5" };
const none = (m: Partial<VerdictMarket>, r: Partial<OwnRow>, why: string, now = NOW) => assert.equal(ownEdge({ ...M, ...m }, { ...ROW, ...r }, now), null, why);

test("one contract: every condition is needed", () => {
  const e = ownEdge(M, ROW, NOW)!;
  assert.deepEqual([e.kind, e.side, e.price], ["own", "yes", 0.4]);
  assert.ok(Math.abs(e.cost - 0.4168) < 1e-6 && Math.abs(e.edge - 0.1832) < 1e-6, `${e.cost} ${e.edge}`);
  assert.match(e.reason, /^our own forecast 60\.0% for Yes \(temperature, written 1 h ago, made without the price\) vs 41\.7¢ with the fee: 18\.3¢ after fees, 13\.3¢ at the range's near end$/);
  const no = ownEdge({ ...M, bid: 0.6, ask: 0.62, price: 0.61 }, { ...ROW, side: "no", lastSide: "no", ours: 0.4, paid: 0.4 }, NOW)!;
  assert.deepEqual([no.side, Math.round(no.price * 100)], ["no", 40]);
  // (a) the forecast
  none({}, { firstAt: NOW - 24 * H - 1 }, "first flag over a day old");
  none({}, { firstAt: NOW + 1 }, "written ahead of now");
  none({}, { lastSide: null }, "the newest row flags nothing");
  none({}, { lastSide: "no" }, "the newest row flags the other side");
  // (b) the edge: 5 points of range, the fee and 2 cents, so our chance must beat the cost by 7
  assert.ok(ownEdge(M, { ...ROW, ours: 0.4168 + 0.07 + 1e-6 }, NOW));
  none({}, { ours: 0.4168 + 0.07 - 1e-4 }, "a hair under seven cents");
  none({ feeRate: 0.15 }, { ours: 0.5 }, "the contract's own dearer fee counts");
  assert.ok(Math.abs(ownEdge({ ...M, feeRate: 0 }, ROW, NOW)!.cost - 0.4168) < 1e-6, "a cheaper fee than the test's is not credited");
  none({}, { ours: NaN }, "no chance");
  // (c) the quote
  none({ seenAt: iso(NOW - 31 * 60_000) }, {}, "a stale quote");
  none({ seenAt: null }, {}, "a quote of unknown age");
  none({ bid: null }, {}, "one-sided: no bid");
  none({ ask: null }, {}, "one-sided: no ask");
  none({ bid: 0 }, {}, "one-sided: a zero bid");
  none({ bid: 0.29 }, {}, "wider than ten cents");
  // (d) near the tested price
  assert.ok(ownEdge(M, { ...ROW, paid: 0.45 }, NOW) && ownEdge(M, { ...ROW, paid: 0.35 }, NOW));
  none({}, { paid: 0.46 }, "fallen six cents since");
  none({}, { paid: 0.34 }, "risen six cents since");
  // (e) the size
  none({ askSize: null }, {}, "size not listed");
  none({ askSize: 62 }, {}, "$24.80 rests");
  assert.ok(ownEdge({ ...M, askSize: 63 }, ROW, NOW));
  // (g) and the exchange
  none({ venue: "polymarket" }, {}, "the test bought on Kalshi only");
  none({ closesAt: iso(NOW + 5 * 60_000) }, {}, "closing");
});

test("one contract: never once what we forecast is under way", () => {
  assert.equal(tickerDay("KXHIGHNY-27APR05-B60.5"), "2027-04-05");
  assert.deepEqual(["KXHIGHNY", "KXHIGHNY-27XXX05-B1", "KXHIGHNY-27APR99-B1"].map(tickerDay), [null, null, null]);
  const at = (t: string) => { const now = Date.parse(t); return ownEdge({ ...M, seenAt: iso(now - 60_000) }, { ...ROW, firstAt: now - H, lastAt: now - H }, now); };
  assert.ok(at("2027-04-05T04:49:00Z"));
  assert.equal(at("2027-04-05T04:50:00Z"), null);
  none({ id: "KXHIGHNY" }, {}, "no day in the ticker");
  assert.match(ownEdge(PM, PROP, NOW)!.reason, /player prop/);
  assert.equal(ownEdge(PM, { ...PROP, kickoffAt: iso(NOW + 10 * 60_000) }, NOW), null);
  assert.equal(ownEdge(PM, { ...PROP, kickoffAt: null }, NOW), null, "no kickoff, no call");
});

const OWN: OwnBuys = { groups: { Weather: { registerId: OWN_BUY.registerId, record: "tested" } }, rows: new Map([[M.id, ROW]]) };
const board = (m: VerdictMarket, ladder: Parameters<typeof shownVerdict>[3] = null) => shownVerdict(verdictFor(m, {}, NOW), m, NOW, ladder);
test("on the board: our own edge makes the call, a disagreement or an older reason to hold back stands", () => {
  const base = board(M), v = withOwn(base, M, OWN, NOW);
  assert.equal(base.call, "NO BET");
  assert.deepEqual([v.call, v.kind, v.record, v.proven, v.ruleId, v.fill?.fills, v.edges.length], ["BUY YES", "own", "tested", true, OWN_BUY.registerId, true, 1]);
  assert.equal(withOwn(base, M, { ...OWN, groups: { Props: OWN.groups.Weather! } }, NOW), base, "a group that is not open");
  assert.equal(withOwn(base, M, { ...OWN, rows: new Map() }, NOW), base, "a contract without a row");
  const edge = (side: "yes" | "no") => ({ kind: "ladder" as const, side, edge: 0.3, price: 0.4, fee: 0, cost: 0.4, reason: "ladder" });
  const same = withOwn(board(M, edge("yes")), M, OWN, NOW), other = withOwn(board(M, edge("no")), M, OWN, NOW);
  assert.deepEqual([same.kind, same.edges.map((e) => e.kind)], ["own", ["own", "ladder"]]);
  assert.deepEqual([other.call, other.record, other.proven], ["NO BET", "", undefined]);
  assert.match(other.reason, /^edges disagree: our own forecast after fees says Yes, ladder contradiction after fees says No$/);
  const held: ShownVerdict = { ...base, wasCall: "BUY YES" };
  assert.equal(withOwn(held, M, OWN, NOW), held, "a call withheld because $25 cannot fill");
  const old = { ...M, seenAt: iso(NOW - 3 * H) };
  assert.equal(withOwn(board(old), old, OWN, NOW).call, "NO BET");
});

test("the words: the test's result with its error, then what followed; no promise, stake or order", () => {
  const t = { on: "2027-02-17", mean: 0.031, error: 0.0124, bets: 1600, days: 24 };
  assert.equal(ownRecord(t, { graded: 0, mean: null }), "tested: passed on 2027-02-17: +3.1¢ a share after fees, give or take 1.2¢ (1,600 bets, 24 days); none graded since");
  assert.match(ownRecord(t, { graded: 120, mean: -0.004 }), /; since then 120 graded, -0\.4¢ a share$/);
  for (const s of [ownRecord(t, { graded: 0, mean: null }), ownEdge(M, ROW, NOW)!.reason]) assert.doesNotMatch(s, /will|should|stake|order|guarantee|undefined|NaN|Infinity/i);
});

test("nothing else can open it: no setting is read, and no caller but a test names its own list of looks", () => {
  for (const f of ["./own-buy.ts", "./own-buy.server.ts"]) assert.doesNotMatch(read(f), /process\.env|import\.meta\.env|searchParams|\bflag:|override/i, f);
  const lib = new URL("../", import.meta.url);
  const calls = readdirSync(lib, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && !f.startsWith("buys14/")).flatMap((f) => read(`../${f}`).match(/\b(ownBuys|ownStates|keepOwnClose)\([^)]*\)/g) ?? []).sort();
  assert.deepEqual(calls, ["keepOwnClose(sql, now)", "ownBuys(sql, now)", "ownStates(sql, now)"]);
  assert.match(read("../../components/bet-verdict.tsx"), /passingRule: verdict\.proven === true/);
});
