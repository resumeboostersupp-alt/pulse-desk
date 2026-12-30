// cause3 (2026-12-30-cause3-companies-own-words): whether a rule that sorts the companies' papers is good enough, kind by
// kind, on papers it was not written on. The bars are the register entry's and were fixed before one paper was read. Pure.
import { KINDS, type Kind, type Sorted, type Way } from "./sort.ts";

export const BARS = { least: 10, right: 0.85, low: 0.7, found: 0.7, wayKinds: ["trial", "fda", "forecast"] as Kind[], wayRight: 0.9, wayWrong: 0.03, all: 0.8, pool: 1000, learn: 300, aside: 300, twice: 60, twiceAgree: 51 } as const;
export type Labelled = { a: string; kind: Kind; way: Way };
/** The lower end of the 90% range (Wilson) of `good` in `n`. */
export function lowEnd(good: number, n: number, z = 1.6448536269514722): number {
  if (!n) return 0;
  const p = good / n, d = 1 + (z * z) / n;
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
}
export type Verdict = "passed" | "did not pass" | "too few to tell";
export type KindLine = { kind: Kind; labelled: number; sorted: number; right: number; share: number | null; low: number | null; found: number | null; verdict: Verdict };
export function judgeSort(labels: readonly Labelled[], said: ReadonlyMap<string, Sorted>) {
  const rows = labels.map((l) => { const s = said.get(l.a); if (!s) throw new Error(`no answer of the rule for ${l.a}`); return { l, s }; });
  const kinds: KindLine[] = KINDS.map((kind) => {
    const labelled = rows.filter((r) => r.l.kind === kind).length, mine = rows.filter((r) => r.s.kind === kind), right = mine.filter((r) => r.l.kind === kind).length;
    const share = mine.length ? right / mine.length : null, low = mine.length ? lowEnd(right, mine.length) : null, found = labelled ? right / labelled : null;
    const verdict: Verdict = mine.length < BARS.least && labelled < BARS.least ? "too few to tell" : mine.length >= BARS.least && share! >= BARS.right && low! >= BARS.low && found != null && found >= BARS.found ? "passed" : "did not pass";
    return { kind, labelled, sorted: mine.length, right, share, low, found, verdict };
  });
  const ways = BARS.wayKinds.map((kind) => {
    const given = rows.filter((r) => r.s.kind === kind && r.s.way !== 0), agree = given.filter((r) => r.l.way === r.s.way).length, against = given.filter((r) => r.l.way === -r.s.way).length;
    const ofPassed = kinds.find((k) => k.kind === kind)!.verdict === "passed";
    const verdict: Verdict = given.length < BARS.least ? "too few to tell" : ofPassed && agree / given.length >= BARS.wayRight && against / given.length <= BARS.wayWrong ? "passed" : "did not pass";
    return { kind, given: given.length, agree, against, verdict };
  });
  const agree = rows.filter((r) => r.l.kind === r.s.kind).length;
  return { papers: rows.length, agree, share: rows.length ? agree / rows.length : null, whole: (rows.length && agree / rows.length >= BARS.all ? "passed" : "did not pass") as Verdict, kinds, ways };
}
/** Two readings of the same papers: is the sheet clear enough? */
export function sameTwice(one: readonly Labelled[], two: readonly Labelled[]) {
  const by = new Map(one.map((x) => [x.a, x.kind])), both = two.filter((x) => by.has(x.a)), agree = both.filter((x) => by.get(x.a) === x.kind).length;
  return { papers: both.length, agree, clear: both.length >= BARS.twice && agree >= Math.ceil((BARS.twiceAgree / BARS.twice) * both.length) };
}
