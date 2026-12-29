// Every stock in the Screener (screener2, 2026-12-20; owner, verbatim: "can you add all the stocks we have in the stock
// screener" and "add as many stock as possible and continue upgrading how we collect and analyze our data for the best
// insights and buy signals"). Pure parts; the server half is screener-every.server.ts.
//
// WHAT IS LISTED. Every US listing (US exchanges and US OTC markets) the site holds a close for: the $1B+ nightly scan,
// the wider scan of the other listed common stocks and ADRs, and every listing the whole-universe step prices (Yahoo's
// daily read, Marketstack's rotation). One row a symbol (class shares are their own symbols, BRK-A and BRK-B), each
// with the day of its close and where it came from, so a rotated OTC name priced 40 sessions ago says so and is never
// counted among "today's" figures.
//
// WHAT IS MEASURED, per row, from that row's own stored closes and nothing else:
//   day move, 5 and 20 sessions, × usual move and the 3-month high/low flags: the nightly scan's own arithmetic
//     (screens.ts metricsAt: 64 closes needed);
//   volume × usual: the session's volume over the mean of the 20 before it (15 needed; the Signal card's convention);
//   BUY / NOT A BUY: the Signal card's own verdict (asset-signal.ts factsOf, indicatorRule, cardReading, verdictOf;
//     210 closes and SPY's 3 months needed). The rule and its register entry are unchanged: a stock outside the scan
//     is read with the same rule, labelled "not tested yet" like every indicator reading;
//   dollar volume and a liquidity label (display only, no rule): the usual dollar volume (median of up to 20 stored
//     sessions, 5 needed), else one session's. A BUY on a thinly traded name is shown muted and ranked below every BUY
//     on a liquid one, because a price that trades $50,000 a day can move a long way on one order.
// Where a figure cannot be read, the row says why in words (whyText).
import { newestJump } from "./ratings4/newest-jump.ts";
import { cleanBars, cardReading, factsOf, indicatorRule, verdictOf, verdictRank, type DayBar, type Reading, type VerdictCode } from "./signals/asset-signal.ts";
import { sessionMetrics, Z_MIN_MOVES } from "./screens.ts";
import { boardOfListing, verdictWord } from "./rating-words.ts";
import { badRunDays } from "./marketstack.ts";
import { SPIKE, spikeDaysOut } from "./formulas2/spikes.ts";
import { nextSession, previousSession } from "./nyse-calendar.ts";
import { tagReason } from "./sig1/reason-parts.ts";
import { NOT_CHECKED, finishedDay, isMiss, type StrictDays } from "./buys6/shown.ts";

// ------------------------------------------------------------------ the stored pack of closes

/**
 * One listing's stored daily closes, oldest first; v: the session volume when the read saw it, else null.
 * screener4: ms, when set, is how many closes came from Marketstack's stored 15-year history (screener-scan.ts
 * fillFromMarketstack) rather than Yahoo's answers; such a pack's reading is outside the registered forward record.
 */
export type Pack = { d: string[]; c: number[]; v: Array<number | null>; ms?: number };
/** Calendar days a pack keeps behind its newest close: a year and the 3-month strength window, with room. */
export const PACK_KEEP_DAYS = 400;
/**
 * screener4 (S2): a listing that trades on fewer sessions than the calendar has keeps at least its newest
 * KEEP_MIN_CLOSES closes, reaching back at most PACK_MAX_DAYS, so a two-year read can give it the 210 closes the BUY
 * rule needs. A listing that trades every session is unchanged (400 days hold about 275 closes).
 */
export const KEEP_MIN_CLOSES = 260;
export const PACK_MAX_DAYS = 800;
/** The range asked the first time a listing is read (and after a split the pack has not seen). */
export const LONG_RANGE = "1y";
/** The range asked on every later read. */
export const SHORT_RANGE = "5d";
/** Two stored closes on the same day further apart than this mean the answer is on another share basis. */
export const BASIS_TOLERANCE = 0.02;

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const nyDay = (sec: number) => new Date(sec * 1000 - 5 * 3600_000).toISOString().slice(0, 10);
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** A spark answer's whole series per symbol (upper case), with the session volume Yahoo puts in the answer's header. */
export type SparkSeries = { d: string[]; c: number[]; vol: number | null; volDay: string | null };
export function parseSparkSeries(json: unknown): Map<string, SparkSeries> {
  const out = new Map<string, SparkSeries>();
  type Row = { symbol?: string; response?: Array<{ meta?: { regularMarketVolume?: number; regularMarketTime?: number }; timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> };
  const rows = (json as { spark?: { result?: Row[] } } | null)?.spark?.result;
  for (const row of Array.isArray(rows) ? rows : []) {
    const r = row?.response?.[0];
    const stamps = r?.timestamp ?? [];
    const closes = r?.indicators?.quote?.[0]?.close ?? [];
    const byDay = new Map<string, number>();
    for (let i = 0; i < stamps.length; i++) {
      const c = closes[i];
      if (ok(c) && c > 0 && ok(stamps[i])) byDay.set(nyDay(stamps[i]), c);
    }
    if (!row?.symbol || !byDay.size) continue;
    const d = [...byDay.keys()].sort();
    const at = r?.meta?.regularMarketTime;
    const vol = r?.meta?.regularMarketVolume;
    const volDay = ok(at) ? nyDay(at) : null;
    out.set(String(row.symbol).toUpperCase(), { d, c: d.map((x) => byDay.get(x)!), vol: ok(vol) && vol >= 0 && volDay === d[d.length - 1] ? vol : null, volDay: ok(vol) && volDay === d[d.length - 1] ? volDay : null });
  }
  return out;
}

/**
 * A stored pack and a new answer as one pack. The answer wins on its own days. When the two disagree on the closes of
 * days both hold (median gap over BASIS_TOLERANCE: a split one of them has not applied), a long answer replaces the
 * stored closes outright and a short one is not merged: `reseed` asks for the long range next time.
 */
export function mergePack(old: Pack | null, got: { d: readonly string[]; c: readonly number[]; vol?: number | null; volDay?: string | null }, opts: { long: boolean }): { pack: Pack; reseed: boolean } {
  const vols = new Map<string, number | null>();
  const closes = new Map<string, number>();
  let reseed = false;
  let replaced = false;
  if (old) {
    const gaps: number[] = [];
    const oldAt = new Map(old.d.map((d, i) => [d, i]));
    got.d.forEach((d, i) => {
      const k = oldAt.get(d);
      if (k != null && old.c[k] > 0 && got.c[i] > 0) gaps.push(Math.abs(got.c[i] / old.c[k] - 1));
    });
    gaps.sort((a, b) => a - b);
    const median = gaps.length ? gaps[gaps.length >> 1] : 0;
    const disagree = median > BASIS_TOLERANCE;
    // pipeline11 (amendment 2026-12-21-pipeline11-share-basis rule 8): a long answer on another share basis replaces
    // the closes, so the volumes kept beside them are put on the new shares too: times the old close over the new
    // (the median of that ratio on the days both hold). Kept as they were, after a 3-for-1 each old day's volume read a
    // third of its new-share count, the usual volume a third too low and the volume ratio three times too high.
    let volScale = 1;
    if (disagree && opts.long) {
      const r: number[] = [];
      got.d.forEach((d, i) => {
        const k = oldAt.get(d);
        if (k != null && old.c[k] > 0 && got.c[i] > 0) r.push(old.c[k] / got.c[i]);
      });
      r.sort((a, b) => a - b);
      if (r.length) volScale = r[r.length >> 1];
    }
    old.d.forEach((d, i) => vols.set(d, ok(old.v[i]) ? (old.v[i] as number) * volScale : null));
    if (disagree && !opts.long) return { pack: old, reseed: true };
    if (!disagree) old.d.forEach((d, i) => closes.set(d, old.c[i]));
    else replaced = true;
  }
  got.d.forEach((d, i) => {
    if (got.c[i] > 0) closes.set(d, got.c[i]);
  });
  if (got.volDay && ok(got.vol)) vols.set(got.volDay, got.vol);
  const days = [...closes.keys()].sort();
  const kept = keptDays(days);
  const pack: Pack = { d: kept, c: kept.map((d) => closes.get(d)!), v: kept.map((d) => vols.get(d) ?? null) };
  // Marketstack's closes stay marked while the pack keeps them (a long answer on another share basis replaces them).
  if (old?.ms && !replaced) pack.ms = old.ms;
  return { pack, reseed };
}

/** The days a pack keeps (ascending in, ascending out): PACK_KEEP_DAYS, or the newest KEEP_MIN_CLOSES within PACK_MAX_DAYS. */
export function keptDays(days: readonly string[]): string[] {
  const newest = days[days.length - 1];
  if (!newest) return [];
  let from = new Date(dayMs(newest) - PACK_KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const floor = new Date(dayMs(newest) - PACK_MAX_DAYS * 86_400_000).toISOString().slice(0, 10);
  if (days.length > KEEP_MIN_CLOSES) {
    const k = days[days.length - KEEP_MIN_CLOSES];
    if (k < from) from = k < floor ? floor : k;
  } else if (days[0] < from) from = days[0] < floor ? floor : days[0];
  return days.filter((d) => d >= from);
}

/** One session's close and volume (the nightly scans' kv "day-quotes" row) onto a pack. */
export function addDay(old: Pack | null, day: string, close: number, volume: number | null): Pack {
  return mergePack(old, { d: [day], c: [close], vol: volume, volDay: volume == null ? null : day }, { long: false }).pack;
}

/**
 * pipeline7 (amendment 2026-12-21-pipeline7-screener-newest-read; audit1: 538 rows showed an earlier read of the
 * session's close than the every-stock store held, ORPEF 11.42 beside 14.22). The history with the store's own read of
 * the same session in place. `moved`: the store's previous close is also off the history's by more than
 * BASIS_TOLERANCE, so the history is on another share basis and nothing longer than the day can be measured from it.
 * A store read of another session leaves the pack as it is.
 */
export function withNewestRead(pack: Pack | null, day: string | null, price: number | null, prev: number | null): { pack: Pack | null; moved: boolean } {
  const k = pack ? pack.d.length - 1 : -1;
  if (!pack || k < 0 || !day || pack.d[k] !== day || !ok(price) || price <= 0) return { pack, moved: false };
  if (Math.abs(price / pack.c[k] - 1) < 1e-6) return { pack, moved: false };
  if (ok(prev) && prev > 0 && k > 0 && pack.d[k - 1] === previousSession(day) && Math.abs(prev / pack.c[k - 1] - 1) > BASIS_TOLERANCE) return { pack, moved: true };
  return { pack: { ...pack, c: [...pack.c.slice(0, k), price] }, moved: false };
}

// ------------------------------------------------------------------ kinds, exchanges, size bands

export type Venue = "listed" | "otc";
export type Kind = "stock" | "adr" | "fund" | "other";
export const KIND_LABEL: Record<Kind, string> = { stock: "Stocks", adr: "ADRs", fund: "Funds", other: "Preferreds, warrants, units, rights" };
export type ExchangeId = "nyse" | "nasdaq" | "american" | "arca" | "cboe" | "iex" | "otc" | "other";
export const EXCHANGE_NAME: Record<ExchangeId, string> = { nyse: "NYSE", nasdaq: "Nasdaq", american: "NYSE American", arca: "NYSE Arca", cboe: "Cboe", iex: "IEX", otc: "OTC", other: "Other US" };
const BY_MIC: Record<string, ExchangeId> = {
  XNYS: "nyse", XNAS: "nasdaq", XNGS: "nasdaq", XNCM: "nasdaq", XNMS: "nasdaq", XASE: "american", ARCX: "arca",
  BATS: "cboe", BATY: "cboe", EDGA: "cboe", EDGX: "cboe", XCBO: "cboe", IEXG: "iex",
};
/** The listing directory's exchange letters (Nasdaq Trader). */
const BY_LETTER: Record<string, ExchangeId> = { N: "nyse", Q: "nasdaq", A: "american", P: "arca", Z: "cboe", V: "iex" };
export function exchangeOf(venue: Venue, mic: string, letter?: string | null): ExchangeId {
  if (venue === "otc") return "otc";
  if (letter && BY_LETTER[letter]) return BY_LETTER[letter];
  return BY_MIC[(mic || "").toUpperCase()] ?? "other";
}

/**
 * What kind of listing: the listing directory's own mark when it has one (s stock, a ADR, f fund, p/w/u/r/n the
 * rest), else read from the name (OTC listings have no directory mark).
 */
export function kindOf(name: string, code?: string | null, etf?: boolean): Kind {
  if (etf || code === "f") return "fund";
  if (code === "s") return "stock";
  if (code === "a") return "adr";
  if (code && "pwurn".includes(code)) return "other";
  const n = ` ${String(name || "").toLowerCase()} `;
  if (/\b(warrants?|wts?|rights?|units?|preferred|pfd|pref|notes? due|debentures?|% (series|cumulative|perpetual))\b/.test(n) || /\bdepositary shares? (each )?represent/.test(n)) return "other";
  if (/\b(etf|etn|fund|ishares|proshares|spdr|invesco qqq|index trust|trust units?)\b/.test(n)) return "fund";
  if (/\b(adr|ads|american depositary|sponsored|unsponsored)\b/.test(n)) return "adr";
  return "stock";
}

export type Band = "large" | "mid" | "small" | "micro" | "nano";
export const BAND_LABEL: Record<Band, string> = { large: "$10B or more", mid: "$2B to $10B", small: "$300M to $2B", micro: "$100M to $300M", nano: "Under $100M or not known" };
/** cap in $ millions, from the site's two stock lists (when they were built); null: on neither list. */
export function bandOf(cap: number | null | undefined): Band {
  if (!ok(cap) || cap <= 0) return "nano";
  return cap >= 10_000 ? "large" : cap >= 2_000 ? "mid" : cap >= 300 ? "small" : cap >= 100 ? "micro" : "nano";
}

// ------------------------------------------------------------------ liquidity (display only)

export type Liquidity = "liquid" | "thin" | "very-thin";
/** A usual day's trading under these dollar amounts is thin / very thin. Display only: no rule reads it. */
export const THIN_DOLLARS = 1_000_000;
export const VERY_THIN_DOLLARS = 100_000;
export const LIQUIDITY_LABEL: Record<Liquidity, string> = { liquid: "Trades $1M or more a day", thin: "Thin: under $1M a day", "very-thin": "Very thin: under $100k a day" };
export function liquidityOf(dollars: number | null | undefined): Liquidity | null {
  if (!ok(dollars) || dollars < 0) return null;
  return dollars < VERY_THIN_DOLLARS ? "very-thin" : dollars < THIN_DOLLARS ? "thin" : "liquid";
}
/**
 * sig2 (register 2026-12-23-sig2-liquid-five-volumes): "liquid" needs a usual figure (the median of 5 or more stored
 * sessions). A one-session figure (the pack's newest session with fewer than 5 stored, or Marketstack's queue figure)
 * that would read liquid is unknown (null): one heavy session, often the very session a BUY fires on, does not make a
 * thin name tradable. Thin and very thin stand from any figure.
 */
export function liquidityFor(dollars: number | null | undefined, basis: string | null | undefined): Liquidity | null {
  const l = liquidityOf(dollars);
  return l === "liquid" && basis !== "usual" ? null : l;
}

/** sig7: the basis of a $1B+ scan stock's liquidity read from Marketstack's stored figure because its pack gave none. */
export const SCAN_MARKETSTACK_BASIS = "marketstack-scan";
/**
 * sig7 (owner yes 2026-12-24, decision B; register 2026-12-24-sig7-scan-marketstack-liquidity): a $1B+ scan stock whose
 * stored pack gives no usable liquidity reading (no volume, or fewer than 5 sessions on a figure that would read liquid)
 * is read on Marketstack's stored dollar volume (marketstack_queue.dollar_volume: the last session Marketstack was read
 * for, close x volume; no new request), with the basis "marketstack-scan". Every other name, and every scan stock with
 * a usual figure or a thin one, reads as before (liquidityFor).
 */
export function liquidityRead(dv: { value: number | null; basis: string | null }, msDollars: number | null | undefined, inScan: boolean): { dollars: number | null; basis: string | null; liquidity: Liquidity | null } {
  const ms = msDollars != null && Number.isFinite(msDollars) && msDollars >= 0 ? msDollars : null;
  const dollars = dv.value ?? ms;
  const basis = dv.value != null ? dv.basis : ms != null ? "marketstack" : null;
  const liquidity = liquidityFor(dollars, basis);
  if (inScan && liquidity == null && basis !== "usual" && ms != null) return { dollars: ms, basis: SCAN_MARKETSTACK_BASIS, liquidity: liquidityOf(ms) };
  return { dollars, basis, liquidity };
}

/** The usual dollar volume: median of the last 20 stored sessions' close × volume (5 needed), else the newest one. */
export function dollarVolume(pack: Pack | null): { value: number | null; basis: "usual" | "session" | null } {
  if (!pack) return { value: null, basis: null };
  const got: number[] = [];
  for (let i = pack.d.length - 1; i >= 0 && got.length < 20; i--) {
    const v = pack.v[i];
    if (ok(v) && v >= 0 && pack.c[i] > 0) got.push(v * pack.c[i]);
  }
  if (!got.length) return { value: null, basis: null };
  if (got.length < 5) return { value: got[0], basis: "session" };
  const s = [...got].sort((a, b) => a - b);
  return { value: s[s.length >> 1], basis: "usual" };
}

/** Rank for the "BUY first" order. A BUY on a thin name sits under every BUY on a liquid one (above Watch). */
export function shownRank(code: VerdictCode | null, reading: Reading | null, score: number, liquidity: Liquidity | null): number | null {
  const r = verdictRank(code, reading, score);
  if (r == null) return null;
  if ((code === 1 || code === 2) && liquidity && liquidity !== "liquid") return 3 + (r - 4) / 10;
  return r;
}

// ------------------------------------------------------------------ one row's figures

export type Measured = {
  /** ratings4: the newest close over the one before when more than 3x either way (newest-jump.ts): no moves, no rating. */
  jump?: number | null;
  /** formulas2: the days of one-session spikes left out of every figure (formulas2/spikes.ts), when there are any. */
  spikes?: string[];
  close: number | null;
  day: string | null;
  ret1: number | null;
  ret5: number | null;
  ret20: number | null;
  z: number | null;
  relVol: number | null;
  high63: boolean | null;
  low63: boolean | null;
  verdict: VerdictCode | null;
  reading: Reading | null;
  score: number;
  bars: number;
  /** screener3: the close against the lowest and highest daily close of the last 52 weeks (0 = at the low, 1 = at the high), null under 52 weeks stored; high52: the close is that high. */
  range52: number | null;
  high52: boolean | null;
  /** The indicator rule's own words for its reading. */
  reason: string | null;
  /** signals1: the session missing just before the newest close, when there is one (then the day move and × usual are not read). */
  gap?: string | null;
  /** sig11: when z is not read although the day move is, how many of the 20 sessions before hold a stored move (usualMoveCount). */
  zMoves?: number;
};

/**
 * signals1 (owner 2026-12-21, "upgrade all our buy signals and indicators"; audit1 screen-ret1): the day, 5- and
 * 20-session moves counted in NYSE SESSIONS, never in stored bars. The day move needs the close of the session just
 * before the newest one; when that session is not stored the day move is null (never the move from an older bar, which
 * spans two sessions: AADX on 2026-12-17 read +2.8% for its +1.4% day) and `gap` names the missing session. The 5- and
 * 20-session moves take the price as of exactly the 5th and 20th session before (the last stored close on or before
 * it, at most MOVE_AS_OF_SLACK sessions older), so a missing session inside the window no longer stretches them.
 * `days` ascending, as `closes`.
 */
export const MOVE_AS_OF_SLACK = 2;
export function sessionMoves(days: readonly string[], closes: readonly number[]): { ret1: number | null; ret5: number | null; ret20: number | null; gap: string | null } {
  const n = days.length;
  if (n < 2 || !(closes[n - 1] > 0)) return { ret1: null, ret5: null, ret20: null, gap: null };
  const back: string[] = [];
  let d = days[n - 1];
  for (let k = 0; k < 20 + MOVE_AS_OF_SLACK; k++) back.push((d = previousSession(d)));
  const asOf = (k: number, slack: number) => {
    const target = back[k - 1];
    const oldest = back[k - 1 + slack];
    for (let i = n - 2; i >= 0; i--) {
      if (days[i] > target) continue;
      if (days[i] < oldest) return null;
      return closes[i] > 0 ? closes[n - 1] / closes[i] - 1 : null;
    }
    return null;
  };
  const ret1 = asOf(1, 0);
  return { ret1, ret5: asOf(5, MOVE_AS_OF_SLACK), ret20: asOf(20, MOVE_AS_OF_SLACK), gap: ret1 == null && days[n - 2] < back[0] ? back[0] : null };
}

/**
 * A stored pack as the bars every reader measures: another listing's stretch inside one series left out
 * (dataaudit11 M2), then cleaned. The Screener's row and a market page's Signal card both read a stock outside the
 * nightly scan through this (tabs10: one reading per stock site-wide).
 */
export function packBars(pack: Pack | null, confirmedSpikes: readonly string[] = []): DayBar[] {
  return packParts(pack, confirmedSpikes).bars;
}
/** packBars, with the days of the one-session spikes it left out. */
export function packParts(pack: Pack | null, confirmedSpikes: readonly string[] = []): { bars: DayBar[]; spikes: string[] } {
  if (!pack || !pack.d.length) return { bars: [], spikes: [] };
  const bad = badRunDays(pack.d.map((d, i) => ({ day: d, close: pack.c[i] })));
  const base = cleanBars(pack.d.map((d, i) => ({ day: d, close: pack.c[i], volume: pack.v[i] ?? null })).filter((b) => !bad.has(b.day)));
  // formulas2: then a one-session spike (3x from both neighbours, undone the next session) that no other store confirms
  // (formulas2/spikes.ts): it would set the 52-week and 63-day high or low and the usual move.
  const out = spikeDaysOut(base.map((b) => b.day), base.map((b) => b.close), confirmedSpikes);
  return { bars: out.size ? base.filter((b) => !out.has(b.day)) : base, spikes: [...out] };
}

/** The span a 52-week reading needs: the oldest close at least this many days before the newest (52 weeks less a week of holidays and gaps). */
export const RANGE52_SPAN_DAYS = 357;
/**
 * The newest close against the lowest and highest DAILY CLOSE of the 52 weeks to it (the glossary's one meaning,
 * tabs9). Null when the stored closes do not reach back RANGE52_SPAN_DAYS. `days` ascending, as `closes`.
 */
export function range52Of(days: readonly string[], closes: readonly number[]): { range52: number | null; high52: boolean | null } {
  const n = days.length;
  if (!n) return { range52: null, high52: null };
  const lastMs = Date.parse(`${days[n - 1]}T00:00:00Z`);
  if (lastMs - Date.parse(`${days[0]}T00:00:00Z`) < RANGE52_SPAN_DAYS * 86_400_000) return { range52: null, high52: null };
  const from = lastMs - 364 * 86_400_000;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = n - 1; i >= 0 && Date.parse(`${days[i]}T00:00:00Z`) > from; i--) {
    lo = Math.min(lo, closes[i]);
    hi = Math.max(hi, closes[i]);
  }
  const c = closes[n - 1];
  if (!(hi > 0) || !Number.isFinite(lo)) return { range52: null, high52: null };
  // ratings2: a price that never moved in the year has no range, and is at its low as much as at its high: no reading.
  if (!(hi > lo)) return { range52: null, high52: null };
  return { range52: (c - lo) / (hi - lo), high52: c >= hi };
}

/** The fewest stored volumes among the 20 sessions before the newest close that "x usual" is read from. */
export const REL_VOL_MIN = 15;
/**
 * e2e2: the one "Volume x usual" figure: the newest session's shares traded against the average of the stored, non-zero
 * volumes of the 20 NYSE sessions before it (at least REL_VOL_MIN of them). Counted in sessions by date, not in stored
 * bars, so a missing session does not pull a 21st session into the average; a zero volume is a missing print (Yahoo
 * writes 0 for a session it has no volume for), not a session nobody traded. `days` ascending, as `volumes`.
 */
export function relVolOf(days: readonly string[], volumes: readonly (number | null | undefined)[]): number | null {
  const n = days.length;
  const last = volumes[n - 1];
  if (!n || !ok(last) || !(last > 0)) return null;
  let d = days[n - 1];
  const window = new Set<string>();
  for (let k = 0; k < 20; k++) window.add((d = previousSession(d)));
  const oldest = d;
  const prior: number[] = [];
  for (let i = n - 2; i >= 0 && days[i] >= oldest; i--) {
    const v = volumes[i];
    if (window.has(days[i]) && ok(v) && v > 0) prior.push(v);
  }
  return prior.length >= REL_VOL_MIN ? last / (prior.reduce((a, v) => a + v, 0) / prior.length) : null;
}

/** The figures of one listing's stored closes, read as of its newest close. `spy`: SPY's daily closes. */
export function measurePack(pack: Pack | null, spy: readonly DayBar[], confirmedSpikes: readonly string[] = []): Measured {
  const empty: Measured = { close: null, day: null, ret1: null, ret5: null, ret20: null, z: null, relVol: null, high63: null, low63: null, verdict: null, reading: null, score: 0, bars: 0, range52: null, high52: null, reason: null, gap: null };
  if (!pack || !pack.d.length) return empty;
  const { bars, spikes } = packParts(pack, confirmedSpikes);
  const n = bars.length;
  if (!n) return empty;
  const closes = bars.map((b) => b.close);
  const t = n - 1;
  const days = bars.map((b) => b.day);
  // signals1: the moves are counted in NYSE sessions, never in stored bars (sessionMoves): a session missing from the
  // stored closes no longer makes a "day move" span two sessions (audit1: AADX 2026-12-17 read +2.8% for +1.4%).
  const mv = sessionMoves(days, closes);
  const out: Measured = { ...empty, close: closes[t], day: days[t], bars: n, ret1: mv.ret1, ret5: mv.ret5, ret20: mv.ret20, gap: mv.gap, ...(spikes.length ? { spikes } : {}) };
  // ratings4: an unconfirmed jump of more than 3x on the newest close: no moves and no rating (it would lead Movers and
  // Explosive as a gain of thousands of percent, and the 52-week high and 63-day presets as a breakout). The close is shown.
  const jump = newestJump(closes);
  if (jump) {
    return { ...out, jump, ret1: null, ret5: null, ret20: null, gap: null };
  }
  const r52 = range52Of(days, closes);
  out.range52 = r52.range52;
  out.high52 = r52.high52;
  // e2e2: z and the 3-month high and low counted in NYSE sessions too (screens.ts sessionMetrics, the nightly scan's
  // rule since pipeline7), not in stored bars (metricsAt): a session missing inside the window made one "day" move a
  // two-session move and stretched the 63-day high or low past 63 sessions. A complete series reads exactly as before.
  const m = sessionMetrics(closes, days, t).m;
  if (m) {
    out.z = mv.ret1 == null ? null : m.z;
    out.high63 = m.high63;
    out.low63 = m.low63;
    if (out.z == null && mv.ret1 != null) out.zMoves = usualMoveCount(days, closes);
  }
  out.relVol = relVolOf(days, bars.map((b) => b.volume));
  const f = factsOf(bars, "equity", spy);
  const rule = f ? indicatorRule(f, n) : null;
  if (f && rule) {
    const card = cardReading(rule, []);
    const v = verdictOf(card, rule, f);
    out.verdict = v.code;
    out.reading = card.reading;
    out.score = rule.score;
    out.reason = rule.why;
  }
  return out;
}

/** Why a row has no figures, or fewer than the others, in a few plain words. Null when every figure is read. */
export function whyText(a: { bars: number; source: string | null; inScan: boolean; hasVerdict: boolean; hasZ: boolean; everySessions?: number | null; firstDay?: string | null; day?: string | null }): string | null {
  if (a.inScan) return a.hasVerdict ? null : "In the nightly scan; the indicator rule did not read it today.";
  if (a.source === "marketstack" && a.bars < 2) return `Priced by Marketstack's rotation${a.everySessions ? ` (about every ${a.everySessions} sessions)` : ""}: no daily history to measure.`;
  if (a.bars < 2) return "One stored close so far: the moves need the daily history that builds up from the next reads.";
  // screener4: a year of closes with fewer than 210 in it is a listing that trades on fewer sessions, not a short record.
  const spansYear = a.firstDay && a.day && dayMs(a.day) - dayMs(a.firstDay) >= 357 * 86_400_000;
  if (spansYear && a.bars < 210 && !a.hasVerdict) return `Trades on fewer sessions: ${a.bars} daily closes since ${a.firstDay}; the BUY rule needs 210 (two years of closes are asked).`;
  if (!a.hasZ) return `${a.bars} daily closes stored: the usual-move figures need 64, the BUY rule 210.`;
  if (!a.hasVerdict) return `${a.bars} daily closes stored: the BUY rule needs 210 (and 3 months of SPY).`;
  return null;
}

/** signals1: why a row shows no day move although it has a close (the session before it is not stored). */
export const gapText = (missing: string, spike = false) =>
  spike
    ? `The close of ${missing}, the session before the newest close, is a one-session spike (over ${SPIKE}x both neighbours, undone the next session, and no second store holds it), so it is left out and the day move and × usual are not shown (they would span two sessions).`
    : `No close stored for ${missing}, the session before the newest close, so the day move and × usual are not shown (they would span two sessions).`;

export const FLAT_TEXT = "No × usual: the price did not move in the 20 sessions before, so there is no usual move to compare with.";
/**
 * sig11 (G4, live screener audit 2026-12-25: FMFG, KAIKY and TKPHF said "the price did not move" while their stored
 * closes moved): × usual is also not read when fewer than Z_MIN_MOVES of the 20 sessions before hold a stored
 * close-to-close move (screens.ts sessionMetrics). That is a short record, not a flat price, and is said as such.
 */
export const fewMovesText = (n: number) =>
  `No × usual: only ${n} of the 20 sessions before have a stored move (a close on the session and on the one before it; ${Z_MIN_MOVES} needed), so the usual move is not measured.`;
/** The words for a row whose × usual is not read although its day move is: flat, or too few stored moves. */
export const noZText = (zMoves: number | null | undefined) => (zMoves != null && zMoves < Z_MIN_MOVES ? fewMovesText(zMoves) : FLAT_TEXT);
/**
 * sig11: how many of the 20 NYSE sessions before the newest close hold a stored move (a close on that session and on
 * the session before it), counted the way sessionMetrics counts the moves its usual-move figure needs. `days`
 * ascending, as `closes`.
 */
export function usualMoveCount(days: readonly string[], closes: readonly number[]): number {
  const n = days.length;
  if (!n) return 0;
  const at = new Map<string, number>();
  for (let i = 0; i < n; i++) if (closes[i] > 0) at.set(days[i], closes[i]);
  const back: string[] = [days[n - 1]];
  for (let k = 1; k <= 21; k++) back.push(previousSession(back[k - 1]));
  let moves = 0;
  for (let k = 1; k <= 20; k++) if (at.has(back[k]) && at.has(back[k + 1])) moves++;
  return moves;
}
/** ratings2: the moves a row leaves empty although it has a close, in words (never a silent blank). */
export const movesText = (names: readonly string[]) => (names.length ? `No ${names.join(" and ")} move: no close is stored for the session it starts from.` : "");

// ------------------------------------------------------------------ the page's query

export type Freshness = "today" | "week" | "older" | "";
export type SortId = "size" | "z" | "d1" | "d5" | "d20" | "volume" | "dollars" | "signal" | "range52" | "earnings";
/** screener3 presets' extra filters: a new 52-week closing high, volume twice usual or more, earnings within 10 days. */
export type FlagId = "" | "high52" | "volume" | "earnings" | "insider" | "cheapup" | "breakout";
/**
 * signals1 presets (owner 2026-12-21: "filter presets built from the buy ratings"). Both are DESCRIBED ONLY: no register
 * entry tests either as a signal. cheapup: the close in the lowest CHEAP_RANGE of its 52-week closing range and up
 * over 20 sessions. breakout: the close in the top NEAR_HIGH_RANGE of that range on BREAKOUT_VOLUME × usual volume or
 * more (the indicator rule's own Watch condition reads "within 3% of the 52-week high on 1.5× volume").
 */
export const CHEAP_RANGE = 0.35;
export const NEAR_HIGH_RANGE = 0.95;
export const BREAKOUT_VOLUME = 1.5;
/** signals1: the rating bands a visitor can filter on (the verdict codes of asset-signal.ts verdictOf). */
export type RatingBand = "" | "yes" | "buy" | "strong" | "weak" | "watch" | "notbuy" | "sell";
/** signals1: where a row's BUY reading is recorded: inside a registered forward record, or outside any. */
export type RecordFilter = "" | "record" | "outside";
/** The words every reading outside the registered records carries (screener-scan.ts OUTSIDE_RECORD_NOTE ends with them). */
export const OUTSIDE_MARK = "not in the registered forward record";
/** ratings2: the readings the two registered records judge: every $1B+ scan stock, and outside it a stock or ADR trading $1M a day. */
export const JUDGED_SQL = "(in_scan or (kind in ('stock', 'adr') and coalesce(liquidity, '') = 'liquid'))";
export const UNUSUAL_VOLUME = 2;
export const EARNINGS_SOON_DAYS = 10;
export type EveryQuery = {
  q: string;
  band: Band | "";
  exchange: ExchangeId | "";
  kind: Kind | "all" | "";
  minPrice: number | null;
  maxPrice: number | null;
  fresh: Freshness | "any";
  reading: RatingBand;
  record: RecordFilter;
  liquidity: Liquidity | "";
  sector: string;
  flag: FlagId;
  sort: SortId;
  page: number;
  pageSize: number;
};
const BANDS: readonly string[] = ["large", "mid", "small", "micro", "nano"];
const EXCHANGES: readonly string[] = Object.keys(EXCHANGE_NAME);
const KINDS: readonly string[] = ["stock", "adr", "fund", "other", "all"];
const SORTS: readonly string[] = ["size", "z", "d1", "d5", "d20", "volume", "dollars", "signal", "range52", "earnings"];
const FLAGS: readonly string[] = ["high52", "volume", "earnings", "insider", "cheapup", "breakout"];
/** Cleans what a visitor sent. The default view: today's fresh closes, stocks and ADRs, largest first. */
export function cleanEveryQuery(input: Partial<Record<keyof EveryQuery, unknown>> | null | undefined): EveryQuery {
  const num = (v: unknown) => (v === "" || v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v));
  const pick = <T extends string>(v: unknown, list: readonly string[], dflt: T): T => (typeof v === "string" && list.includes(v) ? (v as T) : dflt);
  const page = Number.isFinite(Number(input?.page)) ? Math.max(1, Math.floor(Number(input?.page))) : 1;
  const size = Number.isFinite(Number(input?.pageSize)) ? Math.floor(Number(input?.pageSize)) : 50;
  return {
    q: typeof input?.q === "string" ? input.q.trim().slice(0, 40) : "",
    band: pick(input?.band, BANDS, ""),
    exchange: pick(input?.exchange, EXCHANGES, ""),
    kind: pick(input?.kind, KINDS, ""),
    minPrice: num(input?.minPrice),
    maxPrice: num(input?.maxPrice),
    fresh: pick(input?.fresh, ["today", "week", "older", "any"], "today"),
    reading: pick(input?.reading, ["yes", "buy", "strong", "weak", "watch", "notbuy", "sell"], ""),
    record: pick(input?.record, ["record", "outside"], ""),
    liquidity: pick(input?.liquidity, ["liquid", "thin", "very-thin"], ""),
    sector: typeof input?.sector === "string" ? input.sector.trim().slice(0, 60) : "",
    flag: pick(input?.flag, FLAGS, ""),
    sort: pick(input?.sort, SORTS, "size"),
    page,
    pageSize: Math.min(100, Math.max(10, size)),
  };
}

/** ORDER BY for each sort: every one ends on the symbol, so a page never repeats or skips a row. */
export const ORDER_SQL: Record<SortId, string> = {
  size: "cap desc nulls last, dollar_vol desc nulls last, symbol",
  z: "abs(z) desc nulls last, symbol",
  d1: "abs(ret1) desc nulls last, symbol",
  d5: "ret5 desc nulls last, symbol",
  d20: "ret20 desc nulls last, symbol",
  volume: "rel_vol desc nulls last, symbol",
  dollars: "dollar_vol desc nulls last, symbol",
  signal: "rank desc nulls last, cap desc nulls last, symbol",
  range52: "range52 desc nulls last, symbol",
  earnings: "earnings_day asc nulls last, cap desc nulls last, symbol",
};

/**
 * The WHERE clause and its parameters for a query. `today` is the last closed session; `weekFrom` the session four
 * before it (so "this week" is the last five sessions). Kind "" means stocks and ADRs.
 */
/**
 * buys6: screener_rows as the pages draw it, named screener_rows so whereOf and ORDER_SQL read the shown code. A stock
 * or ADR is a BUY only when the session's stored answer names it, a missed BUY carries its miss code and a watched
 * stock's rank (shownCode in buys6/shown.ts; shown.server.test.ts compares the two on the same rows). `from`: the first
 * free parameter. No new read per row: the names and misses come in as two parameters.
 */
export function shownRowsSql(days: StrictDays, from: number, columns: readonly string[]): { sql: string; params: unknown[] } {
  // The newest session that settled each stock (names, misses, readings that turned), and the finished session's names a
  // row on the next close keeps until its own check is done: wordOf's two questions, asked in the database.
  const settled: Record<string, [code: number, day: string]> = {}, kept: Record<string, 1> = {};
  for (const d of days) {
    for (const x of d.names) settled[x[0]] ??= [2, d.day];
    for (const [s, c] of [...Object.entries(d.missed), ...Object.entries(d.gone ?? {})]) settled[s] ??= [c, d.day];
  }
  const f = finishedDay(days);
  for (const x of f?.names ?? []) kept[x[0]] = 1;
  const [w, k, on, next] = [0, 1, 2, 3].map((i) => `$${from + i}`);
  const stock = "coalesce(r.kind, 'stock') in ('stock', 'adr')";
  const isSettled = `r.day::text <= (${w}::jsonb -> r.symbol ->> 1)`;
  const isKept = `(r.verdict is null or r.verdict = 2) and r.day::text = ${next}::text and ${k}::jsonb ? r.symbol`;
  const code = `case when not (${stock}) then r.verdict when ${isSettled} then (${w}::jsonb -> r.symbol ->> 0)::int when ${isKept} then 2 when r.verdict = 1 then -12 when r.verdict = 2 then ${NOT_CHECKED} else r.verdict end`;
  const wordDay = `case when not (${stock}) then null when ${isSettled} then ${w}::jsonb -> r.symbol ->> 1 when ${isKept} then ${on}::text else null end`;
  const same = "x.shown_verdict is not distinct from x.raw_verdict";
  // The same ranks as shownRankOf: a word that is not the row's own reading takes that reading's place in the order.
  const frac = "coalesce(x.raw_rank - trunc(x.raw_rank), 0)";
  return {
    sql: `(select x.*, x.shown_verdict as verdict, nullif(x.word_of, x.day::text) as word_day,
      case when ${same} then x.raw_reading when x.shown_verdict > 0 then 'buy' when x.shown_verdict = -1 then 'sell' when x.shown_verdict in (-6, -7) then 'none' else 'watch' end as reading,
      case when ${same} then x.raw_rank when x.shown_verdict > 0 then greatest(x.raw_rank, 5) when x.shown_verdict = -1 then (1 - ${frac}) / 10 when x.shown_verdict in (-6, -7) then 1 else 2 + ${frac} / 10 end as rank
      from (select ${columns.filter((c) => c !== "verdict" && c !== "reading" && c !== "rank").map((c) => `r.${c}`).join(", ")}, r.reading as raw_reading, r.rank as raw_rank, r.verdict as raw_verdict, ${code} as shown_verdict, ${wordDay} as word_of from screener_rows r) x) as screener_rows`,
    params: [JSON.stringify(settled), JSON.stringify(kept), f?.day ?? null, f ? nextSession(f.day) : null],
  };
}

export function whereOf(q: EveryQuery, today: string, weekFrom: string): { sql: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (q.fresh === "today") where.push(`day >= ${p(today)}::date`);
  else if (q.fresh === "week") where.push(`day >= ${p(weekFrom)}::date`);
  else if (q.fresh === "older") where.push(`(day is null or day < ${p(weekFrom)}::date)`);
  if (q.kind === "") where.push(`kind in ('stock', 'adr')`);
  else if (q.kind !== "all") where.push(`kind = ${p(q.kind)}`);
  if (q.band) where.push(`band = ${p(q.band)}`);
  if (q.exchange) where.push(`exchange = ${p(q.exchange)}`);
  if (q.minPrice != null) where.push(`close >= ${p(q.minPrice)}`);
  if (q.maxPrice != null) where.push(`close <= ${p(q.maxPrice)}`);
  if (q.reading === "yes") where.push("verdict is not null");
  else if (q.reading === "buy") where.push("verdict in (1, 2)");
  else if (q.reading === "strong") where.push("verdict = 2");
  else if (q.reading === "weak") where.push("verdict = 1");
  else if (q.reading === "watch") where.push("verdict = -3");
  else if (q.reading === "sell") where.push("verdict = -1");
  else if (q.reading === "notbuy") where.push("verdict < 0");
  // signals1: a reading is in a registered forward record unless its reason says it is not (read on a longer or
  // Marketstack history). A row with no reading is in no record either way.
  // ratings2: outside the $1B+ scan the test judges stocks and ADRs trading $1M a day only (ratingStatus, below).
  if (q.record === "record") where.push(`verdict is not null and position(${p(OUTSIDE_MARK)} in coalesce(reason, '')) = 0 and ${JUDGED_SQL}`);
  else if (q.record === "outside") where.push(`verdict is not null and (position(${p(OUTSIDE_MARK)} in coalesce(reason, '')) > 0 or not ${JUDGED_SQL})`);
  if (q.liquidity) where.push(`liquidity = ${p(q.liquidity)}`);
  if (q.sector) where.push(`sector = ${p(q.sector)}`);
  if (q.flag === "high52") where.push("high52");
  else if (q.flag === "volume") where.push(`rel_vol >= ${UNUSUAL_VOLUME}`);
  else if (q.flag === "earnings") where.push(`earnings_day > ${p(today)}::date and earnings_day <= ${p(today)}::date + ${EARNINGS_SOON_DAYS}`);
  else if (q.flag === "insider") where.push("insider_buys > 0");
  else if (q.flag === "cheapup") where.push(`range52 <= ${CHEAP_RANGE} and ret20 > 0`);
  else if (q.flag === "breakout") where.push(`range52 >= ${NEAR_HIGH_RANGE} and rel_vol >= ${BREAKOUT_VOLUME}`);
  if (q.q) {
    const up = p(q.q.toUpperCase());
    const low = p(q.q.toLowerCase());
    where.push(`(symbol like ${up} || '%' or lower(name) like ${low} || '%'${q.q.length >= 3 ? ` or lower(name) like '%' || ${low} || '%'` : ""})`);
  }
  return { sql: where.length ? `where ${where.join(" and ")}` : "", params };
}

// ------------------------------------------------------------------ completeness (screener2 stage B)

/**
 * Owner 2026-12-20: "make sure the screener covers every single stock we have". Every store holding a US price is read
 * at a lap's end; a symbol not in the Screener's rows is either added (with its store's close, day and source) or
 * counted under one of these named reasons. Nothing else is possible: the reconciliation's own test fails otherwise.
 */
export type LeftOut = "foreign" | "not-a-stock" | "test" | "warrant-right-unit" | "dead" | "marketstack-hidden" | "no-close";
export const LEFT_OUT_TEXT: Record<LeftOut, string> = {
  foreign: "listed outside the US",
  "not-a-stock": "not a stock (an index, future, currency or coin)",
  test: "an exchange test symbol",
  "warrant-right-unit": "a warrant, right or unit held only in a price store",
  dead: "no close in the last 30 days (delisted, dead or not trading)",
  "marketstack-hidden": "only a Marketstack close, not shown until its accuracy check passes",
  "no-close": "only older daily history stored, no close to list",
};
export const DEAD_DAYS = 30;
const TEST_SYMBOLS = new Set(["ZVZZT", "ZWZZT", "ZXZZT", "ZBZZT", "ZJZZT", "ZVV", "ZXIET", "ZAZZT", "ZCZZT", "NTEST", "ATEST", "CTEST", "PTEST", "MTEST", "QTEST", "ZZZ", "ZZK", "ZTST", "TESTA"]);

/** A store's spelling in the site's own: upper case, a feed suffix ("@x") dropped, a class share's dot as a dash ("BRK.B" -> "BRK-B"). */
export function normaliseSymbol(raw: string): string {
  const s = String(raw ?? "").trim().toUpperCase().replace(/@.*$/, "");
  return /^[A-Z0-9]+\.[A-Z]{1,2}$/.test(s) && !/^[0-9]/.test(s) ? s.replace(".", "-") : s;
}

/** Why a held symbol is deliberately not in the Screener, or null when it should be listed. */
export function leftOutReason(symbol: string, a: { foreign?: boolean; newest: string | null; last: string; onlyMarketstack?: boolean; shown?: boolean; hasClose?: boolean }): LeftOut | null {
  const s = symbol.toUpperCase();
  if (/[\^=]/.test(s) || /-(USD|USDT|USDC|EUR|GBP|BTC|ETH)$/.test(s) || /^\$/.test(s)) return "not-a-stock";
  if (a.foreign || /^[0-9]/.test(s) || /\.[A-Z0-9]{3,}$/.test(s) || /\.[A-Z]{1,2}$/.test(s)) return "foreign";
  if (TEST_SYMBOLS.has(s)) return "test";
  if (/[-.](WS|WT|W|WI|R|RT|RTS|U|UN|UNT)(-[A-Z])?$/.test(s)) return "warrant-right-unit";
  if (a.newest && Date.parse(`${a.newest}T00:00:00Z`) < Date.parse(`${a.last}T00:00:00Z`) - DEAD_DAYS * 86_400_000) return "dead";
  if (a.onlyMarketstack && !a.shown) return "marketstack-hidden";
  if (a.hasClose === false) return "no-close";
  return null;
}

/** audit31: " (1,204 of them already at the 2026-12-29 close)" while the header still stands on the finished close; else nothing. */
export const newerWords = (c: { newer?: { day: string; n: number } }): string => (c.newer ? ` (${c.newer.n.toLocaleString("en-US")} of them already at the ${c.newer.day} close)` : "");

/**
 * The page's plain coverage line (stage B): how many rows carry every figure, and when the rest fill. `waiting` is the
 * seed lane's list (US listings still to get their first year of closes) and `etaDays` its days at the daily ceiling;
 * whatever is neither has too short a record or no free daily history, and shows its close and day move only.
 */
export function coverageLine(c: { rows: number; measuredToday: number; figures?: number; waiting?: number; etaDays?: number }): string {
  const n = (x: number) => x.toLocaleString("en-US");
  const fig = c.figures ?? c.measuredToday;
  const rest = Math.max(0, c.rows - fig);
  if (!rest) return `Figures for all ${n(c.rows)}.`;
  const waiting = Math.min(rest, Math.max(0, c.waiting ?? 0));
  const eta = Math.max(1, c.etaDays ?? 1);
  const never = rest - waiting;
  const fill = waiting ? `; ${n(waiting)} fill over the next ${eta === 1 ? "day" : `${eta} days`} (their first year of closes is being asked for)` : "";
  const short = never ? `; ${n(never)} have under 3 months of closes on record or no free daily history, so they show their close and day move only` : "";
  return `Figures for ${n(fig)} of ${n(c.rows)}${fill}${short}.`;
}

/**
 * screener3 item 5: each row's reading in plain words: "BUY: ..." with the rule's own reason, "NOT A BUY: ..." with the
 * rule's reason (or the verdict's short reason where only that is stored), or "not read: ..." with why not.
 */
export function readingText(r: { verdict: number | null; reason: string | null; why: string | null; kind?: string | null }, words: Record<number, string>): string {
  if (r.verdict === 1 || r.verdict === 2) return `${verdictWord(boardOfListing("stocks-wide", r.kind), true)}${r.verdict === 2 ? " (strong)" : ""}: ${r.reason ?? "the Signal card reads a buy for this close (open the stock for its reasons)."}`;
  if (r.verdict != null) {
    const w = words[r.verdict] ?? "";
    return `NOT A BUY: ${(isMiss(r.verdict) ? null : r.reason) ?? (w ? `${w.charAt(0).toUpperCase()}${w.slice(1)}.` : "")}`.trim();
  }
  return `not read: ${r.why ?? "no reading for this close."}`;
}

/**
 * signals1 (owner 2026-12-21: "show each stock's top three reasons and its tested or described-only status"). Where a
 * row's reading is recorded, in words. No stock BUY has passed a test, so no row says "tested"; a reading inside a
 * registered forward record says so with the record's id, the rest say outside any record or not read.
 */
export type RatingStatus = { id: "forward" | "described" | "outside" | "unread"; label: string; registerId: string | null };
export const SCAN_RECORD_ID = "2026-12-14-signals1-indicator-rule-forward";
export const WIDE_RECORD_ID = "2026-12-20-screener2-wide-indicator-forward";
/** ratings2: outside the scan the record holds stocks and ADRs only (no fund), and judges only those trading $1M a day. */
export function ratingStatus(r: { verdict: number | null; inScan: boolean; reason: string | null; kind?: Kind; liquidity?: string | null }): RatingStatus {
  if (r.verdict == null) return { id: "unread", label: "not read", registerId: null };
  if ((r.reason ?? "").includes(OUTSIDE_MARK)) return { id: "outside", label: "outside any record (described only)", registerId: null };
  if (!r.inScan && r.kind != null && r.kind !== "stock" && r.kind !== "adr") return { id: "outside", label: "outside any record (described only)", registerId: null };
  if (!r.inScan && r.liquidity !== undefined && r.liquidity !== "liquid") return { id: "described", label: "recorded but not judged: under $1M a day, or volume not known", registerId: WIDE_RECORD_ID };
  const registerId = r.inScan ? SCAN_RECORD_ID : WIDE_RECORD_ID;
  return { id: "forward", label: "under a forward test, not yet proven", registerId };
}

/**
 * Up to three reasons for a row's rating, strongest first: the indicator rule's own conditions (from its stored words,
 * the outside-record note left out), then what the row's own columns add (insider buying, a 52-week closing high,
 * volume twice usual). Words only; nothing here changes a reading or an order.
 */
export function topReasons(r: { verdict: number | null; reason: string | null; why: string | null; insider_buys?: number | null; high52?: boolean | null; relVol?: number | null }, words: Record<number, string> = {}): string[] {
  if (r.verdict == null) return r.why ? [r.why] : [];
  const text = (r.reason ?? "").replace(/\s*Read on a longer or Marketstack history:[^.]*\./, "").trim().replace(/\.$/, "");
  // "Uptrend (price above its 50- and 200-day averages), MACD above its signal, RSI 55, and stronger than SPY over 3 months"
  const body = text.replace(/^Not lined up for a buy or sell reading, but: /, "");
  const parts = body ? body.split(/;\s*|,\s*(?:and\s+)?(?![^()]*\))/).map((x) => x.trim()).filter(Boolean) : [];
  // buys6: a stock the older rule reads up and the stricter one does not says first what it misses.
  const missed = isMiss(r.verdict) ? words[r.verdict] ?? null : null;
  if (!parts.length && !missed && words[r.verdict]) parts.push(words[r.verdict]);
  // The RSI level is the least telling of a BUY or SELL's four conditions, so it comes last.
  parts.sort((x, y) => Number(/^RSI \d/.test(x)) - Number(/^RSI \d/.test(y)));
  const extra: string[] = [];
  if ((r.insider_buys ?? 0) > 0) extra.push(`${r.insider_buys} insider${r.insider_buys === 1 ? "" : "s"} bought in 90 days`);
  if (r.high52) extra.push("closed at its 52-week high");
  if ((r.relVol ?? 0) >= UNUSUAL_VOLUME) extra.push(`volume ${r.relVol!.toFixed(1)}× usual`);
  const cap = (x: string) => `${x.charAt(0).toUpperCase()}${x.slice(1)}`;
  // sig1: each indicator part carries its own tested result (trend, MACD and RSI each: no edge alone).
  return [...(missed ? [cap(missed)] : []), ...[...parts, ...extra].map(cap).map(tagReason)].slice(0, 3);
}

// ------------------------------------------------------------------ the page's screens and address (screener3)

export type EveryFilters = Pick<EveryQuery, "band" | "exchange" | "kind" | "fresh" | "reading" | "record" | "liquidity" | "sort" | "sector" | "flag"> & { minPrice: string; maxPrice: string };
export const EVERY_START: EveryFilters = { band: "", exchange: "", kind: "", fresh: "today", reading: "", record: "", liquidity: "", sort: "size", sector: "", flag: "", minPrice: "", maxPrice: "" };
/** screener3: one-tap screens. Each starts from the default view and changes only what it names. */
export const PRESETS: ReadonlyArray<[string, string, Partial<EveryFilters>]> = [
  ["buy", `${verdictWord("stocks-wide", true)} today`, { reading: "buy", sort: "signal" }],
  // signals1: "rated buy, tested" as the record allows: no stock BUY has passed a test, so the nearest honest screen is
  // a BUY recorded in a registered forward test, on a stock trading $1M a day (the arm each record judges).
  ["recorded", `${verdictWord("stocks-wide", true)}, under a forward test, $1M+ a day`, { reading: "buy", record: "record", liquidity: "liquid", sort: "signal" }],
  ["cheapup", "Cheap for its year and improving (described only)", { flag: "cheapup", sort: "d20" }],
  ["breakout", "Near its 52-week high on heavy volume (described only)", { flag: "breakout", sort: "volume" }],
  ["under10", "Under $10", { maxPrice: "10", sort: "dollars" }],
  ["high52", "New 52-week highs", { flag: "high52", sort: "dollars" }],
  ["volume", "Unusual volume", { flag: "volume", sort: "volume" }],
  ["earnings", `Earnings in ${EARNINGS_SOON_DAYS} days`, { flag: "earnings", sort: "earnings" }],
  ["insider", "Insider buying", { flag: "insider", sort: "size" }],
];
export const presetOn = (f: EveryFilters, patch: Partial<EveryFilters>) => (Object.keys(EVERY_START) as Array<keyof EveryFilters>).every((k) => f[k] === (k in patch ? patch[k] : EVERY_START[k]));

/** The filters, the search and the page live in the address (?ef=), so a screen can be linked to and Back keeps it. */
export const ADDRESS_PARAM = "ef";
export function encodeEveryFilters(f: EveryFilters, q: string, page: number): string {
  const p = new URLSearchParams();
  for (const k of Object.keys(EVERY_START) as Array<keyof EveryFilters>) if (f[k] !== EVERY_START[k]) p.set(k, String(f[k]));
  if (q) p.set("q", q);
  if (page > 1) p.set("page", String(page));
  return p.toString();
}
export function decodeEveryFilters(text: string | null): { f: EveryFilters; q: string; page: number } {
  const p = new URLSearchParams(text ?? "");
  const f: EveryFilters = { ...EVERY_START };
  for (const k of Object.keys(EVERY_START) as Array<keyof EveryFilters>) {
    const v = p.get(k);
    if (v != null) (f as Record<string, string>)[k] = v.slice(0, 60);
  }
  const page = Math.max(1, Math.floor(Number(p.get("page")) || 1));
  return { f, q: (p.get("q") ?? "").slice(0, 40), page };
}
