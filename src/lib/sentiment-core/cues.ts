// sentiment-core / cues: word lists matched on word boundaries, a headline split into clauses, and negation.
// Pure, dependency-free, and free of any subject: nothing here knows about stocks or bets. The same three helpers
// (`lex`, `clausesOf`, `hitsIn`) exist in src/lib/bet-media/cues.ts with the same signatures; that file can be
// re-pointed here through src/lib/bet-media/sentiment-port.ts (its STANCE_VERSION then moves, see that file).
import { norm } from "./text.ts";

export type Hit = { at: number; dir: 1 | -1; text: string; negated?: boolean };
export type Lex = ReadonlyArray<readonly [RegExp, 1 | -1]>;

/** A phrase (regex source, lower case) as a whole-word matcher. */
export const rx = (s: string): RegExp => new RegExp(`(?<![a-z0-9$])(?:${s})(?![a-z0-9])`, "g");

/** A word list: phrases pointing up, phrases pointing down. */
export const lex = (up: readonly string[], down: readonly string[]): Lex => [...up.map((s) => [rx(s), 1] as const), ...down.map((s) => [rx(s), -1] as const)];

/** A word in the 28 characters before a cue that turns it round: "fails to pass", "won't cut", "no recall". */
export const NEGATORS = /(?:^| )(?:not|no|never|without|won't|wont|doesn't|didn't|isn't|aren't|wasn't|cannot|can't|fails? to|failed to|unable to|unlikely to|nobody|avoids?|averts?|rules? out|denies|denied)(?: [a-z']+){0,2} ?$/;

/** `asked` is true only when the clause ends with a question mark; `question` also covers a clause that opens like one. */
export type Clause = { text: string; question: boolean; asked?: boolean };

const QUESTION_START = /^(?:will|can|could|is|are|does|do|did|should|would|has|have|who|what|what's|why|how|where|when|which|time to) /;

/** The headline as clauses, lower case: split at sentence ends, colons, semicolons, bars and spaced dashes. */
export function clausesOf(headline: string): Clause[] {
  const h = norm(headline)
    .replace(/"/g, "")
    .replace(/(?<![a-z])(vs|no|dec|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|st|mr|ms|dr|jr|inc|corp|co|ltd|u\.s|u\.k)\./g, "$1")
    .replace(/(?:won't|will not|doesn't|does not|didn't|did not) (?:prevent|stop|derail|rule out)/g, "allows");
  const out: Clause[] = [];
  for (const part of h.split(/(?<=[.!?])\s+|\s*[:;|]\s+|\s+-\s+/)) {
    const text = part.trim();
    if (text) out.push({ text: text.replace(/[.!?]+$/, "").trim(), question: /\?$/.test(text) || QUESTION_START.test(text), asked: /\?$/.test(text) });
  }
  return out;
}

/** Every cue of a word list in one clause, in order, each turned round when negated; `guard` drops a cue whose subject is something else; a cue under an "if" is dropped. */
export function hitsIn(text: string, lexicon: Lex, guard: RegExp | null): Hit[] {
  const hits: Hit[] = [];
  for (const [re, dir] of lexicon) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const before = text.slice(0, m.index);
      if (guard?.test(before) || /(?:^| )if(?: [a-z']+){0,5} ?$/.test(before)) continue;
      if (hits.some((h) => m!.index < h.at + h.text.length && h.at < m!.index + m![0].length)) continue;
      const negated = NEGATORS.test(before.slice(-28));
      hits.push({ at: m.index, dir: negated ? (-dir as 1 | -1) : dir, text: m[0], negated });
    }
  }
  return hits.sort((a, b) => a.at - b.at);
}
