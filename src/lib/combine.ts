// Can this site's own odds be combined with the crowd's price into something
// better than the crowd alone? Two ideas, each with one number to learn:
//
//   mix:    a share of this site's odds stirred into the crowd's price
//   temper: the crowd's price pushed toward or away from 50%, in case it is
//           too sure or too timid
//
// The number is picked on the older half of the cases and the result is
// judged on the newer half only. "Better" means a lower miss score than the
// crowd by two standard errors on cases it never saw. Used by the weather and
// the player-prop scoring scripts, so both are held to the same test.

export type CombineCase = { crowd: number; ours: number; yes: boolean; when: string };
export type CombineVerdict = "better than the crowd" | "worse than the crowd" | "no different from the crowd" | "too few";
export type CombinePart = { miss: number | null; gap: number | null; gapSe: number | null; verdict: CombineVerdict };
export type CombineResult = {
  learned: number;
  judged: number;
  /** The first moment of the newer half. */
  from: string;
  crowd: number | null;
  ours: number | null;
  mix: CombinePart & { share: number };
  temper: CombinePart & { by: number };
};

const SHARES = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5];
const TEMPERS = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5];

const miss = (p: number, yes: boolean) => (p - (yes ? 1 : 0)) ** 2;
const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const clamp = (p: number) => Math.min(0.995, Math.max(0.005, p));

export const mixOf = (c: CombineCase, share: number) => (1 - share) * c.crowd + share * c.ours;
export const temperOf = (c: CombineCase, by: number) => {
  const p = clamp(c.crowd);
  return 1 / (1 + Math.exp(-Math.log(p / (1 - p)) * by));
};

export function combineTest(cases: CombineCase[]): CombineResult {
  const sorted = [...cases].sort((a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : 0));
  // The halves are cut at a moment, so cases from one day or one game never straddle the line.
  const cutAt = sorted.length ? sorted[Math.floor(sorted.length / 2)].when : "";
  const learn = sorted.filter((c) => c.when < cutAt);
  const judge = sorted.filter((c) => c.when >= cutAt);
  const score = (list: CombineCase[], f: (c: CombineCase) => number) => mean(list.map((c) => miss(f(c), c.yes)));
  const best = (choices: number[], f: (c: CombineCase, x: number) => number, fallback: number) =>
    learn.length < 100 ? fallback : choices.map((x) => ({ x, m: score(learn, (c) => f(c, x)) ?? Infinity })).sort((a, b) => a.m - b.m)[0].x;
  const judged = (f: (c: CombineCase) => number): CombinePart => {
    const gaps = judge.map((c) => miss(f(c), c.yes) - miss(c.crowd, c.yes));
    const gap = mean(gaps);
    const se = gap != null && gaps.length > 1 ? Math.sqrt(gaps.reduce((a, b) => a + (b - gap) ** 2, 0) / (gaps.length - 1) / gaps.length) : null;
    const verdict: CombineVerdict = gap == null || !se || judge.length < 100 ? "too few" : gap <= -2 * se ? "better than the crowd" : gap >= 2 * se ? "worse than the crowd" : "no different from the crowd";
    return { miss: score(judge, f), gap, gapSe: se, verdict };
  };
  const share = best(SHARES, mixOf, 0);
  const by = best(TEMPERS, temperOf, 1);
  return {
    learned: learn.length,
    judged: judge.length,
    from: cutAt,
    crowd: score(judge, (c) => c.crowd),
    ours: score(judge, (c) => c.ours),
    mix: { share, ...judged((c) => mixOf(c, share)) },
    temper: { by, ...judged((c) => temperOf(c, by)) },
  };
}
