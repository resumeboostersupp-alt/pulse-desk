// algo7 (the learning engine, round 7 of 175): the self-model's notes for this slice, pure: how near the next registered
// look of our own chances is, and whether it will hold enough graded contracts to count.
//
// IMPORTS: types only, so the node test runs this file.
import type { SelfNote } from "../algo3/self.ts";
import type { Gate } from "./looks.ts";

export type LookLine = { registerId: string; name: string; graded: number; dueDays: number; gate: Gate; kept: { date: string; rows: number } | null };

export function selfNotes7(lines: readonly LookLine[], today: string): SelfNote[] {
  const out: SelfNote[] = [];
  for (const l of lines) {
    const { date, target } = l.gate;
    if (l.kept) {
      out.push({ kind: "attention", look: `${l.name}: a look is waiting to be recorded`, why: `read once on ${l.kept.date} with ${l.kept.rows} graded contracts and kept; its verdict comes from scripts/algo7-look.mjs, not from here` });
      continue;
    }
    if (date == null) continue;
    const short = target != null && l.graded < target;
    const passed = today >= date;
    out.push({ kind: "own record", look: `${l.name}: ${l.graded}${target == null ? "" : ` of ${target}`} graded contracts for the look of ${date}`, why: `${l.dueDays} due days so far${short ? (passed ? "; the date has come and the count is short, so nothing is read" : "; under the count nothing is read, even on the date") : ""}` });
  }
  return out;
}
