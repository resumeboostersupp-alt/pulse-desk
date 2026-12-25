// The Options tab's chain explorer (options round 3, 2026-12-07 late: "Let's also upgrade our options tab"). Pure: no
// network, no database. The chain is the one the options flow step's Nasdaq reader got (options-flow.server.ts; this
// file never reads anything), kept compact in kv "options-explorer:<SYM>" by options-explorer.server.ts.
//
// What is computed here, for one stock:
//   ladder        calls and puts side by side per strike for one expiry: bid, ask, last, volume, open interest and OUR
//                 implied volatility (from the quoted mid with early exercise priced in: a 200-step Cox-Ross-Rubinstein
//                 tree for US stock options, which are American; European Black-Scholes for cash-settled index options
//                 such as SPX; american-option.ts), delta and gamma (Black-Scholes at that IV), no dividend yield (the
//                 site holds none), the rate from the New York Fed's SOFR when the site holds it, else 4% and the page
//                 says so. Nasdaq's chain carries no IV or greeks.
//   unusual       a strike is marked when its volume is more than 500 contracts and more than 3x its open interest
//                 (the options card's rule, options-card.ts isUnusualStrike) or when it is one of the stock's ranked unusual prints today.
//   max pain      per expiry (options-flow.ts maxPain).
//   expected move the straddle (call mid + put mid) priced AT the spot: interpolated between the two strikes either side
//                 of the price, else the nearest strike's straddle less the in-the-money leg's exercise value |S - K|
//                 (options-chain.ts spotStraddle), as a band around the price.
//   term / smile  ATM IV by expiry; IV by strike for one expiry (out-of-the-money puts below the price, calls above).
//   OI by strike  calls and puts per strike for one expiry.
//   earnings      the straddle to the first expiry on or after the next report against the stock's own past report
//                 moves (stored history). Context only: untested.
//   after         "what happened after" for an unusual print: the stock's raw close-to-close move 1, 5 and 20 sessions
//                 after the print day. Raw outcome only; the registered tests decide what (if anything) it means.
// Display only: nothing here feeds a pick, a score or a registered test.
import { daysBetween, maxPain, midOf, type FlowContract } from "./options-flow.ts";
import { impliedVolStyled, optionPrice, type ExerciseStyle } from "./american-option.ts";
import { spotStraddle } from "./options-chain.ts";
import type { Filters, UnusualRow } from "./options-unusual.ts";
import { isUnusualStrike } from "./options-card.ts";

export const EXPLORER_VERSION = "explorer-v1";
export const FALLBACK_RATE = 0.04;
export const UNTESTED_CONTEXT = "Untested — shown as context, not used in any score.";
/** Strikes kept in the compact store: within this share of the price. */
export const STORE_BAND = 0.5;
/** Strikes shown each side of the at-the-money strike before "show all". */
export const NEAR_STRIKES = 12;

// ------------------------------------------------------------------ the compact chain

/** [expiry index, 0 call / 1 put, strike, bid, ask, last, volume, open interest] */
export type Packed = [number, 0 | 1, number, number | null, number | null, number | null, number, number | null];
export type PackedChain = {
  v: 1;
  symbol: string;
  spot: number;
  /** The date Nasdaq's "LAST TRADE" figure is as of. */
  lastTradeOn: string | null;
  /** When the chain was read (ISO). */
  readAt: string;
  /** Which read: the collector's ("session", "snapshot", …) or a page's on-demand read ("page", "explorer"). */
  kind: string;
  expiries: string[];
  c: Packed[];
  /** Strike rows the reply held and the total it said it had (a long chain may be cut at the reader's page limit). */
  rowsRead: number;
  totalRecord: number | null;
};

/** Packs a chain for the store: strikes within STORE_BAND of the price, expiries from `today` on. */
export function packChain(chain: { symbol: string; spot: number; lastTradeOn: string | null; contracts: readonly FlowContract[]; rowsRead?: number; totalRecord?: number | null }, readAt: string, kind: string, today: string): PackedChain {
  const keep = chain.contracts.filter((c) => c.expiry >= today && chain.spot > 0 && Math.abs(c.strike / chain.spot - 1) <= STORE_BAND);
  const expiries = [...new Set(keep.map((c) => c.expiry))].sort();
  const idx = new Map(expiries.map((e, i) => [e, i]));
  return {
    v: 1,
    symbol: chain.symbol,
    spot: chain.spot,
    lastTradeOn: chain.lastTradeOn,
    readAt,
    kind,
    expiries,
    c: keep.map((c) => [idx.get(c.expiry)!, c.type === "C" ? 0 : 1, c.strike, c.bid, c.ask, c.last, c.volume, c.openInterest]),
    rowsRead: chain.rowsRead ?? keep.length,
    totalRecord: chain.totalRecord ?? null,
  };
}

export function unpack(p: PackedChain): FlowContract[] {
  return p.c.map(([e, t, strike, bid, ask, last, volume, oi]) => {
    const expiry = p.expiries[e];
    const type = t === 0 ? "C" : "P";
    return { id: `${p.symbol}${expiry}${type}${strike}`, expiry, type, strike, bid, ask, last, volume, openInterest: oi, iv: null, change: null } as FlowContract;
  });
}

// ------------------------------------------------------------------ Black-Scholes with a given rate

const SQRT2PI = Math.sqrt(2 * Math.PI);
const pdf = (x: number) => Math.exp(-0.5 * x * x) / SQRT2PI;
function cdf(x: number): number {
  const s = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return 0.5 * (1 + s * y);
}
export function greeks(type: "C" | "P", spot: number, strike: number, days: number, vol: number, rate: number): { delta: number; gamma: number } | null {
  if (!(spot > 0 && strike > 0 && days >= 1 && vol > 0)) return null;
  const years = days / 365;
  const sq = vol * Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + (rate + (vol * vol) / 2) * years) / sq;
  return { delta: type === "C" ? cdf(d1) : cdf(d1) - 1, gamma: pdf(d1) / (spot * sq) };
}
/** Our price at a volatility under the exercise style (the inverse of the ladder's IV; for tests). */
export const priceAt = (type: "C" | "P", spot: number, strike: number, days: number, vol: number, rate: number, style: ExerciseStyle = "american") => optionPrice(type, spot, strike, days / 365, vol, rate, 0, style);

// ------------------------------------------------------------------ the ladder

export type Leg = { bid: number | null; ask: number | null; last: number | null; volume: number; oi: number | null; iv: number | null; delta: number | null; gamma: number | null; unusual: "rule" | "print" | null };
export type Rung = { strike: number; call: Leg | null; put: Leg | null };

export type LadderInput = { contracts: readonly FlowContract[]; expiry: string; spot: number; today: string; rate: number; printIds?: ReadonlySet<string>; style?: ExerciseStyle };

/** The id an unusual print row carries for a contract, as the ladder matches it: side, expiry, strike. */
export const legKey = (type: "C" | "P", expiry: string, strike: number) => `${type}|${expiry}|${strike}`;
export const printKeys = (rows: ReadonlyArray<Pick<UnusualRow, "type" | "expiry" | "strike">>) => new Set(rows.map((r) => legKey(r.type, r.expiry, r.strike)));

function legOf(c: FlowContract, spot: number, days: number, rate: number, prints: ReadonlySet<string> | undefined, style: ExerciseStyle): Leg {
  const m = midOf(c);
  const iv = m != null && m > 0 && days >= 1 ? impliedVolStyled(c.type, m, spot, c.strike, days, rate, 0, style) : null;
  const g = iv != null ? greeks(c.type, spot, c.strike, days, iv, rate) : null;
  const rule = isUnusualStrike(c.volume, c.openInterest);
  const print = prints?.has(legKey(c.type, c.expiry, c.strike)) ?? false;
  return { bid: c.bid, ask: c.ask, last: c.last, volume: c.volume, oi: c.openInterest, iv, delta: g?.delta ?? null, gamma: g?.gamma ?? null, unusual: print ? "print" : rule ? "rule" : null };
}

export function ladderOf(p: LadderInput): Rung[] {
  const days = daysBetween(p.today, p.expiry);
  const by = new Map<number, Rung>();
  for (const c of p.contracts) {
    if (c.expiry !== p.expiry) continue;
    const r = by.get(c.strike) ?? { strike: c.strike, call: null, put: null };
    if (c.type === "C") r.call = legOf(c, p.spot, days, p.rate, p.printIds, p.style ?? "american");
    else r.put = legOf(c, p.spot, days, p.rate, p.printIds, p.style ?? "american");
    by.set(c.strike, r);
  }
  return [...by.values()].sort((a, b) => a.strike - b.strike);
}

/** Index of the rung nearest the price (ties to the lower strike); -1 when empty. */
export function atmIndex(rungs: readonly Rung[], spot: number): number {
  let best = -1;
  for (let i = 0; i < rungs.length; i++) if (best < 0 || Math.abs(rungs[i].strike - spot) < Math.abs(rungs[best].strike - spot)) best = i;
  return best;
}

// ------------------------------------------------------------------ per expiry

export type ExpiryStat = {
  expiry: string;
  dte: number;
  contracts: number;
  callVolume: number;
  putVolume: number;
  /** Open interest by side, a contract Nasdaq prints as "--" counted as none open (0), as the options card counts it; null only for an expiry with no contracts. */
  callOi: number | null;
  putOi: number | null;
  /** Share of the expiry's contracts with open interest read. */
  oiCoverage: number;
  atmStrike: number | null;
  /** Mean of the ATM call's and put's IV (either alone when one is missing). */
  atmIv: number | null;
  /**
   * The straddle (call mid + put mid) priced at the spot, dollars: interpolated between the strikes either side of the
   * price, else the nearest strike's straddle less |spot - strike| (options-chain.ts spotStraddle). Null without
   * two-sided quotes on both legs.
   */
  straddle: number | null;
  /** The nearest strike's raw straddle (call mid + put mid), before the adjustment to the spot. */
  straddleAtStrike: number | null;
  straddleMethod: "at the strike" | "interpolated" | "less exercise value" | null;
  maxPain: number | null;
};

export function expiryStats(contracts: readonly FlowContract[], spot: number, today: string, rate: number, style: ExerciseStyle = "american"): ExpiryStat[] {
  const by = new Map<string, FlowContract[]>();
  for (const c of contracts) by.set(c.expiry, [...(by.get(c.expiry) ?? []), c]);
  const out: ExpiryStat[] = [];
  for (const [expiry, list] of [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const dte = daysBetween(today, expiry);
    if (dte < 0) continue;
    const strikes = [...new Set(list.map((c) => c.strike))].sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot) || a - b);
    let atmStrike: number | null = null;
    let iv: number | null = null;
    let straddleAtStrike: number | null = null;
    for (const k of strikes.slice(0, 3)) {
      const call = list.find((c) => c.strike === k && c.type === "C");
      const put = list.find((c) => c.strike === k && c.type === "P");
      const cm = call ? midOf(call) : null;
      const pm = put ? midOf(put) : null;
      if (cm == null && pm == null) continue;
      atmStrike = k;
      const ivs = [cm != null && cm > 0 && dte >= 1 ? impliedVolStyled("C", cm, spot, k, dte, rate, 0, style) : null, pm != null && pm > 0 && dte >= 1 ? impliedVolStyled("P", pm, spot, k, dte, rate, 0, style) : null].filter((x): x is number => x != null);
      iv = ivs.length ? ivs.reduce((a, b) => a + b, 0) / ivs.length : null;
      straddleAtStrike = cm != null && pm != null ? cm + pm : null;
      break;
    }
    // The straddle at the spot, not at the nearest strike: off the strike the in-the-money leg carries |S - K| of
    // exercise value that is not an expected move.
    const points = strikes.map((k) => {
      const call = list.find((c) => c.strike === k && c.type === "C");
      const put = list.find((c) => c.strike === k && c.type === "P");
      const cm = call ? midOf(call) : null;
      const pm = put ? midOf(put) : null;
      return { strike: k, straddle: cm != null && pm != null ? cm + pm : null };
    });
    const atSpot = spotStraddle(points, spot);
    const sum = (t: "C" | "P", f: (c: FlowContract) => number) => list.filter((c) => c.type === t).reduce((a, c) => a + f(c), 0);
    // sig10 (brief item 3): this chain is always Nasdaq's, where a contract with no open-interest figure prints "--"
    // and reads as none open (sig9 on the saved SOFI chain: 193 of 945 "--", 171 of them quoted, 13 traded that day; new
    // strikes hold no open interest at the prior close). So it counts as 0, as the options card's put/call by open
    // interest does (options-card.ts). Before, the 80% rule of Alpaca's snapshots (options-chain.ts OI_MIN_SHARE)
    // blanked the ratio on a chain like SOFI's (79.6% carry a figure). oiCoverage still says how many carry one.
    const oiCoverage = list.length ? list.filter((c) => c.openInterest != null).length / list.length : 0;
    const oiOk = list.length > 0;
    out.push({ expiry, dte, contracts: list.length, callVolume: sum("C", (c) => c.volume), putVolume: sum("P", (c) => c.volume), callOi: oiOk ? sum("C", (c) => c.openInterest ?? 0) : null, putOi: oiOk ? sum("P", (c) => c.openInterest ?? 0) : null, oiCoverage, atmStrike, atmIv: iv, straddle: atSpot?.dollars ?? null, straddleAtStrike, straddleMethod: atSpot?.method ?? null, maxPain: maxPain(list) });
  }
  return out;
}

/** The expected-move band to one expiry: price ± straddle. */
export function moveBand(stat: Pick<ExpiryStat, "straddle">, spot: number): { low: number; high: number; fraction: number } | null {
  if (stat.straddle == null || !(stat.straddle > 0) || !(spot > 0)) return null;
  return { low: spot - stat.straddle, high: spot + stat.straddle, fraction: stat.straddle / spot };
}

/** IV by strike for one expiry: out-of-the-money puts below the price, out-of-the-money calls above it. */
export function smileOf(rungs: readonly Rung[], spot: number): Array<{ strike: number; iv: number; side: "put" | "call" }> {
  const out: Array<{ strike: number; iv: number; side: "put" | "call" }> = [];
  for (const r of rungs) {
    const leg = r.strike < spot ? r.put : r.call;
    if (leg?.iv != null) out.push({ strike: r.strike, iv: leg.iv, side: r.strike < spot ? "put" : "call" });
  }
  return out;
}

/** Calls and puts open interest per strike for one expiry, strikes within `band` of the price. */
export function oiBars(rungs: readonly Rung[], spot: number, band = 0.25): Array<{ strike: number; calls: number; puts: number }> {
  return rungs.filter((r) => spot > 0 && Math.abs(r.strike / spot - 1) <= band).map((r) => ({ strike: r.strike, calls: r.call?.oi ?? 0, puts: r.put?.oi ?? 0 })).filter((r) => r.calls + r.puts > 0);
}

// ------------------------------------------------------------------ earnings: implied against the stock's own past

export type EarningsContext = {
  report: { date: string; timing: string | null } | null;
  /** The straddle to the first expiry on or after the report, as a share of the price. */
  implied: { expiry: string; move: number; days: number } | null;
  /** The stock's own past report moves (|close after / close before - 1| as log moves), oldest first. */
  past: number[];
  median: number | null;
  mean: number | null;
  /** How many past moves were larger than the implied move. */
  above: number | null;
};

const medianOf = (xs: readonly number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function earningsContext(stats: readonly ExpiryStat[], spot: number, report: { date: string; timing: string | null } | null, past: readonly number[]): EarningsContext {
  let implied: EarningsContext["implied"] = null;
  if (report) {
    // A report after the close on an expiry day moves the stock after that expiry: the next expiry is needed.
    const after = (e: string) => e > report.date || (e === report.date && report.timing !== "after the close");
    const st = stats.find((s) => after(s.expiry) && s.straddle != null);
    if (st && spot > 0) implied = { expiry: st.expiry, move: st.straddle! / spot, days: st.dte };
  }
  const p = past.filter((x) => Number.isFinite(x) && x >= 0);
  return {
    report,
    implied,
    past: p,
    median: medianOf(p),
    mean: p.length ? p.reduce((a, b) => a + b, 0) / p.length : null,
    above: implied && p.length ? p.filter((x) => x > Math.log(1 + implied!.move)).length : null,
  };
}

// ------------------------------------------------------------------ histories

export type PcPoint = { day: string; calls: number; puts: number; ratio: number | null };
export const pcPoint = (day: string, calls: number, puts: number): PcPoint => ({ day, calls, puts, ratio: calls > 0 ? puts / calls : null });

// ------------------------------------------------------------------ "what happened after" a print

export const AFTER_SESSIONS = [1, 5, 20] as const;
export type After = Record<(typeof AFTER_SESSIONS)[number], number | null>;

/**
 * The stock's raw move N sessions after the print day: close N sessions later / close of the print day - 1. `closes` is
 * the stock's stored closes, oldest first, [day, close]. Null when the print day's close or the later one is missing.
 */
export function afterOf(closes: ReadonlyArray<readonly [string, number]>, printDay: string): After {
  const i = closes.findIndex(([d]) => d === printDay);
  const out = { 1: null, 5: null, 20: null } as After;
  if (i < 0 || !(closes[i][1] > 0)) return out;
  for (const n of AFTER_SESSIONS) {
    const later = closes[i + n];
    if (later && later[1] > 0) out[n] = later[1] / closes[i][1] - 1;
  }
  return out;
}

// ------------------------------------------------------------------ sticky filters

export type FeedPrefs = Filters & { sort?: "time" | "score"; symbol?: string | null };

const BOOL_KEYS = ["otmOnly", "opening", "boughtOnly", "under10", "beforeEarnings"] as const;

/** Filters to a short query string ("uf=" value), so a view can be linked and kept. */
export function encodePrefs(p: FeedPrefs): string {
  const parts: string[] = [];
  if (p.type && p.type !== "both") parts.push(`t:${p.type}`);
  if (p.minPremium) parts.push(`p:${p.minPremium}`);
  if (p.maxDte != null) parts.push(`d:${p.maxDte}`);
  if (p.sector) parts.push(`s:${encodeURIComponent(p.sector)}`);
  if (p.sort && p.sort !== "time") parts.push(`o:${p.sort}`);
  if (p.symbol) parts.push(`n:${p.symbol}`);
  for (const k of BOOL_KEYS) if (p[k]) parts.push(k);
  return parts.join(",");
}

export function decodePrefs(s: string | null | undefined): FeedPrefs {
  const out: FeedPrefs = { type: "both", minPremium: 0, maxDte: null };
  for (const part of String(s ?? "").split(",").filter(Boolean)) {
    const [k, v] = [part.slice(0, part.indexOf(":") < 0 ? part.length : part.indexOf(":")), part.includes(":") ? part.slice(part.indexOf(":") + 1) : ""];
    if (k === "t" && (v === "C" || v === "P")) out.type = v;
    else if (k === "p" && Number(v) >= 0 && Number.isFinite(Number(v))) out.minPremium = Number(v);
    else if (k === "d" && Number(v) >= 0 && Number.isFinite(Number(v))) out.maxDte = Number(v);
    else if (k === "s" && v) out.sector = decodeURIComponent(v).slice(0, 60);
    else if (k === "o" && v === "score") out.sort = "score";
    else if (k === "n" && /^[A-Z]{1,5}(\.[A-Z])?$/.test(v)) out.symbol = v;
    else if ((BOOL_KEYS as readonly string[]).includes(k)) (out as Record<string, unknown>)[k] = true;
  }
  return out;
}

/** The share of the rank score each part carries (part x weight), largest first: the "why unusual" breakdown. */
export function whyParts(r: Pick<UnusualRow, "parts">, weights: Record<keyof UnusualRow["parts"], number>): Array<{ part: keyof UnusualRow["parts"]; value: number; weight: number; points: number }> {
  return (Object.keys(r.parts) as Array<keyof UnusualRow["parts"]>).map((k) => ({ part: k, value: r.parts[k], weight: weights[k], points: Math.round(r.parts[k] * weights[k] * 1000) / 10 })).sort((a, b) => b.points - a.points);
}
