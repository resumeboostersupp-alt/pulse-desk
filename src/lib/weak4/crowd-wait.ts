// weak4 W5: the crowd grader's note (ledger.server.ts gradeCrowd). Two faults read on 2026-12-24 01:40Z-03:10Z (weak3
// W5a, 5 of the last 12 collector runs): (1) "crowd graded 0; stopped: Kalshi did not answer" was named step "crowd" by
// stepOfNote, which is the daily ledger's writer, not the grader; (2) the stop was the site's own Kalshi pacer cooling
// off after a refusal (ledger.server.ts kalshiGate: "Upstream cooling off after a refusal"), and health filed it as a
// step that failed for a new reason. Decision, written here: a cool-off, a full queue or a 429 is a WAIT. The grader
// asks again on the next run and nothing is lost, so it reads as a step cut short (degraded), never as failed, the same
// rule kalshi-grade-pace.ts already applies to the props graders. Any other stop (a 5xx, a timeout, a bad answer) still
// reads failed. The note keeps its "crowd graded" words (its readers and tests). Naming the step "grade crowd" in health
// needs collector-budget.ts stepOfNote, which audit17 changes this round: left for the next round (weak4 audit W5). Pure.

/** The pacer or Kalshi asking us to wait, in ledger.server.ts getJson's words, or null for any other error. */
export function crowdWaitReason(error: unknown): string | null {
  const text = error instanceof Error ? error.message : String(error ?? "");
  if (/^Upstream cooling off\b/i.test(text) || /^Kalshi is cooling off/i.test(text)) return "Kalshi is cooling off after a refusal";
  if (/^Upstream queue is full\b/i.test(text) || /^Kalshi queue is full/i.test(text)) return "Kalshi's queue was full";
  if (/^(Upstream|Kalshi) 429\b/.test(text)) return "Kalshi asked us to wait (429)";
  return null;
}

/** The grader's note. `error` is readSettlements' stop (null when it asked everything). */
export function crowdGradeNote(done: number, voided: number, error: unknown, outOfTime: boolean): string {
  const head = `crowd graded ${done}${voided ? `, ${voided} void` : ""}`;
  if (error != null) {
    const wait = crowdWaitReason(error);
    if (wait) return `${head}; partial: ${wait}, the rest wait for the next run`;
    // The reason is kept (short), so the Record tab and /api/jobs?runs=failures say why without a log.
    const why = (error instanceof Error ? error.message : String(error)).replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
    return `${head}; stopped: Kalshi did not answer${why ? ` (${why})` : ""}${outOfTime ? "; the rest wait: out of time" : ""}`;
  }
  return `${head}${outOfTime ? "; the rest wait: out of time" : ""}`;
}
