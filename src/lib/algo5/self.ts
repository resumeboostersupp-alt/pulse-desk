// algo5 (the learning engine, round 5 of 175): the self-model's notes for this slice, pure: what the engine is missing,
// how the stock records stand, and the milestone line. It proposes only and never states a result before a judge date.
//
// IMPORTS: types only, so the node test runs this file.
import type { SelfNote } from "../algo3/self.ts";
import type { StockLine } from "./stocks.ts";
import type { missingInputs } from "./missing.ts";

/** The milestone the program works toward, from the fence's own dates: nothing is judged by this line. */
export function milestone(fence: ReadonlyArray<{ registerId: string; judgeOn: string }>, night: string): { running: number; pastDate: number; next: string | null; words: string } {
  const by = new Map(fence.map((f) => [f.registerId, f.judgeOn]));
  const open = [...by.values()].filter((d) => d > night).sort();
  const past = by.size - open.length;
  return {
    running: open.length, pastDate: past, next: open[0] ?? null,
    words: past === 0
      ? `no registered challenger has beaten our current chance: none is judged yet (${open.length} running, the first last-date is ${open[0]})`
      : `${past} of ${by.size} registered challengers are past their last judge date: read each entry's verdict; this line judges none${open[0] ? `; ${open.length} still running, the next last-date is ${open[0]}` : ""}`,
  };
}

export function selfNotes5(input: { missing: ReturnType<typeof missingInputs>; unread: string[]; stocks: StockLine[]; milestone: ReturnType<typeof milestone> }): SelfNote[] {
  const { missing: m, stocks, milestone: ms } = input;
  const asked = m.pairs.filter((p) => p.asked);
  const read = m.pairs.filter((p) => p.asStrong != null).length;
  const out: SelfNote[] = asked.map((p) => ({ kind: "attention", look: `${p.cell}: ask for "${p.input}"`, why: `it separates our misses on ${p.units} units over ${p.days} due days; ${p.asStrong} of ${m.shuffles} shuffles did as well (corrected over ${m.pairs.length} pairs). It needs its own entry and forward rows before it can touch a chance` }));
  if (!asked.length) out.push({ kind: "own record", look: "no unused stored input is asked for tonight", why: `${read} of ${m.pairs.length} pairs of weak cell and input had enough days to read; none separates our misses beyond chance` });
  for (const u of input.unread) out.push({ kind: "blind spot", look: "a store of the missing-input read did not answer tonight", why: u });
  for (const s of stocks.filter((x) => x.flags.length)) out.push({ kind: "blind spot", look: `stock record "${s.name}": ${s.flags.join(", ")}`, why: `${s.written} written, newest ${s.newest ?? "none"}, ${s.missed.length} missed since ${s.first ?? "its start"}, ${s.names ?? "no"} names against a usual ${s.usual ?? "unknown"}` });
  const running = stocks.filter((x) => x.status === "running").length;
  const waits = stocks.filter((x) => x.status === "waiting by rule").map((x) => x.name);
  out.push({ kind: "own record", look: `${running} of ${stocks.length} stock BUY records are writing, none judged by the engine`, why: `${stocks.reduce((a, s) => a + s.graded, 0)} sessions have an outcome stored; the outcomes are not read here before each entry's own look${waits.length ? `; waiting by rule: ${waits.join(", ")}` : ""}` });
  out.push({ kind: "own record", look: "milestone", why: ms.words });
  return out;
}
