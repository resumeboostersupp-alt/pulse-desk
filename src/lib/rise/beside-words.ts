// rise7: the words of the stock page's "big one-day rises and what we found beside them". Apart from the server's reader, so
// that the browser loads nothing but these. "Beside" is all it says: no paper is read, so nothing is called the reason. Pure.
import type { Kind } from "./events.ts";
import type { Join } from "./causes.ts";
import type { DrugFound } from "../cause/drug-words.ts";

export const DAY0 = "2019-01-01";
export const LETTER: Partial<Record<Kind | Join, string>> = {
  results: "r", "results-calendar": "r", agreement: "g", "agreement-ended": "e", "deal-closed": "d", bankruptcy: "b", "listing-notice": "l", chiefs: "c", "other-news": "o", activist: "a", "insider-buy": "i", "small-deal": "s", financing: "f",
  group: "G", goods: "W", market: "M", crowd: "C",
};
/** rise8: the stocks that usually move like it rose as a group (themes.ts); moved-with.tsx shows which. */
export const ALIKE = "T";
/** rise8: a foreign company's 6-K. It says that something was filed, not what. */
export const FOREIGN = "F";
const WORDS: Record<string, string> = {
  r: "Company results", g: "A new agreement filed", e: "An agreement ended", d: "A deal closed", b: "A bankruptcy paper", l: "A notice from the exchange", c: "A change among directors or top managers", o: "A company news filing", a: "An activist holder's filing", i: "An insider's purchase filed", s: "A deal with another company", f: "New financing",
  G: "Its whole industry rose", W: "Its raw material, or bitcoin, rose", M: "The whole market rose 2% or more", C: "Many stocks jumped that day", T: "The stocks that usually move like it rose too", F: "A paper filed by the foreign company (6-K; not read)",
};
export type BigRise = { day: string; gain: number; /** Letters of what was found; "Q": this company's filings are not held for that day. */ found: string; /** cause6: FDA decisions and first postings of trial results of that day or the trading day before. */ drug?: DrugFound[]; /** rise8c: what has not been looked up for this day (NOT_YET's letters). */ not?: string };
/** The study's own counts, and the share of ordinary days with nothing, the like movers and foreign companies' papers of rise8 counted in (research/rise/round8-papers.json, asShown; a test holds them to it). */
export const SEEN = { main: { rises: 6435, none: 2052, usual: 0.82975 }, small: { rises: 7422, none: 4233, usual: 0.81604 } } as const;

/** rise8c: what a newer day may still lack, by letter. */
export const NOT_YET: Record<string, string> = {
  f: "the company's filings of that day",
  h: "purchases by insiders and filings of activist holders since we last read its list",
  m: "how its industry and the rest of the market moved",
  t: "the stocks that usually move like it",
  d: "the FDA's decisions and trial results",
};
/** The newest rise cause6 looked up FDA decisions and trial results for. */
export const DRUG_TO = "2026-12-01";
export const notYet = (not: string | undefined): string | null => { const w = [...(not ?? "")].map((k) => NOT_YET[k]); return w.length ? `Not looked up for this day: ${w.length < 2 ? w[0] : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`}.` : null; };
/** What was found, where part of it could not be looked up: then finding nothing is no answer. */
export const foundSoFar = (r: Pick<BigRise, "found" | "not">): string => (r.found === "" && /[fhm]/.test(r.not ?? "") ? "Nothing found in what we could look up." : foundWords(r.found));

export const NONE = "We found no filing, news or market move that explains this.";
export const foundWords = (found: string): string => (found === "Q" ? "Not looked up: we hold no filings of this company for that day." : found === "" ? NONE : `${[...found].map((k, i) => (i ? WORDS[k].charAt(0).toLowerCase() + WORDS[k].slice(1) : WORDS[k])).join("; ")}.`);
const inHundred = (x: number): string => `${Math.round(100 * x)} in 100`;
export const howOften = `That is common. Of ${SEEN.main.rises.toLocaleString("en-US")} such rises of stocks at $5 or more since 2019, ${inHundred(SEEN.main.none / SEEN.main.rises)} had nothing we could name beside them; of ${SEEN.small.rises.toLocaleString("en-US")} among cheaper and less traded stocks, ${inHundred(SEEN.small.none / SEEN.small.rises)}. On an ordinary day of the same stocks it is ${inHundred(SEEN.main.usual)}, so something found beside a rise can also be chance.`;
export const saidOf = (symbol: string, rows: readonly BigRise[]): string => {
  const known = rows.filter((r) => (r.found !== "Q" && !(r.found === "" && /[fhm]/.test(r.not ?? ""))) || r.drug?.length), none = known.filter((r) => r.found === "" && !r.drug?.length).length;
  if (!known.length) return rows.some((r) => r.found !== "Q") ? `Part of what we look for beside these rises of ${symbol} has not been looked up yet.` : `We hold no filings of ${symbol} for the days of these rises.`;
  return none === 0 ? `We found something beside ${known.length === 1 ? "the one rise" : `each of the ${known.length} rises`} we could look up.` : `Of the ${known.length} rise${known.length === 1 ? "" : "s"} we could look up, ${none} had nothing we could name beside ${none === 1 ? "it" : "them"}.`;
};
/** rise8c: what the days after the study's last are, and which of them are missing. */
export const newerSaid = (symbol: string, x: { to: string; studyTo: string; doubted: readonly string[]; apart: boolean }, dayWords: (d: string) => string): string => [
  x.to > x.studyTo ? `Rises after ${dayWords(x.studyTo)} are looked up when you open this part, by the same rules, and are not in the counts of many stocks.` : "",
  x.doubted.length ? `Left out, because the price needs a second look: ${x.doubted.map(dayWords).join(", ")}.` : "",
  x.apart ? `Days after ${dayWords(x.to)} are not looked at: our newer prices of ${symbol} do not fit its long history yet.` : "",
].filter(Boolean).join(" ");
/** For a list of today's moves, where no headline was found. */
export const noHeadline = (symbol: string, up: boolean): string => `No headlines found for ${symbol}.${up ? ` That is common: of past one-day rises of 15% or more over SPY, ${inHundred(SEEN.main.none / SEEN.main.rises)} had no filing, news filing or market move we could name beside them, and ${inHundred(SEEN.small.none / SEEN.small.rises)} among cheaper and less traded stocks.` : " A move this size with no news is common in smaller stocks."}`;
/** Whether the newest daily bar closed 15% or more above the one before: the part then stands open. */
export const jumpedToday = (bars: ReadonlyArray<{ c: number }> | undefined): boolean => { const n = bars?.length ?? 0; return n > 1 && bars![n - 2].c > 0 && bars![n - 1].c / bars![n - 2].c >= 1.15; };
