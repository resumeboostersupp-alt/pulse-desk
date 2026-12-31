// M9 (audit 2026-12): every verdict word the ledger decides on is one its results script can write, and moving the
// ledger onto readWord/readLead (verdict-words.ts) changed no test's pass-or-fail state. BEFORE is every register
// entry's verdict as the ledger read it on 2026-12-05 before that change, copied from a run of the old code.
//
//   node --experimental-strip-types --test src/lib/verdict-words.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LEDGER, VERDICTS, valuesAt, verdictFor, verdictIs, verdictState, type RegisterEntry, type Verdict } from "./test-ledger.ts";
import { leadIs, readLead, readWord, UnknownVerdictWord, wordIs, type LeadList, type WordList } from "./verdict-words.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries.filter((e) => typeof e?.id === "string");

const BEFORE: Record<string, Verdict> = {
  "2026-11-30-published-signals": "did not pass",
  "2026-11-30-likelier-side": "did not pass",
  "2026-11-30-fund-entry-exit": "did not pass",
  "2026-11-30-pullback-repeat": "withdrawn",
  "2026-11-30-pullback-corrected": "did not pass",
  "2026-12-01-short-horizon-signals": "did not pass",
  "2026-12-01-bet-trend-attention": "did not pass",
  "2026-12-01-better-than-price": "did not pass",
  "2026-12-01-polymarket-shrink": "did not pass",
  "2026-12-01-polymarket-cheap-yes": "did not pass",
  "2026-12-01-cheap-yes-forward": "running",
  "2026-12-01-field-coherence": "did not pass",
  "2026-12-01-turn-of-month": "did not pass",
  "2026-12-01-derisking-matched-risk": "did not pass",
  "2026-12-01-lowvar-alpha": "did not pass",
  "2026-12-01-accuracy-audit": "did not pass",
  "2026-12-01-below-line-swing": "did not pass",
  "2026-12-01-check-flip-chance": "did not pass",
  "2026-12-01-volshare-episodes": "too few to tell",
  "2026-12-01-cut-winners": "did not pass",
  "2026-12-01-deep-break-exit": "too few to tell",
  "2026-12-01-trend-age": "did not pass",
  "2026-12-01-ten-month-fresh-markets": "did not pass",
  "2026-12-01-century-trend-yearly": "void",
  "2026-12-01-walkforward-family": "did not pass",
  "2026-12-02-outside-forward": "running",
  "2026-12-02-kalshi-longshot-fills": "did not pass",
  "2026-12-02-weather-bias-correction": "passed",
  "2026-12-02-archive-calibration-atlas": "descriptive record",
  "2026-12-02-archive-discover-confirm": "did not pass",
  "2026-12-02-archive-same-question": "did not pass",
  "2026-12-02-swing-size-forecast": "passed in part",
  "2026-12-02-range-calibration": "passed in part",
  "2026-12-02-options-implied-swing": "did not pass",
  "2026-12-02-portfolio-comovement": "did not pass",
  "2026-12-02-xasset-swing-within": "void",
  "2026-12-02-xasset-flip-recal": "void",
  "2026-12-02-xasset-comovement-record": "descriptive record",
  "2026-12-02-xasset-comovement-discover-confirm": "passed in part",
  "2026-12-02-xasset-swing-within-v2": "passed",
  "2026-12-02-xasset-flip-recal-v2": "did not pass",
  "2026-12-02-levels-fill-odds": "too few to tell",
  "2026-12-02-levels-wait-or-now": "passed in part",
  "2026-12-02-stock-fund-range-repair": "passed in part",
  "2026-12-02-stock-weekly-ranges": "did not pass",
  "2026-12-02-devig-method": "passed",
  "2026-12-02-earnings-week-swing": "void",
  "2026-12-02-fomc-week-swing": "did not pass",
  "2026-12-02-polymarket-onchain-atlas": "void",
  "2026-12-02-bet-price-range": "void",
  "2026-12-02-live-scorecard-tier-test": "running",
  "2026-12-02-our-pick-rule": "running",
  "2026-12-02-weather-corrected-pick-hit": "did not pass",
  "2026-12-02-mortgage-treasury-conditional": "running",
  "2026-12-02-props-sportsbook-line": "running",
  "2026-12-02-props-model-gate": "running",
  "2026-12-02-gas-weekly-3day": "running",
  "2026-12-02-cheap-stock-jump": "passed in part",
  "2026-12-02-weather-forward-nbm": "running",
  "2026-12-02-cheap-growth-forward": "running",
  "2026-12-02-options-unusual-forward": "running",
  "2026-12-02-model-stock-portfolio": "did not pass",
  "2026-12-02-entry-open-or-close": "did not pass",
  "2026-12-02-entry-all-at-once-or-spread": "passed in part",
  "2026-12-02-entry-after-earnings-gap": "did not pass",
  "2026-12-02-exploder-anatomy": "passed in part",
  "2026-12-02-exploder-score-forward": "running",
  "2026-12-02-exploder-exit-rules": "did not pass",
  "2026-12-02-picks-engine": "did not pass",
  "2026-12-02-price-target-12m": "passed",
  "2026-12-02-rule-sweep": "passed",
  "2026-12-02-earnings-beat": "passed"
};
/** Tests that read "running" before only because "not yet run" did not exist (M10). Their state is open either way. */
const NOT_YET_RUN = ["2026-12-02-our-pick-rule", "2026-12-02-mortgage-treasury-conditional", "2026-12-02-gas-weekly-3day", "2026-12-02-weather-forward-nbm", "2026-12-02-options-unusual-forward"];

/** Forward tests that have reached their count since, and were read once by their judge. */
const READ_SINCE: Record<string, string> = {
  "2026-12-01-cheap-yes-forward": "did not pass", // read 2026-12-30
  "2026-12-02-live-scorecard-tier-test": "did not pass", // read 2026-12-30
};

test("no test's pass-or-fail state changed when the ledger moved onto the shared word lists", async () => {
  for (const e of register) {
    const after = (await verdictFor(e.id, register)).verdict;
    const before = BEFORE[e.id];
    if (before === undefined) continue; // registered after this check was written
    if (READ_SINCE[e.id]) {
      assert.equal(after, READ_SINCE[e.id], e.id);
      continue;
    }
    assert.equal(verdictState(after), verdictState(before), `${e.id}: ${before} became ${after}`);
    if (NOT_YET_RUN.includes(e.id)) assert.equal(after, "not yet run", e.id);
    else assert.equal(after, before, e.id);
  }
});

/** Each verdict field the ledger decides on, and its fixed list. */
const FIELDS: Array<{ id: string; path: string; words?: WordList; leads?: LeadList }> = [
  { id: "2026-11-30-pullback-corrected", path: "verdict", words: "pullbackRepeat" },
  { id: "2026-12-01-century-trend-yearly", path: "rules.*.verdict", leads: "centuryRule" },
  { id: "2026-12-02-xasset-swing-within", path: "verdict", words: "swingWithin" },
  { id: "2026-12-02-xasset-flip-recal", path: "verdict", words: "flipRecal" },
  { id: "2026-12-02-levels-fill-odds", path: "classes.*.verdict", words: "levelsFill" },
  { id: "2026-12-02-levels-wait-or-now", path: "classes.*.cells.*.verdict", words: "levelsWait" },
  { id: "2026-12-02-range-calibration", path: "cells.*.verdict", words: "rangeCalibration" },
  { id: "2026-12-02-stock-weekly-ranges", path: "verdict", leads: "stockRanges" },
  { id: "2026-12-02-xasset-comovement-discover-confirm", path: "candidates.*.verdict", leads: "comovementCandidate" },
  { id: "2026-12-02-fomc-week-swing", path: "verdict", words: "passFailVoid" },
  { id: "2026-12-02-weather-corrected-pick-hit", path: "verdict", words: "weatherPick" },
  { id: "2026-12-02-cheap-stock-jump", path: "arms.*.verdict", words: "onHistory" },
  { id: "2026-12-02-model-stock-portfolio", path: "verdict", words: "passNoEdgeVoid" },
  { id: "2026-12-02-entry-all-at-once-or-spread", path: "cells.*.verdict", words: "entrySpread" },
  { id: "2026-12-02-entry-after-earnings-gap", path: "arms.*.verdict", words: "passNoEdgeVoid" },
  { id: "2026-12-02-picks-engine", path: "verdicts.buy", words: "onHistory" },
  { id: "2026-12-02-picks-engine", path: "verdicts.avoid", words: "onHistory" },
  { id: "2026-12-02-price-target-12m", path: "verdict", words: "passFail" },
  { id: "2026-12-02-exploder-anatomy", path: "candidates.*.verdict", words: "exploderCandidate" },
  { id: "2026-12-02-exploder-anatomy", path: "score.verdict", words: "passNoEdgeVoid" },
  { id: "2026-12-02-earnings-beat", path: "verdict", words: "passNoEdgeTooFew" },
  { id: "2026-12-02-rule-sweep", path: "rules.*.verdict", words: "passNoEdgeVoid" },
  { id: "2026-12-06-h9-maker-taker-split", path: "cells.*.verdict", words: "h9Cell" },
  { id: "2026-12-07-pm-price-ladder-history", path: "arms.*.verdict", words: "pmLadderArm" },
  { id: "2026-12-06-indicator-direction-baselines", path: "models.*.verdict", words: "passNoEdgeVoid" },
  { id: "2026-12-19-catboll-squeeze-volume-break-history", path: "verdict", words: "passNoEdgeTooFew" },
];

test("every verdict field the ledger decides on holds only words from its fixed list", async () => {
  for (const f of FIELDS) {
    const src = LEDGER[f.id];
    assert.ok(src?.file && src.exportName, `${f.id} has no results file`);
    const data = ((await import(`${root}${src.file}`)) as Record<string, unknown>)[src.exportName!];
    const values = valuesAt(data, f.path).filter((v) => v !== undefined && v !== null);
    assert.ok(values.length > 0, `${src.file} has no ${f.path}`);
    for (const v of values) {
      if (f.words) assert.doesNotThrow(() => readWord(v, f.words!), `${src.file} ${f.path}: "${String(v)}" is not in WORDS.${f.words}`);
      if (f.leads) assert.doesNotThrow(() => readLead(v, f.leads!), `${src.file} ${f.path}: "${String(v)}" starts with none of LEADS.${f.leads}`);
    }
  }
});

test("a word outside the list throws for the ledger and is simply not a match for a page", () => {
  assert.throws(() => readWord("Pass", "passFail"), UnknownVerdictWord);
  assert.throws(() => readWord("VOIDED", "swingWithin"), UnknownVerdictWord);
  assert.throws(() => readWord(undefined, "passFail"), UnknownVerdictWord);
  assert.equal(readWord("PASS", "passFail"), "PASS");
  assert.equal(wordIs("Pass", "passFail", "PASS"), false);
  assert.equal(wordIs("PASS", "passFail", "PASS"), true);
  assert.equal(readLead("CONFIRMED and USABLE", "comovementCandidate"), "CONFIRMED");
  assert.equal(readLead("not calibrated", "stockRanges"), "not calibrated");
  assert.equal(readLead("not shown calibrated (this test fails correctly built ranges 7 in 100 times)", "stockRanges"), "not shown calibrated");
  assert.equal(readLead("VOID: the check could not tell", "stockRanges"), "VOID");
  assert.equal(leadIs("calibrated for large US stocks", "stockRanges", "calibrated"), true);
  assert.throws(() => readLead("Confirmed", "comovementCandidate"), UnknownVerdictWord);
});

test("verdictState covers every verdict, and a page's comparison is typed", () => {
  for (const v of VERDICTS) assert.ok(["pass", "part", "fail", "too few", "void", "record", "open", "closed"].includes(verdictState(v)), v);
  assert.equal(verdictState("not yet run"), "open");
  assert.equal(verdictState("running"), "open");
  assert.equal(verdictState("whatever"), "open");
  assert.equal(verdictIs("running", "running", "not yet run"), true);
  assert.equal(verdictIs("passed", "running"), false);
});
