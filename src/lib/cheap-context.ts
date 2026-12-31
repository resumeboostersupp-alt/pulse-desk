// Context for the "Under $10" page: facts a reader of cheap stocks wants beside each flagged stock, and the
// movement of the lists themselves. Pure: no network, no database. cheap-context.server.ts reads the sources (in the
// collector step, never on a page view) and the store; this file turns what was read into the figures shown.
//
// DISPLAY ONLY. Nothing here feeds the registered cheap lists (register 2026-12-02-cheap-stock-jump), the growth
// lists (2026-12-02-cheap-growth-forward), their flag rules, their grading or their verdicts. None of these figures
// has been tested as a sign of where a price goes, and the page says so.
//
// Sources (what each digest is built from):
//   chart     query1.finance.yahoo.com /v8/finance/chart/SYM?range=2y&interval=1d&events=split: daily closes and
//             volumes (52-week range, average dollar volume, volume trend), the listing venue, and every split in
//             the two years (a reverse split has numerator < denominator, e.g. "1:12"). Shape checked against one
//             live answer on 2026-12-05.
//   filings   data.sec.gov/submissions/CIK##########.json: the company's filing list (8-K with item numbers, offering
//             forms S-1/S-3/F-1/F-3/424B*, Form 4 count) and the exchange it names. Built from the SEC's documented
//             shape; sec.gov refuses the machine this was written on.
//   shares    the company-facts file already parsed by company-fundamentals.server.ts (shares outstanding per
//             quarter, cash, operating cash flow), reused, not fetched again.
//   concern   efts.sec.gov full-text search for "substantial doubt" and "going concern" in the company's own 10-K and
//             10-Q filings over the last 15 months.
//   insider   insider-filings.server.ts (Form 4): open-market purchases (code P) in the last 91 days.
//   short     cdn.finra.org daily short-sale volume file: short sales as a share of off-exchange volume.
//   options   the stored OCC daily volume (estimates kind "options-day"), read-only.
import { dailyRecord, OPTIONS_RULE, usualFor } from "./options-activity.ts";
import { sessionsBetween } from "./nyse-calendar.ts";
import { itemWords } from "./outside/edgar-search.ts";
import type { BreakoutDigest, FinraDay } from "./cheap-breakout.ts";
import { atsShare, type AtsShare, type SymbolWeeks } from "./outside/finra-ats.ts";
import { fmtSignedPct } from "../components/ui/format.ts";
import { classSafeShares } from "./value/score.ts";
import { countDoubt, type ListedCount } from "./audit31/share-count.ts";
import type { Fundamentals } from "./outside/sec-facts.ts";

const DAY_MS = 86400_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const pos = (x: unknown): x is number => ok(x) && x > 0;
const daysApart = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** Sessions the cheap lists' outcome is judged over, and the move that counts as a jump or a fall. Display copy of CHEAP_RULE. */
export const RUN_HORIZON = 20;
export const RUN_MOVE = 0.3;

// ------------------------------------------------------------------ chart (Yahoo)

export type Split = { day: string; numerator: number; denominator: number; reverse: boolean };

export type ChartDigest = {
  /** The newest daily bar read, and its close. */
  lastDay: string | null;
  last: number | null;
  /** Highest and lowest daily close in the 252 sessions to lastDay (closes, not intraday prices). */
  high52: number | null;
  low52: number | null;
  /** Average close × volume over the last 20 sessions. */
  dollarVolume20: number | null;
  /** Average volume over the last 5 sessions against the 20 before them, minus nothing: 1.0 is the same, 1.5 is half as much again. */
  volumeTrend: number | null;
  /** The venue as Yahoo names it ("NasdaqCM", "NYSE American"). */
  venue: string | null;
  /** Every split in the two years read, oldest first. */
  splits: Split[];
  bars: number;
  /** The last VOLUME_DAYS sessions' [day, volume], for FINRA's week-matched dark-pool share (absent in digests read before 2026-12-07). */
  volumes?: Array<[string, number]>;
};

/** Sessions of daily volume kept per stock: FINRA's Tier 2 weeks run five weeks late and the 4-week share needs three more. */
export const VOLUME_DAYS = 50;

const VENUES: Record<string, string> = {
  NasdaqCM: "Nasdaq Capital Market",
  NasdaqGM: "Nasdaq Global Market",
  NasdaqGS: "Nasdaq Global Select",
  NYSE: "NYSE",
  "NYSE American": "NYSE American",
  NYSEArca: "NYSE Arca",
  "NYSE Arca": "NYSE Arca",
  BATS: "Cboe BZX",
};

/** The chart answer to a digest; null when it is not the known shape or carries no usable bar. */
export function parseChart(json: unknown): ChartDigest | null {
  const r = (json as { chart?: { result?: unknown[] } } | null)?.chart?.result?.[0] as
    | { meta?: { fullExchangeName?: unknown; exchangeName?: unknown }; timestamp?: unknown; indicators?: { quote?: Array<{ close?: unknown; volume?: unknown }> }; events?: { splits?: Record<string, unknown> } }
    | undefined;
  if (!r || !Array.isArray(r.timestamp)) return null;
  const closesRaw = Array.isArray(r.indicators?.quote?.[0]?.close) ? (r.indicators!.quote![0].close as unknown[]) : [];
  const volsRaw = Array.isArray(r.indicators?.quote?.[0]?.volume) ? (r.indicators!.quote![0].volume as unknown[]) : [];
  const days: string[] = [];
  const closes: number[] = [];
  const vols: number[] = [];
  (r.timestamp as unknown[]).forEach((t, k) => {
    const c = closesRaw[k];
    const v = volsRaw[k];
    if (!pos(t) || !pos(c) || !ok(v) || v < 0) return;
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    if (days.length && days[days.length - 1] === day) {
      closes[closes.length - 1] = c;
      vols[vols.length - 1] = v;
      return;
    }
    days.push(day);
    closes.push(c);
    vols.push(v);
  });
  if (!closes.length) return null;
  const year = closes.slice(-252);
  const dv = (from: number, to: number) => {
    let s = 0;
    let n = 0;
    for (let i = Math.max(0, from); i < to; i++) {
      s += closes[i] * vols[i];
      n += 1;
    }
    return n ? s / n : null;
  };
  const avgVol = (from: number, to: number) => {
    let s = 0;
    let n = 0;
    for (let i = Math.max(0, from); i < to; i++) {
      s += vols[i];
      n += 1;
    }
    return n ? s / n : null;
  };
  const n = closes.length;
  const recent = n >= 25 ? avgVol(n - 5, n) : null;
  const before = n >= 25 ? avgVol(n - 25, n - 5) : null;
  const splits: Split[] = [];
  for (const raw of Object.values(r.events?.splits ?? {})) {
    const s = raw as { date?: unknown; numerator?: unknown; denominator?: unknown };
    if (!pos(s?.date) || !pos(s?.numerator) || !pos(s?.denominator)) continue;
    splits.push({ day: new Date(s.date * 1000).toISOString().slice(0, 10), numerator: s.numerator, denominator: s.denominator, reverse: s.numerator < s.denominator });
  }
  splits.sort((a, b) => a.day.localeCompare(b.day));
  const venueRaw = typeof r.meta?.fullExchangeName === "string" ? r.meta.fullExchangeName : typeof r.meta?.exchangeName === "string" ? r.meta.exchangeName : null;
  return {
    lastDay: days[n - 1],
    last: closes[n - 1],
    high52: Math.max(...year),
    low52: Math.min(...year),
    dollarVolume20: n >= 20 ? dv(n - 20, n) : null,
    volumeTrend: recent != null && before != null && before > 0 ? recent / before : null,
    venue: venueRaw ? (VENUES[venueRaw] ?? venueRaw.slice(0, 40)) : null,
    splits,
    bars: n,
    volumes: days.slice(-VOLUME_DAYS).map((d, k, a) => [d, vols[n - a.length + k]] as [string, number]),
  };
}

/** The newest reverse split on or before `today`, or null. */
export const lastReverseSplit = (c: ChartDigest | null | undefined): Split | null => [...(c?.splits ?? [])].reverse().find((s) => s.reverse) ?? null;

// ------------------------------------------------------------------ filings (SEC filing list)

export type FilingRef = { form: string; date: string; url: string | null };
export type FilingsDigest = {
  /** The exchange the SEC's list names ("Nasdaq", "NYSE", "OTC"), or null. */
  exchange: string | null;
  /** 8-Ks in the last 90 days, and the newest with what it reports. */
  eightK90: number;
  lastEightK: (FilingRef & { items: string[] }) | null;
  /** The newest 8-K with item 3.01 (a stock exchange listing notice, e.g. a bid-price deficiency) in the last 365 days. */
  listingNotice: FilingRef | null;
  /** Offering papers in the last 365 days, newest first, at most five: registrations (S-1, S-3, F-1, F-3, with amendments) and prospectuses (424B1 to 424B8). */
  offerings: FilingRef[];
  offerings365: number;
  /** Form 4s filed in the last 91 days (bought, sold or granted: the kinds are read from the documents by the insider reader). */
  form4s91: number;
};

/** Forms that put new shares on offer. A shelf (S-3) may never be used; a 424B prospectus is a sale being made. */
export const OFFERING_FORM = /^(S-1|S-3|F-1|F-3)(\/A)?$|^424B[1-8]$|^S-1MEF$|^S-3MEF$/;

const indexUrl = (cik: string | number, accession: string) =>
  /^\d{10}-\d{2}-\d{6}$/.test(accession) ? `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, "")}/${accession}-index.htm` : null;

/** The SEC's filing list for a company to the figures the page shows. Null when it is not the known shape. */
export function digestSubmissions(json: unknown, today: string): FilingsDigest | null {
  const root = json as { cik?: unknown; exchanges?: unknown; filings?: { recent?: Record<string, unknown> } } | null;
  const recent = root?.filings?.recent;
  if (!recent || !Array.isArray(recent.form) || !Array.isArray(recent.filingDate)) return null;
  const col = (k: string): unknown[] => (Array.isArray(recent[k]) ? (recent[k] as unknown[]) : []);
  const forms = col("form");
  const dates = col("filingDate");
  const accs = col("accessionNumber");
  const items = col("items");
  const cik = typeof root?.cik === "string" || typeof root?.cik === "number" ? root.cik : null;
  const within = (date: string, days: number) => daysApart(date, today) >= 0 && daysApart(date, today) <= days;
  let eightK90 = 0;
  let lastEightK: FilingsDigest["lastEightK"] = null;
  let listingNotice: FilingRef | null = null;
  const offerings: FilingRef[] = [];
  let form4s91 = 0;
  for (let i = 0; i < forms.length; i++) {
    const form = typeof forms[i] === "string" ? (forms[i] as string).trim() : "";
    const date = dates[i];
    if (!form || typeof date !== "string" || !DAY_RE.test(date) || date > today) continue;
    const url = cik != null && typeof accs[i] === "string" ? indexUrl(cik, accs[i] as string) : null;
    if (form === "8-K" || form === "8-K/A") {
      const its = typeof items[i] === "string" ? (items[i] as string).split(/[,\s]+/).filter((x) => /^\d\.\d{2}$/.test(x)) : [];
      if (within(date, 90)) eightK90 += 1;
      if (form === "8-K" && (!lastEightK || date > lastEightK.date)) lastEightK = { form, date, url, items: its };
      if (its.includes("3.01") && within(date, 365) && (!listingNotice || date > listingNotice.date)) listingNotice = { form, date, url };
    } else if (OFFERING_FORM.test(form) && within(date, 365)) offerings.push({ form, date, url });
    else if (form === "4" && within(date, 91)) form4s91 += 1;
  }
  offerings.sort((a, b) => b.date.localeCompare(a.date));
  const ex = Array.isArray(root?.exchanges) ? root!.exchanges.find((x): x is string => typeof x === "string" && x.trim().length > 0) : undefined;
  return { exchange: ex ? ex.trim().slice(0, 20) : null, eightK90, lastEightK, listingNotice, offerings: offerings.slice(0, 5), offerings365: offerings.length, form4s91 };
}

// ------------------------------------------------------------------ shares and cash (SEC company facts, already parsed)

/** The few fields of company-fundamentals' parsed file this page reads. */
export type FactsLike = {
  quarters: Array<{ end: string; sharesOutstanding: number | null; operatingCashFlow: number | null; cash: number | null }>;
  shares: { value: number; asOf: string } | null;
  latest: { end: string; cash: number | null } | null;
};

export type SharesDigest = {
  /** The newest share count on file and the count about a year before it (300 to 430 days earlier). */
  now: number | null;
  nowAsOf: string | null;
  yearAgo: number | null;
  yearAgoAsOf: string | null;
  /**
   * now ÷ yearAgo − 1. Null when either is missing, when the count fell by half or more (almost always a reverse split),
   * or when a split falls between the two counts (`split`), which makes the change meaningless.
   */
  growth: number | null;
  shrankByHalf: boolean;
  /**
   * A split between the year-ago count and the newest: one from the stock's chart (Yahoo's split events), or, when no
   * chart was read, a ratio within 1.5% of a common split factor (3:2, 2:1 to 50:1, or their reverses), marked
   * `suspected`. The page says "split, can't compare" instead of a share change. Absent on digests stored before
   * 2026-12-07.
   */
  split?: { day: string | null; ratio: string; suspected: boolean } | null;
  /**
   * now ÷ yearAgo − 1 with only the half-or-more fall removed, as stored before 2026-12-07: the input the forward record
   * 2026-12-07-cheap-accel-forward registered (symbols.<S>.shares.data.growth), kept so that record's input does not change.
   */
  growthAsRegistered?: number | null;
  /** Cash and its date; quarterly cash used by operations (positive when cash went out), and cash ÷ that, in quarters. */
  cash: number | null;
  cashAsOf: string | null;
  burn: number | null;
  burnQuarter: string | null;
  runwayQuarters: number | null;
  /** True when the latest quarter's operations brought cash in. */
  noBurn: boolean;
};

/** Common split factors (new shares per old): 3:2 and 2:1 to 50:1. A count ratio near one of them, or its reverse, reads as a split. */
export const SPLIT_FACTORS: readonly number[] = [1.5, ...Array.from({ length: 49 }, (_, i) => i + 2)];
const SPLIT_TOLERANCE = 0.015;

/**
 * Whether a split separates a year-ago share count (as of `from`) and a newer one (as of `to`): a chart split dated after
 * `from` and on or before `to` when the chart's splits are known (`splits` given, even empty), else a count ratio within
 * 1.5% of a common split factor or its reverse. A share count moved by a split is not dilution: a 2-for-1 split would
 * otherwise read "+100% in a year".
 */
export function splitBetween(from: string | null, to: string | null, ratio: number | null, splits?: readonly Split[] | null): SharesDigest["split"] {
  if (!from || !to || ratio == null || !(ratio > 0)) return null;
  if (splits) {
    const hit = [...splits].reverse().find((s) => s.day > from && s.day <= to);
    return hit ? { day: hit.day, ratio: `${hit.numerator}:${hit.denominator}`, suspected: false } : null;
  }
  for (const k of SPLIT_FACTORS) {
    if (Math.abs(ratio / k - 1) <= SPLIT_TOLERANCE) return { day: null, ratio: k === 1.5 ? "3:2" : `${k}:1`, suspected: true };
    if (Math.abs(ratio * k - 1) <= SPLIT_TOLERANCE) return { day: null, ratio: k === 1.5 ? "2:3" : `1:${k}`, suspected: true };
  }
  return null;
}

/** A stored digest re-checked against the chart's split list (the page holds both); unchanged when nothing is known. */
export function sharesWithSplits(d: SharesDigest | null, splits?: readonly Split[] | null): SharesDigest | null {
  if (!d || d.now == null || d.yearAgo == null || !d.yearAgo) return d;
  if (!splits && d.split && !d.split.suspected) return d;
  const split = splitBetween(d.yearAgoAsOf, d.nowAsOf, d.now / d.yearAgo, splits);
  const registered = d.growthAsRegistered !== undefined ? d.growthAsRegistered : d.split ? null : d.growth;
  return { ...d, split, growth: split || d.shrankByHalf ? null : d.now / d.yearAgo - 1, growthAsRegistered: registered };
}

export function digestShares(f: FactsLike | null | undefined, splits?: readonly Split[] | null): SharesDigest | null {
  if (!f) return null;
  const qs = (f.quarters ?? []).filter((q) => q && typeof q.end === "string");
  const filedCounts = qs.filter((q) => pos(q.sharesOutstanding)).map((q) => ({ end: q.end, v: q.sharesOutstanding as number }));
  const filedNow = f.shares && pos(f.shares.value) ? { end: f.shares.asOf, v: f.shares.value } : filedCounts[filedCounts.length - 1] ?? null;
  const yearBefore = (now: { end: string; v: number } | null, counts: ReadonlyArray<{ end: string; v: number }>) => {
    let best: { end: string; v: number } | null = null;
    if (now) for (const c of counts) {
      const gap = daysApart(c.end, now.end);
      if (gap >= 300 && gap <= 430 && (!best || Math.abs(gap - 365) < Math.abs(daysApart(best.end, now.end) - 365))) best = c;
    }
    return best;
  };
  const filedYearAgo = yearBefore(filedNow, filedCounts);
  // tabs14: the count is checked as the Undervalued list checks it (value/score.ts classSafeShares). A stale or one-class
  // cover count against a year-ago count read "+300%" or "-90%" for companies with several share classes; then both
  // ends are the diluted averages filed for the periods (one basis), and no trusted count means no share change.
  const safe = Array.isArray((f as Partial<Fundamentals>).years) && f.shares
    ? classSafeShares(f as unknown as Pick<Fundamentals, "shares" | "quarters" | "years">, (splits ?? []).filter((s) => s.denominator > 0).map((s) => ({ day: s.day, ratio: s.numerator / s.denominator })))
    : null;
  let nowC: { end: string; v: number } | null = filedNow;
  let yearAgo: { end: string; v: number } | null = filedYearAgo;
  if (safe && safe.value == null) {
    nowC = null;
    yearAgo = null;
  } else if (safe && safe.basis === "diluted average" && (f.shares as { basis?: string } | null)?.basis !== "diluted average") {
    const dil = (qs as Array<{ end: string; dilutedShares?: number | null }>).filter((q) => pos(q.dilutedShares)).map((q) => ({ end: q.end, v: q.dilutedShares as number }));
    nowC = { end: safe.asOf, v: safe.value };
    yearAgo = yearBefore(nowC, dil);
  }
  const ratio = nowC && yearAgo ? nowC.v / yearAgo.v : null;
  const shrankByHalf = ratio != null && ratio <= 0.5;
  // The forward record 2026-12-07-cheap-accel-forward registered the filed counts' change: kept on that basis.
  const filedRatio = filedNow && filedYearAgo ? filedNow.v / filedYearAgo.v : null;
  const split = splitBetween(yearAgo?.end ?? null, nowC?.end ?? null, ratio, splits);
  const lastQ = [...qs].reverse().find((q) => ok(q.operatingCashFlow)) ?? null;
  const cash = f.latest && ok(f.latest.cash) ? f.latest.cash : null;
  const burn = lastQ && ok(lastQ.operatingCashFlow) && lastQ.operatingCashFlow < 0 ? -lastQ.operatingCashFlow : null;
  return {
    now: nowC?.v ?? null,
    nowAsOf: nowC?.end ?? null,
    yearAgo: yearAgo?.v ?? null,
    yearAgoAsOf: yearAgo?.end ?? null,
    growth: ratio != null && !shrankByHalf && !split ? ratio - 1 : null,
    shrankByHalf,
    split,
    growthAsRegistered: filedRatio != null && filedRatio > 0.5 ? filedRatio - 1 : null,
    cash,
    cashAsOf: cash != null ? (f.latest?.end ?? null) : null,
    burn,
    burnQuarter: lastQ?.end ?? null,
    runwayQuarters: cash != null && burn != null && burn > 0 ? cash / burn : null,
    noBurn: !!lastQ && ok(lastQ.operatingCashFlow) && lastQ.operatingCashFlow >= 0,
  };
}

// ------------------------------------------------------------------ going-concern words (SEC full-text search)

export type ConcernDigest = { hits: number; newest: { date: string; url: string | null } | null; from: string; to: string };

/** The full-text search URL for one company's 10-K and 10-Q filings that carry both phrases. */
export function concernSearchUrl(cik: string, today: string): string {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 456 * DAY_MS).toISOString().slice(0, 10);
  return `https://efts.sec.gov/LATEST/search-index?q=${encodeURIComponent('"substantial doubt" "going concern"')}&ciks=${cik}&forms=10-K,10-Q&dateRange=custom&startdt=${from}&enddt=${today}`;
}

/** The search answer to a digest. Only filings made by the company itself (its CIK) count. Null when not the known shape. */
export function digestConcern(json: unknown, cik: string, today: string): ConcernDigest | null {
  const j = json as { hits?: { total?: { value?: unknown }; hits?: unknown } } | null;
  if (!j?.hits || !Array.isArray(j.hits.hits) || typeof j.hits.total?.value !== "number") return null;
  const want = String(Number(cik));
  const seen = new Map<string, string>();
  for (const h of j.hits.hits as Array<{ _source?: Record<string, unknown> }>) {
    const s = h?._source;
    if (!s || typeof s.adsh !== "string" || typeof s.file_date !== "string" || !Array.isArray(s.ciks)) continue;
    if (!s.ciks.some((c) => String(Number(c)) === want)) continue;
    if (!seen.has(s.adsh)) seen.set(s.adsh, s.file_date);
  }
  let newest: ConcernDigest["newest"] = null;
  for (const [adsh, date] of seen) if (!newest || date > newest.date) newest = { date, url: indexUrl(cik.padStart(10, "0"), adsh) };
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 456 * DAY_MS).toISOString().slice(0, 10);
  return { hits: seen.size, newest, from, to: today };
}

// ------------------------------------------------------------------ insider buys (Form 4, from the insider reader)

export type InsiderDigest = { buys: number; buyDollars: number; buyShares: number; sells: number; sellDollars: number; read: number; listed: number };

// ------------------------------------------------------------------ the stored context, per symbol

/** One stored part: what was read, when, and a short reason when nothing could be. */
export type Part<T> = { at: number; data: T | null; note?: string | null };

export type SymbolContext = {
  chart?: Part<ChartDigest>;
  filings?: Part<FilingsDigest>;
  shares?: Part<SharesDigest>;
  concern?: Part<ConcernDigest>;
  insider?: Part<InsiderDigest>;
  /** The breakout checklist's reading of the same chart answer (cheap-breakout.ts), made when the chart is read. */
  breakout?: Part<BreakoutDigest>;
  /** The CIK, once known; null when the SEC's list has no such ticker. */
  cik?: string | null;
  /** audit33: when the SEC refused this company's filing list or search (403); that one is not asked again for a week. */
  refused?: { list?: number; search?: number };
};

export type StoredContext = {
  symbols: Record<string, SymbolContext>;
  /** FINRA short-sale share by symbol for one session's file. */
  finra: { day: string; shares: Record<string, number> } | null;
  /** The list's session and up to four before it, one FINRA file each, cut to the tracked stocks (the 5-day short-sale share). */
  finraDays?: FinraDay[];
  /** When the FINRA file was last asked for (it is asked at most hourly until it is posted). */
  finraTriedAt?: number;
  /** audit26: after each run, the tracked charts still to read for the newest settled session (the squeeze records wait for 0). */
  chartsFor?: import("./audit26/chart-due.ts").ChartsFor;
  /** When the step last ran, and what it said. */
  ranAt: number | null;
  note: string | null;
};

export const emptyContext = (): StoredContext => ({ symbols: {}, finra: null, ranAt: null, note: null });

// ------------------------------------------------------------------ the lists' own movement

export type FlagHist = { arm: "A" | "B"; symbol: string; day: string; rank: number };

export type ListMove = {
  arm: "A" | "B";
  symbol: string;
  rank: number;
  /** The stock's place on the same list the session before; null when it was not on it (new to the list). */
  prevRank: number | null;
  /** Sessions in a row the stock has been on this list, counting the newest. */
  streak: number;
};

/**
 * For each stock on each arm's newest list: its place the session before and how many sessions in a row it has been
 * listed. `sessions` is every written session day, any order; a session with no flag on an arm still breaks a streak.
 */
export function listMoves(flags: FlagHist[], sessions: string[]): { day: string | null; prevDay: string | null; moves: ListMove[] } {
  const days = [...new Set(sessions)].sort();
  const day = days[days.length - 1] ?? null;
  const prevDay = days[days.length - 2] ?? null;
  if (!day) return { day: null, prevDay: null, moves: [] };
  const on = new Map<string, number>();
  for (const f of flags) on.set(`${f.arm}|${f.symbol}|${f.day}`, f.rank);
  const moves: ListMove[] = [];
  for (const f of flags) {
    if (f.day !== day) continue;
    let streak = 1;
    for (let k = days.length - 2; k >= 0 && on.has(`${f.arm}|${f.symbol}|${days[k]}`); k--) streak += 1;
    const prev = prevDay ? on.get(`${f.arm}|${f.symbol}|${prevDay}`) : undefined;
    moves.push({ arm: f.arm, symbol: f.symbol, rank: f.rank, prevRank: prev ?? null, streak });
  }
  moves.sort((a, b) => (a.arm === b.arm ? a.rank - b.rank : a.arm < b.arm ? -1 : 1));
  return { day, prevDay, moves };
}

/** "up 2", "down 1", "same place", "new": the move since the previous list. */
export function moveWords(m: Pick<ListMove, "rank" | "prevRank">): { text: string; tone: "up" | "down" | "muted" } {
  if (m.prevRank == null) return { text: "new", tone: "up" };
  const d = m.prevRank - m.rank;
  if (d === 0) return { text: "same place", tone: "muted" };
  return d > 0 ? { text: `up ${d}`, tone: "up" } : { text: `down ${-d}`, tone: "down" };
}

// ------------------------------------------------------------------ flags still inside their 20 sessions

export type RunningFlag = {
  arm: "A" | "B";
  symbol: string;
  name: string;
  day: string;
  close: number;
  /** Sessions the market has had since the flag day, and how many of the 20 are left. */
  elapsed: number;
  left: number;
  /** The newest stored close (from the cheap group's nightly record) and its day. */
  last: number | null;
  lastDay: string | null;
  /** last ÷ close − 1, and the best and worst stored close since the flag day against the flag close. */
  ret: number | null;
  best: number | null;
  worst: number | null;
  /** Sessions since the flag day with no stored close (the stock left the $1 to $10 group, or was not read). */
  missing: number;
  /** A split since the flag day (from the stock's chart): stored closes either side of it do not compare. */
  splitSince: Split | null;
  /** True when the return is not given: a split since the flag day, or a jump in the stored closes that reads as one. */
  broken: boolean;
  /** Unusual option volume on the flag day: contracts against the stock's own usual, and the call share. */
  options: { multiple: number | null; callShare: number | null; contracts: number } | null;
};

/**
 * The running path of each flag still inside its window, from the cheap group's stored nightly closes. `paths` maps
 * symbol → [[day, close]] after any flag day. A close more than 2.5× or under 0.4× the one before it reads as a split
 * or a bad print, and the return is not given past it (the grade itself uses Yahoo's adjusted closes at 20 sessions).
 */
export function runningFlags(
  flags: Array<{ arm: "A" | "B"; symbol: string; name: string; day: string; close: number }>,
  marketLast: string,
  paths: Record<string, Array<[string, number]>>,
  splits: Record<string, Split[]>,
): RunningFlag[] {
  const out: RunningFlag[] = [];
  for (const f of flags) {
    const elapsed = sessionsBetween(f.day, marketLast);
    if (elapsed > RUN_HORIZON || !pos(f.close)) continue;
    const later = (paths[f.symbol] ?? []).filter(([d, c]) => d > f.day && d <= marketLast && pos(c)).sort((a, b) => a[0].localeCompare(b[0]));
    const splitSince = (splits[f.symbol] ?? []).find((s) => s.day > f.day && s.day <= marketLast) ?? null;
    let broken = !!splitSince;
    let prev = f.close;
    let best: number | null = null;
    let worst: number | null = null;
    let last: [string, number] | null = null;
    for (const [d, c] of later) {
      if (c > prev * 2.5 || c < prev * 0.4) broken = true;
      prev = c;
      if (broken) break;
      const r = c / f.close - 1;
      best = best == null ? r : Math.max(best, r);
      worst = worst == null ? r : Math.min(worst, r);
      last = [d, c];
    }
    out.push({
      arm: f.arm, symbol: f.symbol, name: f.name, day: f.day, close: f.close, elapsed, left: Math.max(0, RUN_HORIZON - elapsed),
      last: broken ? null : last?.[1] ?? null, lastDay: broken ? null : last?.[0] ?? null,
      ret: broken || !last ? null : last[1] / f.close - 1, best: broken ? null : best, worst: broken ? null : worst,
      missing: Math.max(0, elapsed - later.length), splitSince, broken, options: null,
    });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day) || (a.arm === b.arm ? a.symbol.localeCompare(b.symbol) : a.arm < b.arm ? -1 : 1));
}

// ------------------------------------------------------------------ options (stored OCC days)

/** One stored OCC day, cut down to the symbols asked for: symbol → [call contracts, put contracts]. */
export type OptionsDay = { day: string; v: Record<string, [number, number]> };

/** The options record of one stock on one stored day, against its own prior stored days, as the Options tab judges it. Null when that day is not stored. */
export function optionsOn(symbol: string, day: string, days: OptionsDay[]): { multiple: number | null; callShare: number | null; contracts: number; unusual: boolean } | null {
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const k = sorted.findIndex((d) => d.day === day);
  if (k < 0) return null;
  const today = sorted[k].v[symbol];
  const rec = dailyRecord(today?.[0] ?? 0, today?.[1] ?? 0);
  const prior = sorted.slice(Math.max(0, k - OPTIONS_RULE.priorSessions), k);
  let appeared = false;
  const history = prior.map((d) => {
    const v = d.v[symbol];
    if (v) appeared = true;
    return v ? v[0] + v[1] : appeared ? 0 : null;
  });
  const u = usualFor(rec.total, history);
  return { multiple: u.multiple, callShare: rec.callShare, contracts: rec.total, unusual: u.unusual };
}

export type OptionsLean = { day: string; calls: number; puts: number; callShare: number | null; lean: "calls" | "puts" | "even" | "thin" };

/** Fewer contracts than this in the day and no lean is given. */
export const LEAN_MIN_CONTRACTS = 100;

/** The call share on the newest stored day: leans calls at 70% or more, puts at 30% or less (the Options tab's own lines). */
export function optionsLean(symbol: string, days: OptionsDay[]): OptionsLean | null {
  const newest = [...days].sort((a, b) => b.day.localeCompare(a.day))[0];
  if (!newest) return null;
  const v = newest.v[symbol];
  if (!v) return null;
  const rec = dailyRecord(v[0], v[1]);
  const lean = rec.total < LEAN_MIN_CONTRACTS || rec.callShare == null ? "thin" : rec.callShare >= OPTIONS_RULE.callHeavy ? "calls" : rec.callShare <= OPTIONS_RULE.putHeavy ? "puts" : "even";
  return { day: newest.day, calls: v[0], puts: v[1], callShare: rec.callShare, lean };
}

export const LEAN_WORDS: Record<OptionsLean["lean"], string> = { calls: "leans calls", puts: "leans puts", even: "even", thin: "too few contracts" };

// ------------------------------------------------------------------ the row the page shows

export type ContextRow = {
  symbol: string;
  sector: string | null;
  industry: string | null;
  /** Market value: shares on file × the newest close when both are known, else the cheap list's figure from its build day. */
  marketCap: number | null;
  marketCapBasis: "shares × close" | "list build" | null;
  exchange: string | null;
  shortShare: number | null;
  shortDay: string | null;
  dollarVolume20: number | null;
  volumeTrend: number | null;
  /** The newest close against the 52-week high and low closes (−0.4 is 40% below the high; 0.5 is 50% above the low). */
  fromHigh: number | null;
  fromLow: number | null;
  reverseSplit: (Split & { daysAgo: number }) | null;
  /** True once a chart has been read, so "no reverse split in two years" can be said. */
  chartRead: boolean;
  shares: SharesDigest | null;
  filings: FilingsDigest | null;
  concern: ConcernDigest | null;
  insider: InsiderDigest | null;
  lean: OptionsLean | null;
  /** A plain description, not a score: "seen" when a share offering paper was filed in the last year or the share count grew 20% or more; "none seen" when both were checked and neither; null when not read. */
  dilution: "seen" | "none seen" | null;
  /** FINRA's ATS (dark pool) share of volume for its newest published week, week-matched (outside/finra-ats.ts); null when not read. */
  ats?: AtsShare | null;
  /** When each part was read, for the page's "as of" line. */
  readAt: { chart: string | null; sec: string | null };
};

export const DILUTION_GROWTH = 0.2;

export function dilutionWord(shares: SharesDigest | null, filings: FilingsDigest | null): ContextRow["dilution"] {
  const grew = shares?.growth != null && shares.growth >= DILUTION_GROWTH;
  const offered = (filings?.offerings365 ?? 0) > 0;
  if (grew || offered) return "seen";
  if (filings && shares && shares.growth != null) return "none seen";
  return null;
}

/** Builds one row from what is stored. `cap` is the cheap list's market value in $ millions from its build. */
export function contextRow(
  symbol: string,
  stored: SymbolContext | undefined,
  finra: StoredContext["finra"],
  uni: { sector: string | null; industry: string | null; capM: number | null; listed?: ListedCount | null } | null,
  lean: OptionsLean | null,
  today: string,
  finraWeeks: SymbolWeeks | null = null,
): ContextRow {
  const chart = stored?.chart?.data ?? null;
  // The stored share digest re-checked against the chart's splits, so a split between the two counts is never dilution.
  const shares = sharesWithSplits(stored?.shares?.data ?? null, chart?.splits ?? null);
  const filings = stored?.filings?.data ?? null;
  const last = chart?.last ?? null;
  const rs = lastReverseSplit(chart);
  // audit31: a filed count that is not of what is priced (depositary shares, one class of two) gives way to the list's own market value.
  const doubt = shares?.now != null && shares.nowAsOf ? countDoubt({ value: shares.now, asOf: shares.nowAsOf }, uni?.listed, (chart?.splits ?? []).filter((s) => s.denominator > 0).map((s) => ({ day: s.day, ratio: s.numerator / s.denominator }))) : null;
  const viaShares = !doubt && shares?.now != null && last != null && !(rs && shares.nowAsOf && rs.day > shares.nowAsOf) ? shares.now * last : null;
  const shortShare = finra?.shares[symbol];
  const secAt = Math.max(stored?.filings?.at ?? 0, stored?.shares?.at ?? 0, stored?.concern?.at ?? 0, stored?.insider?.at ?? 0);
  return {
    symbol,
    sector: uni?.sector || null,
    industry: uni?.industry || null,
    marketCap: viaShares ?? (uni?.capM != null && uni.capM > 0 ? uni.capM * 1e6 : null),
    marketCapBasis: viaShares != null ? "shares × close" : uni?.capM ? "list build" : null,
    exchange: chart?.venue ?? filings?.exchange ?? null,
    shortShare: ok(shortShare) ? shortShare : null,
    shortDay: ok(shortShare) ? finra?.day ?? null : null,
    dollarVolume20: chart?.dollarVolume20 ?? null,
    volumeTrend: chart?.volumeTrend ?? null,
    fromHigh: last != null && pos(chart?.high52) ? last / chart!.high52! - 1 : null,
    fromLow: last != null && pos(chart?.low52) ? last / chart!.low52! - 1 : null,
    reverseSplit: rs ? { ...rs, daysAgo: daysApart(rs.day, today) } : null,
    chartRead: !!chart,
    shares,
    filings,
    concern: stored?.concern?.data ?? null,
    insider: stored?.insider?.data ?? null,
    lean,
    dilution: dilutionWord(shares, filings),
    ats: finraWeeks ? atsShare(finraWeeks, chart?.volumes ?? null, (chart?.splits ?? []).map((sp) => sp.day)) : null,
    readAt: { chart: stored?.chart?.at ? new Date(stored.chart.at).toISOString() : null, sec: secAt > 0 ? new Date(secAt).toISOString() : null },
  };
}

// ------------------------------------------------------------------ filters and sorting (the page's controls)

export type PriceBand = "all" | "1-3" | "3-5" | "5-10";
export type Filters = {
  band: PriceBand;
  sector: string;
  /** "either": on either price list today; "both": on both; "all": no filter. */
  flag: "all" | "either" | "both";
  volume: "all" | "rising" | "falling";
  dilution: "all" | "seen" | "none seen";
  short: "all" | "high" | "low";
  lean: "all" | OptionsLean["lean"];
};
export const NO_FILTERS: Filters = { band: "all", sector: "all", flag: "all", volume: "all", dilution: "all", short: "all", lean: "all" };
/** Short sales at or above this share of off-exchange volume count as "high" for the filter. About half is common. */
export const SHORT_HIGH = 0.5;

export type SortKey = "rank" | "price" | "change" | "dollarVolume" | "short" | "fromHigh" | "shareGrowth" | "marketCap";

export type Filterable = { symbol: string; price: number | null; ret: number | null; rank: number | null; ctx: ContextRow | null; lists: number };

const BANDS: Record<Exclude<PriceBand, "all">, [number, number]> = { "1-3": [1, 3], "3-5": [3, 5], "5-10": [5, 10] };

/** Whether a row passes every active filter. A row with no figure for an active filter does not pass it. */
export function passes(r: Filterable, f: Filters): boolean {
  if (f.band !== "all") {
    const [lo, hi] = BANDS[f.band];
    if (r.price == null || !(r.price >= lo && r.price < hi)) return false;
  }
  if (f.sector !== "all" && r.ctx?.sector !== f.sector) return false;
  if (f.flag === "either" && r.lists < 1) return false;
  if (f.flag === "both" && r.lists < 2) return false;
  if (f.volume !== "all") {
    const t = r.ctx?.volumeTrend;
    if (t == null || (f.volume === "rising" ? !(t > 1) : !(t < 1))) return false;
  }
  if (f.dilution !== "all" && r.ctx?.dilution !== f.dilution) return false;
  if (f.short !== "all") {
    const s = r.ctx?.shortShare;
    if (s == null || (f.short === "high" ? !(s >= SHORT_HIGH) : !(s < SHORT_HIGH))) return false;
  }
  if (f.lean !== "all" && r.ctx?.lean?.lean !== f.lean) return false;
  return true;
}

export const activeFilters = (f: Filters): number => (Object.keys(NO_FILTERS) as Array<keyof Filters>).filter((k) => f[k] !== NO_FILTERS[k]).length;

/** Sorts a copy; rows with no figure for the key go last, in their original order. */
export function sortRows<T extends Filterable>(rows: T[], key: SortKey): T[] {
  const value = (r: T): number | null => {
    switch (key) {
      case "rank": return r.rank;
      case "price": return r.price;
      case "change": return r.ret == null ? null : -r.ret;
      case "dollarVolume": return r.ctx?.dollarVolume20 == null ? null : -r.ctx.dollarVolume20;
      case "short": return r.ctx?.shortShare == null ? null : -r.ctx.shortShare;
      case "fromHigh": return r.ctx?.fromHigh ?? null;
      case "shareGrowth": return r.ctx?.shares?.growth == null ? null : -r.ctx.shares.growth;
      case "marketCap": return r.ctx?.marketCap ?? null;
    }
  };
  return rows
    .map((r, i) => ({ r, i, v: value(r) }))
    .sort((a, b) => (a.v == null ? (b.v == null ? a.i - b.i : 1) : b.v == null ? -1 : a.v - b.v || a.i - b.i))
    .map((x) => x.r);
}

// ------------------------------------------------------------------ words

/** A dollar amount in short form: $1.2B, $3.4M, $560K. "–" when missing. */
export function usd(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return "–";
  const a = Math.abs(x);
  const sign = x < 0 ? "-" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${Math.round(a / 1e3)}K`;
  return `${sign}$${Math.round(a)}`;
}
/** A signed percentage; "–" when missing. */
// The true minus and no sign on a figure that rounds to zero, as every other signed figure (math audit 2026-12-08).
export const pct = (x: number | null | undefined, digits = 0): string => fmtSignedPct(x, digits, "–");
/** A plain percentage share (0 to 1); "–" when missing. */
export const share = (x: number | null | undefined): string => (x == null || !Number.isFinite(x) ? "–" : `${Math.round(x * 100)}%`);

const ago = (days: number) => (days <= 0 ? "today" : days === 1 ? "yesterday" : days < 60 ? `${days} days ago` : `${Math.round(days / 30.4)} months ago`);

/** The context as short plain lines, most telling first. Each line is a fact as filed or read, not a judgement. */
export function contextLines(c: ContextRow, today: string): string[] {
  const out: string[] = [];
  if (c.filings?.listingNotice) out.push(`Listing notice (8-K item 3.01, e.g. a minimum bid price warning) filed ${c.filings.listingNotice.date}`);
  if (c.concern && c.concern.hits > 0 && c.concern.newest) out.push(`"Substantial doubt … going concern" in ${c.concern.hits} of its 10-K/10-Q filing${c.concern.hits === 1 ? "" : "s"} since ${c.concern.from}, newest ${c.concern.newest.date}`);
  if (c.reverseSplit) out.push(`Reverse split ${c.reverseSplit.numerator}-for-${c.reverseSplit.denominator} on ${c.reverseSplit.day} (${ago(c.reverseSplit.daysAgo)})`);
  else if (c.chartRead) out.push("No reverse split in the last two years");
  if (c.filings && c.filings.offerings365 > 0) {
    const o = c.filings.offerings[0];
    out.push(`${c.filings.offerings365} offering paper${c.filings.offerings365 === 1 ? "" : "s"} filed in a year (newest ${o.form}, ${o.date})`);
  }
  if (c.shares?.growth != null && c.shares.yearAgoAsOf && c.shares.nowAsOf) out.push(`Shares on file ${pct(c.shares.growth)} from ${c.shares.yearAgoAsOf} to ${c.shares.nowAsOf}`);
  else if (c.shares?.split) out.push(`Shares on file: split, can't compare (${c.shares.split.suspected ? `the count moved by about ${c.shares.split.ratio}, a common split ratio` : `a ${c.shares.split.ratio} split on ${c.shares.split.day}`})`);
  else if (c.shares?.shrankByHalf) out.push("Share count fell by half or more in a year (usually a reverse split)");
  if (c.shares?.runwayQuarters != null) out.push(`Cash ${usd(c.shares.cash)} is about ${c.shares.runwayQuarters.toFixed(1)} quarters at the cash used in the quarter to ${c.shares.burnQuarter}`);
  else if (c.shares?.noBurn && c.shares.cash != null) out.push(`Cash ${usd(c.shares.cash)}; operations brought cash in, last quarter`);
  if (c.insider && c.insider.buys > 0) out.push(`Insiders bought ${c.insider.buys} time${c.insider.buys === 1 ? "" : "s"} on the market in 91 days${c.insider.buyDollars > 0 ? ` (${usd(c.insider.buyDollars)})` : ""}`);
  else if (c.insider && c.insider.read > 0) out.push(`No insider purchase on the market in 91 days (${c.insider.read} newest Form 4s read)`);
  if (c.filings?.lastEightK && daysApart(c.filings.lastEightK.date, today) <= 30) out.push(`8-K filed ${c.filings.lastEightK.date}: ${itemWords(c.filings.lastEightK.items)}`);
  return out;
}
