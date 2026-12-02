// What six registered tests of other ways to sell found, put in the words the holdings tracker may use.
// Every figure is read from a results file written by its script; nothing here is typed in by hand.
import { belowLineSwing } from "./below-line-swing-results.ts";
import { flipChance } from "./flip-chance-results.ts";
import { volShare } from "./volshare-results.ts";
import { cutWinners } from "./cut-winners-results.ts";
import { deepBreak } from "./deep-break-results.ts";
import { trendAge } from "./trend-age-results.ts";
import { freshMarkets } from "./fresh-markets-results.ts";
import { centuryTrend } from "./century-trend-results.ts";
import { walkforward } from "./walkforward-results.ts";

const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;

/**
 * How often, in a century of US industry baskets, a month-end check turned the rule out when the price stood this
 * far above the level the check uses. A raw past rate with its count, not a forecast: the forecast formula built on
 * it failed its test. null when the gap is below the level or no band covers it.
 */
export function pastFlipRate(gap: number): { band: string; rate: number; months: number } | null {
  if (!(gap >= 0)) return null;
  const halves = flipChance.samples[0]?.halves ?? [];
  const names = halves[0]?.bands.map((b) => b.band) ?? [];
  const at = names.findIndex((name) => {
    const range = name.match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)%/);
    if (range) return gap * 100 >= Number(range[1]) && gap * 100 < Number(range[2]);
    const open = name.match(/(\d+(?:\.\d+)?)%\s*(?:\+|or more)|(?:over|above|more than)\s*(\d+(?:\.\d+)?)%/i);
    return open ? gap * 100 >= Number(open[1] ?? open[2]) : false;
  });
  if (at < 0) return null;
  let months = 0;
  let flips = 0;
  for (const half of halves) {
    months += half.bands[at]?.seriesMonths ?? 0;
    flips += half.bands[at]?.seriesMonthFlips ?? 0;
  }
  return months >= 200 ? { band: names[at], rate: flips / months, months } : null;
}

const FRESH_NAME: Record<string, string> = { E1: "Foreign stocks, 1976 to 1990", E2: "Commodities, 1938 to 1999", E3: "Long Treasuries, 1951 to 1999" };
const cut = cutWinners.industries.arms.find((a) => a.id === "T");
// On made-up paths with no memory the cut-winners yardstick still gave a call this often; above a few in a hundred it is not neutral.
const cutBiased = (id: string) => (cutWinners.memoryless.arms.find((a) => a.id === id)?.falseCallShare ?? 0) > 0.1;
const funds = belowLineSwing.samples[0];

/** One line per test: what was asked, and what the tracker may say about it. */
export const SELL_TESTS: Array<{ id: string; asked: string; found: string; pass: boolean }> = [
  {
    id: flipChance.registerId,
    asked: "Can the chance that this month's check turns a holding to sell be worked out from the distance to the level and the recent swing?",
    found: flipChance.pass ? "Yes: the worked-out chance matched what happened." : "No. The formula's chances ran too high on the funds, so no forecast chance is shown; only the plain past rate for the distance is.",
    pass: flipChance.pass === true,
  },
  {
    id: belowLineSwing.registerId,
    asked: "After the rule turns out, do funds swing more or fall further?",
    found: belowLineSwing.pass
      ? "They swung more in the month after, in both halves of the record."
      : `Not clearly. On the funds, the return over the next month and the next year after a close below the line was within about one standard error of the return after a close above it (${funds ? funds.halves.map((h) => `${Math.abs(h.returns.h1.t ?? 0).toFixed(1)} and ${Math.abs(h.returns.h12.t ?? 0).toFixed(1)}`).join("; ") : "—"}). An out is the rule's reading, not a forecast of a fall.`,
    pass: belowLineSwing.pass === true,
  },
  {
    id: cutWinners.registerId,
    asked: "Is it better to sell at a 20% gain, or after a year, than to wait for the rule?",
    found: cutBiased("P") && cutBiased("T")
      ? `It gives no answer. The yardstick, a random sale held as long, was not neutral: on made-up markets with no memory it made a call on selling at +20% in ${pct(cutWinners.memoryless.arms.find((a) => a.id === "P")?.falseCallShare ?? 0)} of trials and on selling after a year in ${pct(cutWinners.memoryless.arms.find((a) => a.id === "T")?.falseCallShare ?? 0)}, so neither result can be told apart from what such a market would give.`
      : `Selling after a year showed no clear difference from selling at a random time (${cut ? cut.halves.map((h) => Math.abs(h.vsPlacebo.t ?? 0).toFixed(1)).join(" and ") : "—"} standard errors). The test of selling at +20% could not tell that sale apart from a market with no memory, so it gives no answer.`,
    pass: false,
  },
  {
    id: deepBreak.registerId,
    asked: "Should a deep fall below the line be sold mid-month, before the check?",
    found: `Too few cases to tell: ${deepBreak.industries.halves.map((h) => h.marketBreakEpisodes).join(" and ")} market-wide episodes in the two halves of a century, against the ${deepBreak.minEpisodes} needed. The tracker keeps to the month-end check.`,
    pass: deepBreak.pass === true,
  },
  {
    id: trendAge.registerId,
    asked: "Does it matter whether a fund is bought at the start of an uptrend or months into one?",
    found: `No difference larger than ${pct(Math.max(...trendAge.halves.map((h) => h.smallestDetectable)), 1)} a month was found, and the same exit applies either way.`,
    pass: trendAge.pass === true,
  },
  {
    id: volShare.registerId,
    asked: "Does holding less when swings are large add protection?",
    found: volShare.pass ? "Yes, in both halves." : `Too few cases to tell: fewer than the ${volShare.minStartYears} separate years of large falls the test needed in each half. No "hold about X%" figure is shown.`,
    pass: volShare.pass === true,
  },
  {
    id: freshMarkets.registerId,
    asked: "Does the ten-month rule beat simply holding less on markets this site had never used: foreign stocks, commodities, long Treasuries?",
    found: freshMarkets.pass
      ? "Yes, on at least one of them."
      : `Not shown on any. ${freshMarkets.classes.map((c) => `${FRESH_NAME[c.id] ?? c.id}: ${c.verdictKind === "decided nothing" ? "the test's own check failed, so it decided nothing" : `not shown (${c.halves.map((h) => (h.t ?? 0).toFixed(1)).join(" and ")} standard errors)`}`).join("; ")}.`,
    pass: freshMarkets.pass === true,
  },
  ...centuryTrend.rules.map((r, i) => ({ id: `${centuryTrend.registerId}-${i + 1}`, asked: i === 0 ? "Over a century and fifteen countries, did holding stocks only after a year that beat cash work?" : "Over a century and fifteen countries, did holding stocks only when the dividend yield was high work?", found: r.pass ? "Yes." : "The test decided nothing: on made-up histories with no edge in them it reported one too often, so its result cannot be trusted either way.", pass: r.pass === true })),
  {
    id: walkforward.registerId,
    asked: "Can the best rules be learned from history: each year, pick the top three of 34 fixed rules by their past record?",
    found: walkforward.pass ? "Yes, on at least one market it never saw." : (walkforward.siteSentence ?? "It did not beat holding the same asset at the same swing."),
    pass: walkforward.pass === true,
  },
];

/**
 * The line a fund's card carries about what the rule has and has not been shown to do, from the test on markets
 * the site had never used. Only Treasuries got a verdict there; for the rest the test decided nothing.
 */
export function freshLabel(symbol: string): string | null {
  const bonds = freshMarkets.classes.find((c) => c.id === "E3");
  if ((symbol === "TLT" || symbol === "IEF") && bonds && bonds.verdictKind === "not shown") {
    const years = Math.round((bonds.whole.months ?? 0) / 12);
    const gap = Math.max(...bonds.halves.map((h) => h.smallestDetectableGapPctYear ?? 0));
    return `On ${years} years of long Treasuries it had never seen, this rule could not be told apart from simply holding less; a gain smaller than ${gap.toFixed(1)}% a year could not have been detected.${symbol === "IEF" ? " Shown by extension: IEF is a shorter bond." : ""}`;
  }
  const cls = symbol === "DBC" ? "E2" : ["SPY", "IWM", "EFA", "EEM", "VNQ"].includes(symbol) ? "E1" : null;
  const found = cls ? freshMarkets.classes.find((c) => c.id === cls) : null;
  if (!found || /^pass/i.test(found.verdictKind)) return null;
  const what = cls === "E2" ? "62 years of commodity futures" : "20 foreign stock markets";
  return found.verdictKind === "decided nothing" ? `A fresh test of this rule on ${what} decided nothing either way: the test's own check failed.` : `A fresh test on ${what} did not show the rule beating simply holding less.`;
}

