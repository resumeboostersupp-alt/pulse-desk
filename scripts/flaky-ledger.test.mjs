// cicd4 (2026-12-20): the nightly flaky-test ledger (scripts/flaky-ledger-lib.mjs, .github/workflows/flaky-ledger.yml).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { failingTests, flakeEvents, ledger, ledgerMarkdown, issueBody, kindOf, FLAKE_ISSUE_COUNT, FLAKE_WINDOW_DAYS, RUNS_READ } from "./flaky-ledger-lib.mjs";

const NOW = Date.parse("2027-02-01T12:00:00Z");
const at = (d) => new Date(NOW - d * 86_400_000).toISOString();
const job = (name, conclusion, failed = []) => ({ name, conclusion, failed });
const run = (id, sha, days, jobs, attempt = 1) => ({ id, attempt, sha, at: at(days), url: `r/${id}${attempt > 1 ? `/a${attempt}` : ""}`, jobs });

test("failing test names from a TAP or spec log, with Actions timestamps; file lines and headings left out", () => {
  const log = [
    "2026-12-20T14:35:27.1Z TAP version 13",
    "2026-12-20T14:35:27.2Z # Subtest: the board sorts",
    "2026-12-20T14:35:27.3Z not ok 4 - the board sorts",
    "2026-12-20T14:35:27.3Z     not ok 1 - inner case",
    "2026-12-20T14:35:27.4Z not ok 9 - src/lib/board.test.ts",
    "2026-12-20T14:35:27.4Z ok 5 - fine",
    "2026-12-20T14:35:27.5Z not ok 6 - skipped one # SKIP no data",
    "✖ failing tests:",
    "✖ a spec name (12.5ms)",
    "2026-12-20T14:35:27.4Z not ok 4 - the board sorts",
  ].join("\n");
  assert.deepEqual(failingTests(log), ["the board sorts", "inner case", "a spec name"]);
  assert.deepEqual(failingTests(""), []);
  assert.equal(kindOf("ci-tests (3)"), "ci-tests");
  assert.equal(kindOf("clock-ahead"), "clock-ahead");
});

test("a flake: failed, then passed on the same commit in the same kind of job (a later run or attempt)", () => {
  const ev = flakeEvents([
    run(1, "aaa", 3, [job("ci-tests (1)", "failure", ["t1"]), job("ci-tests (2)", "success")]),
    run(1, "aaa", 2.9, [job("ci-tests (1)", "success"), job("ci-tests (2)", "success")], 2),
    // Failed and failed again: no flake (a real failure).
    run(3, "bbb", 2, [job("ci-tests (1)", "failure", ["t2"])]),
    run(4, "bbb", 1.9, [job("ci-tests (1)", "failure", ["t2"])]),
    // Failed under the moved clock, passed in ci-tests: a time bomb, not a flake.
    run(5, "ccc", 2, [job("clock-ahead (1)", "failure", ["t3"]), job("ci-tests (1)", "success")]),
    // The later run was cancelled before the tests finished: proves nothing.
    run(6, "ddd", 2, [job("ci-tests (1)", "failure", ["t4"])]),
    run(7, "ddd", 1.9, [job("ci-tests (1)", "cancelled")]),
    // Another test failed in the later run, this one passed: still a flake of t5.
    run(8, "eee", 2, [job("ci-tests (1)", "failure", ["t5"])]),
    run(9, "eee", 1.9, [job("ci-tests (1)", "failure", ["t6"]), job("ci-tests (2)", "success")]),
    // A pass first, then a failure: not a flake by this rule (the failure is the last word).
    run(10, "fff", 2, [job("ci-tests (1)", "success")]),
    run(11, "fff", 1.9, [job("ci-tests (1)", "failure", ["t7"])]),
  ]);
  assert.deepEqual(ev.map((e) => [e.test, e.kind, e.sha, e.failedIn, e.passedIn]), [
    ["t1", "ci-tests", "aaa", "r/1", "r/1/a2"],
    ["t5", "ci-tests", "eee", "r/8", "r/9"],
  ]);
});

test("ledger counts per test, the 7-day window, and the issue line at 3", () => {
  const ev = [];
  for (const d of [1, 2, 3]) ev.push({ test: "often", kind: "ci-tests", sha: `s${d}`, failedIn: `r/${d}`, passedIn: "x", at: at(d) });
  for (const d of [1, 10, 20]) ev.push({ test: "spread", kind: "ci-tests", sha: `q${d}`, failedIn: `q/${d}`, passedIn: "x", at: at(d) });
  const l = ledger(ev, NOW);
  assert.deepEqual(l.rows.map((r) => [r.test, r.recent, r.total]), [["often", 3, 3], ["spread", 1, 3]]);
  assert.deepEqual(l.alarm.map((r) => r.test), ["often"], "3 in 7 days opens the issue; 3 spread over 20 days does not");
  assert.equal(FLAKE_ISSUE_COUNT, 3);
  assert.equal(FLAKE_WINDOW_DAYS, 7);
  assert.equal(RUNS_READ, 200);
  const md = ledgerMarkdown(l, { runsRead: 200, from: "a", to: "b" });
  assert.match(md, /## Flaky tests: 2 tests failed and then passed on the same commit/);
  assert.match(md, /\| often \| 3 \| 3 \| ci-tests \|/);
  assert.match(md, /1 test at or over 3 flakes in 7 days/);
  assert.match(issueBody(l, "u"), /- often: 3 in 7 days \(ci-tests\)/);
  assert.match(ledgerMarkdown(ledger([], NOW), { runsRead: 200, from: "a", to: "b" }), /## Flaky tests: none/);
});

test("the workflow runs nightly, can be started by hand, reads Actions and writes issues only", () => {
  const wf = readFileSync(new URL("../.github/workflows/flaky-ledger.yml", import.meta.url), "utf8");
  assert.match(wf, /schedule:\n\s+- cron: "\d+ \d+ \* \* \*"/);
  assert.match(wf, /workflow_dispatch:/);
  assert.match(wf, /permissions:\n\s+contents: read\n\s+actions: read\n\s+issues: write\n/);
  assert.match(wf, /node scripts\/flaky-ledger\.mjs/);
  const script = readFileSync(new URL("./flaky-ledger.mjs", import.meta.url), "utf8");
  assert.match(script, /labels=\$\{LABEL\}&state=open/, "one open issue: a comment when one is open");
  assert.match(script, /assignees\[\]=\$\{env\.GITHUB_REPOSITORY_OWNER\}/, "assigned, so it reaches the owner");
});
