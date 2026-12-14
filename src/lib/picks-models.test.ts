// The Picks tab's plain words and the live record's arithmetic, and the stored results' shape and honesty.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMBINED_ID, MODEL_CARDS, OUTLOOK_HARNESS_ID, PICKS_HARNESS_ID, directionLine, liveRows, picksVerdictLine, spyMonth, trustOf, verdictOf, type PicksModelsResults } from "./picks-models.ts";
import { picksModelsResults } from "./picks-models-results.ts";

const register = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries;

test("every model card names only registered tests, and the three re-scores are registered", () => {
  const ids = new Set(register.map((e) => e.id));
  for (const m of MODEL_CARDS) for (const id of m.testIds) assert.ok(ids.has(id), `${m.name}: ${id} is not in the register`);
  for (const id of [PICKS_HARNESS_ID, OUTLOOK_HARNESS_ID, COMBINED_ID]) assert.ok(ids.has(id));
});

test("the results file names its own register ids and only the script's verdict words", () => {
  const r = picksModelsResults;
  assert.equal(r.picks.registerId, PICKS_HARNESS_ID);
  assert.equal(r.outlook.registerId, OUTLOOK_HARNESS_ID);
  assert.equal(r.combined.registerId, COMBINED_ID);
  for (const x of [r.picks, r.outlook, r.combined]) if (x.status === "scored") assert.ok(verdictOf(x) != null, `${x.registerId}: ${x.verdict}`);
});

test("trust words: only a pass is called a pass", () => {
  assert.equal(trustOf("passed"), "passed a registered test");
  assert.equal(trustOf("did not pass"), "tested, no edge");
  assert.equal(trustOf("no edge"), "tested, no edge");
  assert.equal(trustOf("running"), "still being graded");
  assert.equal(trustOf("see results file"), "untested");
  assert.equal(trustOf(null), "untested");
});

test("a pick is never called up or down unless both the engine and its re-test passed", () => {
  assert.equal(directionLine("buy", "NO EDGE", "passed").trust, "tested, no edge");
  assert.equal(directionLine("buy", "PASS ON HISTORY", "did not pass").trust, "tested, no edge");
  assert.match(directionLine("buy", "NO EDGE", null).answer, /^Points up: .*failed its registered test/);
  assert.match(directionLine("avoid", "NO EDGE", null).answer, /^Points down: .*failed/);
  assert.equal(directionLine("avoid", "PASS ON HISTORY", "passed").trust, "passed a registered test");
});

test("the verdict line says first when nothing passed", () => {
  const fake = structuredClone(picksModelsResults) as PicksModelsResults;
  fake.picks = { ...fake.picks, status: "scored", verdict: "did not pass", excess: { n: 250, mean: -0.0003, se: 0.003, t: -0.1, lag: 2, p: 0.9 }, months: 250 };
  fake.outlook = { ...fake.outlook, status: "scored", verdict: "did not pass" };
  fake.combined = { ...fake.combined, status: "scored", verdict: "did not pass" };
  const line = picksVerdictLine(fake, { buy: "NO EDGE", avoid: "NO EDGE" });
  assert.match(line, /^Nothing on this tab can tell you whether these stocks will go up or down/);
  assert.match(line, /behind the average stock by 0\.03% a month \(t -0\.1/);
  // A passed model that does not choose the lists never turns the answer into a call.
  fake.combined = { ...fake.combined, verdict: "passed" };
  const withComb = picksVerdictLine(fake, { buy: "NO EDGE", avoid: "NO EDGE" });
  assert.match(withComb, /^Nothing on this tab can tell you/);
  assert.match(withComb, /not which way, and it does not choose these lists/);
});

test("SPY month returns use month-end closes and only months the stored series covers", () => {
  const spy = { days: ["2026-10-30", "2026-11-27", "2026-11-28", "2026-12-01"], closes: [100, 103, 104, 105] };
  assert.ok(Math.abs((spyMonth(spy, "2026-11") as number) - 0.04) < 1e-12);
  assert.equal(spyMonth(spy, "2026-12"), null, "December is not over in the series");
  assert.equal(spyMonth(spy, "2026-10"), null, "no September close");
  assert.equal(spyMonth(null, "2026-11"), null);
});

test("live rows: newest first, re-costed at a 0.5% round trip from the stored 0.10% cost", () => {
  const rows = liveRows(
    [
      { month: "2026-12", port: 0.02, yard: 0.01, gross: 0.021, cost: 0.001 },
      { month: "2027-01", port: -0.01, yard: 0.0 },
    ],
    null,
  );
  assert.deepEqual(rows.map((r) => r.month), ["2027-01", "2026-12"]);
  assert.equal(rows[0].listAtHalf, null);
  assert.ok(Math.abs((rows[1].listAtHalf as number) - (0.021 - 0.0025)) < 1e-12);
  assert.equal(rows[1].spy, null);
});

test("models7 (models6 F10): the combined model's pass carries its margin, read from the stored run", async () => {
  const { combinedMargin } = await import("./picks-models.ts");
  const { picksModelsResults: R } = await import("./picks-models-results.ts");
  const line = combinedMargin(R.combined);
  assert.match(line, /by a very small margin/);
  assert.match(line, new RegExp(`Brier score ${R.combined.vsV2!.brier.model!.toFixed(4)} against ${R.combined.vsV2!.brier.comparator!.toFixed(4)}`));
  assert.match(line, /t 2\.2 against a bar of 2/);
  assert.equal(combinedMargin({ status: "scored", verdict: "did not pass" }), "");
  assert.equal(combinedMargin(null), "");
});
