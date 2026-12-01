// What six registered tests of other ways to sell found, put in the words the holdings tracker may use.
// Every figure is read from a results file written by its script; nothing here is typed in by hand.
import { belowLineSwing } from "./below-line-swing-results.ts";
import { flipChance } from "./flip-chance-results.ts";
import { volShare } from "./volshare-results.ts";
import { cutWinners } from "./cut-winners-results.ts";
import { deepBreak } from "./deep-break-results.ts";
import { trendAge } from "./trend-age-results.ts";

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

const cut = cutWinners.industries.arms[1];
const funds = belowLineSwing.samples[0];

/** One line per test: what was asked, and what the tracker may say about it. */
export const SELL_TESTS: Array<{ id: string; asked: string; found: string }> = [
  {
    id: flipChance.registerId,
    asked: "Can the chance that this month's check turns a holding to sell be worked out from the distance to the level and the recent swing?",
    found: flipChance.pass ? "Yes: the worked-out chance matched what happened." : "No. The formula's chances ran too high on the funds, so no forecast chance is shown; only the plain past rate for the distance is.",
  },
  {
    id: belowLineSwing.registerId,
    asked: "After the rule turns out, do funds swing more or fall further?",
    found: belowLineSwing.pass
      ? "They swung more in the month after, in both halves of the record."
      : `Not clearly. On the funds, the return over the next month and the next year after a close below the line was within about one standard error of the return after a close above it (${funds ? funds.halves.map((h) => `${Math.abs(h.returns.h1.t ?? 0).toFixed(1)} and ${Math.abs(h.returns.h12.t ?? 0).toFixed(1)}`).join("; ") : "—"}). An out is the rule's reading, not a forecast of a fall.`,
  },
  {
    id: cutWinners.registerId,
    asked: "Is it better to sell at a 20% gain, or after a year, than to wait for the rule?",
    found: `Selling after a year showed no clear difference from selling at a random time (${cut ? cut.halves.map((h) => Math.abs(h.vsPlacebo.t ?? 0).toFixed(1)).join(" and ") : "—"} standard errors). The test of selling at +20% could not tell that sale apart from a market with no memory, so it gives no answer.`,
  },
  {
    id: deepBreak.registerId,
    asked: "Should a deep fall below the line be sold mid-month, before the check?",
    found: `Too few cases to tell: ${deepBreak.industries.halves.map((h) => h.marketBreakEpisodes).join(" and ")} market-wide episodes in the two halves of a century, against the ${deepBreak.minEpisodes} needed. The tracker keeps to the month-end check.`,
  },
  {
    id: trendAge.registerId,
    asked: "Does it matter whether a fund is bought at the start of an uptrend or months into one?",
    found: `No difference larger than ${pct(Math.max(...trendAge.halves.map((h) => h.smallestDetectable)), 1)} a month was found, and the same exit applies either way.`,
  },
  {
    id: volShare.registerId,
    asked: "Does holding less when swings are large add protection?",
    found: volShare.pass ? "Yes, in both halves." : `Too few cases to tell: fewer than the ${volShare.minStartYears} separate years of large falls the test needed in each half. No "hold about X%" figure is shown.`,
  },
];
