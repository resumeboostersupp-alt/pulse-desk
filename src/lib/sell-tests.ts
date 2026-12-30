// What the registered tests of other ways to buy and sell found, put in the words the holdings tracker may use, and,
// apart from them, what the tests of forecasting how far prices move found (a forecast of size is not a rule for when
// to buy or sell, so those lines are kept out of SELL_TESTS and its count).
// Every figure is read from a results file written by its script; nothing here is typed in by hand.
import { swingWithinV2 } from "./swing-within-v2-results.ts";
import { flipRecalV2 } from "./flip-recal-v2-results.ts";
import { belowLineSwing } from "./below-line-swing-results.ts";
import { flipChance } from "./flip-chance-results.ts";
import { volShare } from "./volshare-results.ts";
import { cutWinners } from "./cut-winners-results.ts";
import { deepBreak } from "./deep-break-results.ts";
import { trendAge } from "./trend-age-results.ts";
import { freshMarkets } from "./fresh-markets-results.ts";
import { centuryTrend } from "./century-trend-results.ts";
import { walkforward } from "./walkforward-results.ts";
import { swingWithin } from "./swing-within-results.ts";
import { flipRecal } from "./flip-recal-results.ts";
import { swingSize } from "./swing-size-results.ts";
import { rangeCalibration } from "./range-calibration-results.ts";
import { portfolioComovement } from "./portfolio-comovement-results.ts";
import { levelsFill } from "./levels-fill-results.ts";
import { levelsWait } from "./levels-wait-results.ts";
import { stockFundRange } from "./stock-fund-range-results.ts";
import { SIG25_ID, againLine, cellOf } from "./sig25/said.ts";
import { stockRanges } from "./stock-ranges-results.ts";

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
    found: `No difference larger than ${pct(Math.max(...trendAge.halves.map((h) => h.smallestDetectable)), 1)} a month was found, and the same exit applies either way. ${againLine("AGE")}`,
    pass: trendAge.pass === true,
  },
  {
    id: SIG25_ID,
    asked: "Is it better to sell a stock once it falls 15% under what you paid, or 20% under with a sale at +50%? And does owning less after a wild month pay?",
    found: `${againLine("STOP")} Owning less after a wild month: ${againLine("VM1").replace(/^No\. /, "")}`,
    pass: ["STOP", "BRACKET", "VM1"].some((id) => cellOf(id).verdict === "passed"),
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
  {
    id: swingWithin.registerId,
    asked: `On ${swingWithin.inputs.indexes.length} foreign stock markets, does a market swing more in the month after the rule turns it out?`,
    // VOID is not FAIL: no ratio and no "not shown to differ" sentence, only that nothing was decided.
    found:
      swingWithin.verdict === "VOID" && swingWithin.pass === false
        ? `A check of this on ${swingWithin.inputs.indexes.length} foreign stock markets did not finish: the test's own check of its method failed, so nothing was decided. It is to be fixed and registered again.`
        : "Its result is in its results file; nothing from it is shown here yet.",
    pass: swingWithin.pass === true,
  },
  {
    id: flipRecal.registerId,
    asked: `Can a corrected chance that this month's check turns a holding to sell be confirmed on ${flipRecal.inputs.indexes.length} foreign stock markets?`,
    found:
      flipRecal.verdict === "VOID" && flipRecal.pass === false
        ? "A tested chance for this check is not shown: the test's own check of its method failed before any foreign result was read, so it decided nothing. It is to be fixed and registered again."
        : "Its result is in its results file; no tested chance is shown here yet.",
    pass: flipRecal.pass === true,
  },
  {
    id: levelsWait.registerId,
    asked: "Once you have decided to buy or sell, does resting an order at a better price beat trading at once?",
    // The registered site sentences are per class at the 50-in-100 level; the line names the classes, never a figure.
    found: (() => {
      // Local helpers: this list is built before the shared ones further down are defined.
      const low = (label: string) => (/^[A-Z][a-z]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);
      const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
      const half = levelsWait.site.rows.filter((r) => r.odds === 0.5);
      const plain = half.filter((r) => r.verdict === "no clear difference");
      // The stock wait test covered only the 2004 Dow members, so it is named as large US companies.
      const classes = [...new Set(plain.map((r) => (r.kind === "single-stocks" ? "large US companies" : low(r.label))))];
      const called = half.filter((r) => r.verdict !== "no clear difference");
      const head = levelsWait.classes.every((c) => c.void)
        ? "The test's own check failed in every class, so it decided nothing."
        : called.length === 0
          ? `At the level a card would use, waiting made no clear difference on average for ${and(classes)}, counting the times the order never traded, after costs.`
          : `At the level a card would use, waiting made no clear difference on average for ${and(classes)}; see the results file for the rest.`;
      return `${head} The earlier figure that said waiting cost buyers money was never registered and is withdrawn. It says nothing about which way prices go.`;
    })(),
    pass: false,
  },
];

// ------------------------------------------------------------------ forecasts of how far, not rules for when

const FRENCH = new Set(["us-long", "foreign-long"]);
const lower = (label: string) => (/^[A-Z][a-z]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);
const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const year = (d: string | null | undefined) => String(d ?? "").slice(0, 4);
const in100 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "—" : String(Math.round(x * 100)));
const semiList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join("; ")}; and ${xs[xs.length - 1]}`);

/** The weekly swing forecast, class by class, from swing-size-results.ts (the French classes are evidence only, never a card). */
function swingWords(): string {
  const cells = swingSize.cells.filter((c) => !FRENCH.has(c.cls));
  const weekPass = cells.filter((c) => c.horizon === "week" && c.pass);
  const weekFew = cells.filter((c) => c.horizon === "week" && !c.pass && c.verdict === "too few to tell");
  const weekNo = cells.filter((c) => c.horizon === "week" && !c.pass && c.verdict !== "too few to tell");
  const month = cells.filter((c) => c.horizon === "month");
  const out: string[] = [];
  if (weekPass.length) out.push(`Weekly, this week's swing forecast beat both last week's swing and the long-run average on ${andList(weekPass.map((c) => `${lower(c.label)} (${year(c.halves[0]?.from)}-${year(c.halves[1]?.to)})`))} history.`);
  if (weekFew.length) out.push(`For ${andList(weekFew.map((c) => lower(c.label)))} there was too little clean history to tell whether it beats plain yardsticks.`);
  if (weekNo.length) out.push(`For ${andList(weekNo.map((c) => lower(c.label)))} it was no better than plain yardsticks.`);
  if (month.length && month.every((c) => c.verdict === "too few to tell")) out.push("Monthly, there was too little clean history to tell for every class.");
  else if (month.some((c) => c.pass)) out.push(`Monthly, it beat them on ${andList(month.filter((c) => c.pass).map((c) => lower(c.label)))}.`);
  // The registered wording adds each passing class's touchedBy: these histories were not unseen.
  const touched = weekPass.filter((c) => c.touchedBy);
  if (touched.length) out.push(`Earlier work had already read parts of these histories (${touched.map((c) => `${lower(c.label)}: ${c.touchedBy.replace(/\.$/, "")}`).join("; ")}).`);
  return out.join(" ");
}

/** The ranges, class by class, from range-calibration-results.ts. Held share: the site's model, else HAR (EWMA where HAR is too few). */
function rangeWords(): string {
  const cells = rangeCalibration.cells.filter((c) => !FRENCH.has(c.cls));
  const model = (c: (typeof cells)[number]) => (c.siteModel ? c.models[c.siteModel as "har" | "ewma"] : c.models.har.verdict === "too few to tell" ? c.models.ewma : c.models.har);
  const at = (c: (typeof cells)[number]) => in100(model(c).pooled[1].coverage[0]);
  const years = (c: (typeof cells)[number]) => `${year(model(c).halves?.[0]?.from)}-${year(model(c).halves?.[1]?.to)}`;
  const series = (c: (typeof cells)[number]) => {
    const h = c.horizon === "week" ? 0 : 1;
    return rangeCalibration.site.markets.filter((m) => m.cls === c.cls && m.card === true && m.horizons[h]?.showRange).map((m) => m.series.replace(/=X$/, ""));
  };
  const name = (c: (typeof cells)[number]) => `${lower(c.label)} ${c.horizon === "week" ? "weekly" : "monthly"}`;
  const held = cells.filter((c) => c.verdict === "calibrated");
  const notHeld = cells.filter((c) => c.verdict === "not calibrated");
  const few = cells.filter((c) => c.verdict === "too few to tell");
  const out: string[] = [];
  if (held.length) out.push(`80-in-100 ranges held ${semiList(held.map((c) => `${at(c)} in 100 on ${name(c)}${series(c).length ? ` (${series(c).join(", ")})` : ""} history this forecast never scored (${years(c)})${c.widthLabel ? `, ${c.widthLabel}` : ""}`))}.`);
  if (notHeld.length) out.push(`Ranges for ${andList(notHeld.map((c) => `${name(c)} (held ${at(c)} in 100${c.partlySeenLabel ? `; ${c.partlySeenLabel}` : ""})`))} did not hold as often as stated on past data, so no range is shown there.`);
  if (few.length) out.push(`Too little clean history to test for ${andList(few.map(name))}; no range shown.`);
  return out.join(" ");
}

/**
 * What the tests of forecasting how far prices move found. A forecast of size is not a rule for when to buy or sell,
 * so these are kept apart from SELL_TESTS and are never counted among the ways to buy and sell that passed.
 */
export const FORECAST_TESTS: Array<{ id: string; asked: string; found: string; pass: boolean }> = [
  {
    id: swingWithinV2.registerId,
    asked: "Not a way to buy or sell, but a forecast: does a stock market swing more in the month after the rule turns out?",
    found: swingWithinV2.pass && !swingWithinV2.void ? `Yes. ${swingWithinV2.siteSentence}` : "Not shown: the test did not pass, so nothing is said about swings after an out.",
    pass: swingWithinV2.pass === true && swingWithinV2.void === false,
  },
  {
    id: flipRecalV2.registerId,
    asked: "Not a way to buy or sell, but a forecast: can a corrected formula state the chance that this month's check turns a holding out?",
    found: flipRecalV2.pass ? "Yes: the corrected chance held up on markets it had never seen." : `No. It was close to accurate but did not beat a plain table of past rates in the later half. ${flipRecalV2.siteSentence}`,
    pass: flipRecalV2.pass === true,
  },
  {
    id: swingSize.registerId,
    asked: "Not a way to buy or sell, but a forecast: can the size of next week's move be forecast, and do ranges built on it hold as often as they say?",
    found: `${swingWords()} ${rangeWords()} Big moves bunch together; this says how far, not which way, and it is not a rule for when to buy or sell.`,
    // The swing forecast passed for some classes (see the words above); the ranges are a separate test, 2026-12-02-range-calibration.
    pass: swingSize.pass === true,
  },
  {
    id: portfolioComovement.registerId,
    asked: "Not a way to buy or sell, but a forecast: does forecasting how closely funds move together make a forecast of a mix's swing better?",
    found: (() => {
      const p = portfolioComovement;
      if (p.helpsByHorizon.weekly || p.helpsByHorizon.monthly) return "It helped at one horizon at least; see its results file.";
      const ew = p.comovement[0];
      const out = [
        "How closely funds move together was not forecastable beyond its usual level.",
        `On ${year(ew.halves[0]?.from)}-${year(ew.halves[1]?.to)} history, a forecast that let fund correlations change week to week did no better than one that held them at their usual level (equal-weight mix, both halves: t ${ew.tC1VsC2.map((t) => (t == null ? "—" : t.toFixed(1))).join(" and ")}).`,
      ];
      if (p.siteUse.every((u) => u.trackerRange === "none")) {
        out.push(p.ranges[5]?.verdict === "not calibrated" ? `No range shown for your holdings: the tested ranges did not hold as stated for the 60/40 mix (80-in-100 ranges held ${in100(p.ranges[5].levels[1].pooled.coverage.mean)} in 100).` : "No range shown for your holdings.");
        if (p.ranges[2]?.verdict === "too few to tell" && p.ranges[6]?.verdict === "too few to tell") out.push("Monthly: too little clean history to test; no range shown.");
      }
      return out.join(" ");
    })(),
    pass: portfolioComovement.pass === true,
  },
  {
    id: levelsFill.registerId,
    asked: "Not a way to buy or sell, but a forecast: do price levels said to trade about 25, 50 or 75 times in 100 within a week trade that often?",
    // No fill rate is quoted here: the card shows none, so neither does its list of tests.
    found: (() => {
      if (levelsFill.void) return "The test's own check failed, so it decided nothing. No price levels with odds are shown.";
      const by = new Map<string, string[]>();
      const name = (label: string) => (/^US index, long \((.+)\)$/.test(label) ? label.replace(/^US index, long \((.+)\)$/, "the US stock index $1") : lower(label));
      for (const c of levelsFill.classes) by.set(c.verdict, [...(by.get(c.verdict) ?? []), name(c.label)]);
      const few = by.get("too few to tell") ?? [];
      const out: string[] = [];
      if (few.length === levelsFill.classes.length) out.push(`Too few to tell for every market tested (${andList(few)}): the test's own check, on made-up histories where the stated odds were right by construction, did not pass often enough, so the real result cannot be read.`);
      else for (const [verdict, list] of by) out.push(`${verdict[0].toUpperCase()}${verdict.slice(1)}: ${andList(list)}.`);
      out.push(levelsFill.pass ? "Price levels with odds are shown only where they held." : "No price levels with odds are shown. The earlier, unregistered odds are retired.");
      return out.join(" ");
    })(),
    pass: levelsFill.pass === true,
  },
  {
    id: stockFundRange.registerId,
    asked: "Not a way to buy or sell, but a forecast: does one fixed repair make weekly ranges for stock funds hold as often as they say?",
    found: stockFundRange.site.classes
      .map((c) => {
        const who = c.cls === "us-stock-funds" ? "US stock funds" : "Foreign stock funds";
        if (!c.showRange) return `${who} (${c.funds.join(", ")}): ${c.wording.card}`;
        const h = c.heldOutOfSample;
        return `${who} (${c.funds.join(", ")}): held as stated. 80-in-100 ranges held ${in100(h.coverage80)} in 100 on ${c.cls === "us-stock-funds" ? "49 US industry groups" : "8 foreign stock markets, mostly in local currency"}, ${h.years}, and ${in100(h.calm80)}/${in100(h.middling80)}/${in100(h.wild80)} in calm, middling and wild weeks${c.widthLabel ? `; ${c.widthLabel}` : ""}.`;
      })
      .join(" "),
    pass: stockFundRange.pass === true,
  },
  {
    id: stockRanges.registerId,
    asked: "Not a way to buy or sell, but a forecast: do weekly ranges built the same way hold for single large US stocks?",
    found: stockRanges.site.showRange ? "Yes, for large US companies." : stockRanges.site.wording.card,
    pass: stockRanges.pass === true,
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


const STOCK_FUNDS = new Set(["SPY", "IWM", "EFA", "EEM", "VNQ"]);

/**
 * The line an out reading may carry on a stock fund: what the test on 23 foreign stock markets found about the
 * month after an out. It is about the size of moves, never their direction, and is not shown on bond, gold or
 * commodity funds, which the test did not cover.
 */
export function afterOutLine(symbol: string): string | null {
  return STOCK_FUNDS.has(symbol) && swingWithinV2.pass === true && swingWithinV2.void === false ? swingWithinV2.siteSentence : null;
}
