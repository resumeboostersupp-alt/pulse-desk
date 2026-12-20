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
import { cleanBars, cardReading, factsOf, indicatorRule, verdictOf, verdictRank, type DayBar, type Reading, type VerdictCode } from "./signals/asset-signal.ts";
import { metricsAt } from "./screens.ts";
import { verdictWord } from "./rating-words.ts";
import { badRunDays } from "./marketstack.ts";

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
    old.d.forEach((d, i) => vols.set(d, old.v[i] ?? null));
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
};

/**
 * A stored pack as the bars every reader measures: another listing's stretch inside one series left out
 * (dataaudit11 M2), then cleaned. The Screener's row and a market page's Signal card both read a stock outside the
 * nightly scan through this (tabs10: one reading per stock site-wide).
 */
export function packBars(pack: Pack | null): DayBar[] {
  if (!pack || !pack.d.length) return [];
  const bad = badRunDays(pack.d.map((d, i) => ({ day: d, close: pack.c[i] })));
  return cleanBars(pack.d.map((d, i) => ({ day: d, close: pack.c[i], volume: pack.v[i] ?? null })).filter((b) => !bad.has(b.day)));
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
  return { range52: hi > lo ? (c - lo) / (hi - lo) : 1, high52: c >= hi };
}

/** The figures of one listing's stored closes, read as of its newest close. `spy`: SPY's daily closes. */
export function measurePack(pack: Pack | null, spy: readonly DayBar[]): Measured {
  const empty: Measured = { close: null, day: null, ret1: null, ret5: null, ret20: null, z: null, relVol: null, high63: null, low63: null, verdict: null, reading: null, score: 0, bars: 0, range52: null, high52: null, reason: null };
  if (!pack || !pack.d.length) return empty;
  const bars = packBars(pack);
  const n = bars.length;
  if (!n) return empty;
  const closes = bars.map((b) => b.close);
  const t = n - 1;
  const out: Measured = { ...empty, close: closes[t], day: bars[t].day, bars: n, ret1: n >= 2 ? closes[t] / closes[t - 1] - 1 : null };
  if (n >= 6) out.ret5 = closes[t] / closes[t - 5] - 1;
  if (n >= 21) out.ret20 = closes[t] / closes[t - 20] - 1;
  const r52 = range52Of(bars.map((b) => b.day), closes);
  out.range52 = r52.range52;
  out.high52 = r52.high52;
  const m = metricsAt(closes, t);
  if (m) {
    out.z = m.z;
    out.high63 = m.high63;
    out.low63 = m.low63;
  }
  const last = bars[t].volume;
  const prior = bars.slice(Math.max(0, t - 20), t).map((b) => b.volume).filter((v): v is number => ok(v) && v > 0);
  if (ok(last) && last > 0 && prior.length >= 15) out.relVol = last / (prior.reduce((s, v) => s + v, 0) / prior.length);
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

// ------------------------------------------------------------------ the page's query

export type Freshness = "today" | "week" | "older" | "";
export type SortId = "size" | "z" | "d1" | "d5" | "d20" | "volume" | "dollars" | "signal" | "range52" | "earnings";
/** screener3 presets' extra filters: a new 52-week closing high, volume twice usual or more, earnings within 10 days. */
export type FlagId = "" | "high52" | "volume" | "earnings" | "insider";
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
  reading: "" | "yes" | "buy";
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
const FLAGS: readonly string[] = ["high52", "volume", "earnings", "insider"];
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
    reading: pick(input?.reading, ["yes", "buy"], ""),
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
  if (q.liquidity) where.push(`liquidity = ${p(q.liquidity)}`);
  if (q.sector) where.push(`sector = ${p(q.sector)}`);
  if (q.flag === "high52") where.push("high52");
  else if (q.flag === "volume") where.push(`rel_vol >= ${UNUSUAL_VOLUME}`);
  else if (q.flag === "earnings") where.push(`earnings_day > ${p(today)}::date and earnings_day <= ${p(today)}::date + ${EARNINGS_SOON_DAYS}`);
  else if (q.flag === "insider") where.push("insider_buys > 0");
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
export function readingText(r: { verdict: number | null; reason: string | null; why: string | null }, words: Record<number, string>): string {
  if (r.verdict === 1 || r.verdict === 2) return `${verdictWord("stocks-wide", true)}${r.verdict === 2 ? " (strong)" : ""}: ${r.reason ?? "the Signal card reads a buy for this close (open the stock for its reasons)."}`;
  if (r.verdict != null) {
    const w = words[r.verdict] ?? "";
    return `NOT A BUY: ${r.reason ?? (w ? `${w.charAt(0).toUpperCase()}${w.slice(1)}.` : "")}`.trim();
  }
  return `not read: ${r.why ?? "no reading for this close."}`;
}

// ------------------------------------------------------------------ the page's screens and address (screener3)

export type EveryFilters = Pick<EveryQuery, "band" | "exchange" | "kind" | "fresh" | "reading" | "liquidity" | "sort" | "sector" | "flag"> & { minPrice: string; maxPrice: string };
export const EVERY_START: EveryFilters = { band: "", exchange: "", kind: "", fresh: "today", reading: "", liquidity: "", sort: "size", sector: "", flag: "", minPrice: "", maxPrice: "" };
/** screener3: one-tap screens. Each starts from the default view and changes only what it names. */
export const PRESETS: ReadonlyArray<[string, string, Partial<EveryFilters>]> = [
  ["buy", "BUY today", { reading: "buy", sort: "signal" }],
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
