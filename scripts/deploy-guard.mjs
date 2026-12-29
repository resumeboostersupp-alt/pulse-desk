// The deploy guard (rules and reasons: scripts/deploy-guard-lib.mjs). Run by .github/workflows/live-check.yml on a
// deploy of main, in three steps:
//   node scripts/deploy-guard.mjs promote   before the live check: when an earlier rollback paused production (an open
//                                           "rolled back" issue), puts this deploy live so it can be judged
//   node scripts/deploy-guard.mjs judge     after the live check: compares with the last finished run of an earlier
//                                           build; writes live-check/guard.json and the step output `confirm`
//   node scripts/deploy-guard.mjs act       after the newly broken pages were loaded again: rolls back when they are
//                                           still broken, and keeps one GitHub issue either way
// Environment (names only; nothing is printed): GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER, RUN_URL,
// DEPLOY_SHA, GUARD_PREVIOUS (the earlier report), and for the rollback itself VERCEL_TOKEN, VERCEL_ORG_ID,
// VERCEL_PROJECT_ID (repository secrets the owner adds; without them the guard opens the issue and rolls nothing back).
// Never fails the job: the live check's own exit code is the job's verdict.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { LABEL, confirmJudge, deploymentOf, firstJudge, issueBody, issueTitle, onlyFor } from "./deploy-guard-lib.mjs";
import { fetchRetry } from "./net-retry.mjs";

const env = process.env;
const mode = process.argv[2];
const VERCEL_CLI = "vercel@69.5.1";
const read = (p) => {
  try {
    return p && existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
  } catch {
    return null;
  }
};
const say = (line) => {
  console.log(line);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${line}\n`);
};
const output = (k, v) => env.GITHUB_OUTPUT && appendFileSync(env.GITHUB_OUTPUT, `${k}=${v}\n`);
const sha = env.DEPLOY_SHA || "";
const vercelReady = !!(env.VERCEL_TOKEN && env.VERCEL_ORG_ID && env.VERCEL_PROJECT_ID);

const gh = async (p, init = {}) => {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY) return null;
  const r = await fetchRetry(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}${p}`, () => ({
    ...init,
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "pulse-desk-deploy-guard", ...(init.body ? { "content-type": "application/json" } : {}) },
    signal: AbortSignal.timeout(30_000),
  }));
  if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${init.method ?? "GET"} ${p.split("?")[0]}`);
  return r.status === 204 ? null : r.json();
};
const openIssue = async () => ((await gh(`/issues?labels=${LABEL}&state=open&per_page=10`)) ?? []).filter((i) => !i.pull_request)[0] ?? null;

async function keepIssue({ rolledBack, stillBroken, why }) {
  await gh("/labels", { method: "POST", body: JSON.stringify({ name: LABEL, color: "b60205", description: "Opened and closed by the deploy guard (live check)" }) }).catch(() => null);
  const body = issueBody({ sha, stillBroken, rolledBack, why, runUrl: env.RUN_URL ?? "", nowIso: new Date().toISOString() });
  const title = issueTitle(sha, rolledBack);
  const open = await openIssue();
  if (open) {
    await gh(`/issues/${open.number}`, { method: "PATCH", body: JSON.stringify({ title, body }) });
    say(`deploy guard: updated issue #${open.number}`);
  } else {
    const got = await gh("/issues", { method: "POST", body: JSON.stringify({ title, body, labels: [LABEL], ...(env.GITHUB_REPOSITORY_OWNER ? { assignees: [env.GITHUB_REPOSITORY_OWNER] } : {}) }) });
    if (got) say(`deploy guard: opened issue #${got.number}`);
  }
}

async function vercelDeployments() {
  const team = String(env.VERCEL_ORG_ID).startsWith("team_") ? `&teamId=${encodeURIComponent(env.VERCEL_ORG_ID)}` : "";
  const r = await fetch(`https://api.vercel.com/v6/deployments?projectId=${encodeURIComponent(env.VERCEL_PROJECT_ID)}&target=production&limit=20${team}`, {
    headers: { authorization: `Bearer ${env.VERCEL_TOKEN}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`Vercel answered ${r.status} for the deployment list`);
  return (await r.json()).deployments ?? [];
}

function vercel(args) {
  // The token goes by environment variable, never on the command line (a command line can show in logs).
  execFileSync("npx", ["-y", VERCEL_CLI, ...args, "--yes"], { stdio: "inherit", timeout: 6 * 60_000, env: { ...env, VERCEL_TOKEN: env.VERCEL_TOKEN } });
}

async function promote() {
  if (!vercelReady) return say("deploy guard: no Vercel secrets; nothing to promote");
  const open = await openIssue().catch(() => null);
  if (!open || !/rolled back/i.test(open.title ?? "")) return say("deploy guard: production is not paused by a rollback");
  const d = deploymentOf(await vercelDeployments(), sha);
  if (!d?.url) return say(`deploy guard: no ready production deployment of ${sha.slice(0, 7)} found to promote`);
  say(`deploy guard: production was paused by a rollback; promoting the deploy of ${sha.slice(0, 7)} so it can be judged`);
  vercel(["promote", d.url]);
}

async function judge() {
  const current = read("live-check/report.json");
  const previous = read(env.GUARD_PREVIOUS);
  const j = firstJudge({ current, previous, expected: sha || null });
  writeFileSync("live-check/guard.json", JSON.stringify({ sha, ...j }, null, 1));
  say(`deploy guard: ${j.verdict} (${j.reason})${j.newlyBroken.length ? `: ${j.newlyBroken.slice(0, 12).join(", ")}` : ""}`);
  output("confirm", j.verdict === "confirm" ? onlyFor(j.newlyBroken) : "");
  if (j.verdict === "pass" && sha && current?.summary?.buildMatched) {
    const open = await openIssue().catch(() => null);
    if (open) {
      await gh(`/issues/${open.number}/comments`, { method: "POST", body: JSON.stringify({ body: `The deploy of ${sha.slice(0, 7)} passed the guard: ${j.reason}. ${env.RUN_URL ?? ""}` }) });
      await gh(`/issues/${open.number}`, { method: "PATCH", body: JSON.stringify({ state: "closed", state_reason: "completed" }) });
      say(`deploy guard: closed issue #${open.number}`);
    }
  }
}

async function act() {
  const first = read("live-check/guard.json");
  if (first?.verdict !== "confirm") return say("deploy guard: nothing to confirm");
  const c = confirmJudge({ newlyBroken: first.newlyBroken ?? [], again: read("live-check/confirm/report.json") });
  say(`deploy guard: ${c.rollback ? "ROLL BACK" : "keep"} (${c.reason})`);
  if (!c.rollback) return;
  let rolledBack = false;
  let why = "the repository has no VERCEL_TOKEN, VERCEL_ORG_ID and VERCEL_PROJECT_ID secrets";
  if (vercelReady) {
    try {
      const before = (await vercelDeployments()).filter((d) => !String(d?.meta?.githubCommitSha ?? "").startsWith(sha.slice(0, 7)) && (d.readyState ?? d.state) === "READY");
      const target = before.sort((a, b) => (b.created ?? 0) - (a.created ?? 0))[0];
      if (!target?.url) why = "no earlier ready production deployment was found";
      else {
        vercel(["rollback", target.url]);
        rolledBack = true;
        say(`deploy guard: production rolled back to the deploy of ${String(target.meta?.githubCommitSha ?? "?").slice(0, 7)}`);
      }
    } catch (err) {
      why = `the rollback failed: ${String(err?.message ?? err).slice(0, 160)}`;
    }
  }
  await keepIssue({ rolledBack, stillBroken: c.stillBroken, why });
}

try {
  if (mode === "promote") await promote();
  else if (mode === "judge") await judge();
  else if (mode === "act") await act();
  else console.log("usage: node scripts/deploy-guard.mjs promote|judge|act");
} catch (err) {
  say(`deploy guard: could not finish ${mode}: ${String(err?.message ?? err).slice(0, 200)}`);
}
