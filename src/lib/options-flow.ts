// Options flow: contract-level option chains and the "big and unusual calls" detector (owner 2026-12-06: "We need to
// make our options data really robust and identify any big or unusual calls"). Pure: no network, no database. The
// reader is src/lib/options-flow.server.ts; tests are src/lib/options-flow.test.ts on saved real replies.
//
// SOURCE. Nasdaq's option chain, keyless, the host the site's other Nasdaq readers already use:
//   https://api.nasdaq.com/api/quote/{SYMBOL}/option-chain?assetclass=stocks&limit=1000&offset=0&fromdate=all
//     &todate=undefined&excode=oprac&callput=callput&money=all&type=all
// Read 2026-12-06 for SOFI (a Saturday, so Friday's volumes): HTTP 200 JSON, totalRecord 491, 491 rows over 18
// expiries in ONE page. Without fromdate=all the reply holds only the first month (totalRecord 155, 60 rows at the
// default limit). Shape: data.lastTrade "LAST TRADE: $12.925 (AS OF DEC 4, 2026)"; data.table.rows[] holding a
// heading row per expiry ({ expirygroup: "December 11, 2026", everything else null }) and then one row per strike:
//   expiryDate "Dec 11" (NO YEAR), strike "5.00", c_Last c_Change c_Bid c_Ask c_Volume c_Openinterest, the same with
//   p_, and drillDownURL ".../call-put-options/sofi--261211c00005000" (an OCC-style id: 2026-12-11, call, 5.000).
// "--" means no figure. The year, the expiry and the strike are taken from the drillDownURL and checked against the
// row's own "Dec 11" and strike; a row where they disagree is dropped and counted, never guessed.
//
// HONESTY. There is no trade tape: volume is the day's total, not who traded. The side guess is "bought-side likely"
// only when the last trade printed at or above the ask, otherwise "unknown". The premium is ESTIMATED as volume x mid
// x 100 (mid = halfway between bid and ask when both are quoted, else the last price), not traded value. Every flag is
// "Untested — shown as context, not used in any score" until 2026-12-07-big-calls-forward is judged.
import { closeMinuteOf, isSession, lastClosedSession, newYorkNow, nextSession, previousSession } from "./nyse-calendar.ts";
import { rng, type Chain, type ChainContract } from "./options-activity.ts";
import { companyCatalysts, KIND_WORD, type CatalystKind, type CompanyRecord } from "./catalysts.ts";

export const FLOW_VERSION = "flow-v1";
export const FLOW_REGISTER_ID = "2026-12-07-big-calls-forward";
/** The first session the forward test writes. */
export const FLOW_FIRST_DAY = "2026-12-07";
export const UNTESTED = "Untested — shown as context, not used in any score.";
export const NASDAQ_HOST = "api.nasdaq.com";

/** The thresholds, in one place (the register entry quotes them). */
export const FLOW_RULE = {
  /** (a) volume at least this many times open interest... */
  volOi: 3,
  /** ...with at least this volume. */
  volOiMinVolume: 500,
  /** (b) estimated premium at or above this ($). */
  premium: 250_000,
  /** ...and "whale" at or above this. */
  whale: 1_000_000,
  /** (c) short-dated: at most this many calendar days to expiry... */
  shortDays: 14,
  /** ...volume at least this many times the mean of the nearest other strikes of the same expiry and side... */
  burstMultiple: 5,
  /** ...that many neighbours at most... */
  burstNeighbours: 6,
  /** ...with at least this volume. */
  burstMinVolume: 250,
  /** Underlying: call volume at least this many times put volume, on an OCC-unusual day. */
  callPut: 3,
  /** Next-day open interest rise at least this share of the flagged volume: "opened (confirmed next day)". */
  confirmShare: 0.5,
  /** Rate used for the implied-volatility estimate (no dividends). */
  rate: 0.04,
} as const;

/** The forward test's numbers (register entry 2026-12-07-big-calls-forward). */
export const FLOW_TEST = {
  baseSample: 300,
  seed: 20261207,
  horizon: 20,
  shortHorizon: 5,
  nwLags: 20,
  bar: 2,
  minEvents: 150,
  decideAt: 250,
  endDate: "2027-12-31",
  placeboDraws: 200,
  placeboMaxPass: 0.1,
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Parsing the Nasdaq chain.
// ---------------------------------------------------------------------------------------------------------------

export type FlowContract = ChainContract & { last: number | null; change: number | null };
export type NasdaqChain = Omit<Chain, "contracts"> & {
  contracts: FlowContract[];
  /** The date the "LAST TRADE" figure is as of (YYYY-MM-DD), null when not stated. */
  lastTradeOn: string | null;
  totalRecord: number | null;
  /** Data rows read (heading rows excluded), and rows dropped because the id and the row disagreed or did not parse. */
  rowsRead: number;
  dropped: number;
};

/** The chain URL for one symbol. `offset` pages when the reply's totalRecord exceeds the rows returned. */
export function nasdaqChainUrl(symbol: string, offset = 0, limit = 1000): string {
  const s = encodeURIComponent(symbol.trim().toUpperCase().replace(/-/g, "."));
  return `https://${NASDAQ_HOST}/api/quote/${s}/option-chain?assetclass=stocks&limit=${limit}&offset=${offset}&fromdate=all&todate=undefined&excode=oprac&callput=callput&money=all&type=all`;
}

/** A Nasdaq figure: "1,340" -> 1340, "--" / "" / "N/A" -> null. */
export function nasdaqNum(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.replace(/[$,%\s]/g, "");
  if (!t || /^-+$/.test(t) || /^n\/?a$/i.test(t)) return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** "LAST TRADE: $12.925 (AS OF DEC 4, 2026)" -> { spot: 12.925, on: "2026-12-04" }. */
export function parseLastTrade(s: unknown): { spot: number | null; on: string | null } {
  if (typeof s !== "string") return { spot: null, on: null };
  const p = /\$\s*([\d,]+(?:\.\d+)?)/.exec(s);
  const spot = p ? nasdaqNum(p[1]) : null;
  const d = /AS OF\s+([A-Z]{3})[A-Z]*\.?\s+(\d{1,2}),\s*(\d{4})/i.exec(s);
  const m = d ? MONTHS.indexOf(d[1].toUpperCase()) : -1;
  const on = d && m >= 0 ? `${d[3]}-${String(m + 1).padStart(2, "0")}-${d[2].padStart(2, "0")}` : null;
  return { spot: spot != null && spot > 0 ? spot : null, on };
}

/** ".../call-put-options/sofi--261211c00005000" -> root, expiry, side, strike. The year comes from here. */
export function parseDrillDown(url: unknown): { root: string; expiry: string; type: "C" | "P"; strike: number } | null {
  if (typeof url !== "string") return null;
  const last = url.split("/").filter(Boolean).pop() ?? "";
  const m = /^([a-z0-9.^]+?)-*(\d{2})(\d{2})(\d{2})([cp])(\d{8})$/i.exec(last);
  if (!m) return null;
  const month = Number(m[3]);
  const day = Number(m[4]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const strike = Number(m[6]) / 1000;
  if (!(strike > 0)) return null;
  return { root: m[1].toUpperCase(), expiry: `20${m[2]}-${m[3]}-${m[4]}`, type: m[5].toUpperCase() as "C" | "P", strike };
}

/** Whether the row's own "Dec 11" agrees with an expiry date. */
function sameMonthDay(label: unknown, expiry: string): boolean {
  if (typeof label !== "string") return true; // no label to disagree with
  const m = /^([A-Za-z]{3})\s+(\d{1,2})$/.exec(label.trim());
  if (!m) return false;
  const month = MONTHS.indexOf(m[1].toUpperCase()) + 1;
  return month === Number(expiry.slice(5, 7)) && Number(m[2]) === Number(expiry.slice(8, 10));
}

type Row = Record<string, unknown>;

/**
 * One reply (or several pages concatenated by the reader) -> the chain. Null when the reply is not the known shape, no
 * spot price is stated, or no contract reads. Contracts are deduplicated by id (side, expiry, strike).
 */
export function parseNasdaqChain(json: unknown, symbol: string): NasdaqChain | null {
  if (!json || typeof json !== "object") return null;
  const data = (json as { data?: unknown }).data as { lastTrade?: unknown; totalRecord?: unknown; table?: { rows?: unknown } } | null | undefined;
  if (!data || typeof data !== "object" || !data.table || !Array.isArray(data.table.rows)) return null;
  const { spot, on } = parseLastTrade(data.lastTrade);
  if (spot == null) return null;
  const byId = new Map<string, FlowContract>();
  let rowsRead = 0;
  let dropped = 0;
  for (const raw of data.table.rows as unknown[]) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Row;
    if (r.strike == null && r.drillDownURL == null) continue; // an expiry heading row
    rowsRead++;
    const id = parseDrillDown(r.drillDownURL);
    const strike = nasdaqNum(r.strike);
    if (!id || strike == null || Math.abs(strike - id.strike) > 1e-6 || !sameMonthDay(r.expiryDate, id.expiry)) {
      dropped++;
      continue;
    }
    for (const side of ["c", "p"] as const) {
      const type = side === "c" ? "C" : "P";
      const volume = nasdaqNum(r[`${side}_Volume`]);
      const oi = nasdaqNum(r[`${side}_Openinterest`]);
      const bid = nasdaqNum(r[`${side}_Bid`]);
      const ask = nasdaqNum(r[`${side}_Ask`]);
      const last = nasdaqNum(r[`${side}_Last`]);
      // A side with nothing at all (no quote, no trade, no open interest) is not listed.
      if (volume == null && oi == null && bid == null && ask == null && last == null) continue;
      const key = `${type}${id.expiry}${id.strike}`;
      const occ = `${id.root}${id.expiry.slice(2).replace(/-/g, "")}${type}${String(Math.round(id.strike * 1000)).padStart(8, "0")}`;
      byId.set(key, {
        id: occ,
        expiry: id.expiry,
        type,
        strike: id.strike,
        volume: volume != null && volume >= 0 ? volume : 0,
        openInterest: oi != null && oi >= 0 ? oi : null,
        iv: null,
        bid: bid != null && bid >= 0 ? bid : null,
        ask: ask != null && ask >= 0 ? ask : null,
        last: last != null && last >= 0 ? last : null,
        change: nasdaqNum(r[`${side}_Change`]),
      });
    }
  }
  const contracts = [...byId.values()].sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : a.strike - b.strike || (a.type < b.type ? -1 : 1)));
  if (!contracts.length) return null;
  const total = nasdaqNum(data.totalRecord);
  return { symbol: symbol.toUpperCase(), spot, asOf: on, lastTradeOn: on, totalRecord: total, rowsRead, dropped, contracts };
}

/** The rows of a reply, for a reader that pages: { rows, total }. */
export function replyRows(json: unknown): { rows: unknown[]; total: number | null } | null {
  const data = (json as { data?: { totalRecord?: unknown; table?: { rows?: unknown } } } | null)?.data;
  if (!data || !data.table || !Array.isArray(data.table.rows)) return null;
  return { rows: data.table.rows, total: nasdaqNum(data.totalRecord) };
}

// ---------------------------------------------------------------------------------------------------------------
// Per contract.
// ---------------------------------------------------------------------------------------------------------------

export type Side = "bought-side likely" | "unknown";

export type ContractRead = {
  id: string;
  type: "C" | "P";
  expiry: string;
  strike: number;
  volume: number;
  openInterest: number | null;
  volOi: number | null;
  bid: number | null;
  ask: number | null;
  last: number | null;
  /** The price the premium is estimated from, and which one it was. */
  price: number | null;
  priceFrom: "mid" | "last" | null;
  /** volume x price x 100, ESTIMATED. */
  premium: number | null;
  /** How far out of the money: for a call strike / spot - 1, for a put 1 - strike / spot; negative = in the money. */
  otm: number | null;
  daysLeft: number;
  /** Our own implied-volatility estimate from the price (Black-Scholes, rate 4%, no dividends), a decimal. */
  iv: number | null;
  side: Side;
};

const DAY_MS = 86_400_000;
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

export function midOf(c: { bid: number | null; ask: number | null }): number | null {
  return c.bid != null && c.ask != null && c.ask > 0 && c.ask >= c.bid ? (c.bid + c.ask) / 2 : null;
}

/** "bought-side likely" only when the last trade printed at or above the ask; anything else is unknown (no tape). */
export function sideGuess(c: { last: number | null; ask: number | null; volume: number }): Side {
  return c.volume > 0 && c.last != null && c.ask != null && c.ask > 0 && c.last >= c.ask ? "bought-side likely" : "unknown";
}

function normCdf(x: number): number {
  // Abramowitz and Stegun 7.1.26 through erf.
  const s = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return 0.5 * (1 + s * y);
}

/** Black-Scholes price, no dividends. */
export function bsPrice(type: "C" | "P", spot: number, strike: number, years: number, vol: number, rate: number = FLOW_RULE.rate): number {
  const sq = vol * Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + (rate + (vol * vol) / 2) * years) / sq;
  const d2 = d1 - sq;
  const disc = Math.exp(-rate * years);
  return type === "C" ? spot * normCdf(d1) - strike * disc * normCdf(d2) : strike * disc * normCdf(-d2) - spot * normCdf(-d1);
}

/** Implied volatility by bisection; null when the price sits outside what any volatility from 1% to 500% gives. */
export function impliedVol(type: "C" | "P", price: number, spot: number, strike: number, days: number, rate: number = FLOW_RULE.rate): number | null {
  if (!(price > 0 && spot > 0 && strike > 0 && days >= 1)) return null;
  const years = days / 365;
  let lo = 0.01;
  let hi = 5;
  if (price < bsPrice(type, spot, strike, years, lo, rate) || price > bsPrice(type, spot, strike, years, hi, rate)) return null;
  for (let i = 0; i < 60; i++) {
    const midV = (lo + hi) / 2;
    if (bsPrice(type, spot, strike, years, midV, rate) > price) hi = midV;
    else lo = midV;
  }
  return Math.round(((lo + hi) / 2) * 10_000) / 10_000;
}

/** Every figure the table shows for one contract. `today` is YYYY-MM-DD. */
export function readContract(c: FlowContract, spot: number, today: string): ContractRead {
  const mid = midOf(c);
  const price = mid ?? (c.last != null && c.last > 0 ? c.last : null);
  const daysLeft = daysBetween(today, c.expiry);
  const otm = spot > 0 ? (c.type === "C" ? c.strike / spot - 1 : 1 - c.strike / spot) : null;
  return {
    id: c.id,
    type: c.type,
    expiry: c.expiry,
    strike: c.strike,
    volume: c.volume,
    openInterest: c.openInterest,
    volOi: c.openInterest != null && c.openInterest > 0 ? c.volume / c.openInterest : null,
    bid: c.bid,
    ask: c.ask,
    last: c.last,
    price,
    priceFrom: mid != null ? "mid" : price != null ? "last" : null,
    premium: price != null && c.volume > 0 ? c.volume * price * 100 : c.volume === 0 ? 0 : null,
    otm: otm != null && Number.isFinite(otm) ? otm : null,
    daysLeft,
    iv: mid != null ? impliedVol(c.type, mid, spot, c.strike, daysLeft) : null,
    side: sideGuess(c),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The flags.
// ---------------------------------------------------------------------------------------------------------------

/** a = volume vs open interest, b = premium (whale at $1M), c = short-dated out-of-the-money burst. */
export type FlagKind = "vol-oi" | "premium" | "whale" | "short-burst";
export const FLAG_WORDS: Record<FlagKind, string> = {
  "vol-oi": "Volume 3x open interest",
  premium: "Premium $250k+",
  whale: "Whale: premium $1M+",
  "short-burst": "Short-dated burst",
};

export type FlaggedContract = ContractRead & { symbol: string; flags: FlagKind[]; areaMean: number | null };

/** Mean volume of the up to `n` nearest other strikes of the same expiry and side. */
function areaMean(c: FlowContract, all: FlowContract[], n: number = FLOW_RULE.burstNeighbours): number | null {
  const near = all
    .filter((o) => o.type === c.type && o.expiry === c.expiry && o.strike !== c.strike)
    .sort((a, b) => Math.abs(a.strike - c.strike) - Math.abs(b.strike - c.strike) || a.strike - b.strike)
    .slice(0, n);
  return near.length ? near.reduce((a, o) => a + o.volume, 0) / near.length : null;
}

/** The flags one contract earns. Expired or expiring-today contracts (fewer than 1 day left) earn none. */
export function flagsOf(r: ContractRead, area: number | null): FlagKind[] {
  if (r.daysLeft < 1 || !(r.volume > 0)) return [];
  const out: FlagKind[] = [];
  if (r.volume >= FLOW_RULE.volOiMinVolume && r.openInterest != null && r.volume >= FLOW_RULE.volOi * r.openInterest) out.push("vol-oi");
  if (r.premium != null && r.premium >= FLOW_RULE.premium) out.push(r.premium >= FLOW_RULE.whale ? "whale" : "premium");
  const outOfMoney = r.otm != null && r.otm > 0;
  if (outOfMoney && r.daysLeft <= FLOW_RULE.shortDays && r.volume >= FLOW_RULE.burstMinVolume && (area == null ? false : r.volume >= FLOW_RULE.burstMultiple * Math.max(area, 1))) out.push("short-burst");
  return out;
}

/** Every flagged contract in a chain, biggest estimated premium first. */
export function flagChain(chain: NasdaqChain, today: string): FlaggedContract[] {
  const out: FlaggedContract[] = [];
  for (const c of chain.contracts) {
    if (!(c.volume > 0)) continue;
    const r = readContract(c, chain.spot, today);
    const area = areaMean(c, chain.contracts);
    const flags = flagsOf(r, area);
    if (flags.length) out.push({ ...r, symbol: chain.symbol, flags, areaMean: area });
  }
  return out.sort((a, b) => (b.premium ?? 0) - (a.premium ?? 0) || b.volume - a.volume || (a.id < b.id ? -1 : 1));
}

/** The forward test counts only out-of-the-money calls with at least a day left. */
export const isTestCall = (f: Pick<FlaggedContract, "type" | "otm" | "daysLeft" | "flags">): boolean => f.type === "C" && f.otm != null && f.otm > 0 && f.daysLeft >= 1 && f.flags.length > 0;

// ---------------------------------------------------------------------------------------------------------------
// Per underlying.
// ---------------------------------------------------------------------------------------------------------------

export type StrikeOi = { strike: number; calls: number; puts: number };
export type FlowSummary = {
  symbol: string;
  spot: number;
  lastTradeOn: string | null;
  contracts: number;
  callVolume: number;
  putVolume: number;
  callPremium: number;
  putPremium: number;
  /** Put premium / call premium; null when no call premium. */
  putCallPremium: number | null;
  /** Calls >= 3x puts by volume ON an OCC-unusual day; null when the OCC record for the day is not known. */
  callHeavyUnusual: boolean | null;
  biggest: ContractRead[];
  flagged: FlaggedContract[];
  /** Open interest by strike within 25% of the price, expiries in the next 60 days. */
  oiByStrike: StrikeOi[];
  maxPain: { expiry: string; strike: number } | null;
  impliedMove: { expiry: string; strike: number; move: number; days: number } | null;
};

/** The strike at which the options of one expiry would pay their holders least at expiry. */
export function maxPain(contracts: Array<Pick<FlowContract, "type" | "strike" | "openInterest">>): number | null {
  const withOi = contracts.filter((c) => c.openInterest != null && c.openInterest > 0);
  if (!withOi.length) return null;
  const strikes = [...new Set(contracts.map((c) => c.strike))].sort((a, b) => a - b);
  let best: number | null = null;
  let bestPay = Infinity;
  for (const s of strikes) {
    let pay = 0;
    for (const c of withOi) pay += (c.type === "C" ? Math.max(0, s - c.strike) : Math.max(0, c.strike - s)) * (c.openInterest ?? 0);
    if (pay < bestPay - 1e-9) {
      bestPay = pay;
      best = s;
    }
  }
  return best;
}

/** The at-the-money straddle of the nearest expiry with at least 2 days left, as a share of the price. */
export function impliedMoveOf(chain: NasdaqChain, today: string): FlowSummary["impliedMove"] {
  const expiries = [...new Set(chain.contracts.map((c) => c.expiry))].filter((e) => daysBetween(today, e) >= 2).sort();
  for (const expiry of expiries.slice(0, 3)) {
    const at = chain.contracts.filter((c) => c.expiry === expiry);
    const strikes = [...new Set(at.map((c) => c.strike))].sort((a, b) => Math.abs(a - chain.spot) - Math.abs(b - chain.spot) || a - b);
    for (const s of strikes.slice(0, 3)) {
      const call = at.find((c) => c.strike === s && c.type === "C");
      const put = at.find((c) => c.strike === s && c.type === "P");
      const cm = call ? midOf(call) : null;
      const pm = put ? midOf(put) : null;
      if (cm == null || pm == null || !(cm + pm > 0)) continue;
      return { expiry, strike: s, move: (cm + pm) / chain.spot, days: daysBetween(today, expiry) };
    }
  }
  return null;
}

/** The per-stock summary. `unusualDay`: whether OCC marked the stock's day unusual (null when not known). */
export function summarise(chain: NasdaqChain, today: string, unusualDay: boolean | null): FlowSummary {
  const reads = chain.contracts.map((c) => readContract(c, chain.spot, today));
  const sum = (t: "C" | "P", f: (r: ContractRead) => number | null) => reads.filter((r) => r.type === t).reduce((a, r) => a + (f(r) ?? 0), 0);
  const callVolume = sum("C", (r) => r.volume);
  const putVolume = sum("P", (r) => r.volume);
  const callPremium = sum("C", (r) => r.premium);
  const putPremium = sum("P", (r) => r.premium);
  const live = (e: string) => daysBetween(today, e);
  const oi = new Map<number, StrikeOi>();
  for (const c of chain.contracts) {
    const d = live(c.expiry);
    if (d < 0 || d > 60 || c.openInterest == null || Math.abs(c.strike / chain.spot - 1) > 0.25) continue;
    const cell = oi.get(c.strike) ?? { strike: c.strike, calls: 0, puts: 0 };
    if (c.type === "C") cell.calls += c.openInterest;
    else cell.puts += c.openInterest;
    oi.set(c.strike, cell);
  }
  const nearest = [...new Set(chain.contracts.map((c) => c.expiry))].filter((e) => live(e) >= 1).sort()[0];
  const mp = nearest ? maxPain(chain.contracts.filter((c) => c.expiry === nearest)) : null;
  return {
    symbol: chain.symbol,
    spot: chain.spot,
    lastTradeOn: chain.lastTradeOn,
    contracts: chain.contracts.length,
    callVolume,
    putVolume,
    callPremium,
    putPremium,
    putCallPremium: callPremium > 0 ? putPremium / callPremium : null,
    callHeavyUnusual: unusualDay == null ? null : unusualDay && callVolume > 0 && callVolume >= FLOW_RULE.callPut * putVolume,
    biggest: reads.filter((r) => r.volume > 0).sort((a, b) => (b.premium ?? 0) - (a.premium ?? 0) || b.volume - a.volume).slice(0, 5),
    flagged: flagChain(chain, today).slice(0, 12),
    oiByStrike: [...oi.values()].sort((a, b) => a.strike - b.strike),
    maxPain: nearest && mp != null ? { expiry: nearest, strike: mp } : null,
    impliedMove: impliedMoveOf(chain, today),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Next-day confirmation.
// ---------------------------------------------------------------------------------------------------------------

export type Confirmation = "opened (confirmed next day)" | "likely closed/rolled";

/** Open interest rose by at least half the flagged volume overnight: likely opened. Null when either figure is missing. */
export function confirm(volume: number, oiBefore: number | null, oiAfter: number | null): Confirmation | null {
  if (oiBefore == null || oiAfter == null || !(volume > 0)) return null;
  return oiAfter - oiBefore >= FLOW_RULE.confirmShare * volume ? "opened (confirmed next day)" : "likely closed/rolled";
}

/** Whether open interest has been updated between two reads of a chain: at least one contract's figure differs. */
export function oiUpdated(before: Record<string, number | null>, after: Record<string, number | null>): boolean {
  for (const [id, oi] of Object.entries(after)) if (id in before && before[id] != null && oi != null && before[id] !== oi) return true;
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
// Read timing (register entry: session read and confirmation read windows).
// ---------------------------------------------------------------------------------------------------------------

/** The session D whose final volumes a read at `ms` gives: after D's close and before 10:00 UTC on D+1; else null. */
export function sessionReadDay(ms: number): string | null {
  const d = lastClosedSession(ms, 0);
  return ms < Date.parse(`${nextSession(d)}T10:00:00Z`) ? d : null;
}

/** The session D a read at `ms` confirms: on D+1 from 14:00 UTC until D+1's close; else null. */
export function confirmReadDay(ms: number): string | null {
  const ny = newYorkNow(ms);
  if (!isSession(ny.day)) return null;
  if (ms < Date.parse(`${ny.day}T14:00:00Z`)) return null;
  const close = closeMinuteOf(ny.day);
  if (close == null || ny.minute >= close) return null;
  return previousSession(ny.day);
}

/** The day whose volumes a read at `ms` shows: the session in progress, or the last one closed. */
export function volumeDay(ms: number): string {
  const ny = newYorkNow(ms);
  return isSession(ny.day) && ny.minute >= 9 * 60 + 30 ? ny.day : lastClosedSession(ms, 0);
}

// ---------------------------------------------------------------------------------------------------------------
// OCC file completeness (data robustness).
// ---------------------------------------------------------------------------------------------------------------

export const OCC_MIN_UNDERLYINGS = 4000;
export const OCC_MIN_ROW_SHARE = 0.7;

export type OccQuality = { day: string; rows: number; underlyings: number; medianRows: number | null; status: "complete" | "partial — retry"; why: string | null };

const median = (xs: number[]): number | null => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** A stored OCC day against the median of up to 20 before it: complete, or partial (retry). */
export function occQuality(day: { day: string; rows: number; underlyings: number }, prior: number[]): OccQuality {
  const med = median(prior.slice(-20));
  const why: string[] = [];
  if (day.underlyings < OCC_MIN_UNDERLYINGS) why.push(`${day.underlyings.toLocaleString("en-US")} underlyings, under ${OCC_MIN_UNDERLYINGS.toLocaleString("en-US")}`);
  if (med != null && prior.length >= 5 && day.rows < OCC_MIN_ROW_SHARE * med) why.push(`${day.rows.toLocaleString("en-US")} rows against a usual ${Math.round(med).toLocaleString("en-US")}`);
  return { day: day.day, rows: day.rows, underlyings: day.underlyings, medianRows: med, status: why.length ? "partial — retry" : "complete", why: why.length ? why.join("; ") : null };
}

// ---------------------------------------------------------------------------------------------------------------
// Deribit: big crypto option trades (public tape, keyless).
// ---------------------------------------------------------------------------------------------------------------

export const DERIBIT_BIG_USD = 100_000;
export type CryptoTrade = {
  instrument: string;
  coin: string;
  expiry: string | null;
  strike: number | null;
  type: "C" | "P" | null;
  at: string;
  contracts: number;
  /** Premium in dollars: amount x price (in coin) x index price. Deribit's tape gives the taker's side. */
  premiumUsd: number;
  direction: "buy" | "sell" | null;
  iv: number | null;
  block: boolean;
};

const DMON: Record<string, string> = { JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06", JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12" };
/** "BTC-24SEP27-60000-C" -> coin, expiry, strike, side. */
export function parseDeribitInstrument(name: string): { coin: string; expiry: string | null; strike: number | null; type: "C" | "P" | null } {
  const m = /^([A-Z]+)-(\d{1,2})([A-Z]{3})(\d{2})-(\d+(?:d\d+)?)-([CP])$/.exec(name);
  if (!m) return { coin: name.split("-")[0] ?? name, expiry: null, strike: null, type: null };
  return { coin: m[1], expiry: DMON[m[3]] ? `20${m[4]}-${DMON[m[3]]}-${m[2].padStart(2, "0")}` : null, strike: Number(m[5].replace("d", ".")), type: m[6] as "C" | "P" };
}

/** The big trades (premium >= $100k, or any block trade) of a get_last_trades_by_currency reply, biggest first. */
export function bigCryptoTrades(json: unknown, minUsd = DERIBIT_BIG_USD): CryptoTrade[] {
  const trades = (json as { result?: { trades?: unknown } } | null)?.result?.trades;
  if (!Array.isArray(trades)) return [];
  const out: CryptoTrade[] = [];
  const seen = new Set<string>();
  for (const t of trades as Array<Record<string, unknown>>) {
    const name = typeof t.instrument_name === "string" ? t.instrument_name : null;
    const amount = typeof t.amount === "number" ? t.amount : null;
    const price = typeof t.price === "number" ? t.price : null;
    const index = typeof t.index_price === "number" ? t.index_price : null;
    const ts = typeof t.timestamp === "number" ? t.timestamp : null;
    const id = String(t.trade_id ?? "");
    if (!name || amount == null || price == null || index == null || ts == null || seen.has(id)) continue;
    seen.add(id);
    const premiumUsd = amount * price * index;
    const block = typeof t.block_trade_id === "string";
    if (premiumUsd < minUsd && !block) continue;
    const inst = parseDeribitInstrument(name);
    out.push({ instrument: name, ...inst, at: new Date(ts).toISOString(), contracts: amount, premiumUsd, direction: t.direction === "buy" || t.direction === "sell" ? t.direction : null, iv: typeof t.iv === "number" ? t.iv / 100 : null, block });
  }
  return out.sort((a, b) => b.premiumUsd - a.premiumUsd);
}

// ---------------------------------------------------------------------------------------------------------------
// The forward test's pure parts.
// ---------------------------------------------------------------------------------------------------------------

/** Days since 1970-01-01. */
export const dayNumber = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);

/** The seeded base sample of a session: up to 300 optionable stocks, drawn the same way every time. */
export function baseSample(members: readonly string[], day: string, n: number = FLOW_TEST.baseSample): string[] {
  const sorted = [...new Set(members)].sort();
  if (sorted.length <= n) return sorted;
  const r = rng(FLOW_TEST.seed + dayNumber(day));
  for (let i = sorted.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
  }
  return sorted.slice(0, n).sort();
}

/** Newey-West (Bartlett) t of a series' mean. Null below 3 points or with no spread. */
export function neweyWestT(xs: number[], lags: number): { mean: number; t: number | null } | null {
  const n = xs.length;
  if (n < 3) return null;
  const mean = xs.reduce((a, x) => a + x, 0) / n;
  const e = xs.map((x) => x - mean);
  let s = e.reduce((a, x) => a + x * x, 0) / n;
  const L = Math.min(lags, n - 1);
  for (let l = 1; l <= L; l++) {
    let g = 0;
    for (let i = l; i < n; i++) g += e[i] * e[i - l];
    s += 2 * (1 - l / (L + 1)) * (g / n);
  }
  const se = s > 0 ? Math.sqrt(s / n) : 0;
  return { mean, t: se > 0 ? mean / se : null };
}

export type GradedSession = { day: string; events: number[]; base: number[] };
export type FlowVerdict = "collecting" | "PASS" | "NO EDGE" | "TOO FEW TO TELL" | "VOID";
export type FlowTally = { sessions: number; events: number; mean: number | null; t: number | null; halves: [number | null, number | null]; verdict: FlowVerdict; placeboPassShare: number | null };

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);

function passes(sessions: GradedSession[]): { pass: boolean; mean: number | null; t: number | null; halves: [number | null, number | null] } {
  const spreads = sessions.filter((s) => s.events.length && s.base.length).map((s) => (avg(s.events) as number) - (avg(s.base) as number));
  const nw = neweyWestT(spreads, FLOW_TEST.nwLags);
  const h = Math.floor(spreads.length / 2);
  const halves: [number | null, number | null] = [avg(spreads.slice(0, h)), avg(spreads.slice(h))];
  const pass = nw != null && nw.mean > 0 && nw.t != null && nw.t >= FLOW_TEST.bar && (halves[0] ?? 0) > 0 && (halves[1] ?? 0) > 0;
  return { pass, mean: nw?.mean ?? null, t: nw?.t ?? null, halves };
}

/** The tally under the registered rule. Sessions in date order; `today` decides whether the end date has come. */
export function flowTally(sessions: GradedSession[], today: string): FlowTally {
  const counted = sessions.filter((s) => s.events.length && s.base.length).sort((a, b) => (a.day < b.day ? -1 : 1));
  const events = counted.reduce((a, s) => a + s.events.length, 0);
  const got = passes(counted);
  const base = { sessions: counted.length, events, mean: got.mean, t: got.t, halves: got.halves, placeboPassShare: null };
  const decide = events >= FLOW_TEST.decideAt || today >= FLOW_TEST.endDate;
  if (!decide) return { ...base, verdict: "collecting" };
  if (events < FLOW_TEST.minEvents) return { ...base, verdict: "TOO FEW TO TELL" };
  const r = rng(FLOW_TEST.seed);
  let passed = 0;
  for (let k = 0; k < FLOW_TEST.placeboDraws; k++) {
    const drawn = counted.map((s) => {
      const pool = [...s.events, ...s.base];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return { day: s.day, events: pool.slice(0, s.events.length), base: pool.slice(s.events.length) };
    });
    if (passes(drawn).pass) passed++;
  }
  const share = passed / FLOW_TEST.placeboDraws;
  if (share > FLOW_TEST.placeboMaxPass) return { ...base, placeboPassShare: share, verdict: "VOID" };
  return { ...base, placeboPassShare: share, verdict: got.pass && events >= FLOW_TEST.minEvents ? "PASS" : "NO EDGE" };
}

// ------------------------------------------------------------------ the next catalyst for a flow row

/** The next company event for a stock's flow rows: from its catalysts kv row (catalysts:<SYM>), else its earnings card. */
export type FlowEvent = { kind: CatalystKind; label: string; date: string; timing: string | null; confirmed: boolean | null; from: "catalysts" | "earnings-outlook" };

const EVENT_DAYS = 120;

/**
 * The stock's next company event of any kind (earnings, ex-dividend, split, IPO lock-up; dividend pay days are not
 * catalysts for an option) from the catalysts record; the earnings-outlook card's next report when the record is
 * missing or holds nothing ahead. Null when neither has a date on or after `today`. Pure.
 */
export function nextFlowEvent(rec: CompanyRecord | null, outlook: { date: string; timing: string | null } | null, today: string): FlowEvent | null {
  const own = companyCatalysts(rec, today, EVENT_DAYS)
    .filter((c) => c.kind !== "dividend-pay")
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  if (own) return { kind: own.kind, label: KIND_WORD[own.kind], date: own.date, timing: own.time, confirmed: own.confidence === "confirmed", from: "catalysts" };
  if (outlook && /^\d{4}-\d{2}-\d{2}$/.test(outlook.date) && outlook.date >= today) return { kind: "earnings", label: KIND_WORD.earnings, date: outlook.date, timing: outlook.timing, confirmed: null, from: "earnings-outlook" };
  return null;
}

/** Whether an event falls before an option's expiry: earlier, or the same day unless it comes after the close. Null without an event. */
export function eventBeforeExpiry(e: { date: string; timing: string | null } | null, expiry: string): boolean | null {
  if (!e) return null;
  return e.date < expiry || (e.date === expiry && !/after/i.test(e.timing ?? ""));
}

/**
 * dataaudit6 G5 (M32): the Options tab's lead says "today" only when its newest chains are from the current or last
 * closed session; once the reader has stopped (a refusal) the rows are an older day's and the heading names that day.
 */
export function flowIsCurrent(latestDay: string | null | undefined, nowMs: number): boolean {
  if (!latestDay) return true;
  return latestDay.slice(0, 10) >= lastClosedSession(nowMs, 0);
}
