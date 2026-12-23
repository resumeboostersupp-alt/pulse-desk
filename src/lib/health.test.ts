import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeHealth, type HealthFacts } from "./health.ts";

const good: HealthFacts = { runAgeMin: 12, runOk: true, priceAgeMin: 12, scanAgeDays: 1, playsAsOf: "2026-11", lastFullMonth: "2026-11", hoursIntoMonth: 30 };

test("everything fresh is healthy", () => {
  const h = judgeHealth(good);
  assert.equal(h.ok, true);
  assert.equal(h.checks.length, 5);
});

test("a stalled collector, a failed step and stale prices each fail on their own", () => {
  assert.equal(judgeHealth({ ...good, runAgeMin: 51 }).ok, false);
  assert.equal(judgeHealth({ ...good, runOk: false }).ok, false);
  // The exchange lists: checked only when the caller gives their age, and stale past two hours.
  assert.equal(judgeHealth({ ...good, betsAgeMin: 40 }).ok, true);
  assert.equal(judgeHealth({ ...good, betsAgeMin: 121 }).ok, false);
  assert.equal(judgeHealth({ ...good, betsAgeMin: null }).ok, false);
  assert.equal(judgeHealth({ ...good, priceAgeMin: 200 }).ok, false);
  assert.equal(judgeHealth({ ...good, runAgeMin: null, runOk: null }).ok, false);
});

test("a long weekend is not a fault, a week without a session is", () => {
  assert.equal(judgeHealth({ ...good, scanAgeDays: 4 }).ok, true);
  assert.equal(judgeHealth({ ...good, scanAgeDays: 6 }).ok, false);
});

test("an old ranking is forgiven for the first hours of a new month only", () => {
  assert.equal(judgeHealth({ ...good, playsAsOf: "2026-10", hoursIntoMonth: 2 }).ok, true);
  const late = judgeHealth({ ...good, playsAsOf: "2026-10", hoursIntoMonth: 9 });
  assert.equal(late.ok, false);
  assert.match(late.checks.find((c) => c.id === "ranking")!.text, /should have replaced it/);
});

// Bug sweep 3: standing refusals (a gated host) are listed apart and do not fail the answer; a new failure does.
test("a run failed only by standing refusals is healthy, and says which steps are held", () => {
  const note = "via collect route · prices 247 (0.5 s) · growth any stopped: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08 (0.0 s) · options flow paused: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08 (0.0 s)";
  const h = judgeHealth({ ...good, runOk: false, runNote: note });
  assert.equal(h.ok, true);
  assert.equal(h.checks.find((c) => c.id === "steps")?.ok, true);
  const held = h.checks.find((c) => c.id === "standing-refusals");
  assert.equal(held?.ok, true);
  assert.match(held?.text ?? "", /2 steps are held by a standing refusal \(api\.nasdaq\.com; .*\): growth any, options flow\./);
});

test("a new failure beside the standing refusals fails the answer and is named", () => {
  const note = "growth any stopped: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08 (0.0 s) · sec figures failed: connect timeout (3.0 s)";
  const h = judgeHealth({ ...good, runOk: false, runNote: note });
  assert.equal(h.ok, false);
  assert.match(h.checks.find((c) => c.id === "steps")?.text ?? "", /1 step failed in its last run for a new reason: sec figures\./);
  assert.ok(h.checks.some((c) => c.id === "standing-refusals" && c.ok));
  // No note (older callers) or a note with no failed step that can be read: the stored flag decides, as before.
  assert.equal(judgeHealth({ ...good, runOk: false }).ok, false);
  assert.equal(judgeHealth({ ...good, runOk: false, runNote: "prices 247" }).ok, false);
  assert.equal(judgeHealth({ ...good, runOk: true, runNote: note }).checks.length, 5);
});

// dataaudit M1 (2026-12-12): the two once-a-day jobs wrote nothing for three days and nothing said so.
import { DAILY_VERDICT_LIMIT_HOURS, dailyVerdictCheck, lateCheckWord } from "./health.ts";
test("a once-a-day verdict past 36 hours is a fault, and the header chip says its age", () => {
  assert.equal(dailyVerdictCheck("daily-health-age", "The daily health check", 12).ok, true);
  const old = dailyVerdictCheck("daily-health-age", "The daily health check", 113);
  assert.equal(old.ok, false);
  assert.match(old.text, /last wrote a result 5 days ago \(limit 36 hours\): the daily job has missed a run/);
  assert.equal(dailyVerdictCheck("source-watch-age", "The daily source watch", null).ok, false);
  assert.equal(DAILY_VERDICT_LIMIT_HOURS, 36);
  assert.equal(lateCheckWord(12), null);
  assert.equal(lateCheckWord(40), "Check is a day late");
  assert.equal(lateCheckWord(113), "Check is 5 days old", "the chip said '1 to fix' from a five-day-old result");
  assert.equal(lateCheckWord(null), null);
});

// tabs32 (owner's header 2026-12-22): "3 steps failed in its last run for a new reason: crowd, props-book" named two
// steps. The count is of steps, so one step failing twice in the note is one step.
test("the steps check counts each failed step once", () => {
  const note = "crowd failed: timeout (3.0 s) · props-book failed: Kalshi 500 (1.0 s) · props-book failed: Polymarket 500 (1.0 s)";
  const h = judgeHealth({ ...good, runOk: false, runNote: note });
  const text = h.checks.find((c) => c.id === "steps")?.text ?? "";
  assert.match(text, /^2 steps failed in its last run for a new reason: crowd, props-book\./);
});
