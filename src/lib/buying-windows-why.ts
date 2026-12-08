// Buying windows: "Why it's here", five short labelled lines per window, each from data the site already stores.
// Pure: no network, no database, no clock. buying-windows.server.ts (loadWindowFacts) reads the stored rows the facts
// come from; the page passes the earnings date from the Catalysts index it already reads.
//
// WHAT IT IS. An explanation of why the window opened and what the stored evidence says, never a reason to buy: it
// adds no Up/Down claim of its own (the plain answer stays the registered test's, answerOf in buying-windows.ts).
// Every figure names its date or source; a figure that could not be read says "not read", never a guess.
import { COST, MISSING, BASE_CLOSES, closeReasons, pctWords, shareWords, shortDate, signalDef, timeLeftWords, zoneWords, type Evidence, type Leg, type RecordCell } from "./buying-windows.ts";
import { ordinal } from "./ordinal.ts";
import { sessionsBetween } from "./nyse-calendar.ts";

export const NOT_READ = "not read";

/** The figure that fired an Under $10 flag, from its stored forward row (estimates kind cheap-a / cheap-b). */
export type TriggerFacts = {
  /** The flag's session. */
  day: string;
  close: number | null;
  /** Close over the close 20 sessions earlier, minus one. */
  ret20: number | null;
  /** The day's dollar volume over its prior 20-session average. */
  volumeMultiple: number | null;
  /**
   * Place on the arm's list that day (1 = strongest). The list holds only NEW names: a stock flagged by the arm in the
   * 19 sessions before is not listed again (cheap-forward.server.ts), so this is a place among the new names, not
   * among the whole group.
   */
  rank: number | null;
  /** Stocks in the $1-to-$10 group that day. */
  group: number | null;
  /** Stocks the arm's rule picked that day before repeats were dropped (arm B: the top tenth by 20-session return). */
  picked?: number | null;
  /** New names the arm listed that day (the ones `rank` counts among). */
  listed?: number | null;
};

/** The business-growth row (Under $10 growth lists), as stored on its newest session. */
export type GrowthFacts = {
  day: string | null;
  latestEnd: string | null;
  revenue: number | null;
  yoyLo: number | null;
  yoyHi: number | null;
  rises: number | null;
  /** The range the cut (rounded) quarterly figures allow for `rises`; optional on older fixtures. */
  risesLo?: number | null;
  risesHi?: number | null;
  steps: number | null;
  cash: number | null;
  burn: number | null;
  runway: number | null;
  noBurn: boolean | null;
  /** Headlines in the 14 days before that session, scored. */
  news: { count: number; positive: number; negative: number; lean: string } | null;
};

/** The Under $10 context row (chart digest, SEC filings, FINRA), as the context step stored it. */
export type ContextFacts = {
  fromHigh: number | null;
  fromLow: number | null;
  dollarVolume20: number | null;
  volumeTrend: number | null;
  shortShare: number | null;
  shortDay: string | null;
  shareGrowth: number | null;
  splitNoCompare: boolean;
  offerings365: number | null;
  concernHits: number | null;
  listingNotice: string | null;
  chartAt: string | null;
};

/** The Short squeeze watch row for the stock. */
export type SqueezeFacts = { day: string | null; siPctOut: number | null; daysToCover: number | null; settlement: string | null; score: number | null };

/** Everything the "why" lines read for one instrument. Absent parts were not stored for it. */
export type WhyFacts = { triggers?: Record<string, TriggerFacts> | null; growth?: GrowthFacts | null; context?: ContextFacts | null; squeeze?: SqueezeFacts | null };

/** An Under $10 arm's own forward record (register 2026-12-02-cheap-stock-jump), as the Under $10 page keeps it. */
export type ArmForward = { written: number | null; graded: number | null; jumpRate: number | null; dropRate: number | null; status: string | null; statusNote: string | null };

export type WhyInput = {
  leg: Pick<Leg, "signalId" | "opened" | "endsOn" | "zone" | "spark" | "last" | "lastDay" | "baseUp" | "baseR">;
  evidence: Evidence | null | undefined;
  /** The page's own record of this signal's windows (store.record.signals). */
  windowRecord?: RecordCell | null;
  /** Null: the facts were looked for and none was stored for this instrument. Undefined: they could not be read. */
  facts: WhyFacts | null | undefined;
  armForward?: ArmForward | null;
  /** The next earnings date from the Catalysts index: null when the index has none within 45 days; undefined when it was not read. */
  earnings?: { date: string; confirmed: boolean } | null;
  today: string;
};

export type WhyKey = "trigger" | "record" | "company" | "against" | "close";
export type WhyLine = { key: WhyKey; label: string; text: string; details: string[] };

export const WHY_LABELS: Record<WhyKey, string> = {
  trigger: "What opened it",
  record: "What this signal has done before",
  company: "This company, now",
  against: "What argues against it",
  close: "What would close it",
};

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** "$2.06", "$184M", "$1.2B": prices to the cent, larger sums rounded. */
export function usdWords(x: number | null | undefined): string {
  if (!ok(x)) return MISSING;
  const a = Math.abs(x);
  const sign = x < 0 ? "−" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`;
  if (a >= 1e4) return `${sign}$${Math.round(a / 1e3)}K`;
  return `${sign}$${a.toFixed(2)}`;
}

/** The return over the `n` closes up to index `i` of the chart's closes, or null. */
function runOver(closes: readonly number[], i: number, n: number): { r: number; from: number } | null {
  if (i - n < 0 || i >= closes.length) return null;
  const a = closes[i - n];
  const b = closes[i];
  return a > 0 && b > 0 ? { r: b / a - 1, from: a } : null;
}

/** The index of the opening close in the mini chart's closes (they end at lastDay), or null when it has scrolled off. */
export function openIndex(leg: WhyInput["leg"]): number | null {
  const back = sessionsBetween(leg.opened, leg.lastDay);
  const i = leg.spark.length - 1 - back;
  return i >= 0 && i < leg.spark.length ? i : null;
}

/** The plain average of the last 50 closes on the chart, and whether the newest is below it. Null under 50 closes. */
export function below50(spark: readonly number[]): { avg: number; last: number; below: boolean } | null {
  if (spark.length < 50) return null;
  const tail = spark.slice(-50);
  const avg = tail.reduce((a, b) => a + b, 0) / 50;
  const last = spark[spark.length - 1];
  return { avg, last, below: last < avg };
}

/** "between −22% and +17%" or "+21%" for a growth range. */
function rangeWords(lo: number | null, hi: number | null): string {
  if (!ok(lo) && !ok(hi)) return MISSING;
  if (!ok(lo) || !ok(hi) || Math.abs(hi - lo) < 0.01) return pctWords(ok(hi) ? hi : lo, 0);
  return `between ${pctWords(lo, 0)} and ${pctWords(hi, 0)}`;
}

/** Line 1: the trigger, exactly. */
function triggerLine(i: WhyInput): WhyLine {
  const { leg, evidence: e } = i;
  const t = i.facts?.triggers?.[leg.signalId] ?? null;
  const def = signalDef(leg.signalId);
  const at = openIndex(leg);
  const details: string[] = [];
  let text: string;
  const chartRun = at != null ? runOver(leg.spark, at, 20) : null;
  if (leg.signalId === "cheap-arm-b") {
    const r = t?.ret20 ?? chartRun?.r ?? null;
    const from = t && ok(t.close) && ok(t.ret20) ? t.close / (1 + t.ret20) : chartRun?.from ?? null;
    // The rank counts only the day's NEW names (repeats within 19 sessions are dropped), so it is never a place among
    // the whole group: say the top tenth it is in, and its place among the new names.
    const top = t && ok(t.group) && t.group > 0 ? `in the top tenth${ok(t.picked) ? ` (${t.picked.toLocaleString("en-US")})` : ""} of the ${t.group.toLocaleString("en-US")} stocks from $1 to under $10 that day` : "in the top tenth of stocks from $1 to under $10 that day";
    const place = t && ok(t.rank) ? `${top}; ${ordinal(t.rank)} strongest of the ${ok(t.listed) ? `${t.listed} ` : ""}new names on the list` : "its place on the list: not read";
    const move = ok(r) ? `${r >= 0 ? "Up" : "Down"} ${pctWords(Math.abs(r), 1).slice(1)}` : `Change ${NOT_READ}`;
    text = `${move} over 20 sessions to the ${shortDate(leg.opened)} close of ${usdWords(t?.close ?? leg.zone.anchor)}, ${place}.`;
    if (ok(from)) details.push(`The 20-session run is measured from ${usdWords(from)}, the close 20 sessions before ${shortDate(leg.opened)}${t ? "" : " (worked out from the chart's closes)"}.`);
    if (t && ok(t.rank)) details.push("Names the list already carried in the 19 sessions before are not listed again, so its exact place among the whole group is not stored.");
  } else if (leg.signalId === "cheap-arm-a") {
    const place = t && ok(t.rank) ? `${ordinal(t.rank)} by volume of the ${ok(t.listed) ? `${t.listed} ` : ""}new names on the list` : "its place on the list: not read";
    text = `Closed at its highest in 63 sessions on ${shortDate(leg.opened)} at ${usdWords(t?.close ?? leg.zone.anchor)}, on ${ok(t?.volumeMultiple) ? `${t!.volumeMultiple!.toFixed(1)}x` : NOT_READ} its usual dollar volume; ${place}.`;
  } else {
    text = `${e?.name ?? def?.name ?? leg.signalId} named it on Today's board for the ${shortDate(leg.opened)} close of ${usdWords(leg.zone.anchor)}. The figure that fired it is not stored with the window.`;
  }
  // A short run inside a longer fall reads very differently from a steady climb: say which this is.
  if (at != null && at >= 40) {
    const long = runOver(leg.spark, at, at);
    if (long && chartRun && chartRun.r > 0 && long.r < 0) details.push(`Over the ${at + 1} closes on the chart up to that day it was ${pctWords(long.r, 0)}: this 20-session run is a rebound inside a longer fall, not a steady climb.`);
    else if (long) details.push(`Over the ${at + 1} closes on the chart up to that day it was ${pctWords(long.r, 0)}.`);
  }
  if (t) details.push(`Source: the Under $10 list written after the ${shortDate(t.day)} close (Yahoo daily closes).`);
  return { key: "trigger", label: WHY_LABELS.trigger, text, details };
}

/** "3 of 12 rose more than the 0.5% cost ..." for one signal's windows so far (the page's own record). */
export function windowRecordWords(c: RecordCell | null | undefined): string {
  if (!c || !c.opened) return "None of this signal's windows has been recorded yet.";
  if (!c.graded) return `${c.opened} of this signal's windows recorded; none has reached its end yet, so there is no result.`;
  const rose = c.hit != null ? Math.round(c.hit * c.graded) : null;
  return `${c.opened} recorded, ${c.graded} ended: ${rose ?? MISSING} of ${c.graded} rose by more than the ${(COST * 100).toFixed(1)}% cost (usual for the same instruments over the same length: ${shareWords(c.base)}); ${shareWords(c.beatSpy)} beat SPY after cost. Raw results, not yet enough to judge.`;
}

/** Line 2: what the signal has done before, from its registered test, and its forward records so far. */
function recordLine(i: WhyInput): WhyLine {
  const e = i.evidence;
  const f = e?.figures;
  const details: string[] = [];
  let text: string;
  if (!e) text = `The test's result: ${NOT_READ}.`;
  else if (f && ok(f.jumpRate) && ok(f.baseJump)) {
    text = `In ${ok(f.n) ? f.n.toLocaleString("en-US") : MISSING} past flags (${e.period}), ${shareWords(f.jumpRate)} jumped 30% within 20 sessions against ${shareWords(f.baseJump)} for any cheap stock; ${shareWords(f.dropRate)} fell 30% against ${shareWords(f.baseDrop)}; the typical (median) flag returned ${pctWords(f.median, 1)}.`;
    details.push(e.costWords ?? "No after-cost check.");
  } else {
    text = e.plain;
    if (e.costWords) details.push(e.costWords);
  }
  if (e) details.push(`Status: ${statusLabel(e)} (register ${e.registerId}).`);
  if (e?.caveat) details.push(e.caveat);
  const a = i.armForward;
  if (a && (i.leg.signalId === "cheap-arm-a" || i.leg.signalId === "cheap-arm-b")) {
    details.push(`Its own forward record, the final word: ${ok(a.written) ? a.written : MISSING} flags written, ${ok(a.graded) ? a.graded : MISSING} graded${ok(a.jumpRate) ? `, ${shareWords(a.jumpRate)} jumped 30%` : ""}${ok(a.dropRate) ? `, ${shareWords(a.dropRate)} fell 30%` : ""}${a.statusNote ? ` (${a.statusNote})` : ""}.`);
  } else if (i.leg.signalId === "cheap-arm-a" || i.leg.signalId === "cheap-arm-b") details.push(`Its own forward record: ${NOT_READ}.`);
  details.push(`This page's windows from this signal: ${windowRecordWords(i.windowRecord)}`);
  return { key: "record", label: WHY_LABELS.record, text, details };
}

/** Line 3: the company now. The text is the three things most asked about; every read figure is in the details. */
function companyLine(i: WhyInput, kindIsStock: boolean): WhyLine {
  if (!kindIsStock) return { key: "company", label: WHY_LABELS.company, text: "Not a company: no business figures apply.", details: [] };
  const g = i.facts?.growth ?? null;
  const c = i.facts?.context ?? null;
  const s = i.facts?.squeeze ?? null;
  const t = i.facts?.triggers?.[i.leg.signalId] ?? null;
  const facts = i.facts;
  const nr = (what: string) => `${what}: ${NOT_READ}`;
  const revenue = g && ok(g.revenue) ? `revenue ${usdWords(g.revenue)} in the quarter to ${shortDate(g.latestEnd)}, ${rangeWords(g.yoyLo, g.yoyHi)} on a year earlier${ok(g.rises) && ok(g.steps) && g.steps > 0 ? ` (rose in ${ok(g.risesLo) && ok(g.risesHi) && g.risesHi !== g.risesLo ? `${g.risesLo} to ${g.risesHi}` : g.rises} of the last ${g.steps} quarters)` : ""}` : nr("revenue");
  const runway = g ? (g.noBurn ? `operating cash flow positive (no burn)${ok(g.cash) ? `, ${usdWords(g.cash)} cash` : ""}` : ok(g.runway) ? `${usdWords(g.cash)} cash, about ${g.runway.toFixed(g.runway < 10 ? 1 : 0)} quarters at the latest quarter's burn of ${usdWords(g.burn)}` : nr("cash runway")) : nr("cash runway");
  const earnings = i.earnings === undefined ? nr("next earnings") : i.earnings === null ? "no earnings date in the next 45 days on the Catalysts calendar" : `next earnings ${shortDate(i.earnings.date)} (${i.earnings.confirmed ? "confirmed" : "estimated"})${i.earnings.date <= i.leg.endsOn && i.earnings.date >= i.today ? ", inside the window" : ""}`;
  const dilution = c ? (c.splitNoCompare ? "share count: split, can't compare" : `shares ${ok(c.shareGrowth) ? `${pctWords(c.shareGrowth, 0)} in a year` : "change not read"}${ok(c.offerings365) ? `, ${c.offerings365} offering paper${c.offerings365 === 1 ? "" : "s"} filed in a year` : ""}`) : NOT_READ;
  const short = s && (ok(s.siPctOut) || ok(s.daysToCover)) ? `short interest ${shareWords(s.siPctOut)} of shares, ${ok(s.daysToCover) ? s.daysToCover.toFixed(1) : MISSING} days to cover (settled ${shortDate(s.settlement)})${ok(s.score) ? `; squeeze setup score ${s.score.toFixed(1)} (it gives chances of big moves both ways, not a direction)` : ""}` : c && ok(c.shortShare) ? `short sales ${shareWords(c.shortShare)} of off-exchange volume on ${shortDate(c.shortDay)} (a flow figure, not short interest); short interest: ${NOT_READ}` : NOT_READ;
  const volume = `${t && ok(t.volumeMultiple) ? `${t.volumeMultiple.toFixed(1)}x its usual dollar volume on the day it opened` : "volume on the day it opened: not read"}${c && ok(c.dollarVolume20) ? `; about ${usdWords(c.dollarVolume20)} a day traded over 20 sessions` : ""}`;
  const news = g?.news ? (g.news.count ? `${g.news.count} headline${g.news.count === 1 ? "" : "s"} naming it in 14 days: ${g.news.positive} lean positive, ${g.news.negative} negative (as of ${shortDate(g.day)})` : `no headlines naming it in the 14 days to ${shortDate(g.day)}`) : nr("headlines");
  const range = c && (ok(c.fromHigh) || ok(c.fromLow)) ? `${pctWords(c.fromHigh, 0)} from its 52-week high close, ${pctWords(c.fromLow, 0)} from its low${c.chartAt ? ` (chart read ${shortDate(c.chartAt.slice(0, 10))})` : ""}` : NOT_READ;
  const details = [
    `Business (Under $10 growth row, ${g?.day ? shortDate(g.day) : NOT_READ}): ${revenue}; ${runway}.`,
    `Catalysts: ${earnings}.`,
    `Dilution (SEC filings): ${dilution}.`,
    `Short interest and squeeze reading: ${short}.`,
    `Volume: ${volume}.`,
    `News: ${news}.`,
    `Price against its 52-week range: ${range}.`,
    "Sector or peer move that day: not read (no sector feed is read for windows).",
  ];
  if (facts === undefined) details.unshift("The stored company figures could not be read just now.");
  const first = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  return { key: "company", label: WHY_LABELS.company, text: `${first(revenue)}; ${runway}; ${earnings}.`, details };
}

/** Line 4: the honest risks from the same data. */
function againstLine(i: WhyInput, kindIsStock: boolean): WhyLine {
  const out: string[] = [];
  const e = i.evidence;
  const f = e?.figures;
  if (f && ok(f.dropRate)) out.push(`In the test, ${shareWords(f.dropRate)} of flags fell 30% within 20 sessions${ok(f.baseDrop) ? `, against ${shareWords(f.baseDrop)} for any cheap stock` : ""}.`);
  else if (e?.tier === 2) out.push("Its test found more sharp falls than usual as well as more sharp rises.");
  if (f && ok(f.median) && f.median < 0) out.push(`The typical (median) flag lost ${pctWords(f.median, 1).replace("−", "")} over 20 sessions.`);
  const g = i.facts?.growth ?? null;
  const c = i.facts?.context ?? null;
  if (kindIsStock && g) {
    if (!g.noBurn && ok(g.runway) && g.runway < 4) out.push(`Cash covers about ${g.runway.toFixed(1)} quarters at the latest quarter's burn.`);
    if (ok(g.yoyHi) && g.yoyHi < 0) out.push(`Revenue fell on a year earlier (${rangeWords(g.yoyLo, g.yoyHi)}).`);
  }
  if (kindIsStock && c) {
    if (ok(c.shareGrowth) && c.shareGrowth >= 0.2) out.push(`The share count grew ${pctWords(c.shareGrowth, 0)} in a year (dilution).`);
    else if (ok(c.offerings365) && c.offerings365 > 0) out.push(`${c.offerings365} share-offering paper${c.offerings365 === 1 ? "" : "s"} filed in a year.`);
    if (ok(c.dollarVolume20) && c.dollarVolume20 < 3e6) out.push(`Thin trading: about ${usdWords(c.dollarVolume20)} a day; spreads are not read, but thin stocks usually have wide ones.`);
    if (ok(c.concernHits) && c.concernHits > 0) out.push(`"Going concern" or "substantial doubt" appears in ${c.concernHits} of its own recent filings.`);
    if (c.listingNotice) out.push(`An exchange listing notice was filed on ${shortDate(c.listingNotice)}.`);
  }
  const b = below50(i.leg.spark);
  if (b?.below) out.push(`The last close, ${usdWords(b.last)}, is below its 50-day average of ${usdWords(b.avg)}.`);
  if (ok(i.leg.baseUp) && i.leg.baseUp < 0.3) out.push(`Before it opened, only ${shareWords(i.leg.baseUp)} of its ${baseHorizon(i.leg)}-session stretches rose by more than ${(COST * 100).toFixed(1)}% (average ${pctWords(i.leg.baseR ?? null, 1)}).`);
  const text = out.length ? out.slice(0, 2).join(" ") : "None of the figures read flags a risk; the ones not read are marked above.";
  return { key: "against", label: WHY_LABELS.against, text, details: out.slice(2) };
}

/** Line 5: what would close it, and the zone in one sentence. */
function closeLine(i: WhyInput): WhyLine {
  const reasons = closeReasons(i.leg);
  return { key: "close", label: WHY_LABELS.close, text: `Ends ${shortDate(i.leg.endsOn)} (${timeLeftWords(i.today, i.leg.endsOn)}). ${zoneWords(i.leg.zone, signalDef(i.leg.signalId)?.closesBelow ?? false)}`, details: ["It closes at the first of:", ...reasons.map((r) => `${r.charAt(0).toUpperCase()}${r.slice(1)}.`)] };
}

/** The five lines for one window. `kind` is the instrument's kind (company figures only for stocks). */
export function whyLines(i: WhyInput, kind: "stock" | "fund" | "future" | "coin" = "stock"): WhyLine[] {
  const stock = kind === "stock";
  return [triggerLine(i), recordLine(i), companyLine(i, stock), againstLine(i, stock), closeLine(i)];
}

/** One honest status for an evidence line, from the ledger: a part pass says so (never "passed" beside "passed in part"). */
export function statusLabel(e: Pick<Evidence, "verdict" | "partPassed" | "afterCost"> & { part?: string | null }): string {
  const v = String(e.verdict ?? "");
  if (e.afterCost === "failed") return "Tested: no edge after costs";
  if (/^passed in part$/i.test(v)) return e.partPassed ? `Its part passed${e.part ? ` (${e.part})` : ""}; the test as a whole passed in part` : "Its part did not pass (the test passed in part)";
  if (/^passed$/i.test(v)) return "Passed a registered test";
  return v ? `Ledger: ${v}` : MISSING;
}

/**
 * The stretch length the window's base rate (baseUp, baseR) was measured over, as buying-windows.ts openLegs used it:
 * the window's own horizon in sessions (opened to endsOn), 21 for the monthly rules. The lines used to say
 * "20-session stretches" for every signal, so a 60-session High tight flag window was described with the wrong length
 * (math audit 2026-12-08). Wording only: the figure is unchanged.
 */
export function baseHorizon(leg: Pick<Leg, "signalId"> & Partial<Pick<Leg, "opened" | "endsOn">>): number {
  const def = signalDef(leg.signalId);
  if (def?.monthly) return 21;
  const n = leg.opened && leg.endsOn ? sessionsBetween(leg.opened, leg.endsOn) : 0;
  return n > 0 ? n : (def?.horizonSessions ?? 20);
}

/** The base-rate sentence: what the window's own stock did over the closes the site kept before it opened. */
export function baseWords(leg: Pick<Leg, "baseUp" | "baseR" | "signalId"> & Partial<Pick<Leg, "opened" | "endsOn">>, kind: "stock" | "fund" | "future" | "coin"): string | null {
  if (leg.baseUp == null) return null;
  const h = baseHorizon(leg);
  const what = kind === "coin" ? "coin" : kind === "future" ? "future" : kind === "fund" ? "fund" : "stock";
  const falling = leg.baseR != null && leg.baseR < -0.1;
  return `This ${what}'s own recent record: over the up to ${BASE_CLOSES} daily closes (about ${Math.round(BASE_CLOSES / 21)} months) the site kept before it opened, ${shareWords(leg.baseUp)} of its ${h}-session stretches rose by more than ${(COST * 100).toFixed(1)}%, and the average stretch was ${pctWords(leg.baseR ?? null, 1)} (the stretches overlap).${falling ? " It was falling through most of that span, so this is its recent slide, not a long-run usual." : ""}`;
}

// ------------------------------------------------------------------ stored rows -> facts (used by loadWindowFacts)

const numOr = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x)) ? Number(x) : null);
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);

/** An Under $10 flag row's detail (close, ret20, volumeMultiple, rank) and that session's group size. */
export function triggerOf(day: string, detail: unknown, group: number | null, counts?: { picked: number | null; listed: number | null }): TriggerFacts | null {
  const d = obj(detail);
  if (!d) return null;
  const out: TriggerFacts = { day, close: numOr(d.close), ret20: numOr(d.ret20), volumeMultiple: numOr(d.volumeMultiple), rank: numOr(d.rank), group: group != null && group > 0 ? group : null };
  if (counts) {
    out.picked = counts.picked != null && counts.picked > 0 ? counts.picked : null;
    out.listed = counts.listed != null && counts.listed > 0 ? counts.listed : null;
  }
  return out;
}

/** The growth base row's Facts and news Lean for one symbol. */
export function growthOf(day: string | null, facts: unknown, news: unknown): GrowthFacts | null {
  const f = obj(facts);
  const n = obj(news);
  if (!f && !n) return null;
  return {
    day,
    latestEnd: typeof f?.latestEnd === "string" ? f.latestEnd : null,
    revenue: numOr(f?.revenue),
    yoyLo: numOr(f?.yoyLo) ?? numOr(f?.yoy),
    yoyHi: numOr(f?.yoyHi) ?? numOr(f?.yoy),
    rises: numOr(f?.rises),
    risesLo: numOr(f?.risesLo),
    risesHi: numOr(f?.risesHi),
    steps: numOr(f?.steps),
    cash: numOr(f?.cash),
    burn: numOr(f?.burn),
    runway: numOr(f?.runway),
    noBurn: typeof f?.noBurn === "boolean" ? f.noBurn : null,
    news: n ? { count: numOr(n.count) ?? 0, positive: numOr(n.positive) ?? 0, negative: numOr(n.negative) ?? 0, lean: String(n.lean ?? "none") } : null,
  };
}

/** The Under $10 context row (cheap-context.ts ContextRow) cut down to what the lines read. */
export function contextOf(row: unknown): ContextFacts | null {
  const r = obj(row);
  if (!r) return null;
  const shares = obj(r.shares);
  const filings = obj(r.filings);
  const concern = obj(r.concern);
  const readAt = obj(r.readAt);
  return {
    fromHigh: numOr(r.fromHigh),
    fromLow: numOr(r.fromLow),
    dollarVolume20: numOr(r.dollarVolume20),
    volumeTrend: numOr(r.volumeTrend),
    shortShare: numOr(r.shortShare),
    shortDay: typeof r.shortDay === "string" ? r.shortDay : null,
    shareGrowth: numOr(shares?.growth),
    splitNoCompare: !!obj(shares?.split),
    offerings365: numOr(filings?.offerings365),
    concernHits: numOr(concern?.hits),
    listingNotice: typeof obj(filings?.listingNotice)?.date === "string" ? (obj(filings?.listingNotice)!.date as string) : null,
    chartAt: typeof readAt?.chart === "string" ? readAt.chart : null,
  };
}

/** A Short squeeze watch row (squeeze.ts SqueezeRow) cut down to what the lines read. */
export function squeezeOf(row: unknown, day: string | null): SqueezeFacts | null {
  const r = obj(row);
  if (!r) return null;
  const si = obj(r.si);
  return { day: typeof r.day === "string" ? r.day : day, siPctOut: numOr(r.siPctOut), daysToCover: numOr(si?.daysToCover), settlement: typeof si?.settlement === "string" ? si.settlement : null, score: numOr(r.score) };
}

/** An Under $10 arm's kept tally (cheap-forward.ts ArmTally) cut down. */
export function armForwardOf(a: unknown): ArmForward | null {
  const r = obj(a);
  if (!r) return null;
  return { written: numOr(r.written), graded: numOr(r.graded), jumpRate: numOr(r.jumpRate), dropRate: numOr(r.dropRate), status: typeof r.status === "string" ? r.status : null, statusNote: typeof r.statusNote === "string" ? r.statusNote : null };
}
