// The release GitHub makes by itself, and the page check after a deploy (cicd5; rules in release-lib.mjs).
//   node scripts/release.mjs decide   reads GitHub, changes nothing; output go=move|check|stop, sha
//   node scripts/release.mjs check    waits until the site serves RELEASE_SHA, asks for each page twice, writes
//                                     release-result.json with the undo when a page is broken; exit 1 then
//   node scripts/release.mjs alarm    the same, only while "pageAlarm" is on (page-alarm.yml, after any deploy)
// Environment: GITHUB_TOKEN (read only in both), GITHUB_REPOSITORY, RELEASE_RUN (the CI run), RELEASE_SHA.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { readMainReds } from "./ci-red-lib.mjs";
import { fetchRetry } from "./net-retry.mjs";
import { CHECKS } from "./release-gate-lib.mjs";
import { RELEASE_BRANCH, pagesVerdict, releaseDecision, servesBuild, switches, undoSteps } from "./release-lib.mjs";
import { SITE, buildOf } from "./ship-lib.mjs";

const PAGES = ["/", "/?tab=today", "/?tab=undervalued", "/?tab=deals", "/?tab=buy", "/?tab=cheap", "/?tab=screener", "/?tab=kalshi", "/?tab=polymarket", "/?tab=macro", "/?tab=nfl"];
const env = process.env;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const say = (l) => {
  console.log(l);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${l}\n`);
};
const output = (k, v) => env.GITHUB_OUTPUT && appendFileSync(env.GITHUB_OUTPUT, `${k}=${v}\n`);
const ask = async (path) => {
  const r = await fetchRetry(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}${path}`, () => ({
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "pulse-desk-release" },
    signal: AbortSignal.timeout(30_000),
  }));
  if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${path.split("?")[0]}`);
  return r;
};
const api = async (path) => (await ask(path)).json();

const switched = () => switches(readFileSync(new URL("./release-switch.json", import.meta.url), "utf8"));

async function decide() {
  const { autoRelease: on } = switched();
  if (!on) return releaseDecision({ on });
  const run = await api(`/actions/runs/${env.RELEASE_RUN}`);
  const sha = run.head_sha;
  // The page check of the release before must be over, or it would judge two builds as one.
  for (let i = 0; i < 25; i++) {
    const busy = (await api("/actions/workflows/live-check.yml/runs?status=in_progress&per_page=5")).total_count;
    if (!busy) break;
    await sleep(120_000);
  }
  const rows = [];
  for (const c of CHECKS) rows.push(...(await api(`/commits/${sha}/check-runs?check_name=${c}&filter=all&per_page=100`)).check_runs);
  const reds = await readMainReds({
    runs: async () => (await api("/actions/workflows/ci.yml/runs?branch=main&status=completed&per_page=30")).workflow_runs,
    jobs: async (id) => (await api(`/actions/runs/${id}/jobs?per_page=100`)).jobs,
    log: async (id) => (await ask(`/actions/jobs/${id}/logs`)).text(),
  }).catch(() => null);
  const [compare, tip, commit] = [await api(`/compare/main...${sha}`), (await api(`/branches/${encodeURIComponent(RELEASE_BRANCH)}`)).commit.sha, await api(`/commits/${sha}`)];
  return { ...releaseDecision({ on, repo: env.GITHUB_REPOSITORY, run, tip, compare, rows, reds, message: commit.commit.message }), sha };
}

/** The last deploy that finished before this one: the newest earlier commit of main with Vercel's own success. */
async function lastGood(sha) {
  const list = await api(`/commits?sha=${sha}&per_page=100`);
  for (const [i, c] of list.slice(1).entries()) {
    const s = (await api(`/commits/${c.sha}/status`)).statuses.find((x) => x.context === "Vercel" && x.state === "success");
    if (s) return { good: { sha: c.sha, url: /^https:\/\/vercel\.com\//.test(s.target_url ?? "") ? s.target_url : "" }, commits: i + 1 };
  }
  return { good: null, commits: 0 };
}

async function page(path) {
  try {
    const r = await fetch(`${SITE}${path}`, { headers: { "user-agent": "github-actions-release-check" }, signal: AbortSignal.timeout(60_000) });
    return { path, status: r.status, body: await r.text() };
  } catch {
    return { path, status: 0, body: "" };
  }
}

async function check() {
  const sha = env.RELEASE_SHA;
  const keep = (r) => writeFileSync("release-result.json", JSON.stringify({ at: new Date().toISOString(), sha, ...r }));
  let build = null;
  for (let i = 0; i < 80; i++) {
    const v = await page("/api/version");
    build = v.status === 200 ? buildOf(v.body) : null;
    if (servesBuild(build, sha)) break;
    await sleep(30_000);
  }
  if (!servesBuild(build, sha)) {
    // A newer commit on main took over while this waited: that one has its own check.
    const tip = await api("/branches/main").then((b) => b.commit.sha, () => sha);
    if (tip !== sha) {
      say(`main has moved on to ${tip.slice(0, 8)}: no verdict on ${sha.slice(0, 8)}`);
      return true;
    }
    // Nothing went live, so there is nothing to undo.
    keep({ ok: false, what: `is not live after 40 minutes (the site serves ${String(build ?? "nothing readable").slice(0, 8)}): its build was refused or failed`, undo: ["Nothing to undo: the site still serves the build before. Read the build's log in Vercel. docs/OWNER-RUNBOOK.md, 'A build was refused'."] });
    say(`not live: ${sha.slice(0, 8)}`);
    return false;
  }
  const first = [];
  for (const p of PAGES) first.push(await page(p));
  let v = pagesVerdict(first, first);
  if (!v.ok) {
    await sleep(60_000);
    const second = [];
    for (const p of PAGES) second.push(await page(p));
    v = pagesVerdict(first, second);
  }
  if (v.ok) {
    keep({ ok: true });
    say(`live and answering: ${sha.slice(0, 8)}, ${PAGES.length} pages`);
    return true;
  }
  const undo = undoSteps({ bad: sha, ...(await lastGood(sha).catch(() => ({ good: null, commits: 0 }))) });
  keep({ ok: false, what: v.unsure ? "is live, but no page could be reached from GitHub (its network or the site)" : `is live and broken: ${v.broken.join(", ")}`, undo });
  say(`BROKEN: ${v.broken.join(", ")}\n\n${undo.join("\n")}`);
  return false;
}

if (process.argv[2] === "decide") {
  const d = await decide();
  say(`release: ${d.go} (${d.why})`);
  output("go", d.go);
  output("sha", d.sha ?? "");
} else if (process.argv[2] === "alarm" && !switched().pageAlarm) {
  say("the page alarm is switched off (scripts/release-switch.json)");
} else if (process.argv[2] === "check" || process.argv[2] === "alarm") {
  process.exitCode = (await check()) ? 0 : 1;
} else {
  console.error("usage: node scripts/release.mjs decide|check|alarm");
  process.exitCode = 2;
}
