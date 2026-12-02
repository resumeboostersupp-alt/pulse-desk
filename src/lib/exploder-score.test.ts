import test from "node:test";
import assert from "node:assert/strict";
import { EXPLODER_COEFFICIENTS, EXPLODER_INTERCEPT, EXPLODER_SCORE_IDS, exploderChance, exploderScore, groupCount } from "./exploder-score.ts";
import { exploderResults } from "./exploder-results.ts";

test("the frozen coefficients match the study's results file", () => {
  const score = exploderResults.score;
  assert.ok(score, "the study fitted a score");
  assert.equal(EXPLODER_INTERCEPT, score.coefficients[0]);
  assert.deepEqual([...EXPLODER_SCORE_IDS], exploderResults.carriedIds);
  score.columns.forEach((c, k) => {
    const id = c.id as (typeof EXPLODER_SCORE_IDS)[number];
    assert.equal(EXPLODER_COEFFICIENTS[id][c.group - 1], score.coefficients[k + 1]);
  });
  for (const id of EXPLODER_SCORE_IDS) {
    assert.equal(EXPLODER_COEFFICIENTS[id].length, groupCount(id));
    assert.equal(EXPLODER_COEFFICIENTS[id][0], 0);
  }
});

test("the score adds one coefficient per condition to the intercept", () => {
  assert.equal(exploderScore({}), EXPLODER_INTERCEPT);
  const all1 = Object.fromEntries(EXPLODER_SCORE_IDS.map((id) => [id, 1]));
  assert.equal(exploderScore(all1), EXPLODER_INTERCEPT);
  const s = exploderScore({ 7: 5, 30: 10 });
  assert.equal(s, EXPLODER_INTERCEPT + EXPLODER_COEFFICIENTS[7][4] + EXPLODER_COEFFICIENTS[30][9]);
  assert.ok(Math.abs(exploderChance({}) - 1 / (1 + Math.exp(-EXPLODER_INTERCEPT))) < 1e-15);
});

test("a group outside its range is refused", () => {
  assert.throws(() => exploderScore({ 1: 0 }), RangeError);
  assert.throws(() => exploderScore({ 1: 6 }), RangeError);
  assert.throws(() => exploderScore({ 30: 13 }), RangeError);
  assert.throws(() => exploderScore({ 4: 2.5 }), RangeError);
  assert.doesNotThrow(() => exploderScore({ 30: 12 }));
});
