// The Actions upkeep (actionsgreen, 2026-12-14). Run by .github/workflows/actions-upkeep.yml. For each workflow in
// .github/workflows: its latest run on main, its expected and actual starts over the last 7 days, and, for a timed
// workflow whose last start is missing (GitHub's scheduler dropped or delayed it), one start by workflow_dispatch.
// The run's summary lists every workflow (Sources › Data status shows the runs themselves: the Watch job stores them,
// assets2-b). Rules in actions-upkeep-lib.mjs.
//
// Environment: GITHUB_TOKEN (the job's own token: actions write, nothing else), GITHUB_REPOSITORY, UPKEEP_DISPATCH
// ("1": start what is due), UPKEEP_SELF_RUN (this run's id). No secret; nothing is printed but workflow names, times
// and run links.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { cachePlan, FAIL_EXEMPT, failingState, firesBetween, isDue, lastFire, readWorkflow, runWord, stalledSince } from "./actions-upkeep-lib.mjs";
import { mainRedItems, readMainReds } from "./ci-red-lib.mjs";
import { fetchRetry } from "./net-retry.mjs";

const env = process.env;
const repo = env.GITHUB_REPOSITORY;
const token = env.GITHUB_TOKEN;
// Without a token (a dry run on a public repository: UPKEEP_DISPATCH not "1") the API is read unauthenticated.
if (!repo || (!token && env.UPKEEP_DISPATCH === "1")) {
  console.log("GITHUB_REPOSITORY is needed, and GITHUB_TOKEN to start jobs.");
  process.exit(1);
}
const SELF = "actions-upkeep.yml";
const ask = async (path, init = {}) => {
  const r = await fetchRetry(`https://api.github.com/repos/${repo}${path}`, () => ({
    ...init,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "pulse-desk-actions-upkeep", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(30_000),
  }));
  if (!r.ok && r.status !== 204) throw new Error(`GitHub answered ${r.status} for ${path.split("?")[0]}`);
  return r;
};
const api = async (path, init) => {
  const r = await ask(path, init);
  return r.status === 204 ? null : r.json();
};

const now = Date.now();
const weekAgo = now - 7 * 86_400_000;

// Set off by many events: when another upkeep finished under ten minutes ago, this one has nothing new to do. This
// keeps the job's API use small (one request when it stops here, about 16 for a full pass, so at most about 100 an hour
// against the job token's 1,000): no loop spends the allowance.
const own = await api(`/actions/workflows/${SELF}/runs?branch=main&per_page=5`).catch(() => null);
const recent = (own?.workflow_runs ?? []).find((r) => String(r.id) !== String(env.UPKEEP_SELF_RUN ?? "") && r.status === "completed" && r.conclusion === "success" && now - Date.parse(r.created_at) < 10 * 60_000);
if (recent && env.GITHUB_EVENT_NAME !== "workflow_dispatch" && env.UPKEEP_CI_RED !== "1") {
  console.log(`Another upkeep ran ${Math.round((now - Date.parse(recent.created_at)) / 1000)} s ago (${recent.html_url}); nothing to do.`);
  process.exit(0);
}

// ops1 (2026-12-19): every workflow's state in one request. GitHub disables a public repository's timed workflows
// after 60 days with no repository activity (state "disabled_inactivity"); one that is not active is enabled again
// here (PUT .../enable, the documented way; this job's token has actions: write) while this job still runs. Once a
// month (the 1st, 03:00 to 03:59 UTC) every active timed workflow is also enabled again, which GitHub's documentation
// does not promise resets the 60-day count: the runbook says what to do if GitHub's warning email comes anyway.
// cicd5: every page. The list held 111 on 2026-12-29 (GitHub keeps deleted files' entries), so the 11 past the first
// hundred were never seen as switched off.
const known = [];
for (let page = 1; page <= 5; page++) {
  const got = (await api(`/actions/workflows?per_page=100&page=${page}`).catch(() => null))?.workflows ?? [];
  known.push(...got);
  if (got.length < 100) break;
}
const states = new Map(known.map((w) => [String(w.path).split("/").pop(), w.state]));
const monthlyTouch = new Date(now).getUTCDate() === 1 && new Date(now).getUTCHours() === 3;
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
  const state = states.get(file) ?? null;
  if (state && state !== "active" && state !== "disabled_manually" && env.UPKEEP_DISPATCH === "1") {
    try {
      await api(`/actions/workflows/${file}/enable`, { method: "PUT" });
      row.action = `${row.action ? `${row.action}; ` : ""}enabled again (GitHub had it ${state})`;
    } catch (e) {
      row.action = `${row.action ? `${row.action}; ` : ""}could not enable (${state}): ${e instanceof Error ? e.message : "unknown"}`;
      row.stuck = true;
    }
  } else if (state === "active" && wf.crons.length && monthlyTouch && env.UPKEEP_DISPATCH === "1") {
    await api(`/actions/workflows/${file}/enable`, { method: "PUT" }).catch(() => null);
  }
  if (state === "disabled_manually") row.action = `${row.action ? `${row.action}; ` : ""}switched off by hand (left off)`;
  // A stall: no run for over twice the cadence though it was due (dropped starts are caught above; a stall is not).
  if (wf.crons.length && state !== "disabled_manually") {
    const h = stalledSince(wf.crons, last ? Date.parse(last.created_at) : null, now);
    if (h != null) {
      row.stalled = h;
      row.action = `${row.action ? `${row.action}; ` : ""}STALLED: ${h === Infinity ? "never run" : `no run for ${Math.round(h)} hours`}, over twice its schedule`;
    }
  }
  // cicd2: a job that keeps failing, or has not succeeded for over twice its schedule, is red (failingState).
  if (state !== "disabled_manually" && !FAIL_EXEMPT.has(file)) {
    const f = failingState(wf.crons, real, now);
    if (f) {
      row.failing = { ...f, url: last?.html_url ?? null };
      row.action = `${row.action ? `${row.action}; ` : ""}FAILING: ${f.why}`;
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
// cicd3: once an hour, remove old copies of the kept state and idle branch caches (cachePlan), so GitHub's 10 GB
// eviction never takes the state the alarms read. About 3 requests to list and one per removal (at most 40).
if (env.UPKEEP_DISPATCH === "1" && new Date(now).getUTCMinutes() < 15) {
  try {
    const all = [];
    for (let page = 1; page <= 10; page++) {
      const got = (await api(`/actions/caches?per_page=100&page=${page}&sort=created_at&direction=asc`))?.actions_caches ?? [];
      all.push(...got);
      if (got.length < 100) break;
    }
    const plan = cachePlan(all, now);
    let removed = 0;
    for (const c of plan.remove) {
      try {
        await api(`/actions/caches/${c.id}`, { method: "DELETE" });
        removed += 1;
      } catch {
        // Gone already, or not allowed: the next pass tries again.
      }
    }
    lines.push("", `Actions cache: ${all.length} entries, ${(all.reduce((a, c) => a + (Number(c.size_in_bytes) || 0), 0) / 1e9).toFixed(2)} GB; removed ${removed} of ${plan.remove.length} planned (${(plan.bytes / 1e6).toFixed(0)} MB: old state copies and idle branch caches); ${plan.keptState} state copies kept.`);
  } catch (e) {
    lines.push("", `Actions cache: not cleaned this pass (${e instanceof Error ? e.message : "unknown"}).`);
  }
}
const md = lines.join("\n") + "\n";
console.log(md);
if (env.GITHUB_STEP_SUMMARY) writeFileSync(env.GITHUB_STEP_SUMMARY, md, { flag: "a" });

// The upkeep's own work is done whatever the other jobs said: their failures are theirs, read by the Health alert.
// ops1: stalls go to the Health alert (Actions cache file upkeep-stalls.json), which keeps one GitHub issue per stalled
// workflow; this job does not fail for them (a failure every 15 minutes would be an email every 15 minutes).
// cicd5: what is red on main in CI, each kind of check by its own newest verdict, with the tests' names. null: unreadable.
const ciRed = await readMainReds({
  runs: async () => (await api("/actions/workflows/ci.yml/runs?branch=main&status=completed&per_page=30")).workflow_runs,
  jobs: async (id) => (await api(`/actions/runs/${id}/jobs?per_page=100`)).jobs,
  log: async (id) => (await ask(`/actions/jobs/${id}/logs`)).text(),
}).catch((e) => {
  console.log(`CI on main could not be read: ${e instanceof Error ? e.message : "unknown"}`);
  return null;
});
for (const i of mainRedItems(ciRed)) console.log(i.text);
writeFileSync("upkeep-stalls.json", JSON.stringify({ at: new Date(now).toISOString(), ciRed, stalls: rows.filter((r) => r.stalled != null || r.stuck).map((r) => ({ file: r.file, name: r.name, hours: r.stalled === Infinity ? null : r.stalled ?? null, never: r.stalled === Infinity, action: r.action })), failing: rows.filter((r) => r.failing).map((r) => ({ file: r.file, name: r.name, why: r.failing.why, hours: r.failing.hours, url: r.failing.url })) }));
const failedStarts = rows.filter((r) => r.action?.startsWith("could not start"));
process.exit(failedStarts.length ? 1 : 0);
