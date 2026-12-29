// The post-deploy run (ops1, 2026-12-19; rules in post-deploy-lib.mjs). Run by .github/workflows/post-deploy.yml when
// Vercel reports a successful deploy of main (or by hand). It works out which timed workflows this deploy added or
// changed since the last post-deploy run, waits for the database's write window, starts each once (their first run,
// which integrators used to start by hand), then starts the Health alert and the Actions upkeep. Each started run
// checks its own work and fails on its own; the Health alert and the upkeep report the rest.
// Environment: GITHUB_TOKEN (actions: write), GITHUB_REPOSITORY, DEPLOY_SHA, POST_DEPLOY_RUN (this run's id),
// POST_DEPLOY_NO_WAIT ("1": do not wait for the window, for a dry run). Prints workflow names and run links only.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { ALWAYS, waitForWindowMs, workflowsToStart } from "./post-deploy-lib.mjs";
import { fetchRetry } from "./net-retry.mjs";

const env = process.env;
const api = async (p, init = {}) => {
  const r = await fetchRetry(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}${p}`, () => ({
    ...init,
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "pulse-desk-post-deploy", ...(init.body ? { "content-type": "application/json" } : {}) },
    signal: AbortSignal.timeout(30_000),
  }));
  if (!r.ok && r.status !== 204) throw new Error(`GitHub answered ${r.status} for ${p.split("?")[0]}`);
  return r.status === 204 ? null : r.json();
};
const sha = env.DEPLOY_SHA || execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
// The base: the commit of the last successful post-deploy run (else the parent commit).
const runs = (await api(`/actions/workflows/post-deploy.yml/runs?status=success&per_page=10`).catch(() => null))?.workflow_runs ?? [];
const prev = runs.find((r) => String(r.id) !== String(env.POST_DEPLOY_RUN ?? "") && r.head_sha !== sha)?.head_sha ?? null;
let changed = [];
try {
  changed = execFileSync("git", ["diff", "--name-only", `${prev ?? `${sha}~1`}..${sha}`, "--", ".github/workflows"], { encoding: "utf8" }).split("\n").filter(Boolean);
} catch {
  changed = execFileSync("git", ["diff", "--name-only", `${sha}~1..${sha}`, "--", ".github/workflows"], { encoding: "utf8" }).split("\n").filter(Boolean);
}
const texts = {};
for (const p of changed) if (existsSync(p)) texts[p.split("/").pop()] = readFileSync(p, "utf8");
const start = workflowsToStart(changed, texts);
const lines = [`# After the deploy of ${sha.slice(0, 8)}`, "", `Compared with ${prev ? prev.slice(0, 8) : "the parent commit"}: ${changed.length} workflow file(s) changed; ${start.length} timed job(s) to start once.`, ""];
const wait = env.POST_DEPLOY_NO_WAIT === "1" ? 0 : waitForWindowMs(Date.now());
if (start.length && wait) {
  console.log(`Waiting ${Math.round(wait / 1000)} s for the database's write window.`);
  await new Promise((r) => setTimeout(r, wait));
}
let failed = 0;
for (const f of [...start, ...ALWAYS]) {
  try {
    await api(`/actions/workflows/${f}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main" }) });
    lines.push(`- started ${f}${start.includes(f) ? " (new or changed by this deploy)" : ""}`);
  } catch (e) {
    failed++;
    lines.push(`- could not start ${f}: ${e instanceof Error ? e.message : "unknown"}`);
  }
}
const md = lines.join("\n") + "\n";
console.log(md);
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, md);
process.exit(failed ? 1 : 0);
