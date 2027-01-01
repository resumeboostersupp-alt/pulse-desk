// The clock's pure rules (rt2, owner 2026-12-19: "run as many actions jobs as you need to get real time data - we have
// free actions minutes"). Tested in rt-clock-lib.test.mjs; run by scripts/rt-clock.mjs (.github/workflows/rt-clock.yml).
//
// Why: GitHub's scheduler starts this repository's timed jobs late or not at all. In the 20 days to 2026-12-19 the
// Watch (collect.yml, due 48 times a day at :07 and :37) started 67 times, a median 5.8 hours apart, and only 14 of
// about 960 half hours had a Watch start inside the database's write window (the first ten minutes of each half
// hour). The upkeep's catch-up comes 12 minutes after the due time, when the window has shut, so a caught-up Watch finds
// it closed. The collector kept going only when a page was open (each open page nudges /api/tick) or on Vercel's two
// daily crons. The clock is a pair of long-running jobs (chains a and b, up to 6 hours each, each starting its own
// successor) that keep time to the minute: at :07 and :37 they nudge the collector exactly as the Watch's first step
// does, and a minute after each half-hourly or hourly job's own cron time they start (workflow_dispatch) any whose
// start GitHub dropped, while its window is still open. The two chains watch each other: one that stops is started
// again by the other within about 2 minutes. A scheduled start (the backup) starts whichever chain is missing and exits.
import { lastFire, readWorkflow } from "./actions-upkeep-lib.mjs";

export const SELF = "rt-clock.yml";
/** Workflows the clock never starts: its own, the checks started by events, and the upkeep (which has its own schedule). */
export const NEVER = new Set([SELF, "ci.yml", "live-check.yml", "post-deploy.yml", "health-alert.yml", "actions-upkeep.yml"]);
/** Only jobs due at least this often are the clock's to start (the upkeep keeps the daily and weekly ones). */
export const MAX_CADENCE_MIN = 60;
/** A minute for GitHub's own start, then the clock starts the job itself; never later than this after the due time. */
export const GRACE_MIN = 1;
export const LATEST_MIN = 6;
/** A run begun this long before the due time still counts for it. */
export const EARLY_MIN = 2;
/** The Watch's nudge: the same call its first step makes, at its own minutes. */
export const NUDGE_MINUTES = [7, 37];
/** One run lasts up to this long: GitHub stops a job at 6 hours. */
export const HANDOVER_MIN = 340;
export const LAST_MIN = 352;
/** How often a chain looks at the other (one API request). */
export const WATCH_EVERY_MS = 2 * 60_000;

/** The workflows the clock may start, with their cron lines: timed, startable by hand, due at least hourly. */
export function clockJobs(texts) {
  const out = [];
  for (const [file, text] of Object.entries(texts)) {
    if (NEVER.has(file)) continue;
    const wf = readWorkflow(text);
    if (!wf.dispatch || !wf.crons.length) continue;
    if (cadenceMin(wf.crons) > MAX_CADENCE_MIN || firesOnTuesday(wf.crons) < MIN_FIRES_A_DAY) continue;
    out.push({ file, name: wf.name ?? file, crons: wf.crons });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

/** ... and at least this many times on a weekday (a daily job with two close fires is the upkeep's). */
export const MIN_FIRES_A_DAY = 8;
const TUESDAY = Date.parse("2026-12-15T00:00:00Z");
export function firesOnTuesday(crons) {
  let n = 0;
  for (let t = TUESDAY; t < TUESDAY + 86_400_000; t += 60_000) if (lastFire(crons, t, 0.001) === t) n++;
  return n;
}

/** The shortest gap in minutes between fires of a set of cron lines over one weekday (Tuesday) and its night. */
export function cadenceMin(crons) {
  const day = Date.parse("2026-12-15T00:00:00Z");
  let prev = null, best = Infinity;
  for (let t = day; t < day + 86_400_000; t += 60_000) {
    if (lastFire(crons, t, 0.001) !== t) continue;
    if (prev != null) best = Math.min(best, (t - prev) / 60_000);
    prev = t;
  }
  return best;
}

/**
 * The jobs due a start now: fired between LATEST_MIN and GRACE_MIN minutes ago, with no run of the workflow created at
 * or after the fire time less EARLY_MIN. `runs`: [{file, createdMs}] (every run created since the earliest fire asked
 * about). `asked`: fires already handled (file@ms), so each fire is started at most once.
 */
export function dueStarts(jobs, runs, nowMs, asked = new Set()) {
  const out = [];
  for (const j of jobs) {
    const fire = lastFire(j.crons, nowMs, 1);
    if (fire == null) continue;
    const age = nowMs - fire;
    if (age < GRACE_MIN * 60_000 || age > LATEST_MIN * 60_000) continue;
    const key = `${j.file}@${fire}`;
    if (asked.has(key)) continue;
    const started = runs.some((r) => r.file === j.file && r.createdMs >= fire - EARLY_MIN * 60_000);
    out.push({ file: j.file, fire, key, started });
  }
  return out;
}

/** The earliest fire time among the jobs whose start is being judged now (the runs list is asked from there). */
export function earliestPending(jobs, nowMs, asked = new Set()) {
  let min = null;
  for (const j of jobs) {
    const fire = lastFire(j.crons, nowMs, 1);
    if (fire == null) continue;
    const age = nowMs - fire;
    if (age < GRACE_MIN * 60_000 || age > LATEST_MIN * 60_000 || asked.has(`${j.file}@${fire}`)) continue;
    if (min == null || fire < min) min = fire;
  }
  return min;
}

/** Whether the nudge is due: the Watch's own minute, once per half hour (`lastNudgeMs` the previous nudge). */
export function nudgeDue(nowMs, lastNudgeMs) {
  const d = new Date(nowMs);
  const m = d.getUTCMinutes();
  if (!NUDGE_MINUTES.includes(m) || d.getUTCSeconds() < 10) return false;
  return lastNudgeMs == null || nowMs - lastNudgeMs > 20 * 60_000;
}

/**
 * kpm174: the one late call for the exchanges' read, in minute 12 and 42: after the Watch's usual start (:08, :38) and still
 * inside the lanes' 13 minutes. This job already has its machine, so it is not held up when GitHub has none left for the Watch.
 */
export const LATE_MINUTES = [12, 42];
export function lateDue(nowMs, lastMs) {
  return LATE_MINUTES.includes(new Date(nowMs).getUTCMinutes()) && (lastMs == null || nowMs - lastMs > 20 * 60_000);
}

/**
 * algo35: chain b's one look in minutes 9 and 39, a minute after chain a starts the Watch. On 2026-12-31 chain a's machine was lost between
 * 19:08 and 19:37; GitHub went on listing it as running until 19:57, so chain b, which goes by that list, started nothing and the half hour
 * of 19:30 passed without one price. Now b looks for the Watch itself.
 */
export const WATCH_FILE = "collect.yml";
export const STAND_IN_MINUTES = [9, 39];
export function standInDue(nowMs, lastMs) {
  return STAND_IN_MINUTES.includes(new Date(nowMs).getUTCMinutes()) && (lastMs == null || nowMs - lastMs > 20 * 60_000);
}
/** Whether the Watch of this half hour was started, by anyone: a run made from two minutes before its time (:07, :37) on. */
export function watchStarted(runs, nowMs) {
  const due = Math.floor(nowMs / 1_800_000) * 1_800_000 + 7 * 60_000;
  return runs.some((r) => r.createdMs >= due - EARLY_MIN * 60_000 && r.createdMs <= nowMs + 60_000);
}

/** A clock run as the runs list shows it: its chain from the run's title ("Clock a", "Clock b", "Clock start"). */
export function chainOf(run) {
  const m = /^Clock (a|b|start)\b/.exec(String(run?.display_title ?? ""));
  return m ? m[1] : null;
}

/** The live runs of one chain (queued or in progress, younger than GitHub's 6-hour stop), newest first. */
export function liveRuns(runs, chain, nowMs, exceptId = null) {
  return runs
    .filter((r) => chainOf(r) === chain && (r.status === "in_progress" || r.status === "queued" || r.status === "waiting" || r.status === "pending") && String(r.id) !== String(exceptId ?? "") && nowMs - Date.parse(r.run_started_at ?? r.created_at) < 362 * 60_000)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

/**
 * What a run does when it starts. `me`: {id, chain ("a" | "b" | "start"), createdMs}. Returns
 *   {act: "ensure", start: [chains]}   a backup start: start the missing chains, then exit
 *   {act: "exit", why}                 another run of this chain is already working and is not handing over
 *   {act: "run"}                       work as this chain (a successor waits for its predecessor to leave, see successorOf)
 */
export function onStart(runs, me, nowMs) {
  if (me.chain === "start") return { act: "ensure", start: ["a", "b"].filter((c) => !liveRuns(runs, c, nowMs, me.id).length) };
  const others = liveRuns(runs, me.chain, nowMs, me.id).filter((r) => r.status === "in_progress");
  const older = others.filter((r) => Date.parse(r.created_at) < me.createdMs);
  // An older run of the chain that is not yet handing over keeps the chain; this one is a duplicate.
  const working = older.find((r) => nowMs - Date.parse(r.run_started_at ?? r.created_at) < HANDOVER_MIN * 60_000);
  if (working) return { act: "exit", why: `run ${working.id} of chain ${me.chain} is working` };
  // A successor: the run handing over leaves within one look (2 minutes); this one waits for that, so the chain never
  // has two runs keeping time at once.
  return older.length ? { act: "run", waitFor: String(older[0].id) } : { act: "run" };
}

/** While running: whether a newer run of this chain has started (the successor): then this run leaves. */
export function successorOf(runs, me, nowMs) {
  return liveRuns(runs, me.chain, nowMs, me.id).find((r) => r.status === "in_progress" && Date.parse(r.created_at) > me.createdMs) ?? null;
}

/** While running: whether the other chain needs a start (nothing of it queued or in progress). */
export function otherMissing(runs, me, nowMs) {
  const other = me.chain === "a" ? "b" : "a";
  return liveRuns(runs, other, nowMs).length ? null : other;
}

/** The heartbeat the clock stores once per database window (POST /api/jobs?clock=beat). Pure shape check on the site. */
export function beatOf(me, s, nowMs) {
  return { v: 1, chain: me.chain, runId: String(me.id), startedAt: new Date(me.createdMs).toISOString(), at: new Date(nowMs).toISOString(), nudges: s.nudges, starts: s.starts.slice(-20), watch: s.watch, apiCalls: s.apiCalls };
}

/**
 * owner 2026-12-19, "This needs to update continuously": the daily and weekly jobs are the upkeep's (it starts any timed
 * job GitHub dropped, 12 minutes after its time, and re-enables disabled ones); its own 15-minute schedule is GitHub's
 * too, so the clock starts it at :04, :19, :34 and :49. Once per quarter hour (`lastMs` the previous start).
 */
export const UPKEEP_FILE = "actions-upkeep.yml";
export function upkeepDue(nowMs, lastMs) {
  const d = new Date(nowMs);
  if (d.getUTCMinutes() % 15 !== 4) return false;
  return lastMs == null || nowMs - lastMs > 10 * 60_000;
}
