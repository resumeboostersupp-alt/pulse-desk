// The forward record of "Best bets right now" (best-bets-record.ts) on made-up rows: what is written, how a row is
// graded for each reason, what each reason's record says, and the registered bars. No database, no network.
//   node --experimental-strip-types --test src/lib/best-bets-record.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gradedByJudgeDay, BEST_BARS, BEST_FAMILY, BEST_JUDGE_ON, BEST_RECORD_FROM, BEST_TESTS, BEST_TOP_N, badgeOf, bestPickRows, bestSnapshotDue, gradeBestPick, judgeReason, legsToGrade, reasonRecords, type BestPickDetail, type BestRecordRow } from "./best-bets-record.ts";
import { BEST_BETS_RULE, buildBestBets, type BestBetsInput, type Fact, type ReasonType } from "./best-bets.ts";

const NOW = Date.UTC(2027, 0, 12, 15, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86400_000;
const fact = (venue: "kalshi" | "polymarket", id: string, o: Partial<Fact> = {}): Fact => ({ venue, id, eventId: `EV-${venue}`, event: "TIME's Person of the Year for 2027", outcome: "Sam Altman", exclusive: true, price: 0.5, bid: 0.49, ask: 0.51, bidSize: 400, askSize: 250, feeRate: venue === "polymarket" ? 0 : null, settles: "TIME", rule: "", closesAt: iso(NOW + 60 * DAY), seenAt: iso(NOW - 5 * 60_000), url: "", changeDay: 0, dollarsDay: 5000, ...o });
const input = (o: Partial<BestBetsInput>): BestBetsInput => {
  const facts = new Map<string, Fact>(o.facts ?? []);
  for (const p of o.pairs ?? []) {
    facts.set(`kalshi|${p.kalshi.id}`, p.kalshi);
    facts.set(`polymarket|${p.polymarket.id}`, p.polymarket);
  }
  return { pairs: [], flags: [], outside: [], moved: [], media: new Map(), locks: [], paths: new Map(), ...o, facts };
};

test("the snapshot is due once a day, from the start day, at or after 14:00 UTC", () => {
  assert.equal(bestSnapshotDue(Date.parse("2026-12-12T20:00:00Z"), null), null, "before the registered start day");
  assert.equal(bestSnapshotDue(Date.parse("2026-12-13T13:59:00Z"), null), null);
  assert.equal(bestSnapshotDue(Date.parse("2026-12-13T14:00:00Z"), null), "2026-12-13");
  assert.equal(bestSnapshotDue(Date.parse("2026-12-13T18:00:00Z"), "2026-12-13"), null);
  assert.equal(bestSnapshotDue(Date.parse("2026-12-14T15:00:00Z"), "2026-12-13"), "2026-12-14");
  assert.ok(BEST_RECORD_FROM > "2026-12-12", "no row is written on or before the day the tests were registered");
});

test("the rows written are the list's top rows as shown: reason, legs with cost after fees, and the other listing of a saving", () => {
  // Yes on Kalshi 40c + No on Polymarket 50c: a lock-in; Yes is also cheaper on Kalshi: a saving.
  const pair = { key: "time | altman", kalshi: fact("kalshi", "K1", { bid: 0.38, ask: 0.4 }), polymarket: fact("polymarket", "P1", { bid: 0.5, ask: 0.52 }) };
  const part = buildBestBets(input({ pairs: [pair] }), NOW);
  const rows = bestPickRows(part, "2027-01-12", NOW);
  assert.equal(rows.length, part.rows.length);
  assert.ok(rows.length <= BEST_TOP_N);
  const lock = rows[0];
  assert.equal(lock.subject, "best:lock-in:kalshi:K1:yes+polymarket:P1:no");
  assert.equal(lock.slot, "2027-01-12");
  assert.equal(lock.detail.testId, BEST_TESTS["lock-in"]);
  assert.equal(lock.detail.legs.length, 2);
  assert.ok(Math.abs(lock.detail.cost - (lock.detail.legs[0].cost + lock.detail.legs[1].cost)) < 1e-9);
  assert.equal(lock.detail.gradable, true);
  assert.deepEqual(legsToGrade(lock.detail), [{ venue: "kalshi", id: "K1" }, { venue: "polymarket", id: "P1" }]);
  assert.ok(lock.detail.legs.every((l) => Number.isFinite(Date.parse(l.quoteAt ?? ""))), "algo28: when each price was read is kept");
  const save = rows.find((r) => r.detail.reason === "price-saving");
  assert.ok(save);
  assert.ok(Number.isFinite(Date.parse(save.detail.other?.quoteAt ?? "")));
  assert.equal(save.detail.other?.venue === save.detail.legs[0].venue, false);
  assert.equal(legsToGrade(save.detail).length, 2, "a saving needs both listings' results");
  // A kept set on one exchange has no single listing: written, never gradable.
  const set = bestPickRows(buildBestBets(input({ locks: [{ kind: "threshold", venue: "kalshi", title: "Cut by March or June", legs: [{ event: "A", url: "" }, { event: "B", url: "" }], labels: ["Yes", "No"], profit: 0.04, outlay: 0.96, checkedAt: iso(NOW), url: "" }] }), NOW), "2027-01-12", NOW);
  assert.equal(set[0].detail.gradable, false);
  assert.match(set[0].subject, /^best:lock-in:set:/);
  // dataaudit2 W7 (debug2 B5): the quoted column is a one-share price; a set's dollars are not written into it.
  assert.equal(set[0].quoted, null, "a kept set's outlay stays in detail.cost, never in the price column");
  for (const r of rows) if (r.quoted != null) assert.ok(r.quoted > 0 && r.quoted < 1, `${r.subject}: quoted ${r.quoted} is a price`);
});

const detail = (reason: ReasonType, o: Partial<BestPickDetail> = {}): BestPickDetail => ({ v: 1, testId: BEST_TESTS[reason], reason, lean: false, rank: 1, name: "Q: X", legs: [{ venue: "kalshi", id: "K1", side: "yes", price: 0.4, fee: 0.02, cost: 0.42 }], cost: 0.42, implied: null, other: null, gradable: true, stale: false, closesAt: "2027-02-01T00:00:00.000Z", sentence: "", ...o });
const res = (m: Record<string, boolean | null>) => (venue: string, id: string) => m[`${venue}|${id}`];

test("grading a lean-type row: the listed side won or lost, less its cost; the Brier score where a chance is implied", () => {
  const d = detail("outside-view", { implied: 0.6 });
  const won = gradeBestPick(d, res({ "kalshi|K1": true }), false);
  assert.equal(won.state, "graded");
  if (won.state !== "graded") return;
  assert.equal(won.outcome.hit, true);
  assert.ok(Math.abs(won.outcome.result - 0.58) < 1e-9);
  assert.ok(Math.abs((won.outcome.brier as number) - 0.16) < 1e-9);
  assert.ok(Math.abs((won.outcome.brierPrice as number) - 0.36) < 1e-9);
  const lost = gradeBestPick(detail("divergence", { legs: [{ venue: "kalshi", id: "K1", side: "no", price: 0.4, fee: 0.02, cost: 0.42 }] }), res({ "kalshi|K1": true }), false);
  assert.ok(lost.state === "graded" && lost.outcome.hit === false && Math.abs(lost.outcome.result + 0.42) < 1e-9 && lost.outcome.brier == null);
  assert.deepEqual(gradeBestPick(d, res({}), false), { state: "wait" });
  assert.deepEqual(gradeBestPick(d, res({}), true), { state: "void", reason: "no result stored 30 days after the close" });
  assert.equal(gradeBestPick(d, res({ "kalshi|K1": null }), true).state, "void");
});

test("grading a lock-in: the pair paid $1 (held), $0 (the listings settled differently) or $2", () => {
  const d = detail("lock-in", { legs: [{ venue: "kalshi", id: "K1", side: "yes", price: 0.4, fee: 0.02, cost: 0.42 }, { venue: "polymarket", id: "P1", side: "no", price: 0.5, fee: 0, cost: 0.5 }], cost: 0.92 });
  const held = gradeBestPick(d, res({ "kalshi|K1": true, "polymarket|P1": true }), false);
  assert.ok(held.state === "graded" && held.outcome.hit && held.outcome.paid === 1 && Math.abs(held.outcome.result - 0.08) < 1e-9);
  const split = gradeBestPick(d, res({ "kalshi|K1": false, "polymarket|P1": true }), false);
  assert.ok(split.state === "graded" && !split.outcome.hit && split.outcome.paid === 0 && Math.abs(split.outcome.result + 0.92) < 1e-9);
  const both = gradeBestPick(d, res({ "kalshi|K1": true, "polymarket|P1": false }), false);
  assert.ok(both.state === "graded" && both.outcome.hit && both.outcome.paid === 2);
  assert.deepEqual(gradeBestPick(d, res({ "kalshi|K1": true }), false), { state: "wait" }, "one leg's result is not a grade");
  assert.equal(gradeBestPick(detail("lock-in", { gradable: false }), res({}), false).state, "wait");
  assert.equal(gradeBestPick(detail("lock-in", { gradable: false }), res({}), true).state, "void");
});

test("grading a price saving: a hit is the two listings settling the same way, and the result is then the saving", () => {
  const d = detail("price-saving", { other: { venue: "polymarket", id: "P1", cost: 0.47 } });
  const same = gradeBestPick(d, res({ "kalshi|K1": false, "polymarket|P1": false }), false);
  assert.ok(same.state === "graded" && same.outcome.hit && Math.abs(same.outcome.result - 0.05) < 1e-9);
  const sameWon = gradeBestPick(d, res({ "kalshi|K1": true, "polymarket|P1": true }), false);
  assert.ok(sameWon.state === "graded" && sameWon.outcome.hit && Math.abs(sameWon.outcome.result - 0.05) < 1e-9);
  const differ = gradeBestPick(d, res({ "kalshi|K1": false, "polymarket|P1": true }), false);
  assert.ok(differ.state === "graded" && !differ.outcome.hit && Math.abs(differ.outcome.result - (0 - 0.42 - (1 - 0.47))) < 1e-9);
});

const row = (reason: ReasonType, i: number, o: { hit?: boolean; result?: number; graded?: boolean; void?: boolean; first?: boolean; lean?: boolean; close?: string; brier?: number; brierPrice?: number } = {}): BestRecordRow => ({
  subject: `best:${reason}:k:${i}`,
  slot: "2026-12-20",
  detail: detail(reason, { lean: !!o.lean, closesAt: `${o.close ?? "2027-01-10"}T00:00:00.000Z` }),
  first: o.first ?? true,
  graded: o.graded ?? true,
  void: !!o.void,
  outcome: o.graded === false || o.void ? null : { hit: o.hit ?? true, result: o.result ?? 0.1, paid: 1, brier: o.brier ?? null, brierPrice: o.brierPrice ?? null },
});

test("each reason's record says what rows listed for it have done so far, and nothing is a verdict before the judge date", () => {
  const rows = [
    row("outside-view", 1, { hit: true, result: 0.5, close: "2027-01-10", brier: 0.1, brierPrice: 0.2 }),
    row("outside-view", 2, { hit: false, result: -0.4, close: "2027-01-11", brier: 0.3, brierPrice: 0.2 }),
    row("outside-view", 3, { graded: false }),
    row("outside-view", 4, { void: true }),
    row("outside-view", 1, { first: false, hit: true, result: 0.5 }),
    row("model-flag", 5, { lean: true, hit: true, result: 0.2 }),
  ];
  const recs = reasonRecords(rows, "2027-01-15");
  assert.deepEqual(recs.map((r) => r.type), [...BEST_BETS_RULE.order]);
  const ov = recs.find((r) => r.type === "outside-view")!;
  assert.deepEqual([ov.written, ov.first, ov.graded, ov.voided, ov.hits], [5, 4, 2, 1, 1]);
  assert.equal(ov.state, "collecting");
  assert.ok(Math.abs((ov.mean as number) - 0.05) < 1e-9);
  assert.match(ov.line, /^Bets listed for this reason have so far: 4 written down \(first listings; 5 with repeats\), 2 settled, 1 voided: 1 won \(50%\), \+5\.0¢ a share after fees \(± .*¢ standard error over 2 close dates\)\. Brier score of the implied chance 0\.200 against 0\.200 for the price paid, on 2 \(lower is better\)\. Judged once on 2027-06-30; until then this is a description, not a verdict\.$/);
  const lock = recs.find((r) => r.type === "lock-in")!;
  assert.match(lock.line, /^No row listed for this reason \(lock-in\) has been written down yet; the daily record starts 2026-12-13\./);
  // A model lean is kept apart from the flags' record.
  const model = recs.find((r) => r.type === "model-flag")!;
  assert.equal(model.first, 0);
  assert.deepEqual(model.leans, { first: 1, graded: 1, hits: 1, mean: 0.2 });
  assert.match(model.line, /Model leans, kept apart: 1 written, 1 settled, 1 won, \+20\.0¢ a share\./);
  assert.equal(badgeOf(ov.state), "Untested");
  assert.equal(reasonRecords([row("divergence", 1, { graded: false })], "2027-01-15").find((r) => r.type === "divergence")!.line.includes("none settled yet"), true);
});

test("the registered bars: arithmetic reasons on a Wilson lower bound, forecast reasons on 2 grouped standard errors overall and in each half", () => {
  const many = <T,>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
  const date = (i: number) => `2027-${String(1 + Math.floor((i % 80) / 28)).padStart(2, "0")}-${String(1 + ((i % 80) % 28)).padStart(2, "0")}`;
  assert.equal(judgeReason("lock-in", many(BEST_BARS.arithmetic.minGraded - 1, (i) => ({ v: 0.05, q: date(i), hit: true }))).state, "too few");
  assert.equal(judgeReason("lock-in", many(60, (i) => ({ v: 0.05, q: date(i), hit: true }))).state, "passed");
  assert.equal(judgeReason("price-saving", many(60, (i) => ({ v: i % 5 ? 0.05 : -0.9, q: date(i), hit: i % 5 !== 0 }))).state, "no edge");
  assert.equal(judgeReason("outside-view", many(199, (i) => ({ v: 0.1, q: date(i), hit: true }))).state, "too few");
  const good = many(400, (i) => ({ v: 0.1 + (i % 2 ? 0.05 : -0.05), q: date(i), hit: true }));
  assert.equal(judgeReason("outside-view", good).state, "passed");
  const noise = many(400, (i) => ({ v: i % 2 ? 0.5 : -0.5, q: date(i), hit: i % 2 === 1 }));
  assert.equal(judgeReason("model-flag", noise).state, "no edge");
  // On the judge date the verdict is read, and a pass becomes the badge.
  const rows = many(60, (i) => row("lock-in", i, { hit: true, result: 0.05, close: date(i) }));
  assert.equal(reasonRecords(rows, "2027-06-29").find((r) => r.type === "lock-in")!.state, "collecting");
  const judged = reasonRecords(rows, BEST_JUDGE_ON).find((r) => r.type === "lock-in")!;
  assert.equal(judged.state, "passed");
  assert.equal(badgeOf(judged.state), "Passed");
  assert.match(judged.line, /Its registered test passed on 2027-06-30\.$/);
  assert.equal(reasonRecords(rows, BEST_JUDGE_ON).find((r) => r.type === "divergence")!.state, "too few");
});

test("every reason's test is in the register, registered before the record's first day, with the bars the code uses", () => {
  const reg = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, string>> }).entries;
  for (const t of BEST_BETS_RULE.order) {
    const e = reg.find((x) => x.id === BEST_TESTS[t]);
    assert.ok(e, `${BEST_TESTS[t]} is not registered`);
    assert.equal(e.family, BEST_FAMILY);
    assert.ok(e.registered < BEST_RECORD_FROM);
    assert.ok(e.passRule.includes(BEST_JUDGE_ON));
    assert.ok(e.data.includes(BEST_RECORD_FROM) && e.data.includes(`top ${BEST_TOP_N} rows`));
  }
  const lock = reg.find((x) => x.id === BEST_TESTS["lock-in"])!;
  assert.ok(lock.passRule.includes(`at least ${BEST_BARS.arithmetic.minGraded} graded`) && lock.passRule.includes("0.90"));
  const ov = reg.find((x) => x.id === BEST_TESTS["outside-view"])!;
  assert.ok(ov.passRule.includes(`at least ${BEST_BARS.forecast.minGraded} graded first rows`) && ov.passRule.includes(`at least ${BEST_BARS.forecast.minDatesPerHalf} close dates in each half`) && ov.passRule.includes("2 cluster-robust standard errors"));
});

// dataaudit9 stage B (O6): "first rows whose bets closed by 2027-06-15 and were graded by the judge date".
test("rows graded after the judge date do not join the verdict", () => {
  const date = (i: number) => `2027-${String(1 + Math.floor((i % 80) / 28)).padStart(2, "0")}-${String(1 + ((i % 80) % 28)).padStart(2, "0")}`;
  const onTime = Array.from({ length: 60 }, (_, i) => ({ ...row("lock-in", i, { hit: true, result: 0.05, close: date(i) }), gradedOn: "2027-06-20" }));
  // 200 losers that closed by 2027-06-15 but were graded on 2027-07-20 (results can arrive up to 30 days late).
  const late = Array.from({ length: 200 }, (_, i) => ({ ...row("lock-in", 1000 + i, { hit: false, result: -0.9, close: "2027-06-14" }), gradedOn: "2027-07-20" }));
  const verdict = reasonRecords([...onTime, ...late], "2027-08-01").find((r) => r.type === "lock-in")!;
  assert.equal(verdict.state, "passed");
  // The same late rows graded on time do count.
  const inTime = late.map((r) => ({ ...r, gradedOn: "2027-06-29" }));
  assert.equal(reasonRecords([...onTime, ...inTime], "2027-08-01").find((r) => r.type === "lock-in")!.state, "no edge");
  assert.equal(gradedByJudgeDay({ graded: true, gradedOn: BEST_JUDGE_ON }), true);
  assert.equal(gradedByJudgeDay({ graded: true, gradedOn: "2027-07-01" }), false);
  assert.equal(gradedByJudgeDay({ graded: false, gradedOn: null }), false);
});
