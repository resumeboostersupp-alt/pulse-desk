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
 * The summary kept on the site (kv "github-jobs", POST /api/jobs?actions=store): per workflow its latest run on main
 * (conclusion, when, how it was started, a link), its schedule's expected and actual starts over the last 7 days, and
 * what the upkeep did. Only public facts: the repository is public, and every run page is public.
 */
export function summaryFor(workflows, nowMs) {
  return {
    at: new Date(nowMs).toISOString(),
    workflows: workflows.map((w) => ({
      file: w.file,
      name: w.name,
      scheduled: w.crons.length > 0,
      last: w.last ? { conclusion: runWord(w.last), at: w.last.created_at ?? null, event: w.last.event ?? null, url: w.last.html_url ?? null } : null,
      expected7: w.expected7 ?? null,
      started7: w.started7 ?? null,
      action: w.action ?? null,
    })),
  };
}
