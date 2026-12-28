// algo8 (the learning engine, round 8 of 175): the self-model's notes for this slice, pure: whether the next looks of our
// own test versions will hold enough contracts on their day, and how old the forecast behind our Weather chance is.
//
// IMPORTS: types only, so the node test runs this file.
import type { SelfNote } from "../algo3/self.ts";
import type { Gate } from "../algo7/looks.ts";
import type { WriteRuns } from "./engine.server.ts";

export type ShadowLine = { registerId: string; name: string; units: number; graded: number; dueDays: number; otherReading: number; silent: Record<string, number>; gate: Gate; pace: number | null; kept: { date: string; rows: number } | null };

export function selfNotes8(lines: readonly ShadowLine[], runs: { off: string | null; writes: readonly WriteRuns[] }, today: string): SelfNote[] {
  const out: SelfNote[] = [];
  for (const l of lines) {
    const { date, target } = l.gate;
    if (l.kept) {
      out.push({ kind: "attention", look: `${l.name}: a look is waiting to be recorded`, why: `read once on ${l.kept.date} with ${l.kept.rows} graded contracts and kept; its verdict comes from scripts/algo7-look.mjs, not from here` });
      continue;
    }
    if (date == null) continue;
    const silent = Object.entries(l.silent).sort((a, b) => b[1] - a[1])[0];
    const short = target != null && l.pace != null && l.pace < target;
    const pace = target == null ? "the last look does not wait" : today >= date ? (l.graded < target ? "the date has come and the count is short, so nothing is read" : "due") : l.pace == null ? "under three due days, so no pace yet" : `at this pace about ${l.pace} by then${short ? ": the look would wait" : ""}`;
    out.push({ kind: short || (l.units === 0 && silent != null) ? "attention" : "own record", look: `${l.name}: ${l.graded}${target == null ? "" : ` of ${target}`} graded contracts for the look of ${date}`, why: `${pace}${silent ? `; silent most often because "${silent[0]}" (${silent[1]})` : ""}` });
  }
  if (runs.off) out.push({ kind: "blind spot", look: "the age of the forecast behind our Weather chance is not stored", why: runs.off });
  else {
    const ages = runs.writes.flatMap((w) => Object.values(w.runs ?? {}).flatMap((r) => (r ? [r[1]] : [])));
    if (ages.length) out.push({ kind: "own record", look: `our last Weather chances rest on forecast runs ${Math.min(...ages)} to ${Math.max(...ages)} hours old at the write`, why: `${runs.writes.length} writes in two days, three models each` });
  }
  return out;
}
