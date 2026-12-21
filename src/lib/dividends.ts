// The Dividends tab's arithmetic (dividends round, 2026-12-12; owner: "a dividends tab for stocks providing the most
// dividends and which ones make the most money"). Pure: no network, no database, no clock. dividends.server.ts reads
// and stores; components/dividends-tab.tsx shows.
//
// WHAT IS DESCRIBED, NOT FORECAST. Every figure here is a description of payments already made and prices already
// printed. A yield, a growth streak or a past total return is not a tested signal: no registered test says a ranking
// on this tab predicts anything, and the page says so (DESCRIPTIVE). Nothing here is advice.
//
// INPUTS, per stock or fund, from ONE stored read (Yahoo's monthly chart with dividend and split events):
//   months   month bars, oldest first: the month ("YYYY-MM") and its last close. Yahoo's history is split-adjusted as
//            of the day it is read, and its dividend amounts are on the same share basis, so the two can be combined.
//            The close is a price: it is NOT adjusted for dividends (that is what total return adds back).
//   events   each payment's ex-dividend day and cash amount per share.
//
// CONVENTIONS, each stated on the page:
//   trailing yield   every payment whose ex-day is in the 365 days up to the read day, over the latest stored close.
//   forward yield    the latest REGULAR payment times the payments in a year at the stock's usual rhythm, over the same
//                    close. Specials are left out of it. A payer whose amounts vary a lot has no forward rate.
//   special          a payment at least twice the median of the payments around it that is also off the usual rhythm
//                    (or is followed by a return to the old size). Marked, never hidden.
//   total return     month by month through the last COMPLETE month: (close + dividends with an ex-day in the month)
//                    over the previous month's close, multiplied up. That is dividends reinvested at the close of the
//                    month they went ex-dividend (not on the ex-day itself: the store holds month bars), no tax, no
//                    costs. Price-only return is the same without the dividends.
//   a year's rate    regular dividends with an ex-day in the calendar year. A quarterly or monthly payer with one
//                    payment more or fewer than usual in a year (an ex-day that slipped over New Year) is put on its
//                    usual count, so a calendar accident is not read as a raise or a cut.
//   streak           complete calendar years in a row whose rate was above the year before. The store holds about
//                    twelve years, so a streak that fills the window is shown as "N+".

import { oncePerPayment, type Missing } from "./pipeline9/dividend-lists.ts";

export const DESCRIPTIVE = "A description of past payments and prices, not a tested signal: no registered test says any ranking here predicts future returns or a dividend's safety.";
export const SOURCE_YAHOO = "Yahoo monthly chart, dividend and split events";
export const TR_CONVENTION = "Dividends reinvested at the close of the month they went ex-dividend; no tax or costs; through the last complete month.";
/** The history asked for: twelve years and two months (a ten-year return and a ten-year growth rate both fit). */
export const HISTORY_MONTHS = 146;
export const VIEW_KEY = "dividends-view";
/**
 * tabs14: the stored table's shape. A table built by older code is built again at the next pass, whatever its age:
 * the reasons a safety part has no points (scw, tabs13) reached the page only when the table was next rebuilt, so the
 * Debt column of banks still read a bare dash hours after the change (live check of f096a103). Raise it with any new
 * row field the page reads.
 */
export const VIEW_SHAPE = 4;

export type DivEvent = { day: string; amount: number };
export type MonthBar = { m: string; close: number };
export type Freq = "weekly" | "monthly" | "quarterly" | "twice a year" | "yearly" | "irregular";
export const PER_YEAR: Readonly<Record<Freq, number | null>> = { weekly: 52, monthly: 12, quarterly: 4, "twice a year": 2, yearly: 1, irregular: null };

const DAY_MS = 86_400_000;
const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);
const gapDays = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY_MS);
const addDays = (day: string, n: number) => new Date(ms(day) + n * DAY_MS).toISOString().slice(0, 10);
const okDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
const pos = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;
export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
/** The month `n` months before (or after) "YYYY-MM". */
export function monthAdd(m: string, n: number): string {
  const y = Number(m.slice(0, 4));
  const k = y * 12 + (Number(m.slice(5, 7)) - 1) + n;
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`;
}

// ------------------------------------------------------------------ the read

export type ChartRead = { months: MonthBar[]; events: DivEvent[]; splits: Array<{ day: string; ratio: number }>; currency: string | null; type: string | null };

/** Yahoo's symbol for a listing (BRK-B). */
export const yahooSymbol = (s: string) => s.trim().toUpperCase().replace(/[./ ]/g, "-");
export function chartUrl(symbol: string, nowMs: number): string {
  const to = Math.floor(nowMs / 1000);
  const from = to - Math.round((HISTORY_MONTHS / 12) * 365.25 * 86_400);
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(symbol))}?period1=${from}&period2=${to}&interval=1mo&events=div%2Csplit`;
}

/**
 * Yahoo's chart answer (interval 1mo, events div and split) as month bars and payments. Null when the answer holds no
 * result. A month with two bars (Yahoo adds a live bar for the month so far) keeps the later one. Never throws.
 */
export function parseChart(raw: unknown): ChartRead | null {
  const result = (raw as { chart?: { result?: Array<Record<string, unknown>> } } | null)?.chart?.result?.[0] as
    | { timestamp?: unknown; meta?: { currency?: unknown; instrumentType?: unknown }; indicators?: { quote?: Array<{ close?: unknown }> }; events?: { dividends?: Record<string, { amount?: unknown; date?: unknown }>; splits?: Record<string, { date?: unknown; numerator?: unknown; denominator?: unknown }> } }
    | undefined;
  if (!result) return null;
  const stamps = Array.isArray(result.timestamp) ? (result.timestamp as unknown[]) : [];
  const closes = Array.isArray(result.indicators?.quote?.[0]?.close) ? (result.indicators!.quote![0].close as unknown[]) : [];
  const byMonth = new Map<string, number>();
  for (let i = 0; i < stamps.length; i++) {
    const t = Number(stamps[i]);
    const c = closes[i];
    if (!Number.isFinite(t) || !pos(c)) continue;
    byMonth.set(new Date(t * 1000).toISOString().slice(0, 7), c);
  }
  const months = [...byMonth.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([m, close]) => ({ m, close }));
  const seen = new Map<string, number>();
  for (const d of Object.values(result.events?.dividends ?? {})) {
    const t = Number(d?.date);
    const amount = Number(d?.amount);
    if (!Number.isFinite(t) || !pos(amount)) continue;
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    // Two rows on one ex-day (a regular and a special declared together) are one cash amount that day.
    seen.set(day, (seen.get(day) ?? 0) + amount);
  }
  const events = [...seen.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, amount]) => ({ day, amount }));
  const splits = Object.values(result.events?.splits ?? {})
    .map((s) => ({ day: Number.isFinite(Number(s?.date)) ? new Date(Number(s?.date) * 1000).toISOString().slice(0, 10) : "", ratio: pos(s?.numerator) && pos(s?.denominator) ? (s!.numerator as number) / (s!.denominator as number) : NaN }))
    .filter((s) => okDay(s.day) && Number.isFinite(s.ratio))
    .sort((a, b) => (a.day < b.day ? -1 : 1));
  const str = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 24) : null);
  return { months, events, splits, currency: str(result.meta?.currency), type: str(result.meta?.instrumentType) };
}

// ------------------------------------------------------------------ rhythm and specials

export type Payment = DivEvent & { special: boolean };
export type Rhythm = { freq: Freq; perYear: number | null; gap: number | null; variable: boolean; payments: Payment[] };

function freqOf(gap: number | null): Freq {
  if (gap == null) return "irregular";
  if (gap <= 10) return "weekly";
  if (gap <= 45) return "monthly";
  if (gap <= 135) return "quarterly";
  if (gap <= 270) return "twice a year";
  if (gap <= 550) return "yearly";
  return "irregular";
}

export const VARIABLE_SPREAD = 0.15;

/**
 * The payer's usual rhythm and which payments are specials. The rhythm is the median gap between the last twelve
 * payments. A payment is a special when it is at least twice the median of up to four payments either side AND it is
 * off the rhythm (under 0.6 of the usual gap from a neighbour) or the next payment falls back to 0.6 of it or less; the
 * newest payment, with nothing after it, needs to be off the rhythm, or three times the median.
 * `variable`: among the last eight regular amounts, the typical distance from the middle amount is over VARIABLE_SPREAD
 * of it (funds, partnerships, payers that set the amount from results): such a payer has no fixed rate to annualise
 * or to call raised or cut.
 */
export function rhythm(events: readonly DivEvent[]): Rhythm {
  const ev = events.filter((e) => okDay(e.day) && pos(e.amount)).slice().sort((a, b) => (a.day < b.day ? -1 : 1));
  const recent = ev.slice(-12);
  const gaps: number[] = [];
  for (let i = 1; i < recent.length; i++) gaps.push(gapDays(recent[i - 1].day, recent[i].day));
  const gap = median(gaps);
  // tabs17: judged twice. The second time the median of the neighbours leaves out the payments the first time found to
  // be specials: a payer with a special every year (RLI) had two specials among the four payments before its newest, so
  // their median sat near the specials and the newest special ($3.18 on a $0.18 rate, 2026-11-30) read as a regular
  // payment: "last raise +1,667%" and a forward yield of 20.9% on the Dividends tab.
  const judge = (i: number, skip: ReadonlySet<number> | null): boolean => {
    const e = ev[i];
    const near = (from: number, to: number) => ev.slice(Math.max(0, from), to).filter((_, k) => !skip?.has(Math.max(0, from) + k));
    const around = [...near(i - 4, i), ...near(i + 1, i + 5)].map((x) => x.amount);
    const ref = median(around);
    if (ref == null || gap == null || !(e.amount >= 2 * ref)) return false;
    const prevGap = i > 0 ? gapDays(ev[i - 1].day, e.day) : null;
    const nextGap = i < ev.length - 1 ? gapDays(e.day, ev[i + 1].day) : null;
    const off = (prevGap != null && prevGap < 0.6 * gap) || (nextGap != null && nextGap < 0.6 * gap);
    const next = ev[i + 1];
    return next ? off || next.amount <= 0.6 * e.amount : off || e.amount >= 3 * ref;
  };
  const first = new Set(ev.map((_, i) => i).filter((i) => judge(i, null)));
  const payments: Payment[] = ev.map((e, i) => ({ ...e, special: first.has(i) || judge(i, first) }));
  // The rhythm of the regular payments alone (a special between two regulars halves the raw gap).
  const reg = payments.filter((p) => !p.special).slice(-12);
  const regGaps: number[] = [];
  for (let i = 1; i < reg.length; i++) regGaps.push(gapDays(reg[i - 1].day, reg[i].day));
  const g = median(regGaps) ?? gap;
  const freq = freqOf(g);
  // Spread by the median distance from the median, so ONE cut or raise among eight steady payments is not "varies".
  const last8 = reg.slice(-8).map((p) => p.amount);
  const mid = median(last8) ?? 0;
  const spread = last8.length > 2 ? (median(last8.map((x) => Math.abs(x - mid))) ?? 0) : 0;
  return { freq, perYear: PER_YEAR[freq], gap: g, variable: mid > 0 && spread / mid > VARIABLE_SPREAD, payments };
}

/**
 * The newest long silence between two regular payments after which payments came back at about the old size (over
 * 2.5 times the usual gap plus 30 days; the amount after within half to twice the amount before). The store cannot
 * tell a dividend that was stopped and restarted from payments the source is missing (seen on real data: a monthly
 * payer with no payment on file for 23 months), so the page says both and flags every figure that spans it.
 */
export function paymentGap(r: Rhythm): { from: string; to: string } | null {
  const reg = r.payments.filter((p) => !p.special);
  if (r.gap == null || reg.length < 6) return null;
  for (let i = reg.length - 1; i > 0; i--) {
    const ratio = reg[i].amount / reg[i - 1].amount;
    if (gapDays(reg[i - 1].day, reg[i].day) > 2.5 * r.gap + 30 && ratio >= 0.5 && ratio <= 2) return { from: reg[i - 1].day, to: reg[i].day };
  }
  return null;
}
/** A gap that ended within this many days of the read day touches the figures shown (three years of growth and returns). */
export const GAP_MATTERS_DAYS = 1100;

// ------------------------------------------------------------------ years, growth, streaks

export type YearRate = { year: number; rate: number; paid: number; special: number; n: number; /** Put on the usual count (see the header). */ normalised: boolean };

/**
 * Regular dividends per complete calendar year, oldest first. `firstMonth`: the first month the store holds (a year
 * the window cuts is left out); `today`: the read day (its year is not complete). The payer's first paying year in the
 * window is kept only when it holds the usual count of payments (a mid-year start is not a full year's rate).
 */
export function yearRates(r: Rhythm, firstMonth: string | null, today: string): YearRate[] {
  const thisYear = Number(today.slice(0, 4));
  const firstWhole = firstWholeYear(firstMonth);
  const by = new Map<number, { paid: number; special: number; n: number }>();
  for (const p of r.payments) {
    const y = Number(p.day.slice(0, 4));
    if (y >= thisYear || y < firstWhole) continue;
    const row = by.get(y) ?? { paid: 0, special: 0, n: 0 };
    if (p.special) row.special += p.amount;
    else { row.paid += p.amount; row.n++; }
    by.set(y, row);
  }
  const years = [...by.keys()].sort((a, b) => a - b);
  const out: YearRate[] = [];
  for (const y of years) {
    const row = by.get(y)!;
    if (!row.n) { out.push({ year: y, rate: 0, paid: 0, special: row.special, n: 0, normalised: false }); continue; }
    const usual = r.perYear;
    const slip = !r.variable && (usual === 4 || usual === 12) && row.n !== usual && Math.abs(row.n - usual) <= 1;
    out.push({ year: y, rate: slip ? (row.paid / row.n) * usual! : row.paid, paid: row.paid, special: row.special, n: row.n, normalised: slip });
  }
  // A first year with fewer payments than usual is the start of the dividend (or of the window), not a year's rate.
  while (out.length && r.perYear != null && r.perYear <= 12 && out[0].n < Math.min(r.perYear, 12) - 1 && out[0].n < r.perYear) out.shift();
  return out;
}

export type Growth = { g1: number | null; g3: number | null; g5: number | null; g10: number | null; streak: number; streakCapped: boolean; noCut: number; noCutCapped: boolean; lastCutYear: number | null; lastYear: number | null };
export const RAISE_MIN = 1.001;
export const CUT_MAX = 0.98;

/** The first whole calendar year a store starting in `firstMonth` holds. */
export const firstWholeYear = (firstMonth: string | null): number => (firstMonth ? (firstMonth.slice(5, 7) === "01" ? Number(firstMonth.slice(0, 4)) : Number(firstMonth.slice(0, 4)) + 1) : 0);

/**
 * Growth rates (a year compounded), the run of yearly increases and the run of years without a cut, from yearRates.
 * `windowFirst`: the first whole year the store holds; a run that reaches it may be longer than the store can show.
 */
export function growth(years: readonly YearRate[], today: string, windowFirst = 0): Growth {
  const none: Growth = { g1: null, g3: null, g5: null, g10: null, streak: 0, streakCapped: false, noCut: 0, noCutCapped: false, lastCutYear: null, lastYear: null };
  const last = years[years.length - 1];
  // The newest complete year must be last year: a payer that paid nothing last year has no current streak.
  if (!last || last.year !== Number(today.slice(0, 4)) - 1 || !(last.rate > 0)) return { ...none, lastYear: last?.year ?? null };
  const at = new Map(years.map((y) => [y.year, y.rate]));
  const cagr = (k: number): number | null => {
    const then = at.get(last.year - k);
    return then != null && then > 0 ? (last.rate / then) ** (1 / k) - 1 : null;
  };
  let streak = 0;
  let noCut = 0;
  let streakOpen = true;
  let lastCutYear: number | null = null;
  let y = last.year;
  for (;;) {
    const now = at.get(y);
    const before = at.get(y - 1);
    if (now == null || before == null || !(before > 0)) break;
    if (streakOpen && now > before * RAISE_MIN) streak++;
    else streakOpen = false;
    if (now < before * CUT_MAX) { lastCutYear = y; break; }
    noCut++;
    y--;
  }
  // The run reached the first whole year the store holds: the true run may be longer. (A run that stops at a later
  // year stopped at the start of the dividend, or at a year with no payment: that is its real length.)
  const ranOut = lastCutYear == null && y <= windowFirst;
  return { g1: cagr(1), g3: cagr(3), g5: cagr(5), g10: cagr(10), streak, streakCapped: streakOpen && ranOut && streak > 0, noCut, noCutCapped: ranOut && noCut > 0, lastCutYear, lastYear: last.year };
}

// ------------------------------------------------------------------ total return

export type Returns = { years: number; from: string; to: string; total: number; price: number; /** Annual total return less annual price return, in fractions of a year's return. */ fromDividends: number; /** Last twelve months' dividends over the close `years` ago. */ yieldOnCost: number | null };
/** A month-to-month price ratio beyond this is not a price move a return should be read from (a missed split). */
export const JUMP_MAX = 6;

/**
 * The return over `k` years through the last complete month (`months` ends with the month so far, which is left
 * out), annualised. Null when the store does not reach back that far, or a month-to-month jump is past JUMP_MAX.
 */
export function returnsOver(months: readonly MonthBar[], events: readonly DivEvent[], k: number, today: string, ttm: number): Returns | null {
  const thisMonth = today.slice(0, 7);
  const bars = months.filter((b) => b.m < thisMonth);
  if (!bars.length) return null;
  const end = bars.length - 1;
  const startMonth = monthAdd(bars[end].m, -12 * k);
  const start = bars.findIndex((b) => b.m === startMonth);
  if (start < 0) return null;
  // Every month in between must be on file: a gap would silently drop the dividends of the missing months.
  if (end - start !== 12 * k) return null;
  const paid = new Map<string, number>();
  for (const e of events) paid.set(e.day.slice(0, 7), (paid.get(e.day.slice(0, 7)) ?? 0) + e.amount);
  let total = 1;
  for (let i = start + 1; i <= end; i++) {
    const ratio = bars[i].close / bars[i - 1].close;
    if (ratio > JUMP_MAX || ratio < 1 / JUMP_MAX) return null;
    total *= (bars[i].close + (paid.get(bars[i].m) ?? 0)) / bars[i - 1].close;
  }
  const price = bars[end].close / bars[start].close;
  const ann = (x: number) => x ** (1 / k) - 1;
  return { years: k, from: bars[start].m, to: bars[end].m, total: ann(total), price: ann(price), fromDividends: ann(total) - ann(price), yieldOnCost: ttm > 0 ? ttm / bars[start].close : null };
}

// ------------------------------------------------------------------ SEC figures beside the payments

/** What the summary takes from a company's stored SEC figures (outside/sec-facts.ts Fundamentals), all optional. */
export type SecInput = {
  filed?: string | null;
  payouts?: { years: Array<{ end: string; dividendsPerShare: number | null; dividendsPaid: number | null; buybacks: number | null }>; ttm: { end: string; basis: string; dividendsPerShare: number | null; dividendsPaid: number | null; buybacks: number | null } | null } | null;
  ttm?: { end: string | null; netIncome: number | null; eps: number | null; freeCashFlow: number | null } | null;
  years?: Array<{ end: string; netIncome: number | null; epsDiluted: number | null; freeCashFlow: number | null; operatingIncome: number | null; dilutedShares: number | null }> | null;
  latest?: { end: string; netDebt: number | null } | null;
};
export type DivSec = {
  /** The twelve months the dollar figures cover, and how they were put together. */
  end: string; basis: string;
  paid: number | null; buybacks: number | null; dps: number | null;
  /** Dividends paid over net income, and over free cash flow; null when the base is missing, zero or a loss. */
  payoutEarnings: number | null; payoutFcf: number | null;
  /** True when the base exists and is zero or negative (the dividend was paid out of a loss or negative free cash flow). */
  lossEarnings: boolean; lossFcf: boolean;
  netDebt: number | null; netDebtToOperatingIncome: number | null;
  /** Change in the diluted share count over the last fiscal year on file (negative: buybacks shrank it). */
  sharesChange: number | null;
  /** The filed dividend per share against the stored payments over the same twelve months. */
  check: "agrees" | "differs" | null; checkNote: string | null;
};

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** The SEC side of a row. Null when the kept copy has no payouts block (parsed before 2026-12-12) or reports no dividend and no buyback. */
export function secSide(sec: SecInput | null | undefined, events: readonly DivEvent[], splits: ReadonlyArray<{ day: string }>): DivSec | null {
  const t = sec?.payouts?.ttm;
  if (!t || !okDay(t.end)) return null;
  const paid = num(t.dividendsPaid);
  const buybacks = num(t.buybacks);
  const dps = num(t.dividendsPerShare);
  if (!(paid! > 0) && !(buybacks! > 0) && !(dps! > 0)) return null;
  // Earnings and free cash flow for the same twelve months where the two blocks end on the same day; else the fiscal year matching it.
  const fy = (sec?.years ?? []).find((y) => y.end === t.end) ?? null;
  const sameTtm = sec?.ttm?.end === t.end ? sec.ttm : null;
  const netIncome = num(sameTtm?.netIncome) ?? num(fy?.netIncome);
  const fcf = num(sameTtm?.freeCashFlow) ?? num(fy?.freeCashFlow);
  const ratio = (a: number | null, b: number | null) => (a != null && a > 0 && b != null && b > 0 ? a / b : null);
  const ys = (sec?.years ?? []).filter((y) => pos(y.dilutedShares)).sort((a, b) => (a.end < b.end ? -1 : 1));
  const sharesChange = ys.length >= 2 ? ys[ys.length - 1].dilutedShares! / ys[ys.length - 2].dilutedShares! - 1 : null;
  const opInc = num(fy?.operatingIncome);
  const netDebt = num(sec?.latest?.netDebt);
  let check: DivSec["check"] = null;
  let checkNote: string | null = null;
  if (dps != null && dps > 0) {
    const from = addDays(t.end, -365);
    if (splits.some((s) => s.day > from)) checkNote = "not compared: a split since changes the per-share basis of the filed figure";
    else {
      const sum = events.filter((e) => e.day > from && e.day <= t.end).reduce((x, e) => x + e.amount, 0);
      if (sum > 0) {
        // Declared in one period and ex-dividend in the next is usual, so one payment's worth of drift is not a disagreement.
        const off = Math.abs(sum - dps) / dps;
        check = off <= 0.3 ? "agrees" : "differs";
        checkNote = `SEC filing: $${dps.toFixed(dps < 1 ? 3 : 2)} a share declared in the twelve months to ${t.end}; stored payments with an ex-day in those months add to $${sum.toFixed(sum < 1 ? 3 : 2)}`;
      }
    }
  }
  return {
    end: t.end, basis: t.basis, paid, buybacks, dps,
    payoutEarnings: ratio(paid, netIncome), payoutFcf: ratio(paid, fcf),
    lossEarnings: paid != null && paid > 0 && netIncome != null && netIncome <= 0, lossFcf: paid != null && paid > 0 && fcf != null && fcf <= 0,
    netDebt, netDebtToOperatingIncome: netDebt != null && opInc != null && opInc > 0 ? netDebt / opInc : null,
    sharesChange, check, checkNote,
  };
}

// ------------------------------------------------------------------ one listing's summary

/**
 * The summary rule's version (tabs17): a stored summary worked by an older rule is worked again from its stored read
 * (dividends.server.ts resummarise), so a rule change reaches every payer within a day instead of at its next re-read.
 * 3 (pipeline9): a payment Yahoo lists on two sessions in a row is counted once.
 * 2: specials judged twice and a special on the rhythm carries that quarter's regular payment.
 */
export const SUMMARY_RULE = 3;

export type DivSummary = {
  /** The summary rule it was worked by (SUMMARY_RULE); absent on summaries from before tabs17 (rule 1). */
  rule?: number;
  /** The read day; every figure is as of it. */
  asOf: string;
  /** The last complete month the returns run through. */
  through: string | null;
  payer: boolean;
  last: Payment | null;
  freq: Freq; perYear: number | null; variable: boolean;
  /** Payments with an ex-day in the 365 days to asOf: all, the special part, and how many. */
  ttm: number; ttmSpecial: number; n12: number;
  /** Latest regular payment annualised; null for a variable or irregular payer. */
  fwd: number | null;
  /** The newest raise of the regular payment (fixed-rate payers only). */
  raise: { day: string; pct: number } | null;
  /** The newest regular payment against the one before, when lower (fixed-rate payers only). */
  cutPct: number | null;
  /** No payment for over 1.6 times the usual gap plus 20 days. */
  late: boolean;
  /** A long silence between regular payments that ended in the last GAP_MATTERS_DAYS (paymentGap), or null. */
  gap: { from: string; to: string } | null;
  /** The next ex-day if the rhythm holds: an ESTIMATE from past dates, not an announcement. */
  nextEst: string | null;
  g: Growth;
  r1: Returns | null; r3: Returns | null; r5: Returns | null; r10: Returns | null;
  /** Price change over the twelve complete months to `through`. */
  px12: number | null;
  years: YearRate[];
  sec: DivSec | null;
};

export function summarise(input: { months: readonly MonthBar[]; events: readonly DivEvent[]; splits?: ReadonlyArray<{ day: string; ratio: number }>; today: string; sec?: SecInput | null }): DivSummary {
  const { months, today } = input;
  const events = oncePerPayment(input.events);
  const r = rhythm(events);
  const since = addDays(today, -365);
  const in12 = r.payments.filter((p) => p.day > since && p.day <= today);
  const ttm = in12.reduce((t, p) => t + p.amount, 0);
  const ttmSpecial = in12.filter((p) => p.special).reduce((t, p) => t + p.amount, 0);
  const reg = r.payments.filter((p) => !p.special);
  const last = r.payments[r.payments.length - 1] ?? null;
  const lastReg = reg[reg.length - 1] ?? null;
  const prevReg = reg[reg.length - 2] ?? null;
  const fixed = !r.variable && r.perYear != null;
  // A payer is one with a payment in the last two years.
  const payer = !!last && last.day > addDays(today, -730);
  // tabs17: a special paid on the regular rhythm (RLI's year-end $3.18 = $0.18 + $3.00, one cash amount on one ex-day)
  // carries that quarter's regular payment: the regular rate is not late because of it, and the next one is due a
  // usual gap after it.
  const carried = !!last && !!lastReg && last.special && last.day > lastReg.day && r.gap != null && gapDays(lastReg.day, last.day) >= 0.6 * r.gap;
  const regDay = carried ? last!.day : (lastReg?.day ?? null);
  const late = !!regDay && r.gap != null && gapDays(regDay, today) > 1.6 * r.gap + 20;
  let raise: DivSummary["raise"] = null;
  if (fixed) for (let i = reg.length - 1; i > 0; i--) if (reg[i].amount > reg[i - 1].amount * RAISE_MIN) { raise = { day: reg[i].day, pct: reg[i].amount / reg[i - 1].amount - 1 }; break; }
  const cutPct = fixed && lastReg && prevReg && lastReg.amount < prevReg.amount * CUT_MAX ? lastReg.amount / prevReg.amount - 1 : null;
  const years = yearRates(r, months[0]?.m ?? null, today);
  const thisMonth = today.slice(0, 7);
  const whole = months.filter((b) => b.m < thisMonth);
  const end = whole[whole.length - 1] ?? null;
  const yearAgo = end ? whole.find((b) => b.m === monthAdd(end.m, -12)) : null;
  let nextEst: string | null = null;
  if (payer && !late && lastReg && r.gap != null && r.freq !== "irregular") {
    nextEst = addDays(regDay ?? lastReg.day, Math.round(r.gap));
    // A date already past (the payment is due any day) is not shown as a future date.
    if (nextEst <= today) nextEst = null;
  }
  const ret = (k: number) => returnsOver(months, events, k, today, ttm);
  const silence = paymentGap(r);
  return {
    rule: SUMMARY_RULE,
    asOf: today, through: end?.m ?? null, payer, last, freq: r.freq, perYear: r.perYear, variable: r.variable,
    ttm, ttmSpecial, n12: in12.length,
    fwd: payer && !late && fixed && lastReg ? lastReg.amount * r.perYear! : null,
    raise, cutPct, late, gap: silence && silence.to > addDays(today, -GAP_MATTERS_DAYS) ? silence : null, nextEst,
    g: growth(years, today, firstWholeYear(months[0]?.m ?? null)),
    r1: ret(1), r3: ret(3), r5: ret(5), r10: ret(10),
    px12: end && yearAgo ? end.close / yearAgo.close - 1 : null,
    years: years.slice(-12),
    sec: secSide(input.sec, events, input.splits ?? []),
  };
}

// ------------------------------------------------------------------ the table

export type Structure = "Stock" | "ADR" | "Fund";
export type TrapCode = "missing" | "short-list" | "price-fell" | "cut" | "late" | "gap" | "special" | "payout" | "extreme";
export const TRAP_LABEL: Readonly<Record<TrapCode, string>> = {
  missing: "payment missing",
  "short-list": "list incomplete",
  "price-fell": "price fell",
  cut: "payment cut",
  late: "payment overdue",
  gap: "gap in payments",
  special: "one-off payment",
  payout: "pays more than it earns",
  extreme: "check the figure",
};
/** A trailing yield at or above this, with the price down PRICE_FELL or more in twelve months, is flagged. */
export const TRAP_YIELD = 0.06;
export const TRAP_PRICE_FELL = -0.3;
export const TRAP_SPECIAL_SHARE = 0.3;
export const TRAP_EXTREME = 0.25;

/** One row of the table. Short keys: the whole table is one stored value the page loads. */
export type DivRow = {
  s: string; n: string; sec: string; kind: Structure;
  /**
   * tabs7-b (dataaudit9 O3): the day's close is off the read's own last close by a split-like ratio (basisBroken), so
   * the stored payments are per a different share than the price: yields are blank until the listing is read again.
   */
  basisBreak?: { readClose: number; readDay: string } | null;
  /** Latest stored close and its session. */
  p: number; pDay: string;
  /** Trailing and forward yield on that close. */
  yT: number | null; yF: number | null;
  ttm: number; fwd: number | null; special: number;
  freq: Freq; variable: boolean;
  lastDay: string | null; lastAmt: number | null; nextEst: string | null;
  streak: number; streakPlus: boolean; noCut: number; noCutPlus: boolean;
  g1: number | null; g3: number | null; g5: number | null; g10: number | null;
  raiseDay: string | null; raisePct: number | null;
  tr1: number | null; tr3: number | null; tr5: number | null; tr10: number | null;
  pr5: number | null; pr10: number | null; dv5: number | null; dv10: number | null;
  /** Last twelve months' income on $10,000 put in 5 and 10 years ago (shares bought then, dividends taken as cash). */
  inc5: number | null; inc10: number | null;
  /** SEC: dividends and buybacks in dollars over twelve months, the two payout ratios, and the period's end. */
  paid: number | null; buy: number | null; poE: number | null; poF: number | null; secEnd: string | null;
  /** "loss": paid while the base was zero or negative; "n/c": not comparable for this structure. */
  poNote: "loss" | "n/c" | null;
  check: "agrees" | "differs" | null;
  /** A long silence between payments that touches the figures (DivSummary.gap): its first and last day. */
  gap: [from: string, to: string] | null;
  /** Ex-days of the last twelve months that Marketstack's stored list holds and this list lacks (pipeline9). */
  missing?: string[];
  /** The list as a whole is short: payments of the last twelve months it has, and those the two lists hold together (pipeline10 b). */
  short?: { ours: number; both: number };
  traps: TrapCode[];
  /** The read day of the payments and returns, and the month the returns run through. */
  asOf: string; through: string | null;
  /**
   * The safety score (dividend-safety.ts, UNTESTED: its register entry is judged in 2028) and its five parts' points in
   * the order earnings, cash, debt, record, recent; null when it cannot be scored. Worked by the server, which passes
   * it in, so this file does not import the score.
   */
  sc: number | null; scp: Array<number | null> | null;
  /** tabs13: why a part has no points, in the same order (dividend-safety.ts PartWhy); absent on older tables. */
  scw?: Array<"nc" | "nosec" | "nofig" | null> | null;
  /** Structure label (REIT, BDC, MLP) and market value in $ millions (optional: a table built before stage C has neither). */
  form?: Form | null; cap?: number | null;
};

/**
 * `ind`: the exchange's industry (the site's stock lists); `cap`: market value in $ millions (same lists); `form`: the
 * structure label when already worked out (the page passes the row's own, so it never works it out differently).
 */
export type ListingInfo = { name: string; sector: string; kind: Structure; ind?: string; cap?: number | null; form?: Form | null };

/**
 * tabs7-b: the share class of the ADR pairs whose listing master gives both classes one name (Nasdaq Trader's
 * directory, read 2026-12-14: Petrobras, Bradesco, Cemig). From each issuer's ADR programme: PBR common, PBR.A
 * preferred; BBD preferred, BBDO common; CIG preferred, CIG.C common.
 */
export const SHARE_CLASS: Readonly<Record<string, string>> = { PBR: "common", "PBR-A": "preferred", BBD: "preferred", BBDO: "common", CIG: "preferred", "CIG-C": "common" };

/**
 * tabs7-b: listings that share one company name are told apart by their class: the written-down class, else the class
 * letter in the ticker ("BF-B" → "class B"), else the ticker itself. A one-listing name is left as it is. Pure: returns
 * a new map.
 */
export function classNames<T extends { name: string }>(m: ReadonlyMap<string, T>): Map<string, T> {
  const by = new Map<string, string[]>();
  for (const [s, v] of m) {
    const k = v.name.trim().toLowerCase();
    if (k) by.set(k, [...(by.get(k) ?? []), s]);
  }
  const out = new Map(m);
  for (const syms of by.values()) {
    if (syms.length < 2) continue;
    for (const s of syms) {
      const v = m.get(s)!;
      const letter = /-([A-Z])$/.exec(s)?.[1];
      const cls = SHARE_CLASS[s] ?? (letter ? `class ${letter}` : s);
      out.set(s, { ...v, name: `${v.name.trim()} (${cls})` });
    }
  }
  return out;
}

/**
 * A payer whose legal structure makes it pay differently from an ordinary company (dividends stage C, 2026-12-14):
 * REIT (a property trust: must pay out most of its taxable income, pays from funds from operations), BDC (a business
 * development company: a listed lender that must pay out most of its taxable income, pays from net investment
 * income), MLP (a partnership: pays "distributions" from distributable cash flow, with a K-1 tax form, not a 1099).
 */
export type Form = "REIT" | "BDC" | "MLP";
export const FORM_LABEL: Readonly<Record<Form, string>> = { REIT: "REIT (property trust)", BDC: "BDC (listed lender)", MLP: "MLP (partnership)" };
export const FORM_TEXT: Readonly<Record<Form, string>> = {
  REIT: "A real estate investment trust must pay out most of its taxable income, and pays from funds from operations (profit with property depreciation added back), which the site does not store. Its payout ratio on profit or free cash flow is not comparable with an ordinary company's.",
  BDC: "A business development company is a listed lender to smaller companies. It must pay out most of its taxable income, so its payments rise and fall with its lending income, and specials are common. Its payout is shown on profit as filed; its own measure, net investment income, is not stored.",
  MLP: "A master limited partnership pays distributions from distributable cash flow, which the site does not store, so its payout ratio is not comparable. Holders get a K-1 tax form, not a 1099, and the units can complicate tax-advantaged accounts.",
};
/**
 * US-listed business development companies, written down 2026-12-14 from the builder's own list and checked only
 * against the names in the site's stock lists (no outside read). A listing with "BDC" in its name counts too. A BDC
 * missing here is simply labelled a stock: the label is a reading aid, not a filter on any figure.
 */
export const BDC_SYMBOLS: ReadonlySet<string> = new Set([
  "ARCC", "BXSL", "OBDC", "FSK", "MAIN", "GBDC", "HTGC", "TSLX", "OCSL", "PSEC", "GSBD", "NMFC", "CSWC", "TCPC", "SLRC",
  "BBDC", "CGBD", "TRIN", "HRZN", "PFLT", "PNNT", "GAIN", "GLAD", "FDUS", "MFIC", "CCAP", "BCSF", "PSBD", "MSDL", "NCDL",
  "OFS", "SAR", "WHF", "MRCC", "SCM", "TPVG", "GECC", "RAND", "OXSQ", "KBDC",
]);
const EXCHANGE_REIT = "Real Estate Investment Trusts";

/** The structure label from the listing's own name, the exchange's industry and the BDC list; null for an ordinary company or a fund. */
export function formOf(info: Pick<ListingInfo, "name" | "kind" | "ind" | "form">, symbol = ""): Form | null {
  if (info.form !== undefined) return info.form;
  if (info.kind === "Fund") return null;
  if (BDC_SYMBOLS.has(symbol.toUpperCase()) || /\bBDC\b|Business Development Compan/.test(info.name)) return "BDC";
  if (info.ind === EXCHANGE_REIT || /\b(REIT|Realty|Properties Trust|Property Trust)\b/i.test(info.name)) return "REIT";
  // The legal form in the name ("L.P.", "LP", "Limited Partner"): "Partners" alone also names corporations ("PJT Partners Inc.").
  if (/\bL\.P\.?(?=\s|$|,)|\bLP\b|Limited Partner/.test(info.name)) return "MLP";
  return null;
}

/**
 * Why a payout ratio on earnings or free cash flow does not describe this listing. Stage C (2026-12-14, before any
 * dividend mark was written): the structure comes from formOf, so a homebuilder or property manager in the Real Estate
 * sector keeps its payout ratio, and a corporation named "... Partners Inc." is no longer read as a partnership.
 */
export function payoutNotComparable(info: ListingInfo, symbol = ""): string | null {
  if (info.kind === "Fund") return "A fund passes on what its holdings pay; it has no earnings or free cash flow of its own.";
  const form = formOf(info, symbol);
  if (form === "REIT") return "Payout ratio not comparable for this structure: property trusts pay from funds from operations, which the site does not store.";
  if (form === "MLP") return "Payout ratio not comparable for this structure: partnerships pay from distributable cash flow, which the site does not store.";
  return null;
}

/** Market value bands for the page's filter ($ millions, the site's stock lists' own figure). */
export type CapBand = "" | "mega" | "large" | "mid" | "small" | "none";
export const CAP_BANDS: ReadonlyArray<[CapBand, string]> = [["", "Any size"], ["mega", "Over $200B"], ["large", "$10B to $200B"], ["mid", "$2B to $10B"], ["small", "Under $2B"], ["none", "Size not on file"]];
export function capBand(capM: number | null | undefined): Exclude<CapBand, ""> {
  if (capM == null || !(capM > 0)) return "none";
  return capM >= 200_000 ? "mega" : capM >= 10_000 ? "large" : capM >= 2_000 ? "mid" : "small";
}

export function traps(s: DivSummary, yT: number | null, info: ListingInfo): TrapCode[] {
  const out: TrapCode[] = [];
  if (yT != null && yT >= TRAP_YIELD && s.px12 != null && s.px12 <= TRAP_PRICE_FELL) out.push("price-fell");
  // A fund passes on what its holdings pay: a smaller payment is not a cut of a set rate.
  if (s.cutPct != null && info.kind !== "Fund") out.push("cut");
  if (s.late) out.push("late");
  if (s.gap) out.push("gap");
  if (s.ttm > 0 && s.ttmSpecial / s.ttm >= TRAP_SPECIAL_SHARE) out.push("special");
  if (s.sec && !payoutNotComparable(info) && (s.sec.lossEarnings || (s.sec.payoutEarnings != null && s.sec.payoutEarnings > 1)) && (s.sec.lossFcf || (s.sec.payoutFcf != null && s.sec.payoutFcf > 1))) out.push("payout");
  if (yT != null && yT >= TRAP_EXTREME) out.push("extreme");
  return out;
}

/**
 * pipeline9: the row with the payments its list lacks named. A row read as overdue only because its newest payment is
 * the missing one loses that flag: the dividend was not stopped.
 */
export function withMissing(row: DivRow, missing: Missing | null): DivRow {
  if (!missing?.days.length) return row;
  const paidSince = row.lastDay != null && missing.days[missing.days.length - 1] > row.lastDay;
  return { ...row, missing: [...missing.days], ...(missing.short ? { short: missing.short } : {}), traps: [missing.short ? "short-list" : "missing", ...row.traps.filter((t) => !(t === "late" && paidSince))] };
}

/** What a trap chip says in full, with the row's own figures. */
export function trapText(code: TrapCode, row: Pick<DivRow, "yT" | "ttm" | "special" | "lastDay" | "poE" | "poF" | "poNote" | "gap" | "missing" | "short">, s?: Pick<DivSummary, "px12" | "cutPct"> | null): string {
  const pct = (x: number | null | undefined, d = 0) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);
  switch (code) {
    case "missing": {
      const days = row.missing ?? [];
      return `Marketstack's stored list has ${days.length === 1 ? "a payment" : `${days.length} payments`} of the last twelve months (ex-dividend ${days.join(", ")}) that Yahoo's list lacks. Every figure here is worked from Yahoo's list, so the trailing yield may be too low.`;
    }
    case "short-list": {
      const { ours, both } = row.short ?? { ours: 0, both: 0 };
      return `Yahoo's list holds ${ours === 0 ? "none" : `only ${ours}`} of about ${both} payments of the last twelve months; Marketstack's stored list holds the rest. The yield, growth and streak here are worked from Yahoo's list, so do not rely on them for this payer.`;
    }
    case "price-fell": return `The yield is high partly because the price fell${s?.px12 != null ? ` ${pct(-s.px12)}` : ""} over the last twelve complete months. A falling price lifts a trailing yield without a cent more being paid.`;
    case "cut": return `The latest regular payment was${s?.cutPct != null ? ` ${pct(-s.cutPct)}` : ""} lower than the one before. The trailing yield still counts the larger payments.`;
    case "late": return `No payment since ${row.lastDay ?? "–"}, later than its usual rhythm: the dividend may have been stopped. The trailing yield counts payments that may not repeat.`;
    case "gap": return `No payment is on file between ${row.gap?.[0] ?? "–"} and ${row.gap?.[1] ?? "–"}, after which payments came back at about the old size. Either the dividend was stopped for that time or the source is missing payments: the yield, growth and streak figures that span it may be wrong.`;
    case "special": return `${pct(row.ttm > 0 ? row.special / row.ttm : null)} of the last twelve months' payments were one-off (special) payments, which are not part of the regular rate.`;
    case "payout": return `Dividends were more than both the profit and the free cash flow of the same twelve months (SEC filings)${row.poNote === "loss" ? ", or were paid in a loss-making period" : ""}.`;
    case "extreme": return `A trailing yield of ${pct(row.yT, 1)} is rarely a regular dividend: check the payments (a large one-off, a liquidation, or a figure on the wrong share basis).`;
  }
}

/**
 * tabs7-b (dataaudit9 O3): the read's last close against the day's close moved by a split-like ratio (1.45 or more
 * either way: 3-for-2, 2-for-1, any reverse split). Payments are stored per share as of the read, so a split after it
 * makes ttm / close wrong by the split factor (4.0% shown as 8.0% after 2-for-1). A fall of 31% or more in the days
 * between reads also trips it; that only blanks the yields until the next read, never shows a wrong one. Pure.
 */
export const BASIS_BREAK = 1.45;
export function basisBroken(readClose: number | null | undefined, close: number): boolean {
  if (readClose == null || !(readClose > 0) || !(close > 0)) return false;
  const r = readClose / close;
  return r >= BASIS_BREAK || r <= 1 / BASIS_BREAK;
}

/**
 * A yield from cash a share a year over a price: the one formula the stored table (buildRow) and the page's live cells
 * use (fresh1, 2026-12-14). Null without a positive amount and price, or across a broken basis (a split since the read).
 */
export function yieldOn(perShare: number | null | undefined, price: number | null | undefined, broken = false): number | null {
  return !broken && perShare != null && perShare > 0 && price != null && price > 0 ? perShare / price : null;
}

/**
 * The yields at a live price: the stored close stands in when there is no live price, or when the live price is a
 * basis break away from it (a split the payments on file do not know yet: basisBroken). Pure.
 */
export function liveYields(row: Pick<DivRow, "ttm" | "fwd" | "special" | "p" | "basisBreak">, live: number | null | undefined): { price: number; live: boolean; yT: number | null; yF: number | null; yR: number | null } {
  const useLive = live != null && live > 0 && !basisBroken(row.p, live);
  const price = useLive ? (live as number) : row.p;
  const broken = !!row.basisBreak;
  return { price, live: useLive, yT: yieldOn(row.ttm, price, broken), yF: yieldOn(row.fwd, price, broken), yR: regularYield(row.ttm, row.special, price, row.basisBreak) };
}

export function buildRow(symbol: string, s: DivSummary, infoIn: ListingInfo, quote: { close: number; day: string }, safe: { sc: number | null; scp: Array<number | null> | null; scw?: Array<"nc" | "nosec" | "nofig" | null> | null } = { sc: null, scp: null }, read: { close: number | null; day: string } | null = null): DivRow {
  const info: ListingInfo = { ...infoIn, form: formOf(infoIn, symbol) };
  const broken = !!read && basisBroken(read.close, quote.close);
  const yT = yieldOn(s.ttm, quote.close, broken);
  const nc = payoutNotComparable(info);
  const loss = !!s.sec && (s.sec.lossEarnings || s.sec.lossFcf);
  const inc = (r: Returns | null) => (r?.yieldOnCost != null ? 10_000 * r.yieldOnCost : null);
  return {
    s: symbol, n: info.name, sec: info.sector, kind: info.kind,
    p: quote.close, pDay: quote.day,
    basisBreak: broken && read?.close != null ? { readClose: read.close, readDay: read.day } : null,
    yT, yF: yieldOn(s.fwd, quote.close, broken),
    ttm: s.ttm, fwd: s.fwd, special: s.ttmSpecial,
    freq: s.freq, variable: s.variable,
    lastDay: s.last?.day ?? null, lastAmt: s.last?.amount ?? null, nextEst: s.nextEst,
    streak: s.g.streak, streakPlus: s.g.streakCapped, noCut: s.g.noCut, noCutPlus: s.g.noCutCapped,
    g1: s.g.g1, g3: s.g.g3, g5: s.g.g5, g10: s.g.g10,
    // A fund has no set rate to raise.
    raiseDay: info.kind === "Fund" ? null : (s.raise?.day ?? null), raisePct: info.kind === "Fund" ? null : (s.raise?.pct ?? null),
    tr1: s.r1?.total ?? null, tr3: s.r3?.total ?? null, tr5: s.r5?.total ?? null, tr10: s.r10?.total ?? null,
    pr5: s.r5?.price ?? null, pr10: s.r10?.price ?? null, dv5: s.r5?.fromDividends ?? null, dv10: s.r10?.fromDividends ?? null,
    inc5: inc(s.r5), inc10: inc(s.r10),
    paid: s.sec?.paid ?? null, buy: s.sec?.buybacks ?? null,
    poE: nc ? null : (s.sec?.payoutEarnings ?? null), poF: nc ? null : (s.sec?.payoutFcf ?? null), secEnd: s.sec?.end ?? null,
    poNote: nc ? "n/c" : loss ? "loss" : null,
    check: s.sec?.check ?? null,
    gap: s.gap ? [s.gap.from, s.gap.to] : null,
    traps: traps(s, yT, info),
    asOf: s.asOf, through: s.through,
    sc: safe.sc, scp: safe.scp, ...(safe.scw ? { scw: safe.scw } : {}),
    form: info.form ?? null, cap: info.cap != null && info.cap > 0 ? info.cap : null,
  };
}

export type DivCounts = {
  /** Listings with a stored close; of those, read for dividends; of those, payers (a payment in two years). */
  listed: number; read: number; payers: number;
  withSec: number; flagged: number; secAgrees: number; secDiffers: number;
  medianYield: number | null;
  /** Payers with a safety score (optional: a table built before stage B has none). */
  scored?: number;
};
export type DivView = { at: string; shape?: number; day: string; rows: DivRow[]; counts: DivCounts; oldestRead: string | null; newestRead: string | null };

export function viewCounts(rows: readonly DivRow[], listed: number, read: number): DivCounts {
  return {
    listed, read, payers: rows.length,
    withSec: rows.filter((r) => r.secEnd).length,
    flagged: rows.filter((r) => r.traps.length).length,
    secAgrees: rows.filter((r) => r.check === "agrees").length,
    secDiffers: rows.filter((r) => r.check === "differs").length,
    medianYield: median(rows.map((r) => r.yT).filter((y): y is number => y != null && y > 0)),
    scored: rows.filter((r) => r.sc != null).length,
  };
}

// ------------------------------------------------------------------ the reader's order

/** Stocks a pass reads at most, and how long a read stays current. */
export const PER_PASS = 16;
export const PASS_MS = 12_000;
export const REREAD_PAYER_DAYS = 14;
export const REREAD_OTHER_DAYS = 60;
export const RETRY_FAILED_DAYS = 3;

export type ReadState = { at: number; ok: boolean; payer: boolean };
/**
 * Which listings a pass reads, in order: never read first (most traded first, as `universe` is ordered), then the
 * due ones, oldest read first. Due: a payer after REREAD_PAYER_DAYS (a new payment or a changed rate shows within two
 * weeks), a non-payer after REREAD_OTHER_DAYS, a failed read after RETRY_FAILED_DAYS.
 */
export function readOrder(universe: readonly string[], have: ReadonlyMap<string, ReadState>, nowMs: number): string[] {
  const fresh: string[] = [];
  const due: Array<{ s: string; at: number }> = [];
  for (const s of universe) {
    const h = have.get(s);
    if (!h) { fresh.push(s); continue; }
    const days = (nowMs - h.at) / DAY_MS;
    if (days > (!h.ok ? RETRY_FAILED_DAYS : h.payer ? REREAD_PAYER_DAYS : REREAD_OTHER_DAYS)) due.push({ s, at: h.at });
  }
  due.sort((a, b) => a.at - b.at || (a.s < b.s ? -1 : 1));
  return [...fresh, ...due.map((d) => d.s)];
}

export const dividendsNote = (read: number, payers: number, failed: number, total: { read: number; listed: number; payers: number }, left: number): string =>
  `dividends: ${read} read (${payers} paying)${failed ? `, ${failed} not answered` : ""}; ${total.read} of ${total.listed} listings read, ${total.payers} payers${left ? `, ${left} waiting` : ""}`;

// ------------------------------------------------------------------ the page's filters

export type YieldBand = "any" | "2" | "4" | "6" | "8";
export type DivFilters = { search: string; sector: string; kind: "" | Structure; form: "" | Form | "plain"; cap: CapBand; freq: "" | Freq; yieldMin: YieldBand; streakMin: number; flags: "all" | "flagged" | "clean" };
export const NO_FILTERS: DivFilters = { search: "", sector: "", kind: "", form: "", cap: "", freq: "", yieldMin: "any", streakMin: 0, flags: "all" };
export const YIELD_BANDS: ReadonlyArray<[YieldBand, string]> = [["any", "Any yield"], ["2", "Yield 2% or more"], ["4", "Yield 4% or more"], ["6", "Yield 6% or more"], ["8", "Yield 8% or more"]];
export const STREAK_BANDS: ReadonlyArray<[number, string]> = [[0, "Any streak"], [1, "Raised last year"], [3, "3+ years of raises"], [5, "5+ years of raises"], [10, "10+ years of raises"]];

/** The yield columns a figure flagged "check the figure" would lead when sorted by. */
export const YIELD_SORT_KEYS: ReadonlySet<string> = new Set(["yT", "yR", "yF"]);

/**
 * tabs8 (2026-12-19, dataaudit11 O2): sorted by a yield, rows flagged "check the figure" (a trailing yield of 25% or
 * more, such as 1,571,267%) go after every other row, in the same order among themselves, still listed and still
 * flagged, so the real top yields lead. Other sorts are left as they are.
 */
export function figureChecksLast<T extends { traps: readonly TrapCode[] }>(rows: readonly T[], sortKey: string): T[] {
  if (!YIELD_SORT_KEYS.has(sortKey)) return [...rows];
  const odd = (r: T) => r.traps.includes("extreme");
  return [...rows.filter((r) => !odd(r)), ...rows.filter(odd)];
}

/** Flagged rows are never hidden by default: `flags: "clean"` is the visitor's own choice. */
export function passes(r: DivRow, f: DivFilters): boolean {
  if (f.sector && r.sec !== f.sector) return false;
  if (f.kind && r.kind !== f.kind) return false;
  // "plain": an ordinary company (a stock or ADR with no structure label).
  if (f.form && (f.form === "plain" ? r.kind === "Fund" || !!r.form : r.form !== f.form)) return false;
  if (f.cap && capBand(r.cap) !== f.cap) return false;
  if (f.freq && r.freq !== f.freq) return false;
  if (f.yieldMin !== "any" && !(r.yT != null && r.yT >= Number(f.yieldMin) / 100)) return false;
  if (f.streakMin > 0 && r.streak < f.streakMin) return false;
  if (f.flags === "flagged" && !r.traps.length) return false;
  if (f.flags === "clean" && r.traps.length) return false;
  const q = f.search.trim().toLowerCase();
  if (q && !r.s.toLowerCase().includes(q) && !r.n.toLowerCase().includes(q)) return false;
  return true;
}

/** The streak as shown: "7", or "11+" when it fills the stored window. */
// tabs7: a run of 0 is a figure (no raise in the last complete year), written "0", never a dash.
export const streakText = (n: number, plus: boolean): string => (n < 0 || !Number.isFinite(n) ? "–" : `${n}${plus ? "+" : ""}`);

/** tabs7: the trailing yield without the one-off payments: (paid in 12 months − specials) / price. Null without a price. */
export function regularYield(ttm: number, special: number, price: number | null | undefined, basisBreak?: unknown): number | null {
  if (basisBreak) return null;
  return price != null && price > 0 && Number.isFinite(ttm) && Number.isFinite(special) && ttm >= special ? (ttm - special) / price : null;
}
