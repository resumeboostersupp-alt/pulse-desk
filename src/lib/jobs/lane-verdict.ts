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
import { noteState, splitFailures, type NoteState } from "../collector-budget.ts";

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
};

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
  const out: LaneVerdict = { status: "ok", fresh: [], held: [], skipped: [], cutShort: [] };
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
  if (v.held.length) parts.push(`held by a standing refusal: ${v.held.map((h) => h.step).join(", ")} (${[...new Set(v.held.map((h) => h.host))].join(", ")})`);
  if (v.fresh.length) parts.push(`failed: ${v.fresh.map((f) => f.step).join(", ")}`);
  return parts.join("; ");
}

// ------------------------------------------------------------------------- the lanes check (stored rows replayed)

/** job_runs rows that share a lane's name and slot but are not its steps (the collector's tail, the shadow week's row). */
const NOT_LANE_STEPS = new Set(["collector-tail", "shadow:grading"]);

/** One stored job_runs row of a lane window: the lane's own row (job "lane:<name>") or one of its steps'. */
export type StoredLaneRow = { job: string; lane: string; slot: string; status: string; ms: number | null; note: string | null; attempt: number | null };
export type LaneWindowCheck = {
  lane: string;
  slot: string;
  stored: { status: string; seconds: number | null; note: string };
  /** The stored step notes judged by today's rule. */
  now: LaneVerdict;
  /** Whether the integrator's back-off rule (a lane's last run failed) would fire on this window under today's rule. */
  wouldBackOff: boolean;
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
      return { lane, slot: w.slot, stored: { status: w.status, seconds: w.ms == null ? null : Math.round(Number(w.ms) / 100) / 10, note: String(w.note ?? "") }, now, wouldBackOff: now.status === "failed" };
    })
    .sort((a, b) => (a.slot < b.slot ? 1 : a.slot > b.slot ? -1 : a.lane.localeCompare(b.lane)));
}

/** The re-enable check's answer: every replayed window clear of new failures. */
export function reEnableAnswer(checks: readonly LaneWindowCheck[]): { ok: boolean; text: string } {
  if (!checks.length) return { ok: false, text: "no stored lane window to judge" };
  const bad = checks.filter((c) => c.wouldBackOff);
  if (bad.length) return { ok: false, text: `the back-off rule would still fire: ${bad.map((c) => `${c.lane} ${c.slot} (${c.now.fresh.map((f) => f.step).join(", ") || "a thrown step"})`).join("; ")}` };
  const held = [...new Set(checks.flatMap((c) => c.now.held.map((h) => h.step)))];
  return { ok: true, text: `no lane window would fail under today's rule${held.length ? `; held by a standing refusal (degraded, not failed): ${held.join(", ")}` : ""}` };
}
