// The clock (rt2; rules and the why in rt-clock-lib.mjs). Run by .github/workflows/rt-clock.yml as chain a, chain b or
// a backup start. Environment: GITHUB_TOKEN (the job's own token: actions write), GITHUB_REPOSITORY, GITHUB_RUN_ID,
// CLOCK_CHAIN (a | b | start), CRON_SECRET (only for the once-a-window heartbeat), SITE. Secrets are read by name and
// never printed; the log carries workflow names, times and HTTP codes only.
//
// API use (the job token's allowance is 1,000 an hour for the whole repository): the run list of this workflow every
// 2 minutes (30 an hour a chain), one list of recent runs when a start is being judged (a few an hour), and the starts
// themselves; chain b looks twice an hour whether the Watch was started (algo35). The site: the Watch's nudge and the late read (kpm174) twice an hour (chain a) and one heartbeat per window per chain.
import { readdirSync, readFileSync } from "node:fs";
import { beatOf, clockJobs, UPKEEP_FILE, upkeepDue, dueStarts, earliestPending, HANDOVER_MIN, LAST_MIN, lateDue, nudgeDue, onStart, otherMissing, SELF, standInDue, successorOf, WATCH_EVERY_MS, WATCH_FILE, watchStarted } from "./rt-clock-lib.mjs";

const env = process.env;
const repo = env.GITHUB_REPOSITORY;
const token = env.GITHUB_TOKEN;
const SITE = env.SITE ?? "https://pulse-desk-kappa-two.vercel.app";
const chain = env.CLOCK_CHAIN === "a" || env.CLOCK_CHAIN === "b" ? env.CLOCK_CHAIN : "start";
const TICK_MS = Number(env.CLOCK_TICK_MS ?? 15_000);
if (!repo || !token) {
  console.log("GITHUB_REPOSITORY and GITHUB_TOKEN are needed.");
  process.exit(1);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().slice(11, 19);
const state = { nudges: 0, starts: [], watch: { checks: 0, restarted: [] }, apiCalls: 0 };

async function api(path, init = {}) {
  state.apiCalls++;
  const r = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "pulse-desk-clock", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok && r.status !== 204) throw new Error(`GitHub answered ${r.status} for ${path.split("?")[0]}`);
  return r.status === 204 ? null : r.json();
}
const clockRuns = async () => (await api(`/actions/workflows/${SELF}/runs?per_page=30`))?.workflow_runs ?? [];
const dispatch = (file, inputs) => api(`/actions/workflows/${file}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main", ...(inputs ? { inputs } : {}) }), headers: { "content-type": "application/json" } });

const startRuns = await clockRuns();
const self = startRuns.find((r) => String(r.id) === String(env.GITHUB_RUN_ID));
const me = { id: env.GITHUB_RUN_ID, chain, createdMs: self ? Date.parse(self.created_at) : Date.now() };
const first = onStart(startRuns, me, Date.now());
if (first.act === "ensure") {
  for (const c of first.start) {
    await dispatch(SELF, { chain: c });
    console.log(`${stamp()} started chain ${c}`);
  }
  if (!first.start.length) console.log("both chains are running; nothing to do");
  process.exit(0);
}
if (first.act === "exit") {
  console.log(`${stamp()} ${first.why}; this run leaves`);
  process.exit(0);
}

if (first.waitFor) {
  for (let i = 0; i < 10; i++) {
    const runs = await clockRuns();
    if (!runs.some((r) => String(r.id) === first.waitFor && r.status === "in_progress")) break;
    console.log(`${stamp()} waiting for run ${first.waitFor} of chain ${chain} to leave`);
    await sleep(30_000);
  }
}

const texts = Object.fromEntries(readdirSync(".github/workflows").filter((f) => /\.ya?ml$/.test(f)).map((f) => [f, readFileSync(`.github/workflows/${f}`, "utf8")]));
const jobs = clockJobs(texts);
console.log(`${stamp()} chain ${chain}: keeping time for ${jobs.map((j) => j.file).join(", ")}`);
const asked = new Set();
let lastNudge = null, lastLate = null, lastStandIn = null, lastUpkeep = null, lastWatch = 0, beatWindow = null, handedOver = false;

async function nudge() {
  // The Watch's first step, at its own minute (it runs the collector when the last run is over 14 minutes old; the
  // collector's lease stops a second run). Public route; no secret.
  try {
    const r = await fetch(`${SITE}/api/tick?then=lanes`, { headers: { "user-agent": "github-actions-clock" }, signal: AbortSignal.timeout(290_000) });
    console.log(`${stamp()} nudge: HTTP ${r.status}`);
  } catch (e) {
    console.log(`${stamp()} nudge: no answer (${e instanceof Error ? e.name : "error"})`);
  }
  // jobs1: then the steps that run skipped for want of time (jobs/tail.ts; once a half hour, whoever asks first, and
  // only in the first 13 minutes of the half hour). Only the content-free counts are printed (public log).
  if (!env.CRON_SECRET) return;
  try {
    const r = await fetch(`${SITE}/api/jobs?mode=collector-tail`, { headers: { authorization: `Bearer ${env.CRON_SECRET}`, "user-agent": "github-actions-clock" }, signal: AbortSignal.timeout(300_000) });
    const j = await r.json().catch(() => null);
    console.log(`${stamp()} tail: HTTP ${r.status}, ran ${j?.ran ?? "?"}, ${Array.isArray(j?.asked) ? j.asked.length : 0} step(s) asked`);
  } catch (e) {
    console.log(`${stamp()} tail: no answer (${e instanceof Error ? e.name : "error"})`);
  }
}

async function lateRead() {
  // kpm174: the site decides (its switches, what this half hour has read, Kalshi's pause) and answers in counts.
  if (!env.CRON_SECRET) return;
  try {
    const r = await fetch(`${SITE}/api/jobs?mode=late-bets`, { headers: { authorization: `Bearer ${env.CRON_SECRET}`, "user-agent": "github-actions-clock" }, signal: AbortSignal.timeout(300_000) });
    const j = await r.json().catch(() => null);
    console.log(`${stamp()} late read: HTTP ${r.status}, ran ${j?.ran ?? "?"}, ${String(j?.note ?? "").slice(0, 200)}`);
  } catch (e) {
    console.log(`${stamp()} late read: no answer (${e instanceof Error ? e.name : "error"})`);
  }
}

/** algo35: chain b starts the Watch when nobody has. Two looks 20 s apart, so a start that the list shows late is not doubled; the site's switch decides. */
async function standIn() {
  const started = async () => watchStarted(((await api(`/actions/workflows/${WATCH_FILE}/runs?per_page=5`))?.workflow_runs ?? []).map((r) => ({ createdMs: Date.parse(r.created_at) })), Date.now());
  if (!env.CRON_SECRET || (await started())) return;
  const r = await fetch(`${SITE}/api/jobs?mode=clock-stand-in`, { headers: { authorization: `Bearer ${env.CRON_SECRET}`, "user-agent": "github-actions-clock" }, signal: AbortSignal.timeout(20_000) });
  if ((await r.json().catch(() => null))?.on !== true) return console.log(`${stamp()} ${WATCH_FILE} was not started; standing in is switched off`);
  await sleep(20_000);
  if (await started()) return;
  await dispatch(WATCH_FILE);
  state.starts.push({ file: WATCH_FILE, due: new Date(Math.floor(Date.now() / 1_800_000) * 1_800_000 + 7 * 60_000).toISOString().slice(0, 16), at: new Date().toISOString().slice(0, 19) });
  console.log(`${stamp()} started ${WATCH_FILE} in chain a's place`);
}

async function startMissed(now) {
  const from = earliestPending(jobs, now, asked);
  if (from == null) return;
  const since = new Date(from - 3 * 60_000).toISOString();
  const runs = ((await api(`/actions/runs?created=%3E%3D${encodeURIComponent(since)}&per_page=100`))?.workflow_runs ?? []).map((r) => ({ file: String(r.path ?? "").split("/").pop(), createdMs: Date.parse(r.created_at) }));
  for (const d of dueStarts(jobs, runs, now, asked)) {
    asked.add(d.key);
    if (d.started) continue;
    try {
      await dispatch(d.file);
      state.starts.push({ file: d.file, due: new Date(d.fire).toISOString().slice(0, 16), at: new Date().toISOString().slice(0, 19) });
      console.log(`${stamp()} started ${d.file} (due ${new Date(d.fire).toISOString().slice(11, 16)}Z, GitHub had not started it)`);
    } catch (e) {
      failedStarts++;
      console.log(`${stamp()} could not start ${d.file}: ${e instanceof Error ? e.message : "error"}`);
    }
  }
}

async function beat(now) {
  // Once per database window, after the collector's own writes: one kv row per chain.
  const d = new Date(now);
  const m = d.getUTCMinutes() % 30;
  const win = Math.floor(now / 1_800_000);
  if (m < 8 || m >= 10 || beatWindow === win || !env.CRON_SECRET) return;
  beatWindow = win;
  try {
    const r = await fetch(`${SITE}/api/jobs?clock=beat`, { method: "POST", body: JSON.stringify(beatOf(me, state, now)), headers: { "content-type": "application/json", authorization: `Bearer ${env.CRON_SECRET}`, "user-agent": "github-actions-clock" }, signal: AbortSignal.timeout(30_000) });
    console.log(`${stamp()} heartbeat stored: HTTP ${r.status}`);
  } catch {
    console.log(`${stamp()} heartbeat: no answer`);
  }
}

// cicd2 (CI/CD audit 2 item 13): the clock carries on through errors, but its run ends red when starts failed
// (a token or rate-limit refusal leaves the clock green while no job starts) or the loop kept failing, so the
// upkeep's failing rule and the run list see it. A few errors over six hours are noise: the limits are below.
let failedStarts = 0;
let loopErrors = 0;
const FAILED_STARTS_RED = 3;
const LOOP_ERRORS_RED = 12;
for (;;) {
  const now = Date.now();
  const ranMin = (now - me.createdMs) / 60_000;
  try {
    if (chain === "a") {
      if (nudgeDue(now, lastNudge)) {
        lastNudge = now;
        state.nudges++;
        void nudge();
      }
      if (lateDue(now, lastLate)) {
        lastLate = now;
        void lateRead();
      }
      await startMissed(now);
      if (upkeepDue(now, lastUpkeep)) {
        lastUpkeep = now;
        await dispatch(UPKEEP_FILE);
        console.log(`${stamp()} started the upkeep (daily and weekly jobs GitHub dropped)`);
      }
    }
    await beat(now);
    if (chain === "b" && standInDue(now, lastStandIn)) {
      lastStandIn = now;
      void standIn().catch((e) => console.log(`${stamp()} stand-in: ${e instanceof Error ? e.message : "error"}`));
    }
    if (now - lastWatch >= WATCH_EVERY_MS) {
      lastWatch = now;
      state.watch.checks++;
      const runs = await clockRuns();
      if (successorOf(runs, me, now)) {
        console.log(`${stamp()} the next run of chain ${chain} has started; this run leaves`);
        break;
      }
      const missing = otherMissing(runs, me, now);
      if (missing) {
        await dispatch(SELF, { chain: missing });
        state.watch.restarted.push(new Date(now).toISOString().slice(0, 16));
        console.log(`${stamp()} chain ${missing} was not running; started it`);
      }
      if (ranMin >= HANDOVER_MIN && !handedOver) {
        handedOver = true;
        await dispatch(SELF, { chain });
        console.log(`${stamp()} started the next run of chain ${chain}`);
      }
    }
  } catch (e) {
    loopErrors++;
    console.log(`${stamp()} ${e instanceof Error ? e.message : "error"}; carrying on`);
  }
  if (ranMin >= LAST_MIN) {
    console.log(`${stamp()} near GitHub's 6-hour stop; this run leaves`);
    break;
  }
  await sleep(TICK_MS - (Date.now() % TICK_MS));
}
console.log(`nudges ${state.nudges}, starts ${state.starts.length}, other-chain checks ${state.watch.checks}, restarts ${state.watch.restarted.length}, API requests ${state.apiCalls}`);
if (failedStarts >= FAILED_STARTS_RED || loopErrors >= LOOP_ERRORS_RED) {
  console.log(`::error::the clock could not start ${failedStarts} job(s) and hit ${loopErrors} error(s) this run (red at ${FAILED_STARTS_RED} failed starts or ${LOOP_ERRORS_RED} errors)`);
  process.exit(1);
}
