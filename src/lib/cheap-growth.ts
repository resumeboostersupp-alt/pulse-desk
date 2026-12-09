// Business growth and headlines for the "Under $10" page, fixed by register entry
// 2026-12-02-cheap-growth-forward. Pure: no network, no database.
//
// cheap-growth.server.ts reads each cheap company's filed figures from the Nasdaq
// site API and its headlines from Yahoo's per-company feed, then hands the raw
// answers here to be parsed, turned into plain facts, sorted into the three arms,
// and, once outcomes exist, scored.
//
// Figures source, learned 2026-12-02 with a handful of requests (fixtures in
// src/lib/cheap-growth-fixtures/):
//   /api/company/{SYMBOL}/financials?frequency=2  quarterly income statement, balance
//     sheet and cash flow, the last FOUR quarters only, newest first, headed
//     "Quarterly Ending:" M/D/YYYY. Money as "$62,425" or "-$45,950", in thousands
//     of dollars (no unit is stated; checked against the revenue page below).
//     Missing values are "--". A company with nothing on file answers data: null.
//   /api/company/{SYMBOL}/revenue?limit=1  revenue by quarter for three fiscal years.
//     This gives the fifth and older quarters the statements lack. Values at or over
//     $1 million are CUT (not rounded) to whole millions: $61,897 thousand shows as
//     "$61(m)"; under $1 million they are exact ("$856,000"). The quarter's month
//     labels are wrong for a company whose fiscal year does not end in December, so
//     each quarter's end is read from the EPS row's date, "($0.11) (03/31/2026)",
//     and a value without that date is not used.
// Because the fifth quarter is known only to a whole million, every revenue figure
// is held as a range, and an arm counts a stock only when its rule holds over the
// whole range; a stock the range leaves undecided is "unclear" and not flagged.
//
// Customer counts are not in any free structured filing data; revenue stands in.
import { compareCells, monthCells, mulberry32, placeboDraw, type Cell, type Comparison, type Obs, type Outcome } from "./cheap-screen.ts";
import { baseCells, baseTally, closeOn, closesAfter, type BaseAggregate, type BaseRecord, type BaseTally } from "./cheap-forward.ts";
import { headlineClause, rangeNote, type CloserRead } from "./revgrowth-card.ts";

export const GROWTH_RULE = {
  registerId: "2026-12-02-cheap-growth-forward",
  /** Arm G: latest quarter at least 25% above the same quarter a year earlier, */
  gYoY: 0.25,
  /** revenue rose quarter on quarter in at least 3 of the last 4 quarters, */
  gRises: 3,
  /** and trailing four-quarter revenue of at least $10 million. */
  gTtmMin: 10e6,
  /** Arm E: trailing four-quarter revenue under $10 million, */
  eTtmMax: 10e6,
  /** the latest quarter at least double the same quarter a year earlier (or first revenue in the last four quarters), */
  eMultiple: 2,
  /** and cash covering at least four quarters of the latest quarter's operating cash burn. */
  eRunwayQuarters: 4,
  /** Arm N: in G or E, at least 3 headlines in the last 14 days, net positive word score. */
  nMinHeadlines: 3,
  nWindowDays: 14,
  /** Figures older than this at the flag are not used. */
  maxFigureAgeDays: 200,
  /** Outcome: any close in the next 60 sessions at least 30% above (JUMP) or below (fall) the flag-day close. */
  horizon: 60,
  jump: 0.3,
  drop: 0.3,
  /** Three arms, so the bar is 2.4 standard errors, from month blocks. */
  seBar: 2.4,
  returnSeSlack: 1,
  placeboDraws: 200,
  placeboBeat: 0.95,
  placeboBroken: 0.1,
  bootDraws: 1000,
  /** Judged once per arm at 200 flagged stocks over at least 120 sessions, or on 2027-12-31; VOID under 80. */
  target: 200,
  minSessions: 120,
  deadline: "2027-12-31",
  voidUnder: 80,
  /** Collector housekeeping, not part of the test: a company's figures are re-read at most once a week. */
  rereadDays: 7,
} as const;

/** G, E and N are the registered arms. F is N with the headline score's sign flipped, kept for N's check. */
export type GrowthArm = "G" | "E" | "N" | "F";

export const GROWTH_KINDS: Record<GrowthArm, string> = { G: "cheap-growth-g", E: "cheap-growth-e", N: "cheap-growth-n", F: "cheap-growth-nflip" };
export const GROWTH_BASE_KIND = "cheap-growth-base";
/** Seed for the forward bootstrap, fixed with the register entry. */
export const GROWTH_SEED = 20261203;

export const GROWTH_ARMS: Array<{ id: "G" | "E" | "N"; label: string; blurb: string }> = [
  { id: "G", label: "Growing revenue", blurb: "Latest quarter's revenue at least 25% above a year earlier, up on the quarter before in at least 3 of the last 4 quarters, and at least $10 million over the last four quarters." },
  { id: "E", label: "Early revenue, with cash to get there", blurb: "Under $10 million of revenue over the last four quarters, but the latest quarter at least double a year earlier or the first revenue in the last four quarters, and cash for at least four quarters at the latest quarter's burn." },
  { id: "N", label: "Either of those, with good news", blurb: "In one of the two lists above, with at least 3 headlines in the last 14 days and more positive than negative business words in them." },
];

// ------------------------------------------------------------------ parsing

/** A money cell as a number of dollars (before any table unit) and the width the source cut it to (0 = exact). */
export type Money = { value: number; step: number };

/**
 * "$62,425", "-$45,950", "($1,234)", "$44(m)", "$1.5(b)", "$856,000". Null for
 * "--", "N/A", "" or anything else. Brackets around the whole figure mean negative;
 * a trailing "(m)", "(b)" or "(k)" is a unit, and the figure is then cut to its last digit.
 */
export function parseMoney(raw: unknown): Money | null {
  if (typeof raw !== "string") return null;
  let s = raw.replace(/\s+/g, "");
  if (!s || s === "--" || /^n\/?a$/i.test(s)) return null;
  let mult = 1;
  const unit = s.match(/\(([mbk])\)$/i);
  if (unit) {
    mult = { m: 1e6, b: 1e9, k: 1e3 }[unit[1].toLowerCase() as "m" | "b" | "k"];
    s = s.slice(0, -unit[0].length);
  }
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith("-")) {
    neg = !neg;
    s = s.slice(1);
  }
  s = s.replace(/^\$/, "").replace(/,/g, "");
  if (s.startsWith("-")) {
    neg = !neg;
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const decimals = s.includes(".") ? s.split(".")[1].length : 0;
  const value = Number(s) * mult * (neg ? -1 : 1);
  return { value, step: mult > 1 ? mult / 10 ** decimals : 0 };
}

/** "9/30/2026" or "09/30/2026" to "2026-09-30"; null otherwise. */
export function usDate(raw: unknown): string | null {
  const m = typeof raw === "string" ? raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/) : null;
  if (!m) return null;
  const iso = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return Number.isFinite(Date.parse(`${iso}T00:00:00Z`)) ? iso : null;
}

export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** The statements are in thousands of dollars. */
export const STATEMENT_UNIT = 1000;

type Table = { headers?: Record<string, unknown>; rows?: Array<Record<string, unknown>> | null } | null | undefined;

/** Column key ("value2"...) to period end, from a table's "Quarterly Ending:" header. */
function columns(table: Table): Array<{ key: string; end: string }> {
  const out: Array<{ key: string; end: string }> = [];
  for (const [key, v] of Object.entries(table?.headers ?? {})) {
    if (key === "value1") continue;
    const end = usDate(v);
    if (end) out.push({ key, end });
  }
  return out;
}

function rowOf(table: Table, label: string): Record<string, unknown> | null {
  return (table?.rows ?? []).find((r) => typeof r?.value1 === "string" && r.value1.trim().toLowerCase() === label.toLowerCase()) ?? null;
}

/** Thousands-of-dollars cell to dollars. */
function cell(row: Record<string, unknown> | null, key: string): number | null {
  const m = row ? parseMoney(row[key]) : null;
  return m ? m.value * STATEMENT_UNIT : null;
}

/** `debt`: short-term debt (with the current part of long-term debt) plus long-term debt; a "--" beside a reported
 * cash figure counts as none. Null when the balance sheet has no cash figure for the quarter. */
export type StatementQuarter = { end: string; revenue: number | null; cash: number | null; shortTerm: number | null; ocf: number | null; debt?: number | null; /** Gross profit, read since 2026-12-07 for the page's margin line; no arm reads it. */ grossProfit?: number | null };

/** The quarterly statements answer, oldest quarter first. Null when the source has nothing for the company. */
export function parseStatements(body: unknown): StatementQuarter[] | null {
  const data = (body as { data?: Record<string, Table> | null } | null)?.data;
  if (!data || typeof data !== "object") return null;
  const income = data.incomeStatementTable;
  const balance = data.balanceSheetTable;
  const flow = data.cashFlowTable;
  const byEnd = new Map<string, StatementQuarter>();
  const at = (end: string) => {
    const q = byEnd.get(end) ?? { end, revenue: null, cash: null, shortTerm: null, ocf: null };
    byEnd.set(end, q);
    return q;
  };
  const rev = rowOf(income, "Total Revenue");
  const gross = rowOf(income, "Gross Profit");
  for (const c of columns(income)) {
    at(c.end).revenue = cell(rev, c.key);
    at(c.end).grossProfit = cell(gross, c.key);
  }
  const cash = rowOf(balance, "Cash and Cash Equivalents");
  const sti = rowOf(balance, "Short-Term Investments");
  const std = rowOf(balance, "Short-Term Debt / Current Portion of Long-Term Debt");
  const ltd = rowOf(balance, "Long-Term Debt");
  for (const c of columns(balance)) {
    const q = at(c.end);
    q.cash = cell(cash, c.key);
    q.shortTerm = cell(sti, c.key);
    q.debt = q.cash == null || (!std && !ltd) ? null : (cell(std, c.key) ?? 0) + (cell(ltd, c.key) ?? 0);
  }
  const ocf = rowOf(flow, "Net Cash Flow-Operating");
  for (const c of columns(flow)) at(c.end).ocf = cell(ocf, c.key);
  const out = [...byEnd.values()].sort((a, b) => (a.end < b.end ? -1 : 1));
  return out.length ? out : null;
}

export type PageQuarter = { end: string; revenue: Money };

const MONTHS = /^(january|february|march|april|may|june|july|august|september|october|november|december)\b/i;

/**
 * The revenue page: each month block's Revenue cell, dated by the EPS cell under
 * it in the same column. Oldest first. [] when the page has nothing.
 */
export function parseRevenuePage(body: unknown): PageQuarter[] {
  const table = (body as { data?: { revenueTable?: Table } | null } | null)?.data?.revenueTable;
  const rows = table?.rows ?? [];
  const keys = Object.keys(table?.headers ?? {}).filter((k) => k !== "value1");
  const out = new Map<string, PageQuarter>();
  let inMonth = false;
  let pending: Record<string, Money | null> = {};
  for (const r of rows) {
    const label = typeof r?.value1 === "string" ? r.value1.trim() : "";
    if (MONTHS.test(label)) {
      inMonth = true;
      pending = {};
      continue;
    }
    if (/^totals?$/i.test(label)) {
      inMonth = false;
      continue;
    }
    if (!inMonth) continue;
    if (label === "Revenue") for (const k of keys) pending[k] = parseMoney(r[k]);
    else if (label === "EPS") {
      for (const k of keys) {
        const money = pending[k];
        const end = usDate(typeof r[k] === "string" ? ((r[k] as string).match(/\((\d{1,2}\/\d{1,2}\/\d{4})\)/)?.[1] ?? null) : null);
        if (money && end) out.set(end, { end, revenue: money });
      }
    }
  }
  return [...out.values()].sort((a, b) => (a.end < b.end ? -1 : 1));
}

/** Revenue as a range of dollars: exact figures have lo === hi. */
export type Range = { lo: number; hi: number };
export type QuarterFig = { end: string; revenue: Range | null; exact: boolean };
export type Figures = {
  quarters: QuarterFig[];
  /** The newest statement quarter's cash, short-term investments and operating cash flow, in dollars. */
  balance: { end: string; cash: number | null; shortTerm: number | null; ocf: number | null } | null;
  /** True when a quarter on both pages agreed with the statements being in thousands; null when none overlapped. */
  unitsChecked: boolean | null;
  problem: string | null;
};

/** Ends within this many days are the same quarter (28 vs 29 February, a 52-53 week year). */
const SAME_QUARTER_DAYS = 10;

/** Statements first (exact); the revenue page fills older quarters as cut ranges. */
export function mergeFigures(statements: StatementQuarter[] | null, page: PageQuarter[]): Figures | null {
  if (!statements?.length && !page.length) return null;
  const quarters: QuarterFig[] = [];
  let checked: boolean | null = null;
  for (const s of statements ?? []) quarters.push({ end: s.end, revenue: s.revenue == null ? null : { lo: s.revenue, hi: s.revenue }, exact: true });
  for (const p of page) {
    const range: Range = { lo: p.revenue.value, hi: p.revenue.value + p.revenue.step };
    const same = quarters.find((q) => Math.abs(daysBetween(q.end, p.end)) <= SAME_QUARTER_DAYS);
    if (same) {
      if (same.exact && same.revenue) {
        // The statements' figure must fall in the page's cut range, or match an exact page figure,
        // with $1,000 of slack for the statements' own rounding. Exact (under $1 million) figures are
        // checked too, so the small companies arm E looks at are not left unchecked.
        const fits = same.revenue.lo >= range.lo - STATEMENT_UNIT && same.revenue.lo <= range.hi + STATEMENT_UNIT;
        checked = checked === false ? false : fits;
      }
      if (!same.revenue) same.revenue = range;
      continue;
    }
    quarters.push({ end: p.end, revenue: range, exact: p.revenue.step === 0 });
  }
  quarters.sort((a, b) => (a.end < b.end ? -1 : 1));
  const newest = statements?.length ? statements[statements.length - 1] : null;
  return {
    quarters,
    balance: newest ? { end: newest.end, cash: newest.cash, shortTerm: newest.shortTerm, ocf: newest.ocf } : null,
    unitsChecked: checked,
    problem: checked === false ? "the two Nasdaq pages disagree on the size of the figures" : null,
  };
}

// ------------------------------------------------------------------ facts

export type Facts = {
  /** End of the newest quarter with revenue. */
  latestEnd: string;
  /** Days from that quarter's end to the day the facts are for. */
  ageDays: number;
  revenue: number;
  yearAgo: number | null;
  /** Year-on-year growth of the latest quarter: point (from the low ends) and the range the cut figures allow. */
  yoy: number | null;
  yoyLo: number | null;
  yoyHi: number | null;
  /** Quarter-on-quarter rises in the last four steps (needs five consecutive quarters). */
  rises: number | null;
  risesLo: number | null;
  risesHi: number | null;
  steps: number;
  /** Trailing four-quarter revenue (four consecutive quarters). */
  ttm: number | null;
  ttmLo: number | null;
  ttmHi: number | null;
  /** Revenue first reported in the last four quarters: every earlier quarter on file was nil. */
  firstRevenue: boolean;
  /** Cash and equivalents plus short-term investments, at the newest balance sheet. */
  cash: number | null;
  /** The latest quarter's operating cash outflow; 0 when operating cash flow was positive. */
  burn: number | null;
  /** Quarters of cash at that burn; null when there is no burn or no figures. */
  runway: number | null;
  /** True when operating cash flow was zero or positive, so there is no burn. */
  noBurn: boolean;
  exact: boolean;
};

const rangeOf = (q: QuarterFig | undefined): Range | null => q?.revenue ?? null;
/** A quarter's revenue, with "not reported" read as nil, for first-revenue detection only. */
const nil = (q: QuarterFig) => !q.revenue || q.revenue.hi <= 0;

/** Facts for a company as of `day`. Null when there is no revenue figure at all. */
export function computeFacts(figs: Figures, day: string): Facts | null {
  const qs = figs.quarters.filter((q) => q.end <= day);
  const withRev = qs.filter((q) => q.revenue);
  const latest = withRev[withRev.length - 1];
  if (!latest) return null;
  const li = qs.indexOf(latest);
  const L = latest.revenue!;
  const ya = qs.find((q) => {
    const gap = daysBetween(q.end, latest.end);
    return gap >= 365 - 20 && gap <= 365 + 20;
  });
  const Y = rangeOf(ya);
  let yoy: number | null = null;
  let yoyLo: number | null = null;
  let yoyHi: number | null = null;
  if (Y && Y.lo > 0) {
    yoy = L.lo / Y.lo - 1;
    yoyLo = L.lo / Y.hi - 1;
    yoyHi = L.hi / Y.lo - 1;
  } else if (Y && Y.hi > 0) {
    yoy = null;
    yoyLo = L.lo / Y.hi - 1;
    yoyHi = Infinity;
  }
  // The consecutive tail ending at the latest quarter (each gap 75 to 105 days), at most five quarters.
  const tail: QuarterFig[] = [latest];
  for (let k = li - 1; k >= 0 && tail.length < 5; k--) {
    const gap = daysBetween(qs[k].end, tail[0].end);
    if (gap < 75 || gap > 105) break;
    tail.unshift(qs[k]);
  }
  let rises: number | null = null;
  let risesLo: number | null = null;
  let risesHi: number | null = null;
  let steps = 0;
  if (tail.length >= 2) {
    rises = 0;
    risesLo = 0;
    risesHi = 0;
    for (let k = 1; k < tail.length; k++) {
      const a = tail[k - 1].revenue;
      const b = tail[k].revenue;
      if (!a || !b) {
        rises = risesLo = risesHi = null;
        break;
      }
      steps += 1;
      if (b.lo > a.lo) rises += 1;
      if (b.lo > a.hi) risesLo += 1;
      if (b.hi > a.lo) risesHi += 1;
    }
    if (rises == null) steps = 0;
  }
  const four = tail.slice(-4);
  let ttm: number | null = null;
  let ttmLo: number | null = null;
  let ttmHi: number | null = null;
  if (four.length === 4 && four.every((q) => q.revenue)) {
    ttmLo = four.reduce((s, q) => s + q.revenue!.lo, 0);
    ttmHi = four.reduce((s, q) => s + q.revenue!.hi, 0);
    ttm = ttmLo;
  }
  const earlier = qs.filter((q) => q.end < (four.length === 4 ? four[0].end : latest.end));
  const firstRevenue = four.length === 4 && earlier.length > 0 && earlier.every(nil) && four.some((q) => q.revenue && q.revenue.lo > 0);
  // For a company with first revenue, a quarter in the four not reported is read as nil (the frozen
  // first-revenue choice), so arm E's under-$10-million test can still be made.
  if (ttm == null && firstRevenue) {
    ttmLo = four.reduce((s, q) => s + (q.revenue?.lo ?? 0), 0);
    ttmHi = four.reduce((s, q) => s + (q.revenue?.hi ?? 0), 0);
    ttm = ttmLo;
  }
  const b = figs.balance && figs.balance.end <= day ? figs.balance : null;
  const cash = b && b.cash != null ? b.cash + (b.shortTerm ?? 0) : null;
  const ocf = b?.ocf ?? null;
  const burn = ocf == null ? null : ocf < 0 ? -ocf : 0;
  const noBurn = burn === 0;
  const runway = cash != null && burn != null && burn > 0 ? cash / burn : null;
  return {
    latestEnd: latest.end,
    ageDays: daysBetween(latest.end, day),
    revenue: L.lo,
    yearAgo: Y ? Y.lo : null,
    yoy,
    yoyLo,
    yoyHi,
    rises,
    risesLo,
    risesHi,
    steps,
    ttm,
    ttmLo,
    ttmHi,
    firstRevenue,
    cash,
    burn,
    runway,
    noBurn,
    exact: tail.every((q) => q.exact) && (!ya || ya.exact),
  };
}

export type Tri = "yes" | "no" | "unclear";

const all = (xs: Tri[]): Tri => (xs.includes("no") ? "no" : xs.every((x) => x === "yes") ? "yes" : "unclear");
const any = (xs: Tri[]): Tri => (xs.includes("yes") ? "yes" : xs.every((x) => x === "no") ? "no" : "unclear");
/** A condition over a range: yes when it holds at both ends' worst case, no when it fails at the best case. */
const atLeast = (lo: number | null, hi: number | null, bar: number): Tri => (lo == null || hi == null ? "no" : lo >= bar ? "yes" : hi < bar ? "no" : "unclear");

/** Figures fit to use on `day`: present, not older than 200 days, and the two pages agree. */
export function usable(f: Facts | null, figs: Figures | null): f is Facts {
  return !!f && !!figs && !figs.problem && f.ageDays >= 0 && f.ageDays <= GROWTH_RULE.maxFigureAgeDays;
}

/** Arm G: growing revenue. */
export function armG(f: Facts): Tri {
  const R = GROWTH_RULE;
  return all([atLeast(f.yoyLo, f.yoyHi, R.gYoY), atLeast(f.risesLo, f.risesHi, R.gRises), atLeast(f.ttmLo, f.ttmHi, R.gTtmMin)]);
}

/** Cash covering at least four quarters of the latest quarter's operating burn. No burn covers any number of quarters. */
export function runwayOk(f: Facts): Tri {
  if (f.cash == null || f.burn == null) return "no";
  if (f.burn === 0) return f.cash >= 0 ? "yes" : "no";
  return f.cash >= GROWTH_RULE.eRunwayQuarters * f.burn ? "yes" : "no";
}

/** Arm E: early revenue, with cash to get there. */
export function armE(f: Facts): Tri {
  const R = GROWTH_RULE;
  const small: Tri = f.ttmLo == null || f.ttmHi == null ? "no" : f.ttmHi < R.eTtmMax ? "yes" : f.ttmLo >= R.eTtmMax ? "no" : "unclear";
  // Latest quarter at least double the same quarter a year earlier, with some revenue now.
  let doubled: Tri = "no";
  if (f.yoyLo != null && f.yoyHi != null && f.revenue > 0) doubled = atLeast(f.yoyLo + 1, f.yoyHi + 1, R.eMultiple);
  else if (f.yearAgo === 0 && f.revenue > 0) doubled = "yes";
  return all([small, any([doubled, f.firstRevenue ? "yes" : "no"]), runwayOk(f)]);
}

// ------------------------------------------------------------------ headlines

export type NewsItem = { title: string; url: string; date: string };

const unescape = (s: string) =>
  s
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

/** Items of Yahoo's per-company RSS feed: title, link and publication time. Repeated titles are kept once. */
export function parseYahooRss(xml: string): NewsItem[] {
  const out: NewsItem[] = [];
  const seen = new Set<string>();
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = m[1];
    const title = unescape(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
    const url = unescape(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? "");
    const when = Date.parse(unescape(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? ""));
    if (!title || !/^https?:\/\//.test(url) || !Number.isFinite(when)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title, url, date: new Date(when).toISOString() });
  }
  return out;
}

/**
 * The frozen headline word lists (register 2026-12-02-cheap-growth-forward: "list
 * frozen in code before the first row"). Any change is a dated amendment that
 * restarts arm N's count. Words are matched whole, case-insensitive, once per
 * headline each; a phrase matches as a run of whole words and is matched FIRST,
 * longest first, and its words are then used up, so "record low" counts once as
 * bad (not also as "record"), and "raises guidance" counts once (not also as
 * "raises"). Crude by design: it does not see negation ("no recall"), sarcasm or
 * which company a word is about.
 */
export const POSITIVE_WORDS: readonly string[] = Object.freeze([
  "beat", "beats", "tops", "exceeds", "record", "growth", "grows", "grew", "surge", "surges", "soar", "soars", "jumps",
  "rises", "raises", "raised", "upgrade", "upgraded", "upgrades", "contract", "contracts", "award", "awarded", "wins",
  "won", "partnership", "partners", "agreement", "order", "orders", "approval", "approved", "approves", "clearance",
  "launch", "launches", "launched", "expands", "expansion", "profit", "profitable", "profitability", "milestone",
  "breakthrough", "strong", "accelerates", "outperform", "bullish", "buyback", "revenue growth", "raises guidance",
  "narrows loss", "narrower loss",
]);

export const NEGATIVE_WORDS: readonly string[] = Object.freeze([
  "miss", "misses", "missed", "falls", "plunge", "plunges", "slump", "slumps", "sinks", "tumbles", "drops", "downgrade",
  "downgraded", "downgrades", "lawsuit", "sued", "probe", "investigation", "subpoena", "fraud", "layoff", "layoffs",
  "cuts", "delay", "delays", "delayed", "halt", "halted", "recall", "bankruptcy", "default", "delisting", "deficiency",
  "dilution", "offering", "warning", "warns", "loss", "losses", "weak", "resigns", "restatement", "rejects", "rejected",
  "fails", "failed", "bearish", "shortfall", "going concern", "class action", "lowers guidance",
  "record low", "record loss", "court order", "profit warning",
]);

const normal = (title: string) => ` ${title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

/** Phrases (several words) from both lists, longest first, with their sign. */
const PHRASES: ReadonlyArray<readonly [string, 1 | -1]> = [
  ...POSITIVE_WORDS.filter((w) => w.includes(" ")).map((w) => [w, 1] as const),
  ...NEGATIVE_WORDS.filter((w) => w.includes(" ")).map((w) => [w, -1] as const),
].sort((a, b) => b[0].length - a[0].length);
const SINGLE_POS = POSITIVE_WORDS.filter((w) => !w.includes(" "));
const SINGLE_NEG = NEGATIVE_WORDS.filter((w) => !w.includes(" "));
const hits = (text: string, words: readonly string[]) => words.reduce((n, w) => n + (text.includes(` ${w} `) ? 1 : 0), 0);

/** One headline's score: positive words minus negative words, phrases first. */
export function headlineScore(title: string): number {
  let t = normal(title);
  let score = 0;
  for (const [p, sign] of PHRASES) {
    if (!t.includes(` ${p} `)) continue;
    score += sign;
    // Words in the lists are plain letters and spaces, so the phrase needs no escaping.
    t = t.replace(new RegExp(`(?<= )${p}(?= )`, "g"), "|");
  }
  return score + hits(t, SINGLE_POS) - hits(t, SINGLE_NEG);
}

export type Lean = { count: number; net: number; positive: number; negative: number; lean: "positive" | "negative" | "even" | "none" };

/** Headlines in the 14 days up to `at` (an ISO time), scored and summed. */
export function newsLean(items: NewsItem[], at: string, sign: 1 | -1 = 1): Lean {
  const end = Date.parse(at);
  const start = end - GROWTH_RULE.nWindowDays * 86400000;
  let count = 0;
  let net = 0;
  let positive = 0;
  let negative = 0;
  for (const it of items) {
    const t = Date.parse(it.date);
    if (!(t > start && t <= end)) continue;
    count += 1;
    const s = sign * headlineScore(it.title);
    net += s;
    if (s > 0) positive += 1;
    if (s < 0) negative += 1;
  }
  return { count, net, positive, negative, lean: count === 0 ? "none" : net > 0 ? "positive" : net < 0 ? "negative" : "even" };
}

/** Arm N: in G or E, at least 3 headlines in 14 days, net positive. */
export const armN = (inGE: boolean, lean: Lean | null): boolean => inGE && !!lean && lean.count >= GROWTH_RULE.nMinHeadlines && lean.net > 0;
/** N with the score's sign flipped: the same, net negative. */
export const armNFlipped = (inGE: boolean, lean: Lean | null): boolean => inGE && !!lean && lean.count >= GROWTH_RULE.nMinHeadlines && lean.net < 0;

// ------------------------------------------------------------------ plain words

const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;

/**
 * The revenue clause, the cash clause and the headline clause, as one plain sentence. `card` (the growth cards pass it;
 * owner 2026-12-08) says what a growth range is, never calls a jump of ten times or more a growth rate, and takes the
 * headline clause from one rule (revgrowth-card.ts headlineClause). Without it the sentence is as it always was.
 */
export function growthSummary(f: Facts | null, lean: Lean | null, card?: { closer: CloserRead | null }): string {
  const parts: string[] = [];
  if (!f) parts.push("No usable revenue figures");
  else {
    let rev: string;
    if (f.revenue <= 0 && !f.firstRevenue) rev = "No revenue reported in the latest quarter";
    else if (f.firstRevenue) rev = "First revenue reported in the last four quarters";
    else if (f.yoy != null && f.yearAgo != null) {
      // A rounded ("$3(m)") figure is a range, and so is the change: say both ends. f.yoy alone is the low-over-low
      // figure, the most generous end when the year-ago quarter is rounded down (ALEC showed "about 5329%" for 3972-5329%).
      const lo = f.yoyLo, hi = f.yoyHi;
      const ranged = !f.exact && lo != null && hi != null && Number.isFinite(lo) && Number.isFinite(hi) && pct(lo) !== pct(hi);
      if (card && lo != null && lo >= 9) rev = "Revenue more than 10 times a year ago (a jump from a small or one-off quarter, not a growth rate)";
      else if (ranged && lo >= 0.005) rev = `Revenue up ${pct(lo)} to ${pct(hi)} on a year ago${card ? rangeNote(lo, hi) : ""}`;
      else if (ranged && hi <= -0.005) rev = `Revenue down ${pct(hi)} to ${pct(lo)} on a year ago`;
      else if (ranged) rev = `Revenue between down ${pct(lo)} and up ${pct(hi)} on a year ago`;
      else {
        const about = f.exact ? "" : "about ";
        rev = Math.abs(f.yoy) < 0.005 ? "Revenue flat on a year ago" : `Revenue ${f.yoy > 0 ? "up" : "down"} ${about}${pct(f.yoy)} on a year ago`;
      }
    } else if (f.yearAgo === 0) rev = "Revenue up from nil a year ago";
    else rev = "No year-ago quarter to compare";
    // With rounded ("$3(m)") quarters a step can be a rise or a fall within the rounding: say the sure count and the
    // possible count (risesLo to risesHi) rather than the low-end count alone, which could claim a rise the figures do not show.
    const risesWords = f.risesLo != null && f.risesHi != null && f.risesLo !== f.risesHi ? `${f.risesLo} to ${f.risesHi}` : `${f.rises}`;
    if (f.rises != null && f.steps > 0) rev += `, rising in ${risesWords} of the last ${f.steps} quarter${f.steps === 1 ? "" : "s"}`;
    parts.push(rev);
    if (f.cash == null || f.burn == null) parts.push("cash figures missing");
    else if (f.noBurn) parts.push("no cash burn in the latest quarter");
    else if (f.runway != null) {
      const q = f.runway;
      parts.push(q < 1 ? "cash covers less than one quarter at the current burn" : q > 40 ? "cash covers more than 40 quarters at the current burn" : `cash covers about ${Math.round(q)} quarter${Math.round(q) === 1 ? "" : "s"} at the current burn`);
    }
  }
  if (card) parts.push(headlineClause(lean, card.closer));
  else if (!lean) parts.push("headlines not read");
  else if (lean.count === 0) parts.push("no headlines in the last 14 days");
  else parts.push(`${lean.count} recent headline${lean.count === 1 ? "" : "s"}, ${lean.lean === "positive" ? "leaning positive" : lean.lean === "negative" ? "leaning negative" : "with no lean either way"}`);
  return `${parts.join("; ")}.`;
}

/** How old the figures are, for display beside the summary. */
export const ageNote = (f: Facts): string => `Figures for the quarter to ${f.latestEnd}, ${f.ageDays} days old.`;

// ------------------------------------------------------------------ forward record

/** Sixty sessions fit in 95 calendar days with weekends and holidays. */
export const GROWTH_DUE_DAYS = 95;
/** A row still without 60 later closes this long after its day is closed as "no price". */
export const GROWTH_GIVE_UP_DAYS = 220;

export const growthDueAt = (day: string): string => `${addDays(day, GROWTH_DUE_DAYS)}T21:30:00.000Z`;
export const growthGivenUp = (day: string, now: Date): boolean => now.getTime() > Date.parse(`${addDays(day, GROWTH_GIVE_UP_DAYS)}T00:00:00Z`);

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/** JUMP / fall over the next 60 closes and the 60th close's return; null until 60 exist. */
export function outcome60(close: number, after: number[]): Outcome | null {
  const H = GROWTH_RULE.horizon;
  if (!ok(close) || after.length < H) return null;
  let jump = false;
  let drop = false;
  for (let k = 0; k < H; k++) {
    if (!ok(after[k])) return null;
    if (after[k] >= close * (1 + GROWTH_RULE.jump)) jump = true;
    if (after[k] <= close * (1 - GROWTH_RULE.drop)) drop = true;
  }
  return { jump, drop, ret: after[H - 1] / close - 1 };
}

type Dated = { days: string[]; closes: number[] };

/** A flag's outcome, graded on the series' own flag-day close (split-safe, as cheap-forward does). */
export function gradeFlag60(day: string, series: Dated | undefined): Outcome | null {
  const own = closeOn(series, day);
  return own == null ? null : outcome60(own, closesAfter(series, day));
}

/** The base with each member's outcome kept, so placebo draws can be made from it. */
export type GrowthBaseAggregate = BaseAggregate & { o: Array<[symbol: string, jump: 0 | 1, drop: 0 | 1, ret: number]> };

/** The whole cheap group on one day, graded once the market has 60 later sessions. */
export function gradeBase60(day: string, members: Array<[symbol: string, close: number]>, series: Map<string, Dated>): GrowthBaseAggregate | null {
  let longest = 0;
  const outs = members.map(([symbol]) => {
    const s = series.get(symbol);
    longest = Math.max(longest, closesAfter(s, day).length);
    return [symbol, gradeFlag60(day, s)] as const;
  });
  if (longest < GROWTH_RULE.horizon) return null;
  const agg: GrowthBaseAggregate = { n: 0, jumps: 0, drops: 0, sum: 0, rets: [], missing: 0, o: [] };
  for (const [symbol, o] of outs) {
    if (!o) {
      agg.missing += 1;
      continue;
    }
    const r = Math.round(o.ret * 1e4) / 1e4;
    agg.n += 1;
    if (o.jump) agg.jumps += 1;
    if (o.drop) agg.drops += 1;
    agg.sum += o.ret;
    agg.rets.push(r);
    agg.o.push([symbol, o.jump ? 1 : 0, o.drop ? 1 : 0, r]);
  }
  return agg;
}

export type GrowthFlag = { arm: GrowthArm; symbol: string; day: string; outcome: Outcome | null; noPrice?: boolean; ageDays?: number | null };

/**
 * The last flag day an arm is judged on: the first base session by which 200
 * graded flags exist over at least 120 written sessions; failing that, once the
 * deadline has passed, the last day whose grading was due by the deadline.
 */
export function growthDecisionEnd(gradedFlagDays: string[], baseDays: string[], today: string): string | null {
  const R = GROWTH_RULE;
  const perDay = new Map<string, number>();
  for (const d of gradedFlagDays) perDay.set(d, (perDay.get(d) ?? 0) + 1);
  const lastDue = addDays(R.deadline, -GROWTH_DUE_DAYS);
  let total = 0;
  let sessions = 0;
  for (const day of [...new Set(baseDays)].sort()) {
    if (day > lastDue) break;
    sessions += 1;
    total += perDay.get(day) ?? 0;
    if (total >= R.target && sessions >= R.minSessions) return day;
  }
  return today >= R.deadline ? lastDue : null;
}

const passes = (c: Comparison | null): boolean =>
  !!c && c.z != null && c.z >= GROWTH_RULE.seBar && c.avg != null && c.baseAvg != null && c.retSe != null && c.avg - c.baseAvg >= -GROWTH_RULE.returnSeSlack * c.retSe;

export type GrowthVerdict = "NOT YET" | "PASS" | "NO EDGE" | "VOID";

export type GrowthPlacebo = { draws: number; beaten: number | null; p95: number | null; cleared: number; broken: boolean };

export type Judgement = { verdict: Exclude<GrowthVerdict, "NOT YET">; end: string; n: number; comparison: Comparison | null; placebo: GrowthPlacebo | null; note: string };

/**
 * One arm judged once on its flags and base up to `end`: the jump rate must beat
 * the base by 2.4 standard errors (month blocks) with the average 60-session
 * return not more than one standard error below the base's; the excess must be at
 * least as large as 95% of 200 random draws from the same days' group, and if
 * more than 10% of draws clear the pass rule the harness is broken: VOID.
 */
export function judgeArm(
  obs: Obs[],
  base: Array<{ day: string; agg: GrowthBaseAggregate | null }>,
  end: string,
  seed: number,
  draws: number = GROWTH_RULE.placeboDraws,
  bootDraws: number = GROWTH_RULE.bootDraws,
): Judgement {
  const R = GROWTH_RULE;
  const mine = obs.filter((o) => o.day <= end);
  const theBase = base.filter((b) => b.day <= end);
  if (mine.length < R.voidUnder) return { verdict: "VOID", end, n: mine.length, comparison: null, placebo: null, note: `only ${mine.length} graded flags, under ${R.voidUnder}` };
  const rng = mulberry32(seed);
  const cells: Map<string, Cell> = baseCells(theBase);
  const comparison = compareCells(monthCells(mine), cells, rng, bootDraws);
  const pools = new Map<string, Obs[]>();
  for (const b of theBase) if (b.agg) pools.set(b.day, b.agg.o.map(([symbol, j, d, ret]) => ({ symbol, day: b.day, jump: j === 1, drop: d === 1, ret })));
  const counts = new Map<string, number>();
  for (const o of mine) counts.set(o.day, (counts.get(o.day) ?? 0) + 1);
  const excesses: number[] = [];
  let cleared = 0;
  for (let d = 0; d < draws; d++) {
    const c = compareCells(monthCells(placeboDraw(pools, counts, rng)), cells, rng, bootDraws);
    if (c.excess != null) excesses.push(c.excess);
    if (passes(c)) cleared += 1;
  }
  excesses.sort((a, b) => a - b);
  const p95 = excesses.length ? excesses[Math.min(excesses.length - 1, Math.ceil(R.placeboBeat * excesses.length) - 1)] : null;
  const beaten = comparison.excess != null && excesses.length ? excesses.filter((x) => comparison.excess! >= x).length / excesses.length : null;
  const clearedShare = draws ? cleared / draws : 0;
  const placebo: GrowthPlacebo = { draws, beaten, p95, cleared: clearedShare, broken: clearedShare > R.placeboBroken };
  if (placebo.broken) return { verdict: "VOID", end, n: mine.length, comparison, placebo, note: `${Math.round(clearedShare * 100)}% of random draws cleared the pass rule, so the harness is broken` };
  const pass = passes(comparison) && beaten != null && beaten >= R.placeboBeat;
  return { verdict: pass ? "PASS" : "NO EDGE", end, n: mine.length, comparison, placebo, note: pass ? "beat the base and the random draws" : "did not clear the bar" };
}

/** Arm N passes only if the same test with the headline score's sign flipped does not. */
export function judgeN(n: Judgement, flipped: Judgement): Judgement {
  if (n.verdict !== "PASS" || flipped.verdict !== "PASS") return n;
  return { ...n, verdict: "NO EDGE", note: "the same test with the headline score flipped also passed, so the news part adds nothing" };
}

export type GrowthTally = {
  id: GrowthArm;
  written: number;
  /** Base sessions written. */
  sessions: number;
  graded: number;
  pending: number;
  noPrice: number;
  jumps: number;
  drops: number;
  jumpRate: number | null;
  dropRate: number | null;
  avg: number | null;
  median: number | null;
  stocks: number;
  /** Age in days of the figures at each flag. */
  ageMedian: number | null;
  ageMax: number | null;
  verdict: GrowthVerdict;
  judgement: Judgement | null;
  statusNote: string;
};

const medianOf = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** An arm's running record, with the stored judgement once there is one. */
export function growthTally(arm: GrowthArm, flags: GrowthFlag[], baseDays: string[], today: string, judged: Judgement | null): GrowthTally {
  const R = GROWTH_RULE;
  const mine = flags.filter((f) => f.arm === arm);
  const graded = mine.filter((f) => f.outcome);
  const n = graded.length;
  const jumps = graded.filter((f) => f.outcome!.jump).length;
  const drops = graded.filter((f) => f.outcome!.drop).length;
  const rets = graded.map((f) => f.outcome!.ret);
  const ages = mine.map((f) => f.ageDays).filter((x): x is number => typeof x === "number");
  const sessions = new Set(baseDays).size;
  const note = judged
    ? `Judged once on flags to ${judged.end}: ${judged.note}`
    : today >= R.deadline
      ? `Deadline ${R.deadline} reached; judged once the last due flags are graded`
      : `${n} of ${R.target} graded flags; ${sessions} of ${R.minSessions} sessions; decided by ${R.deadline} at the latest, void under ${R.voidUnder}`;
  return {
    id: arm,
    written: mine.length,
    sessions,
    graded: n,
    pending: mine.filter((f) => !f.outcome && !f.noPrice).length,
    noPrice: mine.filter((f) => f.noPrice).length,
    jumps,
    drops,
    jumpRate: n ? jumps / n : null,
    dropRate: n ? drops / n : null,
    avg: n ? rets.reduce((s, x) => s + x, 0) / n : null,
    median: medianOf(rets),
    stocks: new Set(graded.map((f) => f.symbol)).size,
    ageMedian: medianOf(ages),
    ageMax: ages.length ? Math.max(...ages) : null,
    verdict: judged ? judged.verdict : "NOT YET",
    judgement: judged,
    statusNote: note,
  };
}

/** The base's running record (same shape as the price arms' base). */
export const growthBaseTally = (base: BaseRecord[]): BaseTally => baseTally(base);
