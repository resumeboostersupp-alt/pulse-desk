// The GitHub jobs' last runs on Data status (assets2-b): cleaning the posted list, the newest run per workflow, the
// market-hours refresh's tally for the New York day, and the lines.
import assert from "node:assert/strict";
import { test } from "node:test";
import { REFRESH_WORKFLOW, cleanActionsRuns, refreshLine, runLine } from "./actions-runs.ts";

// Monday 2026-12-14, 2:40 PM ET = 19:40 UTC.
const now = Date.parse("2026-12-14T19:40:00Z");
const run = (workflow: string, iso: string, conclusion: string | null = "success", extra: Record<string, unknown> = {}) => ({ workflowName: workflow, createdAt: iso, status: conclusion ? "completed" : "in_progress", conclusion, event: "schedule", url: "https://github.com/o/r/actions/runs/123", ...extra });

test("a body that is not a list, or holds no usable run, stores nothing", () => {
  assert.equal(cleanActionsRuns({}, now), null);
  assert.equal(cleanActionsRuns([], now), null);
  assert.equal(cleanActionsRuns([{ workflowName: "x" }, null, 3], now), null);
});

test("the newest run of each workflow, by name; a bad URL is dropped, not stored", () => {
  const log = cleanActionsRuns([run("Watch", "2026-12-14T19:07:00Z"), run("Watch", "2026-12-14T18:37:00Z", "failure"), run("CI", "2026-12-14T19:00:00Z", "success", { event: "push", url: "javascript:alert(1)" })], now)!;
  assert.deepEqual(log.latest.map((r) => [r.workflow, r.conclusion]), [["CI", "success"], ["Watch", "success"]]);
  assert.equal(log.latest[0].url, null);
  assert.equal(log.latest[1].url, "https://github.com/o/r/actions/runs/123");
});

test("the refresh's tally counts completed runs on today's New York day only", () => {
  const log = cleanActionsRuns([run(REFRESH_WORKFLOW, "2026-12-14T19:35:00Z"), run(REFRESH_WORKFLOW, "2026-12-14T19:30:00Z", "failure"), run(REFRESH_WORKFLOW, "2026-12-14T19:39:00Z", null), run(REFRESH_WORKFLOW, "2026-12-12T20:00:00Z")], now)!;
  assert.deepEqual(log.refresh, { day: "2026-12-14", runs: 2, succeeded: 1, failed: 1 });
  assert.equal(refreshLine(log, now), "Market-hours refresh: last run 2:39 PM ET, still running (scheduled); 1 of 2 runs today succeeded, 1 failed. As of 2:40 PM ET.");
});

test("lines say the result and how the run started; an older day carries its date", () => {
  const r = cleanActionsRuns([run("Daily health", "2026-12-13T11:00:00Z", "success", { event: "workflow_dispatch" })], now)!.latest[0];
  assert.equal(runLine(r, now), "Daily health: last run Dec 13, 6:00 AM ET, succeeded (started by hand)");
  assert.equal(refreshLine(null, now), "Market-hours refresh: no run list stored yet (the Watch job stores one twice an hour).");
});

test("cicd3: a red Alerts send run is a failure like any other (it no longer ends red on purpose)", () => {
  const r = cleanActionsRuns([run("Alerts send", "2026-12-14T19:31:00Z", "failure")], now)!.latest[0];
  assert.equal(runLine(r, now), "Alerts send: last run 2:31 PM ET, failed (scheduled)");
});

test("jobs1: the last 24 hours' failed runs are kept with their branch, and judged red on main, amber elsewhere", async () => {
  const { cleanActionsRuns, failureItems } = await import("./actions-runs.ts");
  const now = Date.parse("2026-12-20T15:00:00Z");
  const run = (workflowName: string, h: number, conclusion: string, headBranch: string, id: number) => ({ workflowName, createdAt: new Date(now - h * 3_600_000).toISOString(), status: "completed", conclusion, event: "schedule", url: `https://github.com/o/r/actions/runs/${id}`, headBranch });
  const log = cleanActionsRuns([run("Backup", 2, "failure", "main", 1), run("Backup", 2, "failure", "main", 1), run("CI", 3, "failure", "builder/bets8", 2), run("CI", 30, "failure", "main", 3), run("Alerts send", 1, "failure", "main", 4), run("Watch", 1, "success", "main", 5), run("Sources", 4, "timed_out", "main", 6)], now)!;
  assert.deepEqual(log.failed24!.map((r) => r.url!.split("/").at(-1)), ["4", "1", "2", "6"], "newest first, deduplicated, 24 hours; Alerts send's red counts (cicd3)");
  const items = failureItems(log, now);
  assert.deepEqual(items.map((i) => [i.id, i.level]), [["failed-branch:ci", "amber"], ["failed:alerts-send", "red"], ["failed:backup", "red"], ["failed:sources", "red"]]);
  assert.match(items[0].text, /^CI failed 1 time in the last 24 hours on builder\/bets8 \(newest /);
  assert.deepEqual(failureItems({ ...log, storedAt: now - 4 * 3_600_000 }, now).at(-1)!.id, "failed:list-old");
  assert.deepEqual(failureItems(null, now), []);
});

test("cicd5: a job that failed and has succeeded on main since is amber; three failures stay red; CI's line names the test", async () => {
  const { failureItems } = await import("./actions-runs.ts");
  const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const r = (workflowName: string, h: number, conclusion: string, id: number, extra: Record<string, unknown> = {}) => ({ workflowName, createdAt: at(h), status: "completed", conclusion, event: "schedule", url: `https://github.com/o/r/actions/runs/${id}`, headBranch: "main", ...extra });
  const items = (list: unknown[]) => failureItems(cleanActionsRuns(list, now), now);
  const [well] = items([r("Watch", 3, "failure", 1), r("Watch", 1, "success", 2)]);
  assert.deepEqual([well.id, well.level], ["failed:watch", "amber"]);
  assert.match(well.text, /it has succeeded since \(1:40 PM ET\)\.$/);
  assert.equal(items([r("Watch", 1, "failure", 1), r("Watch", 3, "success", 2)])[0].level, "red", "the newest failed");
  assert.equal(items([r("Watch", 2, "failure", 1), r("Watch", 3, "failure", 2), r("Watch", 4, "failure", 3), r("Watch", 1, "success", 4)])[0].level, "red", "it keeps failing");
  assert.equal(items([r("CI", 2, "failure", 1), r("CI", 1, "success", 2, { headBranch: "builder/x" })])[0].level, "red", "another branch's success is not main's");
  assert.match(items([r("CI", 2, "failure", 1, { note: "ci-check: tier A sessions" })])[0].text, /: ci-check: tier A sessions\.$/);
});
