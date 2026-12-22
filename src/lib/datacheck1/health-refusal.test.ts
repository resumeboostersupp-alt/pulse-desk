// datacheck1: /api/health at 19:30Z on 2026-12-22 was red for "analyst-insider: newest row 14 days old (should be under 4
// days)". The record's only source, api.nasdaq.com, refused the server on 2026-12-08 and is gated (not asked again until
// the owner clears it): a standing refusal, not a new break, so amber with the refusal named. Failing first: on main's
// health-daily.ts it is red and names no refusal.
import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeDaily, type DailyFacts } from "../health-daily.ts";

function facts(forward: DailyFacts["forward"]): DailyFacts {
  const now = Date.parse("2026-12-22T19:30:00Z");
  return {
    now,
    collector: { lastFinishedAgeMin: 12, runs: [], started: 0, tickMs: 300_000 },
    stores: {},
    forward,
    sources: { watch: null, watchAgeHours: null, pauses: [], keysSet: [], keysSetBefore: [] },
    results: { files: [], registerIds: [], ledgerIds: [], macroTakenAt: null },
    tabs: [],
  } as unknown as DailyFacts;
}

test("a record held by a gated host's refusal is amber and says so; any other stale record is still red", () => {
  const h = judgeDaily(facts([
    { kind: "analyst-insider", newestAgeHours: 14 * 24 + 5, overdue: 0, voided7: 0, graded7: 0 },
    { kind: "halt", newestAgeHours: 14 * 24 + 5, overdue: 0, voided7: 0, graded7: 0 },
  ]));
  const ai = h.items.find((i) => i.id === "kind-analyst-insider")!;
  assert.equal(ai.level, "amber", ai.text);
  assert.match(ai.text, /api\.nasdaq\.com refused this site on 2026-12-08/);
  assert.match(ai.text, /known refusal, not a new break/);
  assert.equal(h.items.find((i) => i.id === "kind-halt")!.level, "red");
});

test("a backlog is still red for a refused kind", () => {
  const h = judgeDaily(facts([{ kind: "analyst-insider", newestAgeHours: 400, overdue: 5000, voided7: 0, graded7: 0 }]));
  assert.equal(h.items.find((i) => i.id === "kind-analyst-insider")!.level, "red");
});
