// bp7: the record of every look read at a sequential entry's registered checkpoints (src/lib/bp7/sequential.ts).
// Append-only, like the register: the round that reads a checkpoint (on or after its date, never before) appends one
// Look with the rows and the z it read, in its own commit; a look is never edited or removed. The judge and the
// whole-register correction read the verdicts from here; src/lib/bp7/bp7.test.ts refuses a look read before its
// checkpoint's date, out of order, after a pass, or on a design whose hash changed.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { stopOf } from "../algo21/stops.ts";
import { designOf, judgeSequential, sequentialCells, type Look, type SequentialOutcome } from "./sequential.ts";

/** registerId -> its looks, in checkpoint order. Empty until the first sequential entry reaches its first checkpoint. */
export const SEQUENTIAL_LOOKS: Readonly<Record<string, readonly Look[]>> = {};

type Entry = { id: string; registered?: unknown; sequential?: unknown };

/** Every sequential entry's outcome as of `today` (YYYY-MM-DD), from its recorded looks; throws on any broken rule. */
export function sequentialOutcomes(entries: Entry[], today: string, looks: Readonly<Record<string, readonly Look[]>> = SEQUENTIAL_LOOKS): Array<{ registerId: string; outcome: SequentialOutcome }> {
  const ids = new Set(entries.map((e) => e.id));
  for (const id of Object.keys(looks)) if (!ids.has(id)) throw new Error(`looks recorded for ${id}, which is not in the register`);
  return entries.filter((e) => e && e.sequential != null).map((e) => ({ registerId: e.id, outcome: judgeSequential(designOf(e), [...(looks[e.id] ?? [])], today) }));
}

/** The cells the whole-register Benjamini-Hochberg step adds for sequential entries (scripts/m6-register-fdr.mjs). */
export function sequentialRegisterCells(entries: Entry[], today: string, looks: Readonly<Record<string, readonly Look[]>> = SEQUENTIAL_LOOKS) {
  return sequentialCells(sequentialOutcomes(entries, today, looks));
}

/** A test-ledger read for a sequential entry: its verdict word and what was said, from the recorded looks. */
export function sequentialLedgerRead(entry: Entry, today: string, looks: Readonly<Record<string, readonly Look[]>> = SEQUENTIAL_LOOKS): { registerId: string; verdict: "running" | "passed" | "did not pass" | "too few to tell"; said: string } {
  const out = judgeSequential(designOf(entry), [...(looks[entry.id] ?? [])], today);
  // algo21: an overlapping test that ended at its one look without passing was stopped before its planned rows.
  if (out.verdict === "CONTINUE" && out.at >= 0 && stopOf(entry.id)) return { registerId: entry.id, verdict: "too few to tell", said: `Read once and ended there, by the owner's decision to end overlapping tests: below the bar of so early a look, and short of the rows it was planned for. ${out.said.split(";")[0]}.` };
  const verdict = out.verdict === "PASSES" ? "passed" : out.verdict === "DID NOT PASS" ? "did not pass" : out.verdict === "TOO FEW TO TELL" ? "too few to tell" : "running";
  return { registerId: entry.id, verdict, said: out.said };
}
