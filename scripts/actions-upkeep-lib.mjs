// The Actions upkeep's pure rules (actionsgreen, owner 2026-12-14: "make sure all of our actions runs succedd as well"
// and "make sure all action jobs run and complete"). Tested in actions-upkeep-lib.test.mjs.
//
// Why it exists: GitHub's own scheduler fired this repository's timed workflows only a small part of the time. In the
// week to 2026-12-14, Watch ("7,37 * * * *", 48 a day) started 13 times by schedule, marketstack (9 a day; 12 due since it was added on 12-12) twice,
// Health alert (12 a day) not in its first hours, and the daily jobs up to 16 hours late. GitHub documents schedules as best effort
// ("may be delayed during periods of high loads ... some queued jobs may be dropped"). So the upkeep job works out, from
// each workflow's own cron lines, when it should last have started, and starts (workflow_dispatch) any whose last run of
// any kind began before that. It is set off by many things (its own schedule, each CI run, each Watch run), so one late
// or dropped schedule no longer leaves a job unrun.

/** One cron field ("*", "*\/n", "a-b", "a-b/n", "a,b,c") as a set of allowed values within [lo, hi]. */
export function cronField(text, lo, hi) {
  const out = new Set();
  for (const part of String(text).split(",")) {
    const m = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part.trim());
    if (!m) throw new Error(`cron field not understood: ${text}`);
    const step = m[4] ? Number(m[4]) : 1;
    const from = m[1] === "*" ? lo : Number(m[2]);
    const to = m[1] === "*" ? hi : m[3] != null ? Number(m[3]) : m[4] ? hi : from;
    if (!(step > 0) || from < lo || to > hi || from > to) throw new Error(`cron field out of range: ${text}`);
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return out;
}

/** A five-field cron line, UTC, as GitHub reads it. Day of week 0-6 (7 is taken as 0). */
export function parseCron(line) {
  const f = String(line).trim().split(/\s+/);
  if (f.length !== 5) throw new Error(`a cron line has five fields: ${line}`);
  const dow = cronField(f[4].replace(/\b7\b/g, "0"), 0, 6);
  return { minute: cronField(f[0], 0, 59), hour: cronField(f[1], 0, 23), dom: cronField(f[2], 1, 31), month: cronField(f[3], 1, 12), dow, domAny: f[2] === "*", dowAny: f[4] === "*" };
}

function matches(c, d) {
  if (!c.minute.has(d.getUTCMinutes()) || !c.hour.has(d.getUTCHours()) || !c.month.has(d.getUTCMonth() + 1)) return false;
  const domOk = c.dom.has(d.getUTCDate());
  const dowOk = c.dow.has(d.getUTCDay());
  // Standard cron: when both day fields are restricted, either may match.
  if (c.domAny && c.dowAny) return true;
  if (c.domAny) return dowOk;
  if (c.dowAny) return domOk;
  return domOk || dowOk;
}

/** The latest time at or before `nowMs` (whole minutes) a set of cron lines fires; null within `lookbackDays`. */
export function lastFire(lines, nowMs, lookbackDays = 8) {
  const crons = lines.map(parseCron);
  let t = Math.floor(nowMs / 60_000) * 60_000;
  const stop = t - lookbackDays * 86_400_000;
  for (; t >= stop; t -= 60_000) {
    const d = new Date(t);
    if (crons.some((c) => matches(c, d))) return t;
  }
  return null;
}

/** Every fire time in (fromMs, toMs], for the expected-against-actual count. */
export function firesBetween(lines, fromMs, toMs) {
  const crons = lines.map(parseCron);
  const out = [];
  for (let t = Math.floor(fromMs / 60_000) * 60_000 + 60_000; t <= toMs; t += 60_000) if (crons.some((c) => matches(c, new Date(t)))) out.push(t);
  return out;
}

/**
 * A workflow file's name, its cron lines and whether it can be started by hand. A small reader for the shapes this
 * repository's files use (no YAML library: the job runs before any install).
 */
export function readWorkflow(text) {
  const name = /^name:\s*["']?(.+?)["']?\s*$/m.exec(text)?.[1] ?? null;
  const crons = [...text.matchAll(/^\s*-\s*cron:\s*["']([^"']+)["']/gm)].map((m) => m[1]);
  const dispatch = /^\s*workflow_dispatch:/m.test(text);
  return { name, crons, dispatch };
}

/** Minutes GitHub's own scheduler is given before the upkeep starts a job itself. */
export const GRACE_MIN = 12;
/** A start this long before the fire time still counts for it (a run begun a little early, or a clock skew). */
export const EARLY_MIN = 2;

/**
 * Whether a timed workflow is due a start: it should have fired at `fire` (ms), more than GRACE_MIN ago, and no run of
 * any kind (scheduled, by hand, by this job) began at or after it. `lastRunMs`: the newest run's creation time, or null.
 */
export function isDue(fire, lastRunMs, nowMs, graceMin = GRACE_MIN) {
  if (fire == null) return false;
  if (nowMs - fire < graceMin * 60_000) return false;
  return lastRunMs == null || lastRunMs < fire - EARLY_MIN * 60_000;
}

/** The conclusion of a run in one word for the site's line: success, failure, cancelled, running, ... */
export function runWord(run) {
  if (!run) return "never run";
  if (run.status && run.status !== "completed") return "running";
  return run.conclusion ?? "unknown";
}

/**
 * ops1 (2026-12-19): the longest gap between two fires of a set of cron lines over the last week, in ms (a weekday
 * job's weekend gap counts); null when it fires fewer than twice in 8 days (a weekly or monthly job: judged by
 * lookback, see stalledSince).
 */
export function cadenceMs(lines, nowMs) {
  // jobs1 (2026-12-20): the gaps are read over a week either side of now, so a job that fires twice in one evening a
  // week (the weekly digest: Sunday 22:02 and 23:02 UTC) shows its real week-long gap, not the hour between its two
  // fires. Read over the past week alone that hour was its "cadence", and it was called stalled 6 hours after its run.
  const fires = firesBetween(lines, nowMs - 8 * 86_400_000, nowMs + 8 * 86_400_000);
  if (fires.length < 2) return null;
  let gap = 0;
  for (let i = 1; i < fires.length; i++) gap = Math.max(gap, fires[i] - fires[i - 1]);
  return gap > RARE_GAP_MS ? null : gap;
}

/** A schedule with a quiet spell longer than this (4 days) is weekly or rarer: judged by lookback (stalledSince). */
export const RARE_GAP_MS = 4 * 86_400_000;

/**
 * Whether a timed workflow has stalled: no run of any kind for more than twice its cadence (plus GitHub's grace, and
 * never under STALL_FLOOR_HOURS),
 * though it was due in that time. Dispatching catches a dropped start; a stall means starts are not happening at all
 * (the workflow was disabled, a dispatch is refused, or runs are queued and never begin). Weekly and rarer jobs:
 * stalled when a fire is more than 2 days past with no run since. Returns the hours since the last run, else null.
 */
/** The shortest quiet spell called a stall, whatever the schedule (ops1). */
export const STALL_FLOOR_HOURS = 6;

export function stalledSince(lines, lastRunMs, nowMs) {
  if (!lines.length) return null;
  const cad = cadenceMs(lines, nowMs);
  // At least STALL_FLOOR_HOURS: GitHub's scheduler drops or delays most starts of a half-hourly job (Watch ran 1 to 3
  // hours apart in the week to 2026-12-19, its data kept fresh by the job routes and Vercel's cron), so a few missed
  // starts are its normal noise, not a stall worth an email.
  const limit = Math.max(STALL_FLOOR_HOURS * 3_600_000, cad != null ? 2 * cad + GRACE_MIN * 60_000 : 2 * 86_400_000);
  const fire = lastFire(lines, nowMs, 32);
  if (fire == null) return null;
  // Never run at all: stalled once a fire is past GitHub's grace (the upkeep would have started it by then).
  if (lastRunMs == null) return nowMs - fire > 2 * GRACE_MIN * 60_000 ? Infinity : null;
  if (cad != null) {
    if (nowMs - lastRunMs <= limit) return null;
  } else if (nowMs - fire <= limit || lastRunMs >= fire - EARLY_MIN * 60_000) return null;
  return (nowMs - lastRunMs) / 3_600_000;
}

/** How old the upkeep's stall file may be before the Health alert says the upkeep itself is not running. */
export const STALL_FILE_LIMIT_HOURS = 3;

/**
 * The Health alert's items from the upkeep's stall file (ops1): one red item per stalled workflow, and one when the
 * file is missing or older than STALL_FILE_LIMIT_HOURS (the upkeep, which restarts every dropped job, is not running).
 * Shaped like site-health.ts HealthItem (group "jobs", so an owner decision can acknowledge it).
 */
export function stallItems(raw, nowMs) {
  const at = raw && typeof raw === "object" ? Date.parse(String(raw.at)) : NaN;
  const todo = "Open the workflow in GitHub Actions: if it says it was disabled, press Enable workflow; if runs are queued and never start, check GitHub's status page; then run Actions upkeep by hand. docs/OWNER-RUNBOOK.md, 'Jobs stopped'.";
  if (!Number.isFinite(at) || nowMs - at > STALL_FILE_LIMIT_HOURS * 3_600_000) {
    return [{ id: "job:actions-upkeep", group: "jobs", level: "red", text: Number.isFinite(at) ? `The Actions upkeep (which restarts every scheduled job GitHub drops) last reported ${Math.round((nowMs - at) / 3_600_000)} hours ago.` : "The Actions upkeep (which restarts every scheduled job GitHub drops) has left no report.", todo }];
  }
  return (Array.isArray(raw.stalls) ? raw.stalls : []).map((s) => ({
    id: `stall:${String(s.file)}`,
    group: "jobs",
    level: "red",
    text: `The scheduled job "${String(s.name ?? s.file)}" ${s.never ? "has never run" : `has not run for ${Math.round(Number(s.hours) || 0)} hours`}, over twice its schedule${/started: due/.test(String(s.action ?? "")) ? ", though the upkeep started it again" : ""}${s.action ? ` (${String(s.action)})` : ""}.`,
    todo,
  }));
}
