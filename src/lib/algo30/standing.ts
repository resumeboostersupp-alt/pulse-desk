// algo30: what the Tests page says first: how many things have made money on days still to come, what the passes showed,
// how good our own guesses were, and the next answers. Pure; the register and its verdicts are handed in.
import { verdictState, type RegisterEntry } from "../test-ledger.ts";
import { countOf, type Count, type Judged } from "./count.ts";
import { guessTable } from "./guesses.ts";
import { nextAnswers, type Answer } from "./next-answers.ts";

/** The words are made here, on the server: the page takes the type only, so the ledger is not sent to a visitor. */
export type Standing = { words: { lead: string; lines: string[] }; count: Count; guesses: ReturnType<typeof guessTable>; next: Answer[]; /** card15: only while its switch is on */ know?: boolean };
export function standingOf(entries: readonly RegisterEntry[], judged: readonly Judged[], today: string): Standing {
  const open = new Set(judged.filter((j) => verdictState(j.verdict) === "open").map((j) => j.id));
  const count = countOf(entries, judged);
  return { words: standingWords(count), count, guesses: guessTable(), next: nextAnswers(entries, (id) => open.has(id), today) };
}
/** The first line, and what stands under it. */
export function standingWords(c: Count): { lead: string; lines: string[] } {
  const live = c.live.money, past = c.past, passed = c.states.pass + c.states.part, liveAll = c.live.money + c.live.chance + c.live["size of moves"] + c.live.other;
  return {
    lead: live ? `${live} ${live === 1 ? "thing has" : "things have"} made money after costs on days still to come when the test was written.` : "Nothing here has yet been shown to make money after costs on new days.",
    lines: [
      `Tests on new days: ${c.liveOpen} running, ${c.liveJudged} with an answer. ${liveAll || "None"} of those passed.`,
      `Tests on past days: ${passed - liveAll} passed, in full or in part. ${past.chance} showed a better chance, ${past.money} a gain after costs, each with a weak spot found since. ${past["size of moves"]} showed how big a move may be. The rest were checks.`,
      "A good chance is not yet a gain: the price may be just as good, and the fee comes on top.",
    ],
  };
}
