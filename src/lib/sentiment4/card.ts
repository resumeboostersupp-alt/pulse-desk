// The mood line as a card shows it (sentiment4). Pure and client-safe: the server resolves the evidence stories from
// the card's own media reading (cardReadings in bet-media/media.server.ts) and passes the result on the reading.
import type { Mood, MoodWord } from "./mood.ts";
import { MOOD_UNTESTED } from "./mood.ts";
import { spreadOf, type NsMoves, type NsSpread } from "../media5/news-sentiment.ts";

export type MoodEvidence = { title: string; outlet: string; url: string; at: string };
export type CardMood = {
  outcomeId: string | null;
  label: string;
  word: MoodWord;
  line: string;
  n: number;
  newToday: number;
  /** Today's stories against the event's own usual day; null until 3 earlier days. */
  buzz: number | null;
  /** "rules-v1" until the registered model check passes; then the model's key. */
  source: string;
  at: string;
  tested: false;
  badge: typeof MOOD_UNTESTED;
  /** The counted stories, newest first, at most 5. */
  evidence: MoodEvidence[];
  /** The register entry the badge links to. */
  registerId: "2026-12-14-sentiment4-bet-leadlag";
  /** media5: the mood score (-100..+100) behind the word, or null under the minimum. */
  score?: number | null;
  /** media5: counted stories and distinct outlets behind the mood, the largest outlet's share. */
  spread?: NsSpread;
  /** media5: the score as the forward marks held it the UTC day before and seven days before. */
  moves?: NsMoves;
};

type ArticleLike = { title: string; outlet: string; url: string; at: string };

/** The card's mood toward its focus outcome (else the first), with the evidence stories found in the card's own reading. */
export function cardMood(stored: { moods: readonly Mood[]; source: string } | undefined, articles: readonly ArticleLike[], idOf: (url: string) => string, focusId?: string | null): CardMood | null {
  if (!stored?.moods.length) return null;
  const m = (focusId !== undefined ? stored.moods.find((x) => (x.outcomeId ?? null) === (focusId ?? null)) : undefined) ?? stored.moods[0];
  const byId = new Map(articles.map((a) => [idOf(a.url), a]));
  const evidence = m.evidence.flatMap((id) => {
    const a = byId.get(id);
    return a ? [{ title: a.title, outlet: a.outlet, url: a.url, at: a.at }] : [];
  });
  return { outcomeId: m.outcomeId, label: m.label, word: m.word, line: m.line, n: m.n, newToday: m.newToday, buzz: m.buzz?.ratio ?? null, source: m.source, at: m.at, tested: false, badge: MOOD_UNTESTED, evidence: evidence.slice(0, 5), registerId: "2026-12-14-sentiment4-bet-leadlag", score: m.score, spread: spreadOf(evidence) };
}

/** What a card with no stored mood says: plainly that there is no matched coverage (or that it is not a news question). */
export function noMoodLine(state: "coverage" | "older" | "none" | "not-news" | undefined): string {
  if (state === "not-news") return "Coverage mood: not a question news can be matched to.";
  if (state === "coverage") return "Coverage mood: not computed yet for this question.";
  return "Coverage mood: no matched coverage yet.";
}
