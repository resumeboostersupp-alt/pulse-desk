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
  // Owner decision 2026-12-23 (register 2026-12-23-ownerdec1-weather-pick-price-amendment): Weather's pick follows the
  // exchange price (b = 0). Live, the site's own forecast scored Brier 0.125 against the price's 0.101 (t 4.2, models8),
  // and its fitted weight was 0. The forecast is still computed, stored as "ours" on every crowd row and shown as context.
  Weather: { b: 0, test: "owner decision, 2026-12-23: the exchange price", since: "2026-12-23" },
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

/** Pages whose "Our pick" follows the exchange price by an owner decision, with the one plain line the card shows. */
export const PRICE_PICK: Readonly<Record<string, { since: string; line: string }>> = {
  Weather: {
    since: "2026-12-23",
    line: "Our pick for weather follows the exchange price: our own forecast has been less accurate live (Brier 0.125 vs 0.101), owner decision 2026-12-23",
  },
};

/** What the page calls the site's own call: "our forecast" where the pick follows the price, else "our pick". */
export const ownCallWord = (group: string): string => (PRICE_PICK[group] ? "our forecast" : "our pick");

export type ShownPick = { ours: string; oursSub: string; differs: boolean; note: string | null };

/**
 * The "Our pick" box on a Weather day (desk.tsx WeatherPage). `crowd` is the crowd's likeliest range (tight quotes only),
 * `forecast` the site's own corrected forecast's likeliest range, or null when there is none. Since 2026-12-23 the pick
 * is the crowd's range at the exchange price; the forecast is named beside it as context, never as the pick.
 */
export function weatherShownPick(crowd: { label: string; crowd: number }, forecast: { label: string; ours: number } | null, settled: boolean, pct: (p: number) => string): ShownPick {
  if (settled) return { ours: crowd.label, oursSub: "the crowd's: the day is all but decided, so there is nothing left to forecast", differs: false, note: null };
  const context = forecast ? `our forecast: ${forecast.label}, ${pct(forecast.ours)}` : "we have no forecast for this day";
  return { ours: crowd.label, oursSub: `the exchange price's, ${pct(crowd.crowd)}; ${context}`, differs: false, note: PRICE_PICK.Weather.line };
}
