// Supply and demand for the Commodities tab (2026-12-06). Pure parsers; commodities.server.ts makes the requests.
// Every figure is shown as context: none has been tested here as a signal, and none is used in any score.
//
// Sources (no key), each shape confirmed with live requests on 2026-12-06; fixtures in src/lib/__fixtures__/commodities/:
//   EIA weekly petroleum history pages (www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=<series>&f=W): the same
//     weekly figures as the Weekly Petroleum Status Report, as an HTML table back to the 1980s: one row per month,
//     up to five (week-ending date, value) pairs. Series: WCESTUS1 commercial crude stocks, WGTSTUS1 total gasoline
//     stocks, WDISTUS1 distillate stocks, W_EPC0_SAX_YCUOK_MBBL Cushing crude stocks (thousand barrels each), WPULEUS3
//     refinery utilisation (percent). EIA_API_KEY is not needed for any of it.
//   EIA Weekly Natural Gas Storage Report (ir.eia.gov/ngs/wngsr.json): Lower 48 and regional working gas with EIA's
//     own 5-year average, net change and year-ago figure (billion cubic feet). The file starts with a byte-order mark.
//   USDA World Agricultural Supply and Demand Estimates (WASDE), the text edition, newest release found on the
//     ESMIS publication page (usda.library.cornell.edu/concern/publications/3t945q76s): US balance sheets for corn,
//     soybeans, wheat, cotton and sugar, and US beef and pork supply and use.
//   US Treasury daily real yield curve (home.treasury.gov, CSV for one year, columns Date,"5 YR","7 YR","10 YR",...).
// EIA and USDA data are public domain; the Treasury's are public.

import { csvLine, num } from "./feed-parse.ts";

const DAY = 86400_000;
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

/** A host answered with a bot check or block page instead of data. The loader treats it as a refusal. */
export function looksLikeChallenge(text: unknown): boolean {
  if (typeof text !== "string") return false;
  const head = text.slice(0, 4000);
  return /<title>\s*(Just a moment|Attention Required|Access Denied|Request Rejected|Security check)/i.test(head) || /cf-chl-|challenge-platform|captcha/i.test(head);
}

// ------------------------------------------------------------------ EIA weekly petroleum history

export type EiaSeriesId = "crude" | "gasoline" | "distillate" | "cushing" | "refinery";
export const EIA_LEAF: Record<EiaSeriesId, { series: string; name: string; unit: "kb" | "%"; page: string }> = {
  crude: { series: "WCESTUS1", name: "US commercial crude oil stocks (excluding the SPR)", unit: "kb", page: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=WCESTUS1&f=W" },
  cushing: { series: "W_EPC0_SAX_YCUOK_MBBL", name: "Crude oil stocks at Cushing, Oklahoma (the WTI delivery point)", unit: "kb", page: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=W_EPC0_SAX_YCUOK_MBBL&f=W" },
  gasoline: { series: "WGTSTUS1", name: "US total gasoline stocks", unit: "kb", page: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=WGTSTUS1&f=W" },
  distillate: { series: "WDISTUS1", name: "US distillate fuel oil stocks (diesel and heating oil)", unit: "kb", page: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=WDISTUS1&f=W" },
  refinery: { series: "WPULEUS3", name: "US refinery utilisation (share of operable capacity in use)", unit: "%", page: "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=WPULEUS3&f=W" },
};
export const EIA_LEAF_IDS: EiaSeriesId[] = ["crude", "cushing", "gasoline", "distillate", "refinery"];
export const eiaLeafUrl = (id: EiaSeriesId) => EIA_LEAF[id].page;
export const WPSR_PAGE = "https://www.eia.gov/petroleum/supply/weekly/";

const MON: Record<string, number> = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };

export type WeekPoint = { date: string; value: number };

/** Every (week-ending date, value) in an EIA history page, oldest first. Pure. */
export function parseEiaLeaf(html: unknown): WeekPoint[] | null {
  if (typeof html !== "string") return null;
  const out: WeekPoint[] = [];
  const rowRe = /<td class='B6'>(?:&nbsp;)*\s*(\d{4})-([A-Z][a-z]{2})<\/td>([\s\S]*?)<\/tr>/g;
  for (const row of html.matchAll(rowRe)) {
    const year = Number(row[1]);
    const mon = MON[row[2]];
    if (!mon) continue;
    const pairRe = /<td class='B5'>\s*(\d{2})\/(\d{2})(?:&nbsp;)*\s*<\/td>\s*<td class='B3'>\s*([-\d,.]+)/g;
    for (const p of row[3].matchAll(pairRe)) {
      const mm = Number(p[1]);
      const dd = Number(p[2]);
      const v = num(p[3]);
      if (v == null || !mm || !dd) continue;
      // A week listed under January can end on a December date of the year before.
      const y = mm > mon ? year - 1 : year;
      out.push({ date: `${y}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`, value: v });
    }
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out.length ? out : null;
}

export type WeeklyStat = {
  date: string;
  value: number;
  weekChange: number | null;
  yearAgo: number | null;
  /** The five years before this one, the same week (nearest report within 4 days of the same calendar date). */
  avg5: number | null;
  min5: number | null;
  max5: number | null;
  years5: string;
  /** value / avg5 − 1 (for a percent series, the difference in points instead). */
  vsAvg5: number | null;
  vsYear: number | null;
  /** Change over the last four weeks. */
  fourWeekChange: number | null;
  /** The last 26 weeks, oldest first, for a small chart. */
  recent: WeekPoint[];
};

const nearest = (pts: WeekPoint[], target: number, within = 4): WeekPoint | null => {
  let best: WeekPoint | null = null;
  let gap = Infinity;
  for (const p of pts) {
    const g = Math.abs(Date.parse(`${p.date}T00:00:00Z`) - target);
    if (g < gap) {
      gap = g;
      best = p;
    }
  }
  return best && gap <= within * DAY ? best : null;
};

/**
 * The newest week against last week, the same week a year back and the same week in each of the five years before
 * (EIA's own "5-year average" uses the five previous years too). `percent` series compare in points. Pure.
 */
export function weeklyStat(pts: WeekPoint[] | null, percent = false): WeeklyStat | null {
  if (!pts || pts.length < 2) return null;
  const last = pts[pts.length - 1];
  const t = Date.parse(`${last.date}T00:00:00Z`);
  const y = Number(last.date.slice(0, 4));
  const md = last.date.slice(4);
  const prior: number[] = [];
  for (let k = 1; k <= 5; k++) {
    const p = nearest(pts, Date.parse(`${y - k}${md}T00:00:00Z`));
    if (p) prior.push(p.value);
  }
  const yearAgo = nearest(pts, Date.parse(`${y - 1}${md}T00:00:00Z`));
  const avg5 = prior.length === 5 ? prior.reduce((s, x) => s + x, 0) / 5 : null;
  const four = pts.length >= 5 ? pts[pts.length - 5] : null;
  const cmp = (a: number, b: number) => (percent ? round(a - b, 2) : round(a / b - 1));
  return {
    date: last.date,
    value: last.value,
    weekChange: round(last.value - pts[pts.length - 2].value, 3),
    yearAgo: yearAgo?.value ?? null,
    avg5: avg5 != null ? round(avg5, 2) : null,
    min5: prior.length === 5 ? Math.min(...prior) : null,
    max5: prior.length === 5 ? Math.max(...prior) : null,
    years5: `${y - 5}–${y - 1}`,
    vsAvg5: avg5 != null && avg5 !== 0 ? cmp(last.value, avg5) : null,
    vsYear: yearAgo && yearAgo.value !== 0 ? cmp(last.value, yearAgo.value) : null,
    fourWeekChange: four && t - Date.parse(`${four.date}T00:00:00Z`) <= 35 * DAY ? round(last.value - four.value, 3) : null,
    recent: pts.slice(-26),
  };
}

// ------------------------------------------------------------------ EIA natural gas storage

export const WNGSR_URL = "https://ir.eia.gov/ngs/wngsr.json";
export const WNGSR_PAGE = "https://ir.eia.gov/ngs/ngs.html";

export type GasRegion = { name: string; value: number; netChange: number | null; yearAgo: number | null; avg5: number | null; vsAvg5: number | null; vsYear: number | null };
export type GasStorage = { week: string; released: string | null; avgYears: string | null; total: GasRegion; regions: GasRegion[] };

/** The Lower 48 total and each region, with EIA's own 5-year average and year-ago comparison. Pure. */
export function parseWngsr(raw: unknown): GasStorage | null {
  let j: unknown = raw;
  if (typeof raw === "string") {
    try {
      j = JSON.parse(raw.replace(/^\uFEFF/, ""));
    } catch {
      return null;
    }
  }
  const o = j as { current_week?: unknown; week_ago?: unknown; year_ago?: unknown; release_date?: unknown; "5yr_avg"?: unknown; series?: unknown } | null;
  if (!o || typeof o.current_week !== "string" || !Array.isArray(o.series)) return null;
  const week = o.current_week;
  // e2e6: the year-ago row is the week EIA names (year_ago), never "the first row dated last year": in a report's first
  // week of January, the week before (week_ago) is dated last year too, and was taken as the year-ago figure.
  const yearAgoWeek = typeof o.year_ago === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.year_ago) ? o.year_ago : null;
  const weekAgo = typeof o.week_ago === "string" ? o.week_ago : null;
  const regions: GasRegion[] = [];
  for (const s of o.series as Array<{ name?: unknown; calculated?: Record<string, unknown>; data?: unknown }>) {
    const data = Array.isArray(s?.data) ? (s.data as unknown[][]) : [];
    const cur = data.find((d) => Array.isArray(d) && d[0] === week);
    const v = num(cur?.[1]);
    if (typeof s?.name !== "string" || v == null) continue;
    const c = s.calculated ?? {};
    const rowsOf = data.filter((d) => Array.isArray(d) && typeof d[0] === "string" && d[0] !== week && d[0] !== weekAgo);
    const yearRow = yearAgoWeek ? data.find((d) => Array.isArray(d) && d[0] === yearAgoWeek) : rowsOf.find((d) => Math.abs(Date.parse(`${d[0]}T00:00:00Z`) - Date.parse(`${Number(week.slice(0, 4)) - 1}${week.slice(4)}T00:00:00Z`)) <= 4 * 86_400_000);
    const pctAvg = num(c["pct-chg_5yr-avg"]);
    const pctYear = num(c["pct-change_yrago"]);
    regions.push({
      name: s.name.replace(/\b\w/g, (m) => m.toUpperCase()).replace(/ States$/, " states"),
      value: v,
      netChange: num(c.net_change),
      yearAgo: num(yearRow?.[1]),
      avg5: num(c["5yr-avg"]),
      vsAvg5: pctAvg != null ? round(pctAvg / 100) : null,
      vsYear: pctYear != null ? round(pctYear / 100) : null,
    });
  }
  const total = regions.find((r) => /lower 48/i.test(r.name));
  if (!total) return null;
  const rel = typeof o.release_date === "string" ? /^(\d{4})-([A-Z][a-z]{2})-(\d{2})/.exec(o.release_date) : null;
  return {
    week,
    released: rel && MON[rel[2]] ? `${rel[1]}-${String(MON[rel[2]]).padStart(2, "0")}-${rel[3]}` : null,
    avgYears: typeof o["5yr_avg"] === "string" ? (/\((\d{4}-\d{2})\)/.exec(o["5yr_avg"])?.[1] ?? null) : null,
    total,
    regions: regions.filter((r) => r !== total),
  };
}

// ------------------------------------------------------------------ USDA WASDE

export const ESMIS_WASDE_PAGE = "https://usda.library.cornell.edu/concern/publications/3t945q76s?locale=en";
export const WASDE_PAGE = "https://www.usda.gov/about-usda/general-information/staff-offices/office-chief-economist/commodity-markets/wasde-report";

/** The newest WASDE text file linked from the ESMIS publication page (by the file's own month and year). Pure. */
export function latestWasdeTxt(html: unknown): { url: string; month: string } | null {
  if (typeof html !== "string") return null;
  let best: { url: string; key: number; month: string } | null = null;
  for (const m of html.matchAll(/href="([^"]*\/wasde(\d{2})(\d{2})\.txt)"/g)) {
    const mm = Number(m[2]);
    const yy = Number(m[3]);
    if (mm < 1 || mm > 12) continue;
    const key = (2000 + yy) * 12 + mm;
    if (!best || key > best.key) {
      const url = m[1].startsWith("http") ? m[1] : `https://usda.library.cornell.edu${m[1].startsWith("/") ? "" : "/"}${m[1]}`;
      best = { url, key, month: `${2000 + yy}-${String(mm).padStart(2, "0")}` };
    }
  }
  return best ? { url: best.url, month: best.month } : null;
}

export type BalanceCol = { label: string; production: number | null; exports: number | null; totalUse: number | null; endingStocks: number | null; stocksToUse: number | null; price: number | null; yield: number | null };
export type BalanceSheet = { id: "corn" | "soybeans" | "wheat" | "cotton" | "sugar"; name: string; unit: string; priceUnit: string; cols: BalanceCol[] };
export type MeatYear = { label: string; production: number | null; exports: number | null; endingStocks: number | null; use: number | null; perCapita: number | null; priorProduction: number | null };
export type MeatSheet = { id: "beef" | "pork"; unit: string; years: MeatYear[] };
export type Wasde = { report: string; sheets: BalanceSheet[]; meats: MeatSheet[] };

const NUM_RE = /-?\d[\d,]*\.?\d*/g;
const lastN = (line: string, n: number): Array<number | null> => {
  const xs = (line.match(NUM_RE) ?? []).map((s) => num(s));
  return xs.length >= n ? xs.slice(-n) : [...Array(n - xs.length).fill(null), ...xs];
};

/** Rows of one table from `start` to the next ===== line after at least one data row: label → last four numbers. */
function tableRows(lines: string[], start: number, stopAt?: RegExp): Map<string, Array<number | null>> {
  const rows = new Map<string, Array<number | null>>();
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^={10,}/.test(l.trim()) && rows.size) break;
    if (stopAt && stopAt.test(l)) break;
    const m = /^\s*([A-Za-z]\S*(?:\s+\S+)*?)\s+((?:-?\d[\d,]*\.?\d*\s+){3}-?\d[\d,]*\.?\d*)\s*$/.exec(l);
    if (!m) continue;
    // Footnote marks ("Production 2/") are dropped from the label.
    const label = m[1].replace(/\s+\d\/$/, "").replace(/\s+/g, " ").trim();
    if (!rows.has(label)) rows.set(label, lastN(l, 4));
  }
  return rows;
}

/** Column labels from a table's header lines ("2024/25", "2025/26 Est.", "2026/27 Proj." twice, then the months). */
function headerCols(lines: string[], start: number): string[] | null {
  for (let i = start; i < Math.min(lines.length, start + 8); i++) {
    const years = lines[i].match(/\d{4}\/\d{2}/g);
    if (years && years.length === 4) {
      const months = (lines[i + 1] ?? "").match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g) ?? [];
      const est = /Est/.test(lines[i]) ? " est." : "";
      return [years[0], `${years[1]}${est}`, `${years[2]} proj.${months[0] ? ` (${months[0]})` : ""}`, `${years[3]} proj.${months[1] ? ` (${months[1]})` : ""}`];
    }
  }
  return null;
}

const pick = (rows: Map<string, Array<number | null>>, ...names: RegExp[]): Array<number | null> => {
  for (const re of names) for (const [k, v] of rows) if (re.test(k)) return v;
  return [null, null, null, null];
};

function sheet(id: BalanceSheet["id"], name: string, unit: string, priceUnit: string, cols: string[], rows: Map<string, Array<number | null>>): BalanceSheet | null {
  const prod = pick(rows, /^Production/);
  const exp = pick(rows, /^Exports/);
  const use = pick(rows, /^Use, Total$/, /^Total Use$/);
  const end = pick(rows, /^Ending Stocks$/);
  const price = pick(rows, /^Avg\. ?Farm ?Price/);
  const yld = pick(rows, /^Yield per Harvested/);
  const stu = pick(rows, /^Stocks to Use Ratio$/);
  if (end.every((x) => x == null)) return null;
  return {
    id,
    name,
    unit,
    priceUnit,
    cols: cols.map((label, i) => ({
      label,
      production: prod[i],
      exports: exp[i],
      totalUse: use[i],
      endingStocks: end[i],
      stocksToUse: stu[i] != null ? round(stu[i]! / 100) : end[i] != null && use[i] ? round(end[i]! / use[i]!) : null,
      price: price[i],
      yield: yld[i],
    })),
  };
}

function meat(lines: string[], from: number, id: MeatSheet["id"]): MeatSheet | null {
  const label = id === "beef" ? /^Beef\s*$/ : /^Pork\s*$/;
  const at = lines.findIndex((l, i) => i > from && label.test(l.trim()));
  if (at < 0) return null;
  const years: MeatYear[] = [];
  let pending: string | null = null;
  let lastRow: Array<number | null> | null = null;
  let priorRow: Array<number | null> | null = null;
  const flush = () => {
    if (pending && lastRow) years.push({ label: pending, production: lastRow[1], exports: lastRow[4], endingStocks: lastRow[5], use: lastRow[6], perCapita: lastRow[7], priorProduction: priorRow?.[1] ?? null });
    pending = null;
    lastRow = null;
    priorRow = null;
  };
  for (let i = at + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || /^[A-Z][a-z]+\s*$/.test(t) || /^[A-Z][A-Za-z&]+\d*\/?\s*$/.test(t) || /^=+/.test(t)) {
      if (/^[A-Z]/.test(t) || /^=+/.test(t)) break;
      continue;
    }
    const full = /^(\d{4})\s+((?:-?\d[\d,]*\.?\d*\s+){7}-?\d[\d,]*\.?\d*)$/.exec(t);
    const head = /^(\d{4}) Proj\.\s*$/.exec(t);
    const month = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+((?:-?\d[\d,]*\.?\d*\s+){7}-?\d[\d,]*\.?\d*)$/.exec(t);
    if (full) {
      flush();
      pending = full[1];
      lastRow = lastN(full[2], 8);
      flush();
    } else if (head) {
      flush();
      pending = `${head[1]} proj.`;
    } else if (month && pending) {
      priorRow = lastRow;
      lastRow = lastN(month[2], 8);
    }
  }
  flush();
  return years.length ? { id, unit: "million pounds", years } : null;
}

/** US balance sheets and meats from the WASDE text edition. Pure. */
export function parseWasde(text: unknown): Wasde | null {
  if (typeof text !== "string" || !/WASDE/.test(text)) return null;
  const lines = text.split(/\r?\n/);
  const report = /WASDE\s*-\s*\d+\s*-\s*\d+\s+([A-Z][a-z]+ \d{4})/.exec(text)?.[1] ?? "";
  const sheets: BalanceSheet[] = [];
  const find = (re: RegExp, from = 0) => lines.findIndex((l, i) => i >= from && re.test(l));
  const wheat = find(/U\.S\. Wheat Supply and Use/);
  if (wheat >= 0) {
    const cols = headerCols(lines, wheat);
    const s = cols && sheet("wheat", "Wheat", "million bushels", "$ a bushel", cols, tableRows(lines, wheat + 4));
    if (s) sheets.push(s);
  }
  const fg = find(/U\.S\. Feed Grain and Corn Supply and Use/);
  if (fg >= 0) {
    const cols = headerCols(lines, fg);
    const corn = find(/^CORN\s*$/, fg);
    const s = cols && corn > 0 && sheet("corn", "Corn", "million bushels", "$ a bushel", cols, tableRows(lines, corn));
    if (s) sheets.push(s);
  }
  const soy = find(/U\.S\. Soybeans and Products Supply and Use/);
  if (soy >= 0) {
    const cols = headerCols(lines, soy);
    const beans = find(/^SOYBEANS\s*$/, soy);
    const s = cols && beans > 0 && sheet("soybeans", "Soybeans", "million bushels", "$ a bushel", cols, tableRows(lines, beans, /^SOYBEAN (OIL|MEAL)/));
    if (s) sheets.push(s);
  }
  const cot = find(/U\.S\. Cotton Supply and Use/);
  if (cot >= 0) {
    const cols = headerCols(lines, cot);
    const s = cols && sheet("cotton", "Cotton", "million 480 lb bales", "cents a pound", cols, tableRows(lines, cot + 4));
    if (s) sheets.push(s);
  }
  const sug = find(/U\.S\. Sugar Supply and Use/);
  if (sug >= 0) {
    const cols = headerCols(lines, sug);
    const s = cols && sheet("sugar", "Sugar", "thousand short tons, raw value", "", cols, tableRows(lines, sug + 4));
    if (s) sheets.push(s);
  }
  const meats: MeatSheet[] = [];
  const m = find(/U\.S\. Meats Supply and Use/);
  if (m >= 0) {
    for (const id of ["beef", "pork"] as const) {
      const x = meat(lines, m, id);
      if (x) meats.push(x);
    }
  }
  if (!sheets.length && !meats.length) return null;
  return { report, sheets, meats };
}

// ------------------------------------------------------------------ Treasury real yields

export const REAL_YIELD_PAGE = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_real_yield_curve";
export const realYieldUrl = (year: number) =>
  `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=daily_treasury_real_yield_curve&field_tdr_date_value=${year}&page&_format=csv`;

export type RealYields = { date: string; y5: number | null; y10: number | null; y30: number | null; y10MonthAgo: number | null; y10YearLo: number | null; y10YearHi: number | null };

/** The newest row, with the 10-year a month (21 published days) back and its range over the rows given. Pure. */
export function parseRealYields(...csvs: unknown[]): RealYields | null {
  const rows: Array<{ date: string; y5: number | null; y10: number | null; y30: number | null }> = [];
  for (const csv of csvs) {
    if (typeof csv !== "string") continue;
    const lines = csv.trim().split(/\r?\n/);
    const head = csvLine(lines.shift() ?? "").map((h) => h.trim());
    const ix = (n: string) => head.indexOf(n);
    if (ix("Date") < 0 || ix("10 YR") < 0) continue;
    for (const l of lines) {
      const c = csvLine(l);
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((c[ix("Date")] ?? "").trim());
      if (!m) continue;
      rows.push({ date: `${m[3]}-${m[1]}-${m[2]}`, y5: num(c[ix("5 YR")]), y10: num(c[ix("10 YR")]), y30: num(c[ix("30 YR")]) });
    }
  }
  const seen = new Set<string>();
  const xs = rows.filter((r) => (seen.has(r.date) ? false : (seen.add(r.date), true))).sort((a, b) => b.date.localeCompare(a.date));
  if (!xs.length || !finite(xs[0].y10)) return null;
  const tens = xs.slice(0, 260).map((r) => r.y10).filter(finite);
  return { ...xs[0], y10MonthAgo: xs[21]?.y10 ?? null, y10YearLo: tens.length > 200 ? Math.min(...tens) : null, y10YearHi: tens.length > 200 ? Math.max(...tens) : null };
}
