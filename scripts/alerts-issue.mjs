// The owner's "alerts are waiting" note (cicd2 3, CI/CD audit 2 item 3, 2026-12-20). Run by alerts-send.yml when the
// site released alerts at once. It used to fail the run on purpose so that GitHub would e-mail the owner, but GitHub
// e-mails a failed run to the actor who started it, and the clock and the upkeep start most runs as
// github-actions[bot]: 23 of the last 30 runs e-mailed no one. An issue assigned to the repository owner does reach
// them: one open issue, labelled alerts-waiting, gets a comment per release (each comment is an e-mail); the owner
// closes it after reading, and the next release opens a new one. The repository is public: counts and times only.
//   node scripts/alerts-issue.mjs <released count>
// Environment: GITHUB_TOKEN (issues: write), GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER (the assignee), RUN_URL.
import { pathToFileURL } from "node:url";

const env = process.env;
const released = Number.parseInt(String(process.argv[2] ?? "").replace(/[^0-9]/g, ""), 10) || 0;
export const LABEL = "alerts-waiting";

/** The comment and the new issue's words: counts and a time only, never a person, symbol or bet. */
export function noteOf(count, atIso, runUrl = "") {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return `${n || "Some"} alert${n === 1 ? "" : "s"} released at once at ${atIso.slice(0, 16).replace("T", " ")} UTC. Open Pulse Desk > Today > My day to read ${n === 1 ? "it" : "them"}.${runUrl ? ` (run: ${runUrl})` : ""}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY) {
    console.log("GITHUB_TOKEN and GITHUB_REPOSITORY are needed; no note left.");
    process.exit(1);
  }
  const api = async (p, init = {}) => {
    const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}${p}`, {
      ...init,
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "pulse-desk-alerts-issue", ...(init.body ? { "content-type": "application/json" } : {}) },
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${init.method ?? "GET"} ${p.split("?")[0]}`);
    return r.status === 204 ? null : r.json();
  };
  const note = noteOf(released, new Date().toISOString(), env.RUN_URL ?? "");
  await api("/labels", { method: "POST", body: JSON.stringify({ name: LABEL, color: "0e8a16", description: "Alerts released at once: opened by the Alerts send job; close it after reading" }) }).catch(() => null);
  const open = ((await api(`/issues?labels=${LABEL}&state=open&per_page=5`)) ?? []).filter((i) => !i.pull_request);
  if (open.length) {
    await api(`/issues/${open[0].number}/comments`, { method: "POST", body: JSON.stringify({ body: note }) });
    console.log(`commented on #${open[0].number}`);
  } else {
    const got = await api("/issues", { method: "POST", body: JSON.stringify({ title: "Alerts are waiting on Pulse Desk", body: `${note}\n\nEach new release adds a comment here. Close this issue after reading; the next release opens a new one.`, labels: [LABEL], ...(env.GITHUB_REPOSITORY_OWNER ? { assignees: [env.GITHUB_REPOSITORY_OWNER] } : {}) }) });
    console.log(`opened #${got.number}`);
  }
}
