// sig22 part c (2026-12-30): what a coin, commodity or currency page says about the test of its own BUY reading. Those
// pages said "Rule not tested yet · judged by 2027-06-30", which was the stocks' entry and its date: that entry records
// coins and futures without judging them and never read a currency pair. The rule has since been tested on past prices in
// each of the three markets. Words only: the reading, its label and every verdict code stay as they are, and stocks,
// funds and their entry are not touched. Every figure is read from shown-figures.ts (generated from the stored results).
import { SAME_CONTRACT } from "../signals/same-contract.ts";
import type { MarketKind, RuleRecord } from "../signals/asset-signal.ts";
import type { Market } from "./pages-rule.ts";
import { shownFigures } from "./shown-figures.ts";

/** What the pages print in place of "not tested yet". */
export type PastWords = {
  /** Whether this very market was in the test. */
  inTest: boolean;
  /** The small tag beside a LEANS UP badge: a phone's page header is one line, so it is kept near the length of "Untested". */
  tag: string;
  /** One line: under the verdict, on Today and in list hovers. */
  short: string;
  /** Ends the reading's sentence. */
  sentence: string;
  /** The whole record line. */
  line: string;
};

const MONTHS = "January February March April May June July August September October November December".split(" ");
const month = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
/** Growth a year with its sign, one decimal ("+5.1%", "−0.2%", "0.0%"). */
export const aYear = (x: number): string => {
  const v = (Math.abs(x) * 100).toFixed(1);
  return `${Number(v) === 0 ? "" : x < 0 ? "−" : "+"}${v}%`;
};
const WHAT: Record<Market, string> = { coins: "coins", commodities: "commodities", currencies: "currency pairs" };
const LEFT_OUT: Record<Market, string> = {
  coins: "Coins that died are missing, so holding looks better here than it was.",
  commodities: "",
  currencies: "Overnight interest is left out, for the pairs and for cash.",
};
/** sig23's own record of these pages; it is not switched on yet, so only "will start". */
export const DAILY_RECORD = "A daily record of what these pages read will start separately.";
export const FUTURES_TEST = "Futures were tested on commodities only.";

const pageId = (id: string) => {
  const s = id.trim().toUpperCase();
  // A micro or mini contract has the same price as its full-size one, and carries its reading (same-contract.ts).
  return SAME_CONTRACT[s] ?? s.replace(/=X$/, "");
};

/** The tested market a page belongs to, or null: a stock, a fund, a world stock index. */
export function testedMarketOf(kind: MarketKind, id: string): Market | null {
  if (kind === "crypto") return "coins";
  if (kind === "fx") return "currencies";
  return kind === "futures" && /=F$/i.test(id.trim()) ? "commodities" : null;
}

function wordsFor(m: Market, inTest: boolean): PastWords {
  const f = shownFigures[m], g = f.grows, n = f.names.length;
  const made = `following its buy reading ${aYear(g.follow)} a year, holding ${aYear(g.hold)}, cash ${aYear(g.cash)}`;
  const span = `${f.from.slice(0, 4)}–${f.to.slice(0, 4)}`;
  if (!inTest)
    return {
      inTest,
      tag: "Not in test",
      short: `This market was not in our test. On the ${n} ${WHAT[m]} tested, the rule ${f.verdict}`,
      sentence: `This market was not in our test of the rule; on the ${n} ${WHAT[m]} tested, it ${f.verdict}.`,
      line: [`This market was not in our test. The rule ${f.verdict} on past prices of ${n} ${WHAT[m]}, ${month(f.from)} to ${month(f.to)}, after costs: ${made}.`, LEFT_OUT[m], m === "commodities" ? FUTURES_TEST : "", DAILY_RECORD].filter(Boolean).join(" "),
    };
  return {
    inTest,
    tag: `${f.verdict.charAt(0).toUpperCase()}${f.verdict.slice(1)}`,
    short: `Tested on past prices: ${f.verdict} (${n} ${WHAT[m]}, ${span}, after costs: ${made})`,
    sentence: `Its buy reading was tested on past prices and ${f.verdict}.`,
    line: [`Tested on past prices: ${f.verdict}. ${n} ${WHAT[m]}, ${month(f.from)} to ${month(f.to)}, after costs: ${made}.`, f.lateVsCash < 0 && g.follow > g.cash ? `Since ${month(f.cut)} it was behind cash.` : "", LEFT_OUT[m], DAILY_RECORD].filter(Boolean).join(" "),
  };
}

const NOT_ON_THIS: PastWords = { inTest: false, tag: "Not in test", short: "No test of this rule on this kind of market", sentence: "This rule has not been tested on this kind of market.", line: "No test of this rule on this kind of market." };

/** The words for one market, or null for a stock or a fund (whose own entry and words stay). */
export function pastWords(kind: MarketKind, id: string): PastWords | null {
  if (kind === "equity") return null;
  const m = testedMarketOf(kind, id);
  return m ? wordsFor(m, shownFigures[m].names.includes(pageId(id))) : NOT_ON_THIS;
}

/** The indicator rule's record on a coin, future, index or currency; null for a stock or a fund. Never a pass here. */
export function pastRecord(kind: MarketKind, id: string, stocksEntry: string): RuleRecord | null {
  const past = pastWords(kind, id);
  if (!past) return null;
  const m = testedMarketOf(kind, id);
  const f = m && past.inTest ? shownFigures[m] : null;
  return { registerId: m ? shownFigures[m].registerId : stocksEntry, tested: f != null, verdict: f?.verdict ?? "not in our test", hit: null, baseHit: null, cases: null, effect: null, horizon: "a page's reading followed day by day", judged: f?.scored ?? null, past };
}

/** The kind of a stored asset row from its id: the store keeps coins, futures and (tabs11) world stock indexes. */
export const kindOfStored = (id: string): MarketKind => (/-USD[TC]?$/i.test(id) ? "crypto" : /=X$/i.test(id) ? "fx" : "futures");

/** A row stored before this change still holds the old words: they are replaced when it is read. */
export function withPastWords<R extends { s: string; why: string; note?: string }>(row: R): R {
  const past = pastWords(kindOfStored(row.s), row.s);
  if (!past) return row;
  return { ...row, why: row.why.replace("This rule is not tested yet.", past.sentence), note: row.note?.startsWith("Rule not tested yet") ? past.short : row.note };
}

/** A list's own market result, from the board it draws (crypto, futures, fx), or null. */
export function pastOfBoard(board: string): string | null {
  const m: Market | null = board === "crypto" ? "coins" : board === "futures" ? "commodities" : board === "fx" ? "currencies" : null;
  return m && wordsFor(m, true).short;
}

/** The Signal column's title on the commodities table. */
export const commoditiesColumnTitle = (): string => `BUY or NOT A BUY for the front-month future, from the daily charts the breakout check reads. Sorts BUY first. ${pastWords("futures", "GC=F")!.short}.`;
