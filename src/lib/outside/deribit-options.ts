// The chance the Bitcoin or Ethereum options market itself puts on the price ending above, below or between
// levels at a set time, read from Deribit's whole option chain rather than from one volatility number. At each of
// the two expiries around the question's time the chance of ending above a level is the slope of call prices
// across strikes (a call spread: how much a call loses in value per dollar its strike is raised), cross-checked
// against the same chance worked out from the volatility curve at that strike. The two expiries are then blended
// to the question's own time in total variance. No chance for "touch" questions, within twelve hours of the
// close (the question settles on another exchange's price), when the expiries are too far from the question's
// time, when strikes around the level are missing or the chain is stale, or when the two methods disagree.
// One request per coin (the book summary, a few hundred KB), shared for a minute between questions.

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { describeLevel, fmtNumber, leadingLevel, normCdf, plausibleLevel, questionMode, type Level } from "./cboe.ts";
import { COIN_NAME, matchCoin, type Coin } from "./deribit.ts";

export { normCdf };

const YEAR_MS = 365 * 86400000;
const DAY_MS = 86400000;
/** Least time left for a chance: under it, the gap between Deribit's index and the settling exchange decides too much. */
export const MIN_CHANCE_MS = 12 * 3600000;
/** Most the spread-slope and volatility-curve chances may differ, at either expiry, for a chance to be given. */
export const MAX_DISAGREEMENT = 0.03;
/** Least value, as a share of the forward, of the out-of-the-money option at each strike used (five price ticks). */
export const MIN_OPTION_SHARE = 0.0005;
/** Oldest a book summary may be. */
export const MAX_AGE_MS = 15 * 60000;

// ---------------------------------------------------------------------------------------------------------------
// Arithmetic
// ---------------------------------------------------------------------------------------------------------------

export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Black-76 d1 and d2 for forward F, strike K, yearly volatility sigma (0.5 = 50%) and T years. */
export function black76D(F: number, K: number, sigma: number, T: number): { d1: number; d2: number } | null {
  if (!(F > 0) || !(K > 0) || !(sigma > 0) || !(T > 0)) return null;
  const s = sigma * Math.sqrt(T);
  const d1 = (Math.log(F / K) + 0.5 * s * s) / s;
  return { d1, d2: d1 - s };
}

/** Black-76 call price in dollars, with no discounting (Deribit marks its options with a zero rate). */
export function black76Call(F: number, K: number, sigma: number, T: number): number | null {
  const d = black76D(F, K, sigma, T);
  return d ? F * normCdf(d.d1) - K * normCdf(d.d2) : null;
}

/**
 * The chance of ending above K from the volatility curve: N(d2), less the skew term F·φ(d1)·√T·dσ/dK. With a flat
 * curve the second term is zero; with crypto's usual curve (dearer far strikes) it moves the chance by several
 * points, and without it this would not equal the call-spread slope.
 */
export function chanceFromCurve(F: number, K: number, sigma: number, T: number, dSigmaDK: number): number | null {
  const d = black76D(F, K, sigma, T);
  if (!d || !Number.isFinite(dSigmaDK)) return null;
  const p = normCdf(d.d2) - F * normPdf(d.d1) * Math.sqrt(T) * dSigmaDK;
  return p >= 0 && p <= 1 ? p : null;
}

export type Strike = { strike: number; call: number; iv: number; quoted: boolean };

/** The index of the last strike at or below K, or -1. Strikes are sorted ascending. */
function bracket(strikes: Strike[], K: number): number {
  let i = -1;
  for (let j = 0; j < strikes.length; j++) if (strikes[j].strike <= K) i = j;
  return i;
}

/**
 * The chance of ending above K from the slope of call prices (dollars) against strike. Each pair of neighbouring
 * strikes gives −ΔC/ΔK, the chance at their midpoint; the chance at K is read off the line between the two
 * midpoints around it. Null when K is outside the midpoints, when a spread used is wider than `maxWidth` dollars,
 * when a strike used has no quote, or when the slopes are not chances.
 */
export function callSpreadChance(strikes: Strike[], K: number, maxWidth: number): { chance: number; lo: number; hi: number; used: Strike[] } | null {
  if (strikes.length < 3 || !(K > 0)) return null;
  const mids: Array<{ m: number; p: number; i: number }> = [];
  for (let i = 0; i + 1 < strikes.length; i++) {
    const a = strikes[i];
    const b = strikes[i + 1];
    const width = b.strike - a.strike;
    if (!(width > 0)) return null;
    mids.push({ m: (a.strike + b.strike) / 2, p: -(b.call - a.call) / width, i });
  }
  for (let j = 0; j + 1 < mids.length; j++) {
    const x = mids[j];
    const y = mids[j + 1];
    if (K < x.m || K > y.m) continue;
    const used = strikes.slice(x.i, y.i + 2);
    if (used.some((s) => !s.quoted)) return null;
    if (used[1].strike - used[0].strike > maxWidth || used[2].strike - used[1].strike > maxWidth) return null;
    if (!(x.p >= 0 && x.p <= 1 && y.p >= 0 && y.p <= 1) || y.p > x.p + 1e-9) return null;
    const w = y.m === x.m ? 0 : (K - x.m) / (y.m - x.m);
    return { chance: x.p + w * (y.p - x.p), lo: used[0].strike, hi: used[2].strike, used };
  }
  return null;
}

/** The volatility at K, interpolated in strike between the listed strikes around it, and its slope there. */
export function ivAt(strikes: Strike[], K: number): { iv: number; slope: number } | null {
  const i = bracket(strikes, K);
  if (i < 0 || i + 1 >= strikes.length) return null;
  const a = strikes[i];
  const b = strikes[i + 1];
  if (!(a.iv > 0 && b.iv > 0) || !(b.strike > a.strike)) return null;
  const slope = (b.iv - a.iv) / (b.strike - a.strike);
  return { iv: a.iv + slope * (K - a.strike), slope };
}

/** Linear interpolation in time of total variance (σ²·t), the standard way to blend two expiries. */
export function interpolateVariance(t1: number, w1: number, t2: number, w2: number, t: number): number | null {
  if (!(t2 > t1) || t < t1 || t > t2 || w1 < 0 || w2 < 0) return null;
  const a = (t - t1) / (t2 - t1);
  return (1 - a) * w1 + a * w2;
}

// ---------------------------------------------------------------------------------------------------------------
// The chain
// ---------------------------------------------------------------------------------------------------------------

const MONTHS: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

/** "BTC-5DEC26-60000-C": the expiry (08:00 UTC on that day), strike and side. Null for anything else. */
export function parseInstrument(name: string, coin: Coin): { expiry: number; strike: number; right: "C" | "P" } | null {
  const m = /^([A-Z]+)-(\d{1,2})([A-Z]{3})(\d{2})-(\d+)-([CP])$/.exec(String(name ?? ""));
  if (!m || m[1] !== coin || !(m[3] in MONTHS)) return null;
  const year = 2000 + Number(m[4]);
  const day = Number(m[2]);
  const expiry = Date.UTC(year, MONTHS[m[3]], day, 8);
  if (new Date(expiry).getUTCDate() !== day) return null;
  const strike = Number(m[5]);
  return strike > 0 ? { expiry, strike, right: m[6] as "C" | "P" } : null;
}

export type Expiry = { expiry: number; forward: number; strikes: Strike[] };
export type Chain = { coin: Coin; asOf: number; index: number | null; expiries: Expiry[] };

/**
 * The option chain from get_book_summary_by_currency. Mark prices are in coin; times the row's underlying (the
 * forward for that expiry) they are Black-76 dollar prices. A strike with only a put gets its call by put-call
 * parity (C = P + F − K, no discounting). Null when the shape is wrong.
 */
export function parseChain(json: unknown, coin: Coin): Chain | null {
  const rows = (json as { result?: unknown })?.result;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  type Acc = { forwards: number[]; byStrike: Map<number, { call?: number; put?: number; ivs: number[]; quoted: boolean }> };
  const acc = new Map<number, Acc>();
  let asOf = 0;
  let index: number | null = null;
  for (const row of rows as Array<Record<string, unknown> | null>) {
    if (!row || typeof row !== "object") continue;
    const inst = parseInstrument(String(row.instrument_name ?? ""), coin);
    const mark = Number(row.mark_price);
    const F = Number(row.underlying_price);
    const iv = Number(row.mark_iv);
    if (!inst || !(mark >= 0) || !(F > 0) || !(iv > 0) || iv > 500) continue;
    const t = Number(row.creation_timestamp);
    if (Number.isFinite(t) && t > asOf) asOf = t;
    const idx = Number(row.estimated_delivery_price);
    if (idx > 0) index = idx;
    let e = acc.get(inst.expiry);
    if (!e) acc.set(inst.expiry, (e = { forwards: [], byStrike: new Map() }));
    e.forwards.push(F);
    let s = e.byStrike.get(inst.strike);
    if (!s) e.byStrike.set(inst.strike, (s = { ivs: [], quoted: false }));
    const usd = mark * F;
    if (inst.right === "C") s.call = usd;
    else s.put = usd;
    s.ivs.push(iv / 100);
    if (Number(row.bid_price) > 0 || Number(row.ask_price) > 0) s.quoted = true;
  }
  if (acc.size === 0 || !(asOf > 0)) return null;
  const expiries: Expiry[] = [];
  for (const [expiry, e] of acc) {
    const fs = [...e.forwards].sort((a, b) => a - b);
    const forward = fs[Math.floor(fs.length / 2)];
    const strikes: Strike[] = [];
    for (const [strike, s] of e.byStrike) {
      const call = s.call ?? (s.put != null ? s.put + forward - strike : null);
      if (call == null || !(call >= -1e-6)) continue;
      strikes.push({ strike, call: Math.max(0, call), iv: s.ivs.reduce((a, b) => a + b, 0) / s.ivs.length, quoted: s.quoted });
    }
    strikes.sort((a, b) => a.strike - b.strike);
    if (strikes.length >= 3) expiries.push({ expiry, forward, strikes });
  }
  expiries.sort((a, b) => a.expiry - b.expiry);
  return expiries.length ? { coin, asOf, index, expiries } : null;
}

export type ExpiryChance = { expiry: number; T: number; forward: number; spread: number; curve: number; iv: number; slope: number; lo: number; hi: number };

/**
 * The chance of ending above K at one expiry, both ways: call-spread slope and volatility curve. Spreads may be
 * at most three quarters of a typical move wide, and the out-of-the-money option at each strike used (the call
 * above the forward, the put below it) must be worth at least MIN_OPTION_SHARE of the forward: near the minimum
 * price a mark says little (live 2026-12-02, six hours out, the $61,500 and $62,000 calls were $7.70 and $7.26).
 * Null when either cannot be worked out or they differ by more than MAX_DISAGREEMENT.
 */
export function expiryChanceAbove(e: Expiry, K: number, now: number): ExpiryChance | null {
  const T = (e.expiry - now) / YEAR_MS;
  if (!(T > 0)) return null;
  const vol = ivAt(e.strikes, K);
  if (!vol) return null;
  const maxWidth = 0.75 * e.forward * vol.iv * Math.sqrt(T);
  const spread = callSpreadChance(e.strikes, K, maxWidth);
  const curve = chanceFromCurve(e.forward, K, vol.iv, T, vol.slope);
  if (!spread || curve == null || Math.abs(spread.chance - curve) > MAX_DISAGREEMENT) return null;
  if (spread.used.some((s) => Math.min(s.call, s.call - e.forward + s.strike) < MIN_OPTION_SHARE * e.forward)) return null;
  return { expiry: e.expiry, T, forward: e.forward, spread: spread.chance, curve, iv: vol.iv, slope: vol.slope, lo: spread.lo, hi: spread.hi };
}

export type Bracket = { before: Expiry | null; after: Expiry };

/**
 * The listed expiries nearest before and after the question's time (`before` is null when none is left between
 * now and then: the blend then starts from no variance now). Null when no expiry follows it, or when the nearest
 * real expiry is too far from it: three days for questions under thirty days out, a quarter of the time left beyond.
 */
export function pickExpiries(chain: Chain, at: number, now: number): Bracket | null {
  const live = chain.expiries.filter((e) => e.expiry > now);
  const after = live.find((e) => e.expiry >= at);
  if (!after) return null;
  const before = [...live].reverse().find((e) => e.expiry < at) ?? null;
  const horizon = at - now;
  const allowed = horizon <= 30 * DAY_MS ? 3 * DAY_MS : Math.max(3 * DAY_MS, horizon / 4);
  const nearest = Math.min(after.expiry - at, before ? at - before.expiry : Infinity);
  return nearest <= allowed ? { before, after } : null;
}

export type Blend = { chance: number; at: Expiry[]; perExpiry: ExpiryChance[]; iv: number; forward: number };

/**
 * The chance of ending above K at time `at`: each expiry's volatility at K (checked against its call spreads),
 * blended in total variance, with the forward and the curve's slope blended the same way. The small gap between
 * each expiry's call-spread chance and its curve chance is blended in with the same weights, so at an expiry's own
 * time the answer is exactly that expiry's call-spread chance. Null when any expiry fails its checks.
 */
export function chanceAboveAt(b: Bracket, K: number, at: number, now: number): Blend | null {
  const t = (at - now) / YEAR_MS;
  if (!(t > 0)) return null;
  const after = expiryChanceAbove(b.after, K, now);
  if (!after) return null;
  const before = b.before ? expiryChanceAbove(b.before, K, now) : null;
  if (b.before && !before) return null;
  const t1 = before ? before.T : 0;
  const w1 = before ? before.iv * before.iv * before.T : 0;
  const dw1 = before ? 2 * before.iv * before.slope * before.T : 0;
  const F1 = before ? before.forward : after.forward;
  const t2 = after.T;
  const w = t2 === t1 ? after.iv * after.iv * t : interpolateVariance(t1, w1, t2, after.iv * after.iv * t2, t);
  if (w == null || !(w > 0)) return null;
  const a = t2 === t1 ? 1 : (t - t1) / (t2 - t1);
  const dw = (1 - a) * dw1 + a * 2 * after.iv * after.slope * t2;
  const iv = Math.sqrt(w / t);
  const forward = (1 - a) * F1 + a * after.forward;
  const curve = chanceFromCurve(forward, K, iv, t, dw / (2 * iv * t));
  if (curve == null) return null;
  const gap = (1 - a) * (before ? before.spread - before.curve : 0) + a * (after.spread - after.curve);
  const chance = Math.min(1, Math.max(0, curve + gap));
  const perExpiry = before ? [before, after] : [after];
  return { chance, at: b.before ? [b.before, b.after] : [b.after], perExpiry, iv, forward };
}

/**
 * The chance a level comes true at time `at` (above, below, or between), and the same outcome's call-spread
 * chance at each expiry used.
 */
export function levelChanceAt(b: Bracket, level: Level, at: number, now: number): { chance: number; parts: Blend[]; byExpiry: Array<{ expiry: number; chance: number }> } | null {
  const ks = level.kind === "above" ? [level.lo] : level.kind === "below" ? [level.hi] : [level.lo, level.hi];
  const parts: Blend[] = [];
  for (const k of ks) {
    const x = chanceAboveAt(b, k, at, now);
    if (!x) return null;
    parts.push(x);
  }
  const of = (p: number[]) => (level.kind === "above" ? p[0] : level.kind === "below" ? 1 - p[0] : Math.max(0, p[0] - p[1]));
  const byExpiry = parts[0].perExpiry.map((x, j) => ({ expiry: x.expiry, chance: of(parts.map((part) => part.perExpiry[j].spread)) }));
  return { chance: of(parts.map((part) => part.chance)), parts, byExpiry };
}

// ---------------------------------------------------------------------------------------------------------------
// The question
// ---------------------------------------------------------------------------------------------------------------

const MONTH_WORD = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s*(20\d{2}))?/gi;
const MONTH_INDEX: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

function zoneParts(ms: number, zone: string): { y: number; mo: number; d: number; h: number; mi: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: Number(p.year), mo: Number(p.month) - 1, d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute) };
}

/** Clock times stated in text ("12:00 in the ET timezone", "9PM ET", "5pm EST", "noon"), as [zone, hour, minute]. */
export function statedTimes(text: string): Array<{ zone: "ET" | "UTC"; h: number; mi: number }> {
  const out: Array<{ zone: "ET" | "UTC"; h: number; mi: number }> = [];
  const re = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:in the\s+)?(ET|EST|EDT|UTC|GMT)\b/gi;
  for (const m of text.matchAll(re)) {
    let h = Number(m[1]);
    const mi = m[2] ? Number(m[2]) : 0;
    const ap = (m[3] ?? "").toLowerCase().replace(/\./g, "");
    if (!m[2] && !ap) continue; // a bare "5 ET" is too loose to read
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (h > 23 || mi > 59) continue;
    out.push({ zone: /^(UTC|GMT)$/i.test(m[4]) ? "UTC" : "ET", h, mi });
  }
  if (/\bnoon\b/i.test(text)) out.push({ zone: "ET", h: 12, mi: 0 });
  return out;
}

/**
 * The question's settling time: its close, but only when its title states one calendar date and that is the
 * close's date in New York, and any clock time the title or rules state is the close's time. Null otherwise.
 */
export function settleTime(question: OutsideQuestion): number | null {
  const at = question.closesAt ? Date.parse(question.closesAt) : NaN;
  if (!Number.isFinite(at)) return null;
  const dates = [...(question.title ?? "").matchAll(MONTH_WORD)];
  if (dates.length !== 1) return null;
  const [, mon, dayText, yearText] = dates[0];
  const ny = zoneParts(at, "America/New_York");
  if (MONTH_INDEX[mon.slice(0, 3).toLowerCase()] !== ny.mo || Number(dayText) !== ny.d) return null;
  if (yearText && Number(yearText) !== ny.y) return null;
  for (const t of [...statedTimes(question.title ?? ""), ...statedTimes(question.rules ?? "")]) {
    const z = t.zone === "UTC" ? zoneParts(at, "UTC") : ny;
    if (z.h !== t.h || z.mi !== t.mi) return null;
  }
  return at;
}

/** Rules that settle on a high or low during a period, not the price at one moment. */
const TOUCH_RULES = /\b(?:final\s+)?["'“]?(high|low)["'”]?\s+price\b|\b(highest|lowest|maximum|minimum|peak)\s+(?:\w+\s+){0,2}price\b|\bany\s+(?:binance\s+)?1[- ]minute candle\b|\bat any (?:time|point)\b|\bduring the (?:month|week|year|day)\b/i;
/** Rules that settle on an average over a period (a 60-second settling average, as Kalshi's, is still one moment). */
const AVERAGE_RULES = /\b(average|mean|twap|vwap)\b/i;
const ONE_MINUTE_AVERAGE = /\b(sixty|60)\s+seconds\b|\bone[- ]minute\b|\b1[- ]minute\b/i;
/** A price in a currency other than the dollar (or a dollar coin): Deribit's figures are for its dollar index. */
const NON_DOLLAR = /[€£¥₩₹]|\b(eur|euro|euros|gbp|sterling|jpy|yen|krw|cny|yuan|rupees?|inr|chf|aud|cad|brl)\b/i;

/** The settling exchange named in the rules, for the method and detail text. */
export function settlingSource(rules: string, coin: Coin): string {
  const pair = new RegExp(`\\b${coin}\\s*/\\s*(USDT|USDC|USD)\\b`, "i").exec(rules ?? "");
  if (/binance/i.test(rules ?? "")) return `Binance's ${coin}/${pair ? pair[1].toUpperCase() : "USDT"} price`;
  if (/cf benchmarks|brti|ethusd_rti|real[- ]time index/i.test(rules ?? "")) return "CF Benchmarks' real-time index";
  if (/coinbase/i.test(rules ?? "")) return `Coinbase's ${coin}-USD price`;
  return "the price source in its rules";
}

export type QuestionShape = { coin: Coin; label: string; level: Level; at: number } | null;

/** Whether the question asks where the coin's price ENDS at one stated time, and for which level. */
export function shapeQuestion(question: OutsideQuestion): QuestionShape {
  const coin = matchCoin(question);
  if (!coin) return null;
  const rules = question.rules ?? "";
  if (questionMode(question.title ?? "") !== "close" || TOUCH_RULES.test(rules)) return null;
  if (AVERAGE_RULES.test(rules) && !ONE_MINUTE_AVERAGE.test(rules)) return null;
  if (NON_DOLLAR.test(`${question.title ?? ""} ${rules} ${question.outcomes.map((o) => o.label).join(" ")}`)) return null;
  const lead = leadingLevel(question);
  if (!lead) return null;
  // The label must name exactly one outcome.
  if (question.outcomes.filter((o) => o.label === lead.label).length !== 1) return null;
  const at = settleTime(question);
  if (at == null) return null;
  return { coin, label: lead.label, level: lead.level, at };
}

// ---------------------------------------------------------------------------------------------------------------
// The read
// ---------------------------------------------------------------------------------------------------------------

function whenText(ms: number): string {
  return new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " New York time";
}

function expiryText(ms: number): string {
  return new Date(ms).toLocaleString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) + " 08:00 UTC";
}

const pct = (p: number) => `${(p * 100).toFixed(p < 0.1 || p > 0.9 ? 1 : 0)} in 100`;

/** Builds the read from a parsed chain. Pure, so it can be tested without the network. */
export function buildOptionsRead(question: OutsideQuestion, chain: Chain, now: number): OutsideRead | null {
  const shape = shapeQuestion(question);
  if (!shape || shape.coin !== chain.coin) return null;
  const { coin, label, level, at } = shape;
  if (!(at > now) || at - now > 400 * DAY_MS || now - chain.asOf > MAX_AGE_MS || chain.asOf - now > MAX_AGE_MS) return null;
  const name = COIN_NAME[coin];
  const ref = chain.expiries.find((e) => e.expiry > now)?.forward ?? chain.index;
  if (!ref || !plausibleLevel(level, ref, 1 / 3, 3)) return null;
  const source = settlingSource(question.rules ?? "", coin);
  const base = {
    id: `deribit-options-${coin.toLowerCase()}`,
    source: "Deribit (crypto options)",
    url: `https://www.deribit.com/options/${coin}`,
    asOf: new Date(chain.asOf).toISOString(),
  };
  const what = describeLevel(level, "$");
  if (at - now < MIN_CHANCE_MS) {
    // Context only: the nearest expiry's own figure, said plainly not to be this question's chance.
    const next = chain.expiries.find((e) => e.expiry > now);
    if (!next) return null;
    const one = levelChanceAt({ before: null, after: next }, level, next.expiry, now);
    if (!one) return null;
    return {
      ...base,
      label: `Options-implied odds for ${name} ending ${what} (context only)`,
      value: `about ${pct(one.chance)} at Deribit's ${expiryText(next.expiry)} expiry`,
      detail: `That figure is what ${name} option prices on Deribit imply for its dollar index at the expiry, not at this question's time. With under 12 hours left no chance is given: this question settles on ${source}, and a gap of a quarter of a percent between exchanges is then a large part of the move that remains.`,
    };
  }
  const bracketed = pickExpiries(chain, at, now);
  if (!bracketed) return null;
  // An expiry under a day away often has its far strikes at the minimum price (see expiryChanceAbove). When it
  // fails its checks, the blend starts from now instead (no variance yet), with the later expiry's volatility.
  // Only when that later expiry is itself within three days of the question: otherwise its volatility is not this
  // question's (reviewer 2026-12-02: the bracket's distance check had been met by the dropped earlier expiry).
  const got =
    levelChanceAt(bracketed, level, at, now) ??
    (bracketed.before && bracketed.before.expiry - now < DAY_MS && bracketed.after.expiry - at <= 3 * DAY_MS ? levelChanceAt({ before: null, after: bracketed.after }, level, at, now) : null);
  if (!got || !(got.chance >= 0 && got.chance <= 1)) return null;
  const blend = got.parts[0];
  const expiries = blend.at.map((e) => expiryText(e.expiry)).join(" and ");
  const blendWords = blend.at.length === 2 ? `the options expiring ${expiries}, blended to the question's own time by interpolating total variance (the squared swing, which grows with time) between them` : `the options expiring ${expiries}, scaled back to the question's own time at the same volatility`;
  const perExpiry = got.byExpiry.map((x) => `${pct(x.chance)} at the ${expiryText(x.expiry)} expiry`).join(" and ");
  const chance = Math.round(got.chance * 1000) / 1000;
  return {
    ...base,
    label: `Options market's chance ${name} ends ${what} at ${whenText(at)}`,
    value: `about ${pct(chance)}`,
    detail: `${name} options on Deribit, the largest crypto options exchange, price in a chance of the price ending ${what}: for Deribit's dollar index, ${perExpiry}, and about ${pct(chance)} at this question's own time${got.byExpiry.length === 2 ? " in between" : ", earlier"}. Option buyers pay a little extra for protection against big moves, so this leans slightly toward large swings, and it is about Deribit's index, not ${source}, which this question settles on.`,
    chance,
    chanceFor: label,
    method: `The slope of Deribit's ${name} call prices across the strikes around each level (how much a call's price drops per dollar its strike rises, which is the market's chance of ending above it), checked within ${MAX_DISAGREEMENT * 100} points against the volatility curve at that strike, from ${blendWords}.`,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------------------------------------------

const SHARE_MS = 60000;
const shared = new Map<Coin, { at: number; p: Promise<Chain | null> }>();

/** The coin's option chain: one request, shared for a minute between questions. Never throws. */
export async function fetchChain(coin: Coin, now: number): Promise<Chain | null> {
  const kept = shared.get(coin);
  if (kept && Math.abs(now - kept.at) < SHARE_MS) return kept.p;
  const p = (async () => {
    try {
      const res = await fetch(`https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${coin}&kind=option`, {
        headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status !== 200) return null;
      return parseChain(await res.json(), coin);
    } catch {
      return null;
    }
  })();
  shared.set(coin, { at: now, p });
  p.then((c) => {
    if (!c && shared.get(coin)?.p === p) shared.delete(coin);
  }, () => shared.delete(coin));
  return p;
}

export const readDeribitOptions: OutsideReader = async (question, now) => {
  try {
    const shape = shapeQuestion(question);
    if (!shape || shape.at <= now) return [];
    const chain = await fetchChain(shape.coin, now);
    if (!chain) return [];
    const read = buildOptionsRead(question, chain, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readDeribitOptions;
