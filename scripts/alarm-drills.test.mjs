// cicd3 reliability drills (2026-12-20), run with every CI pass so a change that breaks an alarm path fails here:
//   (a) a failing check blocks main: ci-workflow.test.mjs (the required checks are real, unskippable jobs) and below
//       (the Health alert turns red, with the owner's steps, while main does not require them);
//   (b) a failed scheduled job opens an issue: the upkeep's rule, the real Health alert script and the issue plan, end
//       to end, and only one issue when the site's failed-run item names the same job;
//   (c) the dead-man's switch goes red when GitHub Actions is silent: the site's own rule and the health item the
//       header's Health pill reads (no GitHub job needed);
//   (d) a backup can be restored: backup-drill-lib.test.mjs (a real restore into a throwaway database) and the monthly
//       backup-restore-drill.yml, checked here to be timed, watched and kept off the live database.
//   node --test scripts/alarm-drills.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { failingState, mainRuleItems, readWorkflow, REQUIRED_CHECKS } from "./actions-upkeep-lib.mjs";
import { issuePlan } from "./health-issues-lib.mjs";

const alert = new URL("./health-alert.mjs", import.meta.url).pathname;
const wf = (f) => readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), "utf8");
const ruleset = [{ type: "deletion", parameters: {} }, { type: "required_status_checks", parameters: { strict_required_status_checks_policy: false, required_status_checks: REQUIRED_CHECKS.map((context) => ({ context, integration_id: 15368 })) } }];

/** Runs the real Health alert script in a fresh folder with the given inputs; returns its exit and the issue rows. */
function runAlert({ health = { checks: [] }, stalls = null, rules = ruleset }) {
  const dir = mkdtempSync(join(tmpdir(), "drill-"));
  writeFileSync(join(dir, "health.json"), JSON.stringify(health));
  writeFileSync(join(dir, "stalls.json"), JSON.stringify(stalls ?? { at: new Date().toISOString(), stalls: [], failing: [] }));
  if (rules !== undefined) writeFileSync(join(dir, "rules.json"), JSON.stringify(rules));
  const env = { ...process.env, GITHUB_STEP_SUMMARY: "" };
  delete env.HEALTH_ALERT_FAIL_ON_RED;
  const r = spawnSync(process.execPath, ["--experimental-strip-types", alert, join(dir, "health.json"), "200", join(dir, "state.json"), join(dir, "none.json"), join(dir, "stalls.json"), join(dir, "rules.json")], { cwd: dir, env, encoding: "utf8" });
  return { status: r.status, stderr: r.stderr, failing: JSON.parse(readFileSync(join(dir, "health-alert-failing.json"), "utf8")).failing };
}

test("drill (a): main without the required checks is red with the owner's steps; with them, nothing", () => {
  assert.deepEqual(mainRuleItems([]).map((i) => i.level), ["red"], "GitHub's answer today: no rules on main");
  assert.match(mainRuleItems([])[0].text, /ci-check and ci-safety/);
  assert.match(mainRuleItems([])[0].todo, /Require status checks to pass/);
  assert.equal(mainRuleItems([{ type: "required_status_checks", parameters: { required_status_checks: [{ context: "ci-check" }] } }])[0].level, "red", "one of two is not enough");
  assert.equal(mainRuleItems(ruleset)[0].level, "green");
  assert.equal(mainRuleItems(null)[0].level, "amber", "unreadable is not called safe");
  const off = runAlert({ rules: [] });
  assert.equal(off.status, 0);
  assert.deepEqual(off.failing.map((f) => f.id), ["job:main-protected"]);
  assert.deepEqual(issuePlan(off.failing, [], Date.now()).map((a) => a.op), ["open"]);
  assert.deepEqual(runAlert({}).failing, [], "protected main, healthy site: no issue");
  assert.match(wf("health-alert.yml"), /rules\/branches\/main" > main-rules\.json/);
  assert.match(wf("health-alert.yml"), /upkeep-stalls\.json main-rules\.json/);
});

test("drill (b): a scheduled job whose last 3 runs failed opens ONE issue, through the real Health alert script", () => {
  const now = Date.now();
  const crons = readWorkflow(wf("db-health.yml")).crons;
  assert.ok(crons.length, "db-health.yml is timed");
  const runs = [1, 25, 49].map((h) => ({ status: "completed", conclusion: "failure", created_at: new Date(now - h * 3_600_000).toISOString() }));
  const f = failingState(crons, runs, now);
  assert.equal(f?.why, "last-3-failed");
  const stalls = { at: new Date(now).toISOString(), stalls: [], failing: [{ file: "db-health.yml", name: readWorkflow(wf("db-health.yml")).name, why: f.why, hours: f.hours, url: "https://github.com/o/r/actions/runs/1" }] };
  const one = runAlert({ stalls });
  assert.equal(one.status, 0, one.stderr);
  assert.deepEqual(one.failing.map((r) => [r.id, r.level]), [["actions:failed:database-health", "red"]]);
  const plan = issuePlan(one.failing, [], now);
  assert.deepEqual(plan.map((a) => a.op), ["open"]);
  assert.match(plan[0].title, /actions:failed:database-health/);
  // The site's own failed-run item for the same job (jobs1) is the same problem: still one issue.
  const health = { checks: [], actions: { failed: [{ id: "failed:database-health", level: "red", text: "Database health failed 3 times in the last 24 hours on main." }] } };
  const both = runAlert({ health, stalls });
  assert.deepEqual(both.failing.map((r) => r.id), ["actions:failed:database-health"]);
  assert.match(both.failing[0].text, /failed 3 times in the last 24 hours .* is failing: its last 3 runs failed/);
  // Next run, still red: the open issue is updated (no new e-mail), never a second one.
  assert.deepEqual(issuePlan(both.failing, [{ number: 7, state: "open", body: plan[0].body }], now).map((a) => a.op), ["update"]);
  // The issue goes to the repository owner: the step passes the owner as assignee.
  assert.match(readFileSync(new URL("./health-issues.mjs", import.meta.url), "utf8"), /assignees: \[env\.GITHUB_REPOSITORY_OWNER\]/);
});

test("drill (b): the issue path runs even when an earlier step failed, and every timed job is watched", () => {
  const ha = wf("health-alert.yml");
  assert.match(ha, /- name: Keep one issue per red item\n\s+if: always\(\)/);
  assert.match(wf("actions-upkeep.yml"), /cron: "\*\/15 \* \* \* \*"/);
});

test("drill (c): GitHub Actions silent for over 3 hours turns the site's own health red, which the header's pill reads", async () => {
  const { actionsSilence, QUIET_RED_HOURS } = await import("../src/lib/actions-silence.ts");
  const { healthItems } = await import("../src/lib/site-health.ts");
  const now = Date.now();
  const ago = (h) => now - h * 3_600_000;
  const fine = actionsSilence({ storedAt: ago(0.4), latest: [{ workflow: "Health alert", at: ago(1) }] }, [new Date(ago(0.2)).toISOString()], now);
  assert.equal(fine.level, "green");
  const silent = actionsSilence({ storedAt: ago(QUIET_RED_HOURS + 1), latest: [{ workflow: "Health alert", at: ago(QUIET_RED_HOURS + 2) }] }, [new Date(ago(QUIET_RED_HOURS + 1)).toISOString()], now);
  assert.equal(silent.level, "red");
  assert.match(silent.text, /silent for 4 hours/);
  const items = healthItems({ checks: [], clock: { level: "green", text: "ok", actions: silent } });
  assert.deepEqual(items.filter((i) => i.level === "red").map((i) => i.id), ["job:github-silent"]);
  assert.equal(healthItems({ checks: [], clock: { level: "green", text: "ok", actions: fine } }).filter((i) => i.id === "job:github-silent").length, 0);
});

test("drill (d): the restore drill is monthly, restartable, watched as a rare job, and has no way to the live database", () => {
  const text = wf("backup-restore-drill.yml");
  const d = readWorkflow(text);
  assert.ok(d.crons.length && d.dispatch, "timed, and the upkeep can start it again");
  const runs = [{ status: "completed", conclusion: "failure", created_at: new Date().toISOString() }];
  assert.equal(failingState(d.crons, runs, Date.now())?.why, "latest-failed", "one red monthly run is an issue at once");
  assert.doesNotMatch(text, /DATABASE_URL: \$\{\{|secrets\.DATABASE_URL|CRON_SECRET/, "no live database, no site call");
  assert.match(text, /DRILL_DATABASE_URL: postgres:\/\/postgres@localhost:5432\/postgres/);
  assert.match(text, /image: postgres:\d+/);
  assert.match(text, /node scripts\/backup-restore-drill\.mjs drill\/out/);
});
