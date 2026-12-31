// kpm180: where each after-fee test of our own chance stands on a day, from its frozen design and the committed list of looks.
// No figure of a test is worked out here and no store is read. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { seqEntries } from "../algo11/params.ts";
import { designOf, judgeSequential, type Look } from "../bp7/sequential.ts";
import { SEQUENTIAL_LOOKS } from "../bp7/sequential-looks.ts";

export type Looks = Readonly<Record<string, readonly Look[]>>;
type Entry = Parameters<typeof designOf>[0];
export type Standing =
  /** the day of the look that comes next; `read`: looks recorded so far */
  | { is: "waiting"; on: string; read: number }
  /** that day is over and no look is recorded: it was short of its rows, or nobody has written it down yet */
  | { is: "late"; on: string; read: number }
  | { is: "passed"; on: string } | { is: "over"; on: string };

export function standsAt(entry: Entry, today: string, looks: Looks = SEQUENTIAL_LOOKS): Standing {
  const design = designOf(entry), had = (looks[entry.id] ?? []).filter((l) => l.date <= today), last = had.at(-1);
  if (last) {
    const verdict = judgeSequential(design, had, today).verdict;
    if (verdict !== "CONTINUE") return { is: verdict === "PASSES" ? "passed" : "over", on: last.date };
  }
  const next = design.checkpoints[had.length];
  if (!next) return { is: "over", on: last?.date ?? today };
  return { is: next.date < today ? "late" : "waiting", on: next.date, read: had.length };
}

const OWN = { weatherOwn: seqEntries.feesWeather, propsOwn: seqEntries.feesProps } as const;
export const ownAnswer = (key: keyof typeof OWN, today: string, looks?: Looks): Standing => standsAt(OWN[key], today, looks);
