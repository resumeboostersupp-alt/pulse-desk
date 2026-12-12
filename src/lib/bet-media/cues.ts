// Cue helpers for reading a headline by rules (betsmedia3, 2026-12-12): word lists matched on word boundaries, the
// headline split into clauses, and negation. Pure and question-free: nothing here knows about bets. This is the leaf
// the stance rules (stance.ts) stand on, kept apart so it can be re-pointed at the shared src/lib/sentiment-core when
// that module lands (see sentiment-port.ts). Behaviour is pinned through stance.test.ts: the holdout figures there
// change if anything here does.
import { norm } from "./relevance.ts";

export type Hit = { at: number; dir: 1 | -1; text: string };
export type Lex = ReadonlyArray<readonly [RegExp, 1 | -1]>;
export const rx = (s: string) => new RegExp(`(?<![a-z0-9$])(?:${s})(?![a-z0-9])`, "g");
export const lex = (up: string[], down: string[]): Lex => [...up.map((s) => [rx(s), 1] as const), ...down.map((s) => [rx(s), -1] as const)];

/** A word in the 28 characters before a cue that turns it round: "fails to pass", "won't cut". */
export const NEGATORS = /(?:^| )(?:not|no|never|won't|wont|doesn't|didn't|isn't|fails? to|failed to|unlikely to|nobody)(?: [a-z']+){0,2} ?$/;

export type Clause = { text: string; question: boolean };

/** The headline as clauses, lower case: split at sentence ends, colons, semicolons, bars and dashes. */
export function clausesOf(headline: string): Clause[] {
  const h = norm(headline)
    .replace(/[“”"]/g, "")
    .replace(/(?<![a-z])(vs|no|dec|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|st|mr|ms|dr|jr|inc|corp)\./g, "$1")
    .replace(/(?:won't|will not|doesn't|does not|didn't|did not) (?:prevent|stop|derail|rule out)/g, "allows");
  const out: Clause[] = [];
  for (const part of h.split(/(?<=[.!?])\s+|\s*[:;|]\s+|\s+[—–-]\s+|—/)) {
    const text = part.trim();
    if (text) out.push({ text: text.replace(/[.!?]+$/, "").trim(), question: /\?$/.test(text) || /^(?:will|can|could|is|are|does|do|should|who|what|why|how|where|when) /.test(text) });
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
      hits.push({ at: m.index, dir: NEGATORS.test(before.slice(-28)) ? (-dir as 1 | -1) : dir, text: m[0] });
    }
  }
  return hits.sort((a, b) => a.at - b.at);
}
