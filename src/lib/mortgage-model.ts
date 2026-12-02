// The weekly Freddie Mac 30-year mortgage rate model for the registered forward test
// 2026-12-02-mortgage-treasury-conditional (research/register.json). Pure functions: no fetching, no clock reads
// (every "now" is passed in).
//
// The idea in plain words: Freddie Mac's survey (PMMS) collects lender quotes Monday to Wednesday and publishes on
// Thursday. Lenders move their quotes with the 10-year Treasury yield, so most of this week's change is already
// visible by Tuesday's close. Predicted rate = last week's published rate + beta x (the 10-year yield's change from
// last week's Monday-Wednesday average to this week's Monday-Tuesday average). The chance for "above X%" is the
// share of past misses of that prediction (the frozen miss table, 2022-12-01 to 2026-11-26) that would put the
// published rate, rounded to two decimals, above X.
//
// Rules kept from src/lib/outside/mortgage-rates.ts: never a flat 0 or 100 (a floor of 1/(n+1)), and never a chance
// within 12 hours of the question's close.

import { MORTGAGE_FIT, type MortgageFit } from "./mortgage-fit.ts";

export type TreasuryClose = { date: string; y10: number };
export type PmmsPoint = { date: string; rate30: number };
export type Rung = { level: number; strict?: boolean };

export const MIN_HOURS = 12;
export const ENTRY_ID = "2026-12-02-mortgage-treasury-conditional";

const DAY = 86400000;
function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}
function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
function mondayOf(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((dow + 6) % 7));
}
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
}
const round2 = (x: number) => Math.round(x * 100) / 100;
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Whether `now` is inside the registered write window: a Tuesday, 20:00 to 21:00 UTC (21:00 itself excluded). */
export function inWriteWindow(now: number): boolean {
  const d = new Date(now);
  return d.getUTCDay() === 2 && d.getUTCHours() === 20;
}

/**
 * The survey week a Tuesday write is about: its Monday, its Tuesday, the Thursday release, and last week's Monday.
 * (In a holiday week Freddie Mac may publish on Wednesday; the target is still this calendar week's survey.)
 */
export function surveyWeek(now: number): { monday: string; tuesday: string; thursday: string; lastMonday: string } {
  const monday = mondayOf(utcDay(now));
  return { monday, tuesday: addDays(monday, 1), thursday: addDays(monday, 3), lastMonday: addDays(monday, -7) };
}

/**
 * The 10-year change the model uses: mean of this week's Monday and Tuesday closes minus mean of last week's
 * Monday-Wednesday closes. A close missing on a market holiday simply drops out of its mean, as in the fit.
 */
export function tenYearChange(closes: TreasuryClose[], monday: string): { dT: number; lastWindow: TreasuryClose[]; thisWindow: TreasuryClose[] } | null {
  const pick = (from: string, n: number) => {
    const days = Array.from({ length: n }, (_, i) => addDays(from, i));
    return closes.filter((c) => days.includes(c.date) && Number.isFinite(c.y10)).sort((a, b) => (a.date < b.date ? -1 : 1));
  };
  const lastWindow = pick(addDays(monday, -7), 3);
  const thisWindow = pick(monday, 2);
  if (!lastWindow.length || !thisWindow.length) return null;
  const dT = mean(thisWindow.map((c) => c.y10)) - mean(lastWindow.map((c) => c.y10));
  return { dT: Math.round(dT * 10000) / 10000, lastWindow, thisWindow };
}

/** The predicted PMMS 30-year rate (not rounded). */
export function predictRate(lastRate: number, dT: number, fit: MortgageFit = MORTGAGE_FIT): number {
  return lastRate + fit.intercept + fit.beta * dT;
}

/**
 * Chance the published rate (two decimals) is above `level` (strictly, unless strict = false: "at or above").
 * Kept between 1/(n+1) and n/(n+1), n = the miss table's size.
 */
export function chanceAbove(predicted: number, level: number, fit: MortgageFit = MORTGAGE_FIT, strict = true): number {
  const eps = 1e-9;
  let hit = 0;
  for (const r of fit.residuals) {
    const v = round2(predicted + r);
    if (strict ? v > level + eps : v >= level - eps) hit++;
  }
  const n = fit.residuals.length;
  const floor = 1 / (n + 1);
  return Math.round(Math.min(1 - floor, Math.max(floor, hit / n)) * 1000) / 1000;
}

export type ModelResult =
  | {
      ok: true;
      predicted: number;
      dT: number;
      rungs: Array<{ level: number; strict: boolean; chance: number }>;
      inputs: { lastPmms: PmmsPoint; lastWindow: TreasuryClose[]; thisWindow: TreasuryClose[]; targetWeekMonday: string };
      fitVersion: string;
    }
  | { ok: false; reason: string };

/**
 * Chances for each "above X%" rung of this week's survey question. Needs: the latest published PMMS row, which must
 * be LAST week's (5 to 9 days before this week's Thursday); Treasury 10-year closes covering last week's Monday-
 * Wednesday and this week's Tuesday (Monday may be absent only on a market holiday); and a close at least 12 hours
 * away. Returns a plain reason instead of a chance when any of that is missing.
 */
export function mortgageRungChances(args: {
  lastPmms: PmmsPoint;
  closes: TreasuryClose[];
  rungs: Rung[];
  now: number;
  closesAt: number | null;
  fit?: MortgageFit;
}): ModelResult {
  const fit = args.fit ?? MORTGAGE_FIT;
  const week = surveyWeek(args.now);
  if (args.closesAt == null || !Number.isFinite(args.closesAt) || args.closesAt - args.now < MIN_HOURS * 3600000) {
    return { ok: false, reason: `No chance within ${MIN_HOURS} hours of the question's close.` };
  }
  if (!args.lastPmms || !Number.isFinite(args.lastPmms.rate30) || args.lastPmms.rate30 <= 0 || args.lastPmms.rate30 > 25) {
    return { ok: false, reason: "Last week's published survey rate is missing or not a usable number." };
  }
  if (args.rungs.some((r) => !Number.isFinite(r.level))) {
    return { ok: false, reason: "A rung of the question has no usable level." };
  }
  const gap = daysBetween(args.lastPmms.date, week.thursday);
  if (gap < 5 || gap > 9) {
    return { ok: false, reason: `The latest survey (${args.lastPmms.date}) is not last week's, so this week's change cannot be measured from it.` };
  }
  if (!args.closes.some((c) => c.date === week.tuesday && Number.isFinite(c.y10))) {
    return { ok: false, reason: `This week's Tuesday (${week.tuesday}) 10-year Treasury close is not published yet.` };
  }
  const t = tenYearChange(args.closes, week.monday);
  if (!t) return { ok: false, reason: "Last week's Monday-Wednesday 10-year Treasury closes are missing." };
  const predicted = predictRate(args.lastPmms.rate30, t.dT, fit);
  return {
    ok: true,
    predicted: Math.round(predicted * 10000) / 10000,
    dT: t.dT,
    rungs: args.rungs.map((r) => ({ level: r.level, strict: r.strict !== false, chance: chanceAbove(predicted, r.level, fit, r.strict !== false) })),
    inputs: { lastPmms: args.lastPmms, lastWindow: t.lastWindow, thisWindow: t.thisWindow, targetWeekMonday: week.monday },
    fitVersion: fit.fitVersion,
  };
}

export type CrowdRung = { ticker: string; level: number; strict: boolean; bid: number | null; ask: number | null };

export type MortgageLedgerRow = {
  entryId: string;
  fitVersion: string;
  eventTicker: string;
  surveyThursday: string;
  writtenAt: string;
  inWindow: boolean;
  closesAt: string | null;
  rungs: Array<{ ticker: string; level: number; strict: boolean; bid: number | null; ask: number | null; crowdMid: number | null; ours: number | null }>;
  predicted: number | null;
  dT: number | null;
  inputs: { lastPmms: PmmsPoint; lastWindow: TreasuryClose[]; thisWindow: TreasuryClose[] } | null;
  reason: string | null;
};

/** Crowd mid from a quote in 0-1 units: the bid-ask midpoint, null when either side is missing. */
export function crowdMid(bid: number | null, ask: number | null): number | null {
  if (bid == null || ask == null || !Number.isFinite(bid) || !Number.isFinite(ask) || ask < bid) return null;
  return Math.round(((bid + ask) / 2) * 10000) / 10000;
}

/**
 * The row the collector stores once per week, in the Tuesday 20:00-21:00 UTC read: one entry per rung with the
 * crowd's quote and mid and our chance (null with a reason when the model gave none), plus every input used.
 */
export function mortgageLedgerRow(args: {
  eventTicker: string;
  crowd: CrowdRung[];
  lastPmms: PmmsPoint;
  closes: TreasuryClose[];
  now: number;
  closesAt: number | null;
  fit?: MortgageFit;
}): MortgageLedgerRow {
  const fit = args.fit ?? MORTGAGE_FIT;
  const res = mortgageRungChances({ lastPmms: args.lastPmms, closes: args.closes, rungs: args.crowd.map((c) => ({ level: c.level, strict: c.strict })), now: args.now, closesAt: args.closesAt, fit });
  return {
    entryId: ENTRY_ID,
    fitVersion: fit.fitVersion,
    eventTicker: args.eventTicker,
    surveyThursday: surveyWeek(args.now).thursday,
    writtenAt: new Date(args.now).toISOString(),
    inWindow: inWriteWindow(args.now),
    closesAt: args.closesAt != null && Number.isFinite(args.closesAt) ? new Date(args.closesAt).toISOString() : null,
    rungs: args.crowd.map((c, i) => ({ ticker: c.ticker, level: c.level, strict: c.strict, bid: c.bid, ask: c.ask, crowdMid: crowdMid(c.bid, c.ask), ours: res.ok ? res.rungs[i].chance : null })),
    predicted: res.ok ? res.predicted : null,
    dT: res.ok ? res.dT : null,
    inputs: res.ok ? { lastPmms: res.inputs.lastPmms, lastWindow: res.inputs.lastWindow, thisWindow: res.inputs.thisWindow } : null,
    reason: res.ok ? null : res.reason,
  };
}

/** Multi-rung Brier score of one event: mean over rungs of (chance - outcome)^2; outcome from the published rate. */
export function eventBrier(chances: Array<{ level: number; strict: boolean; p: number }>, published: number): number {
  const eps = 1e-9;
  const s = chances.reduce((acc, c) => {
    const hit = c.strict ? published > c.level + eps : published >= c.level - eps;
    return acc + (c.p - (hit ? 1 : 0)) ** 2;
  }, 0);
  return s / chances.length;
}
