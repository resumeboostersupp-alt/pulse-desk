// algo27 (register 2026-12-30-algo27-prices-during-games, rule 6): the verdict stands on every row; the reading without late
// games' rows is made beside it, only once judged, and no later row takes a left-out one's place. Made-up rows only.
import test from "node:test";
import assert from "node:assert/strict";
import { isLateRow, rowStart } from "../game-start.ts";
import { reasonRecords, type BestPickDetail, type BestRecordRow } from "../best-bets-record.ts";
import { gradeViewMarks, type GradeMark } from "../bet-outside/view-grade.ts";
import { verdictRecord, type GradedVerdict } from "../bet-verdict.ts";

test("a row's start: its worst game decides; a bet that is no game has none", () => {
  const lines = new Map([["polymarket|501", "2026-12-08T10:00:00Z"]]);
  const at = Date.parse("2026-12-08T09:00:00Z");
  const game = { venue: "kalshi", id: "KXNBAGAME-26DEC08LALBOS-LAL" };
  assert.equal(rowStart([{ venue: "kalshi", id: "KXCPI-26DEC-T0.3" }, { venue: "polymarket", id: "9" }], at, lines), null);
  assert.equal(rowStart([{ venue: "polymarket", id: "501" }], at, lines), "ahead", "a line stored an hour later shows the start was still to come");
  assert.equal(rowStart([{ venue: "polymarket", id: "501" }, game], Date.parse("2026-12-09T06:00:00Z"), lines), "unknown");
  assert.equal(rowStart([game], Date.parse("2026-12-09T06:00:00Z"), lines), "started");
  assert.deepEqual([null, undefined, "ahead", "inside", "started", "unknown"].map((s) => isLateRow(s as never)), [false, false, false, true, true, true]);
});

const best = (n: number, o: Partial<BestRecordRow>, hit = true): BestRecordRow => ({
  subject: `s${n}`, slot: "2026-12-20", first: true, graded: true, void: false, gradedOn: "2027-01-05",
  detail: { v: 1, testId: "t", reason: "lock-in", lean: false, rank: 1, name: "n", legs: [], cost: 0.97, implied: null, other: null, gradable: true, stale: false, closesAt: "2027-01-04T00:00:00Z", sentence: "" } as BestPickDetail,
  outcome: { hit, result: hit ? 0.03 : -0.97, paid: hit ? 1 : 0 }, ...o,
});

test("best bets: until the judge's day the count alone; then the same reading without them, beside an unchanged verdict", () => {
  const rows = [...Array.from({ length: 40 }, (_, i) => best(i, {})), ...Array.from({ length: 10 }, (_, i) => best(100 + i, { start: "started" }, false)), best(200, { start: "ahead" }), best(100, { first: false, slot: "2026-12-21", start: "ahead" })];
  const plain = rows.map(({ start: _s, ...r }) => r);
  const of = (xs: BestRecordRow[], day: string) => reasonRecords(xs, day).find((r) => r.type === "lock-in")!;
  const open = of(rows, "2027-01-10");
  assert.deepEqual(open.late, { first: 10, without: null });
  assert.match(open.line, /10 of the first listings are on games and not shown to be written over an hour before the start\.$/);
  const done = of(rows, "2027-06-30"), asWas = of(plain, "2027-06-30");
  assert.deepEqual([done.state, done.graded, done.mean], [asWas.state, asWas.graded, asWas.mean], "the verdict is on every row");
  assert.equal(done.state, "no edge");
  assert.deepEqual([done.late!.without!.state, done.late!.without!.graded], ["passed", 41], "a later listing of a left-out bet is not counted in its place");
  assert.match(done.line, /which decides nothing: it passes/);
  assert.equal(asWas.late, undefined);
  assert.equal(asWas.line.includes("over an hour before"), false);
});

test("the outside view: a late game's mark goes out after it was picked", () => {
  const mark = (day: string, start: GradeMark["start"], eventId = "e"): GradeMark => ({ venue: "kalshi", eventId, day, version: 1, subject: "Sports", outcomeId: "o", price: 0.5, bid: 0.49, ask: 0.51, feeRate: null, chance: 0.6, n: 1, weight: 1, gap: 0.1, verdict: "higher", sources: [], start });
  const marks = [mark("2026-12-20", "started"), mark("2026-12-21", "ahead"), mark("2026-12-20", null, "f")];
  const results = new Map([["kalshi|o", { yes: true, at: "2026-12-25T00:00:00Z" }]]);
  const o = { version: 1, marksBy: "2027-06-15", settledBy: "2027-06-29" };
  assert.deepEqual(gradeViewMarks(marks, results, o).cells.map((c) => c.n), [2, 2, 2]);
  assert.deepEqual(gradeViewMarks(marks, results, { ...o, withoutLateGames: true }).cells.map((c) => c.n), [1, 1, 1]);
});

test("the boards' BUYs: the second reading appears only on the judge's day and changes no cell", () => {
  const day = (i: number) => new Date(Date.UTC(2027, 0, 1 + (i % 40))).toISOString();
  const row = (i: number, o: Partial<GradedVerdict>): GradedVerdict => ({ kind: "history", result: i % 3 ? 0.3 : -0.4, placebo: i % 3 ? -0.3 : 0.4, edge: 0.03, closeDay: day(i).slice(0, 10), closesAt: day(i), venue: "kalshi", price: 0.5, won: !!(i % 3), ...o });
  const rows = [...Array.from({ length: 200 }, (_, i) => row(i, {})), ...Array.from({ length: 50 }, (_, i) => row(i, { result: -0.5, start: "unknown" }))];
  const plain = rows.map(({ start: _s, ...r }) => r);
  const before = Date.parse("2027-05-01T00:00:00Z"), due = Date.parse("2027-06-30T12:00:00Z");
  assert.equal(verdictRecord(rows, before).withoutLateGames, undefined);
  assert.equal(verdictRecord(rows, before).line, verdictRecord(plain, before).line);
  const r = verdictRecord(rows, due);
  assert.deepEqual(r.cells, verdictRecord(plain, due).cells);
  assert.deepEqual([r.withoutLateGames!.rowsLeftOut.history, r.withoutLateGames!.cells.history.graded, r.cells.history.graded], [50, 200, 250]);
  assert.match(r.line, /which decides nothing: history at this price .*\(200 graded, 50 left out\)\.$/);
});
