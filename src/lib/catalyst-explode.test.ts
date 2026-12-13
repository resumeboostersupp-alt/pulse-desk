// The "explode next" score (src/lib/catalyst-explode.ts, register 2026-12-13-catalysts4-explode-next-forward): its
// factors, ranking, words and grading. Synthetic inputs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeMove, rankExplode, RULE, scoreExplode, volOf, whyWords, wrongWords, type ExplodeInput } from "./catalyst-explode.ts";
import { catalystStudy } from "./catalyst-study-results.ts";

const flat = (n: number, step = 0.01) => Array.from({ length: n }, (_, i) => 10 * Math.exp(step * Math.sin(i * 1.7)));
const input = (o: Partial<ExplodeInput> = {}): ExplodeInput => ({ symbol: "ABC", reportDate: "2026-12-16", timing: "b", sessionsAway: 2, close: 5, typical: null, pastReports: 0, daysToCover: null, closes: [], ...o });

test("base rate comes from the event study's price bucket; nothing else lit leaves the score at the base", () => {
  const r = scoreExplode(input());
  const cell = catalystStudy.cells.find((c) => c.type === "any" && c.bucketKind === "price" && c.bucket === "under $10")!;
  assert.equal(r.bucket, "under $10");
  assert.equal(r.base, cell.figures.share25);
  assert.equal(r.score, cell.figures.share25);
  assert.equal(scoreExplode(input({ close: 50 })).bucket, "$10+");
  assert.equal(scoreExplode(input({ close: null })).score, null, "no price, no score");
});

test("own past reports scale the score, clipped to 0.5-3, and need 4 reports", () => {
  const cell = catalystStudy.cells.find((c) => c.type === "any" && c.bucket === "under $10")!;
  const med = cell.figures.medianAbs!;
  const twice = scoreExplode(input({ typical: med * 2, pastReports: 6 }));
  assert.ok(Math.abs(twice.score! - cell.figures.share25! * 2) < 1e-12);
  assert.equal(scoreExplode(input({ typical: med * 10, pastReports: 6 })).factors.find((f) => f.key === "own")!.value, 3);
  assert.equal(scoreExplode(input({ typical: med * 0.1, pastReports: 6 })).factors.find((f) => f.key === "own")!.value, 0.5);
  assert.equal(scoreExplode(input({ typical: med * 2, pastReports: 3 })).factors.find((f) => f.key === "own")!.value, 1);
});

test("squeeze fuel at 5 days to cover; a quiet 20 sessions against 120 counts as coiled", () => {
  assert.equal(scoreExplode(input({ daysToCover: 4.9 })).factors.find((f) => f.key === "squeeze")!.lit, false);
  assert.equal(scoreExplode(input({ daysToCover: 5 })).factors.find((f) => f.key === "squeeze")!.value, RULE.squeeze);
  const loudThenQuiet = [...flat(101, 0.05), ...flat(20, 0.005)];
  const coiled = scoreExplode(input({ closes: loudThenQuiet }));
  assert.equal(coiled.factors.find((f) => f.key === "contraction")!.lit, true);
  assert.equal(scoreExplode(input({ closes: flat(121, 0.02) })).factors.find((f) => f.key === "contraction")!.lit, false);
  assert.equal(scoreExplode(input({ closes: flat(100) })).factors.find((f) => f.key === "contraction")!.lit, false, "too few closes");
  assert.equal(volOf([1, 2], 2), null);
});

test("ranking marks the top fifth and puts unscored rows last; the words name lit factors and what could be wrong", () => {
  const rows = rankExplode(["A", "B", "C", "D", "E", "F"].map((s, i) => scoreExplode(input({ symbol: s, daysToCover: i === 4 ? 9 : null, close: s === "F" ? null : 5 }))));
  assert.equal(rows[0].symbol, "E");
  assert.equal(rows[0].topFifth, true);
  assert.equal(rows.filter((r) => r.topFifth).length, 1);
  assert.equal(rows[rows.length - 1].symbol, "F");
  assert.equal(rows[rows.length - 1].rank, undefined);
  assert.match(whyWords(rows[0]), /days of volume to cover/);
  assert.match(whyWords(rows[1]), /nothing else lit/);
  const w = wrongWords(scoreExplode(input({ dilution: { form: "424B5", date: "2026-11-02" }, timing: "-" })));
  assert.ok(w.some((x) => /Dilution overhang: a 424B5/.test(x)));
  assert.ok(w.some((x) => /not stated/.test(x)));
  assert.ok(w.some((x) => /Most reports do not move 25%/.test(x)));
});

test("grading: the two-session move either way", () => {
  assert.deepEqual(gradeMove(10, 13), { move: Math.log(1.3), big: true, mid: true });
  assert.equal(gradeMove(10, 8.5)!.big, false);
  assert.equal(gradeMove(10, 8.5)!.mid, true);
  assert.equal(gradeMove(null, 3), null);
});
