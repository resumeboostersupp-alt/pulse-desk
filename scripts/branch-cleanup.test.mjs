// cicd4 (2026-12-20): the weekly builder-branch clean-up (scripts/branch-cleanup-lib.mjs, .github/workflows/branch-cleanup.yml).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanupPlan, cherryInMain, landedInMain, summaryMarkdown, NEVER, IDLE_DAYS, MAX_DELETES } from "./branch-cleanup-lib.mjs";

const NOW = Date.parse("2027-01-10T00:00:00Z");
const ago = (d) => new Date(NOW - d * 86_400_000).toISOString();
const sha = (c) => c.repeat(40);
const b = (name, days, inMain = "ancestor", s = sha("a")) => ({ name, sha: s, committedAt: ago(days), inMain });

test("deletes only builder branches in main and idle 7 days; never the integrator, an open PR's branch or anything else", () => {
  const plan = cleanupPlan(
    [
      b("builder/old-merged", 30),
      b("builder/old-am", 9, "patches", sha("b")),
      b("builder/fresh", 2),
      b("builder/edge", IDLE_DAYS - 0.01),
      b("builder/unmerged", 40, false),
      b("builder/integrator", 400),
      b("builder/with-pr", 30),
      b("main", 400),
      b("dependabot/npm/x", 400),
      { name: "builder/bad-sha", sha: "zz", committedAt: ago(30), inMain: "ancestor" },
      { name: "builder/bad-date", sha: sha("c"), committedAt: "not a date", inMain: "ancestor" },
    ],
    { nowMs: NOW, openHeads: ["builder/with-pr"] },
  );
  assert.deepEqual(plan.remove.map((r) => r.name), ["builder/old-merged", "builder/old-am"], "oldest first");
  assert.deepEqual(plan.remove.map((r) => r.idleDays), [30, 9]);
  const why = Object.fromEntries(plan.keep.map((k) => [k.name, k.why]));
  assert.equal(why["builder/integrator"], "never removed");
  assert.equal(why["builder/with-pr"], "has an open pull request");
  assert.equal(why["builder/unmerged"], "has work main does not have");
  assert.match(why["builder/fresh"], /last commit 2\.0 days ago \(under 7\)/);
  assert.match(why["builder/edge"], /under 7/);
  assert.equal(plan.keep.find((k) => k.name === "builder/fresh").eligibleFrom, new Date(NOW + 5 * 86_400_000).toISOString().slice(0, 10), "when it can go");
  assert.equal(plan.keep.find((k) => k.name === "builder/unmerged").eligibleFrom, undefined);
  assert.equal(why["builder/bad-sha"], "no readable tip");
  assert.equal(why["builder/bad-date"], "no readable commit date");
  assert.ok(!("main" in why) && !("dependabot/npm/x" in why), "branches outside builder/ are never even listed");
  assert.deepEqual(NEVER, ["builder/integrator"]);
});

test("at most MAX_DELETES a run; the rest wait", () => {
  const many = Array.from({ length: MAX_DELETES + 5 }, (_, i) => b(`builder/x${String(i).padStart(3, "0")}`, 10 + i));
  const plan = cleanupPlan(many, { nowMs: NOW });
  assert.equal(plan.remove.length, MAX_DELETES);
  assert.equal(plan.later.length, 5);
  assert.equal(plan.remove[0].name, `builder/x${String(MAX_DELETES + 4).padStart(3, "0")}`, "the oldest go first");
});

test("git cherry: in main only when no commit is marked +", () => {
  assert.equal(cherryInMain(`- ${sha("a")}\n- ${sha("b")}\n`), true);
  assert.equal(cherryInMain(""), true, "no commit of its own");
  assert.equal(cherryInMain(`- ${sha("a")}\n+ ${sha("b")}\n`), false);
});

test("the summary lists every deleted branch with its tip, and says a dry run deletes nothing", () => {
  const plan = cleanupPlan([b("builder/old", 30), b("builder/fresh", 1)], { nowMs: NOW });
  const dry = summaryMarkdown(plan, { dryRun: true, total: 2 });
  assert.match(dry, /dry run: nothing deleted/);
  assert.match(dry, /\| builder\/old \| aaaaaaaaaaaa \| \d{4}-\d{2}-\d{2} \(30 d\) \| ancestor \|/);
  assert.match(dry, /### Kept \(1\)/);
  assert.match(dry, /Already in main, kept only for the 7 days: 1 from 2027-01-16\./);
  const real = summaryMarkdown(plan, { dryRun: false, deleted: ["builder/old"], failed: [], total: 2 });
  assert.match(real, /Deleted 1\./);
  assert.match(real, /git push origin <tip>:refs\/heads\/<name>/);
});

test("the workflow: weekly, a dry-run input that is on by default, deletes through the API only, never pushes", () => {
  const wf = readFileSync(new URL("../.github/workflows/branch-cleanup.yml", import.meta.url), "utf8");
  assert.match(wf, /schedule:\n\s+- cron: "\d+ \d+ \* \* \d"/, "once a week");
  assert.match(wf, /dry_run:\n(?:\s+[a-z_]+: [^\n]+\n)*\s+default: true/);
  assert.match(wf, /fetch-depth: 0/, "a full clone: ancestry and patches are read from git");
  assert.match(wf, /persist-credentials: false/, "the checkout keeps no token for git");
  assert.doesNotMatch(wf.replace(/#.*$/gm, ""), /git push|git commit/);
  // The DRY_RUN expression, evaluated by hand for the three ways it starts.
  assert.match(wf, /DRY_RUN: \$\{\{ \(github\.event_name == 'schedule' \|\| \(github\.event_name == 'workflow_dispatch' && inputs\.dry_run == false\)\) && 'false' \|\| 'true' \}\}/);
  const script = readFileSync(new URL("./branch-cleanup.mjs", import.meta.url), "utf8");
  assert.equal([...script.matchAll(/"-X", "DELETE"/g)].length, 1, "one delete call");
  assert.match(script, /`repos\/\$\{repo\}\/git\/refs\/heads\/\$\{r\.name/, "it deletes only refs the plan chose");
  assert.match(script, /process\.env\.DRY_RUN !== "false"/, "anything but an explicit false is a dry run");
  assert.doesNotMatch(script.replace(/^\s*\/\/.*$/gm, "").replace(/git push origin <tip>/g, ""), /\bgit\b[^\n]*\bpush\b|"push"/, "it never pushes");
});

test("landed by git am: every own commit's author time and subject is in main's history", () => {
  const main = "2026-12-19T10:00:00-05:00\tcicd3 a: x\n2026-12-19T11:00:00-05:00\tcicd3 b: y\n";
  assert.equal(landedInMain("2026-12-19T10:00:00-05:00\tcicd3 a: x\n", main), true);
  assert.equal(landedInMain(["2026-12-19T10:00:00-05:00\tcicd3 a: x", "2026-12-19T11:00:00-05:00\tcicd3 b: y"], new Set(main.split("\n"))), true);
  assert.equal(landedInMain("2026-12-19T10:00:01-05:00\tcicd3 a: x\n", main), false, "another second is another commit");
  assert.equal(landedInMain("2026-12-19T10:00:00-05:00\tcicd3 a: x, amended\n", main), false);
  assert.equal(landedInMain("2026-12-19T10:00:00-05:00\tcicd3 a: x\n2026-12-20T09:00:00-05:00\twip\n", main), false, "one commit not landed keeps the branch");
  assert.equal(landedInMain("", main), true);
  const plan = cleanupPlan([b("builder/am", 8, "landed")], { nowMs: NOW });
  assert.match(summaryMarkdown(plan, { dryRun: true, total: 1 }), /same commits \(git am\)/);
});
