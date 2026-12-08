// Options activity: how heavily each US stock's options traded, which way it leaned (calls against puts), and
// whether the day was unusual against the stock's own recent sessions; plus, for a few stocks, the largest
// contracts and the move the options price in, from a delayed chain. Pure: no network, no database.
//
// Sources (the server reader is src/lib/options-activity.server.ts):
//  (A) OCC, the options clearing house: one documented batch request returns the day's volume for EVERY underlying
//      https://marketdata.theocc.com/volume-query?reportDate=YYYYMMDD&format=csv&volumeQueryType=O&symbolType=ALL
//        &symbol=&reportType=D&accountType=ALL&productKind=ALL&porc=BOTH
//      Read 2026-12-02 for 2026-12-01: HTTP 200, 4.6 MB, 141,132 rows, 4,460 underlyings (4,451 with standard products), header
//        quantity,underlying,symbol,actype,porc,exchange,actdate
//      one row per (option product, account type C/F/M, call or put, exchange). Quantities count BOTH sides of each
//      trade (every underlying's call and put sums were even that day), so contracts = sides / 2. Adjusted products
//      (after splits and mergers) carry a digit in the product symbol ("2AAPL", "BA1") and are left out, so the
//      figure is the standard contracts only. Daily reports were noted elsewhere to need reportDate as yyyymmdd.
//  (B) Cboe's delayed quotes chain, 15 minutes delayed. Its shape is NOT verified from this machine (refused here);
//      parseCboeChain follows the commonly documented shape and returns null on anything else.
//  (C) Alpha Vantage HISTORICAL_OPTIONS is a premium-only function (its documentation, read 2026-12-02), so it is
//      not used.
import { addDays, NYSE_HOLIDAYS } from "./nyse-calendar.ts";

// ---------------------------------------------------------------------------------------------------------------
// The forward test (draft register entry research/drafts/options-unusual-forward-entry.json).
// ---------------------------------------------------------------------------------------------------------------

/**
 * The date the register entry 2026-12-02-options-unusual-forward was copied into research/register.json and pushed.
 * While null, the collector writes NOTHING for the test (no flag rows, no base rows); the plain daily volume record
 * shown on the page is stored from day one. The owner sets this when registering.
 */
export const REGISTERED_ON: string | null = "2026-12-02";

export const REGISTER_ID = "2026-12-02-options-unusual-forward";

export const OPTIONS_RULE = {
  /** Unusual: total contracts at least this many times the stock's own average... */
  multiple: 3,
  /** ...over its prior recorded sessions, at most this many... */
  priorSessions: 20,
  /** ...with at least this many on record... */
  minSessions: 10,
  /** ...and at least this many contracts that day. */
  minContracts: 1000,
  /** Call share at or above: call-heavy. */
  callHeavy: 0.7,
  /** Call share at or below: put-heavy. */
  putHeavy: 0.3,
  /** Outcome horizon in sessions. */
  horizon: 5,
  /** Bar in standard errors (two arms). */
  bar: 2.3,
  /** Decided at this many flagged stock-days per arm... */
  minFlags: 300,
  /** ...over at least this many sessions... */
  minFlagSessions: 60,
  /** ...or on this date (last flag day counted). */
  endDate: "2027-09-30",
  /** VOID if an arm has fewer flags than this at the end. */
  voidUnder: 100,
  placeboDraws: 200,
  /** The harness is broken if random picks pass more often than this. */
  placeboMaxPass: 0.1,
  /** VOID if more than this share of flags, or of base members, lack a price over the decision set. */
  maxMissing: 0.1,
  seed: 20261202,
} as const;

export const FLAG_KINDS = { call: "opt-call", put: "opt-put" } as const;
export const BASE_KIND = "opt-base";
/** The plain daily volume record (display), one row per day: kind DAY_KIND, subject "occ", slot = day. */
export const DAY_KIND = "options-day";

export type Arm = keyof typeof FLAG_KINDS;
export type Lean = "call-heavy" | "put-heavy" | "mixed";

// ---------------------------------------------------------------------------------------------------------------
// OCC daily volume.
// ---------------------------------------------------------------------------------------------------------------

export const OCC_HEADER = "quantity,underlying,symbol,actype,porc,exchange,actdate";

/** One day's volume: underlying -> [call contracts, put contracts]. */
export type OccDay = { day: string; volumes: Record<string, [number, number]>; rows: number; adjustedRows: number };

/** The documented batch URL for one day's volume across every underlying. `day` is YYYY-MM-DD. */
export function occVolumeUrl(day: string): string {
  const d = day.replace(/-/g, "");
  return `https://marketdata.theocc.com/volume-query?reportDate=${d}&format=csv&volumeQueryType=O&symbolType=ALL&symbol=&reportType=D&accountType=ALL&productKind=ALL&porc=BOTH`;
}

/**
 * The volume-query CSV, summed per underlying over account types and exchanges, standard products only, sides
 * halved to contracts. Null unless the header is the known one, every row carries the same activity date, and at
 * least one row was read. `expectDay` (YYYY-MM-DD), when given, must equal that date.
 */
export function parseOccVolume(csv: unknown, expectDay?: string): OccDay | null {
  if (typeof csv !== "string") return null;
  const lines = csv.replace(/\r/g, "").split("\n");
  if (lines[0]?.trim().replace(/,$/, "") !== OCC_HEADER) return null;
  const sides = new Map<string, [number, number]>();
  let day: string | null = null;
  let rows = 0;
  let adjustedRows = 0;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const c = line.split(",");
    if (c.length < 7) return null;
    const qty = Number(c[0]);
    const underlying = c[1].trim().toUpperCase();
    const product = c[2].trim().toUpperCase();
    const porc = c[4].trim().toUpperCase();
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(c[6].trim());
    if (!m || !Number.isInteger(qty) || qty < 0 || !underlying || (porc !== "C" && porc !== "P")) return null;
    const d = `${m[3]}-${m[1]}-${m[2]}`;
    if (day == null) day = d;
    else if (d !== day) return null;
    rows++;
    // Adjusted products (after a split or merger) carry a digit; one contract may not be 100 shares of the stock.
    if (!/^[A-Z]+$/.test(product)) {
      adjustedRows++;
      continue;
    }
    const cell = sides.get(underlying) ?? [0, 0];
    cell[porc === "C" ? 0 : 1] += qty;
    sides.set(underlying, cell);
  }
  if (!day || rows === 0) return null;
  if (expectDay && day !== expectDay) return null;
  const volumes: Record<string, [number, number]> = {};
  for (const [u, [c, p]] of sides) {
    if (c + p <= 0) continue;
    volumes[u] = [c / 2, p / 2];
  }
  return { day, volumes, rows, adjustedRows };
}

// ---------------------------------------------------------------------------------------------------------------
// The per-stock daily record and "unusual".
// ---------------------------------------------------------------------------------------------------------------

export type DailyRecord = { calls: number; puts: number; total: number; callShare: number | null };

export function dailyRecord(calls: number, puts: number): DailyRecord {
  const total = calls + puts;
  return { calls, puts, total, callShare: total > 0 ? calls / total : null };
}

export function leanOf(callShare: number | null): Lean {
  if (callShare == null) return "mixed";
  if (callShare >= OPTIONS_RULE.callHeavy) return "call-heavy";
  if (callShare <= OPTIONS_RULE.putHeavy) return "put-heavy";
  return "mixed";
}

export type Usual = { sessions: number; usual: number | null; multiple: number | null; unusual: boolean };

/**
 * Today's total against the stock's own prior sessions. `prior` holds the stock's total on each prior RECORDED
 * session, oldest first, with null for sessions recorded before the stock first appeared. A session recorded after
 * its first appearance where the stock is absent counts as 0 (the OCC file lists every underlying that traded).
 * The window is the last `priorSessions` recorded sessions; sessions = those from its first appearance on.
 */
export function usualFor(total: number, prior: Array<number | null>): Usual {
  const window = prior.slice(-OPTIONS_RULE.priorSessions);
  const first = window.findIndex((v) => v != null);
  const seen = first < 0 ? [] : window.slice(first).map((v) => v ?? 0);
  const sessions = seen.length;
  const usual = sessions ? seen.reduce((a, b) => a + b, 0) / sessions : null;
  const multiple = usual != null && usual > 0 ? total / usual : null;
  const unusual =
    sessions >= OPTIONS_RULE.minSessions &&
    total >= OPTIONS_RULE.minContracts &&
    usual != null &&
    total >= OPTIONS_RULE.multiple * usual;
  return { sessions, usual, multiple, unusual };
}

export type StockDay = DailyRecord & Usual & { symbol: string; lean: Lean };

/**
 * Every underlying's record on `today`, from the stored days before it (oldest first). Each day is the compact
 * volume map. Sorted by total contracts, largest first.
 */
export function boardFor(today: OccDay["volumes"], prior: Array<OccDay["volumes"]>): StockDay[] {
  const out: StockDay[] = [];
  for (const [symbol, [calls, puts]] of Object.entries(today)) {
    const rec = dailyRecord(calls, puts);
    let appeared = false;
    const history = prior.map((d) => {
      const v = d[symbol];
      if (v) appeared = true;
      return v ? v[0] + v[1] : appeared ? 0 : null;
    });
    const u = usualFor(rec.total, history);
    out.push({ symbol, ...rec, ...u, lean: leanOf(rec.callShare) });
  }
  return out.sort((a, b) => b.total - a.total || (a.symbol < b.symbol ? -1 : 1));
}

/** The test's flags on a day: unusual stocks that lean, split by arm. Only symbols in `stocks` (named common stocks). */
export function flagsFor(board: StockDay[], stocks: Set<string>): Record<Arm, StockDay[]> {
  const pick = (lean: Lean) => board.filter((r) => r.unusual && r.lean === lean && stocks.has(r.symbol));
  return { call: pick("call-heavy"), put: pick("put-heavy") };
}

// ---------------------------------------------------------------------------------------------------------------
// The Cboe delayed chain (shape UNVERIFIED until the first server read).
// ---------------------------------------------------------------------------------------------------------------

export type ChainContract = {
  id: string;
  expiry: string;
  type: "C" | "P";
  strike: number;
  volume: number;
  openInterest: number | null;
  iv: number | null;
  bid: number | null;
  ask: number | null;
};

export type Chain = { symbol: string; spot: number; asOf: string | null; contracts: ChainContract[] };

export function cboeChainUrl(symbol: string): string {
  return `https://cdn.cboe.com/api/global/delayed_quotes/options/${encodeURIComponent(symbol)}.json`;
}

/** "AAPL250117C00150000" (OCC option symbol, optional spaces) -> expiry, type, strike. */
export function parseOptionId(id: string): { root: string; expiry: string; type: "C" | "P"; strike: number } | null {
  const m = /^([A-Z][A-Z0-9.]{0,7}?)\s*(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(String(id ?? "").trim().toUpperCase());
  if (!m) return null;
  const strike = Number(m[6]) / 1000;
  if (!(strike > 0)) return null;
  return { root: m[1], expiry: `20${m[2]}-${m[3]}-${m[4]}`, type: m[5] as "C" | "P", strike };
}

const num = (v: unknown): number | null => {
  const x = typeof v === "string" && v.trim() !== "" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(x) ? x : null;
};

/**
 * The commonly documented shape: { timestamp?, data: { symbol?, current_price, options: [ { option, bid, ask, iv,
 * open_interest, volume, ... } ] } }. Null when the spot price or the option list is missing or no contract reads.
 */
export function parseCboeChain(json: unknown, symbol: string): Chain | null {
  if (!json || typeof json !== "object") return null;
  const top = json as { timestamp?: unknown; data?: unknown };
  const data = top.data as { current_price?: unknown; close?: unknown; options?: unknown; symbol?: unknown } | undefined;
  if (!data || typeof data !== "object" || !Array.isArray(data.options)) return null;
  const spot = num(data.current_price) ?? num(data.close);
  if (spot == null || !(spot > 0)) return null;
  const contracts: ChainContract[] = [];
  for (const raw of data.options as unknown[]) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const id = typeof o.option === "string" ? o.option : null;
    const parsed = id ? parseOptionId(id) : null;
    const volume = num(o.volume);
    if (!id || !parsed || volume == null || volume < 0) continue;
    const oi = num(o.open_interest);
    const iv = num(o.iv);
    const bid = num(o.bid);
    const ask = num(o.ask);
    contracts.push({
      id,
      expiry: parsed.expiry,
      type: parsed.type,
      strike: parsed.strike,
      volume,
      openInterest: oi != null && oi >= 0 ? oi : null,
      iv: iv != null && iv > 0 ? iv : null,
      bid: bid != null && bid >= 0 ? bid : null,
      ask: ask != null && ask >= 0 ? ask : null,
    });
  }
  if (!contracts.length) return null;
  // Implied volatility is expected as a decimal (0.31 = 31%). If the typical contract reads above 3 (300%), the
  // field is in some other unit: drop it for the whole chain rather than show a wrong figure.
  const ivs = contracts.map((c) => c.iv).filter((v): v is number => v != null).sort((a, b) => a - b);
  if (ivs.length && ivs[Math.floor(ivs.length / 2)] > 3) for (const c of contracts) c.iv = null;
  const asOf = typeof top.timestamp === "string" && Number.isFinite(Date.parse(top.timestamp.replace(" ", "T"))) ? top.timestamp : null;
  return { symbol: symbol.toUpperCase(), spot, asOf, contracts };
}

/** Volume against open interest for one contract; null when open interest is unknown or zero. */
export function volumeVsOi(c: ChainContract): number | null {
  return c.openInterest != null && c.openInterest > 0 ? c.volume / c.openInterest : null;
}

export type TopContract = { id: string; expiry: string; type: "C" | "P"; strike: number; volume: number; openInterest: number | null; volOi: number | null; iv: number | null };

/** The largest contracts today by volume (ties by id). */
export function largestContracts(chain: Chain, n = 5): TopContract[] {
  return chain.contracts
    .filter((c) => c.volume > 0)
    .sort((a, b) => b.volume - a.volume || (a.id < b.id ? -1 : 1))
    .slice(0, n)
    .map((c) => ({ id: c.id, expiry: c.expiry, type: c.type, strike: c.strike, volume: c.volume, openInterest: c.openInterest, volOi: volumeVsOi(c), iv: c.iv }));
}

/**
 * True for the third Friday of its month, or for the Thursday before it only when that Friday is an exchange holiday
 * (the expiry then moves a day earlier). Funds such as SPY, QQQ and IWM list an expiry every weekday, so an ordinary
 * Thursday in the third week is not the monthly.
 */
export function isMonthlyExpiry(day: string): boolean {
  const d = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(d.getTime())) return false;
  const wd = d.getUTCDay();
  const date = d.getUTCDate();
  if (wd === 5) return date >= 15 && date <= 21 && !NYSE_HOLIDAYS.has(day);
  if (wd === 4) return date >= 14 && date <= 20 && NYSE_HOLIDAYS.has(addDays(day, 1));
  return false;
}

/** An expiry this close (in calendar days) prices little more than a day's move, so the implied move skips it. */
export const MIN_DAYS_TO_EXPIRY = 2;

export type ImpliedMove = { expiry: string; strike: number; straddle: number; move: number; spot: number };

/**
 * The move priced to the nearest monthly expiry at least MIN_DAYS_TO_EXPIRY days after `today` (YYYY-MM-DD): the at-the-money straddle (the
 * strike nearest the spot where both the call and the put have a two-sided quote), call mid plus put mid, as a share
 * of the spot. Null when no monthly expiry has such a strike.
 */
export function impliedMove(chain: Chain, today: string): ImpliedMove | null {
  const soonest = addDays(today, MIN_DAYS_TO_EXPIRY);
  const expiries = [...new Set(chain.contracts.map((c) => c.expiry))].filter((e) => e >= soonest && isMonthlyExpiry(e)).sort();
  const mid = (c: ChainContract | undefined) => (c && c.bid != null && c.ask != null && c.ask > 0 && c.ask >= c.bid ? (c.bid + c.ask) / 2 : null);
  for (const expiry of expiries) {
    const at = chain.contracts.filter((c) => c.expiry === expiry);
    const strikes = [...new Set(at.map((c) => c.strike))].sort((a, b) => Math.abs(a - chain.spot) - Math.abs(b - chain.spot) || a - b);
    for (const strike of strikes.slice(0, 3)) {
      const call = mid(at.find((c) => c.strike === strike && c.type === "C"));
      const put = mid(at.find((c) => c.strike === strike && c.type === "P"));
      if (call == null || put == null) continue;
      const straddle = call + put;
      if (!(straddle > 0)) continue;
      return { expiry, strike, straddle, move: straddle / chain.spot, spot: chain.spot };
    }
    // The nearest monthly expiry has no usable at-the-money quote: say nothing rather than reach further out.
    return null;
  }
  return null;
}

/** What is kept from a chain read: small enough for kv. */
export type ChainSummary = {
  symbol: string;
  at: string;
  asOf: string | null;
  spot: number;
  calls: number;
  puts: number;
  contracts: number;
  largest: TopContract[];
  move: ImpliedMove | null;
  /** Where the chain was read. Absent on older rows, which came from Cboe. */
  source?: "cboe" | "alpaca";
  /** True when only part of the chain was read, so the call and put counts are low. */
  partial?: boolean;
};

export function summariseChain(chain: Chain, at: string, today: string): ChainSummary {
  let calls = 0;
  let puts = 0;
  for (const c of chain.contracts) {
    if (c.type === "C") calls += c.volume;
    else puts += c.volume;
  }
  return { symbol: chain.symbol, at, asOf: chain.asOf, spot: chain.spot, calls, puts, contracts: chain.contracts.length, largest: largestContracts(chain), move: impliedMove(chain, today) };
}

/** Top-level keys and one contract's keys, for the read-only probe. Values are never returned. */
export function chainShape(json: unknown): { topKeys: string[]; dataKeys: string[]; contractKeys: string[]; contracts: number } {
  const top = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  const data = top.data && typeof top.data === "object" ? (top.data as Record<string, unknown>) : {};
  const options = Array.isArray(data.options) ? (data.options as unknown[]) : [];
  const first = options.find((o) => o && typeof o === "object") as Record<string, unknown> | undefined;
  return { topKeys: Object.keys(top).sort(), dataKeys: Object.keys(data).sort(), contractKeys: first ? Object.keys(first).sort() : [], contracts: options.length };
}

// ---------------------------------------------------------------------------------------------------------------
// Grading and the tally.
// ---------------------------------------------------------------------------------------------------------------

export type Series = { days: string[]; closes: number[] };

/** The return from `day`'s close to the close `horizon` sessions later, or null when either is missing. */
export function forwardReturn(series: Series | undefined, day: string, horizon: number = OPTIONS_RULE.horizon): number | null {
  if (!series) return null;
  const i = series.days.indexOf(day);
  if (i < 0 || i + horizon >= series.days.length) return null;
  const a = series.closes[i];
  const b = series.closes[i + horizon];
  return a > 0 && b > 0 ? b / a - 1 : null;
}

export type BaseAgg = { n: number; mean: number; missing: number };

/** The same-day average 5-session return of every optionable stock on record. Null when none has both closes. */
export function gradeBase(day: string, members: string[], series: Map<string, Series>): BaseAgg | null {
  let n = 0;
  let sum = 0;
  let missing = 0;
  for (const s of members) {
    const r = forwardReturn(series.get(s), day);
    if (r == null) missing++;
    else {
      n++;
      sum += r;
    }
  }
  return n ? { n, mean: sum / n, missing } : null;
}

export type GradedFlag = { arm: Arm; symbol: string; day: string; ret: number; base: number; earnings: boolean | null };

/** Monday of the ISO week holding `day`, as YYYY-MM-DD. */
export function weekOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const wd = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - wd * 86400000).toISOString().slice(0, 10);
}

/**
 * Mean and standard error of x, with flags clustered by calendar week (so days moving together share a cluster),
 * plus the covariance of each week with the next (5-session windows overlap into the following week).
 */
export function weekClusteredMean(obs: Array<{ day: string; x: number }>): { n: number; mean: number | null; se: number | null; t: number | null; weeks: number } {
  const n = obs.length;
  if (!n) return { n, mean: null, se: null, t: null, weeks: 0 };
  const mean = obs.reduce((a, o) => a + o.x, 0) / n;
  const sums = new Map<string, number>();
  for (const o of obs) sums.set(weekOf(o.day), (sums.get(weekOf(o.day)) ?? 0) + (o.x - mean));
  const weeks = [...sums.keys()].sort();
  const G = weeks.length;
  if (G < 2) return { n, mean, se: null, t: null, weeks: G };
  let s = 0;
  for (const w of weeks) s += sums.get(w)! ** 2;
  let cross = 0;
  for (let i = 0; i + 1 < G; i++) {
    const next = new Date(Date.parse(`${weeks[i]}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
    if (weeks[i + 1] === next) cross += sums.get(weeks[i])! * sums.get(weeks[i + 1])!;
  }
  const total = Math.max(s, s + 2 * cross);
  const variance = ((G / (G - 1)) * total) / (n * n);
  const se = variance > 0 ? Math.sqrt(variance) : null;
  return { n, mean, se, t: se ? mean / se : null, weeks: G };
}

/** A seeded generator (mulberry32), so a placebo can be re-drawn exactly. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type ArmStatus = "collecting" | "PASS" | "NO EDGE" | "VOID" | "not registered";

export type ArmTally = {
  arm: Arm;
  written: number;
  graded: number;
  sessions: number;
  meanExcess: number | null;
  se: number | null;
  t: number | null;
  /** Share of flags whose return beat the same-day average. */
  beatBase: number | null;
  /** Share of flags whose own return was above zero. */
  rose: number | null;
  earningsShare: number | null;
  earningsKnown: number;
  placeboPassShare: number | null;
  /** Last flag day in the decision set once the arm is due, else null. */
  decidedThrough: string | null;
  /** Share of this arm's flags (in the decision set, or all so far) with no close for D or D+5. */
  missingFlagShare: number | null;
  /** Share of base members (same days) with no close for D or D+5. */
  missingBaseShare: number | null;
  status: ArmStatus;
  note: string;
};

/** Flags and base days that could not be scored for want of a price (kill condition 2). */
export type Missing = { flags: Array<{ arm: Arm; day: string }>; bases: Array<{ day: string; n: number; missing: number }> };

/** The day from which a decision is taken at the end date: after the last flag day's due time (dueAtFor). */
export const END_DECISION_AFTER = "2027-10-09";

const passes = (arm: Arm, t: number | null) => t != null && (arm === "call" ? t >= OPTIONS_RULE.bar : t <= -OPTIONS_RULE.bar);

/**
 * One arm's forward tally. `pool` maps each graded day to the excess returns (stock minus the same-day average) of
 * every optionable stock on record, for the placebo; without it the placebo is not run.
 */
export function armTally(arm: Arm, flags: GradedFlag[], written: number, today: string, registeredOn: string | null = REGISTERED_ON, pool?: Map<string, number[]>, missing?: Missing): ArmTally {
  const all = flags.filter((f) => f.arm === arm && f.day <= OPTIONS_RULE.endDate).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  // Decided ONCE: the decision set is every flag up to the first day on which the running count reaches the
  // threshold (flags and sessions), so later flags never change a decision already reached.
  let cut: string | null = null;
  {
    let count = 0;
    let days = 0;
    let last = "";
    for (const f of all) {
      if (f.day !== last) {
        if (count >= OPTIONS_RULE.minFlags && days >= OPTIONS_RULE.minFlagSessions) break;
        days++;
        last = f.day;
      }
      count++;
    }
    if (count >= OPTIONS_RULE.minFlags && days >= OPTIONS_RULE.minFlagSessions) cut = last;
  }
  const endDue = today > END_DECISION_AFTER;
  const due = cut != null || endDue;
  const through = cut ?? (endDue ? OPTIONS_RULE.endDate : null);
  const mine = through ? all.filter((f) => f.day <= through) : all;
  const inSet = (day: string) => day <= (through ?? OPTIONS_RULE.endDate);
  const missFlags = missing ? missing.flags.filter((m) => m.arm === arm && inSet(m.day)).length : null;
  const missingFlagShare = missFlags == null || missFlags + mine.length === 0 ? null : missFlags / (missFlags + mine.length);
  const setDays = new Set(mine.map((f) => f.day));
  const baseRows = missing ? missing.bases.filter((b) => setDays.has(b.day)) : [];
  const baseTotal = baseRows.reduce((a, b) => a + b.n + b.missing, 0);
  const missingBaseShare = missing && baseTotal ? baseRows.reduce((a, b) => a + b.missing, 0) / baseTotal : null;
  const obs = mine.map((f) => ({ day: f.day, x: f.ret - f.base }));
  const stats = weekClusteredMean(obs);
  const sessions = new Set(mine.map((f) => f.day)).size;
  const known = mine.filter((f) => f.earnings != null);
  let placeboPassShare: number | null = null;
  if (pool && mine.length) {
    const perDay = new Map<string, number>();
    for (const f of mine) perDay.set(f.day, (perDay.get(f.day) ?? 0) + 1);
    const draw = rng(OPTIONS_RULE.seed + (arm === "call" ? 1 : 2));
    let passed = 0;
    let runs = 0;
    for (let k = 0; k < OPTIONS_RULE.placeboDraws; k++) {
      const sample: Array<{ day: string; x: number }> = [];
      for (const [day, count] of perDay) {
        const xs = pool.get(day) ?? [];
        for (let j = 0; j < count && xs.length; j++) sample.push({ day, x: xs[Math.floor(draw() * xs.length)] });
      }
      if (!sample.length) continue;
      runs++;
      if (passes(arm, weekClusteredMean(sample).t)) passed++;
    }
    placeboPassShare = runs ? passed / runs : null;
  }
  const base: Omit<ArmTally, "status" | "note"> = {
    arm,
    written,
    graded: mine.length,
    sessions,
    meanExcess: stats.mean,
    se: stats.se,
    t: stats.t,
    beatBase: mine.length ? mine.filter((f) => f.ret > f.base).length / mine.length : null,
    rose: mine.length ? mine.filter((f) => f.ret > 0).length / mine.length : null,
    earningsShare: known.length ? known.filter((f) => f.earnings).length / known.length : null,
    earningsKnown: known.length,
    placeboPassShare,
    decidedThrough: due ? through : null,
    missingFlagShare,
    missingBaseShare,
  };
  if (registeredOn == null) return { ...base, decidedThrough: null, status: "not registered", note: "The forward test is written down but not registered yet, so nothing is recorded for it" };
  if (!due) return { ...base, status: "collecting", note: `Decided at ${OPTIONS_RULE.minFlags} graded flags over ${OPTIONS_RULE.minFlagSessions} sessions, or with every flag up to ${OPTIONS_RULE.endDate}` };
  if (mine.length < OPTIONS_RULE.voidUnder) return { ...base, status: "VOID", note: `Fewer than ${OPTIONS_RULE.voidUnder} graded flags by the end date` };
  if ((missingFlagShare ?? 0) > OPTIONS_RULE.maxMissing || (missingBaseShare ?? 0) > OPTIONS_RULE.maxMissing)
    return { ...base, status: "VOID", note: `More than ${OPTIONS_RULE.maxMissing * 100}% of flags or of the same-day stocks had no price` };
  if (placeboPassShare != null && placeboPassShare > OPTIONS_RULE.placeboMaxPass) return { ...base, status: "VOID", note: "Random picks passed too often: the harness is suspect" };
  return passes(arm, stats.t)
    ? { ...base, status: "PASS", note: `Beyond ${OPTIONS_RULE.bar} standard errors in the stated direction` }
    : { ...base, status: "NO EDGE", note: `Not beyond ${OPTIONS_RULE.bar} standard errors in the stated direction` };
}

/** The write window for the test: after the US close (21:00 UTC) and before 13:00 UTC, as the other forward records use. */
export const afterClose = (now: Date): boolean => now.getUTCHours() >= 21 || now.getUTCHours() < 13;

/** Whether the test's flags for `day` may be written at `now`: registered, after the close of `day`, before the next session opens. */
export function testWritable(day: string, now: Date, registeredOn: string | null = REGISTERED_ON): boolean {
  if (registeredOn == null || day < registeredOn) return false;
  const opens = Date.parse(`${day}T21:00:00Z`);
  if (!Number.isFinite(opens)) return false;
  // From 21:00 UTC on the session day until 13:00 UTC on the next weekday (all of a weekend counts for Friday).
  const closes = Date.parse(`${nextWeekday(day)}T13:00:00Z`);
  const t = now.getTime();
  return t >= opens && t < closes;
}

/** The weekday after a YYYY-MM-DD date. */
export function nextWeekday(day: string): string {
  let t = Date.parse(`${day}T00:00:00Z`) + 86400000;
  while ([0, 6].includes(new Date(t).getUTCDay())) t += 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

/** The weekday before a YYYY-MM-DD date. */
export function previousWeekday(day: string): string {
  let t = Date.parse(`${day}T00:00:00Z`) - 86400000;
  while ([0, 6].includes(new Date(t).getUTCDay())) t -= 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Weekdays from `from` (inclusive) for `n` steps back, newest first. */
export function recentWeekdays(from: string, n: number): string[] {
  const out: string[] = [];
  let t = Date.parse(`${from}T00:00:00Z`);
  while (out.length < n) {
    if (![0, 6].includes(new Date(t).getUTCDay())) out.push(new Date(t).toISOString().slice(0, 10));
    t -= 86400000;
  }
  return out;
}

/** Due time for a flag row: about 9 calendar days later after the close (5 sessions plus a weekend and a holiday). */
export const dueAtFor = (day: string): string => new Date(Date.parse(`${day}T21:30:00Z`) + 9 * 86400000).toISOString();

/**
 * How an outside reply is read. "refused": the host turned the site away (403, 418, 429, 451, or a web page sent with a 200
 * in place of the data, which is what a bot challenge looks like); reads then stop until a
 * person lifts the pause. "failed": anything else that is not a 200, including server errors (5xx) and the error
 * pages some hosts send with them; the read is tried again later. Before 2026-12-05 a 520 error page from OCC counted
 * as a refusal and stopped options reads for three days.
 */
export function replyKind(status: number, contentType: string): "ok" | "refused" | "failed" {
  if ([403, 418, 429, 451].includes(status)) return "refused";
  if (status !== 200) return "failed";
  return /text\/html/i.test(contentType) ? "refused" : "ok";
}

/**
 * The note's tail for chains that gave nothing usable (feeds round 2, 2026-12-08). Some read and a few not is a partial
 * run (degraded in collector-budget.ts); "unreadable" (failed) is kept for a run that read none at all, so one odd chain
 * out of eight no longer marks the whole collector run failed.
 */
export function oddNote(read: number, odd: number): string {
  if (!odd) return "";
  return read > 0 ? `, partial: ${odd} without a usable chain` : `, ${odd} unreadable`;
}
