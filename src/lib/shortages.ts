// Potential shortages (Commodities tab, 2026-12-12; research/shortages-design.md). Pure: no request and no store.
//
// For each commodity a TIGHTNESS score, 0 to 100 (50 = normal, higher = tighter), built from stated parts. Each part
// is one reading the site already keeps, put on a fixed scale that was written down (and registered) before any
// outcome was looked at: inventories against the same week's five-year average, stocks-to-use against the prior
// years in the same USDA report, the futures curve (the market paying up for prompt supply), price against its
// 52-week range, who holds the contracts, supply-shock headlines on file, and US drought. The score is the weighted
// mean of the parts that have a fresh figure. It describes the present; whether it says anything about the next
// price is the registered tests 2026-12-12-shortage-tightness-history and 2026-12-12-shortage-tightness-forward,
// and until one passes every reading is shown as untested.
//
// FROZEN for the forward record: PART_WEIGHTS, the scale in each part function, LEVEL_CUTS, MAX_AGE_DAYS and the
// level rule in rowFor(). A change to any of them is a new register entry.
import type { CommodityDef } from "./outside/commodities.ts";
import type { CotRead, Curve } from "./outside/commodities.ts";
import type { BalanceSheet, GasStorage, MeatSheet, WeeklyStat } from "./outside/commodity-supply.ts";
import type { Changes } from "./tab-extras.ts";
import { signedMinus } from "./signed-text.ts";

export const REGISTER_HISTORY = "2026-12-12-shortage-tightness-history";
export const REGISTER_FORWARD = "2026-12-12-shortage-tightness-forward";

const DAY = 86_400_000;
const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
export const clamp = (x: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, x));
const r1 = (x: number) => Math.round(x * 10) / 10;
const minus = (x: number, d = 1) => `${signedMinus(x, d, { plus: false })}`;
const signed = (x: number, d = 1) => `${signedMinus(x, d)}`;

export type PartId = "inventories" | "stocksToUse" | "curve" | "price" | "positioning" | "shocks" | "weather" | "reliance";

/** Fixed weights. A market has inventories or stocks-to-use, never both; "reliance" is on the minerals rows only. */
export const PART_WEIGHTS: Record<PartId, number> = { inventories: 30, stocksToUse: 30, curve: 25, price: 15, positioning: 10, shocks: 15, weather: 5, reliance: 20 };
export const PART_LABELS: Record<PartId, string> = {
  inventories: "Inventories",
  stocksToUse: "Stocks against use",
  curve: "Futures curve",
  price: "Price",
  positioning: "Positioning",
  shocks: "Supply shocks on file",
  weather: "Weather",
  reliance: "Import reliance and concentration",
};
/** Parts that measure the physical market. A level word needs three parts, or two with one of these among them. */
export const PHYSICAL: readonly PartId[] = ["inventories", "stocksToUse"];
/** Parts that only say the market already agrees. A row scoring on these alone cannot read above "Tightening". */
export const MARKET_ONLY: readonly PartId[] = ["price", "positioning"];
/** A part older than this many days is shown as stale and left out of the score. */
export const MAX_AGE_DAYS: Record<PartId, number> = { inventories: 16, stocksToUse: 45, curve: 6, price: 6, positioning: 16, shocks: 3, weather: 16, reliance: 500 };

export type Level = "Normal" | "Tightening" | "Tight" | "Shortage signals";
export const LEVELS: readonly Level[] = ["Normal", "Tightening", "Tight", "Shortage signals"];
/** Under 55 Normal; 55 to under 65 Tightening; 65 to under 75 Tight; 75 and over Shortage signals. */
export const LEVEL_CUTS = { tightening: 55, tight: 65, shortage: 75 } as const;
export const levelOf = (score: number): Level => (score >= LEVEL_CUTS.shortage ? "Shortage signals" : score >= LEVEL_CUTS.tight ? "Tight" : score >= LEVEL_CUTS.tightening ? "Tightening" : "Normal");

export type Part = {
  id: PartId;
  label: string;
  weight: number;
  /** 0 to 100, 50 = normal; null when there is no figure. */
  score: number | null;
  /** The figure as shown. */
  figure: string;
  /** How it compares, in words. */
  detail: string;
  /** A clause for the row's one-sentence reason ("US crude stocks are 6.1% below ..."). */
  clause: string;
  /** What would ease it. */
  ease: string;
  source: string;
  /** The figure's own date (YYYY-MM-DD). */
  asOf: string | null;
  ageDays: number | null;
  /** Too old to score (MAX_AGE_DAYS). */
  stale: boolean;
  /** Why there is no figure, when there is none. */
  missing?: string;
};

const ageOf = (asOf: string | null, now: number): number | null => {
  if (!asOf) return null;
  const t = Date.parse(asOf.length === 10 ? `${asOf}T00:00:00Z` : asOf);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / DAY)) : null;
};

function part(id: PartId, now: number, x: { score: number; figure: string; detail: string; clause: string; ease: string; source: string; asOf: string | null }): Part {
  const ageDays = ageOf(x.asOf, now);
  const stale = ageDays == null || ageDays > MAX_AGE_DAYS[id];
  return { id, label: PART_LABELS[id], weight: PART_WEIGHTS[id], ...x, score: r1(clamp(x.score)), ageDays, stale };
}
export const missingPart = (id: PartId, why: string): Part => ({ id, label: PART_LABELS[id], weight: PART_WEIGHTS[id], score: null, figure: "–", detail: "", clause: "", ease: "", source: "", asOf: null, ageDays: null, stale: false, missing: why });

// ------------------------------------------------------------------ the parts (fixed scales)

/** 12.5% below the five-year average for the week = 100; 12.5% above = 0. */
export const inventoryScore = (pctVsAvg: number) => clamp(50 - 4 * pctVsAvg);

/**
 * Inventories: a weekly stock against the same week's five-year average, and, where EIA publishes it, days of supply
 * against the same. The part's score is the mean of the two. `what` names the stock ("US crude stocks").
 */
export function inventoriesPart(now: number, what: string, stock: Pick<WeeklyStat, "date" | "value" | "avg5" | "min5" | "max5" | "years5" | "weekChange"> | null | undefined, days: Pick<WeeklyStat, "date" | "value" | "avg5"> | null | undefined, unit: "kb" | "Bcf" = "kb"): Part {
  if (!stock || !ok(stock.value) || !ok(stock.avg5) || stock.avg5 <= 0) return missingPart("inventories", `${what}: no weekly figure with a five-year average on file`);
  const pct = (stock.value / stock.avg5 - 1) * 100;
  const scores = [inventoryScore(pct)];
  let daysText = "";
  let daysClause = "";
  if (days && ok(days.value) && ok(days.avg5) && days.avg5 > 0 && Math.abs((ageOf(days.date, now) ?? 99) - (ageOf(stock.date, now) ?? 0)) <= 8) {
    const dp = (days.value / days.avg5 - 1) * 100;
    scores.push(inventoryScore(dp));
    daysText = `; ${days.value.toFixed(1)} days of supply against ${days.avg5.toFixed(1)} (${signed(dp)}%)`;
    daysClause = ` and cover ${days.value.toFixed(1)} days of use against a usual ${days.avg5.toFixed(1)}`;
  }
  const place = ok(stock.min5) && ok(stock.max5) && stock.max5 > stock.min5 ? (stock.value - stock.min5) / (stock.max5 - stock.min5) : null;
  const placeText = place == null ? "" : place < 0 ? "; below every one of those five years" : place > 1 ? "; above every one of those five years" : `; ${Math.round(place * 100)}% of the way from the lowest to the highest of those years`;
  const shown = unit === "kb" ? `${(stock.value / 1000).toFixed(1)} M bbl` : `${Math.round(stock.value).toLocaleString("en-US")} Bcf`;
  const dir = pct < 0 ? "below" : "above";
  return part("inventories", now, {
    score: scores.reduce((s, x) => s + x, 0) / scores.length,
    figure: `${signed(pct)}% vs 5-year average`,
    detail: `${what} ${shown}, ${Math.abs(pct).toFixed(1)}% ${dir} the ${stock.years5} average for this week${placeText}${daysText}`,
    clause: `${what} are ${Math.abs(pct).toFixed(1)}% ${dir} the five-year average for this week${daysClause}`,
    ease: "stock builds back toward the five-year average in the next weekly report",
    source: "EIA weekly",
    asOf: stock.date,
  });
}

/** 40% below the mean of the prior years in the report = 100; 40% above = 0. */
export const stocksToUseScore = (pctVsPrior: number) => clamp(50 - 1.25 * pctVsPrior);

/** Stocks-to-use: the newest projection against the mean of the earlier marketing years in the same WASDE. */
export function stocksToUsePart(now: number, sheet: BalanceSheet | null | undefined, reportDate: string | null): Part {
  if (!sheet) return missingPart("stocksToUse", "no USDA balance sheet on file");
  const cols = sheet.cols.filter((c) => ok(c.stocksToUse));
  // The report repeats the newest year twice (last month's projection, this month's): the last column is this month's.
  const cur = cols[cols.length - 1];
  const year = (l: string) => l.match(/\d{4}\/\d{2}/)?.[0] ?? l;
  const prior = cols.filter((c) => year(c.label) !== year(cur?.label ?? ""));
  if (!cur || !prior.length || !ok(cur.stocksToUse)) return missingPart("stocksToUse", "the report on file has no earlier year to compare with");
  const mean = prior.reduce((s, c) => s + (c.stocksToUse as number), 0) / prior.length;
  if (!(mean > 0)) return missingPart("stocksToUse", "the earlier years' ratio is zero");
  const pct = (cur.stocksToUse! / mean - 1) * 100;
  const dir = pct < 0 ? "below" : "above";
  const name = { corn: "corn", soybeans: "soybean", wheat: "wheat", cotton: "cotton", sugar: "sugar" }[sheet.id];
  return part("stocksToUse", now, {
    score: stocksToUseScore(pct),
    figure: `${(cur.stocksToUse! * 100).toFixed(1)}% stocks-to-use`,
    detail: `US ${name.toLowerCase()} ending stocks are projected at ${(cur.stocksToUse! * 100).toFixed(1)}% of use for ${year(cur.label)}, ${Math.abs(pct).toFixed(0)}% ${dir} the mean of ${prior.map((c) => year(c.label)).join(" and ")} (${(mean * 100).toFixed(1)}%)`,
    clause: `US ${name.toLowerCase()} stocks are projected at ${(cur.stocksToUse! * 100).toFixed(1)}% of use, ${Math.abs(pct).toFixed(0)}% ${dir} the ${prior.length === 1 ? "year before" : "two years before"}`,
    ease: "a larger crop or lower use in the next USDA supply and demand report",
    source: "USDA WASDE",
    asOf: reportDate,
  });
}

/** Meat: forecast production against the year before. 10% lower = 100; 10% higher = 0. */
export const productionScore = (pctVsPrior: number) => clamp(50 - 5 * pctVsPrior);
export function meatPart(now: number, sheet: MeatSheet | null | undefined, reportDate: string | null): Part {
  const ys = (sheet?.years ?? []).filter((y) => ok(y.production));
  const cur = ys[ys.length - 1];
  const prev = ys[ys.length - 2];
  if (!sheet || !cur || !prev || !(prev.production! > 0)) return missingPart("stocksToUse", "no USDA production forecast with a year before it on file");
  const pct = (cur.production! / prev.production! - 1) * 100;
  const dir = pct < 0 ? "below" : "above";
  return part("stocksToUse", now, {
    score: productionScore(pct),
    figure: `${signed(pct)}% production vs the year before`,
    detail: `US ${sheet.id} production is forecast ${Math.abs(pct).toFixed(1)}% ${dir} the year before (${cur.label} against ${prev.label}); meat is not stored for long, so output stands in for stocks`,
    clause: `US ${sheet.id} production is forecast ${Math.abs(pct).toFixed(1)}% ${dir} the year before`,
    ease: "a higher production forecast in the next USDA report",
    source: "USDA WASDE",
    asOf: reportDate,
  });
}

/** Annualised premium of the front month over a later one, in percent: positive = backwardation. */
export function rollYieldPct(curve: Pick<Curve, "roll12" | "frontToNext" | "points"> | null | undefined): { pct: number; basis: "year" | "next" } | null {
  if (!curve) return null;
  if (ok(curve.roll12)) return { pct: curve.roll12 * 100, basis: "year" };
  const [a, b] = curve.points ?? [];
  if (!ok(curve.frontToNext) || !a?.month || !b?.month) return null;
  const gap = (Number(b.month.slice(0, 4)) - Number(a.month.slice(0, 4))) * 12 + (Number(b.month.slice(5, 7)) - Number(a.month.slice(5, 7)));
  if (!(gap >= 1 && gap <= 6)) return null;
  return { pct: (1 / (1 + curve.frontToNext) - 1) * (12 / gap) * 100, basis: "next" };
}

/** 20% a year of backwardation = 100; 20% of contango = 0. `change20` (points, over 20 sessions) moves it by up to 10. */
export const curveScore = (rollPct: number, change20: number | null = null) => clamp(50 + 2.5 * rollPct + (ok(change20) ? clamp(change20, -10, 10) : 0));

export function curvePart(now: number, curve: Curve | null | undefined, change: { points: number; sessions: number; from: string } | null, logged: number): Part {
  const roll = rollYieldPct(curve);
  if (!curve || !roll) return missingPart("curve", "no later contract month answered");
  const asOf = curve.points[0]?.date ?? null;
  const back = roll.pct > 0;
  const far = roll.basis === "year" ? (curve.far12?.label ?? "the month a year out") : (curve.points[1]?.label ?? "the next month");
  // A year-out roll is a yearly rate. From the next month only, the spread itself is shown: multiplied by 12 it read
  // "backwardated 173.2% a year" for natural gas's January over February (dataaudit2 W4). The score still uses the
  // registered rule (rollYieldPct); changing the score is a new scorer version and an owner decision.
  const perYear = roll.basis === "year";
  const nextSpread = !perYear && ok(curve.frontToNext) ? (1 / (1 + curve.frontToNext) - 1) * 100 : null;
  const shown = Math.abs(perYear ? roll.pct : nextSpread ?? roll.pct).toFixed(1);
  const changeText = change ? `; ${signed(change.points)} points over ${change.sessions} sessions (since ${change.from})` : `; change over 20 sessions: collecting (${logged} of 20 sessions kept)`;
  return part("curve", now, {
    score: curveScore(roll.pct, change?.points ?? null),
    figure: perYear ? `${back ? "backwardated" : "contango"} ${shown}% a year` : `${back ? "backwardated" : "contango"} ${shown}% to the next month`,
    detail: perYear
      ? `${curve.points[0]?.label ?? "The front month"} is ${back ? "above" : "below"} ${far} by ${shown}% a year${changeText}`
      : `${curve.points[0]?.label ?? "The front month"} is ${back ? "above" : "below"} ${far} by ${shown}% (one month's spread, not a yearly rate: many curves slope with the season, so it is not multiplied up)${changeText}`,
    clause: perYear
      ? back ? `the curve is backwardated by ${shown}% a year (buyers pay more for prompt supply)` : `the curve is in contango by ${shown}% a year`
      : back ? `the front month is ${shown}% above the next (buyers pay more for prompt supply)` : `the front month is ${shown}% below the next`,
    ease: "the front month losing its premium over later months",
    source: "Yahoo Finance (listed contract months)",
    asOf,
  });
}

/** Half the place in the 52-week range, half the one-month change (20% up in a month = 100). */
export const priceScore = (place52: number, m1: number | null) => clamp(0.5 * (place52 * 100) + 0.5 * (ok(m1) ? clamp(50 + 2.5 * m1 * 100) : 50));

export function pricePart(now: number, ch: Changes | null | undefined): Part {
  if (!ch || !ok(ch.place52)) return missingPart("price", "no year of daily closes on file");
  const asOf = ok(ch.lastAt) ? new Date(ch.lastAt).toISOString().slice(0, 10) : null;
  const m1 = ok(ch.m1) ? ch.m1 : null;
  return part("price", now, {
    score: priceScore(ch.place52, m1),
    figure: `${Math.round(ch.place52 * 100)}% of 52-week range`,
    detail: `The front month is ${Math.round(ch.place52 * 100)}% of the way from its 52-week low to its high${m1 != null ? `, ${signed(m1 * 100)}% in a month` : ""}`,
    clause: `the price is ${Math.round(ch.place52 * 100)}% of the way up its 52-week range${m1 != null ? ` (${signed(m1 * 100)}% in a month)` : ""}`,
    ease: "the price falling back inside its range",
    source: "Yahoo Finance (front-month futures)",
    asOf,
  });
}

export function positioningPart(now: number, cot: CotRead | null | undefined): Part {
  if (!cot || !ok(cot.mmPercentile)) return missingPart("positioning", "no CFTC row for this contract");
  const p = Math.round(cot.mmPercentile * 100);
  return part("positioning", now, {
    score: cot.mmPercentile * 100,
    // A percentile rank of the weeks read, not a place between the lowest and highest net (dataaudit2 M15).
    figure: `funds' net above ${p}% of the last ${cot.weeks} weeks`,
    detail: `Managed money is net ${cot.mmNet >= 0 ? "long" : "short"} ${Math.abs(cot.mmNet).toLocaleString("en-US")} contracts, a larger net than in ${p}% of the ${cot.weeks} weeks read${ok(cot.mmChange) ? ` (${signed(cot.mmChange, 0)} on the week)` : ""}`,
    clause: p >= 50 ? `funds hold a larger net position than in ${p}% of the last ${Math.round(cot.weeks / 52)} years' weeks` : `funds hold a smaller net position than in ${100 - p}% of the last ${Math.round(cot.weeks / 52)} years' weeks`,
    ease: "funds cutting their net position",
    source: "CFTC Commitments of Traders",
    asOf: cot.date,
  });
}

export type ShockCounts = { week: number; relief7: number; surge: boolean; rules: Array<{ id: string; label: string; n: number }>; lastRun: string | null };

/** Each net disruption headline in seven days adds 5; a burst against the commodity's own usual adds 15. */
export const shockScore = (net: number, surge: boolean) => clamp(50 + 5 * net + (surge ? 15 : 0));

export function shocksPart(now: number, s: ShockCounts | null | undefined): Part {
  if (!s) return missingPart("shocks", "the headline store has no row for this market");
  const net = s.week - s.relief7;
  const kinds = s.rules.slice(0, 3).map((r) => `${r.label} ${r.n}`).join(", ");
  return part("shocks", now, {
    score: shockScore(net, s.surge),
    figure: `${s.week} disruption, ${s.relief7} relief headlines (7 days)`,
    detail: `${s.week} distinct headline${s.week === 1 ? "" : "s"} this week with supply-disruption words and ${s.relief7} with relief words${kinds ? `: ${kinds}` : ""}${s.surge ? "; a burst against its own usual count" : ""}`,
    clause: `${s.week} supply-disruption headline${s.week === 1 ? "" : "s"} this week against ${s.relief7} of relief${kinds ? ` (${kinds})` : ""}`,
    ease: "relief headlines: restarts, lifted bans, bigger crops",
    source: "Supply-shock watch (stored headlines)",
    asOf: s.lastRun ? s.lastRun.slice(0, 10) : null,
  });
}

/** 30% of the US in drought = 50; each point above adds 1, each point gained in a month adds 2. */
export const weatherScore = (d1: number, monthChange: number | null) => clamp(50 + (d1 - 30) + 2 * (monthChange ?? 0));

export function weatherPart(now: number, d: { date: string; d1: number; monthAgoD1: number | null } | null | undefined): Part {
  if (!d || !ok(d.d1)) return missingPart("weather", "no Drought Monitor week on file");
  const ch = ok(d.monthAgoD1) ? d.d1 - d.monthAgoD1 : null;
  return part("weather", now, {
    score: weatherScore(d.d1, ch),
    figure: `${d.d1.toFixed(1)}% of the US in drought`,
    detail: `${d.d1.toFixed(1)}% of the US is in moderate drought or worse${ch != null ? `, ${signed(ch)} points in a month` : ""}; the whole country, not this crop's own area`,
    clause: `${d.d1.toFixed(1)}% of the US is in drought${ch != null ? ` (${signed(ch)} points in a month)` : ""}`,
    ease: "rain: the drought share falling",
    source: "US Drought Monitor",
    asOf: d.date,
  });
}

/** Mean of net import reliance and the top producer's share of world output, plus 10 with an export control on file. */
export const relianceScore = (importPct: number | null, topShare: number | null, control: boolean): number | null => {
  const xs = [importPct, topShare].filter(ok);
  return xs.length ? clamp(xs.reduce((s, x) => s + x, 0) / xs.length + (control ? 10 : 0)) : null;
};

/** "China (about 270,000 of 390,000 tons mined in 2025, 69%)" → 69. Null when the text carries no share. */
export const topShareOf = (topProducer: string | null | undefined): number | null => {
  const m = topProducer?.match(/(\d{1,3})%\)/);
  return m ? Number(m[1]) : null;
};

export function reliancePart(now: number, m: { importPct: number | null; importText: string; topProducer: string | null; chinaControl: string | null; otherControl: string | null; checked: string } | null | undefined): Part {
  if (!m) return missingPart("reliance", "not on the list of critical minerals read");
  const share = topShareOf(m.topProducer);
  const control = !!(m.chinaControl || m.otherControl);
  const score = relianceScore(m.importPct, share, control);
  if (score == null) return missingPart("reliance", "USGS gives no import reliance or producer share");
  const who = m.topProducer?.split(" (")[0] ?? null;
  return part("reliance", now, {
    score,
    figure: `${m.importPct != null ? `imports ${m.importText}` : "import reliance not given"}${share != null && who ? `; ${who} ${share}% of output` : ""}`,
    detail: `US net import reliance ${m.importText}${m.topProducer ? `; leading producer ${m.topProducer}` : ""}${m.chinaControl ? `; ${m.chinaControl}` : ""}${m.otherControl ? `; ${m.otherControl}` : ""}`,
    clause: `the US imports ${m.importText} of what it uses${share != null && who ? ` and ${who} mines ${share}% of the world's` : ""}${control ? ", with an export control on file" : ""}`,
    ease: "new mines or processing outside the leading producer; an export control lifted",
    source: "USGS Mineral Commodity Summaries 2026",
    asOf: m.checked,
  });
}

// ------------------------------------------------------------------ a row

export type ShortageRow = {
  id: string;
  name: string;
  group: string;
  /** Weighted mean of the fresh parts; null with none. */
  score: number | null;
  /** Null: too little is read to say. */
  level: Level | null;
  /** The level the score alone would give, when the level rule held it back. */
  capped: boolean;
  parts: Part[];
  /** Parts with a fresh figure, of the parts this market could have. */
  read: number;
  of: number;
  reason: string;
  ease: string;
  /** Oldest fresh part, days. */
  oldestDays: number | null;
  /** A fresh stock or stocks-to-use figure is among the parts. Without one the row is read from market prices and headlines alone. */
  physical: boolean;
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The score, level, reason and easing line from a market's parts. Pure. */
export function rowFor(id: string, name: string, group: string, parts: Part[]): ShortageRow {
  const fresh = parts.filter((p) => p.score != null && !p.stale);
  const w = fresh.reduce((s, p) => s + p.weight, 0);
  const score = w > 0 ? r1(fresh.reduce((s, p) => s + p.weight * (p.score as number), 0) / w) : null;
  const hasPhysical = fresh.some((p) => PHYSICAL.includes(p.id));
  const enough = fresh.length >= 3 || (fresh.length >= 2 && hasPhysical);
  let level: Level | null = score != null && enough ? levelOf(score) : null;
  let capped = false;
  // Price and positioning only say the market already agrees: without one other part at 55 or more, no higher than Tightening.
  if (level && (level === "Tight" || level === "Shortage signals") && !fresh.some((p) => !MARKET_ONLY.includes(p.id) && (p.score as number) >= LEVEL_CUTS.tightening)) {
    level = "Tightening";
    capped = true;
  }
  const pull = (p: Part) => ((p.score as number) - 50) * p.weight;
  const tight = fresh.filter((p) => (p.score as number) >= LEVEL_CUTS.tightening).sort((a, b) => pull(b) - pull(a));
  const loose = fresh.filter((p) => (p.score as number) <= 45).sort((a, b) => pull(a) - pull(b));
  let reason: string;
  if (!fresh.length) reason = "Nothing fresh is on file for this market.";
  else if (tight.length) reason = `${cap(tight.slice(0, 2).map((p) => p.clause).join(" and "))}.${loose.length ? ` Against that, ${loose[0].clause}.` : ""}`;
  else if (loose.length) reason = `Nothing read points to tight supply: ${loose.slice(0, 2).map((p) => p.clause).join(" and ")}.`;
  else reason = `Every part read is near normal (${fresh.map((p) => p.label.toLowerCase()).join(", ")}).`;
  const ease = tight.length ? `${cap(tight.slice(0, 2).map((p) => p.ease).join("; "))}.` : "Nothing reads tight, so there is nothing to ease.";
  const ages = fresh.map((p) => p.ageDays).filter(ok);
  return { id, name, group, score, level, capped, parts, read: fresh.length, of: parts.length, reason, ease, oldestDays: ages.length ? Math.max(...ages) : null, physical: hasPhysical };
}

/** Highest score first; rows with a level before rows without; then by name. */
export function rankRows(rows: ShortageRow[]): ShortageRow[] {
  return [...rows].sort((a, b) => Number(b.level != null) - Number(a.level != null) || (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------ which parts a market has

export type MarketInputs = {
  now: number;
  changes: Changes | null;
  curve: Curve | null;
  curveChange: { points: number; sessions: number; from: string } | null;
  curveLogged: number;
  cot: CotRead | null;
  petroleum: Partial<Record<"crude" | "gasoline" | "distillate" | "cushing", WeeklyStat>> | null;
  daysOfSupply: Partial<Record<"crude" | "gasoline" | "distillate", WeeklyStat>> | null;
  gas: GasStorage | null;
  sheets: BalanceSheet[] | null;
  meats: MeatSheet[] | null;
  /** The WASDE's own release date (YYYY-MM-DD). */
  wasdeDate: string | null;
  drought: { date: string; d1: number; monthAgoD1: number | null } | null;
  shocks: ShockCounts | null;
};

/** Which physical figure each future has. A market absent here has none that is free to read, and its row says so. */
export const PHYSICAL_OF: Record<string, { kind: "eia"; id: "crude" | "gasoline" | "distillate"; what: string } | { kind: "gas" } | { kind: "wasde"; id: BalanceSheet["id"] } | { kind: "meat"; id: MeatSheet["id"] } | { kind: "none"; why: string }> = {
  CL: { kind: "eia", id: "crude", what: "US crude stocks" },
  BZ: { kind: "none", why: "no free stock figure for the North Sea market; US stocks are on the WTI row" },
  RB: { kind: "eia", id: "gasoline", what: "US gasoline stocks" },
  HO: { kind: "eia", id: "distillate", what: "US distillate stocks" },
  NG: { kind: "gas" },
  ZC: { kind: "wasde", id: "corn" },
  ZS: { kind: "wasde", id: "soybeans" },
  ZW: { kind: "wasde", id: "wheat" },
  KE: { kind: "wasde", id: "wheat" },
  CT: { kind: "wasde", id: "cotton" },
  LE: { kind: "meat", id: "beef" },
  GF: { kind: "meat", id: "beef" },
  HE: { kind: "meat", id: "pork" },
  SB: { kind: "none", why: "Sugar No. 11 is the world contract; the US balance sheet on file is a different, protected market" },
  ZM: { kind: "none", why: "USDA's soybean meal balance is not in the report edition read" },
  ZL: { kind: "none", why: "USDA's soybean oil balance is not in the report edition read" },
};
const NO_STOCKS = "exchange warehouse stocks are licensed data (COMEX, LME, ICE) and no free public series exists";

/** Markets grown or raised in the US, where the national drought share says something. */
export const WEATHER_MARKETS: ReadonlySet<string> = new Set(["ZC", "ZS", "ZM", "ZL", "ZW", "KE", "ZO", "ZR", "CT", "LE", "GF", "DC"]);

/** Every part of one future's row, in display order. Pure. */
export function partsFor(def: Pick<CommodityDef, "id" | "cftc">, x: MarketInputs): Part[] {
  const out: Part[] = [];
  const ph = PHYSICAL_OF[def.id];
  if (!ph) out.push(missingPart("inventories", NO_STOCKS));
  else if (ph.kind === "none") out.push(missingPart("inventories", ph.why));
  else if (ph.kind === "eia") out.push(inventoriesPart(x.now, ph.what, x.petroleum?.[ph.id], x.daysOfSupply?.[ph.id]));
  else if (ph.kind === "gas") {
    const t = x.gas?.total;
    out.push(inventoriesPart(x.now, "US gas in storage", t && ok(t.avg5) ? { date: x.gas!.week, value: t.value, avg5: t.avg5, min5: null, max5: null, years5: x.gas!.avgYears ?? "five-year", weekChange: t.netChange } : null, null, "Bcf"));
  } else if (ph.kind === "wasde") out.push(stocksToUsePart(x.now, x.sheets?.find((s) => s.id === ph.id), x.wasdeDate));
  else out.push(meatPart(x.now, x.meats?.find((m) => m.id === ph.id), x.wasdeDate));
  out.push(curvePart(x.now, x.curve, x.curveChange, x.curveLogged));
  out.push(pricePart(x.now, x.changes));
  out.push(def.cftc ? positioningPart(x.now, x.cot) : missingPart("positioning", "the CFTC report has no row for this contract"));
  out.push(shocksPart(x.now, x.shocks));
  if (WEATHER_MARKETS.has(def.id)) out.push(weatherPart(x.now, x.drought));
  return out;
}

// ------------------------------------------------------------------ the curve log (the change in backwardation)

/** day (YYYY-MM-DD of the front month's close) → market id → annualised roll yield, percent. Forward only. */
export type CurveLog = Record<string, Record<string, number>>;

export function addCurveDay(log: CurveLog, curves: Record<string, Curve> | null, keep = 130): CurveLog {
  if (!curves) return log;
  const out: CurveLog = { ...log };
  for (const [id, c] of Object.entries(curves)) {
    const roll = rollYieldPct(c);
    const day = c.points[0]?.date;
    if (!roll || !day) continue;
    out[day] = { ...(out[day] ?? {}), [id]: Math.round(roll.pct * 100) / 100 };
  }
  const days = Object.keys(out).sort();
  return Object.fromEntries(days.slice(-keep).map((d) => [d, out[d]]));
}

/** Today's roll yield against the one 20 logged sessions back; null until that many sessions are kept. */
export function curveChange(log: CurveLog, id: string, sessions = 20): { change: { points: number; sessions: number; from: string } | null; logged: number } {
  const days = Object.keys(log).filter((d) => ok(log[d]?.[id])).sort();
  if (days.length <= sessions) return { change: null, logged: Math.max(0, days.length - 1) };
  const last = days[days.length - 1];
  const from = days[days.length - 1 - sessions];
  return { change: { points: Math.round((log[last][id] - log[from][id]) * 10) / 10, sessions, from }, logged: days.length - 1 };
}

// ------------------------------------------------------------------ the forward record (REGISTER_FORWARD)

/** One market's score as shown on a day, written before any later close is stored. */
export type ForwardRow = { day: string; id: string; score: number | null; level: Level | null; read: number; parts: Partial<Record<PartId, number>>; at: string };

export function forwardRows(day: string, rows: readonly ShortageRow[], nowMs: number): ForwardRow[] {
  return rows.map((r) => ({
    day,
    id: r.id,
    score: r.score,
    level: r.level,
    read: r.read,
    parts: Object.fromEntries(r.parts.filter((p) => p.score != null && !p.stale).map((p) => [p.id, p.score as number])) as Partial<Record<PartId, number>>,
    at: new Date(nowMs).toISOString(),
  }));
}

/** Level changes between two days' rows: what the alerts and the Today line read. */
export type LevelChange = { id: string; name: string; from: Level | null; to: Level | null; day: string; score: number | null };
export function levelChanges(prev: ReadonlyArray<Pick<ForwardRow, "id" | "level">>, rows: readonly ShortageRow[], day: string): LevelChange[] {
  const was = new Map(prev.map((p) => [p.id, p.level]));
  return rows.filter((r) => was.has(r.id) && was.get(r.id) !== r.level).map((r) => ({ id: r.id, name: r.name, from: was.get(r.id) ?? null, to: r.level, day, score: r.score }));
}

export const fmtMinus = minus;
