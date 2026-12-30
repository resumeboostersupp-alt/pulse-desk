// The evidence lines behind buying windows, read from the generated results files (never typed in), and the
// context-only lines (tests that passed but do not measure a price rise, or did not pass). Pure: imports data only.
// Server-side only, so the results files stay out of the page's bundle.
import { testedOn } from "./sig24/tested-on.ts";
import { under10History } from "./tests2/under10-traded.ts";
import { breakoutResults } from "./breakout-results.ts";
import { optionsLeanResults } from "./options-lean-results.ts";
import { ruleSweepResults } from "./rule-sweep-results.ts";
import { earningsBeatResults } from "./earnings-beat-results.ts";
import { EARNINGS_HEADLINE } from "./tests2/earnings-weeks.ts";
import { edgeLedger } from "./edge-ledger-results.ts";
import { SURVIVOR_PRONE } from "./rule-flags.ts";
import { WINDOW_SIGNALS, pctWords, shareWords, type Evidence } from "./buying-windows.ts";
import type { Verdict } from "./test-ledger.ts";

export type VerdictLite = { verdict: Verdict | string; parts?: { passed: string[] } | null };

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const minOf = (...xs: Array<number | null | undefined>): number | null => {
  const ok = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return ok.length === xs.length && ok.length ? Math.min(...ok) : null;
};
const count = (x: number | null) => (x == null ? "–" : x.toLocaleString("en-US"));
const month = (s: string | null | undefined) => (s ? new Date(`${s.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : "–");

/** The board part label each window signal stands for (board.ts SIGNALS), for "passed in part" gating. */
export const PART_OF: Record<string, string | null> = {
  "options-calls-top-fifth": "Leans calls most (top fifth), next 20 sessions",
  "breakout-htf-stocks": "stocks: highTightFlag",
  "breakout-trend-futures": "futures: trendTemplate",
  "cheap-arm-a": "A on history",
  "cheap-arm-b": "B on history",
  "rule-sweep-buy:B12": null,
  "rule-sweep-buy:B14": null,
  "rule-sweep-buy:B17": null,
  "rule-sweep-buy:B20": null,
};

/**
 * models6 audit F1: why a rule-sweep pass is not confirmed. The survivor-free re-tests are registered
 * (2026-12-08-survivor-free-rules-history, 2026-12-09-tiingo-rule-sweep-sample) and wait for the Tiingo research
 * store; the register-wide false-discovery check (edge ledger) is read from its generated file, never typed in.
 */
export function unconfirmedRule(ruleId: string): string {
  const row = edgeLedger.rows.find((r) => r.id === "rule-sweep-buy");
  const part = (row?.parts ?? []).find((x) => (x as { id?: string }).id === ruleId) as { bh?: number } | undefined;
  const fdr = row && row.survivesMultiple === false ? ` It does not survive the check across every test the site has run${typeof part?.bh === "number" ? ` (adjusted p ${part.bh.toFixed(2)})` : ""}.` : "";
  const prone = SURVIVOR_PRONE.has(ruleId) ? " It picks wild or fallen stocks, which the missing failed companies flatter most." : "";
  return `Not yet confirmed on a history that includes companies that failed (that test waits for its data).${prone}${fdr}`;
}

export const REGISTER_OF: Record<string, string> = {
  "options-calls-top-fifth": "2026-12-05-options-lean-history",
  "breakout-htf-stocks": "2026-12-05-breakout-rules-history",
  "breakout-trend-futures": "2026-12-05-breakout-rules-history",
  "cheap-arm-a": "2026-12-02-cheap-stock-jump",
  "cheap-arm-b": "2026-12-02-cheap-stock-jump",
  "rule-sweep-buy:B12": "2026-12-02-rule-sweep",
  "rule-sweep-buy:B14": "2026-12-02-rule-sweep",
  "rule-sweep-buy:B17": "2026-12-02-rule-sweep",
  "rule-sweep-buy:B20": "2026-12-02-rule-sweep",
};

/** Whether the signal's own part passed, given the ledger's verdict (a whole pass covers every part). */
export function partPassed(signalId: string, v: VerdictLite | null | undefined, ownPass = true): boolean {
  if (!v || !ownPass) return false;
  if (v.verdict === "passed") return true;
  const part = PART_OF[signalId];
  return v.verdict === "passed in part" && part != null && (v.parts?.passed ?? []).includes(part);
}

/** Every window signal's evidence line, with the ledger's verdict attached. A signal its file cannot describe is left out. */
export function evidenceFor(verdicts: Readonly<Record<string, VerdictLite | undefined>>): Record<string, Evidence> {
  const out: Record<string, Evidence> = {};
  for (const def of WINDOW_SIGNALS) {
    const registerId = REGISTER_OF[def.id];
    const v = verdicts[registerId];
    const base = { signalId: def.id, name: def.name, registerId, verdict: v?.verdict ?? "see results file", tier: def.tier, horizonWords: def.horizonWords, part: PART_OF[def.id] ?? null };
    try {
      if (def.id === "options-calls-top-fifth") {
        const r = optionsLeanResults;
        const c = r.cells.find((x) => x.id === "calls-20");
        if (!c) continue;
        const cost = c.afterCost && !c.afterCost.pass;
        const costT = c.afterCost ? `first half t ${num(c.afterCost.first?.t)?.toFixed(1) ?? "–"}, second half t ${num(c.afterCost.second?.t)?.toFixed(1) ?? "–"}` : "";
        out[def.id] = {
          ...base,
          partPassed: partPassed(def.id, v, c.pass === true),
          strength: minOf(num(c.first?.t), num(c.second?.t)),
          cases: num(c.sessions),
          period: `${month(r.from)} to ${month(r.to)}`,
          against: "every listed stock the same day",
          plain: `In ${count(num(c.sessions))} past sessions (${month(r.from)} to ${month(r.to)}), the top fifth by call share beat the same-day average stock over the next 20 sessions by ${pctWords(num(c.whole.mean), 2)} on average; it was ahead in ${shareWords(num(c.beatShare))} of those sessions.`,
          caveat: `Two years of history, survivors only.${cost ? " After a 0.5% trading cost it did not clear the bar." : ""}`,
          // Tier rule v2: the test's own after-cost check is part of the gate.
          afterCost: !c.afterCost ? "not checked" : c.afterCost.pass ? "passed" : "failed",
          costWords: !c.afterCost ? "The test had no after-cost check." : c.afterCost.pass ? "It still beat the average after a 0.5% trading cost." : `After a 0.5% trading cost it did not beat the average (${costT}), so it no longer opens or ranks a window.`,
          base: "The comparison is the same-day average of every optionable stock, so its base return is zero by construction.",
        };
      } else if (def.id === "breakout-htf-stocks" || def.id === "breakout-trend-futures") {
        const cls = def.id === "breakout-htf-stocks" ? "equity" : "futures";
        const ruleId = def.id === "breakout-htf-stocks" ? "highTightFlag" : "trendTemplate";
        const rule = breakoutResults.classes[cls]?.rules.find((x) => x.id === ruleId);
        if (!rule) continue;
        const n = rule.halves.reduce((a, h) => a + (h.n ?? 0), 0);
        const rates = rule.halves.map((h) => shareWords(h.rate)).join(" and ");
        const bases = rule.halves.map((h) => shareWords(h.baseRate)).join(" and ");
        const rise = cls === "equity" ? "closed 50% higher within 60 sessions" : "rose by two typical 60-bar moves within 60 bars";
        out[def.id] = {
          ...base,
          partPassed: partPassed(def.id, v, rule.verdict === "PASS"),
          strength: minOf(...rule.halves.map((h) => num(h.z))),
          cases: n,
          period: "five years to Dec 2026",
          against: cls === "equity" ? "every stock on the list" : "every future on the list",
          plain: `In ${count(n)} past flags, ${rates} ${rise} (in the two halves of history), against ${bases} for ${cls === "equity" ? "any stock on the list" : "any future on the list"}.`,
          afterCost: "not checked",
          costWords: `Its pass was about how often a sharp rise came. Its average return after a ${cls === "equity" ? "0.4%" : "0.1%"} cost ${rule.beatAverage ? "also beat" : "did not beat"} the average.`,
          base: `Any ${cls === "equity" ? "stock" : "future"} on the list: ${bases} had such a rise (two halves of history); sharp falls: ${rule.halves.map((h) => shareWords(h.baseCollapseRate)).join(" and ")}.`,
          caveat: `${rule.beatAverage ? "" : "Its average return did NOT beat the average; "}${num((rule as { medianExcess?: number }).medianExcess) != null ? `the typical (median) flag did ${pctWords(num((rule as { medianExcess?: number }).medianExcess), 1)} against it` : ""}${rule.halves[0]?.collapseRate != null ? `, and sharp falls were more common too (${shareWords(rule.halves[0].collapseRate)} against ${shareWords(rule.halves[0].baseCollapseRate)} in the first half)` : ""}. ${cls === "equity" ? "Today's listings only: failed companies are missing." : ""}`.trim(),
        };
      } else if (def.id === "cheap-arm-a" || def.id === "cheap-arm-b") {
        const arm = under10History.arms.find((x) => x.id === (def.id === "cheap-arm-a" ? "A" : "B")) as
          | { verdict?: string; first?: { z?: number; rate?: number; baseRate?: number }; second?: { z?: number; rate?: number; baseRate?: number }; summary?: { flagged?: { n?: number; jumpRate?: number; dropRate?: number; median?: number } } }
          | undefined;
        if (!arm) continue;
        const f = arm.summary?.flagged;
        out[def.id] = {
          ...base,
          partPassed: partPassed(def.id, v, /PASS/.test(arm.verdict ?? "")),
          strength: minOf(num(arm.first?.z), num(arm.second?.z)),
          cases: num(f?.n),
          period: `${month(under10History.from)} to ${month(under10History.to)}`,
          against: "any stock from $1 to under $10 the same day",
          plain: `In ${count(num(f?.n))} past flags, ${shareWords(num(f?.jumpRate))} jumped 30% within 20 sessions, against about ${shareWords(num(arm.first?.baseRate))}–${shareWords(num(arm.second?.baseRate))} for any cheap stock.`,
          afterCost: "not checked",
          costWords: "Its pass was about how often a 30% jump came within 20 sessions; it had no cost check.",
          base: `Any stock from $1 to under $10: about ${shareWords(num(arm.first?.baseRate))}–${shareWords(num(arm.second?.baseRate))} jumped 30% within 20 sessions (the two halves of history).`,
          caveat: `${shareWords(num(f?.dropRate))} fell 30% too, and the typical (median) flag returned ${pctWords(num(f?.median), 1)}. History is flattered by missing dead companies; the forward record is the final word.`,
          figures: { n: num(f?.n), jumpRate: num(f?.jumpRate), baseJump: num(under10History.base?.whole?.jumpRate), dropRate: num(f?.dropRate), baseDrop: num(under10History.base?.whole?.dropRate), median: num(f?.median) },
        };
      } else if (def.id.startsWith("rule-sweep-buy:")) {
        const ruleId = def.id.split(":")[1];
        const rule = ruleSweepResults.rules.find((x) => x.id === ruleId);
        if (!rule) continue;
        out[def.id] = {
          ...base,
          partPassed: partPassed(def.id, v, rule.verdict === "PASS" && rule.side === "buy"),
          strength: num(rule.t?.min),
          cases: num(rule.months),
          period: `${month(ruleSweepResults.from)} to ${month(ruleSweepResults.to)}`,
          against: "the average stock worth $1 billion or more",
          plain: `In ${count(num(rule.months))} past months (${month(ruleSweepResults.from)} to ${month(ruleSweepResults.to)}), the stocks this rule flagged beat the average stock the next month by ${pctWords(num(rule.gap?.whole), 1)} on average; the group was ahead in ${shareWords(num(rule.monthsAhead))} of months.`,
          afterCost: "passed",
          costWords: "Its test took off a 0.10% cost on the part of the list that changed each month and it still beat the average stock.",
          base: `The average stock worth $1 billion or more (the comparison itself). A single flagged stock beat it ${shareWords(num(rule.hitRate))} of the time.`,
          caveat: `A single flagged stock beat the average only ${shareWords(num(rule.hitRate))} of the time, and the group's worst month was ${pctWords(num(rule.worstFall), 0)}. Today's survivors flatter rules that pick fallen or wild stocks.`,
          unconfirmed: unconfirmedRule(ruleId),
        };
      }
    } catch {
      /* a results file that cannot be read gives no line, so the signal opens no window */
    }
  }
  return out;
}

export type ContextLine = { name: string; registerId: string; verdict: string; why: string; line: string; /** The plain answer to "up or down?" (context never answers it). */ answer?: string };

/** Tests shown beside the windows as context only: they never open or rank a window. */
export function contextLines(verdicts: Readonly<Record<string, VerdictLite | undefined>>): ContextLine[] {
  const three = earningsBeatResults.byK.find((x) => x.k === 3);
  const calls = optionsLeanResults.cells.find((x) => x.id === "calls-20");
  return [
    {
      name: "Heavy call buying (top fifth of stocks by call share)",
      registerId: "2026-12-05-options-lean-history",
      verdict: calls?.afterCost && !calls.afterCost.pass ? "did not pass after a 0.5% cost" : String(verdicts["2026-12-05-options-lean-history"]?.verdict ?? "–"),
      why: "Before costs these stocks beat the same-day average over 20 sessions; after a 0.5% trading cost they did not. Until 2026-12-07 it opened windows in the leans-up group; it no longer opens or ranks any.",
      line: calls ? `Before costs: ${pctWords(num(calls.whole?.mean), 2)} on average against the same-day average stock. After the cost: first half ${pctWords(num(calls.afterCost?.first?.mean), 2)}, second half ${pctWords(num(calls.afterCost?.second?.mean), 2)}.` : "–",
      answer: "Cannot tell you: after costs, these stocks did about as well as any optionable stock.",
    },
    {
      name: "Unusual call clusters (the options feed's top bought-side clusters)",
      registerId: "2026-12-07-unusual-clusters-forward",
      verdict: String(verdicts["2026-12-07-unusual-clusters-forward"]?.verdict ?? "–"),
      why: "Untested: a forward record started 2026-12-07 and has decided nothing. It never opens or ranks a window.",
      line: "See the Options tab for today's clusters.",
      answer: "Cannot tell you yet: untested.",
    },
    {
      name: "House members' disclosed stock buys",
      registerId: "2026-12-07-congress-trades-history",
      verdict: String(verdicts["2026-12-07-congress-trades-history"]?.verdict ?? "–"),
      why: "Tested on 2022–2026 disclosures: bought after the disclosure, they did not beat SPY or their sector fund after cost. Shown on stock cards as context only.",
      line: "See Politicians' trades.",
      answer: "Cannot tell you: after these buys, the stock did about as well as SPY.",
    },
    {
      name: "News events (contracts and awards, FDA, share offerings)",
      registerId: "2026-12-07-news-press-events-forward",
      verdict: String(verdicts["2026-12-07-news-press-events-forward"]?.verdict ?? "–"),
      why: "Untested: a forward record started 2026-12-08 and has decided nothing.",
      line: "See the News tab.",
      answer: "Cannot tell you yet: untested.",
    },
    {
      name: "Drivers counts (how many readings lean up or down)",
      registerId: "2026-12-07-drivers-readings-history",
      verdict: String(verdicts["2026-12-07-drivers-readings-history"]?.verdict ?? "–"),
      why: "A description of the stock, not a forecast: the price readings behind the counts did not pass their history test.",
      line: "See a stock's Drivers panel.",
      answer: "Cannot tell you: description only.",
    },
    {
      name: "Beat analysts' forecast in each of the last three reports",
      registerId: "2026-12-02-earnings-beat",
      verdict: String(verdicts["2026-12-02-earnings-beat"]?.verdict ?? "–"),
      why: "It passed, but it predicts beating a forecast, not the share price rising.",
      line: `Such companies beat the next forecast ${shareWords(three?.beat)} of the time (${three?.n ?? "–"} quarters) against ${shareWords(earningsBeatResults.baseRate)} for every company.`,
    },
    {
      name: "Earnings inside a window",
      registerId: "2026-12-07-catalyst-range-coverage",
      verdict: String(verdicts["2026-12-07-catalyst-range-coverage"]?.verdict ?? "–"),
      why: "None of the window signals' tests left report weeks out, so a report does not close a window; it is flagged on the card because prices swing wider in report weeks.",
      line: EARNINGS_HEADLINE,
    },
    {
      name: "Short squeeze setup score",
      registerId: "2026-12-07-squeeze-setup-history",
      verdict: String(verdicts["2026-12-07-squeeze-setup-history"]?.verdict ?? "–"),
      why: "It gives calibrated chances of big moves both up and down; it is not a buy signal, so it is not used here.",
      line: `See the Short squeeze watch for its chances. ${testedOn("squeeze").short}`,
    },
    {
      name: "Short squeeze score, version 2",
      registerId: "2026-12-07-squeeze-v2-history",
      verdict: String(verdicts["2026-12-07-squeeze-v2-history"]?.verdict ?? "–"),
      why: "Like version 1, it gives chances of big moves, not a direction, so it is not used here.",
      line: `See the Short squeeze watch, where both versions are shown side by side. ${testedOn("squeeze").short}`,
    },
    {
      name: "Catalysts ranked by expected move size",
      registerId: "2026-12-07-catalyst-size-history",
      verdict: String(verdicts["2026-12-07-catalyst-size-history"]?.verdict ?? "–"),
      why: "It ranks how big a report-day move tends to be, not which way it goes, so it never opens or ranks a window.",
      line: "See the Catalysts calendar.",
    },
    {
      name: "12-1 momentum (strongest tenth over the 12 months to a month ago, rule B1)",
      registerId: "2026-12-02-rule-sweep",
      verdict: (() => { const b1 = ruleSweepResults.rules.find((r) => r.id === "B1"); return b1 ? `${b1.verdict.toLowerCase()} (rule B1 alone)` : "–"; })(),
      why: "The rule sweep tested it on the site's own history and this rule did not clear the bar, so it never opens or ranks a window.",
      line: (() => { const b1 = ruleSweepResults.rules.find((r) => r.id === "B1"); return b1 ? `Its flagged stocks beat the average stock by ${pctWords(b1.gap?.whole ?? null, 2)} a month over ${b1.months ?? "–"} months.` : "–"; })(),
    },
    {
      name: "Drift after an earnings jump (post-earnings drift)",
      registerId: "2026-12-02-entry-after-earnings-gap",
      verdict: String(verdicts["2026-12-02-entry-after-earnings-gap"]?.verdict ?? "–"),
      why: "Buying after a report-day jump did not pass on the site's history; a version confirmed by revenue has not been tested here, so neither is used.",
      line: "See What works for what the test found.",
    },
    {
      name: "Monthly picks (the picks engine)",
      registerId: "2026-12-02-picks-engine",
      verdict: String(verdicts["2026-12-02-picks-engine"]?.verdict ?? "–"),
      why: "Its highest-ranked stocks did not beat the average stock on its registered test.",
      line: "Never used to open or rank a window.",
    },
    {
      name: "Explosive board, after-earnings gaps, below-the-line swings, cutting winners",
      registerId: "2026-12-06-explosive-h1-days-to-cover",
      verdict: String(verdicts["2026-12-06-explosive-h1-days-to-cover"]?.verdict ?? "–"),
      why: "Their history tests did not pass (or are still forward records), so they are never used here.",
      line: "See their own tabs for what each test found.",
    },
  ];
}
