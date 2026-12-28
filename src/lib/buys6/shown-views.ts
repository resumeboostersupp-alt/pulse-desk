// buys6: the stored views and answers as the pages draw them, each stock's code passed through shownCode (shown.ts).
// Applied on the way out of the store only: the stored views, the rows and every record keep the indicator rule's codes.
import { REASON_WORDS, type SignalLite, type Verdict, type VerdictCode } from "../signals/asset-signal.ts";
import type { TodayView } from "../signals/today.server.ts";
import { screenerSymbol } from "../signals/wide-cells.ts";
import { ratingWords } from "../rating-words.ts";
import { NOT_CHECKED, isMiss, missLine, shownCode, shownRankOf, shownReading, strictEvidence, strictNote, strictOn, type StrictDays } from "./shown.ts";

/** The indicator rule's own code behind a stored reading (rows stored before stage 3 carry none). */
const codeOf = (reading: string, v: number | null | undefined): VerdictCode => (v != null ? v : reading === "buy" ? 1 : reading === "sell" ? -1 : reading === "watch" ? -3 : -6) as VerdictCode;

/** One stored row (Today's strip) as drawn. */
export function shownLite(x: SignalLite, days: StrictDays | null): SignalLite {
  const was = codeOf(x.r, x.v), v = shownCode({ symbol: x.s, day: x.day, code: was }, days);
  if (v === was && v !== 1 && v !== 2) return x;
  if (isMiss(v)) return { ...x, r: shownReading(x.r, v), v, reason: REASON_WORDS[v], why: `${missLine(v)} ${x.why}`.trim(), tested: false };
  return { ...x, r: "buy", v, reason: "strong", tested: false };
}

export type ShownToday = TodayView & { /** The one note under the list: the state of the session, the rule and its past. */ strictNote: string };
/** The nightly view with the stocks' codes, counts and strongest list as drawn. Coins and futures are left as they are. */
export function shownToday(view: TodayView, days: StrictDays | null): ShownToday {
  const all: TodayView["all"] = {};
  const counts = { ...view.counts, buy: 0 };
  for (const [s, [r, rank, code]] of Object.entries(view.all)) {
    const was = codeOf(r, code), v = shownCode({ symbol: s, day: view.day, code: was }, days);
    const reading = shownReading(r, v);
    all[s] = [reading, shownRankOf(rank, v, was), v];
    if (v === 2) counts.buy++;
    if (r !== reading) counts[reading] += reading === "buy" ? 0 : 1;
    if (r !== reading && r !== "buy") counts[r]--;
  }
  const top = view.top.map((x) => shownLite(x, days));
  // The view keeps only its 60 strongest; a stock the stricter rule names below them is added from the stored answer.
  const have = new Set(top.map((x) => x.s));
  const bySymbol = new Map(Object.keys(all).map((s) => [screenerSymbol(s), s]));
  for (const [sym, name, close] of strictOn(days, view.day)?.names ?? []) {
    const s = bySymbol.get(sym);
    if (s && !have.has(s)) top.push({ s, n: name || s, r: "buy", score: 0, why: "A strong uptrend that meets the stricter rule.", rule: "", tested: false, note: "Not a proven edge", close, day: view.day, v: 2, reason: "strong" });
  }
  return { ...view, all, counts, top, strictNote: strictNote(days, view.day) };
}

/** A stock's Signal card verdict as drawn, on the session its closes end at. */
export function shownVerdict(v: Verdict, x: { symbol: string; day: string | null; kind?: string | null }, days: StrictDays | null | undefined): Verdict {
  const code = shownCode({ symbol: x.symbol, day: x.day, code: v.code, kind: x.kind }, days);
  if (code === v.code) return v;
  if (code === 2) return { ...v, buy: true, word: "BUY", strength: "strong", code, reason: "", reading: "buy" };
  return { ...v, buy: false, word: "NOT A BUY", strength: null, code, reason: REASON_WORDS[code], reading: shownReading(v.reading, code) };
}

/** The kept sessions cut to one symbol: what a stock's own page is sent. */
export function strictForSymbol(days: StrictDays, symbol: string): StrictDays {
  const s = screenerSymbol(symbol);
  return days.map((d) => ({ ...d, names: d.names.filter((x) => x[0] === s), missed: s in d.missed ? { [s]: d.missed[s] } : {}, other: d.other.filter((x) => x === s) }));
}

/** The Screener's BUY inputs a list draws: the shown stock BUYs only, each strong. The record writers read the inputs whole. */
export const shownBuysOf = <T extends { symbol: string; day: string; verdict: number }>(inputs: readonly T[], days: StrictDays): T[] =>
  inputs.filter((x) => shownCode({ symbol: x.symbol, day: x.day, code: x.verdict as VerdictCode }, days) === 2).map((x) => ({ ...x, verdict: 2 }));

/** An Undervalued row's BUY word: the same shown code as every page. `card`: the stored Signal code on the list's session. */
export type ShownWord = { buy: boolean; reason: string; line: string };
export function shownWordOf(x: { symbol: string; day: string | null; card: number | null | undefined }, days: StrictDays | null): ShownWord {
  const s = screenerSymbol(x.symbol), d = strictOn(days, x.day);
  // The list's stocks the nightly scan leaves out carry no Signal code of their own; the stored answer covers them.
  const code = shownCode({ symbol: x.symbol, day: x.day, code: (x.card ?? (d && s in d.missed ? 1 : -6)) as VerdictCode }, days);
  if (code === 2) return { buy: true, reason: "meets the stricter rule", line: strictEvidence(ratingWords("stocks-indicator", "buy").phrase) };
  if (isMiss(code)) return { buy: false, reason: REASON_WORDS[code], line: missLine(code) };
  const why = x.card == null ? (d ? "the uptrend rule does not read up" : REASON_WORDS[NOT_CHECKED]) : REASON_WORDS[code] ?? "the uptrend rule does not read up";
  return { buy: false, reason: why, line: `Not a BUY: ${why}.` };
}

type RowLike = { symbol: string; day: string | null; kind?: string | null; verdict: number | null; reading?: string | null; rank?: number | null };
/** A Screener row as drawn: its code, reading and rank. */
export function shownRow<T extends RowLike>(r: T, days: StrictDays | null): T {
  if (r.verdict == null) return r;
  const was = r.verdict as VerdictCode, v = shownCode({ symbol: r.symbol, day: r.day, code: was, kind: r.kind ?? "stock" }, days);
  if (v === was) return r;
  return { ...r, verdict: v, ...(r.reading !== undefined ? { reading: r.reading == null ? null : shownReading(r.reading as SignalLite["r"], v) } : {}), ...(r.rank !== undefined ? { rank: r.rank == null ? null : shownRankOf(r.rank, v, was) } : {}) };
}
