import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { cronField, firesBetween, isDue, lastFire, parseCron, readWorkflow, runWord, GRACE_MIN } from "./actions-upkeep-lib.mjs";

const T = (iso) => Date.parse(iso);

test("cron fields: lists, steps, ranges", () => {
  assert.deepEqual([...cronField("7,37", 0, 59)], [7, 37]);
  assert.deepEqual([...cronField("*/15", 0, 59)], [0, 15, 30, 45]);
  assert.deepEqual([...cronField("1-5", 0, 6)], [1, 2, 3, 4, 5]);
  assert.deepEqual([...cronField("*/2", 0, 23)].length, 12);
  assert.throws(() => cronField("x", 0, 59));
  assert.throws(() => parseCron("1 2 3"));
});

test("lastFire: the half-hourly Watch, a weekday-only job early on a Monday, the two-hourly alert", () => {
  assert.equal(lastFire(["7,37 * * * *"], T("2026-12-14T03:20:30Z")), T("2026-12-14T03:07:00Z"));
  // 2026-12-14 03:00 UTC is early Monday: the weekday job last fired on Friday the 11th.
  assert.equal(lastFire(["40 23 * * 1-5", "55 13 * * 1-5"], T("2026-12-14T03:00:00Z")), T("2026-12-11T23:40:00Z"));
  assert.equal(lastFire(["50 */2 * * *"], T("2026-12-14T03:06:00Z")), T("2026-12-14T02:50:00Z"));
  assert.equal(lastFire(["0 0 1 1 *"], T("2026-12-14T03:06:00Z")), null);
});

test("firesBetween: a week of the half-hourly job is 336 starts; the daily job 7", () => {
  const to = T("2026-12-14T03:00:00Z");
  const from = to - 7 * 86_400_000;
  assert.equal(firesBetween(["7,37 * * * *"], from, to).length, 336);
  assert.equal(firesBetween(["40 13 * * *"], from, to).length, 7);
});

test("isDue: GitHub gets its grace; any run at or after the fire time counts", () => {
  const fire = T("2026-12-14T02:50:00Z");
  assert.equal(isDue(fire, null, fire + (GRACE_MIN - 1) * 60_000), false, "inside the grace");
  assert.equal(isDue(fire, null, fire + (GRACE_MIN + 1) * 60_000), true, "never run");
  assert.equal(isDue(fire, T("2026-12-14T00:50:00Z"), fire + 20 * 60_000), true, "last run before the fire");
  assert.equal(isDue(fire, T("2026-12-14T02:55:00Z"), fire + 20 * 60_000), false, "a run since");
  assert.equal(isDue(fire, T("2026-12-14T02:49:00Z"), fire + 20 * 60_000), false, "a run a minute early counts");
  assert.equal(isDue(null, null, fire), false);
});

test("readWorkflow reads every workflow in the repository, and every cron line parses", () => {
  const dir = new URL("../.github/workflows/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".yml"));
  assert.ok(files.length >= 10);
  for (const f of files) {
    const w = readWorkflow(readFileSync(new URL(f, dir), "utf8"));
    assert.ok(w.name, `${f} has a name`);
    for (const c of w.crons) assert.doesNotThrow(() => parseCron(c), `${f}: ${c}`);
    // Every timed workflow can be started by hand, so the upkeep can catch it up.
    if (w.crons.length) assert.ok(w.dispatch, `${f} is timed and has workflow_dispatch`);
  }
  const watch = readWorkflow(readFileSync(new URL("collect.yml", dir), "utf8"));
  assert.deepEqual(watch, { name: "Watch", crons: ["7,37 * * * *"], dispatch: true });
});

test("runWord: a run's state in one word", () => {
  assert.equal(runWord({ status: "in_progress" }), "running");
  assert.equal(runWord({ status: "completed", conclusion: "failure" }), "failure");
  assert.equal(runWord(null), "never run");
});

// ops1 (2026-12-19): stalls and the Health alert's items.
import { cadenceMs, stalledSince, stallItems, STALL_FILE_LIMIT_HOURS } from "./actions-upkeep-lib.mjs";

test("cadence: the longest gap between fires over the week; weekly jobs have none", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  assert.equal(cadenceMs(["48 * * * *"], now), 3_600_000);
  assert.equal(cadenceMs(["0 22 * * 1-5"], now), 3 * 86_400_000, "a weekday job's weekend gap");
  assert.equal(cadenceMs(["0 6 * * 0"], now), null);
});

test("stalled: no run for over twice the cadence; a dropped start or two is not a stall", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  const H = 3_600_000;
  assert.equal(stalledSince(["48 * * * *"], now - 1.5 * H, now), null, "an hourly job 90 minutes quiet: the upkeep's business");
  assert.equal(stalledSince(["48 * * * *"], now - 3 * H, now), null, "three hours quiet: GitHub's usual dropped starts, under the 6-hour floor");
  assert.ok(Math.abs(stalledSince(["48 * * * *"], now - 7 * H, now) - 7) < 1e-9, "seven hours quiet: stalled");
  assert.ok(Math.abs(stalledSince(["7,37 * * * *"], now - 6.5 * H, now) - 6.5) < 1e-9, "the collector, six and a half hours quiet: stalled");
  assert.equal(stalledSince(["0 22 * * 1-5"], Date.parse("2026-12-18T22:01:00Z"), now), null);
  assert.equal(stalledSince(["0 6 * * 0"], Date.parse("2026-12-13T06:02:00Z"), now), null, "weekly: ran after its last fire");
  assert.equal(stalledSince(["0 6 * * 0"], Date.parse("2026-12-06T06:02:00Z"), Date.parse("2026-12-14T07:00:00Z")), null, "weekly: one hour past its fire is not yet a stall");
  assert.ok(stalledSince(["0 6 * * 0"], Date.parse("2026-12-06T06:02:00Z"), Date.parse("2026-12-16T07:00:00Z")) > 48, "weekly: two days past its fire with no run");
  assert.equal(stalledSince(["48 * * * *"], null, now), null, "never run, its first fire 12 minutes ago: the upkeep's turn first");
  assert.equal(stalledSince(["48 * * * *"], null, now + 0.5 * H), Infinity, "never run, a fire 42 minutes past");
  assert.equal(stalledSince([], null, now), null, "no schedule: never stalled");
});

test("jobs1: a job firing twice one evening a week is weekly, not hourly (the weekly digest read stalled at 131 hours)", () => {
  const digest = ["2 22 * * 0", "2 23 * * 0"];
  const now = Date.parse("2026-12-20T03:01:00Z");
  assert.equal(cadenceMs(digest, now), null, "weekly: judged by lookback");
  assert.equal(stalledSince(digest, Date.parse("2026-12-14T15:34:40Z"), now), null, "ran after its last fire: not stalled");
  assert.ok(stalledSince(digest, Date.parse("2026-12-06T23:03:00Z"), Date.parse("2026-12-16T07:00:00Z")) > 48, "a whole Sunday missed and two days past: stalled");
  assert.equal(cadenceMs(["0 22 * * 1-5"], now), 3 * 86_400_000, "a weekday job keeps its weekend gap");
  const stalled = stallItems({ at: new Date(now).toISOString(), stalls: [{ file: "a.yml", name: "A", hours: 9, action: "STALLED: no run for 9 hours" }, { file: "b.yml", name: "B", hours: 9, action: "started: due 2026-12-20T02:37Z, no run since; STALLED" }] }, now);
  assert.doesNotMatch(stalled[0].text, /upkeep started it/, "no claim that the upkeep asked when it did not");
  assert.match(stalled[1].text, /upkeep started it again/);
});

test("the Health alert's stall items: one red per stalled job; a missing or old file says the upkeep itself is not running", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  const fresh = stallItems({ at: new Date(now - 3_600_000).toISOString(), stalls: [{ file: "collect.yml", name: "Collect", hours: 5.2 }, { file: "x.yml", name: "X", never: true }] }, now);
  assert.deepEqual(fresh.map((i) => [i.id, i.level, i.group]), [["stall:collect.yml", "red", "jobs"], ["stall:x.yml", "red", "jobs"]]);
  assert.match(fresh[0].text, /"Collect" has not run for 5 hours/);
  assert.match(fresh[1].text, /has never run/);
  assert.deepEqual(stallItems({ at: new Date(now).toISOString(), stalls: [] }, now), []);
  assert.deepEqual(stallItems(null, now).map((i) => i.id), ["job:actions-upkeep"]);
  assert.match(stallItems({ at: new Date(now - (STALL_FILE_LIMIT_HOURS + 1) * 3_600_000).toISOString(), stalls: [] }, now)[0].text, /last reported 4 hours ago/);
});

// cicd2 (CI/CD audit 2 item 4): a job that keeps failing is red, not only a job that stops running.
import { failingItems, failingState } from "./actions-upkeep-lib.mjs";
// A fixed time 35 minutes after the hourly job's :05 fire, so "never succeeded" is past GitHub's grace on every run.
const NOW_C2 = Date.parse("2026-12-16T14:40:00Z");

test("failing: the last 3 finished runs failed; cancelled runs do not count; old hand-run failures are history", () => {
  const now = NOW_C2;
  const run = (hoursAgo, conclusion) => ({ status: "completed", conclusion, created_at: new Date(now - hoursAgo * 3_600_000).toISOString() });
  const daily = ["3 22 * * *"];
  assert.equal(failingState(daily, [run(1, "failure"), run(25, "failure"), run(49, "timed_out"), run(73, "success")], now).why, "last-3-failed");
  assert.equal(failingState(daily, [run(1, "failure"), run(2, "cancelled"), run(25, "failure"), run(26, "success")], now), null);
  assert.equal(failingState([], [run(1, "failure"), run(2, "failure"), run(3, "failure")], now).why, "last-3-failed", "event-started jobs (CI on main) too");
  assert.equal(failingState([], [run(24 * 8, "failure"), run(24 * 9, "failure"), run(24 * 10, "failure")], now), null);
  assert.equal(failingState(daily, [], now), null);
  assert.equal(failingState(daily, [{ status: "in_progress", conclusion: null, created_at: new Date(now).toISOString() }], now), null);
});

test("failing: no success for over twice the cadence, though it runs (green, red, green is fine)", () => {
  const now = NOW_C2;
  const run = (hoursAgo, conclusion) => ({ status: "completed", conclusion, created_at: new Date(now - hoursAgo * 3_600_000).toISOString() });
  const hourly = ["5 * * * *"];
  // Runs every hour, fails twice, succeeds in between: fine.
  assert.equal(failingState(hourly, [run(1, "failure"), run(2, "success"), run(3, "failure")], now), null);
  // Failed, cancelled, failed for 9 hours (over the 6-hour floor): no success.
  const st = failingState(hourly, [run(1, "failure"), run(3, "cancelled"), run(5, "failure"), run(9.5, "success")], now);
  assert.equal(st.why, "no-success");
  assert.ok(st.hours > 9);
  assert.equal(failingState(hourly, [run(1, "failure"), run(2, "cancelled")], now).why, "no-success", "none of the runs read succeeded");
});

test("failing: a weekly job (the backup) is red as soon as its newest run failed, until the next success", () => {
  const now = NOW_C2;
  const run = (hoursAgo, conclusion) => ({ status: "completed", conclusion, created_at: new Date(now - hoursAgo * 3_600_000).toISOString() });
  const weekly = ["3 6 * * 0"];
  assert.equal(failingState(weekly, [run(2, "failure"), run(170, "success")], now).why, "latest-failed");
  assert.equal(failingState(weekly, [run(2, "success"), run(170, "failure")], now), null);
  const backup = readWorkflow(readFileSync(new URL("../.github/workflows/backup.yml", import.meta.url), "utf8"));
  assert.ok(backup.crons.length, "backup.yml is timed");
  assert.equal(failingState(backup.crons, [run(2, "failure")], now).why, "latest-failed", "the backup's own schedule is weekly or rarer");
});

test("failing items: one red per workflow, an issue key of its own, words for each reason; an old file gives none", () => {
  const items = failingItems({ at: "x", failing: [{ file: "backup.yml", name: "Weekly backup", why: "latest-failed", hours: 170.2, url: "https://github.com/o/r/actions/runs/1" }, { file: "db-health.yml", name: "Database health", why: "no-success", hours: null }] });
  assert.deepEqual(items.map((i) => [i.id, i.level, i.group]), [["actions:failed:weekly-backup", "red", "jobs"], ["actions:failed:database-health", "red", "jobs"]]);
  assert.match(items[0].text, /Weekly backup.*latest run failed.*170 hours ago.*runs\/1/);
  assert.match(items[1].text, /not succeeded for over twice its schedule \(none of its recent runs succeeded\)/);
  assert.deepEqual(failingItems({ at: "x", stalls: [] }), []);
  assert.deepEqual(failingItems(null), []);
});

// cicd3: one problem, one issue. The site's failed-run item (jobs1, last 24 hours) and the upkeep's failing item
// (cicd2) name the same job with the same id, and are merged before the issue step.
import { jobSlug, oneIssuePerJob } from "./actions-upkeep-lib.mjs";

test("one issue per job: the site's failed-run id and the upkeep's failing id agree, and merge into one item", async () => {
  const { cleanActionsRuns, failureItems } = await import("../src/lib/actions-runs.ts");
  const now = Date.now();
  const iso = (h) => new Date(now - h * 3_600_000).toISOString();
  const log = cleanActionsRuns([{ workflowName: "Database health", createdAt: iso(1), status: "completed", conclusion: "failure", event: "schedule", url: "https://github.com/o/r/actions/runs/9", headBranch: "main" }, { workflowName: ".github/workflows/unnamed.yml", createdAt: iso(1), status: "completed", conclusion: "failure", event: "schedule", url: "https://github.com/o/r/actions/runs/8", headBranch: "main" }], now);
  const site = failureItems(log, now).map((f) => ({ id: `actions:${f.id}`, group: "jobs", level: f.level, text: f.text, todo: "site" }));
  const upkeep = failingItems({ at: iso(0), failing: [{ file: "db-health.yml", name: "Database health", why: "last-3-failed", hours: 50 }, { file: "unnamed.yml", name: null, why: "last-3-failed", hours: 50 }] });
  assert.deepEqual(upkeep.map((i) => i.id).sort(), site.map((i) => i.id).sort(), "same ids, a workflow with no name: line too");
  const merged = oneIssuePerJob([...site, { id: "check:prices", group: "site", level: "green", text: "ok" }, ...upkeep]);
  assert.deepEqual(merged.map((i) => i.id).sort(), ["actions:failed:database-health", "actions:failed:github-workflows-unnamed-yml", "check:prices"]);
  const db = merged.find((i) => i.id === "actions:failed:database-health");
  assert.match(db.text, /^Database health failed 1 time in the last 24 hours on main .* The job "Database health" is failing: its last 3 runs failed/);
  assert.equal(db.todo, "site", "the first item's words lead");
  assert.equal(oneIssuePerJob([{ id: "a", level: "amber", text: "x" }, { id: "a", level: "red", text: "x" }]).length, 1);
  assert.equal(oneIssuePerJob([{ id: "a", level: "amber", text: "x" }, { id: "a", level: "red", text: "x" }])[0].level, "red", "the worse level wins; a repeated text is kept once");
  assert.equal(jobSlug("Health alert", "health-alert.yml"), "health-alert");
});

// cicd3: the kept state never becomes the entry GitHub's cache eviction takes.
import { BRANCH_CACHE_IDLE_DAYS, cachePlan, KEEP_STATE_COPIES, MAX_CACHE_DELETES } from "./actions-upkeep-lib.mjs";

test("cache clean-up: old state copies and idle branch caches go; main's newest state, npm and model caches stay", () => {
  const now = Date.now();
  const at = (h) => new Date(now - h * 3_600_000).toISOString();
  let id = 0;
  const c = (key, ref, h, used = h, size = 1000) => ({ id: ++id, key, ref, created_at: at(h), last_accessed_at: at(used), size_in_bytes: size });
  const state = [5, 4, 3, 2, 1].map((h) => c(`health-alert-state-5059${h}000000`, "refs/heads/main", h));
  const branchState = c("db-size-50580000000", "refs/heads/builder/x", 30, 30);
  const npmMain = c("node-cache-Linux-x64-npm-7fce4abc", "refs/heads/main", 500, 500, 98e6);
  const model = c("hf-sentiment4-score-v3", "refs/heads/main", 900, 900, 342e6);
  const idleBranch = c("hf-sentiment4-eval-v2", "refs/heads/builder/sentiment4", 200, 24 * (BRANCH_CACHE_IDLE_DAYS + 1), 1.4e9);
  const busyBranch = c("node-cache-Linux-x64-npm-91642def", "refs/heads/builder/y", 200, 2, 100e6);
  const plan = cachePlan([...state, branchState, npmMain, model, idleBranch, busyBranch], now);
  const gone = new Set(plan.remove.map((x) => x.id));
  assert.deepEqual(state.filter((x) => !gone.has(x.id)).map((x) => x.key), state.slice(-KEEP_STATE_COPIES).map((x) => x.key), "the newest copies stay");
  assert.ok(gone.has(idleBranch.id) && !gone.has(busyBranch.id), "idle branch cache goes, a used one stays");
  assert.ok(!gone.has(npmMain.id) && !gone.has(model.id), "main's own caches are never touched");
  assert.ok(!gone.has(branchState.id), "a branch's only state copy is kept until idle");
  assert.equal(plan.bytes, 2 * 1000 + 1.4e9);
  const many = Array.from({ length: 100 }, (_, i) => c(`filings-state-${50000000 + i}`, "refs/heads/main", 200 - i));
  assert.equal(cachePlan(many, now).remove.length, MAX_CACHE_DELETES, "bounded per pass, oldest first");
  assert.equal(cachePlan(many, now).remove[0].key, "filings-state-50000000");
  assert.deepEqual(cachePlan(null, now).remove, []);
});

test("the upkeep cleans the cache only with its own token's write access, once an hour", () => {
  const yml = readFileSync(new URL("../.github/workflows/actions-upkeep.yml", import.meta.url), "utf8");
  assert.match(yml, /actions: write/);
  const src = readFileSync(new URL("./actions-upkeep.mjs", import.meta.url), "utf8");
  assert.match(src, /getUTCMinutes\(\) < 15/);
  assert.match(src, /\/actions\/caches\/\$\{c\.id\}`, \{ method: "DELETE" \}/);
});
