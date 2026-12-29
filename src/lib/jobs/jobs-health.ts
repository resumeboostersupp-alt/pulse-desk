// The health page's "jobs" block (backend plan phase 1): each lane's last run (time, skipped steps, lease state), its
// week (runs, p50/p90 time, failures, killed runs), grading steps starved or over their declared time, the shadow
// week's comparison, hosts a step reached that jobs/lanes.ts does not list for it, and host_state's paused hosts.
// Pure: jobs-health.server.ts reads the rows, jobs-health.test.ts pins the rules. Amber at worst, never part of "ok"
// (turning a late job into a 503 is phase 8 of the plan).
import { GRADE_MAX_MS, LANES, type Lane } from "./lanes.ts";

export type LaneLastRow = { lane: string; status: string; slot: string; ms: number | null; note: string | null; running: boolean; killed: boolean; ageMin: number | null };
export type LaneWeekRow = { lane: string; runs: number; p50: number | null; p90: number | null; failed: number; killed: number; withSkips: number };
export type StepTimeRow = { job: string; runs: number; starved: number; p90: number | null; max: number | null };
export type ShadowRow = { windows: number; wouldSkip: number; firstSlot: string | null; /** audit18: the latest grading run's host lock note (which grader held a shared host longest). */ lastLock?: string | null };
export type UndeclaredRow = { job: string; host: string; requests: number };
/** weak47: a public data host that has refused n asks in a row, and when it is asked next (ingest/stored-pauses.ts). */
export type RefusingRow = { host: string; n: number; since: string; next: string };
export type PausedRow = { host: string; until: string; lastStatus: number | null };
export type JobsMode = { lanes: boolean; grading: "collector" | "lanes"; at?: string };
/** A shared host's lease row (migration 0352, host-lease.server.ts): counts since `since`. */
export type HostLockRow = { host: string; holder: string | null; held: boolean; requests: number; waitedMs: number; maxWaitMs: number; timeouts: number; takeovers: number; since: string; lastStart: string | null };

/**
 * audit17: the same counts from the lane windows since the lanes were last switched on (mode.at) only. The lanes went
 * off at 08:34Z on 2026-12-23 and on again at 04:31Z on 2026-12-24 with audit16's fixes deployed; the seven-day figures
 * still carried the 12-23 windows (stocks "failed 2" under the old rule, 13 undeclared hosts counted by the instance
 * before each step counted its own requests), so a reader could not tell whether the fixes held.
 */
export type SinceOnInput = { at: string; week: LaneWeekRow[]; undeclared: UndeclaredRow[]; /** audit19: host_lease_takeover rows logged since `at` (migration 0353); null when the log cannot be read. */ takeovers?: { real: number; stale: number } | null };
/** audit19: the takeover log's rows since `$1` (the lanes' switch-on time), real and stale (migration 0353; jobs-health.server.ts). */
export const SINCE_ON_TAKEOVERS_SQL = `select count(*) filter (where not stale)::int as real, count(*) filter (where stale)::int as stale from host_lease_takeover where at >= $1::timestamptz`;
export type JobsInput = { mode: JobsMode; last: LaneLastRow[]; week: LaneWeekRow[]; grading: StepTimeRow[]; shadow: ShadowRow; undeclared: UndeclaredRow[]; paused: PausedRow[]; refusing?: RefusingRow[]; locks?: HostLockRow[] | null; sinceOn?: SinceOnInput | null };

export type JobsBlock = {
  level: "green" | "amber";
  text: string;
  mode: JobsMode;
  lanes: Array<{ lane: Lane; last: { slot: string; status: string; seconds: number | null; ageMin: number | null; lease: "running" | "stopped by the host" | "finished"; skipped: string[] } | null; week: { runs: number; p50S: number | null; p90S: number | null; failed: number; killed: number; withSkips: number } }>;
  grading: { starved: Array<{ step: string; runs: number }>; overBound: Array<{ step: string; maxS: number; boundS: number }> };
  shadow: { windows: number; wouldSkip: number; since: string | null; readyToSwitch: boolean; lastLock?: string };
  undeclaredHosts: UndeclaredRow[];
  pausedHosts: PausedRow[];
  /** ownerdec1: one reader per shared host across the lanes. null: the lease tables are missing (migration 0352). */
  hostLocks: { rows: number; requests: number; takeovers: number; timeouts: number; hosts: HostLockRow[] } | null;
  /** audit17: each lane's windows, failures and skips, and the undeclared hosts, since the lanes were last switched on. */
  sinceOn?: { at: string; lanes: Array<{ lane: Lane; runs: number; failed: number; killed: number; withSkips: number }>; undeclaredHosts: UndeclaredRow[]; /** audit19: logged takeovers since `at`, real and stale (absent when the log could not be read). */ takeovers?: { real: number; stale: number } } | null;
};

/** Step names a lane's summary note lists as skipped ("…; skipped: scan, plays; …"). */
export function skippedFrom(note: string | null): string[] {
  const m = /skipped: ([^;]+)/.exec(note ?? "");
  return m ? m[1].split(",").map((s) => s.trim()).filter(Boolean) : [];
}

const secs = (ms: number | null) => (ms == null || !Number.isFinite(Number(ms)) ? null : Math.round(Number(ms) / 100) / 10);

/** A lane is late when lanes are on and its last run started more than 65 minutes ago (two windows and a margin). */
export const LANE_LATE_MIN = 65;
/** The shadow week: seven days of comparisons with no grading step the lane plan would have skipped. */
export const SHADOW_DAYS = 7;

export function judgeJobs(input: JobsInput, now: number): JobsBlock {
  const problems: string[] = [];
  const lanes = LANES.map((lane) => {
    const l = input.last.find((r) => r.lane === lane);
    const w = input.week.find((r) => r.lane === lane);
    const last = l
      ? { slot: l.slot, status: l.status, seconds: secs(l.ms), ageMin: l.ageMin == null ? null : Math.round(l.ageMin), lease: l.running ? ("running" as const) : l.killed ? ("stopped by the host" as const) : ("finished" as const), skipped: skippedFrom(l.note) }
      : null;
    if (input.mode.lanes) {
      if (!last || (last.ageMin != null && last.ageMin > LANE_LATE_MIN)) problems.push(`lane ${lane} has not run for over ${LANE_LATE_MIN} minutes (the single collector is the fallback)`);
      else if (last.lease === "stopped by the host") problems.push(`lane ${lane}'s last run was stopped by the host`);
      else if (last.status === "failed") problems.push(`lane ${lane}'s last run failed`);
    }
    return { lane, last, week: { runs: Number(w?.runs ?? 0), p50S: secs(w?.p50 ?? null), p90S: secs(w?.p90 ?? null), failed: Number(w?.failed ?? 0), killed: Number(w?.killed ?? 0), withSkips: Number(w?.withSkips ?? 0) } };
  });
  const starved = input.grading.filter((g) => g.starved > 0).map((g) => ({ step: g.job, runs: Number(g.starved) }));
  if (starved.length) problems.push(`${starved.length} grading step${starved.length > 1 ? "s were" : " was"} skipped for want of time in a lane this week`);
  const overBound = input.grading
    .filter((g) => GRADE_MAX_MS[g.job] != null && g.max != null && Number(g.max) > GRADE_MAX_MS[g.job])
    .map((g) => ({ step: g.job, maxS: secs(g.max)!, boundS: GRADE_MAX_MS[g.job] / 1000 }));
  if (overBound.length) problems.push(`${overBound.length} grading step${overBound.length > 1 ? "s" : ""} took longer than the bound the lane plan assumes`);
  const since = input.shadow.firstSlot;
  const days = since ? (now - Date.parse(since)) / 86_400_000 : 0;
  const readyToSwitch = input.mode.grading === "collector" && days >= SHADOW_DAYS && input.shadow.wouldSkip === 0 && input.shadow.windows > 0;
  if (input.shadow.wouldSkip > 0) problems.push(`the lane plan would have skipped a grading step in ${input.shadow.wouldSkip} of ${input.shadow.windows} shadow windows`);
  const locks = input.locks === undefined ? [] : input.locks;
  if (input.mode.lanes && locks == null) problems.push("the host lock's tables are missing (migration 0352), so no lane runs");
  const takeovers = (locks ?? []).reduce((a, r) => a + Number(r.takeovers || 0), 0);
  // audit17: with the lanes on, only the windows since they went on say whether a step reaches an unlisted host now.
  const on = input.mode.lanes && input.sinceOn ? input.sinceOn : null;
  // audit19: host_lease.takeovers is a running count since each row's `since` (7 on 12-24, six of them the stopped 05:00Z
  // run's stale leases, audit18 item 1), so with the lanes on 10:02Z health still said "ran out under a request 7 times
  // (two lanes may have overlapped)" with no overlap since. The takeover log (0353) says which were real and when: with it,
  // only real takeovers since the lanes went on are a problem; without it, the running count as before.
  const log = on?.takeovers ?? null;
  if (input.mode.lanes && log) {
    if (log.real > 0) problems.push(`a shared host's lease ran out under a request ${log.real} time${log.real > 1 ? "s" : ""} since the lanes went on (two lanes may have overlapped)`);
  } else if (input.mode.lanes && takeovers > 0) problems.push(`a shared host's lease ran out under a request ${takeovers} time${takeovers > 1 ? "s" : ""} (two lanes may have overlapped)`);
  const undeclared = on ? on.undeclared : input.undeclared;
  if (undeclared.length) problems.push(`${new Set(undeclared.map((u) => u.host)).size} host(s) reached by a step that the lane map does not list for it${on ? ` since the lanes went on (${on.at.slice(0, 16).replace("T", " ")} UTC)` : ""}`);
  // weak47: one refusal is a wait of an hour; from the second in a row the integrator is told.
  for (const r of (input.refusing ?? []).filter((x) => x.n >= 2)) problems.push(`${r.host} has refused ${r.n} asks in a row (last ${r.since.slice(0, 16).replace("T", " ")} UTC); asked again ${r.next.slice(0, 16).replace("T", " ")} UTC`);
  const level = problems.length ? "amber" : "green";
  const modeText = !input.mode.lanes ? "Lanes are off: the single collector runs every step." : input.mode.grading === "collector" ? `Five lanes run the collecting steps; grading stays on the single collector for the shadow week (${input.shadow.windows} windows compared${readyToSwitch ? ", ready to switch" : ""}).` : "Five lanes run every step, grading first in each.";
  return { level, text: problems.length ? `${modeText} Watch: ${problems.join("; ")}.` : modeText, mode: input.mode, lanes, grading: { starved, overBound }, shadow: { windows: input.shadow.windows, wouldSkip: input.shadow.wouldSkip, since, readyToSwitch, ...(input.shadow.lastLock ? { lastLock: input.shadow.lastLock.slice(0, 400) } : {}) }, undeclaredHosts: input.undeclared, pausedHosts: input.paused,
    hostLocks: locks == null ? null : { rows: locks.length, requests: locks.reduce((a, r) => a + Number(r.requests || 0), 0), takeovers, timeouts: locks.reduce((a, r) => a + Number(r.timeouts || 0), 0), hosts: locks.slice(0, 40) },
    sinceOn: on ? { at: on.at, lanes: LANES.map((lane) => { const w = on.week.find((r) => r.lane === lane); return { lane, runs: Number(w?.runs ?? 0), failed: Number(w?.failed ?? 0), killed: Number(w?.killed ?? 0), withSkips: Number(w?.withSkips ?? 0) }; }), undeclaredHosts: on.undeclared, ...(log ? { takeovers: log } : {}) } : null };
}
