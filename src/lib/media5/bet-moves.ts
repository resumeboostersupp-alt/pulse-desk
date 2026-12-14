// A bet's coverage mood a day and a week before (media5), read from sentiment4's forward marks (bet_mood_marks: one
// mark per event, outcome and UTC day, written once and never edited). Pure and client-safe.
import { moveOf, type NsMoves } from "./news-sentiment.ts";

export type MoodMark = { day: string; outcomeId: string | null; score: number | null };

const dayBefore = (now: number, days: number) => new Date(now - days * 86_400_000).toISOString().slice(0, 10);

/** The mood score now against the outcome's mark on the UTC day before and seven days before. */
export function moodMoves(now: number | null, outcomeId: string | null, marks: readonly MoodMark[], nowMs: number): NsMoves {
  const at = (day: string) => marks.find((m) => m.day === day && (m.outcomeId ?? null) === (outcomeId ?? null))?.score ?? null;
  return { d1: moveOf(now, at(dayBefore(nowMs, 1))), d7: moveOf(now, at(dayBefore(nowMs, 7))) };
}
