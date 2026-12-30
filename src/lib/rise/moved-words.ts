// rise8: the words of "these stocks moved with it". It says which stocks and how often such a group is there anyway; never
// a name for the group, a reason, or what to do. Pure, and all the browser loads.
export type MovedWith = {
  state: "group" | "none" | "no list" | "no prices"; day: string | null;
  /** Of the 20, how many rose 3% or more over SPY; and the middle one's move over SPY (null for a day of the study). */
  rose: number; over: number | null;
  /** The most alike of those that rose, with their own move that day. */
  rows: Array<{ symbol: string; name: string; move: number | null }>;
};
/** The study's own counts (research/rise/round8-moved-with.json; a test holds them to it): rises with nothing else beside them that could be looked at, those with a group, and the same stocks' ordinary days. */
export const GROUPS = { main: { rises: 1748, group: 210, usual: 0.01503 }, small: { rises: 3217, group: 118, usual: 0.00987 } } as const;
const inHundred = (x: number): string => `${(100 * x).toFixed(x < 0.02 ? 1 : 0)} in 100`;
const signed = (x: number): string => `${x < 0 ? "-" : "+"}${Math.abs(100 * x).toFixed(1)}%`;

export function movedSaid(symbol: string, m: MovedWith): string {
  if (m.state === "group") return `Of the 20 stocks whose daily moves had been most like ${symbol}'s, ${m.rose} rose 3% or more over SPY that day.${m.rows.length < m.rose ? ` The ${m.rows.length} most alike:` : ""}`;
  if (m.state === "none") return `The 20 stocks that usually move most like ${symbol} did not rise with it that day${m.over == null ? "" : `: the middle one moved ${signed(m.over)} against SPY`}.`;
  return m.state === "no list" ? `We have not worked out which stocks usually move like ${symbol}.` : "The closing prices of enough of the stocks that usually move like it are not stored for that day.";
}
export const groupsAnyway = `On an ordinary day such a group is there for ${inHundred(GROUPS.main.usual)} stocks; beside a rise of 15% or more where we found nothing else, for ${inHundred(GROUPS.main.group / GROUPS.main.rises)} (${inHundred(GROUPS.small.group / GROUPS.small.rises)} among cheaper and less traded stocks).`;
export const groupsMean = "The stocks are chosen from past prices alone, never from that day. They moved at the same time: we do not say why, and it says nothing about what comes next.";
