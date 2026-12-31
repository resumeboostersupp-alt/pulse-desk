// earn6: how the finders of report words are judged (register 2026-12-30-earn6-document-words, "corpus" and "bar"). Pure.
import { SUBJECTS, saidIn, type Subject } from "./words.ts";

export const BARS = Object.freeze({ each: 30, none: 60, aCompany: 2, right: 0.85, found: 0.7, least: 12, seed: "earn6 corpus 20261230" });
/** What a passage says happened, by one reader. An empty list: none of the eight, or only that it could happen. */
export type Label = readonly Subject[];
export type Item = { id: string; sentence: string };
export type SubjectScore = { subject: Subject; there: number; taken: number; right: number; share: number | null; found: number | null; verdict: "passed" | "did not pass" | "too few to tell" };

export function cleanLabel(x: unknown): Label | null {
  return Array.isArray(x) && x.every((s) => (SUBJECTS as readonly unknown[]).includes(s)) ? [...new Set(x as Subject[])].sort() : null;
}
/** Two blind readings: only a passage on which they agree counts; the others are named. */
export function agreed(items: readonly Item[], a: Readonly<Record<string, Label>>, b: Readonly<Record<string, Label>>): { clear: Map<string, Label>; unclear: string[] } {
  const clear = new Map<string, Label>(), unclear: string[] = [];
  for (const { id } of items) { const x = cleanLabel(a[id]), y = cleanLabel(b[id]); if (!x || !y) throw new Error(`${id}: no label of the sheet`); if (x.join() === y.join()) clear.set(id, x); else unclear.push(id); }
  return { clear, unclear };
}
export function judgeWords(items: readonly Item[], labels: ReadonlyMap<string, Label>, finder: (sentence: string) => Subject[] = (s) => saidIn(s).filter((x) => x.happened).map((x) => x.subject)): SubjectScore[] {
  const seen = items.filter((i) => labels.has(i.id)).map((i) => ({ is: labels.get(i.id)!, says: finder(i.sentence) }));
  return SUBJECTS.map((subject) => {
    const there = seen.filter((x) => x.is.includes(subject)).length, taken = seen.filter((x) => x.says.includes(subject)).length, right = seen.filter((x) => x.is.includes(subject) && x.says.includes(subject)).length;
    const share = taken ? right / taken : null, found = there ? right / there : null;
    return { subject, there, taken, right, share, found, verdict: there < BARS.least ? "too few to tell" : share != null && share >= BARS.right && found! >= BARS.found ? "passed" : "did not pass" } as SubjectScore;
  });
}
