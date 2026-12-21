// cicd1 (owner 2026-12-21: "A good ci/dc pipeline ensures that I can get real time data right"): the missed-run alarm.
// A timed data job (src/lib/workflow-schedules.ts) whose newest run began before the last three of its own scheduled
// starts is more than two of its cadences late: GitHub dropped the starts and neither the clock (rt-clock.yml, within
// 6 minutes) nor the upkeep (actions-upkeep.yml, after 12) started it again. The figures that job writes are then
// ageing with nobody saying why. Read from the Watch's stored run list (actions-runs.ts, newest run of each workflow),
// judged as of that list's own time, so an old list is not a false "late" for every job. The Watch writes the list, so
// in it the Watch always looks on time: it is judged by the list's age against the present instead. Amber: shown in the
// header's health pill and on /api/health; the upkeep's stall rule (6 hours or twice the schedule, whichever is longer)
// is the one that opens a GitHub issue.
import { firesBetween } from "../../scripts/actions-upkeep-lib.mjs";
import type { WorkflowSchedule } from "./workflow-schedules.ts";

/** The Watch: the job that stores the run list. */
export const LIST_WRITER = "collect.yml";
/** Starts missed in a row before a job is called late: more than two cadences after the start it last made. */
export const MISSED_STARTS = 3;
/** A scheduled start is counted as missed only this long after its time (the upkeep's own grace). */
export const MISSED_GRACE_MS = 12 * 60_000;
/** A run begun this long before a start's time still counts for it (actions-upkeep-lib.mjs EARLY_MIN). */
export const EARLY_MS = 2 * 60_000;
/** Starts are counted over this window before the list's time first (keeps one read cheap). */
export const LOOKBACK_MS = 4 * 86_400_000;
/**
 * cicd2 round 2: and over this one when the short window holds fewer than MISSED_STARTS of them. With the 4 days alone a
 * weekly job (proof-digest, repo-files) could never be called late, and a weekday job that had stopped for good turned
 * quiet again every weekend.
 */
export const LONG_LOOKBACK_MS = 35 * 86_400_000;

export type LateRun = { workflow: string; file: string; missed: number; lastRunAt: number; dueSince: number };
export type LateItem = { id: string; level: "amber"; text: string };

type Log = { storedAt: number; latest: { workflow: string; at: number; branch?: string | null }[] } | null;

/** The scheduled starts a job has missed since its newest run, as of `asOf`; null when it is on time or unknown. */
export function missedStarts(s: WorkflowSchedule, lastRunAt: number, asOf: number): LateRun | null {
  if (!Number.isFinite(lastRunAt) || !Number.isFinite(asOf) || lastRunAt > asOf) return null;
  const since = lastRunAt + EARLY_MS;
  const over = (ms: number) => firesBetween(s.crons, Math.max(since, asOf - ms), asOf - MISSED_GRACE_MS).filter((t) => t > since);
  let fires = over(LOOKBACK_MS);
  if (fires.length < MISSED_STARTS && since < asOf - LOOKBACK_MS) fires = over(LONG_LOOKBACK_MS);
  if (fires.length < MISSED_STARTS) return null;
  return { workflow: s.workflow, file: s.file, missed: fires.length, lastRunAt, dueSince: fires[0] };
}

/**
 * Every timed data job more than two cadences late in the stored list. A job missing from the list is left to the
 * upkeep's stall rule (never run, or not listed this time); a newest run on a branch other than main says nothing about
 * main's schedule and is left out.
 */
export function lateRuns(log: Log, schedules: readonly WorkflowSchedule[]): LateRun[] {
  if (!log || !Number.isFinite(log.storedAt) || !Array.isArray(log.latest)) return [];
  const newest = new Map<string, { at: number; branch?: string | null }>();
  for (const r of log.latest) if (r && typeof r.workflow === "string") newest.set(r.workflow, r);
  const out: LateRun[] = [];
  for (const s of schedules) {
    const r = newest.get(s.workflow);
    if (!r || (r.branch && r.branch !== "main")) continue;
    const late = missedStarts(s, Number(r.at), log.storedAt);
    if (late) out.push(late);
  }
  return out;
}

const hours = (ms: number) => (ms >= 2 * 3_600_000 ? `${Math.round(ms / 3_600_000)} hours` : `${Math.round(ms / 60_000)} minutes`);

/** The health items: one amber item per late job (id late:<file>), the Watch by the age of the list it stores. */
export function lateItems(log: Log, schedules: readonly WorkflowSchedule[], now: number): LateItem[] {
  if (!log) return [];
  const writer = schedules.find((s) => s.file === LIST_WRITER);
  const quiet = writer ? missedStarts(writer, log.storedAt, now) : null;
  const own: LateItem[] = quiet
    ? [{ id: "late:collect", level: "amber", text: `The scheduled job "${quiet.workflow}" last stored its report ${hours(now - log.storedAt)} ago, ${quiet.missed} scheduled starts back: it has stopped or its report is being refused, and the other jobs' lateness is not known since then.` }]
    : [];
  const others = lateRuns(log, schedules.filter((s) => s.file !== LIST_WRITER));
  return own.concat(others.map((l) => ({
    id: `late:${l.file.replace(/\.ya?ml$/, "")}`,
    level: "amber" as const,
    text: `The scheduled job "${l.workflow}" has missed its last ${l.missed} scheduled starts: its newest run began ${hours(log.storedAt - l.lastRunAt)} before the stored run list, so the figures it writes are ageing.`,
  })));
}
