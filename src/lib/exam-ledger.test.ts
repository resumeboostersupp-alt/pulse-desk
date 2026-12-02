import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MORTGAGE_FIT } from "./mortgage-fit.ts";
import { GAS_FIT } from "./gas-fit.ts";
import { chanceAbove, mortgageRungChances, predictRate, type TreasuryClose } from "./mortgage-model.ts";
import { gapWithBlockBootstrap, multiRungBrier, rungChances } from "./gas-model.ts";
import { GAS_PLACEBO_FITS, GAS_PLACEBO_SEED } from "./gas-placebo-fits.ts";
import {
  EXAM_KIND,
  EXAM_RULES,
  buildGasExamRow,
  buildMortgageExamRow,
  clearsBar,
  examGap,
  examKey,
  examSample,
  gasPlacebo,
  gasPlaceboModel,
  inGasExamWindow,
  inMortgageExamWindow,
  isSecondRow,
  mortgagePlacebo,
  parseExamEvent,
  parseSettlement,
  rawWeeklyChanges,
  scoreEvent,
  scoreExam,
  soonestQuestion,
  weeklyTreasuryMoves,
  type ExamRecordRow,
  type ExamRow,
  type KalshiEventRaw,
  type PlaceboResult,
} from "./exam-ledger.ts";

const register = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8"));
const entries: Array<Record<string, unknown>> = Array.isArray(register) ? register : register.entries;
const gasFrozen = JSON.parse(readFileSync(new URL("../../research/frozen/gas-weekly-fit.json", import.meta.url), "utf8"));

// ---------------------------------------------------------------- fixtures

// Wednesday 2026-12-09 20:30 UTC: inside the amended mortgage read hour.
const WED = Date.parse("2026-12-09T20:30:00Z");
const LAST = { date: "2026-12-03", rate30: 7.0 };
const CLOSES: TreasuryClose[] = [
  { date: "2026-11-30", y10: 4.0 },
  { date: "2026-12-01", y10: 4.1 },
  { date: "2026-12-02", y10: 4.2 },
  { date: "2026-12-07", y10: 4.3 },
  { date: "2026-12-08", y10: 4.4 },
];
const RULES_TEXT = "If the Freddie Mac 30-year fixed rate published for the week is above 7.00%, the market resolves to Yes.";

const mortgageEvent = (close = "2026-12-10T14:00:00Z"): KalshiEventRaw => ({
  event_ticker: "KXFRM-26DEC10",
  series_ticker: "KXFRM",
  title: "30-year mortgage rate this week",
  markets: [
    { ticker: "KXFRM-26DEC10-T7.05", strike_type: "greater", floor_strike: 7.05, yes_bid_dollars: "0.4000", yes_ask_dollars: "0.4400", close_time: close, rules_primary: "secondary rung text" },
    { ticker: "KXFRM-26DEC10-T7.00", strike_type: "greater", floor_strike: 7.0, yes_bid_dollars: "0.7000", yes_ask_dollars: "0.7400", close_time: close, rules_primary: RULES_TEXT, rules_secondary: "Settles on the published figure." },
    { ticker: "KXFRM-26DEC10-T7.10", strike_type: "greater_or_equal", floor_strike: 7.1, yes_bid_dollars: "0.1000", yes_ask_dollars: null, close_time: close },
    { ticker: "KXFRM-26DEC10-B7", strike_type: "between", floor_strike: 7.0, yes_bid_dollars: "0.2", yes_ask_dollars: "0.3", close_time: close },
  ],
});

// ---------------------------------------------------------------- register

test("the two register entries exist with the amendments this file follows", () => {
  const m = entries.find((e) => e.id === EXAM_RULES.mortgage.entryId) as Record<string, any>;
  const g = entries.find((e) => e.id === EXAM_RULES.gas.entryId) as Record<string, any>;
  assert.ok(m && g);
  assert.match(m.amendment1.change, /WEDNESDAY 20:00-21:00 UTC/);
  assert.match(m.passRule, /40 forward events/);
  assert.match(m.passRule, /VOID if fewer than 30/);
  assert.match(m.test, /4-week blocks, 2,000 resamples/);
  assert.match(g.amendment1.change, /ARM 1 IS DROPPED/);
  assert.match(g.data, /66-78 hours before close/);
  assert.match(g.passRule, /VOID below 30/);
  for (const r of [EXAM_RULES.mortgage, EXAM_RULES.gas]) {
    assert.equal(r.decideAt, 40);
    assert.equal(r.voidBelow, 30);
    assert.equal(r.block, 4);
    assert.equal(r.resamples, 2000);
    assert.equal(r.placeboDraws, 200);
    assert.equal(r.placeboMaxShare, 0.05);
    assert.equal(r.deadline.slice(0, 10), "2027-12-31");
  }
  assert.equal(EXAM_RULES.mortgage.fitVersion, "faa7d83696966cd2");
  assert.equal(EXAM_RULES.gas.fitVersion, GAS_FIT.fitVersion);
});

test("the shifted-wholesale placebo fits are copied verbatim from the frozen file", () => {
  const s = gasFrozen.shiftedWholesalePlacebo;
  assert.equal(GAS_PLACEBO_SEED, s.seed);
  assert.equal(GAS_PLACEBO_FITS.length, 200);
  GAS_PLACEBO_FITS.forEach((f, i) => {
    assert.equal(f.shiftDays, s.fits[i].shiftDays);
    assert.equal(f.a, s.fits[i].a);
    assert.equal(f.b, s.fits[i].b);
    assert.equal(f.n, s.fits[i].n);
    assert.deepEqual([...f.q7], s.fits[i].q7);
    // 26 to 78 whole weeks, all backward.
    assert.ok(f.shiftDays % 7 === 0 && f.shiftDays >= 26 * 7 && f.shiftDays <= 78 * 7);
  });
});

test("a placebo model scales its errors exactly as the real table was scaled", () => {
  const same = gasPlaceboModel({ shiftDays: 182, a: GAS_FIT.a, b: GAS_FIT.b, n: GAS_FIT.n, q7: GAS_FIT.errorTable[6] });
  // The real table was scaled from unrounded 7-day quantiles; the frozen placebo fits store them rounded to 4 decimals,
  // so the two can differ by one unit in the last place, never more.
  same.errorTable.forEach((row, h) => row.forEach((q, i) => assert.ok(Math.abs(q - GAS_FIT.errorTable[h][i]) <= 1.0001e-4, `h=${h + 1} i=${i}`)));
  assert.deepEqual([...same.errorTable[6]], [...GAS_FIT.errorTable[6]]);
});

// ---------------------------------------------------------------- windows

test("mortgage reads only on Wednesday 20:00 to 21:00 UTC (amendment1)", () => {
  assert.equal(inMortgageExamWindow(Date.parse("2026-12-09T20:00:00Z")), true);
  assert.equal(inMortgageExamWindow(Date.parse("2026-12-09T20:59:59Z")), true);
  assert.equal(inMortgageExamWindow(Date.parse("2026-12-09T21:00:00Z")), false);
  assert.equal(inMortgageExamWindow(Date.parse("2026-12-09T19:59:59Z")), false);
  assert.equal(inMortgageExamWindow(Date.parse("2026-12-08T20:30:00Z")), false, "the old Tuesday hour is no longer the read");
});

test("gas writes 66 to 78 hours before close, both ends included", () => {
  const close = "2026-12-14T04:59:00Z";
  const at = (h: number) => Date.parse(close) - h * 3600_000;
  assert.equal(inGasExamWindow(close, at(78)), true);
  assert.equal(inGasExamWindow(close, at(66)), true);
  assert.equal(inGasExamWindow(close, at(72)), true);
  assert.equal(inGasExamWindow(close, at(78.01)), false);
  assert.equal(inGasExamWindow(close, at(65.99)), false);
});

// ---------------------------------------------------------------- the exchange's event

test("an event is reduced to its above-X rungs, lowest first, with bid and ask and the rules text", () => {
  const q = parseExamEvent(mortgageEvent(), "KXFRM")!;
  assert.equal(q.eventTicker, "KXFRM-26DEC10");
  assert.deepEqual(q.rungs.map((r) => [r.level, r.strict]), [[7.0, true], [7.05, true], [7.1, false]]);
  assert.deepEqual(q.rungs.map((r) => [r.bid, r.ask]), [[0.7, 0.74], [0.4, 0.44], [0.1, null]]);
  assert.equal(q.dropped, 1);
  assert.equal(q.closesAt, "2026-12-10T14:00:00.000Z");
  assert.match(q.rules, /resolves to Yes/);
  assert.match(q.rules, /Settles on the published figure/);
  assert.equal(parseExamEvent({ event_ticker: "X", markets: [] }, "KXFRM"), null);
  assert.equal(parseExamEvent(null, "KXFRM"), null);
});

test("the soonest open event is the one examined", () => {
  const a = parseExamEvent(mortgageEvent("2026-12-10T14:00:00Z"), "KXFRM")!;
  const b = { ...parseExamEvent(mortgageEvent("2026-12-17T14:00:00Z"), "KXFRM")!, eventTicker: "KXFRM-26DEC17" };
  const gone = { ...a, eventTicker: "OLD", closesAt: "2026-12-03T14:00:00.000Z" };
  assert.equal(soonestQuestion([b, gone, a, null], WED)?.eventTicker, "KXFRM-26DEC10");
});

// ---------------------------------------------------------------- rows

test("the mortgage row holds the crowd's quote, its middle, our chance, the inputs, the fit and the rules", () => {
  const q = parseExamEvent(mortgageEvent(), "KXFRM")!;
  const row = buildMortgageExamRow({ question: q, lastPmms: LAST, closes: CLOSES, now: WED });
  const ref = mortgageRungChances({ lastPmms: LAST, closes: CLOSES, rungs: q.rungs.map((r) => ({ level: r.level, strict: r.strict })), now: WED, closesAt: Date.parse(q.closesAt!) });
  assert.ok(ref.ok);
  assert.equal(row.exam, "mortgage");
  assert.equal(row.inWindow, true);
  assert.equal(row.skipped, false);
  assert.equal(row.fitVersion, MORTGAGE_FIT.fitVersion);
  assert.equal(row.surveyThursday, "2026-12-10");
  assert.equal(row.writtenAt, "2026-12-09T20:30:00.000Z");
  assert.equal(row.hoursBeforeClose, 17.5);
  assert.equal(row.rules, q.rules);
  assert.deepEqual(row.rungs.map((r) => r.ours), ref.rungs.map((r) => r.chance));
  assert.deepEqual(row.rungs.map((r) => r.crowdMid), [0.72, 0.42, null]);
  assert.equal(row.ourMiddle, ref.predicted);
  assert.ok(row.inputs?.kind === "mortgage");
  assert.equal(row.inputs.dT, 0.25);
  assert.equal(row.inputs.weekMonday, "2026-12-07");
  assert.deepEqual(examKey(row), { kind: EXAM_KIND, subject: EXAM_RULES.mortgage.entryId, slot: "KXFRM-26DEC10" });
});

test("a rung with no order on either side (bid 0, ask 1) has no crowd middle; a one-cent quote keeps its middle", () => {
  const raw = mortgageEvent();
  raw.markets![0] = { ...raw.markets![0], yes_bid_dollars: "0.0000", yes_ask_dollars: "1.0000" };
  raw.markets![1] = { ...raw.markets![1], yes_bid_dollars: "0.0000", yes_ask_dollars: "0.0100" };
  const row = buildMortgageExamRow({ question: parseExamEvent(raw, "KXFRM")!, lastPmms: LAST, closes: CLOSES, now: WED });
  assert.deepEqual(row.rungs.map((r) => r.crowdMid), [0.005, null, null]);
  assert.deepEqual(row.rungs.map((r) => [r.bid, r.ask]), [[0, 0.01], [0, 1], [0.1, null]], "the quote itself is stored as read");
});

test("a week with no Tuesday close is written as skipped, with the crowd kept and no chance", () => {
  const q = parseExamEvent(mortgageEvent(), "KXFRM")!;
  const row = buildMortgageExamRow({ question: q, lastPmms: LAST, closes: CLOSES.filter((c) => c.date !== "2026-12-08"), now: WED });
  assert.equal(row.skipped, true);
  assert.match(row.reason ?? "", /Tuesday/);
  assert.ok(row.rungs.every((r) => r.ours == null));
  assert.equal(row.rungs[0].crowdMid, 0.72);
  assert.equal(row.inputs, null);
});

test("a row read outside the hour is marked out of window", () => {
  const q = parseExamEvent(mortgageEvent(), "KXFRM")!;
  const row = buildMortgageExamRow({ question: q, lastPmms: LAST, closes: CLOSES, now: Date.parse("2026-12-09T21:05:00Z") });
  assert.equal(row.inWindow, false);
});

test("the gas row uses the frozen model with the stored inputs", () => {
  const close = "2026-12-14T04:59:00Z";
  const now = Date.parse(close) - 72 * 3600_000;
  const raw: KalshiEventRaw = {
    event_ticker: "KXAAAGASW-26DEC14",
    markets: [3.0, 3.05, 3.1].map((x, i) => ({ ticker: `G-${x}`, strike_type: "greater", floor_strike: x, yes_bid_dollars: String(0.8 - 0.3 * i), yes_ask_dollars: String(0.84 - 0.3 * i), close_time: close, rules_primary: "AAA national average" })),
  };
  const q = parseExamEvent(raw, "KXAAAGASW")!;
  const aaa = { current: 3.04, weekAgo: 3.08, asOf: "2026-12-11" };
  const row = buildGasExamRow({ question: q, aaa, wholesaleChange: -0.02, settleDate: "2026-12-13", now });
  assert.equal(row.inWindow, true);
  assert.equal(row.hoursBeforeClose, 72);
  assert.equal(row.skipped, false);
  const ref = rungChances([3.0, 3.05, 3.1], { aaaToday: 3.04, aaaAsOf: "2026-12-11", aaaWeekAgo: 3.08, wholesaleChange: -0.02, settleDate: "2026-12-13" });
  row.rungs.forEach((r, i) => assert.ok(Math.abs((r.ours as number) - (ref[i].chance as number)) < 1e-4));
  const miss = buildGasExamRow({ question: q, aaa: { ...aaa, weekAgo: null }, wholesaleChange: -0.02, settleDate: "2026-12-13", now });
  assert.equal(miss.skipped, true);
  const far = buildGasExamRow({ question: q, aaa, wholesaleChange: -0.02, settleDate: "2026-12-13", now: now - 10 * 3600_000 });
  assert.equal(far.inWindow, false);
});

test("a second row for the same event, or the same survey week, is refused", () => {
  const a = { entryId: EXAM_RULES.mortgage.entryId, eventTicker: "KXFRM-26DEC10", surveyThursday: "2026-12-10" };
  assert.equal(isSecondRow(a, []), false);
  assert.equal(isSecondRow(a, [a]), true);
  assert.equal(isSecondRow({ ...a, eventTicker: "OTHER" }, [a]), true, "same week, other ticker");
  assert.equal(isSecondRow({ ...a, eventTicker: "OTHER", surveyThursday: "2026-12-17" }, [a]), false);
  const g = { entryId: EXAM_RULES.gas.entryId, eventTicker: "G1", surveyThursday: null };
  assert.equal(isSecondRow(g, [g]), true);
  assert.equal(isSecondRow({ ...g, eventTicker: "G2" }, [g]), false);
  assert.equal(isSecondRow({ ...g, entryId: "other" }, [g]), false);
});

// ---------------------------------------------------------------- settlement

test("settlement waits for every rung, then reads yes and no; anything else voids the event", () => {
  const row = { rungs: [{ ticker: "A" }, { ticker: "B" }] } as unknown as ExamRow;
  assert.equal(parseSettlement({ markets: [{ ticker: "A", result: "yes" }, { ticker: "B", result: "" }] }, row), null);
  assert.equal(parseSettlement({ markets: [{ ticker: "A", result: "yes" }] }, row), null);
  assert.deepEqual(parseSettlement({ markets: [{ ticker: "A", result: "yes", expiration_value: "7.02" }, { ticker: "B", result: "no" }] }, row), {
    status: "settled",
    results: { A: 1, B: 0 },
    values: { A: "7.02", B: null },
  });
  assert.equal(parseSettlement({ markets: [{ ticker: "A", result: "void" }, { ticker: "B", result: "no" }] }, row)?.status, "voided");
});

// ---------------------------------------------------------------- scoring

/** A mortgage exam record for the Wednesday `wed`, with our chances from the frozen model and the crowd's mids. */
function mortgageRecord(wed: string, opts: { dT: number; published: number; crowd: (level: number) => number; settled?: boolean; fitVersion?: string; inWindow?: boolean; skipped?: boolean }): ExamRecordRow {
  const last = 7.0;
  const levels = [6.95, 7.0, 7.05, 7.1, 7.15, 7.2];
  const pred = predictRate(last, opts.dT);
  const monday = new Date(Date.parse(`${wed}T00:00:00Z`) - 2 * 86400000).toISOString().slice(0, 10);
  const thursday = new Date(Date.parse(`${wed}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  const rungs = levels.map((level) => ({ ticker: `T${wed}-${level}`, level, strict: true, bid: null, ask: null, crowdMid: opts.crowd(level), ours: opts.skipped ? null : chanceAbove(pred, level) }));
  const row: ExamRow = {
    exam: "mortgage",
    entryId: EXAM_RULES.mortgage.entryId,
    series: "KXFRM",
    eventTicker: `KXFRM-${thursday}`,
    title: "t",
    writtenAt: `${wed}T20:30:00.000Z`,
    closesAt: `${thursday}T14:00:00.000Z`,
    hoursBeforeClose: 17.5,
    inWindow: opts.inWindow ?? true,
    rules: RULES_TEXT,
    fitVersion: opts.fitVersion ?? MORTGAGE_FIT.fitVersion,
    rungs,
    ourMiddle: opts.skipped ? null : pred,
    inputs: opts.skipped ? null : { kind: "mortgage", lastPmms: { date: "x", rate30: last }, dT: opts.dT, lastWindow: [], thisWindow: [], weekMonday: monday, surveyThursday: thursday },
    skipped: opts.skipped ?? false,
    reason: opts.skipped ? "holiday" : null,
    surveyThursday: thursday,
  };
  const results: Record<string, 0 | 1> = {};
  for (const r of rungs) results[r.ticker] = opts.published > r.level + 1e-9 ? 1 : 0;
  return { row, outcome: opts.settled === false ? null : { status: "settled", results, values: {} } };
}

const wednesdays = (n: number, from = "2027-01-06") => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 7 * 86400000).toISOString().slice(0, 10));
// Our model at dT = 0.2 predicts 7.127; the week publishes 7.13. A flat crowd at 50% everywhere is far worse.
const good = (wed: string, extra: Partial<Parameters<typeof mortgageRecord>[1]> = {}) => mortgageRecord(wed, { dT: 0.2, published: 7.13, crowd: () => 0.5, ...extra });
// A sharp crowd that already knows the answer beats us.
const sharp = (wed: string) => mortgageRecord(wed, { dT: 0.2, published: 7.13, crowd: (level) => (7.13 > level ? 0.97 : 0.03) });
const NOW_2027 = Date.parse("2027-11-01T00:00:00Z");
const OK_PLACEBO: PlaceboResult = { ok: true, lines: [], share: 0, draws: 200, control: false };

test("one event is scored on the rungs with both prices, crowd minus ours", () => {
  const rec = good("2027-01-06");
  const s = scoreEvent(rec)!;
  const y = rec.row.rungs.map((r) => (rec.outcome as any).results[r.ticker]);
  assert.equal(s.ours, multiRungBrier(rec.row.rungs.map((r) => r.ours as number), y));
  assert.equal(s.crowd, multiRungBrier(rec.row.rungs.map(() => 0.5), y));
  assert.equal(s.gap, s.crowd - s.ours);
  assert.equal(s.rungs, 6);
  // A rung with no crowd middle is left out of both scores.
  rec.row.rungs[0].crowdMid = null;
  assert.equal(scoreEvent(rec)!.rungs, 5);
  assert.equal(scoreEvent({ ...rec, outcome: null }), null);
});

test("the statistic is the registered block bootstrap", () => {
  const gaps = [0.01, 0.03, -0.02, 0.05, 0.02, 0.04, 0.0, 0.01];
  assert.deepEqual(examGap(EXAM_RULES.mortgage, gaps), gapWithBlockBootstrap(gaps, { block: 4, resamples: 2000 }));
  assert.equal(clearsBar({ n: 40, mean: 0.02, lo90: 0.001, hi90: 0.04 }), true);
  assert.equal(clearsBar({ n: 40, mean: 0.02, lo90: -0.001, hi90: 0.04 }), false);
  assert.equal(clearsBar(null), false);
});

test("nothing is decided before 40 settled events", () => {
  const recs = wednesdays(39).map((w) => good(w));
  const s = scoreExam("mortgage", recs, NOW_2027);
  assert.equal(s.verdict, "NOT YET");
  assert.equal(s.decidedBy, null);
  assert.equal(s.scored, 39);
  assert.ok((s.gap?.mean ?? 0) > 0);
  assert.match(s.sentence, /^NOT YET/);
  assert.match(s.caveat, /40 scored weeks/);
});

test("the 40th event decides; a clear win still waits for the placebos, then passes", () => {
  const recs = wednesdays(40).map((w) => good(w));
  const waiting = scoreExam("mortgage", recs, NOW_2027);
  assert.equal(waiting.decidedBy, "count");
  assert.equal(waiting.needsPlacebo, true);
  assert.equal(waiting.verdict, "NOT YET");
  const passed = scoreExam("mortgage", recs, NOW_2027, OK_PLACEBO);
  assert.equal(passed.verdict, "PASS");
  assert.equal(passed.decisionEvents, 40);
  assert.match(passed.sentence, /^PASS: decided on 40 weeks/);
  const voided = scoreExam("mortgage", recs, NOW_2027, { ...OK_PLACEBO, ok: false, share: 0.2 });
  assert.equal(voided.verdict, "VOID");
});

test("a loss at 40 events fails without needing the placebos", () => {
  const s = scoreExam("mortgage", wednesdays(40).map(sharp), NOW_2027);
  assert.equal(s.verdict, "FAIL");
  assert.equal(s.needsPlacebo, false);
  assert.ok((s.ourBrier as number) > (s.crowdBrier as number));
});

test("the decision is the first 40 in close order: later weeks never change it", () => {
  const recs = [...wednesdays(40).map((w) => good(w)), ...wednesdays(30, "2027-10-13").map(sharp)];
  const s = scoreExam("mortgage", recs, NOW_2027, OK_PLACEBO);
  assert.equal(s.verdict, "PASS");
  assert.equal(s.decisionEvents, 40);
  assert.equal(s.scored, 70);
  // An unsettled week among the first 40 holds the decision back.
  const held = scoreExam("mortgage", [good("2027-01-06", { settled: false }), ...recs.slice(1)], NOW_2027, OK_PLACEBO);
  assert.equal(held.verdict, "NOT YET");
  // A settled week that cannot be scored is passed over; the next scorable week takes its place.
  const blank = { ...good("2026-12-30"), outcome: { status: "settled" as const, results: {}, values: {} } };
  const s2 = examSample(EXAM_RULES.mortgage, [blank, ...wednesdays(40).map((w) => good(w))], NOW_2027);
  assert.equal(s2.decidedBy, "count");
  assert.equal(s2.decision?.length, 40);
  assert.ok(!s2.decision?.some((d) => d.rec === blank));
});

test("on 2027-12-31 the test is decided on what has settled: void under 30, else judged", () => {
  const end = Date.parse("2027-12-31T00:00:00Z");
  assert.equal(scoreExam("mortgage", wednesdays(29).map((w) => good(w)), end - 1).verdict, "NOT YET");
  const few = scoreExam("mortgage", wednesdays(29).map((w) => good(w)), end);
  assert.equal(few.verdict, "VOID");
  assert.equal(few.decidedBy, "deadline");
  assert.equal(scoreExam("mortgage", wednesdays(33).map(sharp), end).verdict, "FAIL");
  assert.equal(scoreExam("mortgage", wednesdays(33).map((w) => good(w)), end, OK_PLACEBO).verdict, "PASS");
});

test("skipped, out-of-window and other-fit rows are counted but never scored", () => {
  const recs = [
    ...wednesdays(3).map((w) => good(w)),
    good("2027-02-03", { skipped: true }),
    good("2027-02-10", { inWindow: false }),
    good("2027-02-17", { fitVersion: "something-else" }),
  ];
  const s = scoreExam("mortgage", recs, NOW_2027);
  assert.equal(s.written, 6);
  assert.equal(s.skipped, 1);
  assert.equal(s.outsideWindow, 1);
  assert.equal(s.otherFit, 1);
  assert.equal(s.scored, 3);
  assert.equal(examSample(EXAM_RULES.mortgage, recs, NOW_2027).candidates.length, 3);
});

test("weeks where the two sides of 50% differ are tallied, and big Treasury weeks are reported", () => {
  const s = scoreExam("mortgage", [good("2027-01-06"), mortgageRecord("2027-01-13", { dT: 0.05, published: 7.03, crowd: () => 0.5 })], NOW_2027);
  assert.ok(s.picksDiffer.rungs > 0);
  assert.ok(s.picksDiffer.oursRight <= s.picksDiffer.rungs);
  assert.equal(s.bigMoveShare, 0.5);
});

// ---------------------------------------------------------------- placebos

test("the unconditional table rebuilds the fit script's raw weekly changes", () => {
  const pmms = [
    { date: "2022-11-23", rate30: 6.58 },
    { date: "2022-12-01", rate30: 6.49 },
    { date: "2022-12-08", rate30: 6.33 },
    { date: "2022-12-22", rate30: 6.27 }, // 14 days after the last: dropped
    { date: "2022-12-29", rate30: 6.42 },
    { date: "2026-12-03", rate30: 6.0 }, // after the fit window
  ];
  assert.deepEqual(rawWeeklyChanges(pmms), [-0.09, -0.16, 0.15]);
});

test("weekly Treasury moves are measured the model's way for every Monday with a Tuesday close", () => {
  const closes: TreasuryClose[] = [
    { date: "2027-01-04", y10: 4.0 },
    { date: "2027-01-05", y10: 4.0 },
    { date: "2027-01-06", y10: 4.0 },
    { date: "2027-01-11", y10: 4.1 },
    { date: "2027-01-12", y10: 4.3 },
    { date: "2027-01-19", y10: 4.5 }, // Monday 2027-01-18 is a holiday: the mean uses Tuesday alone
  ];
  const m = weeklyTreasuryMoves(closes, 2027);
  assert.equal(m.get("2027-01-11"), 0.2);
  assert.ok(Math.abs((m.get("2027-01-18") as number) - (4.5 - 4.2)) < 1e-9);
  assert.equal(m.has("2027-01-04"), false, "no week before it in the data");
});

test("mortgage placebo: a random week that carries the same move passes like the model and voids; a useless one does not", () => {
  const sample = examSample(EXAM_RULES.mortgage, wednesdays(40).map((w) => good(w)), NOW_2027);
  const decision = sample.decision!;
  const flatRaw = new Array(MORTGAGE_FIT.n).fill(0);
  const sameMove = new Map(wednesdays(52).map((w) => [new Date(Date.parse(`${w}T00:00:00Z`) - 2 * 86400000).toISOString().slice(0, 10), 0.2]));
  const bad = mortgagePlacebo(decision, sameMove, flatRaw, { draws: 5 });
  assert.equal(bad.error, undefined);
  assert.equal(bad.share, 1);
  assert.equal(bad.ok, false);
  assert.equal(bad.control, false, "beta = 0 with a flat table predicts 7.00 and loses to the flat crowd on these weeks");
  const wrongMove = new Map([...sameMove.keys()].map((k) => [k, -0.4]));
  const fine = mortgagePlacebo(decision, wrongMove, flatRaw, { draws: 5 });
  assert.equal(fine.share, 0);
  assert.equal(fine.ok, true);
  assert.equal(mortgagePlacebo(decision, wrongMove, [0, 0]).error?.includes("not the fit's"), true);
});

test("gas placebo: drift = 0 must score worse, and each frozen shift is scored like the model", () => {
  // Forty gas weeks: the price fell 8 cents last week and keeps falling; the crowd sits at 50%.
  const recs: ExamRecordRow[] = wednesdays(40).map((w) => {
    const asOf = w;
    const settleDate = new Date(Date.parse(`${w}T00:00:00Z`) + 3 * 86400000).toISOString().slice(0, 10);
    const input = { aaaToday: 3.0, aaaAsOf: asOf, aaaWeekAgo: 3.08, wholesaleChange: 0, settleDate };
    const levels = [2.94, 2.96, 2.98, 3.0];
    const ours = rungChances(levels, input).map((c) => Math.round((c.chance as number) * 1e4) / 1e4);
    const rungs = levels.map((level, i) => ({ ticker: `${w}-${level}`, level, strict: true, bid: 0.48, ask: 0.52, crowdMid: 0.5, ours: ours[i] }));
    const results: Record<string, 0 | 1> = {};
    for (const r of rungs) results[r.ticker] = 2.97 > r.level ? 1 : 0;
    const row: ExamRow = {
      exam: "gas",
      entryId: EXAM_RULES.gas.entryId,
      series: "KXAAAGASW",
      eventTicker: `G-${w}`,
      title: "g",
      writtenAt: `${w}T00:00:00.000Z`,
      closesAt: `${settleDate}T04:59:00.000Z`,
      hoursBeforeClose: 72,
      inWindow: true,
      rules: "r",
      fitVersion: GAS_FIT.fitVersion,
      rungs,
      ourMiddle: null,
      inputs: { kind: "gas", ...input },
      skipped: false,
      reason: null,
      surveyThursday: null,
    };
    return { row, outcome: { status: "settled", results, values: {} } };
  });
  const decision = examSample(EXAM_RULES.gas, recs, NOW_2027).decision!;
  assert.equal(decision.length, 40);
  // A flat wholesale series: every shift gives a zero wholesale change.
  const spot = Array.from({ length: 1200 }, (_, i) => ({ date: new Date(Date.parse("2024-06-01T00:00:00Z") + i * 86400000).toISOString().slice(0, 10), price: 2.2 }));
  const sameAsModel = { shiftDays: 364, a: GAS_FIT.a, b: GAS_FIT.b, n: GAS_FIT.n, q7: GAS_FIT.errorTable[6] };
  const r = gasPlacebo(decision, spot, { shifts: [sameAsModel, sameAsModel] });
  assert.equal(r.error, undefined);
  assert.equal(r.control, true, "carrying 3.00 forward is worse than following the fall");
  assert.equal(r.share, 1, "a placebo identical to the model passes when the model does");
  assert.equal(r.ok, false);
  const noDrift = { ...sameAsModel, a: 0, b: 0 };
  const r2 = gasPlacebo(decision, spot, { shifts: [noDrift] });
  assert.equal(r2.share, 0);
  assert.equal(r2.ok, true);
  // Too little wholesale history for a shift: the placebo cannot run, and says so.
  assert.ok(gasPlacebo(decision, spot.slice(-30), { shifts: [sameAsModel] }).error);
  // The gas scorer counts only the forward arm.
  const s = scoreExam("gas", recs, NOW_2027, OK_PLACEBO);
  assert.deepEqual(s.arms, { arm1: 0, arm2: 40 });
  assert.equal(s.verdict, "PASS");
});
