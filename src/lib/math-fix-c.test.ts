// Math fix 2026-12-07, area C (shared statistics and the proof): each test here failed before its fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as ledger from "./test-ledger.ts";
import { LEDGER, verdictFor, verdictIs, type RegisterEntry } from "./test-ledger.ts";
import * as mt from "./multiple-testing.ts";
import { multipleTesting } from "./model-eval.ts";
import { picksModelsResults } from "./picks-models-results.ts";
import { devig } from "./devig-results.ts";
import { calibration } from "./calibration-results.ts";
import { accuracy } from "./accuracy-results.ts";
import { shrinkResults } from "./shrink-results.ts";
import { breakoutResults } from "./breakout-results.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries;
// Loose handles, so the test can name helpers that did not exist before the fix (and fail cleanly instead).
const L = ledger as unknown as Record<string, any>;
const M = mt as unknown as Record<string, any>;

// ------------------------------------------------------------------ C2: a test where only some arms pass

test("C2: a several-armed test with only some arms passing reads 'passed in part', all arms 'passed', none 'did not pass'", () => {
  assert.equal(typeof L.fromArms, "function");
  const some = L.fromArms("x", [{ label: "A", ok: true }, { label: "B", ok: false }]);
  assert.equal(some.verdict, "passed in part");
  assert.deepEqual(some.parts.passed, ["A"]);
  assert.equal(L.fromArms("x", [{ label: "A", ok: true }, { label: "B", ok: true }]).verdict, "passed");
  assert.equal(L.fromArms("x", [{ label: "A", ok: false }, { label: "B", ok: false }]).verdict, "did not pass");
});

test("C2: every ledger entry that passes on ANY of several arms has a register claim that is explicitly about 'some'", () => {
  assert.ok(Array.isArray(L.SOME_CLAIM));
  for (const id of L.SOME_CLAIM as string[]) {
    const claim = String(register.find((e) => e.id === id)?.claim ?? "");
    assert.match(claim, /\b(some|at least one)\b/i, `${id}'s claim is not explicitly "some", so one arm passing is not the claim passing`);
  }
  // Every fromPass call whose pass is an OR over arms (||, .some(, a list's length > 0 or a sum of lengths) must be
  // one of those; any other several-armed test goes through fromArms.
  const src = readFileSync(`${root}src/lib/test-ledger.ts`, "utf8").split("\n");
  let current = "";
  const offenders: string[] = [];
  for (const line of src) {
    const key = line.match(/^ {2}"(\d{4}-\d{2}-\d{2}-[^"]+)":/);
    if (key) current = key[1];
    const call = line.match(/fromPass\(r\.registerId,\s*(.*)$/);
    if (!call) continue;
    const arg = call[1].split(/,\s*(?:`|words\(|r\.|said|"|\()/)[0];
    if (/\|\||\.some\(|\.length\s*(>|\+)/.test(arg) && !(L.SOME_CLAIM as string[]).includes(current)) offenders.push(current);
  }
  assert.deepEqual(offenders, []);
});

test("C2: the several-armed tests now read by arm keep today's verdicts (none had a lone passing arm)", async () => {
  for (const id of ["2026-11-30-fund-entry-exit", "2026-12-01-bet-trend-attention", "2026-12-01-better-than-price", "2026-12-01-accuracy-audit", "2026-12-02-kalshi-longshot-fills", "2026-12-02-exploder-exit-rules", "2026-12-01-walkforward-family"]) {
    assert.equal((await verdictFor(id, register)).verdict, "did not pass", id);
  }
});

// ------------------------------------------------------------------ C5: a placebo that produced no statistic

test("C5: placeboGaps finds a placebo with no statistic, and ignores one that ran or one in a part that did not pass", () => {
  assert.equal(typeof L.placeboGaps, "function");
  assert.deepEqual(L.placeboGaps({ placebo: { early: { meanE: null, t: null }, late: { meanE: null, t: null }, passes: false } }), ["placebo"]);
  assert.deepEqual(L.placeboGaps({ placebo: { early: { meanE: -0.001, t: -0.4 }, passes: false } }), []);
  assert.deepEqual(L.placeboGaps({ placebo: null }), ["placebo"]);
  assert.deepEqual(L.placeboGaps({ targets: [{ verdict: "NO NEW INGREDIENT", placebo: null }, { verdict: "PASSED", placebo: { t: 0.3 } }] }), []);
  assert.deepEqual(L.placeboGaps({ targets: [{ verdict: "PASSED", placebo: null }] }), ["targets[0].placebo"]);
  assert.deepEqual(L.placeboGaps({ settings: { placeboPaths: null } }), []);
});

test("C5: a passed test whose placebo could not run says so, never 'placebo passed' (a source that claims it is corrected)", async () => {
  assert.equal(typeof L.withPlaceboCheck, "function");
  const src = LEDGER["2026-12-07-squeeze-rebuilt-history"];
  const out = await L.withPlaceboCheck(src, { registerId: "2026-12-07-squeeze-rebuilt-history", verdict: "passed", said: "It beat the base rate. The placebo passed." });
  assert.match(out.said, /placebo could not run/i);
  assert.doesNotMatch(out.said, /placebo passed/i);
  assert.equal(out.verdict, "passed");
});

test("C5: site-wide, every passed or passed-in-part entry with a placebo that produced no statistic says 'placebo could not run'", async () => {
  let checked = 0;
  for (const e of register) {
    const src = LEDGER[e.id];
    if (!src?.file || !src.exportName) continue;
    const v = await verdictFor(e.id, register);
    if (!verdictIs(v.verdict, "passed", "passed in part")) continue;
    const mod = (await import(`${root}${src.file}`)) as Record<string, unknown>;
    if (!(L.placeboGaps(mod[src.exportName]) as string[]).length) continue;
    checked += 1;
    assert.match(v.said ?? "", /placebo could not run/i, e.id);
    assert.doesNotMatch(v.said ?? "", /placebo[^.]*\b(passed|cleared)\b/i, e.id);
  }
  assert.ok(checked >= 1, "the squeeze-rebuilt entry is one such test");
});

// ------------------------------------------------------------------ C4: Benjamini-Hochberg disclosure

test("C4: bhAdjust and weakestP match a hand calculation", () => {
  assert.equal(typeof M.bhAdjust, "function");
  const ps = [0.01, 0.04, 0.03, null, 0.2, 0.005];
  // By hand, m = 6 (the null counts as p = 1): sorted .005 .01 .03 .04 .2 1 -> .03 .03 .06 .06 .24 1, step-up minima.
  const want = [0.03, 0.06, 0.06, 1, 0.24, 0.03];
  M.bhAdjust(ps).forEach((q: number, i: number) => assert.ok(Math.abs(q - want[i]) < 1e-12, `${i}: ${q} vs ${want[i]}`));
  assert.ok(Math.abs(M.weakestP([3, 2.43, 5]) - (1 - 0.992451)) < 1e-5);
  assert.equal(M.weakestP([2, null]), null);
  for (const [z, p] of [[0, 0.5], [1.96, 0.9750021], [-1, 0.1586553], [3, 0.9986501]] as const) assert.ok(Math.abs(M.normCdf(z) - p) < 2e-7, `${z}`);
});

test("C4: the breakout test shows its BH-adjusted line beside the registered verdict, which stands", async () => {
  const v = await verdictFor("2026-12-05-breakout-rules-history", register);
  assert.equal(v.verdict, "passed in part");
  assert.match(v.said ?? "", /Not part of the registered verdict: adjusted for trying 36 rules at once \(Benjamini-Hochberg/);
  assert.match(v.said ?? "", /0 of the 2 passing rules would still clear/);
  assert.match(L.breakoutBhLine(breakoutResults) ?? "", /highTightFlag \(stocks\) adjusted p 0\.14; trendTemplate \(futures\) adjusted p 0\.14/);
});

// ------------------------------------------------------------------ C3: generated words that restated a figure wrongly

test("C3: the one-variant trials note names the registered bar (t of 2 or more), not 1.96", () => {
  assert.doesNotMatch(multipleTesting(1).words, /1\.96/);
  assert.match(multipleTesting(1).words, /t of 2 or more/);
  for (const r of Object.values(picksModelsResults)) if (r.trials) assert.doesNotMatch(r.trials.words, /above 1\.96/);
});

test("C3: the devig headline's match count is the count it scored", () => {
  const scored = devig.methods[0].full.games;
  assert.match(devig.headline, new RegExp(`On ${scored.toLocaleString("en-US")} past matches`));
});

// ------------------------------------------------------------------ C1: calibration bars counted by question

test("C1: the calibration, accuracy and shrink bands count several bets on one question as one group", () => {
  for (const [name, bands] of [["calibration", calibration.polymarket.bands], ["accuracy", accuracy.polymarket.bands], ["shrink", shrinkResults.bands]] as const) {
    for (const b of bands as Array<{ n: number; z: number; zIid?: number; deff?: number; nEff?: number; questions?: number }>) {
      if (!b.n) continue;
      assert.equal(typeof b.deff, "number", `${name} band has no design effect`);
      assert.ok(b.deff! >= 1 && b.nEff! <= b.n + 1e-9 && b.questions! <= b.n, name);
      assert.ok(Math.abs(b.z - b.zIid! / Math.sqrt(b.deff!)) < 1e-9, `${name}: z is the independent z over the root of the design effect`);
    }
  }
  // The audit's 10-20 Polymarket band read "more than chance" only while its five-bets-a-question were counted apart.
  const b = accuracy.polymarket.bands.find((x) => x.from === 0.1)! as { z: number; zIid?: number };
  assert.ok(Math.abs(b.zIid!) >= 2 && Math.abs(b.z) < 2);
});
