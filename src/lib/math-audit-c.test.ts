// Math audit 2026-12-07, area C (shared statistics and the proof): each test here failed before its fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SCORECARD, forwardOf, standingOf, type ScoreModel, type ScoreVerdict } from "./model-scorecard.ts";
import { LEDGER, verdictFor, type RegisterEntry } from "./test-ledger.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = (JSON.parse(readFileSync(`${root}research/register.json`, "utf8")) as { entries: RegisterEntry[] }).entries;
const byIdOf = (rows: Array<[string, string]>) => new Map<string, ScoreVerdict>(rows.map(([id, verdict]) => [id, { id, verdict, date: "2026-12-07" }]));

test("scorecard: a void test or one with too few cases is not counted as 'no edge'", () => {
  const m: ScoreModel = { id: "x", name: "x", says: "x", tab: "x", history: ["a", "b"], forward: [] };
  const only = standingOf(m, byIdOf([["a", "void"], ["b", "too few to tell"]]));
  assert.doesNotMatch(only.words, /no edge/);
  assert.match(only.words, /undecided/);
  assert.equal(only.tone, "open");
  const mixed = standingOf(m, byIdOf([["a", "did not pass"], ["b", "void"]]));
  assert.match(mixed.words, /^no edge in 1 of 2 tests, 1 undecided/);
});

test("scorecard: the earnings-beat row names what its passed test checked, and the stock-after-a-beat test has its own row", () => {
  const beat = SCORECARD.find((m) => m.history.includes("2026-12-02-earnings-beat"));
  assert.ok(beat);
  assert.deepEqual(beat.history, ["2026-12-02-earnings-beat"]);
  assert.match(beat.says, /beat analysts' profit forecast/);
  assert.doesNotMatch(beat.says, /against the average/);
  const pead = SCORECARD.find((m) => m.history.includes("2026-12-07-pead-history"));
  assert.ok(pead && pead !== beat);
});

test("scorecard: rows whose history entry keeps a forward record do not say none is kept", async () => {
  const by = new Map<string, ScoreVerdict>();
  for (const e of register) by.set(e.id, { id: e.id, verdict: (await verdictFor(e.id, register)).verdict, date: String(e.registered ?? "") });
  for (const [id, entryId] of [["picks", "2026-12-02-picks-engine"], ["earnings-beat", "2026-12-02-earnings-beat"]] as const) {
    const m = SCORECARD.find((x) => x.id === id)!;
    const entry = register.find((e) => e.id === entryId)!;
    assert.equal(typeof entry.forward, "string", `${entryId} has a forward rule in the register`);
    const words = forwardOf(m, by);
    assert.doesNotMatch(words, /none kept yet/, `${id}: ${words}`);
    assert.match(words, /filling in, nothing decided/);
  }
});

test("ledger: the Drivers readings verdict is read from its results file, not typed in", async () => {
  const src = LEDGER["2026-12-07-drivers-readings-history"];
  assert.equal(src.file, "src/lib/drivers-readings-results.ts");
  const out = await verdictFor("2026-12-07-drivers-readings-history", register);
  const r = (await import("./drivers-readings-results.ts")).readingsHistory;
  const anyPass = r.rules.some((x) => x.verdict === "passed");
  assert.equal(out.verdict, anyPass ? (r.rules.every((x) => x.verdict === "passed") ? "passed" : "passed in part") : "did not pass");
  assert.match(out.said ?? "", new RegExp(`${r.coverage.datesUsed} sample dates`));
});

test("ledger: the rebuilt squeeze score says its placebo formed no 'likely' group when it did not", async () => {
  const r = (await import("./squeeze-rebuilt-results.ts")).squeezeRebuiltHistory;
  const out = await verdictFor("2026-12-07-squeeze-rebuilt-history", register);
  const empty = r.placebo.early.meanE == null && r.placebo.late.meanE == null;
  assert.equal(/formed no 'likely' group/.test(out.said ?? ""), empty);
});

test("ledger: the catalyst size score says when its no-report window beats the past report move by more", async () => {
  const r = (await import("./catalyst-size-results.ts")).catalystSizeResults;
  const out = await verdictFor("2026-12-07-catalyst-size-history", register);
  const larger = r.main.partB && r.placebo.vsM8.mean != null && r.main.vsM8.mean != null && r.placebo.vsM8.mean >= r.main.vsM8.mean;
  assert.equal(/no report in it/.test(out.said ?? ""), larger);
});
