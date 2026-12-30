// cause1: does a story's time mean what it seems to? The bars are the register's (2026-12-30-cause1-news-archive-and-its-
// clock), written before the first count. Numbers in, numbers out; no headline leaves here. Pure.
export const BAR = Object.freeze({ shifts: 6, before: 15, after: 30, times: 1.5, papers: 40, near: 60, pairs: 50, pairFrom: -2, pairTo: 10, pairEarly: 0.05, behind: 30, behindShare: 0.02, words: 5, shared: 0.8 });

/** One results paper: the year, summer or winter time in New York, and the minutes from the SEC's acceptance to each story on that ticker (minus: the story was first). */
export type Paper = { year: string; summer: boolean; at: number[] };
export type Verdict = "passes" | "fails" | "too few to tell";
const mid = (x: number[], q: number): number | null => { if (!x.length) return null; const s = [...x].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10; };

/** Test A for one group. `share[k]` for shifts -6..6. */
export function shiftTest(papers: readonly Paper[]) {
  const share: Record<string, number> = {};
  for (let k = -BAR.shifts; k <= BAR.shifts; k++) share[k] = papers.length ? papers.filter((p) => p.at.some((m) => m >= k * 60 - BAR.before && m <= k * 60 + BAR.after)).length / papers.length : 0;
  const rest = Object.entries(share).filter(([k]) => k !== "0"), best = rest.reduce((a, b) => (b[1] > a[1] ? b : a)), near = papers.flatMap((p) => { const z = p.at.filter((m) => Math.abs(m) <= BAR.near).sort((a, b) => Math.abs(a) - Math.abs(b)); return z.length ? [z[0]] : []; });
  const verdict: Verdict = papers.length < BAR.papers ? "too few to tell" : share[0] > 0 && share[0] >= BAR.times * best[1] ? "passes" : "fails";
  return { papers: papers.length, verdict, atNoShift: share[0], nextBest: { hours: Number(best[0]), share: best[1] }, minutesOff: { n: near.length, tenth: mid(near, 0.1), middle: mid(near, 0.5), ninetieth: mid(near, 0.9) }, share };
}
/** Test A by year: passes when no group with enough papers fails and at least one passes. */
export function bySeason(papers: readonly Paper[]) {
  return Object.fromEntries([...new Set(papers.map((p) => p.year))].sort().map((y) => {
    const of = papers.filter((p) => p.year === y), summer = shiftTest(of.filter((p) => p.summer)), winter = shiftTest(of.filter((p) => !p.summer)), v = [summer.verdict, winter.verdict];
    return [y, { verdict: (v.includes("fails") ? "fails" : v.includes("passes") ? "passes" : "too few to tell") as Verdict, summer, winter }];
  }));
}

const words = (s: string): string[] => [...new Set(s.toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9$%.]+/g, " ").split(" ").map((w) => w.replace(/^\.+|\.+$/g, "")).filter(Boolean))];
/** The same release: at least 5 words in the shorter headline and 8 in 10 of them in the other. */
export function sameWords(a: string, b: string): boolean {
  const x = words(a), y = words(b), [s, l] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)];
  return s.length >= BAR.words && s.filter((w) => l.has(w)).length >= BAR.shared * s.length;
}
/** Test B: minutes from a release's publish time to the story with the same words. */
export function pairTest(minutes: readonly number[]) {
  const m = mid([...minutes], 0.5), early = minutes.filter((x) => x < BAR.pairFrom).length / (minutes.length || 1);
  const verdict: Verdict = minutes.length < BAR.pairs ? "too few to tell" : m != null && m >= BAR.pairFrom && m <= BAR.pairTo && early <= BAR.pairEarly ? "passes" : "fails";
  return { pairs: minutes.length, verdict, tenth: mid([...minutes], 0.1), middle: m, ninetieth: mid([...minutes], 0.9), earlyShare: early };
}
/** Which stories carry a time more than 30 minutes behind the latest time of a story with a lower number, a supplier at a time. */
export function datedBack(stories: ReadonlyArray<{ id: number; made: number; src: string }>): Set<number> {
  const top = new Map<string, number>(), out = new Set<number>();
  for (const s of [...stories].sort((a, b) => a.id - b.id)) { const k = s.src.split("|")[0], t = top.get(k) ?? -Infinity; if (t - s.made > BAR.behind * 60) out.add(s.id); if (s.made > t) top.set(k, s.made); }
  return out;
}
/** Test C, by the year a story says it was made in. */
export function backTest(stories: ReadonlyArray<{ id: number; made: number; src: string }>) {
  const back = datedBack(stories), by = new Map<string, [number, number]>();
  for (const s of stories) { const y = new Date(s.made * 1000).toISOString().slice(0, 4), x = by.get(y) ?? [0, 0]; by.set(y, [x[0] + 1, x[1] + (back.has(s.id) ? 1 : 0)]); }
  return Object.fromEntries([...by].sort().map(([y, [n, b]]) => [y, { stories: n, datedBack: b, share: b / n, verdict: (b / n <= BAR.behindShare ? "passes" : "fails") as Verdict }]));
}
/** What the register lets a year be used for. */
export const useOf = (a: Verdict | undefined, c: Verdict | undefined): string => (a !== "passes" ? "by the day only" : c === "passes" ? "to the minute" : "to the minute, without the stories dated back");
