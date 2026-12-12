// The small seam between the bet cards' media reading and the shared sentiment core (betsmedia3, 2026-12-12).
// The stance of a headline toward a bet's YES is question-specific and stays in stance.ts. Three things under it are
// not specific to bets, and a second builder (sentiment3) is writing a shared pure module for them in
// src/lib/sentiment-core/: outlet tiers, the fold of syndicated copies, and the cue helpers (word lists with word
// boundaries, clause splitting, negation). Until that lands these are bound to this folder's own code. To swap:
// re-bind the three members below, and re-point the one import of "./cues.ts" in stance.ts. Nothing else in the bet
// cards names quality.ts's tier table or read.ts's sameStory for the two-sided reading (voices.ts takes this port).
// A swap changes what the stance rules stand on, so it needs STANCE_VERSION 2 and a re-score of the holdout.
import { sourceOf } from "./quality.ts";
import { sameStory } from "./read.ts";
import { clausesOf, hitsIn, lex, type Clause, type Hit, type Lex } from "./cues.ts";

export type OutletRead = { /** 1 best; 0 = not an outlet the cards show. */ tier: 0 | 1 | 2 | 3; /** The body whose act the question turns on, or a party's own release: its own voice, not media. */ official: boolean; name: string | null };
export type SentimentPort = {
  /** Which tier an outlet is, from its name, the feed it came through and its link. */
  outlet: (outlet: string, sourceId: string, url: string) => OutletRead;
  /** Are two headlines the same story carried twice (a syndicated copy)? */
  sameStory: (a: string, b: string) => boolean;
  cues: {
    /** A word list: phrases pointing up, phrases pointing down. */
    lex: (up: string[], down: string[]) => Lex;
    clauses: (headline: string) => Clause[];
    /** The cues of a word list in one clause, each turned round when negated. */
    hits: (text: string, lexicon: Lex, guard: RegExp | null) => Hit[];
  };
};

export const sentimentPort: SentimentPort = Object.freeze({
  outlet: (outlet: string, sourceId: string, url: string) => {
    const s = sourceOf(outlet, sourceId, url);
    return { tier: s.tier, official: s.official, name: s.name };
  },
  sameStory,
  cues: Object.freeze({ lex, clauses: clausesOf, hits: hitsIn }),
});
