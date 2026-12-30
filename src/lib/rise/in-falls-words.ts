// rise5: the words of the stock page's "past market falls". Apart from in-falls.ts, whose price reader belongs to the
// server, so that the browser loads nothing but these. Pure.
export type InFall = {
  high: string; low: string; /** The market is not back at its old high yet. */ open: boolean;
  spy: number; spyBack: string | null; spyDays: number | null;
  /** Why the stock has no figure: nothing is guessed. */
  why: "not trading yet" | "price in doubt" | null;
  stock: number | null; back: string | null; days: number | null; /** At or above its old price at the market's low: it had nothing to win back. */ held: boolean; /** Why the way back stops short. */ backWhy: "price in doubt" | null;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthOf = (day: string): string => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
export const spanOf = (r: Pick<InFall, "high" | "low">): string => (monthOf(r.high) === monthOf(r.low) ? monthOf(r.low) : r.high.slice(0, 4) === r.low.slice(0, 4) ? `${MONTHS[Number(r.high.slice(5, 7)) - 1]} to ${monthOf(r.low)}` : `${monthOf(r.high)} to ${monthOf(r.low)}`);
export function longWords(days: number): string {
  if (days < 45) return `${days} day${days === 1 ? "" : "s"}`;
  const m = Math.round(days / 30.44);
  if (m < 24) return `${m} months`;
  const y = Math.round(days / 36.525) / 10;
  return `${Number.isInteger(y) ? y : y.toFixed(1)} years`;
}
/** What the last column says of the stock. */
export const backWords = (r: InFall): string => (r.why ? "–" : r.held ? "Was not lower" : r.back ? longWords(r.days as number) : r.backWhy ? "Not known: a stored price is in doubt" : "Not yet");
export const whyWords = (w: NonNullable<InFall["why"]>): string => (w === "not trading yet" ? "No prices of this company that far back" : "Left out: a stored price is in doubt");

const times = (n: number): string => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
/** One sentence over the falls that are over and could be read; null when there is none. */
export function saidOf(symbol: string, rows: readonly InFall[]): string | null {
  const done = rows.filter((r) => !r.open && r.stock != null), n = done.length;
  if (!n) return null;
  const more = done.filter((r) => (r.stock as number) < r.spy).length, known = done.filter((r) => r.held || r.back || !r.backWhy), back = known.filter((r) => r.held || r.back).length;
  const falls = n === 1 ? "the one past market fall we can read" : `the ${n} past market falls we can read`;
  return `In ${falls}, ${symbol} ${more === 0 ? "never fell more than SPY" : more === n ? `fell more than SPY${n > 1 ? " each time" : ""}` : `fell more than SPY ${times(more)}`}. ${known.length < n ? `Of the ${known.length} whose way back is known, it` : "It"} ${back === known.length ? `later got back to its old price${known.length > 1 ? " every time" : ""}` : back === 0 ? "has not got back to its old price yet" : `got back to its old price ${times(back)} so far`}.`;
}
