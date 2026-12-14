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
export const MAX_RUNS = 150;

export type ActionsRun = { workflow: string; at: number; status: string; conclusion: string | null; event: string; url: string | null };
export type ActionsLog = { storedAt: number; latest: ActionsRun[]; refresh: { day: string; runs: number; succeeded: number; failed: number } | null };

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
  return { workflow, at, status, conclusion: text(r?.conclusion, 20), event: text(r?.event, 30) ?? "", url: url && URL_OK.test(url) ? url : null };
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
  return { storedAt: now, latest: [...latest.values()].sort((a, b) => a.workflow.localeCompare(b.workflow)), refresh };
}

const nyClock = (ms: number, now: number): string => {
  const sameDay = newYorkNow(ms).day === newYorkNow(now).day;
  const opts: Intl.DateTimeFormatOptions = sameDay ? { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" };
  return `${new Intl.DateTimeFormat("en-US", opts).format(ms)} ET`;
};

const RESULT: Record<string, string> = { success: "succeeded", failure: "failed", cancelled: "was cancelled", skipped: "was skipped", timed_out: "ran out of time" };

/** One workflow's line: "Watch: last run 2:37 PM ET, succeeded (scheduled)". */
/** The workflow that ends red on purpose: its red run is the content-free "alerts waiting" e-mail (reach, bet 2). */
export const ALERTS_SEND_WORKFLOW = "Alerts send";

export function runLine(r: ActionsRun, now: number): string {
  const result = r.status !== "completed" ? "still running" : r.workflow === ALERTS_SEND_WORKFLOW && r.conclusion === "failure" ? "ended red on purpose: alerts were sent and GitHub e-mailed that they are waiting" : (RESULT[r.conclusion ?? ""] ?? (r.conclusion ? r.conclusion.replace(/_/g, " ") : "no result"));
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
