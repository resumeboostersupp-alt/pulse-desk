// The growth card's top line: "Revenue growth: likely to continue (83 in 100 that next quarter beats a year ago;
// expected +55% to +95%)", its test badge, three reasons, and the base rate for companies like it (owner 2026-12-08;
// research/revgrowth-design.md section 6). Pure: the card's stored quarters and the results file in, words out.
//
// Honesty rules, each tested:
//   - no chance is shown before the history test has been scored (the results file says "not run"): facts only;
//   - firm words only when the registered test passed on SMALL filers (where these cards live); otherwise the words
//     are prefixed "model leans:" and the badge says untested or did not pass (owner: "Rank all, label honestly");
//   - lumpy or tiny-base revenue (Alector's "+4650%") never gets a chance or a trend: it gets a plain sentence;
//   - every reason is a fact from the card's own figures; the model only decides which three are shown first.
import { fmtPct, fmtUsd } from "../components/ui/format.ts";
import { BANDS, FEATURES, cellKey, chain, estimate, lumpyShare, type BaseRate, type Estimate, type FeatureName, type Q, type RevClass } from "./revgrowth.ts";
import type { RevgrowthResults, Verdict } from "./revgrowth-score.ts";
import { readHeadline, summarise } from "./headline-relevance.ts";

export type Badge = "passed" | "untested" | "did not pass";
export type Tone = "supports" | "warns" | "neutral";
export type Reason = { text: string; tone: Tone };

export type Outlook = {
  cls: RevClass;
  badge: Badge;
  badgeTitle: string;
  /** "likely to continue", "at risk of turning negative", "one-off jump from a very small base; not a trend", ... */
  verdict: string;
  /** True only when the words are backed by a passed test on small filers. */
  firm: boolean;
  tone: Tone;
  /** "83 in 100 that next quarter beats a year ago"; null without a scored model or for a lumpy row. */
  chance: string | null;
  /** "expected +55% to +95% on a year ago (8 in 10 past cases fell in a range this wide)". */
  range: string | null;
  /**
   * The range's OWN test badge (under10all, 2026-12-12): the next-quarter range is register entry c and the chance is
   * entry a, each judged on its own, so one badge for the line put "did not pass" (the chance) beside a range that had
   * passed. Null when no range is shown; absent on copies saved before this existed (the card then shows one badge).
   */
  rangeBadge?: Badge | null;
  rangeBadgeTitle?: string | null;
  /**
   * Said under the two readings when they point opposite ways (owner 2026-12-12: Apple read "84 in 100 that next
   * quarter beats a year ago" beside a range of -11% to +5%). Both are estimates of the SAME thing, next quarter's
   * revenue against the same quarter a year earlier, from two separately fitted and separately tested models; the
   * note says so and which of the two passed its test. Null when they agree or either is missing.
   */
  conflict?: string | null;
  yearOn: string | null;
  reasons: Reason[];
  /** The factual record of past companies like it; null until the history has been scored. */
  baseRate: string | null;
  /** The whole line as one sentence, for a title, a screen reader and the sortable column. */
  text: string;
  /** For the "Growth to continue" sort: the chance when there is one, else null (sorted last). */
  sortKey: number | null;
  /** Replaces the "speeding up: ..." chip above the revenue bars when the growth rate is not a trend. */
  notATrend: string | null;
  estimate: Estimate;
};

export type CardQuarter = { end: string; revenue: { lo: number; hi: number } | null };
export type CardFacts = { runway: number | null; noBurn: boolean } | null;

const pct0 = (x: number) => fmtPct(x, 0);
const usd = (x: number) => fmtUsd(x, 1);
const plainPct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;
/**
 * A stored quarter as one figure: exact when the source gave it exactly, else the MIDDLE of its rounded range (the low
 * end of a rounded year-ago quarter would give the most generous growth; the bar labels use the middle too).
 */
export const quartersOf = (qs: readonly CardQuarter[]): Q[] =>
  qs.filter((q) => q?.revenue && Number.isFinite(q.revenue.lo) && Number.isFinite(q.revenue.hi)).map((q) => ({ end: q.end, val: ((q.revenue as { lo: number; hi: number }).lo + (q.revenue as { lo: number; hi: number }).hi) / 2 }));

/** A year-on-year change as a bar label: capped, because "+4650%" from a tiny base reads as a growth rate and is not one. */
export function capGrowth(x: number | null | undefined): string | null {
  if (x == null || !Number.isFinite(x)) return null;
  return x >= 9 ? ">10x" : null;
}

const VERDICT_WORDS: Record<string, Tone> = {
  "likely to continue": "supports",
  "likely to keep growing but slow sharply": "warns",
  "likely to keep growing, pace uncertain": "supports",
  "more likely than not to keep growing": "neutral",
  "at risk of turning negative": "warns",
  "may return to growth": "neutral",
  "likely to keep shrinking": "warns",
};

/** The registered thresholds (design note section 6). */
export function verdictWords(e: Pick<Estimate, "growthNow" | "pGrow" | "pPace">): string | null {
  if (e.pGrow == null || e.growthNow == null) return null;
  if (e.growthNow <= 0) return e.pGrow >= 0.5 ? "may return to growth" : "likely to keep shrinking";
  if (e.pGrow >= 0.8) {
    if (e.pPace != null && e.pPace >= 0.6) return "likely to continue";
    if (e.pPace != null && e.pPace < 0.4) return "likely to keep growing but slow sharply";
    return "likely to keep growing, pace uncertain";
  }
  return e.pGrow >= 0.5 ? "more likely than not to keep growing" : "at risk of turning negative";
}

/**
 * Year-on-year growth k quarters back as the card's BARS show it (the middle of the range a rounded figure allows), so
 * a reason never quotes a figure one point off the bar beside it; from the chain when no bar is given.
 */
export type ShownGrowth = (k: number) => number | null;
const fromChain = (R: readonly number[]): ShownGrowth => (k) => (k + 4 < R.length && R[k + 4] > 0 ? R[k] / R[k + 4] - 1 : null);
const pathWords = (g: ShownGrowth): string => {
  const out: string[] = [];
  for (let k = 2; k >= 0; k--) { const v = g(k); if (v != null) out.push(pct0(v)); }
  return out.join(" → ");
};

/** One fact per feature, in the card's own figures. Null when the figure is not on file or says nothing either way. */
function factFor(f: FeatureName, R: readonly number[], x: readonly number[], shown: ShownGrowth): Reason | null {
  const j = (n: FeatureName) => x[FEATURES.indexOf(n)];
  switch (f) {
    case "runrate": {
      const d = R[0] / R[3] - 1;
      if (Math.abs(d) < 0.02) return { text: `next quarter is compared with ${usd(R[3])}; the latest quarter was about level with that`, tone: "neutral" };
      return d > 0
        ? { text: `the latest quarter (${usd(R[0])}) is already ${plainPct(d)} above the quarter next quarter is compared with (${usd(R[3])})`, tone: "supports" }
        : { text: `the latest quarter (${usd(R[0])}) is ${plainPct(d)} below the quarter next quarter is compared with (${usd(R[3])})`, tone: "warns" };
    }
    case "comp": {
      if (R.length < 8 || !(R[7] > 0)) return null;
      const c = shown(3) ?? R[3] / R[7] - 1;
      if (c >= 0.3) return { text: `comparison gets harder next quarter: a year ago that quarter grew ${plainPct(c)}`, tone: "warns" };
      if (c <= -0.05) return { text: `comparison gets easier next quarter: a year ago that quarter fell ${plainPct(c)}`, tone: "supports" };
      return null;
    }
    case "g0":
    case "hinge": {
      const g = shown(0) ?? R[0] / R[4] - 1;
      if (f === "hinge" && g < 0.5) return null;
      if (f === "hinge") return { text: `growth above 50% a year (${pct0(g)}) rarely holds its pace for long`, tone: "warns" };
      return { text: `revenue is ${g >= 0 ? "up" : "down"} ${plainPct(g)} on the same quarter a year ago`, tone: g > 0 ? "supports" : "warns" };
    }
    case "g1":
    case "g2": {
      const a = j("g0"), b = j("g1"), c = j("g2");
      if (R.length < 7) return null;
      if (a < b && b < c) return { text: `growth has slowed two quarters running: ${pathWords(shown)}`, tone: "warns" };
      if (a > b && b > c) return { text: `growth has picked up two quarters running: ${pathWords(shown)}`, tone: "supports" };
      return { text: `growth over the last three quarters: ${pathWords(shown)}`, tone: "neutral" };
    }
    case "qoq": {
      if (!(R[1] > 0)) return null;
      const d = R[0] / R[1] - 1;
      if (Math.abs(d) < 0.02) return null;
      return { text: `revenue ${d > 0 ? "rose" : "fell"} ${plainPct(d)} from the quarter before`, tone: d > 0 ? "supports" : "warns" };
    }
    case "streak": {
      const n = Math.round(j("streak") * 8);
      if (n >= 4) return { text: `revenue has been above the year before for ${n >= 8 ? "8 or more" : n} quarters in a row`, tone: "supports" };
      if (n === 0) return { text: "revenue is below the same quarter a year ago", tone: "warns" };
      return { text: `revenue has been above the year before for only ${n} quarter${n === 1 ? "" : "s"} so far`, tone: "neutral" };
    }
    case "vol":
      return j("vol") >= 0.3 ? { text: "its growth rate has swung widely from quarter to quarter", tone: "warns" } : j("vol") > 0 && j("vol") <= 0.08 ? { text: "its growth rate has been steady from quarter to quarter", tone: "supports" } : null;
    case "size": {
      const ttm = R[0] + R[1] + R[2] + R[3];
      return ttm < 50e6 ? { text: `a small base: ${usd(ttm)} of revenue in the last four quarters`, tone: "neutral" } : null;
    }
    case "lumpy": {
      const s = lumpyShare(R);
      return s >= 0.4 ? { text: `revenue is uneven: one quarter holds ${plainPct(s)} of the last year's total`, tone: "warns" } : null;
    }
    case "short":
      return R.length < 8 ? { text: `only ${R.length} quarters on file, so its history is short`, tone: "neutral" } : null;
  }
}

/** The order facts are offered in when no model has been fitted (the most telling for "next quarter" first). */
const FACT_ORDER: FeatureName[] = ["runrate", "comp", "g1", "streak", "vol", "qoq", "lumpy", "size", "short", "g0"];

export function reasonsFor(e: Estimate, R: readonly number[], facts: CardFacts, shareGrowth: number | null | undefined, max = 3, shown: ShownGrowth = fromChain(R)): Reason[] {
  if (!e.x) return [];
  const order = e.pushes.length ? e.pushes.map((p) => ({ f: p.feature, push: p.push })) : FACT_ORDER.map((f) => ({ f, push: 0 }));
  const out: Reason[] = [];
  const seen = new Set<string>();
  for (const { f, push } of order) {
    const r = factFor(f, R, e.x, shown);
    if (!r || seen.has(r.text)) continue;
    seen.add(r.text);
    // With a fitted model the tone is the model's push; without one it is the plain reading of the fact.
    out.push(e.pushes.length && Math.abs(push) > 1e-9 ? { text: r.text, tone: push > 0 ? "supports" : "warns" } : r);
    if (out.length >= max) break;
  }
  // Funding is not in the core model (its test is separate); shown as a fact when it is stark.
  if (out.length < max + 1 && facts) {
    if (facts.noBurn) out.push({ text: "no cash burn: operations brought cash in last quarter", tone: "supports" });
    else if (facts.runway != null && facts.runway < 4) out.push({ text: `cash covers ${facts.runway < 1 ? "less than one quarter" : `about ${Math.round(facts.runway)} quarter${Math.round(facts.runway) === 1 ? "" : "s"}`} at the current burn, so growth may need new money`, tone: "warns" });
    else if (facts.runway != null && out.length < max) out.push({ text: `cash covers ${facts.runway > 40 ? "more than 40" : `about ${Math.round(facts.runway)}`} quarters at the current burn`, tone: "supports" });
  }
  if (out.length < max + 1 && shareGrowth != null && Number.isFinite(shareGrowth) && shareGrowth > 0.2) out.push({ text: `the share count rose ${plainPct(shareGrowth)} in a year: growth is being paid for with new shares`, tone: "warns" });
  return out;
}

const nfmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** "Of 1,240 past small companies growing 60-100% with slowing pace, 91% still grew the next quarter; their middle growth rate was +48%." */
export function baseRateWords(b: BaseRate | null | undefined, band: number | null, pace: string, small: boolean, minN = 30): string | null {
  if (!b || band == null || b.n < minN || b.grew == null) return null;
  const who = `${small ? "small companies" : "companies"} ${BANDS[band].label}${pace === "mixed" ? "" : pace === "slowing" ? " with slowing pace" : " and speeding up"}`;
  const bits = [`${Math.round(b.grew * 100)}% were above the year-ago quarter the next quarter`];
  if (b.medianNext != null) bits.push(`their middle growth rate then was ${pct0(b.medianNext)}`);
  if (b.keptPace != null && band >= 2) bits.push(`${Math.round(b.keptPace * 100)}% kept at least half their pace`);
  return `Of ${nfmt(b.n)} past ${who}, ${bits.join("; ")}.`;
}

/** The chance and the middle of the range point opposite ways by more than a hair. */
export function readingsDisagree(e: Pick<Estimate, "pGrow" | "next">): boolean {
  if (e.pGrow == null || !e.next) return false;
  return (e.pGrow >= 0.6 && e.next[1] < 0) || (e.pGrow <= 0.4 && e.next[1] > 0);
}

/**
 * The plain note for a card whose chance and range disagree. They are two models of one outcome (the chance is a
 * yes/no fit, register entry a; the range is a fit of the growth rate with the spread of its past misses, entry c),
 * so they can disagree; the reader is told, and told which one passed its test. No figure is changed.
 */
export function conflictNote(e: Pick<Estimate, "pGrow" | "next" | "x">, chanceBadge: Badge, rangeBadge: Badge | null): string | null {
  if (!readingsDisagree(e) || e.pGrow == null || !e.next) return null;
  const up = e.pGrow >= 0.5;
  const which =
    rangeBadge === "passed" && chanceBadge !== "passed"
      ? "The range passed its test and the chance did not, so the range is the better-tested of the two."
      : chanceBadge === "passed" && rangeBadge !== "passed"
        ? "The chance passed its test and the range did not, so the chance is the better-tested of the two."
        : chanceBadge === "passed"
          ? "Both passed their tests; neither is the firmer."
          : "Neither has passed its test.";
  // The range leans hardest on the latest quarter against the quarter next quarter is compared with; a seasonal
  // business (a holiday quarter) has that gap every year, and the reader should know it is what moved the range.
  const run = e.x ? e.x[FEATURES.indexOf("runrate")] : null;
  const season = up && run != null && run <= -0.1 ? ` The range is pulled down by the latest quarter being ${plainPct(Math.exp(run) - 1)} below the quarter next quarter is compared with; for a business with a strong season that gap comes every year.` : "";
  return `These two readings disagree: the chance says next quarter is ${up ? "more likely than not above" : "more likely than not below"} the same quarter a year ago, while the middle of the range (${pct0(e.next[1])}) is ${up ? "below" : "above"} it. They are two separate estimates of the same thing, each with its own test. ${which}${season}`;
}

const badgeOf = (status: RevgrowthResults["status"], small: Verdict | null | undefined): Badge => (status !== "scored" ? "untested" : small === "passed" ? "passed" : small === "did not pass" ? "did not pass" : "untested");

/**
 * The top line of a growth card. `small` says which base-rate cells and which verdict apply (true on the Under $10
 * cards). Never throws; a company with too few quarters gets a plain "can't tell yet".
 */
export function outlook(args: { quarters: readonly CardQuarter[]; results: RevgrowthResults; small?: boolean; facts?: CardFacts; shareGrowth?: number | null; rounded?: boolean; bars?: ReadonlyArray<{ end: string; yoyLo: number | null; yoyHi: number | null }> | null }): Outlook {
  const small = args.small ?? true;
  const res = args.results;
  const scored = res.status === "scored" ? res.scored : null;
  const qs = quartersOf(args.quarters);
  const R = chain(qs);
  const e = estimate(qs, scored?.model ?? null);
  // The growth figures quoted in words follow the bars on the same card (the middle of a rounded figure's range).
  const ends = [...qs].sort((a, b) => (a.end < b.end ? 1 : -1)).map((q) => q.end);
  const chained = fromChain(R);
  const shown: ShownGrowth = (k) => {
    const bar = k < R.length ? args.bars?.find((b) => b.end === ends[k]) : undefined;
    return bar && bar.yoyLo != null && bar.yoyHi != null && Number.isFinite(bar.yoyLo) && Number.isFinite(bar.yoyHi) ? (bar.yoyLo + bar.yoyHi) / 2 : chained(k);
  };
  const group = small ? "small" : "all";
  const vA = scored ? scored.entries.a[group].verdict : null;
  const vB = scored ? scored.entries.b[group].verdict : null;
  const vC = scored ? scored.entries.c[group].verdict : null;
  const vD = scored ? scored.entries.d[group].verdict : null;
  const badge = badgeOf(res.status, vA);
  const badgeTitle =
    res.status !== "scored"
      ? "Untested: the history test (SEC filings of every US filer from 2012, including companies that later delisted) has been written down but not run yet. Until it has, this line shows facts and no chance."
      : badge === "passed"
        ? `Passed its registered test on small companies: ${res.headline}`
        : badge === "did not pass"
          ? `Did not pass its registered test on small companies (${scored!.entries.a[group].why}). The estimate is shown with its record, not as a firm call.`
          : `Untested on small companies: ${scored!.entries.a[group].why}.`;
  const base: Outlook = { cls: e.cls, badge, badgeTitle, verdict: "", firm: false, tone: "neutral", chance: null, range: null, yearOn: null, reasons: [], baseRate: null, text: "", sortKey: null, notATrend: null, estimate: e };
  const rounded = args.rounded ? " (older quarters are rounded to whole millions, so this uses the middle of each)" : "";

  if (e.cls === "too-few" || e.cls === "no-revenue") {
    base.verdict = e.cls === "no-revenue" ? "no revenue in the latest quarter" : "can't tell yet: fewer than five quarters in a row on file";
    base.text = `Revenue growth: ${base.verdict}.`;
    return base;
  }
  if (e.cls !== "ok") {
    const share = lumpyShare(R);
    const ratio = R[4] > 0 ? R[0] / R[4] : null;
    const jumped = ratio != null && ratio >= 3;
    base.notATrend =
      e.cls === "tiny-base"
        ? `${jumped ? "jump from" : "measured against"} a very small base (${usd(Math.min(R[3], R[4]))} a year ago); not a trend`
        : e.cls === "lumpy"
          ? jumped && R[0] === Math.max(...R.slice(0, 4))
            ? `one-off jump from a very small base (one quarter holds ${plainPct(share)} of the year); not a trend`
            : `lumpy revenue (one quarter holds ${plainPct(share)} of the year); year-on-year changes are not a trend`
          : `${ratio != null && ratio >= 1 ? "more than 10x" : "less than a tenth of"} a year ago: a one-off change, not a trend`;
    base.verdict = base.notATrend;
    base.tone = "warns";
    const lr = scored ? (small ? scored.lumpyRate.small : scored.lumpyRate.all) : null;
    base.baseRate = lr && lr.n >= 30 && lr.grew != null ? `Of ${nfmt(lr.n)} past ${small ? "small " : ""}company-quarters with revenue this lumpy or a base this small, ${Math.round(lr.grew * 100)}% were above the year-ago quarter the next quarter. No chance is estimated for a company like this.` : null;
    base.text = `Revenue growth: ${base.verdict}. Left out of the growth-continuation estimate.${base.baseRate ? ` ${base.baseRate}` : ""}`;
    return base;
  }

  base.reasons = reasonsFor(e, R, args.facts ?? null, args.shareGrowth ?? null, 3, shown);
  base.baseRate = scored ? baseRateWords(scored.baseRates[cellKey(e.band as number, e.pace, small)], e.band, e.pace, small) : null;
  const words = verdictWords(e);
  if (!scored || e.pGrow == null || !words) {
    base.verdict = "not estimated yet";
    base.text = `Revenue growth: not estimated yet (its history test has not run). Now ${pct0(shown(0) ?? (e.growthNow as number))} on a year ago${e.pace === "mixed" ? "" : `, ${e.pace}`}.${rounded}`;
    return base;
  }
  base.firm = badge === "passed";
  base.verdict = base.firm ? words : `model leans: ${words}`;
  base.tone = VERDICT_WORDS[words] ?? "neutral";
  base.sortKey = e.pGrow;
  base.chance = `${Math.round(e.pGrow * 100)} in 100 that next quarter beats a year ago`;
  // A part whose own test did not pass on these companies is still shown, and says so.
  const tag = (v: Verdict | null) => (v === "passed" ? "" : v === "did not pass" ? " (this part did not pass its test)" : " (untested)");
  if (e.pPace != null && words.includes("slow sharply")) base.chance += `; ${Math.round(e.pPace * 100)} in 100 that it keeps half its pace${tag(vB)}`;
  if (e.next) {
    // The basis is in the words themselves: the range is for the same thing the chance is about.
    base.range = `next quarter's revenue against the same quarter a year ago: ${pct0(e.next[0])} to ${pct0(e.next[2])}${tag(vC)}`;
    base.rangeBadge = badgeOf(res.status, vC);
    const c = scored.entries.c[group];
    base.rangeBadgeTitle =
      base.rangeBadge === "passed"
        ? `The expected range passed its own registered test on ${small ? "small companies" : "all companies"} (${c.why}): on history, 8 in 10 next-quarter growth rates fell inside a range drawn this way. It is a range for the growth RATE; the chance beside it is a separate test with its own badge.`
        : base.rangeBadge === "did not pass"
          ? `The expected range did not pass its registered test on ${small ? "small companies" : "all companies"} (${c.why}).`
          : `The expected range is untested on ${small ? "small companies" : "all companies"}: ${c.why}.`;
  }
  base.conflict = conflictNote(e, base.badge, base.rangeBadge ?? null);
  if (e.pYear != null) base.yearOn = `${Math.round(e.pYear * 100)} in 100 that revenue is higher a year on${tag(vD)}`;
  base.text = `Revenue growth: ${base.verdict} (${[base.chance, base.range].filter(Boolean).join("; ")}).${rounded}`;
  return base;
}

// ------------------------------------------------------------------ the summary sentence's two fixes

export type CloserRead = { about: number; good: number; bad: number; neutral: number };

/**
 * The headline clause of the card's summary, from ONE rule where the two agree and with the reason where they differ.
 * The list's lean is a frozen word count over every feed headline (it decides the registered "with good news" list
 * and cannot change); the list under the card reads each headline for whether it is about the company. Owner
 * 2026-12-08: the summary said "6 recent headlines, leaning positive" above a list showing "6 neutral".
 */
export function headlineClause(lean: { count: number; lean: "positive" | "negative" | "even" | "none" } | null, closer: CloserRead | null): string {
  if (!lean) return "headlines not read";
  if (lean.count === 0) return "no headlines in the last 14 days";
  const n = `${lean.count} recent headline${lean.count === 1 ? "" : "s"}`;
  const counted = lean.lean === "positive" ? "leans positive" : lean.lean === "negative" ? "leans negative" : "has no lean";
  if (!closer) return `${n}, ${lean.lean === "positive" ? "leaning positive" : lean.lean === "negative" ? "leaning negative" : "with no lean either way"} by a simple word count`;
  if (closer.about === 0) return `${n}, none about the company itself (a simple word count over all of them ${counted})`;
  const parts = [closer.good ? `${closer.good} good` : "", closer.bad ? `${closer.bad} bad` : "", closer.neutral ? `${closer.neutral} neutral` : ""].filter(Boolean).join(", ");
  const read = closer.good > closer.bad ? "positive" : closer.bad > closer.good ? "negative" : "even";
  const same = read === (lean.lean === "none" ? "even" : lean.lean);
  const about = `${closer.about === lean.count ? "all" : closer.about} about the company`;
  if (same) return `${n}, ${read === "even" ? "no lean either way" : `leaning ${read}`} (${about}: ${parts})`;
  return `${n}: read one by one, the ${closer.about} about the company are ${parts}; the list's simpler word count ${counted} because it counts good and bad words anywhere in any headline`;
}

/** The closer read of the headlines in the `days` up to the feed's read time: the window the frozen lean uses. */
export function closerRead(news: { readAt: string; items: Array<{ title: string; date: string }> } | null | undefined, symbol: string, name: string, days = 14): CloserRead | null {
  if (!news || !Array.isArray(news.items)) return null;
  const end = Date.parse(news.readAt);
  if (!Number.isFinite(end)) return null;
  const start = end - days * 86_400_000;
  const reads = news.items.filter((i) => { const t = Date.parse(i.date); return t > start && t <= end; }).map((i) => readHeadline(i.title, symbol, name));
  const s = summarise(reads);
  return { about: s.about, good: s.good, bad: s.bad, neutral: s.neutral };
}

/** What a growth range in the summary is, said once: the range comes from rounding, and the bar shows its middle. */
export function rangeNote(lo: number | null, hi: number | null): string {
  if (lo == null || hi == null || !Number.isFinite(lo) || !Number.isFinite(hi) || plainPct(lo) === plainPct(hi)) return "";
  return ` (a range because the source gives older quarters only to the nearest $1 million; the bar shows the middle, ≈${pct0((lo + hi) / 2)})`;
}
