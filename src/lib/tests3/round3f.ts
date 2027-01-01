// tests3-f: the earnings-report study and the Drivers card's price readings run again with every price level read on prices
// as they traded. The combined drivers model of the same register was not run. Every figure from round3f-results.ts; no
// older verdict moves here.
import { round3fResults as T } from "./round3f-results.ts";

type Out = { registerId: string; verdict: "descriptive record"; said: string };
type Cell = { type: string; kind: string; bucket: string; n: number; share25: number | null; ordinary: number | null; verdict: string };
type Part = { id: string; n: number; each: number | null; t: number | null; verdict: string };
type Cat = { verdict: string; all: { n: number; share25: number | null }; cells: readonly Cell[]; parts: readonly Part[] };
type Rd = { key: string; label: string; verdict: string; h5: number | null; t5: number | null; h20: number | null; t20: number | null };
type Drv = { readings: readonly Rd[] };
/** The parts of a run the words read, as plain types: the results file is one exact constant, which no comparison may lean on. */
const C: { plain: Cat; traded: Cat } = T.catalyst, D: { plain: Drv; traded: Drv } = T.readings;
const pc = (x: number | null, d = 1) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`), whole = (x: number) => x.toLocaleString("en-US");
const signed = (x: number | null, d = 2) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`);
const AGAIN = "Run again on prices as they really traded", NO_NEW = "on dates judged before, so it is no new pass";
const passes = (m: { verdict: string }) => m.verdict === "passed";

export const group = (m: Cat, type: string, bucket: string): Cell => m.cells.find((c) => c.type === type && c.bucket === bucket)!;
/** For a line that quotes one share-price group: the same share on prices as they traded. Empty for the other groups. */
export const sharePriceTraded = (type: string, kind: string, bucket: string): string => { const c = kind === "price" ? group(C.traded, type, bucket) : undefined; return c?.share25 != null ? ` On prices as they really traded it is ${pc(c.share25)} (ordinary days ${pc(c.ordinary)}).` : ""; };
const moved = C.traded.cells.filter((c, i) => c.verdict !== C.plain.cells[i].verdict);
/** The share-price rows of "What moves stocks most": the older figure and the one on prices as they traded. */
export const CATALYST_TRADED = (() => {
  const g = (b: string) => { const a = group(C.plain, "any", b), x = group(C.traded, "any", b); return `${b === "$10+" ? "at $10 or more" : b}, ${pc(x.share25)} of reports moved the stock 25% or more (was ${pc(a.share25)}), against ${pc(x.ordinary, 2)} on ordinary days (was ${pc(a.ordinary, 2)})`; };
  return `${AGAIN}, because later share splits change saved prices: ${g("under $10")}; ${g("$10+")}. ${moved.length ? `The answer changed for ${moved.map((c) => `${c.type === "any" ? "all reports" : c.type === "beat" ? "beats" : "misses"}, ${c.bucket} (now ${c.verdict})`).join("; ")}.` : "Every group that passed still passes, and every one that did not still does not."}`;
})();
const part = (m: Cat, id: string) => m.parts.find((p) => p.id === id)!;
/** The after-the-news test, which is what the "just happened" line quotes. */
export const AFTER_TRADED = (() => {
  const p = (id: string, what: string) => `${what} made ${signed(part(C.traded, id).each)} on average (was ${signed(part(C.plain, id).each)})`;
  return `${AGAIN}: ${p("C", "buying after a jump of 10% or more")} and ${p("D", "betting against a stock after a drop of 10% or more")}, after costs, against the market over 20 sessions. ${C.traded.parts.some(passes) ? `One part clears its bar, ${NO_NEW}.` : "No part passes, as before."}`;
})();

const WORD: Record<string, string> = { "points the other way": "it still points the other way", "no edge": "still no edge" };
/** One line for each of the card's seven price readings, by its rule. */
export const READING_TRADED: Record<string, string> = Object.fromEntries(D.traded.readings.map((x) => {
  const a = D.plain.readings.find((y) => y.key === x.key)!;
  return [x.key, `${AGAIN}: ${signed(x.h5)} at 5 sessions (was ${signed(a.h5)}) and ${signed(x.h20)} at 20 (was ${signed(a.h20)}), before cost; ${x.verdict === a.verdict ? WORD[x.verdict] ?? `still ${x.verdict}` : `the answer is now "${x.verdict}", ${NO_NEW}`}.`];
}));

const programs = (d: { plain: readonly string[]; traded: readonly string[] }) => { const n = d.plain.length + d.traded.length; return n ? ` Two programs written apart differ on ${n} figure${n === 1 ? "" : "s"}; the note names each and picks neither.` : " Two programs written apart agree."; };
const END = " Dates judged before, so nothing here is a new pass.";
export const catalystLedger = (): Out => {
  const r = T.catalyst.reports;
  return { registerId: T.catalyst.registerId, verdict: "descriptive record", said: `${whole(r.leave)} of ${whole(r.before)} reports leave the study, ${whole(r.join)} join and ${whole(r.change)} change share-price group. ${CATALYST_TRADED} After the news. ${AFTER_TRADED}${programs(T.catalyst.differ)}${END}` };
};
export const driversLedger = (): Out => {
  const r = T.readings.rows;
  return { registerId: T.readings.registerId, verdict: "descriptive record", said: `The card's seven price readings: ${whole(r.leave)} of ${whole(r.before)} stock-days leave and ${whole(r.join)} join. ${D.traded.readings.map((x) => `${x.label}. ${READING_TRADED[x.key]}`).join(" ")}${programs(T.readings.differ)} The combined drivers model, the other half of this entry, has not been run on traded prices yet.${END}` };
};
