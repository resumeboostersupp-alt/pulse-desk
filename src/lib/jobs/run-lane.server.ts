// Runs one collector lane (backend plan phase 1; the plan of each lane is jobs/lanes.ts). Called by /api/jobs?lane=…
// (the GitHub Watch calls all five at once inside the database window) and by /api/tick for the grade lane.
//
// A lane run:
//  1. claims its slot ("lane:<name>", the half-hour window) in job_runs, so a lane runs once per window;
//  2. takes its steps in laneSteps order: grading first, then collecting; each step claims its own slot too, so no two
//     callers ever run the same step in the same window;
//  3. runs each step exactly as the single collector does (collectorSteps, planStep, the heavy steps' idle checks,
//     timedNote), against laneStepDeadline: the lane's 270 s, less the exchanges' reserve for the bets lane's
//     collecting steps;
//  4. after each step writes its row: status from the note's own words (lane-verdict.ts: a standing refusal is
//     degraded, not failed), time, the hosts it was seen to reach
//     (this instance's request meter, before and after; a host jobs/lanes.ts does not list for it is marked
//     undeclared), and the refusals into host_state;
//  5. writes one collector_runs row like the single collector's ("via lane <name> …"), so the Record tab, the daily
//     health check, db-audit and /api/health read lane runs with no change.
//
// Mode (kv "jobs-mode", setJobsMode below, /api/jobs?mode=…): { lanes, grading }. lanes=false turns the lanes off and
// the single collector runs every step again from /api/tick, as before phase 1 (the fallback). grading="collector" (the
// default, owner D9's shadow week) leaves every grading step on the single collector, run alone by /api/tick before the
// lanes, and replays those runs through the lane plan (shadow:grading rows); grading="lanes" moves them into the lanes.
import { getSql, type Sql } from "../db.ts";
import { isGradingStep, planStep, timedNote } from "../collector-budget.ts";
import { laneVerdict, verdictWords, type LaneStepNote } from "./lane-verdict.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import { isHostPaused, storedUntil } from "../ingest/stored-pauses.ts";
import { netMeter, flushNetMeter, setScopeSource, type ScopeTally } from "../net-meter.ts";
import { BETS_STEP, hostOwner, hostsOf, laneStepDeadline, laneSteps, laneWindowOpen, LANE_MS, shadowGradeCompare, windowSlot, type Lane } from "./lanes.ts";
import { claimJob, finishJob, inBackoff, LANE_LEASE_MS, noteRefusals, pausedHosts, recentFailures, skipJob, type HostUse, type JobStatus } from "./job-runs.ts";

export type JobsMode = { lanes: boolean; grading: "collector" | "lanes"; at?: string; by?: string };
// Off until switched on with /api/jobs?mode=lanes-on: five lanes at once would call Yahoo from up to five places together,
// against the one-reader-per-host rule (coordinator, 2026-12-08). ownerdec1 (owner 2026-12-23, "Yes on 1 and 2"): every
// request a lane sends to a host in SHARED_HOSTS now takes that host's lease across the lanes first (host-lease.server.ts),
// so the owner's yes can be carried out by the integrator's mode switch; the default stays off until then.
export const DEFAULT_MODE: JobsMode = { lanes: false, grading: "collector" };
const MODE_KEY = "jobs-mode";

export async function readJobsMode(sql: Sql): Promise<JobsMode> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${MODE_KEY}`;
    const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as Partial<JobsMode> | undefined;
    if (!v || typeof v !== "object") return DEFAULT_MODE;
    return { lanes: typeof v.lanes === "boolean" ? v.lanes : DEFAULT_MODE.lanes, grading: v.grading === "lanes" ? "lanes" : "collector", at: v.at, by: v.by };
  } catch {
    return DEFAULT_MODE;
  }
}

export async function setJobsMode(sql: Sql, next: Partial<JobsMode>, by: string): Promise<JobsMode> {
  const now = await readJobsMode(sql);
  const mode: JobsMode = { lanes: next.lanes ?? now.lanes, grading: next.grading ?? now.grading, at: new Date().toISOString(), by };
  await sql`insert into kv (key, value, at) values (${MODE_KEY}, ${JSON.stringify(mode)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return mode;
}

/** Whether any lane has claimed a run in the last 65 minutes (two windows and a margin): the lanes are alive. */
export async function lanesAlive(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ n: number }>`select count(*)::int as n from job_runs where job like 'lane:%' and started_at > now() - interval '65 minutes'`;
  return Number(row?.n) > 0;
}

/** Waits while a single-collector run holds its lease (run-lock.ts), polling every 5 s until `until`. Returns a note. */
async function waitForCollector(sql: Sql, until: number): Promise<string> {
  const t0 = Date.now();
  const { RUN_LOCK_KEY, STALE_MINUTES } = await import("../run-lock.ts");
  for (let polls = 0; ; polls++) {
    const [row] = await sql.query<{ held: boolean }>(`select not (value ? 'doneAt') and at > now() - make_interval(mins => $2::int) as held from kv where key = $1`, [RUN_LOCK_KEY, STALE_MINUTES]).catch(() => [] as Array<{ held: boolean }>);
    const waited = Math.round((Date.now() - t0) / 1000);
    if (!row?.held) return polls ? `waited ${waited} s for the grading run` : "no grading run to wait for";
    if (Date.now() + 5_000 > until) return `waited ${waited} s for the grading run (the most it waits)`;
    await new Promise((r) => setTimeout(r, 5_000));
  }
}

export { hardEnd, LANE_STEP_GRACE_MS, runUntil } from "./lane-guard.ts";
import { hardEnd, runUntil } from "./lane-guard.ts";
import { latestTrail, trailWords } from "./bets-parts.ts";

export type LaneReport = { lane: Lane; ran: boolean; ok: boolean | null; ms: number; slot: string; notes: string[]; skipped: string[]; note?: string };

const hostHolder = (lane: string, source: string) => `lane ${lane} ${source.replace(/[^a-z0-9 -]/gi, "").slice(0, 30)}@${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

// audit16: each step's requests are counted in its own scope (net-meter.ts ScopeTally), carried with the step's async
// work, so a lane sharing an instance with other lanes or pages counts only what its step sent.
const stepScope = new AsyncLocalStorage<ScopeTally>();
setScopeSource(() => stepScope.getStore() ?? null);

/** A step's hosts from its own scope, each marked undeclared when jobs/lanes.ts does not list it for the step. */
export function scopeHosts(used: ScopeTally, step: string): Record<string, HostUse> {
  const declared = new Set(hostsOf(step));
  const out: Record<string, HostUse> = {};
  for (const [host, u] of used) {
    if (u.requests <= 0 && u.refusals <= 0) continue;
    out[host] = declared.has(host) ? { requests: u.requests, refusals: u.refusals } : { requests: u.requests, refusals: u.refusals, undeclared: true };
  }
  return out;
}

export async function runLane(lane: Lane, opts: { source: string; force?: boolean; started?: number }): Promise<LaneReport> {
  const started = opts.started ?? Date.now();
  const slot = windowSlot(started);
  const base: LaneReport = { lane, ran: false, ok: null, ms: 0, slot, notes: [], skipped: [] };
  if (!opts.force && !laneWindowOpen(new Date(started))) return { ...base, note: "outside the lanes' window" };
  const sql = await getSql();
  const mode = await readJobsMode(sql);
  if (!mode.lanes) return { ...base, note: "the lanes are off (jobs-mode); the single collector runs every step" };
  const leases = await import("./host-lease.server.ts");
  // Never without the cross-lane host lock (migration 0352): a lane that cannot read it does not claim its window.
  if (!(await leases.leaseTablesReady(sql))) return { ...base, note: "the host lock's tables are missing (migration 0352): the lane did not run" };
  const holder = hostHolder(lane, opts.source);
  if (!(await claimJob(sql, { job: `lane:${lane}`, slot, lane, holder, leaseMs: LANE_LEASE_MS }))) return { ...base, note: "this lane already ran in this window" };
  await sql`insert into collector_runs (ok, ms, note) values (true, 0, 'started')`.catch(() => undefined);
  const deadline = started + LANE_MS;
  const { collectorSteps, runBets, BETS_RUN_MS } = await import("../ledger.server.ts");
  const { steps, idle } = collectorSteps(sql, {});
  const order = laneSteps(lane, Object.keys(steps));
  const notes: string[] = [`via lane ${lane} (${opts.source})`];
  // audit16: each step's note, whether it ran and whether it threw, judged together by laneVerdict at the end.
  const stepNotes: LaneStepNote[] = [];
  /** Steps that sat this window out for a reason other than time (a back-off after thrown runs, already run). */
  const skipped: string[] = [];
  let threw = false;
  let shadowed = 0;
  const onCollector = mode.grading === "collector";
  // Shadow week: the grading steps run on the single collector (/api/tick), and four of them ask Kalshi. The exchanges
  // belong to this lane alone, so the bets lane waits (at most 150 s) while that run holds the collector's lease.
  if (lane === "bets" && onCollector) notes.push(await waitForCollector(sql, Math.min(started + 150_000, deadline - 90_000)));
  const failures = await recentFailures(sql, order.filter((s) => !isGradingStep(s)), slot).catch(() => new Map());
  const paused = await pausedHosts(sql).catch(() => new Map<string, string>());

  const runOne = async (name: string) => {
    if (onCollector && isGradingStep(name)) {
      shadowed++;
      return;
    }
    const until = laneStepDeadline(lane, name, deadline);
    const t0 = Date.now();
    const last = failures.get(name);
    if (!isGradingStep(name) && inBackoff(last, slot)) {
      const note = `${name} skipped: waiting after ${last!.attempt} failed run${last!.attempt > 1 ? "s" : ""} in a row (retried in a later window)`;
      skipped.push(name);
      stepNotes.push({ name, note, ran: false });
      notes.push(note);
      await skipJob(sql, { job: name, slot, lane, note, attempt: last!.attempt }).catch(() => undefined);
      return;
    }
    const stepHolder = `${holder}/${name}`.slice(0, 120);
    if (!(await claimJob(sql, { job: name, slot, lane, holder: stepHolder, leaseMs: Math.max(30_000, deadline - t0 + 60_000) }).catch(() => false))) {
      const note = `${name} skipped: already run in this window`;
      skipped.push(name);
      stepNotes.push({ name, note, ran: false });
      notes.push(note);
      return;
    }
    const used: ScopeTally = new Map();
    let note: string;
    let thrown = false;
    let plan = planStep(name, t0, until);
    if (!plan.run && idle[name] && planStep(name, t0, until, { idle: true }).run) {
      const quiet = await stepScope.run(used, () => idle[name]()).catch(() => null);
      if (quiet != null) plan = { run: false, note: quiet };
      else plan = planStep(name, Date.now(), until);
    }
    if (!plan.run) {
      note = plan.note;
    } else {
      try {
        const stepUntil = plan.until;
        // audit18: the step's shared-host requests are named under it in the lane's lease counts ("held longest").
        note = await stepScope.run(used, () => leases.withLeaseStep(name, () => (name === BETS_STEP ? runBets(false, Math.min(Date.now() + BETS_RUN_MS, deadline)).then((r) => r.note) : steps[name](stepUntil))));
      } catch (error) {
        // weak47: a step that met a paused host stopped short; it is not a failed run, so it does not back off.
        thrown = !isHostPaused(error);
        threw = threw || thrown;
        note = `${name} failed: ${error instanceof Error ? error.message : "unknown"}`;
      }
    }
    const ms = Date.now() - t0;
    // audit16: "skipped" is decided by laneVerdict (a step that did not run), not by "out of time" anywhere in a note.
    stepNotes.push({ name, note, ran: plan.run, threw: thrown });
    notes.push(plan.run ? timedNote(note, ms) : note);
    const hosts = scopeHosts(used, name);
    // host_state (migration 0048): refusals seen in this step, one row per host. Read only beside the old rules this week.
    const refused = Object.entries(hosts).filter(([, u]) => u.refusals > 0);
    if (refused.length) {
      const seen = netMeter().lastRefusal;
      await noteRefusals(sql, refused.map(([host, u]) => ({ host, owner: hostOwner(host), status: seen.get(host)?.status ?? null, challenge: seen.get(host)?.challenge ?? false, count: u.refusals, until: storedUntil(host) }))).catch(() => undefined);
    }
    const wouldPause = hostsOf(name).filter((h) => paused.has(h));
    // A step held only by a standing refusal (a gated host) is degraded, as the lane is (lane-verdict.ts).
    const status: JobStatus = thrown ? "failed" : laneVerdict([{ name, note, ran: plan.run }]).status;
    await finishJob(sql, {
      job: name,
      slot,
      holder: stepHolder,
      status,
      ms,
      note: wouldPause.length ? `${note} [host_state would have paused it: ${wouldPause.map((h) => `${h} until ${paused.get(h)}`).join(", ")}]` : note,
      attempt: thrown ? (last?.attempt ?? 0) + 1 : 0,
      hosts,
    }).catch(() => undefined);
  };

  let ok = false;
  const lateSteps: string[] = [];
  let verdict = laneVerdict([]);
  let lock: import("./host-lease.server.ts").LeaseStats | null = null;
  try {
    lock = (
      await leases.withHostLeases(sql, holder, deadline, async () => {
        // audit17: a step still running at the lane's deadline (plus LANE_STEP_GRACE_MS) is left: the lane writes its
        // result and lets its leases go while the function still lives. The 05:00Z bets lane of 2026-12-24 ran past the
        // host's 300 s limit, was stopped with Yahoo's lease held, and that lease ran out under the next lane (a takeover).
        for (let i = 0; i < order.length; i++) {
          const name = order[i];
          const late = await runUntil(runOne(name), hardEnd(deadline) - Date.now());
          if (!late) continue;
          // audit19: for the exchanges' run, the part that was running and the parts done before it (jobs/bets-parts.ts).
          const trail = name === BETS_STEP ? trailWords(latestTrail()) : null;
          const note = `${name}: out of time, left running at the lane's deadline so the lane could finish and release its leases${trail ? ` (${trail})` : ""}`;
          lateSteps.push(name);
          stepNotes.push({ name, note, ran: true });
          notes.push(note);
          await finishJob(sql, { job: name, slot, holder: `${holder}/${name}`.slice(0, 120), status: "degraded", ms: Date.now() - started, note }).catch(() => undefined);
          for (const rest of order.slice(i + 1)) {
            if (onCollector && isGradingStep(rest)) continue;
            const skip = `${rest} skipped: out of time (the lane's deadline passed)`;
            stepNotes.push({ name: rest, note: skip, ran: false });
            notes.push(skip);
          }
          break;
        }
      })
    ).stats;
  } finally {
    verdict = laneVerdict(stepNotes, threw);
    ok = verdict.status !== "failed";
    if (verdict.held.length) notes.push(`held by a standing refusal, not a failure: ${verdict.held.map((h) => h.step).join(", ")}`);
    const ms = Date.now() - started;
    if (lock) notes.push(leases.leaseNote(lock));
    if (shadowed) notes.push(`${shadowed} grading step${shadowed > 1 ? "s" : ""} on the single collector this week (shadow comparison)`);
    await sql`insert into collector_runs (ok, ms, note) values (${ok}, ${ms}, ${notes.join(" · ")})`.catch(() => undefined);
    const allSkipped = [...skipped, ...verdict.skipped];
    const summary = `${order.length - shadowed} steps; ${verdictWords({ ...verdict, skipped: allSkipped })}${lateSteps.length ? `; left running at the deadline: ${lateSteps.join(", ")}` : ""}${shadowed ? `; ${shadowed} grading steps on the single collector (shadow week)` : ""}${lock ? `; ${leases.leaseNote(lock)}` : ""}`;
    await finishJob(sql, { job: `lane:${lane}`, slot, holder, status: verdict.status, ms, note: summary }).catch(() => undefined);
    // The request tally (apiaudit) is written while the database is awake anyway.
    await flushNetMeter(sql).catch(() => 0);
  }
  return { lane, ran: true, ok, ms: Date.now() - started, slot, notes, skipped: [...skipped, ...verdict.skipped] };
}

/**
 * The shadow week (owner D9): after /api/tick's grading-only run of the single collector, replays its graders through
 * the lane plan with the times they took and keeps the step-by-step result as a "shadow:grading" row. Never throws.
 */
export async function recordShadowGrading(sql: Sql, timings: ReadonlyArray<{ name: string; startMs: number; ms: number; note: string }>, at = Date.now(), /** audit18: the grading run's host lock note (host-lease.server.ts leaseNote), kept on the row. */ lock: string | null = null): Promise<string> {
  try {
    const { collectorSteps } = await import("../ledger.server.ts");
    const compare = shadowGradeCompare(timings, Object.keys(collectorSteps(sql, {}).steps));
    const starved = compare.filter((s) => s.starved).map((s) => s.name);
    const collectorSkipped = compare.filter((s) => s.collectorStartMs == null).map((s) => s.name);
    const slot = windowSlot(at);
    const holder = `shadow@${at}`;
    if (!(await claimJob(sql, { job: "shadow:grading", slot, lane: "grade", holder, leaseMs: 60_000 }))) return "shadow comparison already kept for this window";
    const note = `lane plan: ${compare.length - starved.length} of ${compare.length} grading steps would run${starved.length ? `; would skip ${starved.join(", ")}` : ""}; the collector skipped ${collectorSkipped.length}${collectorSkipped.length ? ` (${collectorSkipped.join(", ")})` : ""}${lock ? `; the grading run's ${lock}` : ""}`;
    await finishJob(sql, { job: "shadow:grading", slot, holder, status: starved.length ? "degraded" : "ok", ms: 0, note, detail: compare });
    return note;
  } catch (error) {
    return `shadow comparison failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
}
