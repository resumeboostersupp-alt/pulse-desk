// Carries out the health alert's issue plan (rules: health-issues-lib.mjs). Run by .github/workflows/health-alert.yml
// after the judge step, with the job's own token (issues: write, nothing else).
//   node scripts/health-issues.mjs health-alert-failing.json
// Environment: GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER (the new issue's assignee, so GitHub emails
// them), RUN_URL (the check's run). Prints only keys, issue numbers and actions. About 2 + 1 per change API requests.
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { LABEL, issuePlan } from "./health-issues-lib.mjs";
import { fetchRetry } from "./net-retry.mjs";

const env = process.env;
const [path = "health-alert-failing.json"] = process.argv.slice(2);
if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY) {
  console.log("GITHUB_TOKEN and GITHUB_REPOSITORY are needed; no issue kept.");
  process.exit(0);
}
if (!existsSync(path)) {
  console.log(`${path} is missing (the judge step did not run); no issue changed.`);
  process.exit(0);
}
const failing = JSON.parse(readFileSync(path, "utf8")).failing ?? [];
const api = async (p, init = {}) => {
  const r = await fetchRetry(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}${p}`, () => ({
    ...init,
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "pulse-desk-health-issues", ...(init.body ? { "content-type": "application/json" } : {}) },
    signal: AbortSignal.timeout(30_000),
  }));
  if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${init.method ?? "GET"} ${p.split("?")[0]}`);
  return r.status === 204 ? null : r.json();
};

// The label once (a 422 means it is there already).
await api("/labels", { method: "POST", body: JSON.stringify({ name: LABEL, color: "b60205", description: "Opened and closed by the Health alert job" }) }).catch(() => null);
const issues = (await api(`/issues?labels=${LABEL}&state=all&per_page=100&sort=updated&direction=desc`)).filter((i) => !i.pull_request);
const plan = issuePlan(failing, issues, Date.now(), env.RUN_URL ?? "");
const done = [];
for (const a of plan) {
  try {
    if (a.op === "open") {
      const got = await api("/issues", { method: "POST", body: JSON.stringify({ title: a.title, body: a.body, labels: [LABEL], ...(env.GITHUB_REPOSITORY_OWNER ? { assignees: [env.GITHUB_REPOSITORY_OWNER] } : {}) }) });
      done.push(`opened #${got.number} for ${a.row.id}`);
    } else if (a.op === "update") {
      await api(`/issues/${a.number}`, { method: "PATCH", body: JSON.stringify({ body: a.body }) });
      if (a.tell) await api(`/issues/${a.number}/comments`, { method: "POST", body: JSON.stringify({ body: `Red in a new run: ${a.row.text}` }) });
      done.push(`updated #${a.number} (${a.row.id}, still red${a.tell ? ", in a new run" : ""})`);
    } else if (a.op === "reopen") {
      await api(`/issues/${a.number}`, { method: "PATCH", body: JSON.stringify({ state: "open", body: a.body }) });
      await api(`/issues/${a.number}/comments`, { method: "POST", body: JSON.stringify({ body: `Red again: ${a.row.text || a.row.id}` }) });
      done.push(`reopened #${a.number} for ${a.row.id}`);
    } else if (a.op === "close") {
      await api(`/issues/${a.number}/comments`, { method: "POST", body: JSON.stringify({ body: "No longer red (or acknowledged in scripts/health-alert-ack.json): closed by the Health alert job." }) });
      await api(`/issues/${a.number}`, { method: "PATCH", body: JSON.stringify({ state: "closed", state_reason: "completed" }) });
      done.push(`closed #${a.number} (${a.id})`);
    }
  } catch (e) {
    done.push(`could not ${a.op} ${a.row?.id ?? a.id}: ${e instanceof Error ? e.message : "unknown"}`);
  }
}
const md = `\n## Issues\n\n${done.length ? done.map((d) => `- ${d}`).join("\n") : "- nothing to change"}\n`;
console.log(md);
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, md);
