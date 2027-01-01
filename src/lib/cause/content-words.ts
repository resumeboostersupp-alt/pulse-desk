// cause5: what a company's results said, beside its big results days, in plain words. Pure, and all the browser loads. The
// past, described: how many of all such results days jumped and how many fell. It explains a day already over; it says
// nothing of the next one. Told are the six of ten features that stood apart in the study (research/cause/round5.json).
import type { Feature } from "./content.ts";

export const TOLD = ["sales", "pace", "profit", "margin", "raised", "tone"] as const satisfies readonly Feature[];
export const LETTERS = "sgpmrt";
type Told = (typeof TOLD)[number];
/** Results days, and of 1,000 of them how many brought a rise and a fall of 15% or more over SPY. A test holds these to the stored run; pace to round10.json, counted in points (2027-01-01-cause10-sales-pace-in-points). */
export const SAID: Record<Told, readonly [good: string, days: number, rises: number, falls: number, bad: string, days: number, rises: number, falls: number]> = {
  sales: ["sales up 20% or more on the year", 3128, 85.03836, 58.50384, "sales down on the year", 2255, 44.3459, 66.96231],
  pace: ["sales growth at least 5 points faster than a quarter before", 2776, 86.0951, 38.9049, "sales growth at least 5 points slower than a quarter before", 2816, 40.48295, 85.58239],
  profit: ["profit per share above the same quarter a year before", 5925, 73.24895, 44.72574, "profit per share below the same quarter a year before", 4516, 36.31532, 68.86625],
  margin: ["a profit margin at least 1 point higher than in the last report", 2111, 87.63619, 63.95073, "a profit margin at least 1 point lower than in the last report", 1790, 45.2514, 77.09497],
  raised: ["a raised forecast", 3831, 80.65779, 28.97416, "no raised or cut forecast that we could read", 19295, 44.98575, 51.30863],
  tone: ["clearly kinder words than in the last release", 3619, 63.55347, 37.85576, "clearly harsher words than in the last release", 3420, 41.22807, 69.59064],
};
export const SAID_ALL = { days: 41308, rises: 41.90472, falls: 41.59001 } as const;
/** One big results day: its session, whether the stock rose, and the study's letters. */
export type SaidDay = { day: string; up: boolean; said: string };

const whole = (x: number): string => String(Math.round(x));
const part = (c: string): { k: Told; good: boolean } | null => { const i = LETTERS.indexOf(c.toLowerCase()); return i < 0 ? null : { k: TOLD[i], good: c !== c.toLowerCase() }; };
const partsOf = (d: SaidDay) => [...d.said].map(part).filter((x): x is { k: Told; good: boolean } => x !== null);
/** What the results of one day said. */
export const daySaid = (d: SaidDay): string => partsOf(d).map(({ k, good }) => SAID[k][good ? 0 : 4]).join("; ");
/** For everything named in these days, once each: how all such results days went. */
export function oftenOf(days: readonly SaidDay[]): Array<{ what: string; days: number; rises: string; falls: string }> {
  const there = new Set(days.flatMap((d) => partsOf(d).map((x) => `${x.k}${x.good ? 1 : 0}`)));
  return TOLD.flatMap((k) => [true, false].filter((g) => there.has(`${k}${g ? 1 : 0}`)).map((g) => { const r = SAID[k], [what, n, up, down] = g ? [r[0], r[1], r[2], r[3]] : [r[4], r[5], r[6], r[7]]; return { what, days: n, rises: whole(up), falls: whole(down) }; }));
}
export const saidIntro = (symbol: string): string => `What the results said on the newest days they moved ${symbol} 15% or more over SPY, as far as we hold it.`;
export const saidSmall = `Of 1,000 results days of all stocks, ${whole(SAID_ALL.rises)} brought such a rise and ${whole(SAID_ALL.falls)} such a fall. This explains days that are over: it was known only once the results were out, and more than half of the move was there by the open. Bought at the next open, no group did better than like stocks after costs. Figures are from reports filed the same evening or morning; many companies file later, and then we name only what the release said. Our reading of a raised forecast is right about 8 times in 10. Results since 2019, without 2023 and 2024, to December 1, 2026; companies that have since left the market are missing.`;
