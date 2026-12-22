// polish1 item 8 (bets13's scorecard gaps): every record kind bets13 traced to its grader has a KIND_LINKS line, so a
// stall on Track record says who grades it instead of "the database does not say why".
import assert from "node:assert/strict";
import { test } from "node:test";
import { KIND_LINKS, whyOf, type KindRow } from "../call-scorecard.ts";

const NOW = Date.parse("2026-12-22T21:00:00Z");
const ago = (d: number) => new Date(NOW - d * 86400_000).toISOString();
const stalled = (kind: string): KindRow => ({ kind, written: 40, closed: 10, scored: 10, hits: 5, waiting: 30, overdue: 6, oldestOverdue: ago(9), nextDue: ago(-3), lastWritten: ago(1), lastGraded: ago(8) });

const KINDS: Record<string, RegExp> = {
  "buying-window": /buying windows/,
  "value1-month": /value1-grade/,
  "screener4-best-day": /screener=grade/,
  pick: /collector.s bets step/,
  "ratings4-challenger-day": /written already closed/,
  "ratings6-lag-short": /ratings6-lag-short-grade/,
  "ratings6-insider-cluster": /ratings6-insider-grade/,
};

test("each kind has a line naming its grader, and a stall never reads 'the database does not say why'", () => {
  for (const [kind, grader] of Object.entries(KINDS)) {
    assert.ok(KIND_LINKS[kind], `${kind} has a KIND_LINKS line`);
    const why = whyOf(stalled(kind), "not grading", [], [], 40, NOW)!;
    assert.doesNotMatch(why, /does not say why/, kind);
    assert.match(why, grader, kind);
  }
});

test("a record graded by its own job says so in its why line (no collector step to be skipped)", () => {
  const why = whyOf(stalled("signals1-day"), "not grading", [], [], 40, NOW)!;
  assert.match(why, /signals1-grade/);
  assert.match(why, /GitHub Actions/);
  assert.doesNotMatch(why, /does not say why/);
  // An unlinked record still gets the plain line, never another record's reason.
  assert.match(whyOf(stalled("something-else"), "not grading", [], [], 40, NOW)!, /The database does not say why: no stored pause or skipped step is linked to this record\.$/);
});
