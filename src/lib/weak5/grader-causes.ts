// weak5 (W5, 2026-12-24): what stopped the Kalshi graders, run by run, for /api/jobs?runs=graders (reads only). weak4
// made a Kalshi wait read as a wait; this counts, over the stored runs of the last 48 hours, each grader's notes by
// cause (graded clean, a wait, a wait it followed from another grader, a fault) and the runs where two or more graders
// stopped on Kalshi in the same run (the count weak5's shared grading wait is meant to turn into one named cause).
// Pure fold over collector_runs notes; the read is weak3's RUN_FAILURES_SQL shape over every run, not only failed ones.
import { noteState } from "../collector-budget.ts";

/** The graders that read Kalshi settlements, by the first words of their notes. */
export const KALSHI_GRADERS: ReadonlyArray<{ step: string; head: RegExp }> = [
  { step: "grade crowd", head: /^crowd graded\b/ },
  { step: "grade props book", head: /^props-book graded\b/ },
  { step: "grade props agree", head: /^props agree (graded|grading failed)\b/ },
  { step: "props gate", head: /^props-gate\b/ },
];

export type Cause = "clean" | "wait" | "followed" | "fault";
export type GraderCounts = Record<Cause, number> & { lastFault: string | null; lastFaultAt: string | null };

/** One grader note's cause. A wait is the words weak4 and bets12 write ("partial: Kalshi ..."); "met by" is weak5's. */
export function causeOf(note: string): Cause {
  const n = note.replace(/ \(\d+(?:\.\d+)? s\)$/, "");
  if (/\bmet by [a-z ]+ this run\b/.test(n)) return "followed";
  if (/\bpartial: Kalshi\b/.test(n)) return "wait";
  return noteState(n) === "failed" ? "fault" : "clean";
}

export function graderCauses(rows: ReadonlyArray<{ at: string; note: string | null }>): { runs: number; graders: Record<string, GraderCounts>; runsWithTwoOrMoreStops: number; runsWithOneNamedCause: number; note: string } {
  const graders: Record<string, GraderCounts> = {};
  for (const g of KALSHI_GRADERS) graders[g.step] = { clean: 0, wait: 0, followed: 0, fault: 0, lastFault: null, lastFaultAt: null };
  let runs = 0;
  let twoOrMore = 0;
  let oneCause = 0;
  // Newest first, as the read returns them, so the first fault seen is the last one.
  for (const r of rows) {
    if (!r.note || r.note === "started") continue;
    runs++;
    let stops = 0;
    let followed = 0;
    for (const part of r.note.split(" · ")) {
      const g = KALSHI_GRADERS.find((x) => x.head.test(part));
      if (!g) continue;
      const c = causeOf(part);
      graders[g.step][c]++;
      if (c !== "clean") stops++;
      if (c === "followed") followed++;
      if (c === "fault" && graders[g.step].lastFault == null) {
        graders[g.step].lastFault = part.replace(/https?:\/\/\S+/g, "").slice(0, 160);
        graders[g.step].lastFaultAt = r.at;
      }
    }
    if (stops >= 2) twoOrMore++;
    if (stops >= 2 && followed === stops - 1) oneCause++;
  }
  const parts = Object.entries(graders).map(([step, c]) => `${step}: ${c.clean} clean, ${c.wait} waits, ${c.followed} followed, ${c.fault} faults`);
  return { runs, graders, runsWithTwoOrMoreStops: twoOrMore, runsWithOneNamedCause: oneCause, note: `${runs} stored runs in the last 48 h; ${parts.join("; ")}; ${twoOrMore} runs with two or more graders stopped on Kalshi, ${oneCause} of them named as one wait` };
}

export const GRADER_RUNS_SQL = "select at::text as at, note from collector_runs where at > now() - interval '48 hours' and note <> 'started' order by id desc limit 400";
