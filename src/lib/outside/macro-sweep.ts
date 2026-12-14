// Free-data sweep, Economy tab (2026-12-06). Four readers the site did not have, pure (no request is made here):
//
//  - Bureau of Labor Statistics public API v1 (api.bls.gov, no key; the site's BLS reader asks it for CPI, jobs and
//    unemployment one series at a time): job openings and quits (JOLTS), average hourly earnings, producer prices
//    (final demand), import prices, nonfarm productivity and the employment cost index, in ONE request. v1 allows 25
//    queries a day per address, shared with the existing reader; this one is kept 12 hours (two queries a day).
//    Shape confirmed with one live request on 2026-12-05: { status, message: [..], Results: { series: [ { seriesID,
//    data: [ { year, period: "M10" | "Q03", periodName, latest?, value, footnotes } ] } ] } }, newest first.
//    BLS data is public domain.
//  - Treasury Fiscal Data, Daily Treasury Statement deposits (api.fiscaldata.treasury.gov, no key; the site reads the
//    cash balance, debt, MTS and auctions from the same host): withheld income and payroll taxes and corporate taxes,
//    day, month and fiscal year to date, in millions of dollars. Shape confirmed live on 2026-12-05 ({ data: [ {
//    record_date, transaction_type, transaction_catg, transaction_today_amt, transaction_mtd_amt,
//    transaction_fytd_amt } ] }, amounts as strings). Free without restriction.
//  - New York Fed primary dealer statistics (markets.newyorkfed.org, no key): dealers' net positions in Treasuries
//    (excluding TIPS), agency MBS and corporate bonds, weekly, millions of dollars. The series keys come from the
//    API's own list (/api/pd/list/timeseries.json, confirmed live on 2026-12-05: all 1,539 keys sit under series
//    break SBN2024, and PDPOSGST-TOT, PDPOSMBS-TOT and PDPOSCS-TOT are the net-position totals). NOT YET TRIED LIVE:
//    the request for one series' history (/api/pd/get/{key}.json) timed out from this machine; the row shape read
//    here ({ pd: { timeseries: [ { asofdate, keyid, value } ] } }) is the one the API's documentation gives. Terms:
//    copying allowed with attribution (NYFED_TERMS in rates-feeds.ts).
//  - EIA-930 hourly electric grid monitor, daily totals (api.eia.gov, free key EIA_API_KEY, switched off without it):
//    Lower 48 electricity demand per day. NOT YET TRIED LIVE (no key on this machine); route and facets from EIA's
//    API browser (electricity/rto/daily-region-data, respondent US48, type D, timezone Eastern). Public domain.
//
// Context only; not used in any score.

import { num } from "./feed-parse.ts";

// ---------------------------------------------------------------- BLS v1 extras

export const BLS_V1_URL = "https://api.bls.gov/publicAPI/v1/timeseries/data/";
export const BLS_EXTRAS = [
  { id: "JTS000000000000000JOL", name: "Job openings (JOLTS)", unit: "k", show: "level" },
  { id: "JTS000000000000000QUR", name: "Quits rate (JOLTS)", unit: "%", show: "level" },
  { id: "CES0500000003", name: "Average hourly earnings, private", unit: "$", show: "yoy" },
  { id: "WPSFD4", name: "Producer prices, final demand", unit: "index", show: "mom+yoy" },
  { id: "EIUIR", name: "Import prices, all imports", unit: "index", show: "yoy" },
  { id: "PRS85006092", name: "Nonfarm productivity (annual rate, quarter)", unit: "%", show: "level" },
  { id: "CIU1010000000000A", name: "Employment cost index (12-month change)", unit: "%", show: "level" },
] as const;
export type BlsExtraId = (typeof BLS_EXTRAS)[number]["id"];

/** The POST body for one request holding every extra series (v1 takes up to 25 series and 10 years). */
export function blsExtrasBody(year: number): string {
  return JSON.stringify({ seriesid: BLS_EXTRAS.map((s) => s.id), startyear: String(year - 1), endyear: String(year) });
}

export type BlsExtra = {
  id: BlsExtraId;
  name: string;
  unit: string;
  /** "2026-10" for a month, "2026-Q3" for a quarter. */
  period: string;
  label: string;
  value: number;
  preliminary: boolean;
  /** Change on the previous period, percent (index series) or points (rates). */
  mom: number | null;
  /** Change on the same period a year earlier: percent, or points for a rate (unit "%"; dataaudit7 C1). */
  yoy: number | null;
  /** The year-earlier period BLS has no figure for ("October 2025"), when that is why `yoy` is null. */
  yearAgoMissing?: string | null;
  prev: number | null;
};

type BlsRow = { key: string; label: string; value: number; prelim: boolean };

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Every extra series found in the reply, in BLS_EXTRAS order. Null when none parsed. Pure. */
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2025-10" → "October 2025"; "2025-Q3" → "Q3 2025". */
function periodWords(key: string): string {
  const q = /^(\d{4})-Q([1-4])$/.exec(key);
  if (q) return `Q${q[2]} ${q[1]}`;
  const m = /^(\d{4})-(\d{2})$/.exec(key);
  return m ? `${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}` : key;
}

export function parseBlsExtras(json: unknown): BlsExtra[] | null {
  const j = json as { status?: unknown; Results?: { series?: unknown } } | null;
  if (!j || j.status !== "REQUEST_SUCCEEDED" || !Array.isArray(j.Results?.series)) return null;
  const out: BlsExtra[] = [];
  for (const def of BLS_EXTRAS) {
    const s = (j.Results!.series as Array<{ seriesID?: unknown; data?: unknown }>).find((x) => x?.seriesID === def.id);
    if (!s || !Array.isArray(s.data)) continue;
    const rows: BlsRow[] = [];
    for (const raw of s.data as Array<Record<string, unknown>>) {
      const y = typeof raw?.year === "string" ? raw.year : "";
      const p = typeof raw?.period === "string" ? raw.period : "";
      const v = num(raw?.value);
      if (!/^\d{4}$/.test(y) || v == null) continue;
      let key: string;
      if (/^M(0[1-9]|1[0-2])$/.test(p)) key = `${y}-${p.slice(1)}`;
      else if (/^Q0[1-4]$/.test(p)) key = `${y}-Q${p.slice(2)}`;
      else continue;
      const notes = Array.isArray(raw.footnotes) ? (raw.footnotes as Array<{ code?: unknown }>) : [];
      rows.push({ key, label: `${typeof raw.periodName === "string" ? raw.periodName : p} ${y}`, value: v, prelim: notes.some((f) => f?.code === "P") });
    }
    if (!rows.length) continue;
    rows.sort((a, b) => b.key.localeCompare(a.key));
    const [latest, prev] = rows;
    const yearKey = `${Number(latest.key.slice(0, 4)) - 1}${latest.key.slice(4)}`;
    const yearAgo = rows.find((r) => r.key === yearKey);
    const isRate = def.unit === "%" || def.unit === "k";
    const mom = prev ? (isRate ? r1(latest.value - prev.value) : r1((latest.value / prev.value - 1) * 100)) : null;
    // dataaudit7 C1: a rate's change on the year is in points, as its change on the month is (a % of a rate is not a
    // figure anyone quotes, and the page hid it as "–").
    const yoy = !yearAgo ? null : def.unit === "%" ? r1(latest.value - yearAgo.value) : yearAgo.value !== 0 ? r1((latest.value / yearAgo.value - 1) * 100) : null;
    // A year-earlier period inside the rows read but absent (BLS skipped October 2025 in the shutdown) is named.
    const oldest = rows[rows.length - 1].key;
    const yearAgoMissing = !yearAgo && yearKey >= oldest ? periodWords(yearKey) : null;
    out.push({ id: def.id, name: def.name, unit: def.unit, period: latest.key, label: latest.label, value: latest.value, preliminary: latest.prelim, mom, yoy, yearAgoMissing, prev: prev?.value ?? null });
  }
  return out.length ? out : null;
}

// ---------------------------------------------------------------- Daily Treasury Statement: tax receipts

export const DTS_TAX_PAGE = "https://fiscaldata.treasury.gov/datasets/daily-treasury-statement/deposits-and-withdrawals-of-operating-cash";
export const TAX_CATS = { withheld: "Taxes - Withheld Individual/FICA", corporate: "Taxes - Corporate Income" } as const;

/** Deposits in the two tax categories since `from` (YYYY-MM-DD), newest first. */
export function dtsTaxUrl(from: string): string {
  const filter = `transaction_type:eq:Deposits,transaction_catg:in:(${TAX_CATS.withheld},${TAX_CATS.corporate}),record_date:gte:${from}`;
  return (
    "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/deposits_withdrawals_operating_cash" +
    `?fields=record_date,transaction_type,transaction_catg,transaction_today_amt,transaction_mtd_amt,transaction_fytd_amt` +
    `&filter=${filter.replace(/ /g, "%20")}&sort=-record_date&page%5Bsize%5D=1000`
  );
}

export type TaxDay = { date: string; today: number; mtd: number; fytd: number };
export type TaxReceipts = {
  date: string;
  withheld: TaxDay;
  corporate: TaxDay | null;
  /** The same category's fiscal-year-to-date total on the nearest statement on or before the same date a year ago. */
  withheldFytdYearAgo: number | null;
  corporateFytdYearAgo: number | null;
  /** Withheld taxes over the last 20 statements, millions, and the same 20 a year earlier when read. */
  withheld20: number;
  withheld20YearAgo: number | null;
};

/** The newest statement's tax deposits and the year-ago comparison (millions of dollars). Pure. */
export function parseTaxReceipts(json: unknown): TaxReceipts | null {
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return null;
  const by: Record<"withheld" | "corporate", TaxDay[]> = { withheld: [], corporate: [] };
  for (const raw of data as Array<Record<string, unknown>>) {
    const date = typeof raw?.record_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.record_date) ? raw.record_date : null;
    if (!date || (raw.transaction_type != null && raw.transaction_type !== "Deposits")) continue;
    const cat = raw.transaction_catg === TAX_CATS.withheld ? "withheld" : raw.transaction_catg === TAX_CATS.corporate ? "corporate" : null;
    const today = num(raw.transaction_today_amt);
    const mtd = num(raw.transaction_mtd_amt);
    const fytd = num(raw.transaction_fytd_amt);
    if (!cat || today == null || mtd == null || fytd == null) continue;
    by[cat].push({ date, today, mtd, fytd });
  }
  for (const k of ["withheld", "corporate"] as const) by[k].sort((a, b) => b.date.localeCompare(a.date));
  const w = by.withheld[0];
  if (!w) return null;
  const yearAgoDate = `${Number(w.date.slice(0, 4)) - 1}${w.date.slice(4)}`;
  // The nearest statement on or before the date, at most ten days earlier (weekends and holidays have none).
  const onOrBefore = (xs: TaxDay[], d: string) => xs.find((x) => x.date <= d && x.date >= addDays(d, -10)) ?? null;
  const corp = by.corporate.find((c) => c.date === w.date) ?? null;
  const wYa = onOrBefore(by.withheld, yearAgoDate);
  const cYa = onOrBefore(by.corporate, yearAgoDate);
  const last20 = by.withheld.slice(0, 20);
  const ya20 = by.withheld.filter((x) => x.date <= yearAgoDate).slice(0, 20);
  return {
    date: w.date,
    withheld: w,
    corporate: corp,
    withheldFytdYearAgo: wYa?.fytd ?? null,
    corporateFytdYearAgo: cYa?.fytd ?? null,
    withheld20: last20.reduce((s, x) => s + x.today, 0),
    withheld20YearAgo: ya20.length === 20 ? ya20.reduce((s, x) => s + x.today, 0) : null,
  };
}

function addDays(d: string, n: number): string {
  return new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- New York Fed primary dealer statistics

export const PD_PAGE = "https://www.newyorkfed.org/markets/counterparties/primary-dealers-statistics";
export const PD_LIST_URL = "https://markets.newyorkfed.org/api/pd/list/timeseries.json";
export const PD_SERIES = [
  { key: "PDPOSGST-TOT", name: "US Treasuries (excluding TIPS)" },
  { key: "PDPOSMBS-TOT", name: "Agency and GSE mortgage-backed securities" },
  { key: "PDPOSCS-TOT", name: "Corporate securities" },
] as const;
export type PdKey = (typeof PD_SERIES)[number]["key"];
export const pdSeriesUrl = (key: PdKey) => `https://markets.newyorkfed.org/api/pd/get/${key}.json`;

/** The keys the API lists, with their series break, from /api/pd/list/timeseries.json. Pure. */
export function parsePdList(json: unknown): Map<string, { seriesbreak: string; description: string }> | null {
  const list = (json as { pd?: { timeseries?: unknown } } | null)?.pd?.timeseries;
  if (!Array.isArray(list)) return null;
  const out = new Map<string, { seriesbreak: string; description: string }>();
  for (const r of list as Array<Record<string, unknown>>) {
    if (typeof r?.keyid === "string") out.set(r.keyid, { seriesbreak: String(r.seriesbreak ?? ""), description: String(r.description ?? "") });
  }
  return out.size ? out : null;
}

export type PdPoint = { date: string; value: number };
export type PdSeries = { key: PdKey; name: string; latest: PdPoint; weekAgo: PdPoint | null; yearAgo: PdPoint | null; lowYear: number; highYear: number };

/** One net-position series (millions of dollars), newest week first, with a week and a year back. Pure. */
export function parsePdSeries(json: unknown, key: PdKey): PdSeries | null {
  const list = (json as { pd?: { timeseries?: unknown } } | null)?.pd?.timeseries;
  if (!Array.isArray(list)) return null;
  const pts: PdPoint[] = [];
  for (const r of list as Array<Record<string, unknown>>) {
    if (r?.keyid != null && r.keyid !== key) continue;
    const d = typeof r?.asofdate === "string" ? r.asofdate : typeof r?.asOfDate === "string" ? r.asOfDate : "";
    const v = num(r?.value);
    if (!/^\d{4}-\d{2}-\d{2}/.test(d) || v == null) continue;
    pts.push({ date: d.slice(0, 10), value: v });
  }
  if (!pts.length) return null;
  pts.sort((a, b) => b.date.localeCompare(a.date));
  const latest = pts[0];
  const target = Date.parse(`${latest.date}T00:00:00Z`) - 364 * 86400_000;
  const yearAgo = pts.find((p) => Math.abs(Date.parse(`${p.date}T00:00:00Z`) - target) <= 4 * 86400_000) ?? null;
  const year = pts.filter((p) => Date.parse(`${p.date}T00:00:00Z`) > target - 86400_000);
  return {
    key,
    name: PD_SERIES.find((s) => s.key === key)!.name,
    latest,
    weekAgo: pts[1] ?? null,
    yearAgo,
    lowYear: Math.min(...year.map((p) => p.value)),
    highYear: Math.max(...year.map((p) => p.value)),
  };
}

// ---------------------------------------------------------------- EIA-930 grid demand (keyed)

export const GRID_PAGE = "https://www.eia.gov/electricity/gridmonitor/dashboard/electric_overview/US48/US48";
export const EIA_SIGNUP_930 = "https://www.eia.gov/opendata/register.php";

/** Lower 48 daily demand, newest first; the key is added only inside the loader. */
export function gridDemandUrl(key: string, length = 400): string {
  const p = new URLSearchParams();
  p.set("api_key", key);
  p.set("frequency", "daily");
  p.append("data[0]", "value");
  p.append("facets[respondent][]", "US48");
  p.append("facets[type][]", "D");
  p.append("facets[timezone][]", "Eastern");
  p.set("sort[0][column]", "period");
  p.set("sort[0][direction]", "desc");
  p.set("offset", "0");
  p.set("length", String(length));
  return `https://api.eia.gov/v2/electricity/rto/daily-region-data/data/?${p.toString()}`;
}

export type GridDemand = { latest: { date: string; mwh: number }; weekAvg: number; prevWeekAvg: number | null; yearAgoWeekAvg: number | null; unit: string };

/** Daily Lower 48 demand: the newest day, the last 7 days' average, the 7 before, and the same 7 a year back. Pure. */
export function parseGridDemand(json: unknown): GridDemand | null {
  const data = (json as { response?: { data?: unknown } } | null)?.response?.data;
  if (!Array.isArray(data)) return null;
  const pts: Array<{ date: string; mwh: number }> = [];
  let unit = "megawatthours";
  for (const r of data as Array<Record<string, unknown>>) {
    if (r?.respondent != null && r.respondent !== "US48") continue;
    if (r?.type != null && r.type !== "D") continue;
    const d = typeof r?.period === "string" ? r.period : "";
    const v = num(r?.value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || v == null || v <= 0) continue;
    if (typeof r["value-units"] === "string") unit = r["value-units"] as string;
    pts.push({ date: d, mwh: v });
  }
  if (pts.length < 7) return null;
  pts.sort((a, b) => b.date.localeCompare(a.date));
  const avg = (xs: Array<{ mwh: number }>) => xs.reduce((s, x) => s + x.mwh, 0) / xs.length;
  const week = pts.slice(0, 7);
  const prev = pts.slice(7, 14);
  const startYa = addDays(pts[0].date, -364);
  const ya = pts.filter((p) => p.date <= startYa).slice(0, 7);
  return { latest: pts[0], weekAvg: avg(week), prevWeekAvg: prev.length === 7 ? avg(prev) : null, yearAgoWeekAvg: ya.length === 7 ? avg(ya) : null, unit };
}
