// buys11 item 4: what the page of a stock BUY says about how the BUY loses and how its record stands, and how many
// separate stocks the list has moved like. Small: pages load it. The figures are the stored readings' (words.test.ts
// compares each one with results.ts and buys1's run). Counts and plain words only: no size, no order, no advice.
import { RULE_LINE, stateLine, type StrictDays } from "../buys6/shown.ts";
import { separateBets } from "./crowd.ts";

export const LOSE_LINE = "How it has lost: in the worst tenth of past sessions its BUYs trailed SPY by 6.8 points on average over the next 20, and nothing we checked explains most of those. About half of its worst money losses came while SPY itself fell 3% or more.";
export const RECORD_LINE = "Its record: behind SPY after costs, by 0.26% in its test on past dates, or 0.19% on prices as they really traded (both too small to tell from chance), and by 0.48% over every session since December 2012 (give or take 0.5%). All three count from the closing price that made the BUY, a price already gone when the BUY appeared. Its forward test starts in January 2027, with a first look on 2028-01-31.";
/** The note under a stock that reads BUY, and over a list of them: buys6's, with the past in fuller words. */
export const buyNote = (days: StrictDays | null | undefined, day: string | null): string => [stateLine(days, day), RULE_LINE, LOSE_LINE, RECORD_LINE].filter(Boolean).join(" ");

/** The usual average correlation of as many other easily traded stocks, on past sessions (results.ts crowd.all.drawR.median). */
export const USUAL_R = 0.234;
const whole = (n: number, x: number) => Math.min(n, Math.max(1, Math.round(x)));
/** "The 41 stock BUYs have moved like about 3 separate stocks over the last 60 sessions (...)" */
export function crowdLine(c: { names: number; read: number; bets: number; sector: { sector: string; n: number; share: number } | null } | null | undefined): string | null {
  if (!c) return null;
  const like = whole(c.read, c.bets), usual = whole(c.read, separateBets(c.read, USUAL_R));
  const who = c.read === c.names ? `The ${c.names} stock BUYs` : `${c.read} of the ${c.names} stock BUYs (the others have too few closes)`;
  const beside = `(any ${c.read} easily traded stocks usually move like about ${usual})`;
  const sector = c.sector && c.sector.share >= 0.3 ? ` The largest sector is ${c.sector.sector}: ${c.sector.n} of ${c.names}.` : "";
  return `${who} have moved like about ${like} separate ${like === 1 ? "stock" : "stocks"} over the last 60 sessions ${beside}, so they tend to rise and fall together.${sector}`;
}
