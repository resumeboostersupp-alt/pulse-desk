// The Commodities tab (2026-12-06): prices, futures curves, seasonality, spreads and positioning. Pure: no request
// is made here; commodities.server.ts reads the hosts and keeps the results in kv. Every figure is context. Nothing
// here is a forecast, and none of it is used in any score.
//
// Sources, each shape confirmed with live requests on 2026-12-06 (fixtures in src/lib/__fixtures__/commodities/):
//   Yahoo Finance spark (query1.finance.yahoo.com/v7/finance/spark, the host the price board already reads): daily
//     closes of each front-month future for two years (so a year-back close exists); ten years of daily closes (month-ends for seasonality); the next
//     listed contract months by their exchange symbols ("CLF27.NYM", "GCG27.CMX", "ZCH27.CBT", "LEG27.CME",
//     "KCH27.NYB"). Yahoo leaves expired months out of its answer, so asking from the current month on and keeping
//     what comes back gives the live curve.
//   CFTC Disaggregated Commitments of Traders, futures only (publicreporting.cftc.gov dataset 72hh-3qpy, no key): one
//     request for three years of weekly rows for every market below. All 25 contract codes answered on 2026-12-06.

import { num } from "./feed-parse.ts";
import { CFTC_DISAGGREGATED_DATASET } from "./cftc.ts";
import { changesFrom, joinLastRoll, type Changes, type Close, type RollJoin } from "../tab-extras.ts";
import { applyKeptJoins, type RollLog } from "../e2e6/roll-log.ts";
import { keptPrior, sessionOver, type SessionPrevs } from "../futures-prior.ts";
import { cleanBars } from "../price-quality.ts";

export type CommodityGroup = "Energy" | "Metals" | "Grains & oilseeds" | "Softs" | "Livestock & dairy" | "Lumber";
export const COMMODITY_GROUPS: CommodityGroup[] = ["Energy", "Metals", "Grains & oilseeds", "Softs", "Livestock & dairy", "Lumber"];

/** What the supply-and-demand panel of a card shows. */
export type SupplyKey =
  | "crude" | "gasoline" | "distillate" | "natgas"
  | "gold" | "silver" | "metal"
  | "corn" | "soybeans" | "wheat" | "cotton" | "sugar" | "soft"
  | "beef" | "pork"
  /** No free supply figures are read (oats, rice, lumber, milk). */
  | "other";

export type CommodityDef = {
  id: string;
  name: string;
  group: CommodityGroup;
  /** Yahoo's continuous front-month symbol. */
  yahoo: string;
  /** Unit of the quoted price. */
  unit: string;
  /** Exchange suffix and listed months (CME month letters) for the curve; null = no curve read. */
  curve: { exch: "NYM" | "CMX" | "CBT" | "CME" | "NYB"; months: string } | null;
  /** Added in round 2 (2026-12-07). */
  added?: string;
  /** CFTC contract market code (Disaggregated report). */
  cftc: string | null;
  supply: SupplyKey;
  /** Decimal places for the price. */
  dp: number;
};

const ALL_MONTHS = "FGHJKMNQUVXZ";
export const COMMODITIES: CommodityDef[] = [
  { id: "CL", name: "WTI crude oil", group: "Energy", yahoo: "CL=F", unit: "$ a barrel", curve: { exch: "NYM", months: ALL_MONTHS }, cftc: "067651", supply: "crude", dp: 2 },
  { id: "BZ", name: "Brent crude oil", group: "Energy", yahoo: "BZ=F", unit: "$ a barrel", curve: { exch: "NYM", months: ALL_MONTHS }, cftc: "06765T", supply: "crude", dp: 2 },
  { id: "RB", name: "RBOB gasoline", group: "Energy", yahoo: "RB=F", unit: "$ a gallon", curve: { exch: "NYM", months: ALL_MONTHS }, cftc: "111659", supply: "gasoline", dp: 4 },
  { id: "HO", name: "Heating oil (ULSD)", group: "Energy", yahoo: "HO=F", unit: "$ a gallon", curve: { exch: "NYM", months: ALL_MONTHS }, cftc: "022651", supply: "distillate", dp: 4 },
  { id: "NG", name: "Natural gas (Henry Hub)", group: "Energy", yahoo: "NG=F", unit: "$ per MMBtu", curve: { exch: "NYM", months: ALL_MONTHS }, cftc: "023651", supply: "natgas", dp: 3 },
  { id: "GC", name: "Gold", group: "Metals", yahoo: "GC=F", unit: "$ an ounce", curve: { exch: "CMX", months: "GJMQVZ" }, cftc: "088691", supply: "gold", dp: 1 },
  { id: "SI", name: "Silver", group: "Metals", yahoo: "SI=F", unit: "$ an ounce", curve: { exch: "CMX", months: "HKNUZ" }, cftc: "084691", supply: "silver", dp: 3 },
  { id: "HG", name: "Copper", group: "Metals", yahoo: "HG=F", unit: "$ a pound", curve: { exch: "CMX", months: "HKNUZ" }, cftc: "085692", supply: "metal", dp: 4 },
  { id: "PL", name: "Platinum", group: "Metals", yahoo: "PL=F", unit: "$ an ounce", curve: { exch: "NYM", months: "FJNV" }, cftc: "076651", supply: "metal", dp: 1 },
  { id: "PA", name: "Palladium", group: "Metals", yahoo: "PA=F", unit: "$ an ounce", curve: { exch: "NYM", months: "HMUZ" }, cftc: "075651", supply: "metal", dp: 1 },
  { id: "ZC", name: "Corn", group: "Grains & oilseeds", yahoo: "ZC=F", unit: "cents a bushel", curve: { exch: "CBT", months: "HKNUZ" }, cftc: "002602", supply: "corn", dp: 2 },
  { id: "ZS", name: "Soybeans", group: "Grains & oilseeds", yahoo: "ZS=F", unit: "cents a bushel", curve: { exch: "CBT", months: "FHKNQUX" }, cftc: "005602", supply: "soybeans", dp: 2 },
  { id: "ZM", name: "Soybean meal", group: "Grains & oilseeds", yahoo: "ZM=F", unit: "$ a short ton", curve: { exch: "CBT", months: "FHKNQUVZ" }, cftc: "026603", supply: "soybeans", dp: 1 },
  { id: "ZL", name: "Soybean oil", group: "Grains & oilseeds", yahoo: "ZL=F", unit: "cents a pound", curve: { exch: "CBT", months: "FHKNQUVZ" }, cftc: "007601", supply: "soybeans", dp: 2 },
  { id: "ZW", name: "Wheat (Chicago soft red winter)", group: "Grains & oilseeds", yahoo: "ZW=F", unit: "cents a bushel", curve: { exch: "CBT", months: "HKNUZ" }, cftc: "001602", supply: "wheat", dp: 2 },
  { id: "KE", name: "Wheat (Kansas City hard red winter)", group: "Grains & oilseeds", yahoo: "KE=F", unit: "cents a bushel", curve: { exch: "CBT", months: "HKNUZ" }, cftc: "001612", supply: "wheat", dp: 2 },
  { id: "KC", name: "Coffee (arabica)", group: "Softs", yahoo: "KC=F", unit: "cents a pound", curve: { exch: "NYB", months: "HKNUZ" }, cftc: "083731", supply: "soft", dp: 2 },
  { id: "SB", name: "Sugar No. 11", group: "Softs", yahoo: "SB=F", unit: "cents a pound", curve: { exch: "NYB", months: "HKNV" }, cftc: "080732", supply: "sugar", dp: 2 },
  { id: "CC", name: "Cocoa", group: "Softs", yahoo: "CC=F", unit: "$ a metric ton", curve: { exch: "NYB", months: "HKNUZ" }, cftc: "073732", supply: "soft", dp: 0 },
  { id: "CT", name: "Cotton No. 2", group: "Softs", yahoo: "CT=F", unit: "cents a pound", curve: { exch: "NYB", months: "HKNVZ" }, cftc: "033661", supply: "cotton", dp: 2 },
  { id: "OJ", name: "Orange juice (frozen concentrate)", group: "Softs", yahoo: "OJ=F", unit: "cents a pound", curve: { exch: "NYB", months: "FHKNUX" }, cftc: "040701", supply: "soft", dp: 2 },
  { id: "LE", name: "Live cattle", group: "Livestock & dairy", yahoo: "LE=F", unit: "cents a pound", curve: { exch: "CME", months: "GJMQVZ" }, cftc: "057642", supply: "beef", dp: 3 },
  { id: "GF", name: "Feeder cattle", group: "Livestock & dairy", yahoo: "GF=F", unit: "cents a pound", curve: { exch: "CME", months: "FHJKQUVX" }, cftc: "061641", supply: "beef", dp: 3 },
  { id: "HE", name: "Lean hogs", group: "Livestock & dairy", yahoo: "HE=F", unit: "cents a pound", curve: { exch: "CME", months: "GJKMNQVZ" }, cftc: "054642", supply: "pork", dp: 3 },
  // Round 2 (2026-12-07). Each Yahoo id answered with a current daily price on 2026-12-07, and each listed month below
  // answered by its exchange symbol (ZOH27.CBT, ZRF27.CBT, LBRF27.CME, ALIG27.CMX, HRCF27.CMX, DCF27.CME). CFTC codes
  // checked against the Disaggregated report's own market names that day. COMEX aluminium has no row in the
  // Disaggregated report (only the Midwest premium, a different contract), so it has no CFTC code here. Yahoo's
  // ethanol (EH=F) and uranium (UX=F) ids answered with no price, and it has no gasoil id, so those are left out.
  { id: "ZO", name: "Oats", group: "Grains & oilseeds", yahoo: "ZO=F", unit: "cents a bushel", curve: { exch: "CBT", months: "HKNUZ" }, cftc: "004603", supply: "other", dp: 2, added: "2026-12-07" },
  { id: "ZR", name: "Rough rice", group: "Grains & oilseeds", yahoo: "ZR=F", unit: "$ per hundredweight", curve: { exch: "CBT", months: "FHKNUX" }, cftc: "039601", supply: "other", dp: 3, added: "2026-12-07" },
  { id: "ALI", name: "Aluminium (COMEX)", group: "Metals", yahoo: "ALI=F", unit: "$ a metric ton", curve: { exch: "CMX", months: ALL_MONTHS }, cftc: null, supply: "metal", dp: 0, added: "2026-12-07" },
  { id: "HRC", name: "US hot-rolled steel coil (Midwest)", group: "Metals", yahoo: "HRC=F", unit: "$ a short ton", curve: { exch: "CMX", months: ALL_MONTHS }, cftc: "192651", supply: "metal", dp: 0, added: "2026-12-07" },
  { id: "DC", name: "Class III milk", group: "Livestock & dairy", yahoo: "DC=F", unit: "$ per hundredweight", curve: { exch: "CME", months: ALL_MONTHS }, cftc: "052641", supply: "other", dp: 2, added: "2026-12-07" },
  { id: "LBR", name: "Lumber", group: "Lumber", yahoo: "LBR=F", unit: "$ per 1,000 board feet", curve: { exch: "CME", months: "FHKNUX" }, cftc: "058644", supply: "other", dp: 1, added: "2026-12-07" },
];

export const commodityById = (id: string): CommodityDef | undefined => COMMODITIES.find((c) => c.id === id);

const DAY = 86400_000;
const MONTH_NAME = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const FULL_MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

// ------------------------------------------------------------------ Yahoo

export const YAHOO_PAGE = "https://finance.yahoo.com/markets/commodities/";

/** One spark request for up to twenty symbols. */
export function sparkUrl(symbols: string[], range: "1d" | "5d" | "2y" | "10y", interval: "1d"): string {
  return `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=${range}&interval=${interval}`;
}

/** Splits a list into requests of twenty symbols. */
export const chunks = <T,>(xs: T[], size = 20): T[][] => Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, i * size + size));

/** Each symbol's closes (time in ms, oldest first; one per UTC day, the later print kept). Pure. */
export function parseSpark(json: unknown): Map<string, Close[]> {
  const out = new Map<string, Close[]>();
  const result = (json as { spark?: { result?: unknown } } | null)?.spark?.result;
  if (!Array.isArray(result)) return out;
  for (const row of result as Array<{ symbol?: unknown; response?: Array<{ timestamp?: unknown; indicators?: { quote?: Array<{ close?: unknown }> } }> }>) {
    const sym = typeof row?.symbol === "string" ? row.symbol : "";
    const r = row?.response?.[0];
    const ts = Array.isArray(r?.timestamp) ? (r!.timestamp as unknown[]) : [];
    const cs = Array.isArray(r?.indicators?.quote?.[0]?.close) ? (r!.indicators!.quote![0].close as unknown[]) : [];
    const bars: Close[] = [];
    for (let i = 0; i < ts.length; i++) {
      const t = Number(ts[i]) * 1000;
      const c = cs[i];
      if (!Number.isFinite(t) || !finite(c) || c <= 0) continue;
      const last = bars[bars.length - 1];
      if (last && new Date(last.t).toISOString().slice(0, 10) === new Date(t).toISOString().slice(0, 10)) bars[bars.length - 1] = { t, c };
      else bars.push({ t, c });
    }
    if (sym && bars.length) out.set(sym, bars);
  }
  return out;
}

/**
 * Cash-settled contracts (feeder cattle, lean hogs, Class III milk, hot-rolled steel) have no delivery and so no first
 * notice day: the month itself is the front until it expires (and Yahoo then leaves it out).
 */
export const CASH_SETTLED: ReadonlySet<string> = new Set(["GF", "HE", "DC", "HRC"]);

/** The last weekday of a month (UTC date). Exchange holidays are not known here, so it can be a day late around one. */
function lastWeekday(year: number, month: number): string {
  for (let day = 31; day >= 28; day--) {
    const t = Date.UTC(year, month, day);
    const dt = new Date(t);
    if (dt.getUTCMonth() !== month) continue;
    if (dt.getUTCDay() !== 0 && dt.getUTCDay() !== 6) return dt.toISOString().slice(0, 10);
    for (let back = day - 1; back >= day - 3; back--) {
      const b = new Date(Date.UTC(year, month, back));
      if (b.getUTCDay() !== 0 && b.getUTCDay() !== 6) return b.toISOString().slice(0, 10);
    }
  }
  return new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
}

/**
 * Whether a physically delivered month is past its first notice day (the last business day of the month before it:
 * CBOT grains, COMEX and NYMEX metals, ICE softs; energy contracts expire before that, so the same rule leaves them
 * out too). A month in delivery is not the front: few trade it and its price is not the market's (dataaudit2 M2: the
 * corn curve started at December 444.5 while corn's front, March, was 460.25). Pure.
 */
export function pastFirstNotice(def: Pick<CommodityDef, "id">, year: number, month: number, now: number): boolean {
  if (CASH_SETTLED.has(def.id)) return false;
  const fnd = lastWeekday(month === 0 ? year - 1 : year, month === 0 ? 11 : month - 1);
  return Date.parse(`${fnd}T22:00:00Z`) <= now;
}

/**
 * The contract-month symbols to ask for: listed months from this month on that are not yet in delivery
 * (pastFirstNotice), up to `n` of them, within 14 months.
 */
export function curveSymbols(def: CommodityDef, now: number, n = 5): Array<{ symbol: string; label: string; month: string }> {
  if (!def.curve) return [];
  const d = new Date(now);
  const out: Array<{ symbol: string; label: string; month: string }> = [];
  for (let k = 0; k < 15 && out.length < n; k++) {
    const y = d.getUTCFullYear() + Math.floor((d.getUTCMonth() + k) / 12);
    const m = (d.getUTCMonth() + k) % 12;
    const letter = ALL_MONTHS[m];
    if (!def.curve.months.includes(letter)) continue;
    if (pastFirstNotice(def, y, m, now)) continue;
    out.push({ symbol: `${def.id}${letter}${String(y % 100).padStart(2, "0")}.${def.curve.exch}`, label: `${MONTH_NAME[m]} ${y}`, month: `${y}-${String(m + 1).padStart(2, "0")}` });
  }
  return out;
}

/**
 * The contract months about a year out, for the front-to-12-month roll yield: for each of the first two listed months
 * (in case the first has expired), the listed month nearest twelve months after it, within 10 to 14 months. Pure.
 */
export function curveFarSymbols(def: CommodityDef, now: number): Array<{ symbol: string; label: string; month: string }> {
  if (!def.curve) return [];
  const near = curveSymbols(def, now, 2);
  const out: Array<{ symbol: string; label: string; month: string }> = [];
  for (const n of near) {
    const [y0, m0] = n.month.split("-").map(Number);
    const base = y0 * 12 + (m0 - 1);
    let best: { symbol: string; label: string; month: string; gap: number } | null = null;
    for (let k = 10; k <= 14; k++) {
      const t = base + k;
      const y = Math.floor(t / 12);
      const m = t % 12;
      const letter = ALL_MONTHS[m];
      if (!def.curve.months.includes(letter)) continue;
      if (!best || Math.abs(k - 12) < Math.abs(best.gap - 12)) best = { symbol: `${def.id}${letter}${String(y % 100).padStart(2, "0")}.${def.curve.exch}`, label: `${MONTH_NAME[m]} ${y}`, month: `${y}-${String(m + 1).padStart(2, "0")}`, gap: k };
    }
    if (best && !out.some((o) => o.symbol === best!.symbol)) out.push({ symbol: best.symbol, label: best.label, month: best.month });
  }
  return out;
}

/** Whole months between two "YYYY-MM" keys. */
const monthsBetween = (a: string, b: string): number => {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return yb * 12 + mb - (ya * 12 + ma);
};

/**
 * Front-to-12-month roll yield, annualised: (front ÷ far − 1) × 12 ÷ months apart. Above zero when the later month is
 * cheaper (backwardation: holding the front month and rolling it has earned the difference), below zero in contango.
 * Null unless the far month is 9 to 15 months after the front. Pure.
 */
export function rollYield(front: { price: number; month: string }, far: { price: number; month: string } | null): number | null {
  if (!far || !finite(front.price) || !finite(far.price) || front.price <= 0 || far.price <= 0) return null;
  const gap = monthsBetween(front.month, far.month);
  if (gap < 9 || gap > 15) return null;
  return round((front.price / far.price - 1) * (12 / gap));
}

export type CurvePoint = { symbol: string; label: string; price: number; date: string; month?: string };
export type Curve = {
  points: CurvePoint[];
  /** Second listed month against the first: (next / front) − 1. Above zero = contango, below = backwardation. */
  frontToNext: number | null;
  /** Fourth (or last) listed month against the first. */
  frontToFar: number | null;
  shape: "contango" | "backwardation" | "flat" | null;
  /** The contract about a year after the front, when one answered (round 2; older kept copies lack it). */
  far12?: CurvePoint | null;
  /** Annualised front-to-12-month roll yield (rollYield); null when no month about a year out answered. */
  roll12?: number | null;
  /** fresh1: true when this read did not answer for the market and the curve is the one kept from an earlier read. */
  kept?: boolean;
};

/**
 * fresh1 (2026-12-21): a read that answered for only some markets keeps each other market's earlier curve, marked
 * `kept`, while its newest month is priced within `maxDays` of now; older ones are dropped. The feed monitor's shape
 * finding of 2026-12-21 05:08 UTC was such a read: 18 of 30 markets answered within the step's budget, and the other 12
 * curves left the Commodities tab for two hours. Pure.
 */
export function keepMissingCurves(fresh: Readonly<Record<string, Curve>>, kept: Readonly<Record<string, Curve>> | null | undefined, now: number, maxDays = 6): Record<string, Curve> {
  const out: Record<string, Curve> = { ...fresh };
  for (const [id, c] of Object.entries(kept ?? {})) {
    if (out[id] || !c || !Array.isArray(c.points) || !c.points.length) continue;
    const newest = Math.max(...c.points.map((p) => Date.parse(`${p.date}T00:00:00Z`)).filter(Number.isFinite));
    if (Number.isFinite(newest) && now - newest <= maxDays * DAY) out[id] = { ...c, kept: true };
  }
  return out;
}

/** The live curve from a spark answer: the first four months that answered, each priced within six days of the newest. Pure. */
export function buildCurve(def: CommodityDef, closes: Map<string, Close[]>, now: number): Curve | null {
  const want = curveSymbols(def, now);
  const got = want
    .map((w) => {
      const bars = closes.get(w.symbol);
      const last = bars?.[bars.length - 1];
      return last ? { symbol: w.symbol, label: w.label, month: w.month, price: last.c, t: last.t } : null;
    })
    .filter((x): x is { symbol: string; label: string; month: string; price: number; t: number } => x != null);
  if (got.length < 2) return null;
  const newest = Math.max(...got.map((g) => g.t));
  const fresh = got.filter((g) => newest - g.t <= 6 * DAY).slice(0, 4);
  if (fresh.length < 2) return null;
  const front = fresh[0].price;
  const frontToNext = round(fresh[1].price / front - 1);
  const frontToFar = round(fresh[fresh.length - 1].price / front - 1);
  // The month about a year after the live front, priced within six days of the newest close.
  const far = curveFarSymbols(def, now)
    .map((w) => {
      const last = closes.get(w.symbol)?.[(closes.get(w.symbol)?.length ?? 0) - 1];
      return last && newest - last.t <= 6 * DAY ? { symbol: w.symbol, label: w.label, month: w.month, price: last.c, t: last.t } : null;
    })
    .filter((x): x is { symbol: string; label: string; month: string; price: number; t: number } => x != null)
    .map((x) => ({ x, gap: monthsBetween(fresh[0].month, x.month) }))
    .filter((f) => f.gap >= 9 && f.gap <= 15)
    .sort((a, b) => Math.abs(a.gap - 12) - Math.abs(b.gap - 12))[0]?.x ?? null;
  return {
    points: fresh.map((g) => ({ symbol: g.symbol, label: g.label, price: g.price, date: new Date(g.t).toISOString().slice(0, 10), month: g.month })),
    frontToNext,
    frontToFar,
    shape: Math.abs(frontToNext) < 0.001 ? "flat" : frontToNext > 0 ? "contango" : "backwardation",
    far12: far ? { symbol: far.symbol, label: far.label, price: far.price, date: new Date(far.t).toISOString().slice(0, 10), month: far.month } : null,
    roll12: far ? rollYield({ price: front, month: fresh[0].month }, far) : null,
  };
}

export type Season = {
  /** 0 = January. */
  month: number;
  /** Years with a full month of data. */
  years: number;
  /** Average change over the calendar month. */
  avg: number | null;
  median: number | null;
  /** Share of those years the month ended higher than it began. */
  upShare: number | null;
};

/**
 * Each calendar month's last daily close, stamped on the 1st of that month (UTC noon). Yahoo's own monthly bars for
 * futures skip whole months (the 2026-12-06 answer for CL=F had 103 bars over ten years), so months are built from
 * daily closes instead. Pure.
 */
export function monthEnds(daily: Close[]): Close[] {
  const by = new Map<number, Close>();
  for (const b of daily) {
    if (!b || !finite(b.t) || !finite(b.c) || b.c <= 0) continue;
    const d = new Date(b.t);
    const key = d.getUTCFullYear() * 12 + d.getUTCMonth();
    const had = by.get(key);
    if (!had || had.t < b.t) by.set(key, b);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([key, b]) => ({ t: Date.UTC(Math.floor(key / 12), key % 12, 1, 12), c: b.c }));
}

/**
 * Calendar-month changes from month-end closes stamped on the 1st (monthEnds). A month is counted only when the month
 * before it has a close too. The month still running (the one `now` is in) is left out. Pure. Descriptive only: an
 * average of past Decembers says nothing tested about the next one.
 */
export function seasonality(monthly: Close[], month: number, now: number): Season {
  const cur = new Date(now);
  const curKey = cur.getUTCFullYear() * 12 + cur.getUTCMonth();
  const bars = monthly
    .filter((b) => b && finite(b.t) && finite(b.c) && b.c > 0)
    .map((b) => ({ key: new Date(b.t + 3 * DAY).getUTCFullYear() * 12 + new Date(b.t + 3 * DAY).getUTCMonth(), c: b.c }))
    .filter((b) => b.key < curKey);
  const byKey = new Map(bars.map((b) => [b.key, b.c]));
  const changes: number[] = [];
  for (const b of bars) {
    if (b.key % 12 !== month) continue;
    const prev = byKey.get(b.key - 1);
    if (prev) changes.push(b.c / prev - 1);
  }
  if (!changes.length) return { month, years: 0, avg: null, median: null, upShare: null };
  const sorted = [...changes].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return {
    month,
    years: changes.length,
    avg: round(changes.reduce((s, x) => s + x, 0) / changes.length),
    median: round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2),
    upShare: round(changes.filter((x) => x > 0).length / changes.length, 3),
  };
}

// ------------------------------------------------------------------ spreads

export type SpreadStat = {
  id: "crack" | "crush" | "goldSilver" | "soyCorn";
  name: string;
  unit: string;
  value: number;
  date: string;
  yearAgo: number | null;
  lo52: number | null;
  hi52: number | null;
  /** Place in the 52-week range, 0 = low, 1 = high. */
  place52: number | null;
  avg52: number | null;
  /** The parts and their prices on that day. */
  legs: string;
};

const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Days on which every leg has a close, oldest first. */
function aligned(legs: Close[][]): Array<{ day: string; t: number; v: number[] }> {
  const maps = legs.map((l) => new Map(l.map((b) => [dayKey(b.t), b])));
  const out: Array<{ day: string; t: number; v: number[] }> = [];
  for (const [d, b] of maps[0]) {
    const v = maps.map((m) => m.get(d)?.c);
    if (v.every(finite)) out.push({ day: d, t: b.t, v: v as number[] });
  }
  return out.sort((a, b) => a.t - b.t);
}

function spreadStat(id: SpreadStat["id"], name: string, unit: string, rows: Array<{ day: string; t: number; v: number[] }>, f: (v: number[]) => number, legs: (v: number[]) => string, dp: number): SpreadStat | null {
  if (!rows.length) return null;
  const series = rows.map((r) => ({ t: r.t, day: r.day, x: f(r.v), v: r.v })).filter((r) => finite(r.x));
  if (!series.length) return null;
  const last = series[series.length - 1];
  const year = series.filter((s) => s.t >= last.t - 365 * DAY);
  const span = year.length >= 2 && year[0].t <= last.t - 300 * DAY;
  const lo = Math.min(...year.map((s) => s.x));
  const hi = Math.max(...year.map((s) => s.x));
  const ago = series.filter((s) => s.t <= last.t - 358 * DAY).pop();
  const r = (x: number) => round(x, dp);
  return {
    id,
    name,
    unit,
    value: r(last.x),
    date: last.day,
    yearAgo: ago && last.t - ago.t <= 372 * DAY ? r(ago.x) : null,
    lo52: span ? r(lo) : null,
    hi52: span ? r(hi) : null,
    place52: span && hi > lo ? round((last.x - lo) / (hi - lo), 3) : null,
    avg52: span ? r(year.reduce((s, x) => s + x.x, 0) / year.length) : null,
    legs: legs(last.v),
  };
}

/**
 * Four spreads from the front-month closes, by day:
 *   3-2-1 crack: (2 × RBOB + 1 × heating oil, each $/gal × 42) − 3 × WTI, divided by 3, in $ a barrel;
 *   soybean board crush: meal $/short ton × 0.022 + oil cents/lb × 0.11 − beans cents/bu ÷ 100, in $ a bushel
 *     (a 60 lb bushel yields about 44 lb of meal and 11 lb of oil);
 *   gold/silver: ounces of silver one ounce of gold buys;
 *   soybeans/corn: the price ratio of the two front months.
 * Front months can roll on different days, so a ratio can jump on a roll. Pure.
 */
export function buildSpreads(closes: Map<string, Close[]>): SpreadStat[] {
  const g = (s: string) => closes.get(s) ?? [];
  const out: Array<SpreadStat | null> = [
    spreadStat("crack", "3-2-1 crack spread (refining margin)", "$ a barrel", aligned([g("CL=F"), g("RB=F"), g("HO=F")]), ([cl, rb, ho]) => (2 * rb * 42 + ho * 42 - 3 * cl) / 3, ([cl, rb, ho]) => `WTI $${cl.toFixed(2)}, RBOB $${rb.toFixed(4)}, heating oil $${ho.toFixed(4)}`, 2),
    spreadStat("crush", "Soybean board crush (processing margin)", "$ a bushel", aligned([g("ZS=F"), g("ZM=F"), g("ZL=F")]), ([zs, zm, zl]) => zm * 0.022 + zl * 0.11 - zs / 100, ([zs, zm, zl]) => `beans ${zs.toFixed(2)}¢, meal $${zm.toFixed(1)}, oil ${zl.toFixed(2)}¢`, 3),
    spreadStat("goldSilver", "Gold/silver ratio", "ounces of silver per ounce of gold", aligned([g("GC=F"), g("SI=F")]), ([gc, si]) => gc / si, ([gc, si]) => `gold $${gc.toFixed(1)}, silver $${si.toFixed(3)}`, 2),
    spreadStat("soyCorn", "Soybean/corn price ratio", "ratio", aligned([g("ZS=F"), g("ZC=F")]), ([zs, zc]) => zs / zc, ([zs, zc]) => `beans ${zs.toFixed(2)}¢, corn ${zc.toFixed(2)}¢`, 3),
  ];
  return out.filter((x): x is SpreadStat => x != null);
}

export type PriceRow = {
  id: string; changes: Changes; /** Change since the last close of the previous calendar year (round 2). */ ytd?: number | null;
  /** e2e6 (2026-12-25-e2e6-futures-rolls-kept-joined): earlier contract rolls laid on the closes from the kept log (roll-log.ts). Absent when none was. */
  rollsJoined?: RollJoin[];
};

/**
 * Change since the last close of the previous calendar year (UTC dates): null when the closes do not reach back to a
 * close within the last seven days of that year. Pure.
 */
export function yearToDate(bars: Close[]): number | null {
  const ok = bars.filter((b) => b && finite(b.t) && finite(b.c) && b.c > 0).sort((a, b) => a.t - b.t);
  const last = ok[ok.length - 1];
  if (!last) return null;
  const yearStart = Date.UTC(new Date(last.t).getUTCFullYear(), 0, 1);
  const base = ok.filter((b) => b.t < yearStart).pop();
  if (!base || yearStart - base.t > 7 * DAY) return null;
  return round(last.c / base.c - 1);
}

/** A symbol's latest print from a one-day spark answer: price, Yahoo's previous close, trade time (ms). */
export type SparkPrint = { price: number; prev: number | null; at: number | null };

/** Each symbol's latest print from a spark answer (range=1d): the meta's price, previous close and trade time. Pure. */
export function parseSparkPrints(json: unknown): Map<string, SparkPrint> {
  const out = new Map<string, SparkPrint>();
  const result = (json as { spark?: { result?: unknown } } | null)?.spark?.result;
  if (!Array.isArray(result)) return out;
  for (const row of result as Array<{ symbol?: unknown; response?: Array<{ meta?: { regularMarketPrice?: unknown; chartPreviousClose?: unknown; previousClose?: unknown; regularMarketTime?: unknown } }> }>) {
    const sym = typeof row?.symbol === "string" ? row.symbol : "";
    const meta = row?.response?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    if (!sym || !finite(price) || price <= 0) continue;
    const prev = finite(meta?.chartPreviousClose) && meta.chartPreviousClose > 0 ? meta.chartPreviousClose : finite(meta?.previousClose) && meta.previousClose > 0 ? meta.previousClose : null;
    const at = finite(meta?.regularMarketTime) ? meta.regularMarketTime * 1000 : null;
    out.set(sym, { price, prev, at });
  }
  return out;
}

/**
 * Each commodity's changes from its year of daily closes (bad prints dropped by the shared filter). Pure.
 * With `prints` (commodities3): a continuous future that rolled to the next contract at its newest bar is joined at the
 * exchange's previous close (tab-extras joinLastRoll), so corn's December-to-March step on 2026-12-14 is not a +4.6% day.
 * The previous close is the board's rule (futures-prior.ts): Yahoo's own while the session trades, then the kept one. When
 * neither is known the day change is left out and marked (e2e14): across a roll the bars' own step is not the day's.
 */
export function priceRows(closes: Map<string, Close[]>, prints?: ReadonlyMap<string, SparkPrint> | null, now: number = Date.now(), kept?: SessionPrevs | null, rolls?: RollLog | null): PriceRow[] {
  return COMMODITIES.map((c) => {
    // e2e6 (2026-12-25-e2e6-futures-rolls-kept-joined): the rolls found on earlier reads, laid on before today's is looked for.
    const logged = applyKeptJoins(cleanBars(closes.get(c.yahoo) ?? []).bars, rolls?.[c.yahoo]);
    const clean = logged.bars;
    const p = prints?.get(c.yahoo);
    const over = p != null && sessionOver(p.at, now);
    const prior = p && p.at != null ? (over ? keptPrior(c.yahoo, p.at, kept ?? {}) : p.prev) : null;
    const roll = p && prior ? joinLastRoll(clean, { price: p.price, change: p.price / prior - 1 }) : null;
    const bars = roll?.join ? roll.bars : clean;
    const whole = changesFrom(bars);
    const changes: Changes = over && prior == null ? { ...whole, d1: null, d1Unknown: true } : whole;
    return { id: c.id, changes: roll?.join ? { ...changes, rollJoin: roll.join } : changes, ytd: yearToDate(bars), ...(logged.laid.length ? { rollsJoined: logged.laid } : {}) };
  });
}

// ------------------------------------------------------------------ CFTC

export const CFTC_PAGE = "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm";

const COT_COLS = [
  "report_date_as_yyyy_mm_dd",
  "cftc_contract_market_code",
  "open_interest_all",
  "m_money_positions_long_all",
  "m_money_positions_short_all",
  "prod_merc_positions_long",
  "prod_merc_positions_short",
  "swap_positions_long_all",
  "swap__positions_short_all",
];

/** One request: every market's weekly rows since `from` (YYYY-MM-DD), newest first. */
export function commodityCotUrl(from: string): string {
  const codes = [...new Set(COMMODITIES.map((c) => c.cftc).filter((x): x is string => !!x))];
  const p = new URLSearchParams({
    $select: COT_COLS.join(","),
    $where: `report_date_as_yyyy_mm_dd>='${from}' AND cftc_contract_market_code in(${codes.map((c) => `'${c}'`).join(",")})`,
    $order: "report_date_as_yyyy_mm_dd DESC",
    $limit: "5000",
  });
  return `https://publicreporting.cftc.gov/resource/${CFTC_DISAGGREGATED_DATASET}.json?${p.toString()}`;
}

export type CotRead = {
  code: string;
  date: string;
  openInterest: number | null;
  /** Managed money (hedge funds, CTAs) long minus short, contracts. */
  mmNet: number;
  mmNetShare: number | null;
  mmChange: number | null;
  /** Share of the weeks read with a lower managed-money net (0 = lowest in the span, 1 = highest). */
  mmPercentile: number | null;
  /** Producers, merchants, processors and users (commercial hedgers) long minus short. */
  prodNet: number | null;
  prodChange: number | null;
  /** Swap dealers long minus short. */
  swapNet: number | null;
  weeks: number;
  firstDate: string;
};

/** Each market's newest week, its change on the week and the place of managed money's net in the weeks read. Pure. */
export function parseCommodityCot(json: unknown): CotRead[] | null {
  if (!Array.isArray(json)) return null;
  type W = { date: string; mm: number; oi: number | null; prod: number | null; swap: number | null };
  const by = new Map<string, W[]>();
  for (const r of json as Array<Record<string, unknown>>) {
    const code = typeof r?.cftc_contract_market_code === "string" ? r.cftc_contract_market_code.trim() : "";
    const date = typeof r?.report_date_as_yyyy_mm_dd === "string" ? r.report_date_as_yyyy_mm_dd.slice(0, 10) : "";
    const l = num(r?.m_money_positions_long_all);
    const s = num(r?.m_money_positions_short_all);
    if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(date) || l == null || s == null) continue;
    const pl = num(r?.prod_merc_positions_long);
    const ps = num(r?.prod_merc_positions_short);
    const sl = num(r?.swap_positions_long_all);
    const ss = num(r?.swap__positions_short_all);
    const list = by.get(code) ?? [];
    if (!list.some((w) => w.date === date)) list.push({ date, mm: l - s, oi: num(r?.open_interest_all), prod: pl != null && ps != null ? pl - ps : null, swap: sl != null && ss != null ? sl - ss : null });
    by.set(code, list);
  }
  const out: CotRead[] = [];
  for (const [code, xs] of by) {
    xs.sort((a, b) => b.date.localeCompare(a.date));
    const [a, prev] = xs;
    // e2e6: "on the week" only against the report exactly seven days before (a missed week is not a week's change).
    const b = prev && Date.parse(`${a.date}T00:00:00Z`) - Date.parse(`${prev.date}T00:00:00Z`) === 7 * 86_400_000 ? prev : undefined;
    const below = xs.filter((x) => x.mm < a.mm).length;
    out.push({
      code,
      date: a.date,
      openInterest: a.oi,
      mmNet: a.mm,
      mmNetShare: a.oi ? round(a.mm / a.oi, 3) : null,
      mmChange: b ? a.mm - b.mm : null,
      mmPercentile: xs.length >= 20 ? round(below / (xs.length - 1), 3) : null,
      prodNet: a.prod,
      prodChange: b && a.prod != null && b.prod != null ? a.prod - b.prod : null,
      swapNet: a.swap,
      weeks: xs.length,
      firstDate: xs[xs.length - 1].date,
    });
  }
  return out.length ? out.sort((x, y) => x.code.localeCompare(y.code)) : null;
}
