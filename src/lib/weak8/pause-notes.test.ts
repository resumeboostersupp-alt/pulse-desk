// weak8 W6: the Watch's 02:08Z red of 2026-12-25 (the bets lane's 207) came from two notes that are the exchange's own
// pause, and one routine host-lock note carried a failure word. The corpus is every shape the 48 h failures read held at
// 04:00Z 12-25 (311 runs, 31 notes in 4 shapes), word for word; the crowd grader's "did not answer" still fails.
import assert from "node:assert/strict";
import { test } from "node:test";
import { noteState } from "../collector-budget.ts";
import { laneVerdict } from "../jobs/lane-verdict.ts";

const GAPS = "gaps not checked: Kalshi refused a request a short while ago and is not asked again until that has cooled off, so the figures below are the stored ones.";
const STRATEGY = "strategy: 70 quotes (60 pairs, 31 story markets in free places), 45 trades; related check: 0 locked (Kalshi refused the live check; Kalshi refused the check of the fields' outcome lists)";
const HOST_LOCK = "host lock: 33 shared-host requests one at a time across lanes, waited 4.7 s in all (longest 2.5 s), 1 stale lease let go of a stopped run, not a takeover (raw.githubusercontent.com from lane bets watch)";
const CROWD = "crowd graded 0; stopped: Kalshi did not answer";

test("the corpus: the pauses read as stopped short, the host lock's stale lease as routine, a real stop still fails", () => {
  assert.equal(noteState(GAPS), "degraded");
  assert.equal(noteState(STRATEGY), "degraded");
  assert.equal(noteState(HOST_LOCK), "ok");
  assert.equal(noteState(CROWD), "failed");
  // Polymarket's spellings of the same clauses (bets.server.ts).
  assert.equal(noteState("gaps not checked: Polymarket refused the live check, so the figures below are the stored ones."), "degraded");
  assert.equal(noteState("related check: 0 locked (Polymarket's order books refused the live check)"), "degraded");
  // Any other failure word in the same note still fails it.
  assert.equal(noteState(`${STRATEGY}; trades failed: timeout`), "failed");
  assert.equal(noteState("gaps not checked: Kalshi refused a request a short while ago and is not asked again until that has cooled off; the store write failed"), "failed");
  assert.equal(noteState("Kalshi refused the order"), "failed", "only the named checks");
});

test("the 02:08Z bets lane: failed before, stopped short now", () => {
  const steps = [
    { name: "gaps", note: GAPS, ran: true },
    { name: "strategy", note: STRATEGY, ran: true },
    { name: "props", note: "props-book partial: Kalshi is cooling off, the rest wait for the next run (0.4 s)", ran: true },
  ];
  const v = laneVerdict(steps);
  assert.equal(v.status, "degraded");
  assert.deepEqual(v.fresh, []);
  assert.deepEqual(laneVerdict([...steps, { name: "grade crowd", note: CROWD, ran: true }]).status, "failed");
});

test("the bets step's joined note of the 02:00Z window: stopped short now, and a real failure in it is the clause named", async () => {
  const { failedClause } = await import("../jobs/lane-verdict.ts");
  // The stored note's first 200 characters (lanes check, 04:31Z), with the step's other parts (runs=failures) joined.
  const bets = `bets stored 0 Kalshi (0 pages, partial) and 12107 Polymarket (600 most traded events); an exchange refused a request; 477 closed bets taken off in 10s; 27 prices written down · question groups kept 17 · ${GAPS} · ${STRATEGY}`;
  assert.equal(noteState(bets), "degraded");
  assert.equal(laneVerdict([{ name: "bets", note: bets, ran: true }]).status, "degraded");
  // Before, the back-off line named audit19's own pause clause; now only a real failure is named.
  assert.equal(failedClause(bets), "");
  assert.equal(failedClause(`${bets} · trades failed: timeout`), "trades failed: timeout");
});
