// A finance word-list stance reader (media6, 2026-12-14; register 2026-12-14-media6-scorer). Pure.
//
// The word lists are Loughran and McDonald's master dictionary (positive and negative), which is free for
// non-commercial use and is NEVER in this repository: the checks and the scoring job fetch it inside GitHub Actions at
// run time (filings/tone.ts reads it; scripts/media6-eval.mjs keeps it only in the runner's cache). This file takes the
// lists as an argument, so it is tested with a few made-up words.
//
// The reading, on the part of the headline about the asset (target.ts) and at half weight the first 200 characters of
// the stored summary:
//   - a question decides nothing ("Is Nvidia a buy?");
//   - a bare price move is not a view: the site's own price-move phrases (stance.ts PRICE_UP / PRICE_DOWN) are taken
//     out before the words are counted, so "falls", "declines" or "gains" do not count as tone on their own;
//   - each positive word +1, each negative word -1; an intensifier right before (within two words) multiplies it;
//   - a negator within three words before flips a positive word ("not profitable"); with negateBoth it also flips a
//     negative word ("no losses");
//   - the sum is positive at or above tau, negative at or below -tau, else neutral.
import { PRICE_DOWN, PRICE_UP } from "../sentiment-core/stance.ts";
import { tidy } from "../sentiment-core/text.ts";

export const LEXICON_VERSION = 1;

export type WordLists = { positive: ReadonlySet<string>; negative: ReadonlySet<string> };
export type LexSettings = { tau: number; negateBoth: boolean; intens: number };
export type LexStance = "positive" | "negative" | "neutral";
export type LexRead = { stance: LexStance; score: number; hits: Array<{ word: string; dir: 1 | -1; weight: number; negated: boolean }>; why: string };

const NEGATORS = new Set(["not", "no", "never", "without", "neither", "nor", "none", "nobody", "cannot", "fails", "failed", "fail", "lacks", "lack", "lacked", "isnt", "arent", "wasnt", "werent", "doesnt", "dont", "didnt", "wont", "cant", "couldnt", "shouldnt", "hasnt", "havent"]);
const INTENSIFIERS = new Set(["very", "sharply", "significantly", "strongly", "substantially", "deeply", "severely", "massive", "massively", "huge", "hugely", "major", "big", "sharp", "steep", "steeply", "dramatically", "record", "biggest", "worst", "best", "extremely", "heavily"]);
const QUESTION = /\?\s*$|^(?:will|can|could|is|are|does|do|did|should|would|has|have|time to|why|what|how) /i;
const PRICE = new RegExp(`\\b(?:${[...PRICE_UP, ...PRICE_DOWN].sort((a, b) => b.length - a.length).join("|")})\\b`, "gi");

const words = (s: string): string[] => (s.toLowerCase().replace(/[’']/g, "").match(/[a-z][a-z-]*/g) ?? []).flatMap((w) => w.split("-").filter(Boolean));

function scorePart(text: string, lists: WordLists, s: LexSettings, base: number, hits: LexRead["hits"]): number {
  const w = words(text.replace(PRICE, " "));
  let sum = 0;
  for (let i = 0; i < w.length; i++) {
    const u = w[i].toUpperCase();
    const dir: 1 | -1 | 0 = lists.positive.has(u) ? 1 : lists.negative.has(u) ? -1 : 0;
    if (!dir) continue;
    const before = w.slice(Math.max(0, i - 3), i);
    const negated = before.some((b) => NEGATORS.has(b)) && (dir === 1 || s.negateBoth);
    const intense = w.slice(Math.max(0, i - 2), i).some((b) => INTENSIFIERS.has(b));
    const weight = base * (intense ? s.intens : 1);
    const d = (negated ? -dir : dir) as 1 | -1;
    sum += d * weight;
    hits.push({ word: w[i], dir: d, weight, negated });
  }
  return sum;
}

/** The stance of a (targeted) headline and its summary from the word lists. */
export function lexiconStance(title: string, snippet: string | null | undefined, lists: WordLists, s: LexSettings): LexRead {
  const t = tidy(title);
  const hits: LexRead["hits"] = [];
  if (QUESTION.test(t)) return { stance: "neutral", score: 0, hits, why: "the headline only asks a question" };
  const score = scorePart(t, lists, s, 1, hits) + (snippet ? scorePart(tidy(snippet).slice(0, 200), lists, s, 0.5, hits) : 0);
  const stance: LexStance = score >= s.tau ? "positive" : score <= -s.tau ? "negative" : "neutral";
  const lead = hits.filter((h) => (stance === "positive" ? h.dir > 0 : h.dir < 0)).map((h) => `"${h.negated ? "not " : ""}${h.word}"`).slice(0, 3);
  return { stance, score: Math.round(score * 100) / 100, hits, why: stance === "neutral" ? (hits.length ? "the finance words cancel out or are too few" : "no finance word that leans either way") : `${stance === "positive" ? "leans up" : "leans down"} on ${lead.join(", ")}` };
}

/** The settings grid the register fixes for the dev choice. */
export const LEX_GRID: readonly LexSettings[] = [0.5, 1, 1.5, 2].flatMap((tau) => [false, true].flatMap((negateBoth) => [1, 1.5].map((intens) => ({ tau, negateBoth, intens }))));
