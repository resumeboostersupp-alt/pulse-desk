// The Commodities tab's overview table and its small sums (round 2, 2026-12-07). Pure: the page and the tests share
// it. Every column comes from figures the tab already reads (Yahoo daily closes and listed months, CFTC weekly
// positions, ten years of month-ends); nothing here asks a host. Every figure is context: none is a forecast, and none
// is used in any score.
import { COMMODITIES, type CommodityDef, type CommodityGroup, type CotRead, type Curve, type PriceRow, type Season } from "./outside/commodities.ts";
import { D1_UNKNOWN, type RollJoin } from "./tab-extras.ts";

const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const DAY = 86400_000;
const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

export type OverviewRow = {
  id: string;
  name: string;
  group: CommodityGroup;
  yahoo: string;
  unit: string;
  dp: number;
  /** Last daily close and its time (ms); the page replaces the price with the live stream's while it trades. */
  price: number | null;
  lastAt: number | null;
  d1: number | null;
  w1: number | null;
  m1: number | null;
  ytd: number | null;
  y1: number | null;
  lo52: number | null;
  hi52: number | null;
  place52: number | null;
  shape: Curve["shape"];
  /** Annualised front-to-12-month roll yield (positive = backwardation). */
  roll12: number | null;
  rollMonths: string | null;
  /** Managed money's net as a share of the three years of weeks read with a lower net (0 to 1). */
  cotPct: number | null;
  cotDate: string | null;
  cotWeeks: number | null;
  /** Median change over this calendar month in past years, and how many years. */
  seasonMedian: number | null;
  seasonYears: number;
  /** The front-month series rolled to the next contract at its newest bar and was joined there (commodities3). */
  rollJoin: RollJoin | null;
  /** commodities4: why the row's changes are empty, when they are (shown on the row). */
  emptyWhy: string | null;
};

/**
 * commodities4: the reason a row with a price has no day, week, month or year change, in a few words for the row.
 * The 2026-12-20 live check had cocoa's last price with every change blank and no reason. Pure.
 */
export function emptyWhy(c: { price?: number | null; barOff?: boolean; closes?: number; d1?: number | null; w1?: number | null; d1Unknown?: true } | null | undefined): string | null {
  if (c?.d1Unknown) return D1_UNKNOWN.text;
  if (!c || !ok(c.price) || ok(c.d1) || ok(c.w1)) return null;
  if (c.barOff) return "no changes: Yahoo's daily closes are off its price";
  if ((c.closes ?? 0) < 2) return "no changes: too few daily closes";
  return "no changes: no close a day or a week back";
}

export type OverviewInputs = {
  rows: PriceRow[] | null;
  curves: Record<string, Curve> | null;
  cot: CotRead[] | null;
  seasons: Record<string, Season[]> | null;
  now: number;
};

/** One row per commodity, in the tab's own order, with "null" for anything not read. Pure. */
export function overviewRows(x: OverviewInputs, defs: CommodityDef[] = COMMODITIES): OverviewRow[] {
  const month = new Date(x.now).getUTCMonth();
  return defs.map((d) => {
    const r = x.rows?.find((p) => p.id === d.id);
    const c = r?.changes;
    const curve = x.curves?.[d.id] ?? null;
    const k = d.cftc ? (x.cot?.find((q) => q.code === d.cftc) ?? null) : null;
    const s = x.seasons?.[d.id]?.[month] ?? null;
    return {
      id: d.id,
      name: d.name,
      group: d.group,
      yahoo: d.yahoo,
      unit: d.unit,
      dp: d.dp,
      price: c && ok(c.price) ? c.price : null,
      lastAt: c && ok(c.lastAt) ? c.lastAt : null,
      d1: c?.d1 ?? null,
      rollJoin: c?.rollJoin ?? null,
      w1: c?.w1 ?? null,
      m1: c?.m1 ?? null,
      ytd: r?.ytd ?? null,
      y1: c?.y1 ?? null,
      lo52: c?.lo52 ?? null,
      hi52: c?.hi52 ?? null,
      place52: c?.place52 ?? null,
      shape: curve?.shape ?? null,
      roll12: ok(curve?.roll12) ? curve!.roll12! : null,
      rollMonths: curve?.far12 && curve.points[0] ? `${curve.points[0].label} to ${curve.far12.label}` : null,
      cotPct: k && ok(k.mmPercentile) ? k.mmPercentile : null,
      cotDate: k?.date ?? null,
      cotWeeks: k?.weeks ?? null,
      seasonMedian: s && s.years ? s.median : null,
      seasonYears: s?.years ?? 0,
      emptyWhy: emptyWhy(c),
    };
  });
}

/** Below this annualised roll (0.5% a year) a year-out curve reads flat. */
export const FLAT_ROLL = 0.005;
const SHAPE_WORD = { backwardation: "Backw.", contango: "Contango", flat: "Flat" } as const;

/**
 * commodities4: the overview's Curve cell. Before, its word came from the next listed month against the front while its
 * number was the roll to the month about a year out, so the two could disagree ("Backw. −20.7%" on natural gas in
 * December: January above February, but next January dearer). Now the word and the number describe the same pair of
 * months: with a month a year out, the word is that roll's sign (positive = backwardation); the next month's shape is
 * named beside it only when it reads the other way. Without one, the word is the next month's shape and says so. Pure.
 */
export function curveWords(shape: Curve["shape"], roll12: number | null): { word: string | null; near: string | null } {
  if (ok(roll12)) {
    const year = Math.abs(roll12) < FLAT_ROLL ? "flat" : roll12 > 0 ? "backwardation" : "contango";
    return { word: SHAPE_WORD[year], near: shape && shape !== year ? `next month ${shape === "backwardation" ? "backw." : shape}` : null };
  }
  return shape ? { word: SHAPE_WORD[shape], near: "next month" } : { word: null, near: null };
}

export type SortKey = "name" | "d1" | "w1" | "m1" | "ytd" | "y1" | "place52" | "roll12" | "cotPct" | "seasonMedian";

/** Rows sorted on one column; rows without a figure always go last, whichever way the sort runs. Pure. */
export function sortRows(rows: OverviewRow[], key: SortKey, dir: "asc" | "desc"): OverviewRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === "name") return sign * a.name.localeCompare(b.name);
    const x = a[key];
    const y = b[key];
    if (!ok(x) && !ok(y)) return 0;
    if (!ok(x)) return 1;
    if (!ok(y)) return -1;
    return sign * (x - y);
  });
}

/**
 * Heat for one cell: −3 to 3 by the value's size against the column's largest absolute value (thirds), 0 for a
 * missing or zero value. `centre` shifts columns that are not centred on zero (the 52-week place and the CFTC
 * percentile run 0 to 1, centred on 0.5). Pure.
 */
export function heatLevel(x: number | null | undefined, maxAbs: number, centre = 0): number {
  if (!ok(x) || !ok(maxAbs) || maxAbs <= 0) return 0;
  const v = x - centre;
  if (v === 0) return 0;
  const step = Math.min(3, Math.ceil((Math.abs(v) / maxAbs) * 3));
  return v > 0 ? step : -step;
}

/** The largest absolute distance from `centre` in a column (0 when the column is empty). Pure. */
export function columnMax(rows: OverviewRow[], key: Exclude<SortKey, "name">, centre = 0): number {
  return rows.reduce((m, r) => (ok(r[key]) ? Math.max(m, Math.abs((r[key] as number) - centre)) : m), 0);
}

/**
 * pipeline8: the contract the card's headline close belongs to, when it is not the month its curve starts from. Yahoo's
 * front-month series moves on before the nearest contract stops trading (Brent on 2026-12-18: 87.80, the March contract,
 * over a curve starting at February's 90.02), so two right prices read as a mismatch. Named only when that day's close
 * equals exactly one listed month's price; null otherwise. Pure.
 */
export function headlineContract(points: ReadonlyArray<{ label: string; price: number; date: string }> | null | undefined, price: number | null | undefined, closeDay: string | null | undefined): string | null {
  if (!points?.length || !ok(price) || !closeDay) return null;
  const same = points.filter((p) => p.date === closeDay && Math.abs(p.price - price) < 1e-6 * Math.max(1, Math.abs(price)));
  return same.length === 1 && same[0] !== points[0] ? same[0].label : null;
}

// ---------------------------------------------------------------- spot and future

/** The weekdays of one month (UTC dates), excluding the holidays given ("YYYY-MM-DD"). */
function businessDays(year: number, month: number, holidays: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let d = 1; d <= 31; d++) {
    const t = Date.UTC(year, month, d);
    const dt = new Date(t);
    if (dt.getUTCMonth() !== month) break;
    const wd = dt.getUTCDay();
    const iso = dt.toISOString().slice(0, 10);
    if (wd !== 0 && wd !== 6 && !holidays.has(iso)) out.push(iso);
  }
  return out;
}

/**
 * The COMEX contract Yahoo's continuous gold or silver future most likely follows, and its last trading day: Yahoo
 * moves to the next active month before first notice (the last business day of the month before delivery), so the
 * front is the first listed month whose first notice day is still ahead. The last trading day is the third-last
 * business day of the delivery month (COMEX's rule for gold and silver). Weekends only are skipped here, so a date
 * can be a day off around a holiday. Pure. `months` are CME month letters ("GJMQVZ").
 */
export function frontContract(months: string, now: number, holidays: ReadonlySet<string> = new Set()): { month: string; label: string; lastTrade: string } | null {
  const L = "FGHJKMNQUVXZ";
  const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const d = new Date(now);
  for (let k = 0; k < 15; k++) {
    const y = d.getUTCFullYear() + Math.floor((d.getUTCMonth() + k) / 12);
    const m = (d.getUTCMonth() + k) % 12;
    if (!months.includes(L[m])) continue;
    const prev = businessDays(m === 0 ? y - 1 : y, m === 0 ? 11 : m - 1, holidays);
    const firstNotice = prev[prev.length - 1];
    if (!firstNotice || Date.parse(`${firstNotice}T22:00:00Z`) <= now) continue;
    const own = businessDays(y, m, holidays);
    const lastTrade = own[own.length - 3];
    if (!lastTrade) continue;
    return { month: `${y}-${String(m + 1).padStart(2, "0")}`, label: `${NAMES[m]} ${y}`, lastTrade };
  }
  return null;
}

export type Basis = { dollars: number; pct: number; annualised: number | null; days: number | null };

/** The widest gap between the future's and spot's price times at which their difference is shown (dataaudit2 M6). */
export const BASIS_SYNC_MS = 30 * 60_000;

/**
 * Whether the future's and spot's prices are from about the same time. The future falls back to the page's stored
 * price when its stream is quiet; a day-old close against a live spot price is a day's move, not the cost of carry.
 */
export function basisInSync(futureAt: number | null | undefined, spotAt: number | null | undefined, maxMs = BASIS_SYNC_MS): boolean {
  return futureAt != null && spotAt != null && Number.isFinite(futureAt) && Number.isFinite(spotAt) && Math.abs(futureAt - spotAt) <= maxMs;
}

/**
 * Future minus spot, in dollars and as a share of spot, and that share annualised over the days to the contract's last
 * trading day (null when fewer than 5 days remain, where annualising would blow up a few cents). Pure.
 */
export function basis(future: number | null | undefined, spot: number | null | undefined, lastTrade: string | null, now: number): Basis | null {
  if (!ok(future) || !ok(spot) || future <= 0 || spot <= 0) return null;
  const pct = future / spot - 1;
  const end = lastTrade ? Date.parse(`${lastTrade}T18:30:00Z`) : NaN;
  const days = Number.isFinite(end) ? (end - now) / DAY : null;
  return {
    dollars: round(future - spot, 4),
    pct: round(pct, 6),
    annualised: days != null && days >= 5 ? round(pct * (365 / days), 6) : null,
    days: days != null ? Math.max(0, Math.round(days)) : null,
  };
}

// ---------------------------------------------------------------- weather for gas demand

export type OutlookTally = { above: number; near: number; below: number; equal: number; stations: number };

/** How many of the stations read have each tilt in one CPC temperature outlook. Pure. */
export function outlookTally(at: Array<{ category: "above" | "near" | "below" | null; prob: number | null } | undefined>): OutlookTally {
  const t: OutlookTally = { above: 0, near: 0, below: 0, equal: 0, stations: 0 };
  for (const a of at) {
    if (!a) continue;
    t.stations++;
    if (a.category === "above") t.above++;
    else if (a.category === "below") t.below++;
    else if (a.category === "near") t.near++;
    else t.equal++;
  }
  return t;
}

/** Plain words for a tally, for heating demand in winter (Nov to Mar) and cooling demand in summer (Jun to Sep). */
export function gasDemandWords(t: OutlookTally, month: number): string {
  if (!t.stations) return "–";
  const lean = t.below > t.above ? "colder than normal" : t.above > t.below ? "warmer than normal" : "no clear tilt";
  const winter = month >= 10 || month <= 2;
  const summer = month >= 5 && month <= 8;
  const why = lean === "no clear tilt" ? "" : winter ? (lean.startsWith("colder") ? " (in winter, cold raises heating demand for gas)" : " (in winter, warmth lowers heating demand for gas)") : summer ? (lean.startsWith("warmer") ? " (in summer, heat raises power demand for gas)" : " (in summer, cool weather lowers power demand for gas)") : "";
  return `${t.above} of ${t.stations} stations lean warmer, ${t.below} colder, ${t.near + t.equal} near normal or equal chances: ${lean}${why}. Context, not a prediction.`;
}
