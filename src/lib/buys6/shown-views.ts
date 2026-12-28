// buys6: the stored views and answers as the pages draw them, each stock's code passed through shownCode (shown.ts).
// Applied on the way out of the store only: the stored views, the rows and every record keep the indicator rule's codes.
import { REASON_WORDS, type Reading, type SignalLite, type Verdict, type VerdictCode } from "../signals/asset-signal.ts";
import type { TodayView } from "../signals/today.server.ts";
import { screenerSymbol } from "../signals/wide-cells.ts";
import { ratingWords } from "../rating-words.ts";
import { marketUp, nearHigh, S1 } from "../buys1/strict.ts";
import { NOT_CHECKED, isMiss, missLine, shownNames, shownRankOf, shownReading, stockState, strictEvidence, strictNote, wordOf, type StockState, type StrictDays } from "./shown.ts";

/** The indicator rule's own code behind a stored reading (rows stored before stage 3 carry none). */
const codeOf = (reading: string, v: number | null | undefined): VerdictCode => (v != null ? v : reading === "buy" ? 1 : reading === "sell" ? -1 : reading === "watch" ? -3 : -6) as VerdictCode;

/** buys9: the session a word is for, only when it is not the day of the price it is drawn beside. */
const otherDay = (day: string | null, of: string | null): { wordDay?: string } => (day && day !== of ? { wordDay: day } : {});
const notBuyLine = (code: VerdictCode): string => (isMiss(code) ? missLine(code) : `Not a BUY: ${REASON_WORDS[code]}.`);

export type ShownLite = SignalLite & { wordDay?: string };
/** One stored row (Today's strip) as drawn. */
export function shownLite(x: SignalLite, days: StrictDays | null): ShownLite {
  const was = codeOf(x.r, x.v), w = wordOf({ symbol: x.s, day: x.day, code: was }, days), v = w.code!;
  if (v === was && v !== 1 && v !== 2) return x;
  if (v !== 2) return { ...x, r: shownReading(v), v, reason: REASON_WORDS[v], why: `${notBuyLine(v)} ${isMiss(v) ? x.why : ""}`.trim(), tested: false, ...otherDay(w.day, x.day) };
  return { ...x, r: "buy", v, reason: "strong", tested: false, ...otherDay(w.day, x.day) };
}

/** `all` carries a fourth value where a stock's word is for another session than the view's. */
export type ShownAll = Record<string, [Reading, number, VerdictCode?, string?]>;
export type ShownToday = Omit<TodayView, "all" | "top"> & { all: ShownAll; top: ShownLite[]; /** The one note under the list: the state of the session, the rule and its past. */ strictNote: string; /** e2e15: why the stock BUYs are what they are, in one sentence (stockState). */ stock: StockState | null };
/** The nightly view with the stocks' codes, counts and strongest list as drawn. Coins and futures are left as they are. */
export function shownToday(view: TodayView, days: StrictDays | null): ShownToday {
  const all: ShownAll = {};
  const counts = { ...view.counts, buy: 0 };
  for (const [s, [r, rank, code]] of Object.entries(view.all)) {
    const was = codeOf(r, code), w = wordOf({ symbol: s, day: view.day, code: was }, days), v = w.code!;
    const reading = v === was ? r : shownReading(v), on = otherDay(w.day, view.day).wordDay;
    all[s] = on ? [reading, shownRankOf(rank, v, was), v, on] : [reading, shownRankOf(rank, v, was), v];
    if (v === 2) counts.buy++;
    if (r !== reading) counts[reading] += reading === "buy" ? 0 : 1;
    if (r !== reading && r !== "buy") counts[r]--;
  }
  const top = view.top.map((x) => shownLite(x, days));
  // The view keeps only its 60 strongest; a stock the stricter rule names below them is added from the stored answer.
  const have = new Set(top.map((x) => x.s));
  const bySymbol = new Map(Object.keys(all).map((s) => [screenerSymbol(s), s]));
  for (const { symbol, name, close, day } of shownNames(days, view.day)) {
    const s = bySymbol.get(symbol);
    if (s && !have.has(s)) top.push({ s, n: name || s, r: "buy", score: 0, why: "A strong uptrend that meets the stricter rule.", rule: "", tested: false, note: "Not a proven edge", close, day, v: 2, reason: "strong" });
  }
  return { ...view, all, counts, top, strictNote: strictNote(days, view.day), stock: stockState(days, view.day) };
}

/**
 * buys9: what a stock's own page can already see of a close the store has not checked: its price, its 52-week high and
 * SPY, on the closes the page holds. A figure the page cannot work out is left to the stored check.
 */
export function ownMiss(closes: readonly number[], spy: readonly number[]): VerdictCode | null {
  if (marketUp(spy) === false) return -11;
  if (closes.length && closes[closes.length - 1] < S1.close) return -13;
  return nearHigh(closes) === false ? -20 : null;
}

export type ShownVerdict = Verdict & { wordDay?: string };
/** A stock's Signal card verdict as drawn, on the session its closes end at. */
export function shownVerdict(v: Verdict, x: { symbol: string; day: string | null; kind?: string | null; closes?: readonly number[]; spy?: readonly number[] }, days: StrictDays | null | undefined): ShownVerdict {
  let { code, day } = wordOf({ symbol: x.symbol, day: x.day, code: v.code, kind: x.kind }, days);
  // The word is still the session before's: it does not outlive a close that already fails.
  if (code === 2 && day && x.day && day < x.day) {
    const own = ownMiss(x.closes ?? [], x.spy ?? []);
    if (own != null) [code, day] = [own, x.day];
  }
  if (code == null || code === v.code) return { ...v, ...otherDay(day, x.day) };
  if (code === 2) return { ...v, buy: true, word: "BUY", strength: "strong", code, reason: "", reading: "buy", ...otherDay(day, x.day) };
  return { ...v, buy: false, word: "NOT A BUY", strength: null, code, reason: REASON_WORDS[code], reading: shownReading(code), ...otherDay(day, x.day) };
}

/** The kept sessions cut to one symbol: what a stock's own page is sent. */
export function strictForSymbol(days: StrictDays, symbol: string): StrictDays {
  const s = screenerSymbol(symbol);
  return days.map((d) => ({ ...d, names: d.names.filter((x) => x[0] === s), missed: s in d.missed ? { [s]: d.missed[s] } : {}, other: d.other.filter((x) => x === s), ...(d.gone ? { gone: s in d.gone ? { [s]: d.gone[s] } : {} } : {}) }));
}

/** The Screener's BUY inputs a list draws: the shown stock BUYs only, each strong. The record writers read the inputs whole. */
export const shownBuysOf = <T extends { symbol: string; day: string; verdict: number | null }>(inputs: readonly T[], days: StrictDays): Array<T & { verdict: number; wordDay?: string }> =>
  inputs.flatMap((x) => {
    // 0: a row asked for by name whose reading is not in yet (readOppInputs).
    const w = wordOf({ symbol: x.symbol, day: x.day, code: (x.verdict || null) as VerdictCode | null }, days);
    return w.code === 2 ? [{ ...x, verdict: 2, ...otherDay(w.day, x.day) }] : [];
  });

/** An Undervalued row's BUY word: the same shown code as every page. `card`: the stored Signal code on the list's session. */
export type ShownWord = { buy: boolean; reason: string; line: string; wordDay?: string };
export function shownWordOf(x: { symbol: string; day: string | null; card: number | null | undefined }, days: StrictDays | null): ShownWord {
  // The list's stocks the nightly scan leaves out carry no Signal code of their own; the stored answer covers them.
  const { code, day } = wordOf({ symbol: x.symbol, day: x.day, code: (x.card ?? null) as VerdictCode | null }, days), on = otherDay(day, x.day);
  if (code === 2) return { buy: true, reason: "meets the stricter rule", line: strictEvidence(ratingWords("stocks-indicator", "buy").phrase), ...on };
  const checked = !!days?.some((d) => d.day === x.day && !d.open);
  const reason = code == null ? (checked ? "the uptrend rule does not read up" : REASON_WORDS[NOT_CHECKED]) : REASON_WORDS[code] ?? "the uptrend rule does not read up";
  return { buy: false, reason, line: `Not a BUY: ${reason}.`, ...on };
}

type RowLike = { symbol: string; day: string | null; kind?: string | null; verdict: number | null; reading?: string | null; rank?: number | null };
/** A Screener row as drawn: its code, reading and rank, and the session the word is for when it is not the row's. */
export function shownRow<T extends RowLike>(r: T, days: StrictDays | null): T & { wordDay?: string } {
  const was = r.verdict as VerdictCode | null, { code: v, day } = wordOf({ symbol: r.symbol, day: r.day, code: was, kind: r.kind ?? "stock" }, days), on = otherDay(day, r.day);
  if (v == null || v === was) return on.wordDay ? { ...r, ...on } : r;
  return { ...r, verdict: v, ...(r.reading !== undefined ? { reading: shownReading(v) } : {}), ...(r.rank !== undefined ? { rank: shownRankOf(r.rank ?? 0, v, was) } : {}), ...on };
}
