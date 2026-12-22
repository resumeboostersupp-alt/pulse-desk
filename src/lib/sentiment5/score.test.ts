// sentiment5 score front door: the as-of is the newest counted story's publish time, the stale guard per class, and
// the evidence line. node --experimental-strip-types --test src/lib/sentiment5/score.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { SCORE5, ageWords, classOfAsset, evidence, freshness, testLine } from "./score.ts";
import { S3_RULE, S3_TESTS } from "../sentiment3-day.ts";

const NOW = Date.UTC(2031, 5, 1, 12, 0, 0);
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

test("the as-of is the newest counted story's publish time; stale past the class's limit or undated", () => {
  assert.deepEqual(freshness("stock", ago(6), NOW), { newestAt: ago(6), ageHours: 6, stale: false, limitHours: 168 });
  assert.equal(freshness("stock", ago(169), NOW).stale, true);
  assert.equal(freshness("coin", ago(73), NOW).stale, true);
  assert.equal(freshness("coin", ago(71), NOW).stale, false);
  assert.equal(freshness("bet", null, NOW).stale, true);
  assert.equal(freshness("commodity", "not a date", NOW).ageHours, null);
  // A story dated after `now` (a clock skew) is never a negative age.
  assert.equal(freshness("stock", ago(-2), NOW).ageHours, 0);
});

test("the evidence line says n, outlets, the as-of, staleness and the tested status with its dates", () => {
  const e = evidence("stock", { n: 10, sources: 5, newestAt: ago(6) }, NOW);
  assert.match(e.line, /^10 counted stories from 5 outlets\. As of .* UTC, the newest counted story \(published 6 hours ago\)\. Not tested yet: a forward record since Dec 14, 2026 \(2026-12-12-sentiment3-media-score-forward\); first grades from Dec 21, 2026, judged Jun 30, 2027\.$/);
  const s = evidence("stock", { n: 19, sources: 4, newestAt: ago(285) }, NOW);
  assert.equal(s.fresh.stale, true);
  assert.match(s.line, /Stale: the newest counted story was published 12 days ago .* past the 7-day limit for this kind of asset/);
  assert.match(evidence("bet", { n: 1, sources: 1, newestAt: ago(2), graded: 40 }, NOW).line, /^1 counted story from 1 outlet\..*2026-12-14-sentiment4-bet-leadlag\); 40 records graded so far; first grades from Dec 16, 2026/);
});

test("the dates the line states are the registered ones", () => {
  const m = SCORE5.classes.stock;
  assert.equal(m.test, S3_TESTS.media);
  assert.equal(m.firstRecord, S3_RULE.firstDay);
  assert.equal(m.judgeOn, S3_RULE.judgeOn);
  assert.equal(SCORE5.classes.bet.judgeOn, "2027-06-30");
  assert.match(testLine("coin"), /Not tested yet/);
});

test("classes and age words", () => {
  assert.equal(classOfAsset("crypto"), "coin");
  assert.equal(classOfAsset("fx"), "currency");
  assert.equal(classOfAsset("futures", "commodity"), "commodity");
  assert.equal(classOfAsset("equity", "equity", true), "fund");
  assert.equal(classOfAsset("equity"), "stock");
  assert.deepEqual([ageWords(0.2), ageWords(1), ageWords(30), ageWords(72)], ["under an hour", "1 hour", "30 hours", "3 days"]);
});

test("a market view's evidence: n and outlets from the view, as of its newest counted story at the view's own time", async () => {
  const { viewEvidence } = await import("./score.ts");
  const view = { kind: "equity" as const, cls: "equity", at: new Date(NOW).toISOString(), media: { counts: { independent: 3 }, score: { outlets: 2 }, all: [{ at: ago(1), counted: false }, { at: ago(5), counted: true }, { at: ago(9), counted: true }] } };
  // An older stored view without newestCounted falls back to its listed counted stories.
  assert.equal(viewEvidence(view).fresh.ageHours, 5);
  assert.equal(viewEvidence({ ...view, media: { ...view.media, newestCounted: ago(200) } }).fresh.stale, true);
  assert.equal(viewEvidence({ ...view, kind: "crypto", media: { ...view.media, newestCounted: ago(80) } }).cls, "coin");
});

test("a bet mood's evidence: none when its stories are not on the card; else as of the newest one", async () => {
  const { moodEvidence } = await import("./score.ts");
  assert.equal(moodEvidence({ n: 4, at: ago(0), evidence: [] }, NOW), null);
  const e = moodEvidence({ n: 4, at: ago(0), evidence: [{ at: ago(30), outlet: "A" }, { at: ago(3), outlet: "B" }, { at: ago(50), outlet: "A" }] }, NOW)!;
  assert.equal(e.fresh.ageHours, 3);
  assert.equal(e.sources, 2);
  assert.equal(moodEvidence({ n: 1, at: ago(0), evidence: [{ at: ago(200), outlet: "A" }] }, NOW)!.fresh.stale, true);
});

test("sentiment6: an undated counted story never sets the as-of; the line says how many were left out", async () => {
  const { viewEvidence } = await import("./score.ts");
  // The undated story was first seen 1 hour ago; the newest dated one is 9 hours old: the as-of is 9 hours.
  const view = { kind: "futures" as const, cls: "commodity", at: new Date(NOW).toISOString(), media: { counts: { independent: 3, undated: 1 }, score: { outlets: 3 }, all: [{ at: ago(1), counted: true, undated: true }, { at: ago(9), counted: true }, { at: ago(20), counted: true }] } };
  const e = viewEvidence(view);
  assert.equal(e.fresh.ageHours, 9);
  assert.equal(e.undated, 1);
  assert.equal(e.undatedNote, "1 counted story has no publish time and is left out of the as-of.");
  assert.match(e.line, /\(published 9 hours ago\)\. 1 counted story has no publish time and is left out of the as-of\. Not tested yet/);
  // All undated: no as-of at all, so the score is stale and no lean is worded.
  const all = evidence("commodity", { n: 2, sources: 2, newestAt: null, undated: 2 }, NOW);
  assert.equal(all.fresh.stale, true);
  assert.equal(all.undatedNote, "2 counted stories have no publish time and are left out of the as-of.");
  assert.equal(evidence("stock", { n: 3, sources: 2, newestAt: ago(2) }, NOW).undatedNote, "");
});
