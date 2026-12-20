// The nightly flaky-test ledger (cicd4, 2026-12-20; .github/workflows/flaky-ledger.yml). Reads the last RUNS_READ CI
// runs with every attempt, the jobs and failed-job logs of each commit that has both a failed and a later run, and
// writes the ledger (scripts/flaky-ledger-lib.mjs) to the run summary and flaky-ledger.json. When a test flaked
// FLAKE_ISSUE_COUNT or more times in FLAKE_WINDOW_DAYS, one issue labelled flaky-test is opened (assigned to the
// repository owner, so it reaches them) or, when one is open, commented on. Only gh (GH_TOKEN); never pushes.
//   GITHUB_REPOSITORY=owner/repo node scripts/flaky-ledger.mjs        (FLAKY_ISSUE=0: summary only)
import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { RUNS_READ, TEST_KINDS, kindOf, failingTests, flakeEvents, ledger, ledgerMarkdown, issueBody } from "./flaky-ledger-lib.mjs";

const env = process.env;
const repo = env.GITHUB_REPOSITORY;
if (!repo) throw new Error("GITHUB_REPOSITORY is not set");
const gh = (path, ...extra) => execFileSync("gh", ["api", path, ...extra], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const json = (path) => JSON.parse(gh(path));
export const LABEL = "flaky-test";

const runs = [];
for (let page = 1; runs.length < RUNS_READ && page <= Math.ceil(RUNS_READ / 100); page++) {
  const got = json(`repos/${repo}/actions/workflows/ci.yml/runs?per_page=100&page=${page}`).workflow_runs ?? [];
  runs.push(...got);
  if (got.length < 100) break;
}
const read = runs.slice(0, RUNS_READ);
// One entry per attempt: the run's latest attempt, then each earlier one.
const entries = [];
for (const r of read) {
  entries.push({ id: r.id, attempt: r.run_attempt ?? 1, sha: r.head_sha, at: r.run_started_at ?? r.created_at, url: r.html_url, conclusion: r.conclusion, jobs: null });
  for (let a = 1; a < (r.run_attempt ?? 1); a++) {
    const old = json(`repos/${repo}/actions/runs/${r.id}/attempts/${a}`);
    entries.push({ id: r.id, attempt: a, sha: r.head_sha, at: old.run_started_at ?? old.created_at, url: `${r.html_url}/attempts/${a}`, conclusion: old.conclusion, jobs: null });
  }
}
// Only a commit with a failed entry and another entry can hold a flake: read those entries' jobs and failed logs.
const bySha = {};
for (const e of entries) (bySha[e.sha] ??= []).push(e);
let logsRead = 0;
for (const list of Object.values(bySha)) {
  if (list.length < 2 || !list.some((e) => e.conclusion === "failure")) continue;
  for (const e of list) {
    const jobs = json(`repos/${repo}/actions/runs/${e.id}/attempts/${e.attempt}/jobs?per_page=100`).jobs ?? [];
    e.jobs = jobs.map((j) => ({ id: j.id, name: j.name, conclusion: j.conclusion, failed: [] }));
    for (const j of e.jobs) {
      if (j.conclusion !== "failure" || !TEST_KINDS.has(kindOf(j.name))) continue;
      try {
        j.failed = failingTests(gh(`repos/${repo}/actions/jobs/${j.id}/logs`));
        logsRead += 1;
      } catch {
        j.failed = []; // logs gone (kept 90 days): nothing read, so nothing counted
      }
    }
  }
}
const withJobs = entries.filter((e) => e.jobs);
const events = flakeEvents(withJobs);
const l = ledger(events, Date.now());
const ats = read.map((r) => r.run_started_at ?? r.created_at).sort();
const md = ledgerMarkdown(l, { runsRead: read.length, from: ats[0]?.slice(0, 16).replace("T", " "), to: ats.at(-1)?.slice(0, 16).replace("T", " ") });
console.log(md);
console.log(`(${entries.length} runs and attempts, ${withJobs.length} on commits with a failure and a rerun read in full, ${logsRead} failed-job logs)`);
writeFileSync("flaky-ledger.json", JSON.stringify({ at: new Date().toISOString(), runsRead: read.length, attempts: entries.length, logsRead, events, rows: l.rows, alarm: l.alarm }, null, 1));
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, md);

if (l.alarm.length && env.FLAKY_ISSUE !== "0") {
  const runUrl = env.GITHUB_SERVER_URL && env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${repo}/actions/runs/${env.GITHUB_RUN_ID}` : "";
  const body = issueBody(l, runUrl);
  try {
    gh(`repos/${repo}/labels`, "-X", "POST", "-f", `name=${LABEL}`, "-f", "color=d93f0b", "-f", "description=A test failed and then passed on the same commit 3+ times in 7 days (nightly flaky-test ledger)");
  } catch {
    // the label is already there
  }
  const open = JSON.parse(gh(`repos/${repo}/issues?labels=${LABEL}&state=open&per_page=5`)).filter((i) => !i.pull_request);
  if (open.length) {
    gh(`repos/${repo}/issues/${open[0].number}/comments`, "-X", "POST", "-f", `body=${body}`);
    console.log(`commented on #${open[0].number}`);
  } else {
    const args = [`repos/${repo}/issues`, "-X", "POST", "-f", `title=Flaky tests: ${l.alarm.length} flaked ${l.alarm[0].recent}+ times in 7 days`, "-f", `body=${body}`, "-f", `labels[]=${LABEL}`];
    if (env.GITHUB_REPOSITORY_OWNER) args.push("-f", `assignees[]=${env.GITHUB_REPOSITORY_OWNER}`);
    const made = JSON.parse(gh(...args));
    console.log(`opened #${made.number}`);
  }
}
