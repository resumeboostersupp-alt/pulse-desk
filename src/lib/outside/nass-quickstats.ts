// USDA NASS Quick Stats (feeds round 2, 2026-12-08), with the owner's key (NASS_API_KEY; saved on the host as
// Quickstats_DATA, env-alias.ts). Adds what the keyless ESMIS Crop Progress reader (esmis-crop-progress.ts, unchanged)
// does not carry: prices received by farmers, quarterly grain stocks, and the hog and cattle-on-feed inventories.
// Context beside the Commodities cards and the USDA cash lines; in no score. Pure: URLs and parsers.
//
// API: https://quickstats.nass.usda.gov/api (GET api_GET with key, format=JSON and field filters; at most 50,000 rows a
// call, a call over that is refused). Every request here names one commodity, one statistic, the national level and a
// start year, so each answers a few hundred rows at most.
// Terms: NASS data are public domain; a product using the API must say "This product uses the NASS API but is not
// endorsed or certified by NASS." (NASS_NOTICE, shown wherever these figures appear).
// Withheld or absent values are written as codes: (D) withheld to avoid disclosing a single operation, (NA) not
// available, (Z) less than half the unit shown, (X) not applicable, (S) insufficient reports, (L)/(H) coefficient
// codes. None is ever read as a number, let alone zero.

export const NASS_HOST = "quickstats.nass.usda.gov";
export const NASS_API = `https://${NASS_HOST}/api/api_GET/`;
export const NASS_PAGE = "https://quickstats.nass.usda.gov/";
export const NASS_NOTICE = "This product uses the NASS API but is not endorsed or certified by NASS.";

export type NassQuery = Record<string, string>;

/** The request URL with the key as the API requires (a `key` query parameter; it has no header form). */
export function nassUrl(key: string, q: NassQuery): string {
  const p = new URLSearchParams({ key, format: "JSON", ...q });
  return `${NASS_API}?${p.toString()}`;
}

export type NassRow = {
  short_desc?: string;
  commodity_desc?: string;
  statisticcat_desc?: string;
  unit_desc?: string;
  agg_level_desc?: string;
  domain_desc?: string;
  freq_desc?: string;
  reference_period_desc?: string;
  year?: number | string;
  end_code?: string | number;
  Value?: string;
  load_time?: string;
};

/** A Quick Stats Value as a number: commas dropped; a code such as (D), (NA) or (Z), or anything else, is null. */
export function nassValue(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || /^\(/.test(s)) return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** The withheld or absent code of a value, as NASS writes it ("D", "NA", "Z"...), or null for a number. */
export const nassCode = (v: unknown): string | null => (typeof v === "string" ? (/^\s*\(([A-Z]+)\)\s*$/.exec(v)?.[1] ?? null) : null);

export function nassRows(body: unknown): NassRow[] {
  const data = (body as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? (data.filter((r) => r && typeof r === "object") as NassRow[]) : [];
}

export type Point = { year: number; month: number; period: string; value: number | null; code: string | null };

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Year and month a row refers to: end_code when it is a month, else the month named in reference_period_desc. */
function periodOf(r: NassRow): { year: number; month: number } | null {
  const year = Number(r.year);
  if (!Number.isInteger(year) || year < 1900) return null;
  let month = Number(r.end_code);
  if (!(Number.isInteger(month) && month >= 1 && month <= 12)) {
    const named = MONTHS.findIndex((m) => new RegExp(`\\b${m}\\b`).test(String(r.reference_period_desc ?? "").toUpperCase()));
    month = named + 1;
  }
  return month >= 1 && month <= 12 ? { year, month } : null;
}

/**
 * One series out of a request's rows: the national, all-domain rows whose short_desc is one of `names` (the first name
 * that has rows wins), one point per period, oldest first. A period written twice (a quarterly and an annual December
 * row) keeps the point-in-time or monthly row. Empty when no name matches: missing, never a guess at another series.
 */
export function seriesOf(rows: NassRow[], names: string[]): { name: string; unit: string; points: Point[] } | null {
  for (const name of names) {
    const mine = rows.filter((r) => r.short_desc === name && (r.agg_level_desc ?? "NATIONAL") === "NATIONAL" && (r.domain_desc ?? "TOTAL") === "TOTAL");
    if (!mine.length) continue;
    const by = new Map<string, { p: Point; rank: number }>();
    for (const r of mine) {
      const at = periodOf(r);
      if (!at) continue;
      const k = `${at.year}-${String(at.month).padStart(2, "0")}`;
      const rank = /POINT IN TIME|MONTHLY/.test(String(r.freq_desc ?? "")) ? 2 : 1;
      const p: Point = { year: at.year, month: at.month, period: String(r.reference_period_desc ?? ""), value: nassValue(r.Value), code: nassCode(r.Value) };
      const had = by.get(k);
      if (!had || rank > had.rank) by.set(k, { p, rank });
    }
    const points = [...by.values()].map((x) => x.p).sort((a, b) => a.year - b.year || a.month - b.month);
    if (points.length) return { name, unit: String(mine[0].unit_desc ?? ""), points };
  }
  return null;
}

export type NassLine = {
  id: string;
  label: string;
  unit: string;
  latest: Point;
  /** The period before (a month or a quarter back, as the series runs), when it has a value. */
  prior: Point | null;
  /** The same period a year before, when it has a value. */
  yearAgo: Point | null;
  /** latest / yearAgo − 1, only when both are numbers. */
  change: number | null;
};

/** The newest point with a value, the one before it and the same period a year earlier. Null with no value at all. */
export function lineOf(id: string, label: string, s: { unit: string; points: Point[] } | null): NassLine | null {
  if (!s) return null;
  const valued = s.points.filter((p) => p.value != null);
  const latest = valued[valued.length - 1];
  if (!latest) return null;
  const prior = valued[valued.length - 2] ?? null;
  const yearAgo = s.points.find((p) => p.year === latest.year - 1 && p.month === latest.month && p.value != null) ?? null;
  const change = yearAgo && yearAgo.value ? Math.round(((latest.value as number) / yearAgo.value - 1) * 10000) / 10000 : null;
  return { id, label, unit: s.unit, latest, prior, yearAgo, change };
}

export type NassSeriesDef = { id: string; label: string; query: NassQuery; names: string[] };

/** Prices received by farmers, national monthly (NASS Agricultural Prices, released near the month's end). */
export const PRICE_SERIES: NassSeriesDef[] = [
  { id: "corn", label: "Corn", query: { commodity_desc: "CORN" }, names: ["CORN, GRAIN - PRICE RECEIVED, MEASURED IN $ / BU"] },
  { id: "soybeans", label: "Soybeans", query: { commodity_desc: "SOYBEANS" }, names: ["SOYBEANS - PRICE RECEIVED, MEASURED IN $ / BU"] },
  { id: "wheat", label: "Wheat", query: { commodity_desc: "WHEAT" }, names: ["WHEAT - PRICE RECEIVED, MEASURED IN $ / BU"] },
  { id: "cattle", label: "Cattle (incl. calves)", query: { commodity_desc: "CATTLE" }, names: ["CATTLE, INCL CALVES - PRICE RECEIVED, MEASURED IN $ / CWT", "CATTLE, GE 500 LBS - PRICE RECEIVED, MEASURED IN $ / CWT"] },
  { id: "hogs", label: "Hogs", query: { commodity_desc: "HOGS" }, names: ["HOGS - PRICE RECEIVED, MEASURED IN $ / CWT"] },
  { id: "milk", label: "Milk", query: { commodity_desc: "MILK" }, names: ["MILK - PRICE RECEIVED, MEASURED IN $ / CWT"] },
].map((d) => ({ ...d, query: { source_desc: "SURVEY", statisticcat_desc: "PRICE RECEIVED", agg_level_desc: "NATIONAL", freq_desc: "MONTHLY", ...d.query } }));

/** Grain stocks in all positions on the first of Mar, Jun, Sep and Dec (NASS quarterly Grain Stocks). */
export const STOCK_SERIES: NassSeriesDef[] = [
  { id: "corn", label: "Corn", query: { commodity_desc: "CORN" }, names: ["CORN, GRAIN - STOCKS, MEASURED IN BU"] },
  { id: "soybeans", label: "Soybeans", query: { commodity_desc: "SOYBEANS" }, names: ["SOYBEANS - STOCKS, MEASURED IN BU"] },
  { id: "wheat", label: "Wheat", query: { commodity_desc: "WHEAT" }, names: ["WHEAT - STOCKS, MEASURED IN BU"] },
].map((d) => ({ ...d, query: { source_desc: "SURVEY", statisticcat_desc: "STOCKS", agg_level_desc: "NATIONAL", ...d.query } }));

/** Hogs and pigs inventory (quarterly) and cattle on feed (monthly), national. */
export const HERD_SERIES: NassSeriesDef[] = [
  { id: "hogs", label: "Hogs and pigs, all", query: { commodity_desc: "HOGS" }, names: ["HOGS - INVENTORY"] },
  { id: "cattle-on-feed", label: "Cattle on feed", query: { commodity_desc: "CATTLE" }, names: ["CATTLE, ON FEED - INVENTORY"] },
].map((d) => ({ ...d, query: { source_desc: "SURVEY", statisticcat_desc: "INVENTORY", agg_level_desc: "NATIONAL", ...d.query } }));

/** The start year asked for: two years back, enough for a year-ago match on every quarter. */
export const startYear = (now: number) => new Date(now).getUTCFullYear() - 2;

const MONTH_NAME = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Oct 2026", or "Dec 1, 2026" for a first-of-month count. */
export function periodText(p: Pick<Point, "year" | "month" | "period">): string {
  return /FIRST OF/i.test(p.period) ? `${MONTH_NAME[p.month - 1]} 1, ${p.year}` : `${MONTH_NAME[p.month - 1]} ${p.year}`;
}
