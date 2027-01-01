// cause9: the one paragraph on a stock's page about results days. Pure, and all the browser loads. The past, described: how
// many jumped beside how many fell, never which way the next one goes. Only one state of ten is told, because only that one
// brought clearly more big moves, and it brought both.
/** The study's own counts (research/cause/round9.json; a test holds them to it). */
export const NEWS_DAYS = {
  all: { days: 41308, rises: 41.90472, falls: 41.59001 },
  jumpy: { days: 4951, rises: 128.25692, risesRange: [116.62592, 138.33618], falls: 125.22723, fallsRange: [111.43781, 135.72886], likeRises: 65.8068, likeFalls: 60.91858 },
  line: 0.1,
} as const;
/** How far a stock moved over or under SPY on its last results days (two to four of them), on average. */
export type LastResults = { days: number; average: number };

const NUMBER = ["", "", "two", "three", "four"], whole = (x: number): string => String(Math.round(x)), range = (r: readonly number[]): string => `${whole(r[0])} to ${whole(r[1])}`;
/** Null when fewer than two results days can be read. */
export function resultsWords(symbol: string, r: LastResults | null): string | null {
  if (!r || r.days < 2 || !Number.isFinite(r.average)) return null;
  const { all, jumpy } = NEWS_DAYS, alike = `; for stocks like them in swing, price, past gain and trading, ${whole(jumpy.likeRises)} and ${whole(jumpy.likeFalls)}`, there = r.average >= NEWS_DAYS.line, pct = (100 * r.average).toFixed(1);
  const own = `On its last ${NUMBER[r.days] ?? r.days} results days ${symbol} moved ${pct}% on average, up or down, against SPY.`;
  if (!there) return `${own} That is under the 10% above which big moves were clearly more common. Of 1,000 results days of all stocks, ${whole(all.rises)} brought a rise of 15% or more over SPY and ${whole(all.falls)} a fall of 15% or more. For stocks at 10% or more it was ${whole(jumpy.rises)} and ${whole(jumpy.falls)}${alike}.`;
  return `${own} Of 1,000 results days of stocks that had moved 10% or more on average, ${whole(jumpy.rises)} brought a rise of 15% or more over SPY (likely range ${range(jumpy.risesRange)}) and ${whole(jumpy.falls)} a fall of 15% or more (${range(jumpy.fallsRange)}). Of 1,000 results days of all stocks it was ${whole(all.rises)} and ${whole(all.falls)}${alike}.`;
}
export const resultsSmall = `Past moves on results days said that a big move was more likely, not which way. Checked: ${NEWS_DAYS.all.days.toLocaleString("en-US")} results days of stocks at $5 or more since 2019, without 2023 and 2024, to December 1, 2026. Companies that have since left the market are missing, so falls are counted too low.`;
