// The growth card's top line: what it may say before the history is scored, after an untested or failed test, and
// after a pass; the owner's three cards (AMPX, ASLE, Alector); the one-lean headline clause and the range note.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { baseRateWords, capGrowth, closerRead, headlineClause, outlook, rangeNote, verdictWords, type CardQuarter } from "./revgrowth-card.ts";
import { cellKey, type BaseRate, type RevgrowthModel } from "./revgrowth.ts";
import type { GroupReport, RevgrowthResults, Scored, Verdict } from "./revgrowth-score.ts";
import { revgrowthNotRun } from "./revgrowth-not-run.fixture.ts";
import { growthSummary, type Facts } from "./cheap-growth.ts";
import { sortGrowthRows, type SortableRow } from "./growth-row.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
type SnapRow = { symbol: string; quarters: CardQuarter[]; facts: Facts };
function card(symbol: string): SnapRow {
  let found: SnapRow | null = null;
  const walk = (o: unknown) => {
    if (found || !o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(walk);
    const r = o as Record<string, unknown>;
    if (r.symbol === symbol && Array.isArray(r.quarters)) { found = r as unknown as SnapRow; return; }
    Object.values(r).forEach(walk);
  };
  walk(JSON.parse(readFileSync(`${root}public/snapshots/under-10.json`, "utf8")));
  assert.ok(found);
  return found!;
}

// A hand-made model (not a fitted one): growth now and the run-rate push the chance up, a hard comparison pushes it down.
const MODEL: RevgrowthModel = {
  version: "test",
  features: ["g0", "hinge", "g1", "g2", "runrate", "comp", "qoq", "streak", "vol", "size", "lumpy", "short"],
  scaler: { mean: new Array(12).fill(0), sd: new Array(12).fill(1) },
  a: [1.0, 1.5, -0.5, 0, 0, 2.0, -0.4, 0, 0.5, -0.5, 0, 0, 0],
  b: [0.2, 0.2, -0.6, 0, 0, 1.0, -0.6, 0, 0, -0.5, 0, 0, 0],
  d: [1.0, 1.0, 0, 0, 0, 1.0, 0, 0, 0.5, 0, 0, 0, 0],
  c: { w: [0.05, 0.5, -0.2, 0, 0, 0.3, -0.1, 0, 0, 0, 0, 0, 0], cells: { sizeCuts: [-1, 1], volCuts: [0.1, 0.3], pooled: [-0.2, 0, 0.2], cells: new Array(9).fill(null) } },
  dRange: null,
};
const group = (verdict: Verdict): GroupReport => ({ rows: 50_000, holdoutRows: 9000, loss: 0.1, auc: 0.8, versus: [], deciles: [], maxDecileGap: 0.01, coverage: null, primaryP: 0.001, barsMet: verdict === "passed", survivesFamily: verdict === "passed", verdict, why: verdict === "passed" ? "every registered bar met" : "gain over \"base rate\" under 2 standard errors in a half" });
function results(small: Verdict, rates: Record<string, BaseRate> = {}): RevgrowthResults {
  const entry = (key: "a" | "b" | "c" | "d" | "dRange") => ({ key, kind: "chance" as const, halves: { early: null, late: null, holdout: null }, all: group("passed"), small: group(small) });
  const lumpy: BaseRate = { n: 2100, grew: 0.58, medianNext: 0.04, keptPace: null, higherYearOn: 0.6 };
  const scored = { entries: { a: entry("a"), b: entry("b"), c: entry("c"), d: entry("d"), dRange: entry("dRange") }, baseRates: rates, lumpyRate: { all: lumpy, small: lumpy }, model: MODEL } as unknown as Scored;
  return { family: "revgrowth-2026-12-08", status: "scored", scoredAt: "2026-12-10T00:00:00Z", headline: "Scored.", coverage: null, scored };
}

test("before the history is scored the card shows facts and no chance, labelled untested", () => {
  assert.equal(revgrowthNotRun.status, "not run");
  const ampx = card("AMPX");
  const o = outlook({ quarters: ampx.quarters, results: revgrowthNotRun, facts: ampx.facts, rounded: true });
  assert.equal(o.badge, "untested");
  assert.equal(o.verdict, "not estimated yet");
  assert.equal(o.chance, null);
  assert.equal(o.range, null);
  assert.equal(o.sortKey, null);
  assert.equal(o.baseRate, null);
  assert.equal(o.firm, false);
  assert.doesNotMatch(o.text, /in 100/);
  assert.match(o.text, /^Revenue growth: not estimated yet \(its history test has not run\)\. Now \+82% on a year ago, slowing\./);
  // The reasons are facts from the card's own figures.
  assert.ok(o.reasons.length >= 3);
  assert.match(o.reasons[0].text, /latest quarter \(\$39\.1M\) is already 55% above the quarter next quarter is compared with \(\$25\.2M\)/);
  assert.equal(o.reasons[0].tone, "supports");
  assert.ok(o.reasons.some((r) => /growth has slowed two quarters running/.test(r.text) && r.tone === "warns"));
  assert.ok(o.reasons.every((r) => !/NaN|undefined|Infinity/.test(r.text)));
});

test("ASLE: thin cash is said as a warning fact", () => {
  const asle = card("ASLE");
  const o = outlook({ quarters: asle.quarters, results: revgrowthNotRun, facts: asle.facts });
  assert.equal(o.cls, "ok");
  assert.ok(o.reasons.some((r) => /cash covers less than one quarter/.test(r.text) && r.tone === "warns"));
});

test("Alector: a one-off jump from a very small base is not a trend, gets no chance, and its bars are capped", () => {
  const alec = card("ALEC");
  for (const res of [revgrowthNotRun, results("passed")]) {
    const o = outlook({ quarters: alec.quarters, results: res, facts: alec.facts });
    assert.equal(o.cls, "lumpy");
    assert.match(o.verdict, /^one-off jump from a very small base \(one quarter holds 94% of the year\); not a trend$/);
    assert.equal(o.notATrend, o.verdict);
    assert.equal(o.chance, null);
    assert.equal(o.sortKey, null);
    assert.match(o.text, /Left out of the growth-continuation estimate/);
  }
  assert.match(outlook({ quarters: alec.quarters, results: results("passed") }).baseRate as string, /^Of 2,100 past small company-quarters with revenue this lumpy or a base this small, 58% were above the year-ago quarter the next quarter\. No chance is estimated/);
  assert.equal(capGrowth(46.5), ">10x");
  assert.equal(capGrowth(8.9), null);
  assert.equal(capGrowth(null), null);
  // The summary sentence no longer calls it a growth rate.
  assert.match(growthSummary(alec.facts, null, { closer: null }), /^Revenue more than 10 times a year ago \(a jump from a small or one-off quarter, not a growth rate\)/);
  assert.match(growthSummary(alec.facts, null), /^Revenue up 3972% to 5329% on a year ago/); // unchanged where no card asks
});

test("firm words only after a pass on small filers; otherwise 'model leans' with the badge", () => {
  const ampx = card("AMPX");
  const key = cellKey(5, "slowing", true);
  const rates = { [key]: { n: 1240, grew: 0.91, medianNext: 0.48, keptPace: 0.62, higherYearOn: 0.9 } };
  const pass = outlook({ quarters: ampx.quarters, results: results("passed", rates), facts: ampx.facts });
  assert.equal(pass.badge, "passed");
  assert.equal(pass.firm, true);
  assert.ok(Object.keys({ "likely to continue": 1, "likely to keep growing but slow sharply": 1, "likely to keep growing, pace uncertain": 1 }).includes(pass.verdict), pass.verdict);
  assert.match(pass.chance as string, /^\d+ in 100 that next quarter beats a year ago/);
  assert.match(pass.range as string, /^next quarter's revenue against the same quarter a year ago: [+−]\d+% to \+\d+%$/);
  assert.match(pass.text, /^Revenue growth: likely to /);
  assert.equal(pass.baseRate, "Of 1,240 past small companies growing 60-100% with slowing pace, 91% were above the year-ago quarter the next quarter; their middle growth rate then was +48%; 62% kept at least half their pace.");
  assert.ok((pass.sortKey as number) > 0.5);
  // With the fitted model, the tone of a reason is the model's push.
  assert.equal(pass.reasons.length >= 3, true);

  const untested = outlook({ quarters: ampx.quarters, results: results("too few to tell", rates), facts: ampx.facts });
  assert.equal(untested.badge, "untested");
  assert.equal(untested.firm, false);
  assert.match(untested.verdict, /^model leans: /);
  assert.match(untested.range as string, /\(untested\)$/);
  assert.equal(untested.baseRate, pass.baseRate); // the record is factual and shown whatever the verdict

  const failed = outlook({ quarters: ampx.quarters, results: results("did not pass", rates), facts: ampx.facts });
  assert.equal(failed.badge, "did not pass");
  assert.match(failed.verdict, /^model leans: /);
  assert.match(failed.badgeTitle, /Did not pass its registered test on small companies/);
});

test("the verdict words follow the registered thresholds", () => {
  assert.equal(verdictWords({ growthNow: 0.8, pGrow: 0.9, pPace: 0.7 }), "likely to continue");
  assert.equal(verdictWords({ growthNow: 0.8, pGrow: 0.9, pPace: 0.3 }), "likely to keep growing but slow sharply");
  assert.equal(verdictWords({ growthNow: 0.8, pGrow: 0.9, pPace: 0.5 }), "likely to keep growing, pace uncertain");
  assert.equal(verdictWords({ growthNow: 0.1, pGrow: 0.6, pPace: null }), "more likely than not to keep growing");
  assert.equal(verdictWords({ growthNow: 0.1, pGrow: 0.4, pPace: null }), "at risk of turning negative");
  assert.equal(verdictWords({ growthNow: -0.1, pGrow: 0.6, pPace: null }), "may return to growth");
  assert.equal(verdictWords({ growthNow: -0.1, pGrow: 0.3, pPace: null }), "likely to keep shrinking");
  assert.equal(verdictWords({ growthNow: 0.1, pGrow: null, pPace: null }), null);
});

test("a thin base-rate cell says nothing rather than quote a handful of companies", () => {
  assert.equal(baseRateWords({ n: 12, grew: 1, medianNext: 0.5, keptPace: 1, higherYearOn: 1 }, 5, "slowing", true), null);
  assert.match(baseRateWords({ n: 400, grew: 0.4, medianNext: -0.03, keptPace: null, higherYearOn: 0.4 }, 1, "mixed", false) as string, /^Of 400 past companies shrinking up to 20%, 40% were above the year-ago quarter the next quarter; their middle growth rate then was −3%\.$/);
});

test("too few quarters is said plainly", () => {
  const o = outlook({ quarters: card("AMPX").quarters.slice(-3), results: results("passed") });
  assert.equal(o.cls, "too-few");
  assert.match(o.text, /can't tell yet: fewer than five quarters in a row on file/);
  assert.equal(o.chance, null);
});

test("the summary carries one headline lean, or says why the two rules differ", () => {
  const lean = { count: 6, lean: "positive" as const };
  // The owner's case: the word count leans positive, the closer read finds six neutral.
  assert.equal(
    headlineClause(lean, { about: 6, good: 0, bad: 0, neutral: 6 }),
    "6 recent headlines: read one by one, the 6 about the company are 6 neutral; the list's simpler word count leans positive because it counts good and bad words anywhere in any headline",
  );
  assert.equal(headlineClause(lean, { about: 6, good: 4, bad: 1, neutral: 1 }), "6 recent headlines, leaning positive (all about the company: 4 good, 1 bad, 1 neutral)");
  assert.equal(headlineClause(lean, { about: 0, good: 0, bad: 0, neutral: 0 }), "6 recent headlines, none about the company itself (a simple word count over all of them leans positive)");
  assert.equal(headlineClause({ count: 0, lean: "none" }, null), "no headlines in the last 14 days");
  assert.equal(headlineClause(null, null), "headlines not read");
  // The closer read uses the same 14 days as the frozen lean.
  const news = { readAt: "2026-12-08T12:00:00Z", items: [
    { title: "Amprius Technologies wins a $50 million contract for drone batteries", date: "2026-12-05T10:00:00Z" },
    { title: "Amprius Technologies reports third quarter results", date: "2026-11-01T10:00:00Z" }, // outside the window
  ] };
  const c = closerRead(news, "AMPX", "Amprius Technologies, Inc.")!;
  assert.equal(c.about + 0, 1);
});

test("a growth range in the summary says what the range is", () => {
  const ampx = card("AMPX");
  const s = growthSummary(ampx.facts, { count: 5, net: 2, positive: 3, negative: 1, lean: "positive" }, { closer: { about: 5, good: 3, bad: 0, neutral: 2 } });
  assert.match(s, /^Revenue up 78% to 86% on a year ago \(a range because the source gives older quarters only to the nearest \$1 million; the bar shows the middle, ≈\+82%\), rising in 4 of the last 4 quarters;/);
  assert.match(s, /5 recent headlines, leaning positive \(all about the company: 3 good, 2 neutral\)\.$/);
  assert.equal(rangeNote(0.25, 0.25), "");
});

test("'Growth to continue' sorts by the chance, highest first, companies without one last", () => {
  const row = (symbol: string, continueKey: number | null, order: number): SortableRow => ({ symbol, name: symbol, price: 1, facts: null, trend: null, leanNet: null, leanCount: null, reportInDays: null, continueKey, order });
  const sorted = sortGrowthRows([row("A", 0.4, 0), row("B", null, 1), row("C", 0.9, 2)], "continue");
  assert.deepEqual(sorted.map((r) => r.symbol), ["C", "A", "B"]);
});

test("growth figures quoted in the reasons are the ones on the card's bars", async () => {
  const { yoySeries, revenueAcceleration } = await import("./revenue-accel.ts");
  const ampx = card("AMPX");
  const bars = yoySeries(ampx.quarters, 12);
  const o = outlook({ quarters: ampx.quarters, results: revgrowthNotRun, facts: ampx.facts, bars });
  // The chip above the bars reads "slowing down: 149% → 120% → 82%"; the reason must not say 148%.
  assert.equal(revenueAcceleration(bars).text, "slowing down: 149% → 120% → 82%");
  assert.ok(o.reasons.some((r) => r.text === "growth has slowed two quarters running: +149% → +120% → +82%"), JSON.stringify(o.reasons));
  // The comparison quarter (Q4 2025) is the bar labelled ≈+141%.
  assert.ok(o.reasons.some((r) => r.text === "comparison gets harder next quarter: a year ago that quarter grew 141%"));
  assert.match(o.text, /Now \+82% on a year ago, slowing/);
});
