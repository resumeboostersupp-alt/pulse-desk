// sentiment-core / measured: what the rules scored against hand labels, as constants the pages read (sentiment3,
// 2026-12-12). sentiment-core.test.ts recomputes every figure marked "fresh" from data/fixtures/sentiment3-pairs.json
// and fails if one moves, so a change to the rules cannot leave a stale claim on the page.
//
// HOW IT WAS MEASURED. 754 stored headline-and-asset pairs from the live store, labelled by hand by one labeller.
//   dev (283)      the rules were written against these.
//   holdout (331)  scored ONCE untouched: stance was right on 104 of 186 (56%): it missed most leans (it called a
//                  lean on 40% of the headlines that had one) and called the wrong direction on 4. That half was then
//                  read and the word lists widened, so it stopped being a clean test.
//   fresh (140)    drawn after the rules were final and labelled before the rules ran on them: stocks and coins only
//                  (no commodity, index or currency headlines were left in the harvest). THE FIGURES BELOW.
// Commodities, indexes and currencies therefore had no clean test of the final rules; their first-pass holdout
// figure was kept, and all three stay under the bar or under the minimum count.
//
// sentiment6 (2026-12-22): RELEVANCE for commodities and currencies is now the clean figure from
// research/sentiment6/corpus.json: 574 stored headlines the store-only commodity and currency views listed, drawn by
// hash and labelled by hand before any rules version ran on them. The first-pass figure (97% on 48) was far too kind:
// on what the store actually serves, "about" is right under half the time for commodities, because company names
// ("1911 Gold", "Southern Copper", "Beef 'O' Brady's"), awards and products share the words. A stricter rules version
// was written from two-thirds of the corpus and missed its registered bar on the held-out third (62% against 85%), so
// it did not ship (research/sentiment6/audit.md). sentiment-core.test.ts recomputes these two from the corpus.
import { classGate, type Gate } from "./evaluate.ts";
import type { AssetClass } from "./relevance.ts";

export type Measured = { pairs: number; accuracy: number | null; wrongWay: number; leanCalls: number; leanRight: number; from: "fresh" | "holdout first pass" | "none" };

/** Stance: of headlines ABOUT the asset, how often the rule's positive / negative / neutral matched the hand label. */
export const STANCE_MEASURED: Record<AssetClass, Measured> = {
  equity: { pairs: 30, accuracy: 0.667, wrongWay: 0, leanCalls: 5, leanRight: 3, from: "fresh" },
  crypto: { pairs: 29, accuracy: 0.724, wrongWay: 0, leanCalls: 13, leanRight: 10, from: "fresh" },
  commodity: { pairs: 38, accuracy: 0.684, wrongWay: 0, leanCalls: 27, leanRight: 21, from: "holdout first pass" },
  index: { pairs: 5, accuracy: 0, wrongWay: 0, leanCalls: 0, leanRight: 0, from: "holdout first pass" },
  fx: { pairs: 5, accuracy: 0.2, wrongWay: 0, leanCalls: 0, leanRight: 0, from: "holdout first pass" },
  rates: { pairs: 0, accuracy: null, wrongWay: 0, leanCalls: 0, leanRight: 0, from: "none" },
};

/** Relevance: precision and recall of "about" on headlines labelled before the rules ran on them (stocks and coins: the sentiment3 fresh pairs; commodities and currencies: the sentiment6 corpus); first-pass holdout for indexes. */
export const RELEVANCE_MEASURED: Record<AssetClass, { pairs: number; precision: number | null; recall: number | null; from: Measured["from"] }> = {
  equity: { pairs: 95, precision: 0.966, recall: 0.933, from: "fresh" },
  crypto: { pairs: 45, precision: 0.824, recall: 0.966, from: "fresh" },
  commodity: { pairs: 394, precision: 0.473, recall: 0.967, from: "fresh" },
  index: { pairs: 11, precision: 0.833, recall: 1, from: "holdout first pass" },
  fx: { pairs: 180, precision: 0.1, recall: 1, from: "fresh" },
  rates: { pairs: 0, precision: null, recall: null, from: "none" },
};

/** Whether a class's media lean is shown as a lean, and the sentence that says why. */
export function stanceGate(cls: AssetClass): Gate {
  return classGate(STANCE_MEASURED[cls]);
}

/**
 * sentiment7 (register 2026-12-22-sentiment7-no-lean-and-v3 rule 1): the NO-LEAN RULE. A class shows a media tone only
 * when its "about this asset" precision was measured on headlines labelled before the rule ran on them, on at least
 * 30 of them, at 80% or more. Otherwise the page shows no lean at all (no score, word, counts by lean, move, stance
 * chip or comparison): only the stories and the sentence in `line`. Display only; no record changes.
 */
export const TONE_BAR = 0.8;
export const TONE_MIN_PAIRS = 30;
export type ToneGate = Gate & { /** The sentence the page shows in place of the tone ("" when shown). */ line: string; precision: number | null };
export function toneGate(cls: AssetClass): ToneGate {
  const r = RELEVANCE_MEASURED[cls];
  if (!r || r.from !== "fresh" || r.pairs < TONE_MIN_PAIRS || r.precision == null) {
    const why = "headline matching has not been checked on hand-labelled headlines for this market";
    return { shown: false, why, line: "Headline matching has not been checked on hand-labelled headlines for this market; no tone is shown.", precision: r?.precision ?? null };
  }
  const pct = Math.round(r.precision * 100);
  if (r.precision < TONE_BAR) return { shown: false, why: `headline matching is right only ${pct}% of the time for this market`, line: `Headline matching is right only ${pct}% of the time for this market; no tone is shown.`, precision: r.precision };
  return { shown: true, why: `headline matching is right ${pct}% of the time on ${r.pairs} hand-labelled headlines`, line: "", precision: r.precision };
}
