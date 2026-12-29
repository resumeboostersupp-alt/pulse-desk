// The GitHub Actions jobs' last runs, for Sources › Data status (assets2-b, 2026-12-14). The collector's Watch job
// (collect.yml, inside the database window) lists the repository's recent workflow runs with GitHub's own token and
// posts them to /api/jobs?actions=store; this file cleans that list, keeps the newest run of each workflow and the
// market-hours refresh's tally for the day, and writes the lines the page shows. Pure.
//
// The market-hours refresh (market-refresh.yml) runs every 5 minutes on weekdays and writes nothing to the database, so
// its own runs cannot record themselves without waking the database; the Watch job records them twice an hour instead,
// when the database is awake anyway. Its line is therefore as of the last Watch run.
import { newYorkNow, isSession } from "./nyse-calendar.ts";

export const ACTIONS_RUNS_KEY = "actions-runs";
export const REFRESH_WORKFLOW = "Market-hours refresh";
/** How many runs one store accepts: the newest run of each job plus up to 100 of the refresh. */
export const MAX_RUNS = 260;
/** jobs1: how far back the failed-run list reaches. */
export const FAILED_WINDOW_MS = 24 * 3_600_000;

export type ActionsRun = { workflow: string; at: number; status: string; conclusion: string | null; event: string; url: string | null; /** jobs1: the run's branch, when the list carried it. */ branch?: string | null; /** cicd5: the failing tests' names, for CI on main. */ note?: string | null };
export type ActionsLog = {
  storedAt: number;
  latest: ActionsRun[];
  refresh: { day: string; runs: number; succeeded: number; failed: number } | null;
  /** jobs1 (owner 2026-12-20): every run on any branch that failed or ran out of time in the last 24 hours, newest first. */
  failed24?: ActionsRun[];
};

const URL_OK = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/;
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** One run from `gh run list --json workflowName,createdAt,status,conclusion,event,url`, or null when malformed. */
function cleanRun(raw: unknown): ActionsRun | null {
  const r = raw as Record<string, unknown> | null;
  const workflow = text(r?.workflowName, 80);
  const at = typeof r?.createdAt === "string" ? Date.parse(r.createdAt) : NaN;
  const status = text(r?.status, 20);
  if (!workflow || !Number.isFinite(at) || !status) return null;
  const url = text(r?.url, 200);
  return { workflow, at, status, conclusion: text(r?.conclusion, 20), event: text(r?.event, 30) ?? "", url: url && URL_OK.test(url) ? url : null, branch: text(r?.headBranch, 120), ...(text(r?.note, 280) ? { note: text(r?.note, 280) } : {}) };
}

/**
 * Cleans a posted run list into the stored log: the newest run of each workflow (sorted by name) and the market-hours
 * refresh's runs on the given New York day. Null when the body is not a list or holds no usable run.
 */
export function cleanActionsRuns(raw: unknown, now: number): ActionsLog | null {
  if (!Array.isArray(raw)) return null;
  const runs = raw.slice(0, MAX_RUNS).map(cleanRun).filter((r): r is ActionsRun => r != null).sort((a, b) => b.at - a.at);
  if (!runs.length) return null;
  const latest = new Map<string, ActionsRun>();
  for (const r of runs) if (!latest.has(r.workflow)) latest.set(r.workflow, r);
  const day = newYorkNow(now).day;
  const today = runs.filter((r) => r.workflow === REFRESH_WORKFLOW && newYorkNow(r.at).day === day && r.status === "completed");
  const refresh = isSession(day) || today.length ? { day, runs: today.length, succeeded: today.filter((r) => r.conclusion === "success").length, failed: today.filter((r) => r.conclusion === "failure" || r.conclusion === "timed_out").length } : null;
  const seen = new Set<string>();
  const failed24 = runs.filter((r) => {
    if (!isFailure(r) || now - r.at > FAILED_WINDOW_MS) return false;
    const k = r.url ?? `${r.workflow}|${r.at}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { storedAt: now, latest: [...latest.values()].sort((a, b) => a.workflow.localeCompare(b.workflow)), refresh, failed24 };
}

const isFailure = (r: ActionsRun) => r.status === "completed" && (r.conclusion === "failure" || r.conclusion === "timed_out");

export type FailureItem = { id: string; level: "red" | "amber"; text: string };

/** cicd5: failures in 24 hours that stay red even when the newest run succeeded. */
export const KEEPS_FAILING = 3;

/**
 * jobs1: the health items for the last 24 hours' failed runs, one per workflow and kind of branch. RED for a run on main
 * (a scheduled job, a hand start, main's own CI): the site's own jobs. AMBER for any other branch (a builder's or a pull
 * request's CI): shown on Data status and /api/health, no issue. A stored list over 3 hours old says so (the Watch
 * stores it twice an hour). cicd5: AMBER too once the job has succeeded on main since, unless it failed KEEPS_FAILING
 * times: a job that failed once and is well again used to stay red for the rest of the 24 hours.
 */
export function failureItems(log: ActionsLog | null, now: number): FailureItem[] {
  if (!log || !Array.isArray(log.failed24)) return [];
  const groups = new Map<string, ActionsRun[]>();
  for (const r of log.failed24) {
    if (now - r.at > FAILED_WINDOW_MS) continue;
    const onMain = !r.branch || r.branch === "main";
    const k = `${onMain ? "main" : "branch"}|${r.workflow}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const out: FailureItem[] = [];
  for (const [k, list] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    const [where, workflow] = k.split("|");
    const branches = [...new Set(list.map((r) => r.branch).filter((b): b is string => !!b))];
    const slug = workflow.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const newest = list.reduce((a, r) => Math.max(a, r.at), 0);
    const since = where === "main" && log.latest.find((r) => r.workflow === workflow && (!r.branch || r.branch === "main") && r.conclusion === "success" && r.at > newest);
    const well = !!since && list.length < KEEPS_FAILING;
    const note = list.find((r) => r.note)?.note;
    out.push({
      id: `${where === "main" ? "failed" : "failed-branch"}:${slug}`,
      level: where === "main" && !well ? "red" : "amber",
      text: `${workflow} failed ${list.length} time${list.length === 1 ? "" : "s"} in the last 24 hours ${where === "main" ? "on main" : `on ${branches.slice(0, 3).join(", ")}${branches.length > 3 ? ` and ${branches.length - 3} more` : ""}`} (newest ${nyClock(newest, now)})${since ? `; it has succeeded since (${nyClock(since.at, now)})` : ""}${note && !since ? `: ${note}` : ""}.`,
    });
  }
  if (now - log.storedAt > 3 * 3_600_000) out.push({ id: "failed:list-old", level: "amber", text: `The list of failed GitHub runs was last stored ${Math.round((now - log.storedAt) / 3_600_000)} hours ago (the Watch job stores it twice an hour).` });
  return out;
}

const nyClock = (ms: number, now: number): string => {
  const sameDay = newYorkNow(ms).day === newYorkNow(now).day;
  const opts: Intl.DateTimeFormatOptions = sameDay ? { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" };
  return `${new Intl.DateTimeFormat("en-US", opts).format(ms)} ET`;
};

const RESULT: Record<string, string> = { success: "succeeded", failure: "failed", cancelled: "was cancelled", skipped: "was skipped", timed_out: "ran out of time" };

/**
 * One workflow's line: "Watch: last run 2:37 PM ET, succeeded (scheduled)". cicd3: every red run reads as failed;
 * Alerts send no longer ends red on purpose (cicd2 moved its "alerts waiting" notice to an issue comment).
 */
export function runLine(r: ActionsRun, now: number): string {
  const result = r.status !== "completed" ? "still running" : (RESULT[r.conclusion ?? ""] ?? (r.conclusion ? r.conclusion.replace(/_/g, " ") : "no result"));
  const how = r.event === "schedule" ? "scheduled" : r.event === "workflow_dispatch" ? "started by hand" : r.event || "";
  return `${r.workflow}: last run ${nyClock(r.at, now)}, ${result}${how ? ` (${how})` : ""}`;
}

/** The headline for the market-hours refresh, as of the stored list. */
export function refreshLine(log: ActionsLog | null, now: number): string {
  if (!log) return "Market-hours refresh: no run list stored yet (the Watch job stores one twice an hour).";
  const last = log.latest.find((r) => r.workflow === REFRESH_WORKFLOW);
  const head = last ? runLine(last, now) : `${REFRESH_WORKFLOW}: no run in the stored list yet`;
  const t = log.refresh;
  const tally = t && t.runs ? `; ${t.succeeded} of ${t.runs} runs today succeeded${t.failed ? `, ${t.failed} failed` : ""}` : "";
  return `${head}${tally}. As of ${nyClock(log.storedAt, now)}.`;
}
