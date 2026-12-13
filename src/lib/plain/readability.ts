// Reading measures for the site's own static copy: sentence length and a reading-grade estimate (Flesch-Kincaid).
// Used by the readability guard test, never on screen. Pure.

export function sentencesOf(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((s) => s.trim())
    .filter((s) => /[A-Za-z]/.test(s));
}

export const wordsOf = (text: string): string[] => text.split(/\s+/).map((w) => w.replace(/^[^A-Za-z0-9$%¢]+|[^A-Za-z0-9$%¢]+$/g, "")).filter(Boolean);

/** Syllables in one word, by vowel groups. Figures, tickers and symbols count as one. */
export function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 1;
  if (w.length <= 3) return 1;
  const groups = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

/** Flesch-Kincaid grade level. About 8 reads like a newspaper; 12 like a textbook. */
export function readingGrade(text: string): number {
  const ss = sentencesOf(text);
  const ws = wordsOf(text);
  if (!ss.length || !ws.length) return 0;
  const syl = ws.reduce((n, w) => n + syllables(w), 0);
  return Math.round((0.39 * (ws.length / ss.length) + 11.8 * (syl / ws.length) - 15.59) * 10) / 10;
}

export const longestSentence = (text: string): { words: number; sentence: string } => sentencesOf(text).map((s) => ({ words: wordsOf(s).length, sentence: s })).sort((a, b) => b.words - a.words)[0] ?? { words: 0, sentence: "" };
