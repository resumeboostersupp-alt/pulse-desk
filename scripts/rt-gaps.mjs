// rt2 proof: each half-hourly or hourly job's real gaps between starts over the last 24 hours (or HOURS), from GitHub's
// run list, and how many of its due windows had a start within 6 minutes of the due time. One API request per job.
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/name node scripts/rt-gaps.mjs [HOURS]
import { readdirSync, readFileSync } from "node:fs";
import { clockJobs } from "./rt-clock-lib.mjs";
import { firesBetween } from "./actions-upkeep-lib.mjs";

const repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN;
const hours = Number(process.argv[2] ?? 24);
const now = Date.now(), from = now - hours * 3_600_000;
const texts = Object.fromEntries(readdirSync(".github/workflows").filter((f) => /\.ya?ml$/.test(f)).map((f) => [f, readFileSync(`.github/workflows/${f}`, "utf8")]));
const rows = [];
for (const j of clockJobs(texts)) {
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${j.file}/runs?per_page=100&created=%3E%3D${new Date(from - 3_600_000).toISOString()}`, { headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: "application/vnd.github+json", "user-agent": "pulse-desk-rt-gaps" } });
  const runs = r.ok ? ((await r.json()).workflow_runs ?? []) : [];
  const starts = runs.map((x) => Date.parse(x.created_at)).filter((t) => t >= from).sort((a, b) => a - b);
  const gaps = starts.slice(1).map((t, i) => (t - starts[i]) / 60_000).sort((a, b) => a - b);
  const fires = firesBetween(j.crons, from, now - 6 * 60_000);
  const onTime = fires.filter((f) => starts.some((t) => t >= f - 2 * 60_000 && t <= f + 6 * 60_000)).length;
  const med = gaps.length ? gaps[Math.floor(gaps.length / 2)] : null;
  rows.push({ job: j.file, due: fires.length, started: starts.length, onTime, medianGapMin: med == null ? null : Math.round(med), maxGapMin: gaps.length ? Math.round(gaps.at(-1)) : null });
}
console.log(`| Job | Due in ${hours} h | Starts | Started within 6 min of due | Median gap (min) | Longest gap (min) |\n|---|---|---|---|---|---|`);
for (const x of rows) console.log(`| ${x.job} | ${x.due} | ${x.started} | ${x.onTime} | ${x.medianGapMin ?? "–"} | ${x.maxGapMin ?? "–"} |`);
