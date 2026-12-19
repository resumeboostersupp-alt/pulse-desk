// The crypto developer reader on the Actions runner (rt2 stage 0; crypto-dev.yml). Reads every tracked coin's GitHub
// repositories (stars, forks, releases, 30-day pull requests and issues, commits and the people behind them, commit
// weeks, contributors) with the job's own token, paced under the limits GitHub sends back, and posts the pass to the
// site's job route inside the database's write window (POST /api/jobs?cryptodev=store), which merges it into the one
// store the Crypto developer tab and each coin's "code commits" reading use.
//
//   GITHUB_TOKEN=... CRON_SECRET=... node --experimental-strip-types scripts/crypto-dev-actions.mjs
//   DRY=1 (no site calls; the pass is written to crypto-dev-pass.json)   ONLY=owner/name,owner/name (a few repositories)
//
// Secrets are read by name from the environment and never printed. Refusal rule: a 403, 418, 429 or 451 from GitHub
// stops the pass at once; what was read is still posted with the refusal, and the site pauses GitHub for a day for
// every reader. A day-old pause recorded by the site (status call) means this run asks GitHub nothing.
import { appendFileSync, writeFileSync } from "node:fs";
import { readPart, Refused } from "../src/lib/crypto-dev.server.ts";
import { ALL_REPOS } from "../src/lib/crypto-repos.ts";
import { PASS_VERSION, coverageOf, isFullPass } from "../src/lib/crypto-dev-actions.ts";

const SITE = process.env.SITE ?? "https://pulse-desk-kappa-two.vercel.app";
const DRY = process.env.DRY === "1";
const TOKEN = process.env.GITHUB_TOKEN ?? "";
const SECRET = process.env.CRON_SECRET ?? "";
const ONLY = (process.env.ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const REPOS = ONLY.length ? ALL_REPOS.filter((r) => ONLY.includes(r)) : [...ALL_REPOS];
/** Gaps between requests: core well under the token's hourly allowance, search under 30 a minute. */
const PACE = Number(process.env.CD_PACE_SCALE ?? 1) || 1; // tests only: a fake GitHub needs no pacing
const CORE_GAP_MS = 1500 * PACE, SEARCH_GAP_MS = 2300 * PACE;
/**
 * Stop the pass while GitHub still says this many core requests are left. A job's GITHUB_TOKEN draws on one allowance
 * per repository (1,000 an hour, shared by every workflow here: the upkeep, post-deploy, the Watch's run list), so a
 * pass (about 500 to 650 requests) leaves room for them; a pass cut short is not full and the next one finishes it.
 */
const CORE_FLOOR = 250;
const PENDING_ROUNDS = 4, PENDING_WAIT_MS = 45_000 * PACE;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const windowOpen = (d = new Date()) => d.getUTCMinutes() % 30 < 10;
const summary = (line) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
};

if (!TOKEN) {
  summary("crypto dev: GITHUB_TOKEN is not set; nothing read.");
  process.exit(1);
}
if (!DRY && !SECRET) {
  summary("crypto dev: CRON_SECRET is not set; nothing read.");
  process.exit(1);
}

/** Sleeps until the database window is open with at least `room` minutes left in it (at most 31 minutes). */
async function untilWindow(room = 1) {
  for (;;) {
    const d = new Date();
    const m = d.getUTCMinutes() % 30;
    if (m < 10 - room) return;
    const toNext = ((30 - m) * 60 - d.getUTCSeconds()) * 1000 + 20_000;
    console.log(`waiting ${Math.round(toNext / 1000)} s for the database window`);
    await sleep(toNext);
  }
}

async function site(path, init = {}) {
  const res = await fetch(`${SITE}${path}`, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${SECRET}`, "User-Agent": "github-actions-crypto-dev" }, signal: AbortSignal.timeout(60_000) });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

const used = { core: 0, search: 0 };
let low = false;
let lastCore = 0, lastSearch = 0;
/** The fetch readPart uses: the token added, paced, and GitHub's remaining count watched. */
async function gh(input, init = {}) {
  const url = String(input);
  const isSearch = url.includes("/search/");
  const gap = isSearch ? SEARCH_GAP_MS : CORE_GAP_MS;
  const wait = (isSearch ? lastSearch : lastCore) + gap - Date.now();
  if (wait > 0) await sleep(wait);
  if (isSearch) lastSearch = Date.now();
  else lastCore = Date.now();
  const headers = { ...(init.headers ?? {}), Authorization: `Bearer ${TOKEN}`, "X-GitHub-Api-Version": "2022-11-28" };
  const res = await fetch(url, { ...init, headers });
  if (isSearch) used.search++;
  else used.core++;
  const leftH = res.headers.get("x-ratelimit-remaining"), resetH = res.headers.get("x-ratelimit-reset");
  const left = leftH == null ? NaN : Number(leftH);
  const reset = resetH == null ? NaN : Number(resetH) * 1000;
  if (Number.isFinite(left)) {
    if (!isSearch && left < CORE_FLOOR) low = true;
    // Search allows 30 a minute: when the minute's count is nearly spent, wait for its reset (never longer than 70 s).
    if (isSearch && left <= 1 && Number.isFinite(reset)) await sleep(Math.min(70_000, Math.max(0, reset - Date.now()) + 1000));
  }
  return res;
}

async function main() {
  const startedAt = new Date().toISOString();
  let before = null;
  if (!DRY) {
    await untilWindow(1);
    const st = await site("/api/jobs?cryptodev=status");
    if (st.status !== 200 || !st.body?.ok) {
      summary(`crypto dev: the status call answered HTTP ${st.status}; nothing read (the next run tries again).`);
      process.exit(1);
    }
    before = st.body.coverage;
    summary(`- before: ${before.whole} of ${before.coins} coins with whole rows (${before.partial} partial, ${before.empty} empty; oldest part ${before.oldestAt ?? "none"})`);
    if (st.body.paused) {
      summary(`crypto dev: GitHub is paused since ${st.body.paused.at} (answer ${st.body.paused.status}); this run asks it nothing.`);
      return;
    }
  }
  const store = { repos: {}, npm: {} };
  let refused = null;
  const read = async (repo, part) => {
    if (refused || low) return;
    try {
      await readPart(gh, store, repo, part, Date.now(), Date.now() + 180_000);
    } catch (e) {
      if (e instanceof Refused) refused = { host: e.host, status: e.status, at: new Date().toISOString() };
      else console.log(`${repo} ${part}: ${e instanceof Error ? e.message : "error"}`);
    }
  };
  // GitHub's two counted parts first, so it starts counting while the rest is read; then the rest; then the parts it
  // was still counting, a few times.
  for (const repo of REPOS) for (const part of ["weeks", "contributors"]) await read(repo, part);
  for (const repo of REPOS) for (const part of ["meta", "commits", "releases", "search"]) await read(repo, part);
  for (let round = 0; round < PENDING_ROUNDS && !refused && !low; round++) {
    const due = REPOS.flatMap((repo) => Object.keys(store.repos[repo]?.pending ?? {}).map((part) => [repo, part]));
    if (!due.length) break;
    console.log(`round ${round + 1}: ${due.length} parts GitHub was still counting; waiting ${PENDING_WAIT_MS / 1000} s`);
    await sleep(PENDING_WAIT_MS);
    for (const [repo, part] of due) await read(repo, part);
  }
  const pass = { version: PASS_VERSION, startedAt, finishedAt: new Date().toISOString(), repos: store.repos, requests: { ...used }, refused, stoppedLow: low };
  const cov = coverageOf(store, Date.now());
  const full = !ONLY.length && isFullPass(pass);
  summary(`- read: ${Object.keys(store.repos).length} repositories, ${used.core} core and ${used.search} search requests; ${full ? "a full pass" : "not a full pass"}${refused ? `; GitHub answered ${refused.status}, stopped` : ""}${low ? "; stopped with GitHub's remaining count low" : ""}`);
  summary(`- this pass alone: ${cov.whole} of ${cov.coins} coins whole`);
  if (DRY) {
    writeFileSync("crypto-dev-pass.json", JSON.stringify(pass));
    return;
  }
  const body = JSON.stringify(pass);
  for (let tries = 0; tries < 2; tries++) {
    await untilWindow(1);
    const r = await site("/api/jobs?cryptodev=store", { method: "POST", body, headers: { "content-type": "application/json" } });
    if (r.status === 409) continue;
    if (r.status !== 200 || !r.body?.ok) {
      summary(`crypto dev: storing answered HTTP ${r.status} ${r.body?.error ?? ""}`);
      process.exit(1);
    }
    const a = r.body.coverage;
    summary(`- stored ${r.body.parts} parts; after: ${a.whole} of ${a.coins} coins with whole rows (${a.partial} partial, ${a.empty} empty)${a.partialCoins.length ? `; partial: ${a.partialCoins.join(", ")}` : ""}`);
    return;
  }
  summary("crypto dev: the store call kept answering 'outside the database window'.");
  process.exit(1);
}

await main();
