// tests1: a "passed" word or chip stands only beside what that test judged, an open bets test shows counts and no result,
// and Best buys and Opportunities say which list their record keeps.
//   node --experimental-strip-types --test src/lib/tests1-carry.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countWords, openState, picksTrust, verdictRecord } from "./bet-verdict.ts";
import { PRESETS, upDownTrust, type Trust } from "./screen-all.ts";
import { mixedWord } from "./rating-words.ts";
import { LIFT_LINE, RECORDED_LIST, TIER_TEXT, noPassedRuleNote } from "./screener-best.ts";

const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("Screen everything: no pass of a size or a beat-other-stocks test turns the up-or-down chip", () => {
  for (const trust of ["passed", "part", "size-only"] as Trust[])
    for (const preset of PRESETS) assert.equal(upDownTrust([{ preset, trust }]), "untested", `${preset.id} ${trust}`);
  assert.equal(upDownTrust([{ preset: PRESETS[0], trust: "failed" }]), "no edge");
  // Planted: a preset whose own test asked up or down does turn it, and only on a full pass.
  const asked = { ...PRESETS[0], upDown: true as const };
  assert.deepEqual([upDownTrust([{ preset: asked, trust: "passed" }]), upDownTrust([{ preset: asked, trust: "part" }]), upDownTrust([])], ["passed", "untested", "untested"]);
  assert.match(src("components/screen-all.tsx"), /trust=\{upDownTrust\(active\)\}/);
});

test("Kalshi and Polymarket: the chip over the whole list needs every picking test there, not any one", () => {
  const t = (...v: string[]) => picksTrust(v.map((verdict) => ({ verdict })));
  assert.deepEqual([t(), t("running"), t("did not pass"), t("did not pass", "running"), t("passed", "did not pass"), t("passed", "running"), t("passed", "passed")], ["untested", "untested", "no edge", "no edge", "untested", "untested", "passed"]);
  assert.match(src("components/bet-board.tsx"), /trust=\{picksTrust\(board\.picks\.tests\)\}/);
  assert.doesNotMatch(src("components/bet-board.tsx"), /board\.own\?\.length \|\|/);
});

test("Signals today: a stock another passed rule names still reads as untested; the BUY shown is not that rule's", () => {
  const s = src("components/signals-today.tsx");
  assert.match(s, /x\.tested && x\.kind !== "equity" \? "Named by a rule whose test passed" : "Not tested yet"/);
  assert.doesNotMatch(s, /\(x\.tested \? "Named/);
});

test("a label over stocks and funds together says both words once they differ, and is unchanged today", () => {
  assert.equal(mixedWord(), "LEANS UP");
  assert.equal(mixedWord({ stock: "passed" }), "BUY or LEANS UP");
  for (const f of ["components/screener-every.tsx", "components/screener-scans.tsx", "lib/nav-badges.ts"]) assert.match(src(f), /mixedWord\(\)/, f);
});

test("Best buys: the lift is said, is not called a test of the BUY, and the recorded list is named; the order is untouched", async () => {
  assert.match(LIFT_LINE, /another rule that passed its own test.*A lift is not a test of the BUY shown\.$/);
  assert.match(TIER_TEXT.a.why, /That test did not judge the BUY shown here/);
  assert.doesNotMatch(TIER_TEXT.a.label, /passed/i);
  assert.doesNotMatch(noPassedRuleNote(0), /rule behind/);
  assert.match(RECORDED_LIST, /older rule's first 10\. This page lists the stricter rule's names/);
  const page = src("components/screener-best.tsx");
  assert.match(page, /data-best-lift="">\{LIFT_LINE\}/);
  assert.match(page, /data-best-recorded="">\{RECORDED_LIST\}/);
  assert.match(src("components/screener-opps.tsx"), /every BUY of the older rule\. This page lists the stricter rule&apos;s names/);
  const { rankBest } = await import("./screener-best.ts");
  const row = (symbol: string, passing: string[]) => ({ symbol, name: symbol, passing, inScan: true, reason: "", day: "2026-12-28", close: 10, dollarVol: 5e6, liquidity: "liquid", verdict: 2 }) as never;
  assert.deepEqual(rankBest([row("AAA", []), row("ZZZ", ["r1"]), row("MMM", ["r1", "r2"])]).map((b) => [b.symbol, b.tier]), [["MMM", "a"], ["ZZZ", "a"], ["AAA", "b"]]);
});

test("an open bets test: counts only in every line it feeds; the result comes with the judgement", () => {
  const rows = Array.from({ length: 300 }, (_, i) => {
    const day = `2027-0${1 + (i % 5)}-${String(1 + (i % 25)).padStart(2, "0")}`;
    return { kind: "history" as const, result: i % 3 ? -0.4 : 0.6, placebo: -0.02, edge: 0.03, closeDay: day, closesAt: `${day}T20:00:00.000Z`, venue: "kalshi", price: 0.4, won: i % 3 === 0 };
  });
  const open = verdictRecord(rows, Date.parse("2027-06-01T00:00:00Z")).line, judged = verdictRecord(rows, Date.parse("2027-07-01T00:00:00Z")).line;
  assert.match(open, /history at this price collecting \(300 graded\)/);
  assert.doesNotMatch(open, /¢/);
  assert.match(judged, /\(300 graded, [+-][\d.]+¢ a share\)/);
  assert.deepEqual([openState(null), openState("collecting"), openState("running"), openState("passed"), openState("did not pass")], [true, true, true, false, false]);
  assert.deepEqual([countWords(null), countWords({ graded: 1234 })], ["none graded yet", "1,234 graded"]);
  assert.match(src("components/bet-wrong.tsx"), /g\.record\.verdict !== "filling in"/);
});
