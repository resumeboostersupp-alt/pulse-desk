// The rule for what "Our pick" shows on the events pages (register: 2026-12-02-our-pick-rule). A "voice" is a
// model or an outside source. Its chance is mixed into the crowd's with a weight b, and b is 0 until that voice
// has passed its own registered test against the crowd on that page. With b = 0 the mix IS the crowd's chance, so
// the pick shown can never be knowingly worse than the price. Pure arithmetic.

const clamp = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const logit = (p: number) => Math.log(clamp(p) / (1 - clamp(p)));

/** Yes-or-no: the crowd's chance moved a share b of the way (in log-odds) toward the voice's. */
export function stackYesNo(crowd: number, voice: number | null, b: number): number {
  if (voice == null || !(b > 0)) return crowd;
  return 1 / (1 + Math.exp(-(logit(crowd) + b * (logit(voice) - logit(crowd)))));
}

/** Ranges: crowd^(1-b) times voice^b on each range, scaled to add to one. Ranges the voice is silent on keep the crowd's. */
export function stackRanges(crowd: number[], voice: Array<number | null>, b: number): number[] {
  if (!(b > 0)) return crowd.slice();
  const raw = crowd.map((c, i) => (voice[i] == null ? clamp(c) : clamp(c) ** (1 - b) * clamp(voice[i] as number) ** b));
  const sum = raw.reduce((a, x) => a + x, 0);
  const total = crowd.reduce((a, x) => a + x, 0);
  return raw.map((x) => (x / sum) * total);
}

export type Say = { b: number; test: string | null; since: string | null };

/**
 * The weight each page's own call carries in the pick shown. By the owner's definition (amendment 1, 2026-12-02)
 * our pick is the site's independent forecast of the end result, so the weight is 1 wherever the site has a call
 * of its own. This is not a claim that the call beats the crowd: no test against the crowd has passed.
 */
export const SAY: Record<string, Say> = {
  Weather: { b: 1, test: "owner's definition, 2026-12-02", since: "2026-12-02" },
  Props: { b: 1, test: "owner's definition, 2026-12-02", since: "2026-12-02" },
  Economy: { b: 1, test: "owner's definition, 2026-12-02", since: "2026-12-02" },
  Politics: { b: 1, test: "owner's definition, 2026-12-02", since: "2026-12-02" },
  NFL: { b: 1, test: "owner's definition, 2026-12-02", since: "2026-12-02" },
};

export const sayFor = (group: string): Say => SAY[group] ?? { b: 0, test: null, since: null };

/** A yes-or-no pick is named as different only when the mix is on the other side of even and at least 5 points away. */
export function differsYesNo(crowd: number, stacked: number): boolean {
  return crowd >= 0.5 !== stacked >= 0.5 && Math.abs(stacked - crowd) >= 0.05;
}

/** A range pick is named as different only when the mix's top range leads the crowd's top range by 3 points in the mix. */
export function topRange(crowd: number[], stacked: number[]): { crowdTop: number; shownTop: number } {
  const arg = (xs: number[]) => xs.reduce((best, x, i) => (x > xs[best] ? i : best), 0);
  const crowdTop = arg(crowd);
  const stackedTop = arg(stacked);
  return { crowdTop, shownTop: stackedTop !== crowdTop && stacked[stackedTop] - stacked[crowdTop] >= 0.03 ? stackedTop : crowdTop };
}
