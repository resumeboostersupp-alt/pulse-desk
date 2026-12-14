// The Actions upkeep (actionsgreen, 2026-12-14). Run by .github/workflows/actions-upkeep.yml. For each workflow in
// .github/workflows: its latest run on main, its expected and actual starts over the last 7 days, and, for a timed
// workflow whose last start is missing (GitHub's scheduler dropped or delayed it), one start by workflow_dispatch.
// Then the summary is kept on the site for Sources › Data status ("GitHub jobs"). Rules in actions-upkeep-lib.mjs.
//
// Environment: GITHUB_TOKEN (the job's own token: actions write, nothing else), GITHUB_REPOSITORY, UPKEEP_DISPATCH
// ("1": start what is due), UPKEEP_SELF_RUN (this run's id), CRON_SECRET and SITE (to keep the summary; left out: not
// kept). No other secret; nothing is printed but workflow names, times and run links.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { firesBetween, isDue, lastFire, readWorkflow, runWord, summaryFor } from "./actions-upkeep-lib.mjs";

const env = process.env;
const repo = env.GITHUB_REPOSITORY;
const token = env.GITHUB_TOKEN;
// Without a token (a dry run on a public repository: UPKEEP_DISPATCH not "1") the API is read unauthenticated.
if (!repo || (!token && env.UPKEEP_DISPATCH === "1")) {
  console.log("GITHUB_REPOSITORY is needed, and GITHUB_TOKEN to start jobs.");
  process.exit(1);
}
const SELF = "actions-upkeep.yml";
const api = async (path, init = {}) => {
  const r = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...init,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "pulse-desk-actions-upkeep", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok && r.status !== 204) throw new Error(`GitHub answered ${r.status} for ${path.split("?")[0]}`);
  return r.status === 204 ? null : r.json();
};

const now = Date.now();
const weekAgo = now - 7 * 86_400_000;

// Set off by many events: when another upkeep finished under ten minutes ago, this one has nothing new to do. This
// keeps the job's API use small (one request when it stops here, about 16 for a full pass, so at most about 100 an hour
// against the job token's 1,000): no loop spends the allowance.
const own = await api(`/actions/workflows/${SELF}/runs?branch=main&per_page=5`).catch(() => null);
const recent = (own?.workflow_runs ?? []).find((r) => String(r.id) !== String(env.UPKEEP_SELF_RUN ?? "") && r.status === "completed" && r.conclusion === "success" && now - Date.parse(r.created_at) < 10 * 60_000);
if (recent && env.GITHUB_EVENT_NAME !== "workflow_dispatch") {
  console.log(`Another upkeep ran ${Math.round((now - Date.parse(recent.created_at)) / 1000)} s ago (${recent.html_url}); nothing to do.`);
  process.exit(0);
}

const files = readdirSync(".github/workflows").filter((f) => /\.ya?ml$/.test(f)).sort();
const rows = [];
for (const file of files) {
  const wf = readWorkflow(readFileSync(`.github/workflows/${file}`, "utf8"));
  // A workflow not yet on main (GitHub answers 404) has no runs there.
  const runs = (await api(`/actions/workflows/${file}/runs?branch=main&per_page=100`).catch((e) => (String(e?.message).includes(" 404 ") ? null : Promise.reject(e))))?.workflow_runs ?? [];
  // Runs on main, newest first. A "status"-started Live check that was skipped by its own condition is no start.
  const real = runs.filter((r) => r.conclusion !== "skipped");
  const last = real[0] ?? null;
  const row = { file, name: wf.name ?? file, crons: wf.crons, last, action: null, expected7: null, started7: null };
  if (wf.crons.length) {
    row.expected7 = firesBetween(wf.crons, weekAgo, now).length;
    row.started7 = real.filter((r) => Date.parse(r.created_at) > weekAgo && (r.event === "schedule" || r.event === "workflow_dispatch")).length;
    const fire = lastFire(wf.crons, now);
    const lastMs = last ? Date.parse(last.created_at) : null;
    if (file !== SELF && wf.dispatch && isDue(fire, lastMs, now)) {
      if (env.UPKEEP_DISPATCH === "1") {
        try {
          await api(`/actions/workflows/${file}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main" }), headers: { "content-type": "application/json" } });
          row.action = `started: due ${new Date(fire).toISOString().slice(0, 16)}Z, no run since`;
        } catch (e) {
          row.action = `could not start: ${e instanceof Error ? e.message : "unknown"}`;
        }
      } else row.action = `due ${new Date(fire).toISOString().slice(0, 16)}Z (not started: dispatch off)`;
    }
  }
  rows.push(row);
}

const lines = ["# GitHub jobs", "", `Checked ${new Date(now).toISOString()}.`, "", "| Workflow | Latest run on main | Started by schedule or hand, last 7 days | Upkeep |", "|---|---|---|---|"];
for (const r of rows) {
  const last = r.last ? `[${runWord(r.last)}](${r.last.html_url}) ${r.last.created_at} (${r.last.event})` : "never run";
  const week = r.crons.length ? `${r.started7 >= 100 ? "100+" : r.started7} of ${r.expected7} expected` : "by hand or by event only";
  lines.push(`| ${r.name} | ${last} | ${week} | ${r.action ?? ""} |`);
}
const md = lines.join("\n") + "\n";
console.log(md);
if (env.GITHUB_STEP_SUMMARY) writeFileSync(env.GITHUB_STEP_SUMMARY, md, { flag: "a" });

if (env.SITE && env.CRON_SECRET) {
  try {
    const r = await fetch(`${env.SITE}/api/jobs?actions=store`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.CRON_SECRET}`, "content-type": "application/json", "user-agent": "github-actions-upkeep" },
      body: JSON.stringify(summaryFor(rows, now)),
      signal: AbortSignal.timeout(30_000),
    });
    console.log(`summary kept on the site: HTTP ${r.status}`);
  } catch (e) {
    console.log(`summary not kept on the site: ${e instanceof Error ? e.name : "unknown"}`);
  }
}
// The upkeep's own work is done whatever the other jobs said: their failures are theirs, read by the Health alert.
const failedStarts = rows.filter((r) => r.action?.startsWith("could not start"));
process.exit(failedStarts.length ? 1 : 0);
