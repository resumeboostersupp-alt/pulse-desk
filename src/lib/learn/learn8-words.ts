// learn8 in plain words, for Sources > Research, the Best buys note and the test ledger. Read from the results files of
// scripts/learn8.mjs only (learn8-arms.ts); no figure is typed here. The wording rule was fixed in the register entry
// before the run: a gain that does not hold is said to have leaned on how tied names were ordered.
import { IDS8 } from "./learn8-ids.ts";
import type { Learn5Line } from "./learn5-words.ts";
import { sureWords } from "../buys13/sure.ts";
import { cardTraded, FORMULA_TRADED, laggardTraded, LISTS_DIFFER } from "../tests3/round3c.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;
const num = (x: number | null | undefined, d = 1) => (x == null ? "–" : Number(x.toFixed(d)) === 0 ? (0).toFixed(d) : x.toFixed(d));
const pc = (x: number | null | undefined, d = 2) => (x == null ? "–" : `${num(x * 100, d)}%`);
const NOT_YET = "Written down in advance; not yet run.";

const at = (t: Any, h: number): Any | undefined => (t.horizons as Any[]).find((x) => x.h === h);

/** One sentence for the Best buys view; empty before the run. */
export function tiesNote(t: Any | null): string {
  const c = t ? at(t, 20) : null;
  if (!c) return "";
  const figure = `${pc(c.mean)} over 20 sessions against SPY after costs (t ${num(c.t)})`;
  if (c.verdict === "holds") return `Many stocks share one model chance; with those treated as level its gain on the same past dates is ${figure}, against ${pc(c.listOrder.mean)} in the order of the stock list${t!.leanedOnOrder ? ", so part of the first figure leaned on list order" : ""}. ${FORMULA_TRADED}`;
  return `That past gain leaned on how stocks with the same model chance were ordered: with them treated as level it is ${figure}, which does not clear the bar.`;
}

export function tiesSaid(t: Any | null): string {
  if (!t) return NOT_YET;
  const parts = (t.horizons as Any[]).map((c) => `${c.h} sessions: ${pc(c.mean)} against SPY after costs with ties level (t ${num(c.t)}), ${pc(c.listOrder.mean)} in list order (t ${num(c.listOrder.t)}); all BUYs in the pool ${pc(c.poolMean)}; ${pc(c.shuffles.atOrAboveListOrder, 1)} of 2,000 shuffled tie orders did as well as the list order, and ${pc(c.randomTen.atOrAboveFair, 1)} of 2,000 random top tens did as well as the fair one: ${c.verdict}`);
  return `The scored run ranked stocks that share one model chance by their place in the stock list; on an average date ${pc(t.ties.atCommonestChance, 0)} of the pool shared its commonest chance. On the same ${t.report.dates} dates (${t.report.from} to ${t.report.to}): ${parts.join("; ")}. These dates had been judged before, so this checks the first result and is no new evidence. ${FORMULA_TRADED} The scored entry and the live record are unchanged.`;
}

const EDGE_NAMES: Record<string, string> = { SPLIT: "Buying after a stock split", LATE: "Avoiding companies late with earnings", OFFERING: "Avoiding companies that file to sell shares", ACTIVIST: "Buying after an activist takes a stake", "BOND-END": "Long Treasury bonds over the last 4 sessions of a month", REBALANCE: "Stocks against bonds over the last 4 sessions of a month" };

export function edgesSaid(e: Any | null): string {
  if (!e) return NOT_YET;
  const parts = (e.cells as Any[]).map((c) => `${EDGE_NAMES[c.id] ?? c.id}: ${pc(c.holdout.mean)} a trade after costs in the later years (t ${num(c.holdout.t)}, ${c.holdout.n} ${c.unit}s); ${c.verdict} (${c.why})`);
  return `Six ideas, one correction over all six, today's listings only. ${parts.join(". ")}. ${e.survived.length ? "An idea that survived is now tested forward; it is not an edge until that passes." : "None survived, so nothing was added to any list."}`;
}

export function basesSaid(b: Any | null): string {
  if (!b) return NOT_YET;
  const show = (b.ratings as Any[]).filter((x) => (x.h === 20 || (x.h === 120 && x.rating === "likely laggard")) && x.n > 0 && !/ any /.test(x.rating));
  return `At 20 sessions, how often each rating's stocks went its way, then how often any stock read on the same dates did: ${show.map((x) => `${x.rating.replace(/^model /, "stock model ")}${x.h === 120 ? " over 120 sessions" : ""} ${pc(x.hit, 1)} against ${pc(x.base, 1)} (${sureWords(x.gapT)}; n=${Number(x.n).toLocaleString("en-US")}, ${x.from.slice(0, 7)} to ${x.to.slice(0, 7)})`).join("; ")}. Computed ${b.computedOn}. Described only: it changes no rating and no verdict. The Signal card's ${["BUY", "STRONG BUY", "SELL"].map((w) => `${w} ${cardTraded(`Signal card ${w}`)?.replace("run again on today's longer list, at prices as they really traded: ", "") ?? "not run again"}`).join("; ")}, on prices as they really traded. ${LISTS_DIFFER} ${laggardTraded()}`;
}

export function learn8Lines(t: Any | null, b: Any | null, e: Any | null): Learn5Line[] {
  const c = t ? at(t, 20) : null, c60 = t ? at(t, 60) : null;
  return [
    { id: IDS8.edges, title: "A search for an edge usable now: six ideas not tried here before", verdict: !e ? "not yet run" : e.survived.length ? `${e.survived.length} of 6 survived the past data; not proven` : "none of the six survived", said: edgesSaid(e) },
    { id: IDS8.ties, title: "The best-buy formula with tied stocks treated as level", verdict: !c ? "not yet run" : `${c.verdict} at 20 sessions${c60 ? `, ${c60.verdict} at 60` : ""}; tested forward, not proven`, said: tiesSaid(t) },
    { id: IDS8.bases, title: "Each rating beside what any stock did", verdict: b ? "described only, changes no verdict" : "not yet run", said: basesSaid(b) },
  ];
}

/**
 * ratings3: the Signal card's indicator rule on past dates, beside any stock on the same dates (learn8's base rates),
 * for the reading the card shows. The card said "not tested yet" with nothing more, while learn8 had measured its BUYs
 * and SELLs within a point of any stock. Null when the run has no figure for that reading.
 */
export function cardHistoryLine(b: Any | null, reading: "buy" | "strong" | "sell", h = 20): string | null {
  const name = reading === "sell" ? "Signal card SELL" : reading === "strong" ? "Signal card STRONG BUY" : "Signal card BUY";
  const x = ((b?.ratings ?? []) as Any[]).find((r) => r.rating === name && r.h === h);
  if (!x || !(x.n > 0) || x.hit == null || x.base == null) return null;
  const what = reading === "sell" ? `its SELLs trailed SPY by more than costs over ${h} sessions` : `its ${reading === "strong" ? "strong BUYs" : "BUYs"} beat SPY after costs over ${h} sessions`;
  // The run's own t of the date-by-date gap decides the words; no threshold of this file's own.
  const clear = x.gapT != null && Math.abs(x.gapT) >= 2;
  const verdict = !clear ? "no clear difference, so no edge is shown" : x.hit > x.base ? "a clear gap on past dates, described only and not a verdict" : "worse than any stock";
  return `On past dates (${String(x.from).slice(0, 7)} to ${String(x.to).slice(0, 7)}, ${Number(x.n).toLocaleString("en-US")} cases, today's listings only) ${what} ${pc(x.hit, 1)} of the time; any stock on the same dates ${pc(x.base, 1)}: ${verdict} (${cardTraded(name, h) ?? "not run again"}; ${IDS8.bases}).`;
}

/** audit29: whether the card shows that line. A stock's BUY is the stricter rule's, whose own past the card already states. */
export const cardHistoryShown = (x: { reading: string; older?: boolean }): boolean => x.reading === "sell" || (x.reading === "buy" && x.older === true);

/** The same, short, for the Screener's note on its BUY column: "on past dates ... its BUYs beat SPY ... 41.2% of the time, any stock 40.7%". */
export function ruleHistoryShort(b: Any | null, h = 20): string | null {
  const x = ((b?.ratings ?? []) as Any[]).find((r) => r.rating === "Signal card BUY" && r.h === h);
  if (!x || !(x.n > 0) || x.hit == null || x.base == null) return null;
  const clear = x.gapT != null && Math.abs(x.gapT) >= 2;
  return `on past dates (${String(x.from).slice(0, 7)} to ${String(x.to).slice(0, 7)}, today's listings) its BUYs beat SPY after costs over ${h} sessions ${pc(x.hit, 1)} of the time, any stock ${pc(x.base, 1)}${clear ? "" : ": no edge shown"} (${cardTraded("Signal card BUY", h) ?? "not run again"})`;
}
