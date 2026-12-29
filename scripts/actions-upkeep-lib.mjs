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

/** cicd2: the conclusions that mean a run did not do its work. */
export const FAILED_CONCLUSIONS = new Set(["failure", "timed_out", "startup_failure"]);
/** cicd5: judged by its own rule, one verdict per kind of check, with the test's name (ci-red-lib.mjs). */
export const FAIL_EXEMPT = new Set(["ci.yml"]);

/**
 * cicd2 (CI/CD audit 2 item 4, 2026-12-20): whether a workflow keeps failing, read from its runs on main (newest first,
 * GitHub's run objects). The stall rule counts any run, red or green, so a job that failed every time stayed quiet.
 * Red when: its last 3 finished runs all failed; or, for a timed job, no run has succeeded for over twice its cadence
 * (the stall rule's limits, applied to successes); or, for a weekly or rarer job (the backup), its newest finished
 * run failed (the next chance is a week away). Cancelled and skipped runs are not finished; the 3-failure rule needs a newest run under 7 days old. Returns
 * { why: "last-3-failed" | "no-success" | "latest-failed", hours } or null.
 */
export function failingState(lines, runs, nowMs) {
  const finished = (Array.isArray(runs) ? runs : []).filter((r) => r && r.status === "completed" && r.conclusion && r.conclusion !== "cancelled" && r.conclusion !== "skipped" && r.conclusion !== "neutral");
  if (!finished.length) return null;
  const failed = (r) => FAILED_CONCLUSIONS.has(r.conclusion);
  const lastOk = finished.find((r) => r.conclusion === "success");
  const hoursSinceOk = lastOk ? (nowMs - Date.parse(lastOk.created_at)) / 3_600_000 : null;
  // A hand-run study's old failures are history, not an alarm: the 3-failure rule reads only a newest run under 7 days old.
  const recent = nowMs - Date.parse(finished[0].created_at) < 7 * 86_400_000;
  if (recent && finished.length >= 3 && finished.slice(0, 3).every(failed)) return { why: "last-3-failed", hours: hoursSinceOk };
  if (!lines?.length) return null;
  // Weekly or rarer: fewer than two fires in 8 days, or gaps over 4 days (a weekly job fires twice in some 8-day spans).
  const cad = cadenceMs(lines, nowMs);
  if (cad == null || cad > 4 * 86_400_000) return failed(finished[0]) ? { why: "latest-failed", hours: hoursSinceOk } : null;
  // stalledSince on the newest success: null = fine; a number (Infinity: none of the runs read succeeded).
  const h = stalledSince(lines, lastOk ? Date.parse(lastOk.created_at) : null, nowMs);
  return h == null ? null : { why: "no-success", hours: h === Infinity ? null : h };
}

/**
 * cicd3: a workflow's key in health ids, the same as src/lib/actions-runs.ts failureItems makes from GitHub's
 * workflowName (the file's name: line, or its path when it has none).
 */
export const jobSlug = (name, file) => String(name ?? `.github/workflows/${file}`).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * cicd2: the Health alert's red items for the upkeep's failing list (upkeep-stalls.json "failing"), one per workflow
 * (scripts/health-issues.mjs keeps one GitHub issue per id, assigned to the owner, and closes it when the job succeeds
 * again). A file without the list (an upkeep before cicd2) gives none. cicd3: the id is "actions:failed:<job>", the
 * same id the site's last-24-hours failed-run item has (jobs1), so a job that failed once and then kept failing keeps
 * ONE issue from its first red run to its recovery (oneIssuePerJob merges the two items).
 */
export function failingItems(raw) {
  const list = raw && typeof raw === "object" && Array.isArray(raw.failing) ? raw.failing : [];
  const say = (s) => {
    const since = Number.isFinite(Number(s.hours)) && s.hours != null ? `its last success was ${Math.round(Number(s.hours))} hours ago` : "none of its recent runs succeeded";
    if (s.why === "last-3-failed") return `its last 3 runs failed (${since})`;
    if (s.why === "latest-failed") return `its latest run failed, and it runs weekly or less (${since})`;
    return `it has not succeeded for over twice its schedule (${since})`;
  };
  return list.map((s) => ({
    id: `actions:failed:${jobSlug(s.name, s.file)}`,
    group: "jobs",
    level: "red",
    text: `The job "${String(s.name ?? s.file)}" is failing: ${say(s)}.${s.url ? ` Newest run: ${String(s.url)}` : ""}`,
    todo: "Open the newest run, read the failed step and fix the cause; the issue closes by itself after the job's next success. docs/OWNER-RUNBOOK.md, 'Jobs stopped'.",
  }));
}

const LEVEL_RANK = { red: 3, amber: 2, green: 1 };
/**
 * cicd3: items with the same id become one (the worst level; each distinct text once, the first item's first), so one
 * problem keeps one GitHub issue. The site's failed-run item (actions:failed:<job>, from the last 24 hours' runs) and
 * the upkeep's failing item (the same id: its last 3 runs failed, or no success for twice its schedule) used to open
 * two issues for one job. Order is kept.
 */
export function oneIssuePerJob(items) {
  const out = [];
  const byId = new Map();
  for (const it of items) {
    const prev = byId.get(it.id);
    if (!prev) {
      const copy = { ...it };
      byId.set(it.id, copy);
      out.push(copy);
      continue;
    }
    if ((LEVEL_RANK[it.level] ?? 0) > (LEVEL_RANK[prev.level] ?? 0)) prev.level = it.level;
    if (it.text && !String(prev.text ?? "").includes(it.text)) prev.text = prev.text ? `${prev.text} ${it.text}` : it.text;
  }
  return out;
}

/** cicd3: the checks a main ruleset must require (ci.yml's job names; a test keeps the two in step). */
export const REQUIRED_CHECKS = ["ci-check", "ci-safety"];

/**
 * cicd3 drill (a), "a failing check blocks main": GitHub's answer for the rules that apply to main
 * (GET /repos/{repo}/rules/branches/main, readable with the job's own read token) must hold a required_status_checks
 * rule naming every REQUIRED_CHECKS context. Red while it does not: a commit whose tests fail can reach main, and Vercel
 * deploys main. Amber when the answer could not be read. The ruleset itself is the repository owner's to add (the
 * integrator's account has push, not admin); the item's todo says how. Item id "job:main-protected" (group jobs, so it
 * can be acknowledged with a reason and an expiry while the owner decides).
 */
export function mainRuleItems(raw) {
  const todo = "GitHub > the repository > Settings > Rules > Rulesets > New branch ruleset: target the default branch (main), Enforcement Active, no bypass list; tick 'Require status checks to pass', add ci-check and ci-safety (source GitHub Actions); tick 'Block force pushes' and 'Restrict deletions'; Save. docs/OWNER-RUNBOOK.md, 'Main must require CI'.";
  if (!Array.isArray(raw)) return [{ id: "job:main-protected", group: "jobs", level: "amber", text: "Whether main requires the CI checks could not be read from GitHub this run.", todo }];
  const have = new Set(raw.filter((r) => r && r.type === "required_status_checks").flatMap((r) => (Array.isArray(r.parameters?.required_status_checks) ? r.parameters.required_status_checks : []).map((c) => String(c?.context ?? ""))));
  const missing = REQUIRED_CHECKS.filter((c) => !have.has(c));
  if (!missing.length) return [{ id: "job:main-protected", group: "jobs", level: "green", text: `main requires ${REQUIRED_CHECKS.join(" and ")} to pass.`, todo }];
  return [{ id: "job:main-protected", group: "jobs", level: "red", text: `main does not require ${missing.join(" and ")} to pass, so a commit whose tests or safety checks fail can still reach main, and Vercel deploys main.`, todo }];
}

/** cicd3: copies of each kept state file (one Actions cache entry per run) left after a clean-up. */
export const KEEP_STATE_COPIES = 3;
/** cicd3: a cache made on a branch other than main and not used for this long is removed. */
export const BRANCH_CACHE_IDLE_DAYS = 2;
/** cicd3: removals per upkeep pass, so one pass stays small in API use. */
export const MAX_CACHE_DELETES = 40;

/**
 * cicd3 (CI/CD audit 2 item 16): which Actions cache entries to remove so the state the alarms keep there is never the
 * entry GitHub evicts. The cache is capped at 10 GB per repository and evicts the least recently used entries beyond
 * it (6.46 GB in 239 entries on 2026-12-20, 2.9 GB of them two one-off model caches on builder branches); the Health
 * alert's first-seen times, the upkeep's stall list, the database verdict and the filings state are saved there as a
 * new entry every run (key "<name>-<run id>", read back by prefix, newest first). Removed: every state entry but the
 * newest KEEP_STATE_COPIES of its name and branch, and any entry made on a branch other than main that has not been
 * used for BRANCH_CACHE_IDLE_DAYS. Main's own non-state caches (npm, model weights) are never touched. Oldest first,
 * at most MAX_CACHE_DELETES. Input: the API's actions_caches entries. Returns { remove: [entry], keptState, bytes }.
 */
export function cachePlan(caches, nowMs) {
  const list = (Array.isArray(caches) ? caches : []).filter((c) => c && c.id != null && typeof c.key === "string");
  const remove = new Map();
  const groups = new Map();
  for (const c of list) {
    const m = /^(.+)-(\d{8,})$/.exec(c.key);
    if (!m) continue;
    const g = `${c.ref}|${m[1]}`;
    groups.set(g, [...(groups.get(g) ?? []), c]);
  }
  let keptState = 0;
  for (const entries of groups.values()) {
    entries.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    keptState += Math.min(entries.length, KEEP_STATE_COPIES);
    for (const c of entries.slice(KEEP_STATE_COPIES)) remove.set(c.id, c);
  }
  for (const c of list) {
    if (c.ref === "refs/heads/main") continue;
    const used = Date.parse(c.last_accessed_at ?? c.created_at);
    if (Number.isFinite(used) && nowMs - used > BRANCH_CACHE_IDLE_DAYS * 86_400_000) remove.set(c.id, c);
  }
  const out = [...remove.values()].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).slice(0, MAX_CACHE_DELETES);
  return { remove: out, keptState, bytes: out.reduce((a, c) => a + (Number(c.size_in_bytes) || 0), 0) };
}
