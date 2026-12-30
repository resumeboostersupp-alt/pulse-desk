// rise9: the words of "what was there before" a stock's big one-day rises. Pure, and all the browser loads. Only what was
// public at the close before; never what to do, and never a sign to look for.
export const FACTS = [
  { id: "swing", letter: "w", there: "it was already among the fifth of stocks that swing the most" },
  { id: "up", letter: "u", there: "it had risen 15% or more in the month before" },
  { id: "down", letter: "d", there: "it had fallen 15% or more in the month before" },
  { id: "like", letter: "k", there: "the stocks that usually move like it had risen together in the week before" },
  { id: "results", letter: "r", there: "results had come out in the five sessions before" },
  { id: "due", letter: "e", there: "results were due within five sessions, going by its last ones" },
  { id: "insiders", letter: "i", there: "several insiders' forms had been filed in the two weeks before" },
  { id: "activist", letter: "a", there: "an activist holder had filed in the month before" },
  { id: "sold", letter: "s", there: "it had issued 5% or more new shares since the quarter before" },
  { id: "fresh", letter: "n", there: "it had been trading for a year or less" },
] as const;
type FactId = (typeof FACTS)[number]["id"];
/** One stock's own rises of the study: how many, and at how many of them each thing was there at the close before (by letter). */
export type Before = { rises: number; there: Record<string, number> };
/** The study's own counts (research/rise/round9-back.json and round9.json; a test holds them to it). */
export const ALL = { rises: 6683, swing: { seen: 0.67549, usual: 0.6097 }, up: { seen: 0.31731, usual: 0.2363 }, down: { seen: 0.22662, usual: 0.17278 }, due: { seen: 0.14113, usual: 0.04798 }, dueDays: { rises: 66.6197, likeRises: 24.86146, falls: 47.75083, likeFalls: 16.94311 } } as const;

const inHundred = (x: number): string => `${Math.round(100 * x)} in 100`;
const times = (n: number): string => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const joined = (w: string[]): string => (w.length < 2 ? w.join("") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`);
/** What stood before this stock's own rises. Null: none of its rises is in the study. */
export function ownBefore(symbol: string, b: Before | null): string | null {
  if (!b || !b.rises) return null;
  const got = FACTS.filter((f) => b.there[f.letter] > 0).map((f) => (b.rises === 1 ? f.there : `${f.there} (${times(b.there[f.letter])})`));
  const of = b.rises === 1 ? `the one big rise of ${symbol} we could check` : `${symbol}'s ${b.rises} big rises we could check`;
  return got.length ? `At the close before ${of}: ${joined(got)}.` : `At the close before ${of}, none of the ten things we look for was there, as far as we hold its filings.`;
}
export const allBefore = `Across ${ALL.rises.toLocaleString("en-US")} such rises of many stocks, little of it can be seen before. The stock was already among the fifth that swing the most before ${inHundred(ALL.swing.seen)}, but so it was on ${inHundred(ALL.swing.usual)} of the same stocks' ordinary days. It had moved 15% or more, up or down, over the month before in ${inHundred(ALL.up.seen + ALL.down.seen)}, against ${inHundred(ALL.up.usual + ALL.down.usual)}. The clearest difference is results due within five sessions: before ${inHundred(ALL.due.seen)}, against ${inHundred(ALL.due.usual)}.`;
export const bothWays = `Results due bring falls as well. Of 1,000 stock-days with results due, ${Math.round(ALL.dueDays.rises)} were followed by a rise of 15% or more within five sessions and ${Math.round(ALL.dueDays.falls)} by a fall of 15% or more; of 1,000 like days without, ${Math.round(ALL.dueDays.likeRises)} and ${Math.round(ALL.dueDays.likeFalls)}. None of the seven things we tested pointed to a rise rather than a fall. Companies that have since left the market are missing, so falls are counted too low.`;
