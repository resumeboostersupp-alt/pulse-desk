// sent4: fear and traders' positions, one line a market (register 2026-12-31-sent4-fear-and-positions-by-market).
// Pure: what each line says, from the stored readings handed in. A description. It feeds no buy, lean or score.
import { sent4Count } from "./count-results.ts";
import { sent5Count } from "../sent5/count-results.ts";
import { moreHow, moreSaid } from "../sent5/words.ts";
import { dayMs, fiveDaySums, monthEnd, moveBefore, placeOf, RULE, stepOf, weekMeans, type DayValue, type Kind, type Step } from "./rule.ts";

export type Market = {
  id: string; name: string; kind: Kind;
  /** Where the reading is: a futures contract's code in the CFTC's report, or the coin. Fear has one source. */
  code: string; report?: "money" | "goods";
  /** Whose price gives the move before: a listed fund's symbol, or a stored series (turned over for the yen). */
  fund?: string; series?: string; over?: true;
  /** What the price is of, in the sentence on the move. */
  priceOf: string;
  /** The other side of another trade is often the reason for these positions. */
  paired?: true; count?: string;
};
export const MARKETS: readonly Market[] = [
  { id: "stocks", name: "US stocks", kind: "fear", code: "^VIX", fund: "SPY", priceOf: "US stocks", count: "stocks" },
  { id: "stocks-funds", name: "S&P 500 futures", kind: "positions", code: "13874A", report: "money", fund: "SPY", priceOf: "US stocks", paired: true },
  { id: "bonds", name: "10-year US government bond futures", kind: "positions", code: "043602", report: "money", fund: "IEF", priceOf: "These bonds", paired: true },
  { id: "dollar", name: "the US dollar", kind: "positions", code: "098662", report: "money", series: "yahoo:EURUSD=X:close-1d", over: true, priceOf: "Against the euro, the dollar" }, // not a dollar fund: its plain price falls on the day it pays out
  { id: "euro", name: "the euro", kind: "positions", code: "099741", report: "money", series: "yahoo:EURUSD=X:close-1d", priceOf: "The euro", count: "euro" },
  { id: "yen", name: "the Japanese yen", kind: "positions", code: "097741", report: "money", series: "yahoo:JPY=X:close-1d", over: true, priceOf: "The yen", count: "yen" },
  { id: "pound", name: "the British pound", kind: "positions", code: "096742", report: "money", series: "yahoo:GBPUSD=X:close-1d", priceOf: "The pound", count: "pound" },
  { id: "gold", name: "gold", kind: "positions", code: "088691", report: "goods", fund: "GLD", priceOf: "Gold", count: "gold" },
  { id: "silver", name: "silver", kind: "positions", code: "084691", report: "goods", fund: "SLV", priceOf: "Silver", count: "silver" },
  { id: "copper", name: "copper", kind: "positions", code: "085692", report: "goods", fund: "CPER", priceOf: "Copper", count: "copper" },
  { id: "oil", name: "oil", kind: "positions", code: "067651", report: "goods", fund: "USO", priceOf: "Oil", count: "oil" },
  { id: "gas", name: "natural gas", kind: "positions", code: "023651", report: "goods", fund: "UNG", priceOf: "Natural gas", count: "gas" },
  { id: "corn", name: "corn", kind: "positions", code: "002602", report: "goods", fund: "CORN", priceOf: "Corn", count: "corn" },
  { id: "wheat", name: "wheat", kind: "positions", code: "001602", report: "goods", fund: "WEAT", priceOf: "Wheat", count: "wheat" },
  { id: "soybeans", name: "soybeans", kind: "positions", code: "005602", report: "goods", fund: "SOYB", priceOf: "Soybeans", count: "soybeans" },
  { id: "bitcoin", name: "Bitcoin", kind: "funding", code: "BTC", series: "yahoo:BTC-USD:close-1d", priceOf: "Bitcoin", count: "bitcoin" },
  { id: "bitcoin-funds", name: "Bitcoin futures", kind: "positions", code: "133741", report: "money", series: "yahoo:BTC-USD:close-1d", priceOf: "Bitcoin", paired: true },
  { id: "ether", name: "Ether", kind: "funding", code: "ETH", series: "yahoo:ETH-USD:close-1d", priceOf: "Ether", count: "ether" },
  { id: "ether-funds", name: "Ether futures", kind: "positions", code: "146021", report: "money", series: "yahoo:ETH-USD:close-1d", priceOf: "Ether", paired: true },
];

/** A futures market's newest week as the site's kept copy of the CFTC report holds it. */
export type Held = { date: string; net: number; place: number | null; weeks: number };
/** `value` (sent5): the reading itself, where the line names it. `firstRead`: the day the site first read a survey's month. */
export type Reading = { date: string; place: number | null; net: number | null; value?: number; firstRead?: string | null };

const nyDayAndMinute = (now: number): { day: string; minute: number } => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
};
/** The newest finished day of a daily series and its place; the running New York day is left out until 16:30. */
export function fearReading(closes: readonly DayValue[], now: number): Reading | null {
  const ny = nyDayAndMinute(now), xs = closes.filter(([d]) => d < ny.day || (d === ny.day && ny.minute >= 16 * 60 + 30)), last = xs.at(-1);
  if (!last) return null;
  const { window, min } = RULE.fear;
  return { date: last[0], place: placeOf(xs.slice(0, -1).slice(-window).map((x) => x[1]), last[1], min), net: null };
}
export function fundingReading(days: readonly DayValue[]): Reading | null {
  const xs = weekMeans(days), last = xs.at(-1);
  if (!last) return null;
  const { window, min } = RULE.funding, from = dayMs(last[0]) - window * 86_400_000;
  return { date: last[0], place: placeOf(xs.slice(0, -1).filter((x) => dayMs(x[0]) >= from).map((x) => x[1]), last[1], min), net: null };
}
/** The survey's newest month against the ten years before it. `months` are [YYYY-MM, value], oldest first. */
export function surveyReading(months: readonly DayValue[], firstRead: string | null): Reading | null {
  const last = months.at(-1);
  if (!last) return null;
  const { window, min } = RULE.survey;
  return { date: monthEnd(last[0]), place: placeOf(months.slice(0, -1).slice(-window).map((x) => x[1]), last[1], min), net: null, value: last[1], firstRead };
}
/** The newest of a daily figure against those of the year before. */
function yearReading(xs: readonly DayValue[], { window, min }: { window: number; min: number }): Reading | null {
  const last = xs.at(-1);
  if (!last) return null;
  const from = dayMs(last[0]) - window * 86_400_000;
  return { date: last[0], place: placeOf(xs.slice(0, -1).filter((x) => dayMs(x[0]) >= from).map((x) => x[1]), last[1], min), net: null, value: last[1] };
}
export const flowReading = (days: readonly DayValue[]): Reading | null => yearReading(fiveDaySums(days), RULE.flows);
export const swingReading = (days: readonly DayValue[]): Reading | null => yearReading(weekMeans(days), RULE.swing);
export const positionReading = (h: Held | undefined): Reading | null =>
  h ? { date: h.date, place: h.weeks - 1 >= RULE.positions.min ? h.place : null, net: h.net } : null;

export type Line = {
  id: string; kind: Kind; name: string; step: Step | null;
  /** The sentence of the market, or why there is none. */
  said: string;
  /** How unusual, what it is from, and the price before it. Empty without a reading. */
  how: string; before: string;
  /** The first sentence of `before`: the price move alone (sent8). */
  moved: string;
  date: string | null; age: string | null; place: number | null; move: number | null;
};
const DAY_SAID = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const MONTH_SAID = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
/** Whole days from a reading's day to today in New York. */
export const daysOld = (d: string, now: number): number => Math.round((dayMs(nyDayAndMinute(now).day) - dayMs(d)) / 86_400_000);
export const daySaid = (d: string): string => DAY_SAID.format(new Date(dayMs(d)));
const ago = (n: number) => (n <= 0 ? "today" : n === 1 ? "1 day ago" : `${n} days ago`);

export function shareSaid(m: Market): string {
  const share = [...sent4Count.rows, ...sent5Count.rows].find((r) => r.market === (m.count ?? m.id))?.share;
  if (share == null) return "We have not yet counted how much of this reading is only the price move.";
  const much = share >= 50 ? "mostly" : share >= 25 ? "partly" : "only a little";
  return `Readings like this are ${much} about the price itself: in past years, earlier price moves went with about ${Math.round(share)} in 100 of the ups and downs of such readings.`;
}
function sentence(m: Market, s: Step): string {
  if (m.kind === "fear") return s === "usual" ? "Traders are about as nervous as usual about US stocks." : `Traders are ${s === "more" ? "more nervous" : "calmer"} than usual about US stocks.`;
  if (m.kind === "funding") return s === "usual" ? `Traders pay about as much as usual to bet that ${m.name} will rise.` : `Traders pay ${s} than usual to bet that ${m.name} will rise.`;
  if (m.paired) return s === "usual" ? `Big funds hold about as many ${m.name} as usual.` : `Big funds hold ${s === "more" ? "more" : "fewer"} ${m.name} than usual.`;
  return s === "usual" ? `Big funds are about as hopeful as usual about ${m.name}.` : `Big funds are ${s} hopeful than usual about ${m.name}.`;
}
/** "Higher than on 94 of every 100 days": a place in words, never 0 or 100. */
function howSaid(m: Market, place: number, net: number | null, value?: number): string {
  const step = stepOf(place), unit = m.kind === "positions" || m.kind === "survey" ? "in" : "on", spell = m.kind === "positions" ? "weeks" : m.kind === "survey" ? "months" : "days";
  const n = Math.min(99, Math.max(1, Math.round(place * 100))), low = n < 50, k = low ? 100 - n : n;
  const than = `${low ? "lower" : "higher"} than ${unit} ${k} of 100 ${spell}`;
  if (value != null) return moreHow(m, than, value, low, k);
  if (m.kind === "fear") return `What traders pay to insure against a fall was ${than} of the past three years.`;
  if (m.kind === "funding") return `What they paid over the last 7 days was ${than} of the past year.`;
  const side = net == null || net === 0 ? "" : ` ${(step === "more" && net < 0) || (step === "less" && net > 0) ? "That is against their own past: they still" : "They"} hold more bets on a ${net > 0 ? "rise" : "fall"} than on a ${net > 0 ? "fall" : "rise"}.`;
  return `Their bets on a rise, set against their bets on a fall, stood ${than} of the past three years.${side}${m.paired ? " Futures are contracts on a later price. Funds often hold these against something else they own, so this says little about what they expect." : ""}`;
}
export function lineOf(m: Market, r: Reading | null, closes: readonly DayValue[], now: number): Line {
  const none = (why: string, date: string | null = null): Line => ({ id: m.id, kind: m.kind, name: m.name, step: null, said: `${m.name[0]!.toUpperCase()}${m.name.slice(1)}: ${why}`, how: "", before: "", moved: "", date, age: null, place: null, move: null });
  if (!r) return none("no reading, because nothing is stored.");
  const old = daysOld(r.date, now), month = m.kind === "survey" ? MONTH_SAID.format(new Date(dayMs(r.date))) : null;
  // A survey's age limit runs from the first day of the month it was asked in.
  if (old + (month ? Number(r.date.slice(8)) - 1 : 0) > RULE[m.kind].maxAgeDays) return none(`no reading. The last one is from ${month ?? daySaid(r.date)}, which is too old.`, r.date);
  if (r.place == null) return none("no reading. We do not hold enough past to say what is usual.", r.date);
  const step = stepOf(r.place), move = moveBefore(m.over ? closes.map(([d, c]) => [d, 1 / c] as const) : closes, r.date);
  const pct = move == null ? null : Math.abs(move * 100).toFixed(1);
  const span = month ? `the four weeks to the end of ${month}` : "the four weeks before";
  const before = pct == null ? "We have no price for the four weeks before."
    : pct === "0.0" ? `${m.priceOf}: no change in price in ${span}.`
    : `${m.priceOf} ${move! > 0 ? "rose" : "fell"} ${pct}% in ${span}.`;
  return { id: m.id, kind: m.kind, name: m.name, step, said: r.value != null ? moreSaid(m, step, r.value) : sentence(m, step), how: howSaid(m, r.place, r.net, r.value), before: `${before} ${shareSaid(m)}`, moved: before, date: r.date, age: month ? `Asked in ${month}, which ended ${ago(old)}${r.firstRead ? `. We first saw the answers on ${daySaid(r.firstRead)}` : ""}` : `${m.kind === "positions" ? "Counted" : "From"} ${daySaid(r.date)}, ${ago(old)}`, place: r.place, move };
}

export const TITLE = "Fear and big traders' bets, market by market";
export const NO_SIGNAL = "This is not a reason to buy or sell. In our tests on past prices, readings like these did not tell us what comes next: fear gauges passed 1 test of 36, about as many as luck alone gives, and tests of futures positions and of what coin traders pay gave nothing we could use.";
export const NOT_HELD = "No reading for parts of the US stock market (such as banks or energy), and no fear gauge for any market but US stocks: we do not store one. Money going into bitcoin funds and the fear gauge of coins are stored for 30 days only, too short to say what is usual.";
export const RULE_SAID = "\"More\" or \"less\" than usual means higher or lower than at least 9 of every 10 earlier readings. We set that mark before we looked.";
export const MOVE_SAID = "The four weeks before end on the day of the reading; nothing after it is used.";
export const CREDIT = "Big funds' futures: US Commodity Futures Trading Commission, weekly reports, usually counted on a Tuesday and out on Friday. Fear in US stocks: the Cboe Volatility Index (VIX), through Yahoo Finance. What coin traders pay: Deribit, an exchange for coin futures. For bonds, the dollar index, metals, energy and crops we use the price of a fund that follows them.";
