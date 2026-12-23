// audit12 section C: forward records whose only source is api.nasdaq.com (gated since 2026-12-08) and that had no
// cadence read GREEN on the daily check at 14 days without a row ("analyst-target: newest row 14 days old."). Each now
// reads amber with the refusal named. Failing first: on main each of the four is green.
import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeDaily, type DailyFacts } from "../health-daily.ts";

const facts = (forward: DailyFacts["forward"]): DailyFacts =>
  ({ now: Date.parse("2030-12-22T20:00:00Z"), collector: { lastFinishedAgeMin: 12, runs: [], started: 0, tickMs: 300_000 }, stores: {}, forward, sources: { watch: null, watchAgeHours: null, pauses: [], keysSet: [], keysSetBefore: [] }, results: { files: [], registerIds: [], ledgerIds: [], macroTakenAt: null }, tabs: [] }) as unknown as DailyFacts;

test("dead Nasdaq-only forward records read amber with the refusal named, not green", () => {
  const kinds = ["analyst-target", "big-calls-base", "big-calls-event", "earnings-beat"];
  const h = judgeDaily(facts(kinds.map((kind) => ({ kind, newestAgeHours: 14 * 24, overdue: 0, voided7: 0, graded7: 0 }))));
  for (const k of kinds) {
    const it = h.items.find((i) => i.id === `kind-${k}`)!;
    assert.equal(it.level, "amber", it.text);
    assert.match(it.text, /api\.nasdaq\.com refused this site/);
  }
  // a fresh one stays green
  assert.equal(judgeDaily(facts([{ kind: "analyst-target", newestAgeHours: 20, overdue: 0, voided7: 0, graded7: 0 }])).items.find((i) => i.id === "kind-analyst-target")!.level, "green");
});
