// The forward test of the frozen exploder score: research/register.json entry
// 2026-12-02-exploder-score-forward. Pure arithmetic only: no network, no database, no clock
// (every function that needs "now" is handed it). src/lib/exploder-forward.server.ts reads the
// prices and the database and calls these.
//
// The conditions are NOT re-implemented here. The readings, the eligibility arithmetic, the
// fifths and the month-block standard error are imported from scripts/exploder-lib.mjs, the
// exact functions the history study (2026-12-02-exploder-anatomy, scripts/backtest-exploder.mjs)
// ran, and the score is src/lib/exploder-score.ts unchanged. exploder-forward.test.ts feeds the
// same bars through the study's path and this path and checks the groups and scores are equal;
// exploder-forward.study.test.ts checks this path against the study's own stored readings.
//
// CHOICES THE REGISTER LEFT OPEN, fixed here before any forward pick or outcome existed
// (2026-12-02), never to be changed after a result is seen:
//
// WEEK AND WINDOW
// - The pick day D is the week's last US session (Monday to Friday, the NYSE holidays listed in
//   NYSE_HOLIDAYS below left out; past 2028 only weekends are known). The read window opens at
//   21:30 UTC on D (after the 4 pm New York close in both summer and winter time) and shuts at
//   13:30 UTC on the next session (the brief's fixed time; in winter that is an hour before
//   the real open, so it errs early). A list not written by then is SKIPPED and counted.
// - D must be SPY's newest bar when the read starts; if SPY has no bar on D (a wrong holiday
//   entry, a late feed) the read does not start, and if that lasts past the window the week is
//   skipped with that reason.
// - Every reading is cut at D: bars dated after D are dropped. A stock with no bar on D is not
//   eligible (the study: "a stock-day is on a grid date when the stock has a bar that day").
//
// ELIGIBILITY
// - A close of $1 or more and an average close x volume of $1 million or more over the 20 bars
//   to D, as the register says, AND at least 250 earlier bars of the stock's own (251 bars to
//   D). The study's sample required those 250 bars (its eligible()), and without them a stock
//   has no reading for 13 of the 14 company conditions, so it would be scored on its month
//   alone. The only part of the study's eligible() left out is the 60 later bars, which a
//   forward test cannot know. (Recent listings are therefore left out, as in the study.)
// - Bars are parsed as the study parsed its stock cache (parseChart: a bar needs a positive
//   close and a volume; a repeated last day keeps the later copy). SPY and the sector funds are
//   parsed as the study parsed its market series (parseMarket: closes only).
// - The stock list is src/lib/cheap-universe-data.ts as built on 2026-12-02. If that file is
//   ever rebuilt the collector stops (a rebuilt list is not the frozen list).
//
// GROUPS AND PICKS
// - The 14 company readings come from companyValues() with SPY and the stock's sector fund
//   aligned to the stock's own dates, exactly as backtest-exploder.mjs did. Fifths are taken
//   with fifths() among that day's eligible stocks (ties share a fifth; no reading = no group,
//   which the score treats as the lowest group). Month = D's calendar month.
// - The PICK list is the top tenth by score: floor(eligible x 0.1) stocks, ties broken by symbol
//   (A before Z).
//
// GRADING
// - G = the 60th SPY session after D. A week is graded once SPY has at least 63 sessions after D
//   (three spare sessions so every stock's bar on G has been posted).
// - For each eligible stock (picks included) one series is fetched at grading time; the pick-day
//   close and every outcome close come from it, so a split in between cancels. The window is the
//   stock's own bars dated after D up to and including G. EXPLODE: some close in it at least 50%
//   above the pick-day close. COLLAPSE: some close at least 40% below. 60-session return: the
//   last close in it over the pick-day close.
// - A stock that has a bar on D but none on or after G stopped trading inside the window: it
//   stays in the count with its last price (status "stopped").
// - A stock with no price at grading (no series, or no bar on D) counts as COLLAPSE with a
//   return of -100% (the register's rule for a failure), unless its symbol is listed in kv
//   "exploder-forward-bought-out" (the owner's record of buyouts), in which case it is left out
//   of picks and base alike and reported separately. With no such record a no-price stock is
//   treated as a failure. A read that fails for another reason is retried; after 3 failed
//   attempts the stock counts as no price. (2026-12-05, before any week was graded: an empty
//   or not-found reply is retried the same way, so a single blip is not graded as no price.)
//
// THE TALLY AND THE PASS RULE
// - Rates are pooled over stock-weeks. "The eligible stocks' rate" is every eligible stock on
//   the same dates, picks included (as the study's base). Standard errors: 1,000 resamples of
//   whole calendar months (month of D), picks and base drawn together: compareGroup() from the
//   study for the EXPLODE excess, the same resampling for the difference in average return.
// - Judged on the first 26 graded weeks once 26 are graded; or, if fewer, on 2028-01-31 with
//   every week graded by then if there are at least 13; else VOID.
// - HOLDS FORWARD: picks' EXPLODE rate >= 1.5 x the base's, excess >= 2 standard errors, and the
//   excess beats at least 95% of the 200 random tenths. Otherwise NO EDGE. VOID if more than 10%
//   of random tenths clear the 1.5x-and-2-SE bar themselves.
// - WORTH HOLDING: picks' average return above the base's by >= 2 standard errors AND the picks'
//   median not below the base's median.
// - Random tenths: on each graded date, floor(eligible x 0.1) eligible stocks drawn without
//   replacement, 200 times. One seeded generator (FORWARD.seed) used in a fixed order: EXPLODE
//   SE, return SE, the 200 random tenths (draw, then its SE), the under-$5 EXPLODE SE, the
//   under-$5 return SE.
// - Under $5: stocks whose pick-day close (as written at pick time) was under $5 are left out
//   of picks and base alike; the picks are not re-chosen (they were written in advance).
//
// No list here is a list of stocks to buy or sell. The score finds stocks that swing hard: on
// history its top tenth also fell 40% far more often than the average stock.
import { avgDollarVolume, companyValues, compareGroup, fifths, median, mulberry32, RULE, SECTOR_FUND, tally } from "../../scripts/exploder-lib.mjs";
import { EXPLODER_SCORE_IDS, exploderScore, type ExploderGroups } from "./exploder-score.ts";

export const REGISTER_ID = "2026-12-02-exploder-score-forward";
export const REGISTERED_ON = "2026-12-02";

export const FORWARD = Object.freeze({
  horizon: 60,
  gradeSpare: 3,
  explode: 0.5,
  collapse: 0.4,
  topShare: 0.1,
  minPrice: 1,
  minDollarVolume: 1e6,
  minBars: 251,
  judgeWeeks: 26,
  judgeDeadline: "2028-01-31",
  minWeeks: 13,
  liftBar: 1.5,
  seBar: 2,
  retSeBar: 2,
  placeboDraws: 200,
  placeboBeat: 0.95,
  placeboMaxClear: 0.1,
  bootDraws: 1000,
  seed: 2026120202,
  underPrice: 5,
  noPriceAttempts: 3,
  /** Window opens at this UTC time on the pick day... */
  opensUtc: "21:30:00Z",
  /** ...and shuts at this UTC time on the next session. */
  shutsUtc: "13:30:00Z",
  frozenListDate: "2026-12-02",
});

// The study's arithmetic numbers must be the register's: a test checks these too.
if (RULE.minPrice !== FORWARD.minPrice || RULE.minDollarVolume !== FORWARD.minDollarVolume || RULE.lookback + 1 !== FORWARD.minBars || RULE.horizon !== FORWARD.horizon || RULE.explode !== FORWARD.explode || RULE.collapse !== FORWARD.collapse) {
  throw new Error("exploder-forward: the study's rule numbers moved");
}

/** The company conditions the score reads, in the order readings are stored. */
export const READ_IDS = EXPLODER_SCORE_IDS.filter((id) => id !== 30) as Array<Exclude<(typeof EXPLODER_SCORE_IDS)[number], 30>>;
/** Sector funds the collector reads beside SPY. */
export const FUNDS: readonly string[] = [...new Set(Object.values(SECTOR_FUND as Record<string, string>))].sort();
export const sectorFund = (sector: string): string | null => (SECTOR_FUND as Record<string, string>)[sector] ?? null;

// ------------------------------------------------------------------ calendar

/** NYSE full-day closures, 2026 to 2028, as published by the exchange. */
export const NYSE_HOLIDAYS: ReadonlySet<string> = new Set([
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
  "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19", "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
]);

const DAY_MS = 86400000;
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const weekday = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();
export const isSession = (day: string): boolean => weekday(day) !== 0 && weekday(day) !== 6 && !NYSE_HOLIDAYS.has(day);

export function nextSession(day: string): string {
  let d = addDays(day, 1);
  while (!isSession(d)) d = addDays(d, 1);
  return d;
}

/** The last session of the Monday-to-Friday week that holds `day`, or null if that week has none. */
export function weekLastSession(day: string): string | null {
  const monday = addDays(day, -((weekday(day) + 6) % 7));
  for (let k = 4; k >= 0; k--) {
    const d = addDays(monday, k);
    if (isSession(d)) return d;
  }
  return null;
}

/** The first pick day: the last session of the week the test was registered in. */
export const FIRST_WEEK = weekLastSession(REGISTERED_ON)!;

export type PickWindow = { day: string; opensAt: string; shutsAt: string; open: boolean };

/** The newest pick day whose read window has opened by `now`, with whether the window is still open. */
export function pickWindow(now: Date): PickWindow | null {
  const today = now.toISOString().slice(0, 10);
  for (let back = 0; back < 14; back++) {
    const d = addDays(today, -back);
    if (weekLastSession(d) !== d) continue;
    const opensAt = `${d}T${FORWARD.opensUtc}`;
    if (Date.parse(opensAt) > now.getTime()) continue;
    const shutsAt = `${nextSession(d)}T${FORWARD.shutsUtc}`;
    return { day: d, opensAt, shutsAt, open: now.getTime() < Date.parse(shutsAt) };
  }
  return null;
}

/** Every pick day from the first one up to (not including) `until`. */
export function pickDaysBefore(until: string, from: string = FIRST_WEEK): string[] {
  const out: string[] = [];
  let d = from;
  for (let guard = 0; d < until && guard < 400; guard++) {
    if (weekLastSession(d) === d) out.push(d);
    d = addDays(d, 1);
  }
  return out;
}

/** A row's due time: 84 calendar days after D (60 sessions are never fewer). Readiness is decided by SPY's bars. */
export const dueAtFor = (day: string): string => `${addDays(day, 84)}T${FORWARD.opensUtc}`;

// ------------------------------------------------------------------ parsing

export type Bars = { days: string[]; closes: number[]; volumes: number[] };
export type Closes = { days: string[]; closes: number[] };

type ChartJson = { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null>; volume?: Array<number | null> }> } }> | null } };

/** Stock bars as the study parsed its stock cache (scripts/backtest-cheap-stocks.mjs parseChart). */
export function parseBars(json: unknown): Bars {
  const result = (json as ChartJson)?.chart?.result?.[0];
  const stamps = result?.timestamp ?? [];
  const q = result?.indicators?.quote?.[0] ?? {};
  const out: Bars = { days: [], closes: [], volumes: [] };
  stamps.forEach((t, k) => {
    const c = q.close?.[k];
    const v = q.volume?.[k];
    if (c == null || v == null || !Number.isFinite(c) || !(c > 0) || !Number.isFinite(v) || v < 0) return;
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    if (out.days.length && out.days[out.days.length - 1] === day) {
      out.closes[out.closes.length - 1] = c;
      out.volumes[out.volumes.length - 1] = v;
      return;
    }
    out.days.push(day);
    out.closes.push(c);
    out.volumes.push(v);
  });
  return out;
}

/** Market closes as the study parsed its market series (backtest-exploder.mjs parseMarket), with no cutoff. */
export function parseCloses(json: unknown): Closes {
  const result = (json as ChartJson)?.chart?.result?.[0];
  const stamps = result?.timestamp ?? [];
  const q = result?.indicators?.quote?.[0] ?? {};
  const out: Closes = { days: [], closes: [] };
  stamps.forEach((t, k) => {
    const c = q.close?.[k];
    if (c == null || !Number.isFinite(c)) return;
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    if (out.days.length && out.days[out.days.length - 1] === day) {
      out.closes[out.closes.length - 1] = c;
      return;
    }
    out.days.push(day);
    out.closes.push(c);
  });
  return out;
}

/** Bars dated on or before `day` only. */
export function cutBars<T extends Closes>(bars: T, day: string): T {
  let n = bars.days.length;
  while (n && bars.days[n - 1] > day) n -= 1;
  const out: Record<string, unknown> = { ...bars };
  for (const [k, v] of Object.entries(bars)) if (Array.isArray(v)) out[k] = v.slice(0, n);
  return out as T;
}

// ------------------------------------------------------------------ readings

/** One eligible stock's stored readings: the 14 company conditions in READ_IDS order (null = no reading). */
export type Reading = Array<number | null>;
export type ReadResult = { status: "eligible"; close: number; reading: Reading } | { status: "no-bar" | "short" | "under-price" | "thin" };

/**
 * A stock on pick day D: eligibility and its 14 readings, from its bars up to D only.
 * `spy` and `fund` are the market closes (already cut at D, or not: nothing after D is read).
 */
export function readStock(bars: Bars, day: string, spy: Closes, fund: Closes | null): ReadResult {
  const b = cutBars(bars, day);
  const i = b.days.length - 1;
  if (i < 0 || b.days[i] !== day) return { status: "no-bar" };
  if (b.days.length < FORWARD.minBars) return { status: "short" };
  if (!(b.closes[i] >= FORWARD.minPrice)) return { status: "under-price" };
  if (!(avgDollarVolume(b.closes, b.volumes, i) >= FORWARD.minDollarVolume)) return { status: "thin" };
  const spyMap = new Map(spy.days.map((d, k) => [d, spy.closes[k]]));
  const spyA = b.days.map((d) => spyMap.get(d) ?? NaN);
  let fundA: number[] | null = null;
  if (fund) {
    const fm = new Map(fund.days.map((d, k) => [d, fund.closes[k]]));
    fundA = b.days.map((d) => fm.get(d) ?? NaN);
  }
  const vals: number[] = companyValues(b.closes, b.volumes, i, spyA, fundA);
  return { status: "eligible", close: b.closes[i], reading: READ_IDS.map((id) => (Number.isFinite(vals[id - 1]) ? vals[id - 1] : null)) };
}

/** Readings survive a JSON round trip (NaN is stored as null). */
export const toNumber = (x: number | null | undefined): number => (x == null ? NaN : x);

export type Member = { symbol: string; close: number; reading: Reading };
export type Scored = { symbol: string; close: number; score: number; groups: ExploderGroups };

/** Every eligible stock's group for the 15 conditions on day D (1-based, as exploder-score.ts reads them). */
export function groupsForDay(members: Member[], day: string): ExploderGroups[] {
  const out: ExploderGroups[] = members.map(() => ({}));
  READ_IDS.forEach((id, j) => {
    const f: Int8Array = fifths(members.map((m) => toNumber(m.reading[j])));
    members.forEach((_, k) => {
      if (f[k] >= 0) out[k][id] = f[k] + 1;
    });
  });
  const month = Number(day.slice(5, 7));
  for (const g of out) g[30] = month;
  return out;
}

/** All eligible stocks scored and ranked (score high to low, ties by symbol), and the pick list (top tenth). */
export function scoreDay(members: Member[], day: string): { ranked: Scored[]; picks: Scored[] } {
  const groups = groupsForDay(members, day);
  const ranked = members.map((m, k) => ({ symbol: m.symbol, close: m.close, score: exploderScore(groups[k]), groups: groups[k] }));
  ranked.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0));
  return { ranked, picks: ranked.slice(0, Math.floor(ranked.length * FORWARD.topShare)) };
}

// ------------------------------------------------------------------ grading

/** G: the 60th SPY session after D, or null while SPY has fewer than 63 sessions after D. */
export function gradeDay(spy: Closes, day: string): string | null {
  const k = spy.days.indexOf(day);
  if (k < 0) return null;
  if (spy.days.length - 1 - k < FORWARD.horizon + FORWARD.gradeSpare) return null;
  return spy.days[k + FORWARD.horizon];
}

/** o = graded on its bars; s = stopped trading in the window (last price kept); n = no price. */
export type MemberStatus = "o" | "s" | "n";
export type MemberOutcome = { status: MemberStatus; explode: boolean; collapse: boolean; ret60: number };

/** One stock's outcome from one series fetched at grading time. `closes` null = no series. */
export function gradeMember(series: Closes | null, day: string, g: string): MemberOutcome {
  const k = series ? series.days.indexOf(day) : -1;
  if (!series || k < 0 || !(series.closes[k] > 0)) return { status: "n", explode: false, collapse: true, ret60: -1 };
  const c0 = series.closes[k];
  let hi = -Infinity;
  let lo = Infinity;
  let last = c0;
  let reachedG = false;
  for (let j = k + 1; j < series.days.length; j++) {
    if (series.days[j] >= g) reachedG = true;
    if (series.days[j] > g) break;
    const c = series.closes[j];
    if (c > hi) hi = c;
    if (c < lo) lo = c;
    last = c;
  }
  return { status: reachedG ? "o" : "s", explode: hi / c0 - 1 >= FORWARD.explode, collapse: lo / c0 - 1 <= -FORWARD.collapse, ret60: last / c0 - 1 };
}

/** A graded week, compact: one character or number per member, in the week row's member order. */
export type WeekOutcome = { g: string; s: string; e: string; c: string; r: number[] };

export function packOutcomes(g: string, list: MemberOutcome[]): WeekOutcome {
  return {
    g,
    s: list.map((o) => o.status).join(""),
    e: list.map((o) => (o.explode ? "1" : "0")).join(""),
    c: list.map((o) => (o.collapse ? "1" : "0")).join(""),
    r: list.map((o) => Math.round(o.ret60 * 1e6) / 1e6),
  };
}

// ------------------------------------------------------------------ tally and verdict

export type WeekRecord = {
  day: string;
  skipped: boolean;
  gradedAt: string | null;
  symbols: string[];
  closes: number[];
  picks: string[];
  outcome: WeekOutcome | null;
};

export type Side = { n: number; explodeRate: number | null; collapseRate: number | null; meanRet: number | null; medianRet: number | null };
export type Cmp = { lift: number | null; excess: number | null; se: number | null; z: number | null; months: number };
export type RetCmp = { diff: number | null; se: number | null; z: number | null };
export type ForwardStatus = "collecting" | "HOLDS FORWARD" | "NO EDGE" | "VOID";

export type ForwardTally = {
  registerId: string;
  computedAt: string;
  weeksWritten: number;
  weeksSkipped: number;
  weeksGraded: number;
  judged: boolean;
  /** Weeks the numbers below are taken over (all graded weeks until judged). */
  weeksUsed: number;
  firstDay: string | null;
  lastDay: string | null;
  status: ForwardStatus;
  worth: "WORTH HOLDING" | "NOT WORTH HOLDING" | null;
  statusNote: string;
  picks: Side;
  base: Side;
  explode: Cmp;
  ret: RetCmp;
  placebo: { draws: number; beatShare: number | null; clearShare: number | null; void: boolean };
  under5: { picks: Side; base: Side; explode: Cmp; ret: RetCmp };
  picksCount: number;
  distinctPicks: number;
  noPricePicks: number;
  stoppedPicks: number;
  boughtOutLeftOut: number;
};

type Row = { week: number; month: number; pick: boolean; explode: number; collapse: number; ret: number; close: number };

const sideOf = (rows: Row[]): Side => {
  const n = rows.length;
  if (!n) return { n: 0, explodeRate: null, collapseRate: null, meanRet: null, medianRet: null };
  let e = 0;
  let c = 0;
  let s = 0;
  for (const r of rows) {
    e += r.explode;
    c += r.collapse;
    s += r.ret;
  }
  return { n, explodeRate: e / n, collapseRate: c / n, meanRet: s / n, medianRet: median(rows.map((r) => r.ret)) };
};

function explodeCmp(rows: Row[], isPick: (r: Row, k: number) => boolean, nMonths: number, rng: () => number): Cmp {
  const groups = Int8Array.from(rows, (r, k) => (isPick(r, k) ? 0 : -1));
  const t = tally(groups, Int32Array.from(rows, (r) => r.month), Uint8Array.from(rows, (r) => r.explode), new Uint8Array(rows.length).fill(1), 1, nMonths);
  const c = compareGroup(t, 0, rng, FORWARD.bootDraws);
  return { lift: c.lift, excess: c.excess, se: c.se, z: c.z, months: c.groupMonths };
}

/** Difference in average 60-session return (picks minus base), with a month-block standard error. */
function retCmp(rows: Row[], nMonths: number, rng: () => number): RetCmp {
  const pN = new Float64Array(nMonths);
  const pS = new Float64Array(nMonths);
  const bN = new Float64Array(nMonths);
  const bS = new Float64Array(nMonths);
  for (const r of rows) {
    bN[r.month] += 1;
    bS[r.month] += r.ret;
    if (r.pick) {
      pN[r.month] += 1;
      pS[r.month] += r.ret;
    }
  }
  const months: number[] = [];
  for (let m = 0; m < nMonths; m++) if (bN[m] > 0) months.push(m);
  const sum = (a: Float64Array) => months.reduce((s, m) => s + a[m], 0);
  const n = sum(pN);
  const bn = sum(bN);
  const diff = n && bn ? sum(pS) / n - sum(bS) / bn : null;
  let se: number | null = null;
  const pickMonths = months.filter((m) => pN[m] > 0).length;
  if (diff != null && pickMonths >= 2 && months.length >= 2) {
    const d: number[] = [];
    for (let k = 0; k < FORWARD.bootDraws; k++) {
      let a = 0;
      let as = 0;
      let b = 0;
      let bs = 0;
      for (let j = 0; j < months.length; j++) {
        const m = months[Math.floor(rng() * months.length)];
        a += pN[m];
        as += pS[m];
        b += bN[m];
        bs += bS[m];
      }
      if (a && b) d.push(as / a - bs / b);
    }
    if (d.length >= 2) {
      const mu = d.reduce((s, x) => s + x, 0) / d.length;
      const sd = Math.sqrt(d.reduce((s, x) => s + (x - mu) ** 2, 0) / (d.length - 1));
      se = Number.isFinite(sd) ? sd : null;
    }
  }
  return { diff, se, z: diff != null && se != null && se > 0 ? diff / se : null };
}

const clearsBar = (c: Cmp) => c.lift != null && c.z != null && c.lift >= FORWARD.liftBar && c.z >= FORWARD.seBar;

/** Which graded weeks are judged, and whether the test is judged yet, as of `today`. */
export function judgeWeeks(weeks: WeekRecord[], today: string): { judged: boolean; use: WeekRecord[]; voidReason: string | null } {
  const graded = weeks.filter((w) => !w.skipped && w.outcome && w.gradedAt).sort((a, b) => (a.day < b.day ? -1 : 1));
  // Judged ONCE: on the deadline the weeks graded by then decide, and weeks graded after it can
  // never turn that verdict into a 26-week one (reviewer fix: the 26-week branch used to be
  // checked first, so grading that went on past the deadline could re-judge the test).
  const byDeadline = graded.filter((w) => w.gradedAt!.slice(0, 10) <= FORWARD.judgeDeadline);
  if (byDeadline.length >= FORWARD.judgeWeeks || (today < FORWARD.judgeDeadline && graded.length >= FORWARD.judgeWeeks)) {
    const pool = byDeadline.length >= FORWARD.judgeWeeks ? byDeadline : graded;
    return { judged: true, use: pool.slice(0, FORWARD.judgeWeeks), voidReason: null };
  }
  if (today >= FORWARD.judgeDeadline) {
    if (byDeadline.length >= FORWARD.minWeeks) return { judged: true, use: byDeadline, voidReason: null };
    return { judged: true, use: byDeadline, voidReason: `only ${byDeadline.length} weeks were graded by ${FORWARD.judgeDeadline} (at least ${FORWARD.minWeeks} needed)` };
  }
  return { judged: false, use: graded, voidReason: null };
}

/**
 * The forward tally over the written weeks. `boughtOut` = symbols the owner recorded as bought
 * out (left out of picks and base when they have no price). `today` decides judging.
 */
export function forwardTally(weeks: WeekRecord[], options: { today: string; computedAt?: string; boughtOut?: ReadonlySet<string> }): ForwardTally {
  const boughtOut = options.boughtOut ?? new Set<string>();
  const { judged, use, voidReason } = judgeWeeks(weeks, options.today);
  const monthKeys = [...new Set(use.map((w) => w.day.slice(0, 7)))].sort();
  const nMonths = Math.max(1, monthKeys.length);
  const rows: Row[] = [];
  const weekRows: number[][] = [];
  const pickSymbols = new Set<string>();
  let noPricePicks = 0;
  let stoppedPicks = 0;
  let boughtOutLeftOut = 0;
  use.forEach((w, wi) => {
    const o = w.outcome!;
    const picks = new Set(w.picks);
    const month = monthKeys.indexOf(w.day.slice(0, 7));
    const list: number[] = [];
    w.symbols.forEach((s, k) => {
      const st = o.s[k] as MemberStatus;
      const pick = picks.has(s);
      if (st === "n" && boughtOut.has(s)) {
        boughtOutLeftOut += 1;
        return;
      }
      if (pick) {
        pickSymbols.add(s);
        if (st === "n") noPricePicks += 1;
        if (st === "s") stoppedPicks += 1;
      }
      list.push(rows.length);
      rows.push({ week: wi, month, pick, explode: o.e[k] === "1" ? 1 : 0, collapse: o.c[k] === "1" ? 1 : 0, ret: o.r[k], close: w.closes[k] });
    });
    weekRows.push(list);
  });
  const rng = mulberry32(FORWARD.seed);
  const picks = rows.filter((r) => r.pick);
  const explode = explodeCmp(rows, (r) => r.pick, nMonths, rng);
  const ret = retCmp(rows, nMonths, rng);
  // Placebo: random tenths of the eligible stocks on the same dates.
  let beat = 0;
  let clear = 0;
  let ran = 0;
  if (rows.length && picks.length) {
    for (let p = 0; p < FORWARD.placeboDraws; p++) {
      const chosen = new Uint8Array(rows.length);
      for (const list of weekRows) {
        const take = Math.floor(list.length * FORWARD.topShare);
        const pool = list.slice();
        for (let k = 0; k < take; k++) {
          const j = k + Math.floor(rng() * (pool.length - k));
          [pool[k], pool[j]] = [pool[j], pool[k]];
          chosen[pool[k]] = 1;
        }
      }
      const c = explodeCmp(rows, (_, k) => chosen[k] === 1, nMonths, rng);
      ran += 1;
      if (explode.excess != null && c.excess != null && c.excess < explode.excess) beat += 1;
      if (clearsBar(c)) clear += 1;
    }
  }
  const beatShare = ran ? beat / ran : null;
  const clearShare = ran ? clear / ran : null;
  const placeboVoid = clearShare != null && clearShare > FORWARD.placeboMaxClear;
  const under = rows.filter((r) => r.close >= FORWARD.underPrice);
  const under5 = { picks: sideOf(under.filter((r) => r.pick)), base: sideOf(under), explode: explodeCmp(under, (r) => r.pick, nMonths, rng), ret: retCmp(under, nMonths, rng) };
  const pSide = sideOf(picks);
  const bSide = sideOf(rows);
  let status: ForwardStatus = "collecting";
  let worth: ForwardTally["worth"] = null;
  let statusNote: string;
  if (!judged) {
    statusNote = `Not judged yet: ${use.length} of ${FORWARD.judgeWeeks} weeks graded (or judged on ${FORWARD.judgeDeadline} with at least ${FORWARD.minWeeks}). Running figures only.`;
  } else if (voidReason) {
    status = "VOID";
    statusNote = `VOID: ${voidReason}.`;
  } else if (placeboVoid) {
    status = "VOID";
    statusNote = `VOID: ${((clearShare ?? 0) * 100).toFixed(1)}% of random tenths cleared the bar themselves (more than 10%), so the harness is faulty.`;
  } else {
    const holds = clearsBar(explode) && beatShare != null && beatShare >= FORWARD.placeboBeat;
    status = holds ? "HOLDS FORWARD" : "NO EDGE";
    const better = ret.z != null && ret.z >= FORWARD.retSeBar && pSide.medianRet != null && bSide.medianRet != null && pSide.medianRet >= bSide.medianRet;
    worth = better ? "WORTH HOLDING" : "NOT WORTH HOLDING";
    statusNote = holds
      ? better
        ? "Judged: its picks rose sharply more often than the average stock, and their returns were higher too."
        : "Judged: it finds stocks that move, not winners."
      : "Judged: no edge. Its picks did not rise sharply more often than the average stock by the registered bar.";
  }
  return {
    registerId: REGISTER_ID,
    computedAt: options.computedAt ?? `${options.today}T00:00:00.000Z`,
    weeksWritten: weeks.filter((w) => !w.skipped).length,
    weeksSkipped: weeks.filter((w) => w.skipped).length,
    weeksGraded: weeks.filter((w) => !w.skipped && w.outcome && w.gradedAt).length,
    judged,
    weeksUsed: use.length,
    firstDay: use[0]?.day ?? null,
    lastDay: use[use.length - 1]?.day ?? null,
    status,
    worth,
    statusNote,
    picks: pSide,
    base: bSide,
    explode,
    ret,
    placebo: { draws: ran, beatShare, clearShare, void: placeboVoid },
    under5,
    picksCount: picks.length,
    distinctPicks: pickSymbols.size,
    noPricePicks,
    stoppedPicks,
    boughtOutLeftOut,
  };
}
