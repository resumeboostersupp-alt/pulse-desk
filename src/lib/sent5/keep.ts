// sent5: which numbers are kept day by day for a longer past (register
// 2026-12-31-sent5-surveys-flows-and-uncounted-lines). Pure. Every number comes out of an answer the site already
// downloads; the feeds themselves keep only the last 30 days of it.
import type { SeriesSpec } from "../store/pit.ts";
import type { DayValue } from "../sent4/rule.ts";

export const SENT5_ID = "2026-12-31-sent5-surveys-flows-and-uncounted-lines";
/** The entry's numbers on keeping. The options gauge reaches back as far as fund money since 2026-12-31-sent6-options-gauge-year-back. */
export const KEEP = Object.freeze({ backDays: 400, perRead: 60, changesDays: 10, years: 3, maxRows: 5000 });

const lag = (days: number, note: string) => ({ days, note });
export const FLOWS: SeriesSpec = { seriesId: "tftc:bitcoin-funds:net-usd-1d", source: "The Commoner Bitcoin ETF Tracker by TFTC (CC BY 4.0)", unit: "USD", frequency: "1d", description: "Money into US bitcoin funds less money out, all funds, by trading day", publicationLag: lag(1, "kept once the UTC day is over"), readerId: "sent5/etf-flows" };
export const dvolSpec = (coin: "BTC" | "ETH"): SeriesSpec => ({ seriesId: `deribit:${coin}:dvol-close-1d`, source: "Deribit", unit: "percent a year", frequency: "1d", description: `${coin} volatility index DVOL, the close of the UTC day`, publicationLag: lag(0, "known at the day's end, 00:00 UTC"), readerId: "sent5/deribit-vol" });
export const SURVEY: SeriesSpec = { seriesId: "nyfed:sce:stocks-up-1mo", source: "Survey of Consumer Expectations, Federal Reserve Bank of New York", unit: "percent", frequency: "1mo", description: "The mean chance households give that US stock prices will be higher in a year, by the month asked", publicationLag: lag(45, "given out in the month after"), readerId: "sent5/sce" };
export const KEPT: readonly SeriesSpec[] = [FLOWS, dvolSpec("BTC"), dvolSpec("ETH"), SURVEY];

const DAY = 86_400_000;
export const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Deribit's daily candles [ms, open, high, low, close] as [day, close], oldest first. */
export function dvolDays(json: unknown): DayValue[] {
  const data = (json as { result?: { data?: unknown } } | null)?.result?.data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((x): DayValue[] => (Array.isArray(x) && typeof x[0] === "number" && typeof x[4] === "number" && Number.isFinite(x[4]) && x[4] > 0 ? [[utcDay(x[0]), x[4]]] : [])).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** The days to write now: finished ones not kept yet, newest first and at most `perRead`; and the last few again, so a change is seen. */
export function daysDue(days: readonly DayValue[], kept: ReadonlySet<string>, now: number): DayValue[] {
  const today = utcDay(now), from = utcDay(now - KEEP.backDays * DAY), again = utcDay(now - KEEP.changesDays * DAY);
  const over = [...days].filter(([d]) => d < today && d >= from).sort((a, b) => (a[0] > b[0] ? -1 : 1));
  const missing = over.filter(([d]) => !kept.has(d)).slice(0, KEEP.perRead);
  return [...missing, ...over.filter(([d]) => kept.has(d) && d >= again)].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
