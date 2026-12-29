// The collector's time budget and how it reads its own step notes. Pure: ledger.server.ts's runCollector uses these
// (audit 2026-12, C1 and H3), the daily health check (health-daily.ts) reads the same failure words, and
// collector-budget.test.ts pins them down.
//
// C1. A whole nudge (/api/tick) must finish inside TICK_MS (function-limits.ts). The collector's share ends at
// collectorDeadline(): the start of the nudge plus TICK_MS, less what the exchanges' run after it is kept. Before each
// step, planStep() says whether there is still time to start it; a step that would start with less than its floor
// left is skipped and written down as "<step> skipped: out of time". The heavy steps (full-universe downloads,
// exchange grading) get a ceiling of their own, so one slow host cannot spend the whole run.
//
// Order. The grading steps used to run last, so a run cut short never graded. stepOrder() alternates: on one run the
// collecting steps go first, on the next the grading steps do, so each group is first at least every other run.
//
// Starving (collector round 2026-12-08, db-audit of 529 runs: 5.7% starved). Two causes, both fixed here:
//  1. A heavy step's floor was applied before the step could say it had nothing to do: "plays" (40 s floor) and
//     "grade plays" (30 s) were skipped 24 and 26 times with 27-37 s left while the stored ranking was fresh and no
//     list was due, "spikes" 10 times while up to date. A heavy step may now carry an idle check (runCollector's
//     `idle`): with less than its floor left but at least STEP_FLOOR_MS, the check runs and its note stands when there
//     is no work. planStep() is unchanged for work that is due.
//  2. On collecting-first runs the grading steps came after every collecting step, so a long run (crowd, growth any,
//     options flow, after hours: ~120 s together) left them nothing: 13 grading steps were skipped together on 7 runs.
//     Now on those runs grading goes right after the early collecting steps (before GRADE_BEFORE, "after hours": the
//     reads that take as much time as is left and carry the rest over all come after it), and the early steps keep
//     GRADING_RESERVE_MS of the run back for grading (stepDeadline). The collecting steps keep their own order, so no
//     step reads another's output any earlier or later than before; grading reads only what earlier runs wrote (on the
//     other runs it already goes first).
//
// H3. Most steps catch their own errors and return a note, so a run "finished every step" even when Yahoo was down.
// noteState() reads a step's note: "failed" for a note that says the step did not do its work, "degraded" for one
// that says it stopped early or skipped for want of time or a source, else "ok".
import { TICK_MS } from "./function-limits.ts";
import { gatedHost } from "./ingest/refused-hosts.ts";

/** Kept back from the nudge for the exchanges' run that follows the collector (refresh, grading and the gap check). */
export const COLLECTOR_BETS_RESERVE_MS = 75_000;
/** No step starts with less than this left; most steps finish well inside it. */
export const STEP_FLOOR_MS = 6_000;

/**
 * The heavy steps: each may use at most `ceilingMs` of the run and does not start with less than `floorMs` left.
 * Ceilings are passed to the step as a deadline where it takes one (collectScreen's batches, the plays download,
 * gradeCrowd's loop); a step that takes none is only kept from starting late.
 */
export const HEAVY_STEPS: Record<string, { floorMs: number; ceilingMs: number }> = {
  scan: { floorMs: 45_000, ceilingMs: 90_000 },
  plays: { floorMs: 40_000, ceilingMs: 70_000 },
  "grade plays": { floorMs: 30_000, ceilingMs: 60_000 },
  spikes: { floorMs: 20_000, ceilingMs: 45_000 },
  // gradeCrowd checks its deadline before every ticker and carries the rest to the next run, so it needs no floor of its
  // own: a 15 s floor skipped it 12 times in a week when a few seconds would have graded some (2026-12-08).
  // audit13 2026-12-23: 20 s, was 40 s. It asks in lists of 60 (kalshi-grade-pace.ts readSettlements): at most 5
  // requests for 300 tickers, where 60 one-ticker requests took 24 s of every run (db-audit 2026-12-23 05:00Z: median
  // 24 s, the slowest collector step in total time, 7,660 s over 341 runs).
  "grade crowd": { floorMs: STEP_FLOOR_MS, ceilingMs: 20_000 },
  options: { floorMs: 15_000, ceilingMs: 40_000 },
  // The wider scan (symbol-master.server.ts): a slice of the listed stocks outside the $1B+ list each run; it starts no
  // round of reads that could pass this ceiling, and the rest waits for the next run.
  "scan wide": { floorMs: 20_000, ceilingMs: 30_000 },
  // The daily health check when GitHub Actions has not run it for 26 hours (data-status/run.server.ts). Its idle check
  // (one kv read) answers on every other run, so the floor applies only on the day it is due.
  "daily check": { floorMs: 45_000, ceilingMs: 150_000 },
  // The daily sentiment record (sentiment3-day.server.ts): store reads only, once a session; every other run returns at once.
  "sentiment3 day": { floorMs: 20_000, ceilingMs: 45_000 },
};

/**
 * Steps every run takes first, in this order, before the grading and collecting groups (datafound stage A, 2026-12-13).
 *
 * "page answers": the Politics, Props and Weather pages answered in 8 to 13 s at the 95th percentile (debugall B4, daily
 * check 2026-12-13 05:22 UTC) while their medians were under 50 ms. A priced answer is served only while it is younger
 * than its refresh age (stored-answer.server.ts), and "page answers" sat near the end of about 170 steps, so on the
 * runs that ran out of time (19.8% of a week's runs skipped a step) it never warmed them and the next visitor waited
 * for the inline read. First, it can no longer be the step that is cut. It reads outside hosts and the store only,
 * never another step's output of the same run (the plays answer reads the ranking a previous run stored).
 * "daily check": answers "not due" from one kv read on every run but the one a day it is due.
 */
export const FIRST_STEPS: readonly string[] = ["page answers", "daily check"];

/** When the collector's part of a nudge must end. `started` is when the nudge (or the direct call) began. */
export function collectorDeadline(started: number, reserveMs = COLLECTOR_BETS_RESERVE_MS, tickMs = TICK_MS): number {
  return started + Math.max(0, tickMs - Math.max(0, reserveMs));
}

export type StepPlan = { run: true; until: number } | { run: false; note: string };

/**
 * Whether a step may start now, and the deadline it should keep to if it does. `idle: true` means the step has said
 * it has no work due (its idle check), so only the ordinary floor applies: a heavy floor is for heavy work.
 */
export function planStep(name: string, now: number, deadline: number, opts: { idle?: boolean } = {}): StepPlan {
  const left = deadline - now;
  const heavy = HEAVY_STEPS[name];
  const floor = heavy && !opts.idle ? heavy.floorMs : STEP_FLOOR_MS;
  if (!(left >= floor)) return { run: false, note: `${name} skipped: out of time (${seconds(Math.max(0, left))} left)` };
  return { run: true, until: heavy ? Math.min(deadline, now + heavy.ceilingMs) : deadline };
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;

/** A step's note with the time it took, for the Record tab's run list: "scan stored 2410 of 2488 (41 s)". */
export function timedNote(note: string, ms: number): string {
  return Number.isFinite(ms) && ms >= 0 ? `${note} (${seconds(ms)})` : note;
}

/** Whether a step name is a grading step (it reads outcomes of rows written earlier). */
export const isGradingStep = (name: string) => /^(grade|settle) /.test(name);

/** On collecting-first runs the grading steps go just before this collecting step (and every one after it). */
export const GRADE_BEFORE = "after hours";
/** Kept back for the grading steps by the collecting steps that run before them. */
export const GRADING_RESERVE_MS = 25_000;

/**
 * The steps in the order this run should take them: FIRST_STEPS that are present lead every run. `runNumber` is any counter that moves by one each run (the
 * quarter-hour of the start works): on odd runs the grading steps go first; on even runs the collecting steps before
 * `gradeBefore` go first, then the grading steps, then the rest of the collecting steps (when `gradeBefore` is not a
 * step, the grading steps go last, as before). Within each group the given order is kept, so a step that depends on
 * an earlier one (spikes after scan) still follows it.
 */
export function stepOrder<T extends string>(steps: readonly T[], runNumber: number, gradeBefore: string = GRADE_BEFORE, first: readonly string[] = FIRST_STEPS): T[] {
  const lead = first.filter((s) => steps.includes(s as T)) as T[];
  const rest = steps.filter((s) => !lead.includes(s));
  const grading = rest.filter(isGradingStep);
  const collecting = rest.filter((s) => !isGradingStep(s));
  if (Math.abs(Math.trunc(runNumber)) % 2 === 1) return [...lead, ...grading, ...collecting];
  const at = collecting.indexOf(gradeBefore as T);
  const cut = at < 0 ? collecting.length : at;
  return [...lead, ...collecting.slice(0, cut), ...grading, ...collecting.slice(cut)];
}

/**
 * The deadline a step plans against: the run's own, less GRADING_RESERVE_MS for a collecting step that runs before
 * any grading step in this order, so the collecting steps ahead of grading can never use up its time.
 */
export function stepDeadline(name: string, order: readonly string[], deadline: number, reserveMs = GRADING_RESERVE_MS): number {
  if (isGradingStep(name)) return deadline;
  const firstGrade = order.findIndex(isGradingStep);
  const at = order.indexOf(name);
  return firstGrade >= 0 && at >= 0 && at < firstGrade ? deadline - Math.max(0, reserveMs) : deadline;
}

/** The quarter-hour number of a time: moves by one every 15 minutes, so consecutive nudges alternate. */
export const quarterHour = (at: number) => Math.floor(at / 900_000);

/** Words in a step note that mean the step did not do its work. */
export const FAILED_NOTE = /\b(failed|refused|stopped|could not|did not load|not loaded|unreadable)\b|\bstored 0 of\b|\bthe volume lookups failed\b/i;
/** Words that mean the step stopped short, or skipped for want of time or a source. */
export const DEGRADED_NOTE = /\b(paused|skipped|out of time|too little time|cooling off|gave up|partial|timed out)\b/i;
/** Notes that only say there was nothing to do; never a fault even when they hold a word above. */
const ROUTINE_NOTE = /\b(waits?|wait for|up to date|done (today|for this session)|graded recently|waits its turn|nothing (due|to do))\b/i;

export type NoteState = "ok" | "degraded" | "failed";

/**
 * audit17: a source's refusal pause written in failure words. While an exchange cools off after a refusal (bets-guard:
 * every ask throws "<Source> is cooling off after a refusal" at once and nothing is sent), a grader that met it wrote
 * "props agree grading failed: Kalshi is cooling off after a refusal": 19 of the 7 days' failed step notes at 05:00Z on
 * 2026-12-24 (props agree 8, props-book 7, props-gate 4), and the daily check went red on them. The pause is the site's
 * own rule working (it never retries around a refusal), the same as the crowd step's "partial: Kalshi is cooling off":
 * a step cut short, not a new failure. Only a clause that is nothing but the pause is read so; any other failure word in
 * the note still fails it.
 */
export const COOLING_PAUSE = /\b(?:failed|stopped): ((?:[A-Z][\w.-]*)(?: [A-Z][\w.-]*){0,2}) (?:is )?cooling off after a refusal\b/g;
/**
 * audit19: the exchanges' run's own clause for a refusal met inside its list refresh ("bets stored 0 Kalshi (0 pages,
 * partial) and 12080 Polymarket ...; an exchange refused a request; ..."), and the hot job's. The exchange answered a
 * request with a refusal, the guard then leaves it alone for its cooling-off time (bets-guard), and the run went on with
 * everything else (Polymarket's list, the gaps, the outside marks, the picks). At 11:30Z on 2026-12-24, the third lanes-on
 * window, the bets lane's verdict was "failed: bets" on that clause alone, so the back-off rule would have skipped the
 * WHOLE exchanges' run in the next window and the lanes check answered no for re-enabling. A refusal is the exchange's
 * pause, as COOLING_PAUSE's clauses are: the step stopped short. Only this clause is read so; any other failure word
 * in the note still fails it.
 */
export const EXCHANGE_REFUSAL = /; an exchange refused a request\b/g;
/**
 * audit20: the outside marks' own clause in the same run ("outside: asked about 5 questions of 15 due in 7s, wrote 0
 * marks, 9 left for later (exchange refused)"): the questions of an exchange that refused keep their turn for a later
 * run (outside-ledger.server.ts). audit19's clause alone did not clear the 11:30Z bets window of 2026-12-24: the same
 * note carried this one, so the replay on the deployed build (13:34Z) still read "failed: bets" and the lanes check still
 * answered "the back-off rule would still fire". Read as the same pause; any other failure word still fails the step.
 */
export const OUTSIDE_REFUSAL = /, (\d+) left for later \(exchange refused\)/g;
/**
 * weak8 (W6, 2026-12-25): the gap check's and the related check's own words for the same pause, from the corpus of
 * every collector note the 48 h failures read listed at 04:00Z 12-25 (311 runs, 31 notes in 4 shapes): the Watch went
 * red at 02:08Z on the bets lane's 207 with exactly two failed steps, "gaps not checked: Kalshi refused a request a
 * short while ago and is not asked again until that has cooled off" (bets.server.ts: the guard's cool-off, nothing was
 * sent) and the strategy step's "related check: 0 locked (Kalshi refused the live check; Kalshi refused the check of
 * the fields' outcome lists)" (the exchange refused once; the guard then leaves it alone). Both are the exchange's
 * pause, as the clauses above are: the step stopped short. Polymarket's spellings of the same clauses too. Only these
 * clauses are read so; "did not answer" (the crowd grader's 27 stops) and any other failure word still fail.
 */
export const GUARD_COOLED = /\b(Kalshi|Polymarket) refused a request a short while ago and is not asked again until that has cooled off\b/g;
export const CHECK_REFUSED = /\b(Kalshi|Polymarket)(?:'s order books)? refused (the live check|the check of the fields' outcome lists)\b/g;
/**
 * weak8: the host lock's own note for a stale lease ("1 stale lease let go of a stopped run, not a takeover",
 * host-lease.server.ts) says no fault (audit18: not a takeover), but "stopped" is a failure word: the same corpus held it
 * once as a failed note. Read as the routine it says it is.
 */
export const STALE_LEASE = /\blet go of a stopped run, not a takeover\b/g;
/**
 * weak47: the one gate's words for a host whose stored pause is running (ingest/stored-pauses.ts hostPausedError): nothing
 * was sent, so a step that met it stopped short; it did not fail. Any other failure word in the note still fails it.
 */
export const HOST_PAUSE_CLAUSE = /\b(?:failed|stopped): ([a-z0-9-]+(?:\.[a-z0-9-]+)+) is paused after a refusal \(([^)]*)\) and was not asked\b/gi;
/** The note with each cooling-off pause clause written as the pause it is ("paused: Kalshi cooling off after a refusal"). */
export const pauseWords = (note: string): string =>
  note
    .replace(COOLING_PAUSE, "paused: $1 cooling off after a refusal")
    .replace(EXCHANGE_REFUSAL, "; partial: an exchange paused this run after a refusal")
    .replace(OUTSIDE_REFUSAL, ", $1 left for later (partial: an exchange paused after a refusal)")
    .replace(GUARD_COOLED, "$1 paused: cooling off after a refusal")
    .replace(CHECK_REFUSED, "$1 paused $2 after a refusal")
    .replace(HOST_PAUSE_CLAUSE, "paused: $1 after a refusal ($2)")
    .replace(STALE_LEASE, "let go of an ended run, not a takeover");

export function noteState(note: string): NoteState {
  if (typeof note !== "string" || !note) return "ok";
  note = pauseWords(note);
  // A count of nothing is not a fault: "311 picks ... (3899 read, 0 unknown to the feed, 0 failed)" was read as a failed
  // step (2026-12-12). And a source that could not be read "just now" while the last figures stay on screen is a step
  // cut short, not a failed one.
  note = note.replace(/\b0 (failed|refused|stopped|unreadable)\b/gi, "none");
  if (/could not be read just now/i.test(note) && !FAILED_NOTE.test(note.replace(/could not be read just now/gi, ""))) return "degraded";
  // "entries 0" after the close: every market's history failed to load (weekend runs still write the coins).
  if (FAILED_NOTE.test(note) || /^entries 0$/.test(note.trim())) return "failed";
  // "partial" and "too little time" are a step cut short even when the note also says what "waits for the next run"
  // (bug sweep 3: "warm feeds partial: 1 of 4 due jobs read; 3 wait for the next run" was filed as ok).
  if (ROUTINE_NOTE.test(note) && !/out of time|\bpartial\b|too little time/i.test(note)) return "ok";
  if (DEGRADED_NOTE.test(note)) return "degraded";
  return "ok";
}

/** A run's state from its step notes and whether any step threw. "failed" beats "degraded" beats "ok". */
export function runState(notes: string[], threw: boolean): NoteState {
  if (threw) return "failed";
  const states = notes.map(noteState);
  return states.includes("failed") ? "failed" : states.includes("degraded") ? "degraded" : "ok";
}

// ------------------------------------------------------------------------------- standing refusals (bug sweep 3)
//
// A step that reads a host the site has stopped asking for good (a gated host, ingest/refused-hosts.ts) says so on
// every run: "growth any stopped: api.nasdaq.com refused …". Those notes are failures by their words, so from the day
// api.nasdaq.com refused (2026-12-08) every run was "failed", /api/health answered 503 around the clock, and a step
// that broke for a new reason would have changed nothing anyone could see. splitFailures() separates the two: a
// failed note (or the failed part of one, notes join their parts with ";") that names a gated host is a STANDING
// refusal, an owner decision already written down; every other failed note is NEW. Only new failures fail the check.

/** The step a note belongs to: "<step> failed: …" names it whole; other notes are cut at their first colon, verb or count. */
export function stepOfNote(note: string): string {
  // audit18 (weak4 W5's carried item): the crowd grader writes "crowd graded N ..." and the daily ledger's crowd writer
  // "crowd N; ...": both were named "crowd", so health and the daily check filed the grader's stops under the writer.
  // The grader is the step "grade crowd" (its budget and scorecard name), and is named so.
  if (/^crowd graded\b/i.test(String(note ?? ""))) return "grade crowd";
  const named = /^([a-z][a-z0-9 -]*?) (?:skipped|failed):/i.exec(note);
  return (named ? named[1] : note.replace(/^([a-z][a-z0-9 -]*?)(:|\s(stored|failed|skipped|stopped|refused|paused|graded|grading|\d)).*$/i, "$1")).trim().slice(0, 40) || "a step";
}

/** The gated host a piece of text names, or null. */
function gatedIn(text: string): string | null {
  for (const m of text.matchAll(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\b/gi)) if (gatedHost(m[0])) return m[0].toLowerCase();
  return null;
}

export type FailureSplit = {
  /** Steps whose note says they failed for a reason that is not a standing refusal. */
  fresh: Array<{ step: string; note: string }>;
  /** Steps held only by a host the site no longer asks (gated), with that host. */
  standing: Array<{ step: string; host: string }>;
};

/** A finished run's note (its step notes joined with " · ") split into new failures and standing refusals. */
export function splitFailures(runNote: string): FailureSplit {
  const out: FailureSplit = { fresh: [], standing: [] };
  for (const raw of String(runNote ?? "").split(" · ")) {
    const note = raw.replace(/ \(\d+(?:\.\d+)? s\)$/, "");
    if (noteState(note) !== "failed") continue;
    const step = stepOfNote(note);
    // Each part judged on its own, so a real failure beside a refusal in the same note is still new.
    const parts = note.split(/;\s+/).filter((part) => noteState(part) === "failed");
    const hosts = parts.map(gatedIn);
    if (parts.length && hosts.every((h) => h != null)) out.standing.push({ step, host: hosts[0] as string });
    else out.fresh.push({ step, note: note.slice(0, 200) });
  }
  return out;
}

/** The Record tab's words for a run stored as not ok: new failures, or only steps held by a standing refusal. */
export function runFailureLabel(runNote: string): string {
  const s = splitFailures(runNote);
  // The failing steps by name (dataaudit M13: "with a failure" and nothing to say which step).
  if (s.fresh.length) {
    const names = [...new Set(s.fresh.map((x) => x.step))];
    return `, with a failure in ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`;
  }
  if (!s.standing.length) return ", with a failure (its note names no failing step)";
  return `, no new failure (${s.standing.length} ${s.standing.length === 1 ? "step" : "steps"} held by a standing refusal)`;
}
