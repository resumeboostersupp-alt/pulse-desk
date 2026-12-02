import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chanceForKind,
  classifyOutcome,
  contractSymbol,
  daysInMonth,
  impliedRate,
  isFedDecisionQuestion,
  moveChances,
  outcomeChances,
  parseEffr,
  parseMeeting,
  parseRateThreshold,
  parseYahooPrice,
  postMeetingRate,
  readFedFutures,
  upperBoundChance,
} from "./fed-futures.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 1, 22);

const q = (title: string, rules = "", outcomes: string[] = ["Yes", "No"]): OutsideQuestion => ({
  venue: "kalshi",
  title,
  category: "Economics",
  closesAt: null,
  rules,
  outcomes: outcomes.map((label) => ({ label, price: null })),
});

// Trimmed from query1.finance.yahoo.com/v8/finance/chart/ZQZ26.CBT
const YAHOO = `{"chart":{"result":[{"meta":{"currency":"USD","symbol":"ZQZ26.CBT","exchangeName":"CBT","instrumentType":"FUTURE","regularMarketTime":1796159461,"regularMarketPrice":95.92,"longName":"30 Day Federal Funds Futures,De"}}],"error":null}}`;
// Trimmed from markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json
const EFFR = `{ "refRates": [ { "effectiveDate": "2026-11-30", "type": "EFFR" ,"percentRate": 3.89 ,"targetRateFrom": 3.75 ,"targetRateTo": 4.00 ,"volumeInBillions": 93 } ] }`;

test("contract symbols and calendar", () => {
  assert.equal(contractSymbol(2027, 0), "ZQF27.CBT");
  assert.equal(contractSymbol(2026, 11), "ZQZ26.CBT");
  assert.equal(daysInMonth(2026, 11), 31);
  assert.equal(daysInMonth(2028, 1), 29);
});

test("parses Yahoo and NY Fed responses", () => {
  const y = parseYahooPrice(JSON.parse(YAHOO));
  assert.equal(y?.price, 95.92);
  assert.equal(y?.time, 1796159461000);
  assert.equal(parseYahooPrice({ chart: { result: [] } }), null);
  const e = parseEffr(JSON.parse(EFFR));
  assert.deepEqual(e, { rate: 3.89, date: "2026-11-30", from: 3.75, to: 4 });
  assert.equal(parseEffr({}), null);
});

test("post-meeting arithmetic", () => {
  const avg = impliedRate(95.92); // 4.08
  assert.ok(Math.abs(avg - 4.08) < 1e-9);
  // Meeting on Dec 9: 9 days at 3.89, 22 days at the new rate.
  const post = postMeetingRate(avg, 3.89, 9, 31);
  assert.ok(Math.abs(post - (4.08 * 31 - 3.89 * 9) / 22) < 1e-9);
  const c = moveChances(-10);
  assert.equal(c?.direction, "cut");
  assert.ok(Math.abs((c?.move25 ?? 0) - 0.4) < 1e-9);
  assert.ok(Math.abs((c?.hold ?? 0) - 0.6) < 1e-9);
  const c2 = moveChances(30);
  assert.equal(c2?.hold, 0);
  assert.ok(Math.abs((c2?.move50 ?? 0) - 0.2) < 1e-9);
  assert.equal(moveChances(80), null);
});

test("classifies outcome labels", () => {
  assert.deepEqual(classifyOutcome("Hike 25bps"), { kind: "move", dir: "hike", size: 25 });
  assert.deepEqual(classifyOutcome("Cut >25bps"), { kind: "move", dir: "cut", size: 50 });
  assert.deepEqual(classifyOutcome("50+ bps decrease"), { kind: "move", dir: "cut", size: 50 });
  assert.deepEqual(classifyOutcome("25 bps decrease"), { kind: "move", dir: "cut", size: 25 });
  assert.deepEqual(classifyOutcome("No change"), { kind: "hold" });
  assert.deepEqual(classifyOutcome("Fed maintains rate"), { kind: "hold" });
  assert.deepEqual(classifyOutcome("Hike 0bps"), { kind: "hold" });
  assert.equal(classifyOutcome("Cut >50bps"), null);
  // Polymarket's "25+ bps increase" means 25 or more (any hike), not more than 25.
  assert.deepEqual(classifyOutcome("25+ bps increase"), { kind: "move", dir: "hike", size: "any" });
  assert.deepEqual(classifyOutcome("At least 25 bps cut"), { kind: "move", dir: "cut", size: "any" });
  assert.equal(classifyOutcome("Cut or hold"), null);
  assert.equal(classifyOutcome("Jerome Powell"), null);
  const c = moveChances(-10)!;
  assert.equal(chanceForKind({ kind: "move", dir: "hike", size: 25 }, c), null);
  assert.ok(Math.abs(chanceForKind({ kind: "move", dir: "cut", size: "any" }, c)! - 0.4) < 1e-9);
});

test("question matching", () => {
  assert.ok(isFedDecisionQuestion(q("Fed decision in Dec 2026?")));
  assert.ok(isFedDecisionQuestion(q("Will the Fed cut rates by 25 bps in January 2027?")));
  assert.ok(isFedDecisionQuestion(q("Fed Interest rates: December 2026")));
  // Must NOT match.
  assert.equal(isFedDecisionQuestion(q("How many Fed rate cuts in 2027?")), false);
  assert.equal(isFedDecisionQuestion(q("Will the ECB cut rates in December?")), false);
  assert.equal(isFedDecisionQuestion(q("Who will Trump nominate as Fed Chair?")), false);
  assert.equal(isFedDecisionQuestion(q("Will the Fed cut by March 2027?")), false);
  assert.equal(isFedDecisionQuestion(q("Will Bitcoin hit $150k in December?")), false);
});

test("meeting parsing", () => {
  assert.deepEqual(parseMeeting(q("Fed decision in Dec 2026?"), NOW), { year: 2026, month: 11, day: null });
  assert.deepEqual(
    parseMeeting(q("Fed decision in December?", "at its December 8-9, 2026 meeting the FOMC..."), NOW),
    { year: 2026, month: 11, day: 9 },
  );
  assert.deepEqual(parseMeeting(q("Fed decision in January?"), NOW), { year: 2027, month: 0, day: null });
  assert.equal(parseMeeting(q("Fed decision in December or January?"), NOW), null);
  // A release date in the same month is not the meeting date.
  assert.deepEqual(
    parseMeeting(q("Fed decision in December?", "Data released on December 10, 2026 by the Fed."), NOW),
    { year: 2026, month: 11, day: null },
  );
  // "may" as a verb is not a month.
  assert.equal(parseMeeting(q("The Fed may cut rates"), NOW), null);
});

test("upper bound thresholds", () => {
  const th = parseRateThreshold("Above 3.75%")!;
  assert.deepEqual(th, { op: ">", x: 3.75 });
  const c = moveChances(-10)!; // 60% hold at 4.00, 40% cut to 3.75
  assert.ok(Math.abs(upperBoundChance(th, 4.0, c) - 0.6) < 1e-9);
  assert.equal(parseRateThreshold("Cut 25bps"), null);
});

test("outcome chances: decision outcomes only for the next meeting, levels always", () => {
  const c = moveChances(27)!; // 92% hike 25, 8% hike 50
  const dec = q("Fed decision in Dec 2026?", "", ["Hike 25bps", "Fed maintains rate", "Cut 25bps", "Hike >25bps"]);
  const now = outcomeChances(dec, c, null, true);
  assert.deepEqual(now.map((o) => o.label), ["Hike 25bps", "Fed maintains rate", "Hike >25bps"]);
  assert.ok(Math.abs(now[0].chance - 0.92) < 1e-9);
  assert.equal(now[1].chance, 0);
  // A later meeting: the gap includes earlier meetings, so no decision chances.
  assert.deepEqual(outcomeChances(dec, c, null, false), []);
  // Upper-bound level questions still get chances.
  const lvl = q("Fed rate after Jan 2027 meeting?", "upper bound of the target range", ["Above 4.00%", "Above 4.25%"]);
  const lv = outcomeChances(lvl, c, 4.0, false);
  assert.equal(lv[0].chance, 1);
  assert.ok(Math.abs(lv[1].chance - 0.08) < 1e-9);
  assert.ok(lv[0].viaUpperBound);
  // Yes/no title.
  const yn = q("Will the Fed hike rates in December 2026?");
  assert.deepEqual(outcomeChances(yn, c, null, true), [{ label: "Yes", chance: 1, viaUpperBound: false }]);
});

test("Polymarket-style outcomes get chances that add up", () => {
  const poly = q("Fed decision in December?", "", ["50+ bps decrease", "25 bps decrease", "No change", "25+ bps increase"]);
  const oc = outcomeChances(poly, moveChances(27)!, null, true);
  assert.deepEqual(oc.map((o) => [o.label, Math.round(o.chance * 100)]), [["No change", 0], ["25+ bps increase", 100]]);
});

test("more non-matching titles", () => {
  for (const t of [
    "Will FedEx stock close higher in December?",
    "Will the Bank of England cut rates in December?",
    "Will mortgage rates fall below 6% in December?",
    "Will Powell say 'recession' at the December press conference?",
    "Will the Fed cut rates at least twice in 2027?",
  ]) assert.ok(!isFedDecisionQuestion(q(t)) || parseMeeting(q(t), NOW) === null, t);
});

test("reader returns [] for a non-matching question without fetching", async () => {
  const reads = await readFedFutures(q("Will it snow in Denver on Christmas?"), NOW);
  assert.deepEqual(reads, []);
});

// Audit 2026-12-01: faults found and fixed.

test("meeting dates written with ordinals or 'to' are read", () => {
  assert.deepEqual(parseMeeting(q("Fed decision in Dec 2026?", "the FOMC meeting concluding on December 9th, 2026."), NOW), { year: 2026, month: 11, day: 9 });
  assert.deepEqual(parseMeeting(q("Fed decision in December?", "the Fed's December 2026 meeting, currently scheduled for December 8 to 9, 2026"), NOW), { year: 2026, month: 11, day: 9 });
  assert.deepEqual(parseMeeting(q("Fed decision in December?", "the FOMC meeting on Dec. 8th-9th, 2026"), NOW), { year: 2026, month: 11, day: 9 });
});

async function withFeeds<T>(fn: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  // Live figures of 2026-12-01: EFFR 3.89 (range 3.75-4.00), December contract 95.923, January contract 95.82.
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    const body = u.includes("newyorkfed") ? EFFR : u.includes("ZQZ26") ? YAHOO.replace("95.92", "95.923") : u.includes("ZQF27") ? YAHOO.replace("ZQZ26", "ZQF27").replace("95.92", "95.82") : "{}";
    return new Response(body, { status: 200 });
  }) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = real;
  }
}

test("no chance when the decision date cannot be found (the 84-where-95-was-right fault)", async () => {
  const outcomes = ["Hike 25bps", "Hike >25bps", "Hold"];
  const dated = await withFeeds(() => readFedFutures(q("Fed decision in Dec 2026?", "following the FOMC meeting scheduled for Dec 8-9, 2026", outcomes), NOW));
  const hike = dated.find((r) => r.chanceFor === "Hike 25bps")!;
  // (95.923 -> 4.077 average; 9 days at 3.89, 22 after -> 4.1535; +26.35 bp -> 94.6% for 25, 5.4% for 50.)
  assert.ok(Math.abs(hike.chance! - 0.946) < 0.002, String(hike.chance));
  // With no date in the rules, the Fed's published calendar supplies it (December 2026: the 9th), so the same
  // decision-date arithmetic applies and the answer is the dated one, never the 84 the old fallback gave.
  for (const rules of ["", "If the Federal Reserve hikes at its December 2026 meeting, resolves Yes."]) {
    const reads = await withFeeds(() => readFedFutures(q("Fed decision in Dec 2026?", rules, outcomes), NOW));
    const again = reads.find((r) => r.chanceFor === "Hike 25bps")!;
    assert.ok(Math.abs(again.chance! - 0.946) < 0.002, String(again.chance));
    assert.match(again.method ?? "", /before the decision/);
    assert.ok(reads.some((r) => /published meeting calendar/.test(r.detail)));
    assert.ok(reads.every((r) => !/84%/.test(r.detail)));
  }
  // A month with no meeting on the calendar still gets no chance.
  const none = await withFeeds(() => readFedFutures(q("Fed decision in Nov 2026?", "", outcomes), NOW));
  assert.ok(none.every((r) => r.chance === undefined));
});
