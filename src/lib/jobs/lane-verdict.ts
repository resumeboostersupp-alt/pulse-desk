// A lane run's verdict from its steps' notes (audit16, 2026-12-23). Pure: run-lane.server.ts writes it as the lane's
// status, the lanes check (/api/collect?only=lanes-check) replays stored lane rows through it, lane-verdict.test.ts
// pins the rules on the notes the stocks and bets lanes stored on 2026-12-23.
//
// Why. The lanes were switched on at 07:31Z on 2026-12-23 and off again at 08:34Z because the stocks lane "failed" in
// both windows. It failed by the collector's word rule alone (runState): four of its steps (cheap growth, growth any,
// analyst insider, options flow) say on every run that api.nasdaq.com refused the site on 2026-12-08 and is not asked
// again. That is a standing refusal, an owner decision already written down (collector-budget.ts splitFailures), and
// the single collector's checks (health, the daily check, the Record tab) have read it so since bug sweep 3; only the
// lane runner still called it a failure, so the stocks lane answered 207, the Watch went red and the back-off rule
// switched the lanes off. A step that fails for a NEW reason, or one that throws, still fails its lane.
//
// The bets lane was listed as having skipped "bets" for time in both windows, although it ran for 36 s and 102 s: the
// runner listed any step whose note said "out of time" anywhere, and the exchanges' run joins eleven parts of its own,
// each with its own share of time (bet media's 15 s, strategy's 25 s ...). A part cut short by its own share is not a
// step skipped: "skipped" now names only steps that did not run, and a step that ran with a part cut short is listed
// apart, with the part, as "cut short".
import { noteState, pauseWords, splitFailures, type NoteState } from "../collector-budget.ts";

export type LaneStepNote = { name: string; note: string; ran: boolean; threw?: boolean };
export type LaneVerdict = {
  status: NoteState;
  /** Steps that failed for a reason that is not a standing refusal (or threw). Any of these fails the lane. */
  fresh: Array<{ step: string; note: string }>;
  /** Steps held only by a gated host (ingest/refused-hosts.ts), with that host: degraded, never failed. */
  held: Array<{ step: string; host: string }>;
  /** Steps that did not run for want of time (their plan said so). */
  skipped: string[];
  /** Steps that ran, with a part of their own cut short by that part's share of time. */
  cutShort: Array<{ step: string; part: string }>;
  /**
   * audit18: steps that ran and stopped short for any other reason their note gives (a pause, a partial read, a wait),
   * with the clause that says so. The 04:30Z feeds window of 2026-12-24 was "degraded" with nothing named in its
   * summary: the degraded step was in none of the lists above. Optional, so stored verdicts and older readers stand.
   */
  stoppedShort?: Array<{ step: string; why: string }>;
};

/**
 * audit21: the clause of a failed note that makes it failed (its first "; "- or " · "-part read as failed), short, for
 * the lanes check's "would back off" line. Before, the check named only the step ("bets 2026-12-24T11:30:00Z (bets)"),
 * so the 11:30Z window took a read of the whole kept note to find the outside marks' clause behind it (audit20).
 */
export function failedClause(note: string): string {
  // weak8: the pause clauses written as the pauses they are first (pauseWords), as noteState reads the whole note, so a
  // pause is never named as the clause that failed. The 02:00Z 12-25 bets window was named "bets: an exchange refused a
  // request" (audit19's own pause clause, split from its "; " it no longer matched).
  const parts = pauseWords(String(note ?? "")).replace(/ \(\d+(?:\.\d+)? s\)$/, "").split(/;\s+| · /);
  const hit = parts.find((part) => noteState(part) === "failed") ?? "";
  return hit.replace(/\s+/g, " ").trim().slice(0, 100);
}

/** The clause of a degraded note that makes it degraded (its first "; "-part that is), short, for a lane summary. */
export function degradedClause(note: string): string {
  const parts = String(note ?? "").replace(/ \(\d+(?:\.\d+)? s\)$/, "").split(/;\s+| · /);
  const hit = parts.find((part) => noteState(part) === "degraded") ?? parts[0] ?? "";
  // "skipped:" is the lane summary's own list word (jobs-health.ts skippedFrom), so it is not repeated inside a reason.
  return hit.replace(/skipped:/gi, "skipped").replace(/\s+/g, " ").trim().slice(0, 80);
}

/** The part of a note that ran out of time, by the words before "skipped: out of time" (or the clause around it). */
export function outOfTimePart(note: string): string | null {
  const m = /([a-z][a-z0-9 -]{0,40}?) skipped: out of time/i.exec(note) ?? /([^;·]{0,60}out of time[^;·]{0,20})/i.exec(note);
  return m ? m[1].trim().slice(0, 60) : null;
}

/** Whether a step's own note says the step itself was skipped for time (planStep's words: "<name> skipped: out of time …"). */
export function skippedWhole(name: string, note: string): boolean {
  return note.startsWith(`${name} skipped: out of time`) || note.startsWith(`${name} skipped: too little time`);
}

export function laneVerdict(steps: readonly LaneStepNote[], threw = false): LaneVerdict {
  const out: LaneVerdict = { status: "ok", fresh: [], held: [], skipped: [], cutShort: [], stoppedShort: [] };
  let degraded = false;
  for (const s of steps) {
    const note = String(s.note ?? "");
    if (s.threw) {
      out.fresh.push({ step: s.name, note: note.slice(0, 200) });
      continue;
    }
    if (!s.ran || skippedWhole(s.name, note)) {
      if (/out of time|too little time/i.test(note)) out.skipped.push(s.name);
      if (noteState(note) !== "ok") degraded = true;
      continue;
    }
    const state = noteState(note);
    if (state === "failed") {
      const split = splitFailures(note);
      if (split.fresh.length || !split.standing.length) out.fresh.push({ step: s.name, note: note.slice(0, 200) });
      else {
        out.held.push({ step: s.name, host: split.standing[0].host });
        degraded = true;
      }
    } else if (state === "degraded") degraded = true;
    if (/out of time/i.test(note)) out.cutShort.push({ step: s.name, part: outOfTimePart(note) ?? "a part" });
    else if (state === "degraded") out.stoppedShort!.push({ step: s.name, why: degradedClause(note) });
  }
  out.status = threw || out.fresh.length ? "failed" : degraded || out.cutShort.length ? "degraded" : "ok";
  return out;
}

/** The lane summary's words for the verdict's lists, after the step count ("; held by a standing refusal: …"). */
export function verdictWords(v: LaneVerdict): string {
  const parts: string[] = [];
  if (v.skipped.length) parts.push(`skipped: ${v.skipped.join(", ")}`);
  else parts.push("none skipped");
  if (v.cutShort.length) parts.push(`cut short: ${v.cutShort.map((c) => `${c.step} (${c.part})`).join(", ")}`);
  if (v.stoppedShort?.length) parts.push(`stopped short: ${v.stoppedShort.map((c) => `${c.step} (${c.why})`).join(", ")}`);
  if (v.held.length) parts.push(`held by a standing refusal: ${v.held.map((h) => h.step).join(", ")} (${[...new Set(v.held.map((h) => h.host))].join(", ")})`);
  if (v.fresh.length) parts.push(`failed: ${v.fresh.map((f) => f.step).join(", ")}`);
  return parts.join("; ");
}

// ------------------------------------------------------------------------- the lanes check (stored rows replayed)

/** job_runs rows that share a lane's name and slot but are not its steps (the collector's tail, the shadow week's row). */
const NOT_LANE_STEPS = new Set(["collector-tail", "shadow:grading", "kalshi-late-read", "kalshi-list-note", "kalshi-price-age", "kalshi-catch-up"]);

/** One stored job_runs row of a lane window: the lane's own row (job "lane:<name>") or one of its steps'. */
export type StoredLaneRow = { job: string; lane: string; slot: string; status: string; ms: number | null; note: string | null; attempt: number | null; /** audit17: a claimed row whose lease ran out (the host stopped the function). */ killed?: boolean | null; /** audit17: when the row was claimed (ISO). */ startedAt?: string | null };
export type LaneWindowCheck = {
  lane: string;
  slot: string;
  stored: { status: string; seconds: number | null; note: string };
  /**
   * audit17: the host stopped the lane's function before it wrote its result (its row still claimed, the lease run out),
   * and the steps whose own rows were left claimed: where it stopped. The 05:00Z bets window of 2026-12-24 was one; the
   * replay read it as a plain "degraded" with no step, and the re-enable answer did not mention it.
   */
  stopped?: { byHost: boolean; inSteps: string[]; /** Each of the window's step rows: seconds after the lane started, how long, its status. */ timeline: Array<{ step: string; startS: number | null; seconds: number | null; status: string }> };
  /** audit17: leases this window's run took over unreleased, from its own note (lanes write it from 2026-12-24). */
  takeovers?: { count: number; from: string };
  /** audit18: leases it took that an earlier window's run had left (stale: no request under them), not takeovers. */
  staleTaken?: { count: number; from: string };
  /** The stored step notes judged by today's rule. */
  now: LaneVerdict;
  /** Whether the integrator's back-off rule (a lane's last run failed) would fire on this window under today's rule. */
  wouldBackOff: boolean;
  /** audit21: why it would: each failed step with the clause of its note that fails it, or the lease taken over. Only when wouldBackOff. */
  backOffWhy?: string[];
};

/**
 * Replays each stored lane window through laneVerdict: a step row stored as "skipped" (a back-off) or whose note is
 * planStep's own skip did not run; a failed row with an attempt count threw (finishJob writes attempt > 0 only then).
 */
export function replayLaneRows(rows: readonly StoredLaneRow[]): LaneWindowCheck[] {
  const windows = rows.filter((r) => r.job.startsWith("lane:"));
  return windows
    .map((w) => {
      const lane = w.job.slice("lane:".length);
      const steps = rows
        .filter((r) => !r.job.includes(":") && !NOT_LANE_STEPS.has(r.job) && r.lane === lane && r.slot === w.slot && r.status !== "claimed")
        .map((r) => {
          const note = String(r.note ?? "").replace(/ \[host_state would have paused it: [^\]]*\]$/, "");
          return { name: r.job, note, ran: r.status !== "skipped" && !skippedWhole(r.job, note), threw: r.status === "failed" && Number(r.attempt) > 0 };
        });
      const now = laneVerdict(steps, steps.some((s) => s.threw));
      const inSteps = rows.filter((r) => !r.job.includes(":") && !NOT_LANE_STEPS.has(r.job) && r.lane === lane && r.slot === w.slot && r.status === "claimed" && r.killed).map((r) => r.job);
      const byHost = w.status === "claimed" && !!w.killed;
      const t0 = w.startedAt ? Date.parse(w.startedAt) : NaN;
      const timeline = rows
        .filter((r) => !r.job.includes(":") && !NOT_LANE_STEPS.has(r.job) && r.lane === lane && r.slot === w.slot)
        .map((r) => ({ step: r.job, startS: r.startedAt && Number.isFinite(t0) ? Math.round((Date.parse(r.startedAt) - t0) / 100) / 10 : null, seconds: r.ms == null ? null : Math.round(Number(r.ms) / 100) / 10, status: r.status === "claimed" && r.killed ? "stopped by the host" : r.status }))
        .sort((a, b) => (a.startS ?? 1e9) - (b.startS ?? 1e9));
      const taken = /(\d+) leases? taken over unreleased \(([^)]*)\)/.exec(String(w.note ?? ""));
      // audit18 (coordinator 08:04Z 2026-12-24): a lease "taken over" from a holder whose run began before this window did
      // was a stale lease of an earlier run (the 07:30Z window's six were the 05:00Z bets lane's, stopped by the host 2.5
      // hours before): no request was under it. Lanes hold leases only inside their own window, so such an entry is
      // replayed as stale, not as a takeover. Lanes written after audit18 name these "stale" themselves.
      const parts = taken ? taken[2].split(/;\s*/).filter(Boolean) : [];
      const staleParts = parts.filter((part) => staleEntry(part, w.slot));
      const live = parts.filter((part) => !staleEntry(part, w.slot));
      const takeovers = live.length ? { count: live.length, from: live.join("; ") } : undefined;
      const staleTaken = staleParts.length ? { count: staleParts.length, from: staleParts.join("; ") } : undefined;
      return {
        lane,
        slot: w.slot,
        stored: { status: w.status, seconds: w.ms == null ? null : Math.round(Number(w.ms) / 100) / 10, note: String(w.note ?? "") },
        now,
        // audit17: the integrator's rule also switches the lanes off on a lease taken over, so a window that took one would.
        wouldBackOff: now.status === "failed" || !!takeovers,
        ...(now.status === "failed" || takeovers ? { backOffWhy: backOffWhy(now, steps, takeovers) } : {}),
        ...(byHost || inSteps.length ? { stopped: { byHost, inSteps, timeline } } : {}),
        ...(takeovers ? { takeovers } : {}),
        ...(staleTaken ? { staleTaken } : {}),
      };
    })
    .sort((a, b) => (a.slot < b.slot ? 1 : a.slot > b.slot ? -1 : a.lane.localeCompare(b.lane)));
}

/** audit21: the clauses behind a window's "would back off": each fresh failure's own clause (or "it threw"), and a takeover. */
export function backOffWhy(now: LaneVerdict, steps: readonly LaneStepNote[], takeovers?: { count: number; from: string }): string[] {
  const out = now.fresh.map((f) => {
    const step = steps.find((s) => s.name === f.step);
    if (step?.threw) return `${f.step}: it threw${failedClause(step.note) ? ` (${failedClause(step.note)})` : ""}`;
    return `${f.step}: ${failedClause(step?.note ?? f.note) || "its note reads failed"}`;
  });
  if (takeovers) out.push(`a lease taken over: ${takeovers.from}`);
  if (!out.length) out.push("a step threw");
  return out;
}

/**
 * audit18: whether a "<host> from <holder>" entry names a holder whose run began before the window `slot` did (its
 * "@<ms since epoch>" stamp more than a minute before the slot): that lease was an earlier run's, left unreleased.
 */
export function staleEntry(entry: string, slot: string): boolean {
  const m = /@(\d{12,14})\b/.exec(entry);
  const at = Date.parse(slot);
  return !!m && Number.isFinite(at) && Number(m[1]) < at - 60_000;
}

/** The re-enable check's answer: every replayed window clear of new failures. */
/**
 * The re-enable answer. audit17 (coordinator 2026-12-24 05:34Z, "a takeover means off"): besides the back-off rule it
 * replays the lease takeovers, three ways:
 *  - a window whose own note names a lease taken over unreleased (lanes write it from audit17 on) answers no;
 *  - a window the host stopped answers no, unless it ran before `guardSince` (when the lane guard went live: a lane now
 *    leaves a step still running at 275 s, aborts its shared-host requests and lets every lease go, so the same window
 *    would end inside the limit); such a window is named as replayed, not counted;
 *  - `leases` (host_lease's counts, which never reset): more takeovers than `leases.baseline` (the count the integrator
 *    last read; 1 at 05:34Z on 2026-12-24) answers no. With no baseline, any takeover answers no.
 */
export function reEnableAnswer(
  checks: readonly LaneWindowCheck[],
  opts: { guardSince?: string | null; leases?: { takeovers: number; baseline?: number | null } | null } = {},
): { ok: boolean; text: string } {
  if (!checks.length) return { ok: false, text: "no stored lane window to judge" };
  const bad = checks.filter((c) => c.wouldBackOff);
  if (bad.length) return { ok: false, text: `the back-off rule would still fire: ${bad.map((c) => `${c.lane} ${c.slot} (${c.takeovers ? `a lease taken over: ${c.takeovers.from}` : c.now.fresh.map((f) => f.step).join(", ") || "a thrown step"})${c.backOffWhy?.length && !c.takeovers ? ` [${c.backOffWhy.join("; ")}]` : ""}`).join("; ")}` };
  const where = (c: LaneWindowCheck) => `${c.lane} ${c.slot}${c.stopped!.inSteps.length ? ` in ${c.stopped!.inSteps.join(", ")}` : ""}`;
  const stoppedAll = checks.filter((c) => c.stopped?.byHost);
  const since = opts.guardSince ? Date.parse(opts.guardSince) : NaN;
  const before = (c: LaneWindowCheck) => Number.isFinite(since) && Date.parse(c.slot) + 30 * 60_000 <= since;
  const stoppedNow = stoppedAll.filter((c) => !before(c));
  if (stoppedNow.length)
    return {
      ok: false,
      text: `stopped by the host before it finished (a lane stopped mid-request leaves its leases to run out under the other lanes): ${stoppedNow.map(where).join("; ")}${Number.isFinite(since) ? "" : "; give since=<when the lane guard went live> to replay windows from before it"}`,
    };
  const l = opts.leases;
  if (l) {
    const base = l.baseline ?? 0;
    if (l.takeovers > base) return { ok: false, text: `${l.takeovers - base} lease takeover${l.takeovers - base === 1 ? "" : "s"} across the lanes ${l.baseline == null ? "on record (give takeovers=<the count last read> to count only new ones)" : `since the count of ${base}`}` };
  }
  const held = [...new Set(checks.flatMap((c) => c.now.held.map((h) => h.step)))];
  const replayed = stoppedAll.filter(before).map(where);
  return {
    ok: true,
    text: `no lane window would fail under today's rule${held.length ? `; held by a standing refusal (degraded, not failed): ${held.join(", ")}` : ""}${replayed.length ? `; stopped by the host before the lane guard, which now ends a lane inside the limit and lets its leases go: ${replayed.join("; ")}` : ""}${l ? `; no new lease takeover (${l.takeovers} on record)` : ""}`,
  };
}
