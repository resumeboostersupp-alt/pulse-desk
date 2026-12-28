// The per-stock options card (options round 2, 2026-12-07): implied volatility and where it sits against the stock's
// own stored history, the 25-delta skew, the term structure, the priced move to the next expiry and to the next
// earnings date, put/call by volume and by open interest, open-interest change by strike day on day, the
// "unusual" strikes, max pain, where the open interest sits by expiry, and a GAMMA EXPOSURE estimate with its
// zero-gamma level. Pure: no network, no database; the chain comes from Nasdaq's option chain (options-flow.ts parses
// it), which carries bid, ask, last, volume and open interest but NO implied volatility or greeks. Every volatility
// and greek here is our own Black-Scholes estimate from the quoted mid (rate 4%, no dividends), so a stale or wide
// quote gives a poor estimate; contracts without a two-sided quote are left out of the volatility figures.
//
// GAMMA EXPOSURE is an ESTIMATE FROM PUBLIC OPEN INTEREST; DEALER POSITIONS ARE NOT PUBLIC. Sign convention (an
// assumption, stated on screen): dealers are taken to be SHORT the calls and LONG the puts (the public bought the
// calls and sold the puts), so call gamma counts negative and put gamma positive. The widely published convention
// (SqueezeMetrics, SpotGamma) assumes the reverse; the forward test 2026-12-07-options-gex-range-forward reads the
// sign under the convention below and reports what it finds either way.
//
// Display only: nothing here feeds a pick, a score or a list. Each reading's test status is on screen.
import { daysBetween, impliedVol, maxPain, midOf, type FlowContract } from "./options-flow.ts";

export const CARD_VERSION = "card-v1";
export const RATE = 0.04;
/** Dealer sign per side (see the header): calls -1, puts +1. */
export const DEALER_SIGN = { C: -1, P: 1 } as const;
export const GEX_LABEL = "Estimate from public open interest; dealer positions are not public.";
export const GEX_ASSUMPTION = "Assumes dealers are short the calls and long the puts (the public bought the calls and sold the puts). The widely published convention assumes the reverse, which flips the sign.";
/** Contracts used for volatility figures: at most this many days out and this far from the price. */
export const IV_MAX_DAYS = 120;
export const IV_BAND = 0.35;
/** Unusual strike (brief item 2): volume above this multiple of open interest and above this many contracts. */
export const UNUSUAL_STRIKE = { volOi: 3, minVolume: 500 } as const;
/** The unusual-strike rule as the card records it (2026-12-07-options-unusual-strikes-forward): more than 500 contracts and
 * more than 3x the open interest read. sig9: the explorer marks strikes by this same function (before, "at least" and
 * 3x max(open interest, 1), so a strike at exactly 500 or exactly 3x was marked there and not counted on the card). */
export const isUnusualStrike = (volume: number, openInterest: number | null | undefined): boolean =>
  openInterest != null && volume > UNUSUAL_STRIKE.minVolume && volume > UNUSUAL_STRIKE.volOi * openInterest;
/** IV rank needs at least this many stored days of the stock's own history. */
export const IV_RANK_MIN_DAYS = 20;
export const IV_RANK_MAX_DAYS = 252;

const SQRT2PI = Math.sqrt(2 * Math.PI);
const pdf = (x: number) => Math.exp(-0.5 * x * x) / SQRT2PI;
function cdf(x: number): number {
  const s = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return 0.5 * (1 + s * y);
}

/** Black-Scholes d1. Null on bad inputs. */
export function d1Of(spot: number, strike: number, years: number, vol: number, rate = RATE): number | null {
  if (!(spot > 0 && strike > 0 && years > 0 && vol > 0)) return null;
  return (Math.log(spot / strike) + (rate + (vol * vol) / 2) * years) / (vol * Math.sqrt(years));
}
/** Delta of a call (0..1) or a put (-1..0). */
export function deltaOf(type: "C" | "P", spot: number, strike: number, years: number, vol: number): number | null {
  const d1 = d1Of(spot, strike, years, vol);
  if (d1 == null) return null;
  return type === "C" ? cdf(d1) : cdf(d1) - 1;
}
/** Gamma per share (the same for a call and a put). */
export function gammaOf(spot: number, strike: number, years: number, vol: number): number | null {
  const d1 = d1Of(spot, strike, years, vol);
  if (d1 == null) return null;
  return pdf(d1) / (spot * vol * Math.sqrt(years));
}

/** Years for a calendar-day count; an expiry today counts as half a day. */
export const yearsOf = (days: number) => Math.max(days, 0.5) / 365;

export type IvContract = FlowContract & { dte: number; ivEst: number | null };

/** Our implied volatility for each contract near enough to matter (see IV_MAX_DAYS, IV_BAND); others carry null. */
export function withIv(contracts: readonly FlowContract[], spot: number, today: string): IvContract[] {
  return contracts.map((c) => {
    const dte = daysBetween(today, c.expiry);
    let ivEst: number | null = null;
    if (dte >= 1 && dte <= IV_MAX_DAYS && spot > 0 && Math.abs(c.strike / spot - 1) <= IV_BAND) {
      const m = midOf(c);
      if (m != null && m > 0) ivEst = impliedVol(c.type, m, spot, c.strike, dte, RATE);
    }
    return { ...c, dte, ivEst };
  });
}

export type ExpiryIv = { expiry: string; dte: number; strike: number; iv: number; straddle: number | null };

/** At-the-money IV per expiry: the strike nearest the price with an IV on both sides (either alone when only one has it). */
export function atmByExpiry(cs: readonly IvContract[], spot: number): ExpiryIv[] {
  const by = new Map<string, IvContract[]>();
  for (const c of cs) if (c.dte >= 1 && c.dte <= IV_MAX_DAYS) by.set(c.expiry, [...(by.get(c.expiry) ?? []), c]);
  const out: ExpiryIv[] = [];
  for (const [expiry, list] of by) {
    const strikes = [...new Set(list.map((c) => c.strike))].sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot) || a - b);
    for (const k of strikes.slice(0, 3)) {
      const call = list.find((c) => c.strike === k && c.type === "C");
      const put = list.find((c) => c.strike === k && c.type === "P");
      const ivs = [call?.ivEst, put?.ivEst].filter((x): x is number => x != null && x > 0);
      if (!ivs.length) continue;
      const cm = call ? midOf(call) : null;
      const pm = put ? midOf(put) : null;
      out.push({ expiry, dte: list[0].dte, strike: k, iv: ivs.reduce((a, b) => a + b, 0) / ivs.length, straddle: cm != null && pm != null ? cm + pm : null });
      break;
    }
  }
  return out.sort((a, b) => a.dte - b.dte);
}

/** 30-day IV: total variance interpolated between the expiries either side of 30 days; else the nearest within 7-60 days. */
export function iv30(atm: readonly ExpiryIv[], target = 30): number | null {
  const below = [...atm].filter((e) => e.dte <= target).pop();
  const above = atm.find((e) => e.dte > target);
  if (below && above && below.dte >= 3) {
    const w1 = below.iv * below.iv * below.dte;
    const w2 = above.iv * above.iv * above.dte;
    const w = w1 + ((w2 - w1) * (target - below.dte)) / (above.dte - below.dte);
    return w > 0 ? Math.sqrt(w / target) : null;
  }
  const near = atm.filter((e) => e.dte >= 7 && e.dte <= 60).sort((a, b) => Math.abs(a.dte - target) - Math.abs(b.dte - target))[0];
  return near?.iv ?? null;
}

/** IV rank ((now - low) / (high - low)) and percentile (share of stored days below now) against the stock's own history. */
export function ivRank(now: number | null, history: readonly number[]): { rank: number | null; pct: number | null; days: number; low: number | null; high: number | null } {
  const h = history.filter((x) => Number.isFinite(x) && x > 0).slice(0, IV_RANK_MAX_DAYS);
  if (now == null || h.length < IV_RANK_MIN_DAYS) return { rank: null, pct: null, days: h.length, low: h.length ? Math.min(...h) : null, high: h.length ? Math.max(...h) : null };
  const low = Math.min(...h, now);
  const high = Math.max(...h, now);
  return { rank: high > low ? (now - low) / (high - low) : 0.5, pct: h.filter((x) => x < now).length / h.length, days: h.length, low, high };
}

/** IV at a target delta among the out-of-the-money contracts of one side, by straight-line interpolation in delta. */
function ivAtDelta(cs: readonly IvContract[], type: "C" | "P", spot: number, target: number): number | null {
  const pts = cs
    .filter((c) => c.type === type && c.ivEst != null && (type === "C" ? c.strike >= spot : c.strike <= spot))
    .map((c) => ({ d: Math.abs(deltaOf(type, spot, c.strike, yearsOf(c.dte), c.ivEst!) ?? NaN), iv: c.ivEst! }))
    .filter((p) => Number.isFinite(p.d))
    .sort((a, b) => a.d - b.d);
  if (pts.length < 2) return null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a.d <= target && b.d >= target) return b.d === a.d ? a.iv : a.iv + ((b.iv - a.iv) * (target - a.d)) / (b.d - a.d);
  }
  return null;
}

/** 25-delta skew (put IV minus call IV) of the expiry nearest 30 days with at least 7 left. Positive: puts dearer. */
export function skew25(cs: readonly IvContract[], spot: number): { expiry: string; dte: number; put: number; call: number; skew: number } | null {
  const expiries = [...new Set(cs.filter((c) => c.dte >= 7 && c.dte <= 75 && c.ivEst != null).map((c) => c.expiry))];
  const ordered = expiries.map((e) => ({ e, dte: cs.find((c) => c.expiry === e)!.dte })).sort((a, b) => Math.abs(a.dte - 30) - Math.abs(b.dte - 30));
  for (const { e, dte } of ordered.slice(0, 3)) {
    const list = cs.filter((c) => c.expiry === e);
    const put = ivAtDelta(list, "P", spot, 0.25);
    const call = ivAtDelta(list, "C", spot, 0.25);
    if (put != null && call != null) return { expiry: e, dte, put, call, skew: put - call };
  }
  return null;
}

export type GexPoint = { strike: number; gex: number };
export type Gex = {
  /** Dollar gamma per 1% move, summed under the dealer sign convention; positive = dealers long gamma (would dampen). */
  total: number;
  /** total / (spot x 1% x total open-interest contracts x 100), so stocks of any size compare; null without open interest. */
  perOi: number | null;
  byStrike: GexPoint[];
  zeroGamma: number | null;
  contracts: number;
};

/** Each contract's IV for gamma: its own, else the ATM IV of its expiry, else the nearest expiry's. */
function sigmaFor(c: IvContract, atm: readonly ExpiryIv[]): number | null {
  if (c.ivEst != null) return c.ivEst;
  const same = atm.find((e) => e.expiry === c.expiry);
  if (same) return same.iv;
  const near = [...atm].sort((a, b) => Math.abs(a.dte - c.dte) - Math.abs(b.dte - c.dte))[0];
  return near?.iv ?? null;
}

function gexAt(cs: ReadonlyArray<{ c: IvContract; s: number }>, at: number): number {
  let total = 0;
  for (const { c, s } of cs) {
    const g = gammaOf(at, c.strike, yearsOf(c.dte), s);
    if (g == null) continue;
    total += DEALER_SIGN[c.type] * g * (c.openInterest ?? 0) * 100 * at * at * 0.01;
  }
  return total;
}

/** Gamma exposure (see the header for the convention), by strike near the price, and the zero-gamma level nearest the price. */
export function gammaExposure(cs: readonly IvContract[], spot: number, atm: readonly ExpiryIv[], maxDays = 90): Gex | null {
  const used = cs
    .filter((c) => c.dte >= 0 && c.dte <= maxDays && (c.openInterest ?? 0) > 0 && Math.abs(c.strike / spot - 1) <= 0.5)
    .map((c) => ({ c, s: sigmaFor(c, atm) }))
    .filter((x): x is { c: IvContract; s: number } => x.s != null && x.s > 0);
  if (!used.length || !(spot > 0)) return null;
  const by = new Map<number, number>();
  let oi = 0;
  for (const { c, s } of used) {
    const g = gammaOf(spot, c.strike, yearsOf(c.dte), s) ?? 0;
    const v = DEALER_SIGN[c.type] * g * (c.openInterest ?? 0) * 100 * spot * spot * 0.01;
    by.set(c.strike, (by.get(c.strike) ?? 0) + v);
    oi += c.openInterest ?? 0;
  }
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  // Zero gamma: total exposure re-worked at prices 20% either side, the sign change nearest the price.
  let zero: number | null = null;
  let prev: { at: number; v: number } | null = null;
  const crossings: number[] = [];
  for (let k = -40; k <= 40; k++) {
    const at = spot * (1 + k * 0.005);
    const v = gexAt(used, at);
    if (prev && Math.sign(prev.v) !== Math.sign(v) && v !== 0) crossings.push(prev.at + ((at - prev.at) * Math.abs(prev.v)) / (Math.abs(prev.v) + Math.abs(v)));
    prev = { at, v };
  }
  if (crossings.length) zero = crossings.sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot))[0];
  const byStrike = [...by.entries()]
    .filter(([k]) => Math.abs(k / spot - 1) <= 0.2)
    .sort((a, b) => a[0] - b[0])
    .map(([strike, gex]) => ({ strike, gex }));
  return { total, perOi: oi > 0 ? total / (spot * 0.01 * oi * 100) : null, byStrike, zeroGamma: zero, contracts: used.length };
}

export type StrikeOi = [strike: number, calls: number, puts: number];

/** Open interest by strike for expiries within 60 days and strikes within 25% of the price (the day-on-day comparison base). */
export function oiByStrike(cs: readonly IvContract[], spot: number): StrikeOi[] {
  const by = new Map<number, StrikeOi>();
  for (const c of cs) {
    if (c.dte < 0 || c.dte > 60 || c.openInterest == null || Math.abs(c.strike / spot - 1) > 0.25) continue;
    const row = by.get(c.strike) ?? [c.strike, 0, 0];
    if (c.type === "C") row[1] += c.openInterest;
    else row[2] += c.openInterest;
    by.set(c.strike, row);
  }
  return [...by.values()].sort((a, b) => a[0] - b[0]);
}

/** Change in open interest by strike since an earlier read, largest moves first. */
export function oiChange(now: readonly StrikeOi[], before: readonly StrikeOi[] | null, limit = 8): Array<{ strike: number; calls: number; puts: number }> | null {
  if (!before) return null;
  const b = new Map(before.map((r) => [r[0], r]));
  const keys = new Set([...now.map((r) => r[0]), ...before.map((r) => r[0])]);
  const out: Array<{ strike: number; calls: number; puts: number }> = [];
  for (const k of keys) {
    const n = now.find((r) => r[0] === k);
    const p = b.get(k);
    const calls = (n?.[1] ?? 0) - (p?.[1] ?? 0);
    const puts = (n?.[2] ?? 0) - (p?.[2] ?? 0);
    if (calls || puts) out.push({ strike: k, calls, puts });
  }
  return out.sort((a, b) => Math.abs(b.calls) + Math.abs(b.puts) - (Math.abs(a.calls) + Math.abs(a.puts)) || a.strike - b.strike).slice(0, limit);
}

export type CardInput = { chain: { symbol: string; spot: number; contracts: FlowContract[] }; today: string; ivHistory: number[]; prevOi: StrikeOi[] | null; prevOiDay: string | null; prevSkew: number | null; earnings: { date: string; timing: string | null } | null };

export type OptionsCard = {
  v: typeof CARD_VERSION;
  symbol: string;
  spot: number;
  day: string;
  iv30: number | null;
  ivRank: ReturnType<typeof ivRank>;
  skew: ReturnType<typeof skew25>;
  /** Today's skew minus the last stored day's; null without one. */
  skewChange: number | null;
  term: { front: ExpiryIv | null; next: ExpiryIv | null; ratio: number | null; shape: "inverted" | "normal" | "flat" | "–" };
  /** The ATM straddle of the nearest expiry with at least a day left, as a share of the price. */
  moveNext: { expiry: string; dte: number; move: number } | null;
  /** The ATM straddle of the first expiry after the next earnings report, as a share of the price. */
  moveEarnings: { expiry: string; dte: number; move: number; earnings: string } | null;
  ratios: { callVolume: number; putVolume: number; pcVolume: number | null; callOi: number; putOi: number; pcOi: number | null };
  oiChange: Array<{ strike: number; calls: number; puts: number }> | null;
  oiChangeSince: string | null;
  /** Every unusual out-of-the-money call, not only those listed below; absent on cards stored before algo12. */
  unusualCalls?: number;
  unusualStrikes: Array<{ id: string; type: "C" | "P"; strike: number; expiry: string; volume: number; openInterest: number; volOi: number | null }>;
  maxPain: { expiry: string; strike: number } | null;
  expiryShare: Array<{ expiry: string; dte: number; share: number }>;
  gex: Gex | null;
  /** Contracts with our own IV estimate, out of the chain's contracts. */
  ivCount: number;
  contracts: number;
  oiByStrike: StrikeOi[];
};

// sig9 (2026-12-25): the put/call by open interest counts a contract whose open interest Nasdaq prints as "--" as 0,
// unlike the live chain's 80% rule (options-chain.ts OI_MIN_SHARE, Alpaca's snapshots). Kept: on the saved SOFI chain
// 193 of 945 contracts print "--", 171 of them with a quote and 13 traded that day (new strikes hold no open interest
// at the prior close), so "--" reads as none open; the 80% rule would blank the card on SOFI (79.6% carry a figure).
const round = (x: number | null, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/** Every reading of the card from one chain read. */
export function buildCard(input: CardInput): OptionsCard {
  const { chain, today } = input;
  const spot = chain.spot;
  const cs = withIv(chain.contracts, spot, today);
  const atm = atmByExpiry(cs, spot);
  const iv = iv30(atm);
  const sk = skew25(cs, spot);
  const front = atm.find((e) => e.dte >= 1) ?? null;
  const next = front ? (atm.find((e) => e.dte >= front.dte + 20) ?? null) : null;
  const ratio = front && next ? front.iv / next.iv : null;
  const nextMove = atm.find((e) => e.dte >= 1 && e.straddle != null) ?? null;
  const earningsAt = input.earnings && input.earnings.date >= today ? input.earnings : null;
  const afterEarnings = earningsAt ? (atm.find((e) => e.straddle != null && (e.expiry > earningsAt.date || (e.expiry === earningsAt.date && !/after/i.test(earningsAt.timing ?? "")))) ?? null) : null;
  let callVolume = 0;
  let putVolume = 0;
  let callOi = 0;
  let putOi = 0;
  const byExpiry = new Map<string, { dte: number; oi: number }>();
  for (const c of cs) {
    if (c.dte < 0) continue;
    if (c.type === "C") {
      callVolume += c.volume;
      callOi += c.openInterest ?? 0;
    } else {
      putVolume += c.volume;
      putOi += c.openInterest ?? 0;
    }
    const e = byExpiry.get(c.expiry) ?? { dte: c.dte, oi: 0 };
    e.oi += c.openInterest ?? 0;
    byExpiry.set(c.expiry, e);
  }
  const totalOi = callOi + putOi;
  const nearest = [...byExpiry.entries()].filter(([, e]) => e.dte >= 1).sort((a, b) => a[1].dte - b[1].dte)[0]?.[0] ?? null;
  const mp = nearest ? maxPain(cs.filter((c) => c.expiry === nearest)) : null;
  const strikesNow = oiByStrike(cs, spot);
  return {
    v: CARD_VERSION,
    symbol: chain.symbol,
    spot,
    day: today,
    iv30: round(iv),
    ivRank: ivRank(iv, input.ivHistory),
    skew: sk ? { ...sk, put: round(sk.put)!, call: round(sk.call)!, skew: round(sk.skew)! } : null,
    skewChange: sk && input.prevSkew != null ? round(sk.skew - input.prevSkew) : null,
    term: { front, next, ratio: round(ratio, 3), shape: ratio == null ? "–" : ratio > 1.05 ? "inverted" : ratio < 0.95 ? "normal" : "flat" },
    moveNext: nextMove && spot > 0 ? { expiry: nextMove.expiry, dte: nextMove.dte, move: round(nextMove.straddle! / spot)! } : null,
    moveEarnings: afterEarnings && earningsAt && spot > 0 ? { expiry: afterEarnings.expiry, dte: afterEarnings.dte, move: round(afterEarnings.straddle! / spot)!, earnings: earningsAt.date } : null,
    ratios: { callVolume, putVolume, pcVolume: callVolume > 0 ? round(putVolume / callVolume, 3) : null, callOi, putOi, pcOi: callOi > 0 ? round(putOi / callOi, 3) : null },
    oiChange: oiChange(strikesNow, input.prevOi),
    oiChangeSince: input.prevOi ? input.prevOiDay : null,
    unusualStrikes: cs
      .filter((c) => c.dte >= 0 && isUnusualStrike(c.volume, c.openInterest))
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 10)
      .map((c) => ({ id: c.id, type: c.type, strike: c.strike, expiry: c.expiry, volume: c.volume, openInterest: c.openInterest!, volOi: c.openInterest! > 0 ? round(c.volume / c.openInterest!, 2) : null })),
    unusualCalls: cs.filter((c) => c.type === "C" && c.strike > spot && c.dte >= 0 && isUnusualStrike(c.volume, c.openInterest)).length,
    maxPain: nearest && mp != null ? { expiry: nearest, strike: mp } : null,
    expiryShare: totalOi > 0 ? [...byExpiry.entries()].map(([expiry, e]) => ({ expiry, dte: e.dte, share: round(e.oi / totalOi, 3)! })).sort((a, b) => b.share - a.share).slice(0, 4) : [],
    gex: (() => {
      const g = gammaExposure(cs, spot, atm);
      return g ? { ...g, total: Math.round(g.total), perOi: round(g.perOi), zeroGamma: round(g.zeroGamma, 2), byStrike: g.byStrike.map((p) => ({ strike: p.strike, gex: Math.round(p.gex) })) } : null;
    })(),
    ivCount: cs.filter((c) => c.ivEst != null).length,
    contracts: cs.length,
    oiByStrike: strikesNow,
  };
}

/** The compact daily reading stored for the forward tests (estimates kind "options-card-day"). */
export type CardDay = { iv: number | null; ivr: number | null; ivp: number | null; sk: number | null; skc: number | null; pcv: number | null; pcoi: number | null; ucs: number; gex: number | null; gexOi: number | null; zg: number | null; em: number | null; spot: number };

export function cardDay(c: OptionsCard): CardDay {
  return {
    iv: c.iv30,
    ivr: c.ivRank.rank == null ? null : Math.round(c.ivRank.rank * 1000) / 1000,
    ivp: c.ivRank.pct == null ? null : Math.round(c.ivRank.pct * 1000) / 1000,
    sk: c.skew?.skew ?? null,
    skc: c.skewChange,
    pcv: c.ratios.pcVolume,
    pcoi: c.ratios.pcOi,
    // Unusual OTM CALL strikes only (test b).
    // algo12: counted over every contract, as the entry says; the card's own list stops at ten by volume.
    ucs: c.unusualCalls ?? c.unusualStrikes.filter((u) => u.type === "C" && u.strike > c.spot).length,
    gex: c.gex ? c.gex.total : null,
    gexOi: c.gex?.perOi ?? null,
    zg: c.gex?.zeroGamma ?? null,
    em: c.moveNext?.move ?? null,
    spot: c.spot,
  };
}

/**
 * The card's "change in open interest by strike" line, in words. Without a stored earlier day it says so and names
 * the first day read ("needs a second day's read; first read Dec 8"), never "since –".
 */
export function oiChangeLine(c: Pick<OptionsCard, "oiChange" | "oiChangeSince" | "day">, dayText: (iso: string) => string, item: (o: { strike: number; calls: number; puts: number }) => string): string {
  if (!c.oiChange || !c.oiChangeSince) return `Change in open interest by strike: needs a second day's read; first read ${dayText(c.day)}.`;
  return `Change by strike since ${dayText(c.oiChangeSince)}: ${c.oiChange.length ? c.oiChange.map(item).join("; ") : "no change"}`;
}
