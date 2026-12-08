// Market-wide context the site did not read before (feeds round 2, 2026-12-08): three free, keyless public sources,
// each shape confirmed with a live read on 2026-12-08 (fixtures in src/lib/__fixtures__/market-wide/). Pure: the
// requests are made by market-wide.server.ts through feed-store.server.ts (polite-fetch).
//
//   OFR Financial Stress Index   www.financialresearch.gov/financial-stress-index/data/fsi.csv (one CSV, about 0.5 MB,
//     every trading day since 2000). The Office of Financial Research's daily index of stress across 33 market
//     variables; zero is average stress over its history, positive is above average. Its five parts (credit, equity
//     valuation, safe assets, funding, volatility) add up to the index. US government work, public.
//   OFR money market fund holdings  data.financialresearch.gov/v1 (the Short-term Funding Monitor API, keyless): total
//     money market fund investments and the part in US Treasury securities, monthly, from the funds' SEC Form N-MFP
//     filings. US government work, public.
//   BIS central bank policy rates  stats.bis.org/api/v1 (SDMX, keyless), dataflow WS_CBPOL: each central bank's policy
//     rate, the newest daily value and two years of month-end values. The BIS lets its statistics be reused with the
//     source named. Its US figure is the middle of the Fed's target range.
//
// Context only: none of these feeds a score, a pick or a forecast on the site. A missing value is never read as zero.

export const FSI_URL = "https://www.financialresearch.gov/financial-stress-index/data/fsi.csv";
export const FSI_PAGE = "https://www.financialresearch.gov/financial-stress-index/";
export const MMF_PAGE = "https://www.financialresearch.gov/short-term-funding-monitor/datasets/mmf/";
export const BIS_PAGE = "https://data.bis.org/topics/CBPOL";
export const MMF_SERIES = { total: "MMF-MMF_TOT-M", treasury: "MMF-MMF_T_TOT-M" } as const;
export const mmfUrl = (mnemonic: string, start: string) => `https://data.financialresearch.gov/v1/series/timeseries?mnemonic=${encodeURIComponent(mnemonic)}&start_date=${start}`;
export const bisDailyUrl = () => "https://stats.bis.org/api/v1/data/WS_CBPOL/D..?lastNObservations=1&format=csv&detail=dataonly";
export const bisMonthlyUrl = (startMonth: string) => `https://stats.bis.org/api/v1/data/WS_CBPOL/M..?startPeriod=${startMonth}&format=csv&detail=dataonly`;

const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t || /^nan$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/** A CSV line split on commas (none of these files quote a field that holds a comma in the columns read here). */
const cells = (line: string) => line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));

// ------------------------------------------------------------------ OFR Financial Stress Index

export const FSI_PARTS = ["Credit", "Equity valuation", "Safe assets", "Funding", "Volatility"] as const;
export type FsiPart = (typeof FSI_PARTS)[number];
export type FsiView = {
  date: string;
  value: number;
  /** The five parts on the newest day (a part the file leaves blank is left out). */
  parts: Partial<Record<FsiPart, number>>;
  weekAgo: { date: string; value: number } | null;
  yearAgo: { date: string; value: number } | null;
  /** Share of all earlier days in the file with a lower reading (0 to 1), and how many days that is over. */
  rank: number | null;
  days: number;
  since: string | null;
  /** The last 130 trading days, oldest first, for a small line. */
  trail: Array<{ date: string; value: number }>;
};

/** The newest point on or before `iso` in an ascending list. */
function onOrBefore(rows: Array<{ date: string; value: number }>, iso: string): { date: string; value: number } | null {
  let hit: { date: string; value: number } | null = null;
  for (const r of rows) {
    if (r.date > iso) break;
    hit = r;
  }
  return hit;
}
const minusDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - days * 86400_000).toISOString().slice(0, 10);

/** The OFR FSI file. Null when no day carries an index value. */
export function parseFsi(text: string): FsiView | null {
  const lines = String(text ?? "").trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const head = cells(lines[0]);
  const at = (name: string) => head.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const iDate = at("Date");
  const iFsi = at("OFR FSI");
  if (iDate < 0 || iFsi < 0) return null;
  const rows: Array<{ date: string; value: number; cols: string[] }> = [];
  for (const line of lines.slice(1)) {
    const c = cells(line);
    const date = c[iDate];
    const value = num(c[iFsi]);
    if (!ISO.test(date ?? "") || value == null) continue;
    rows.push({ date, value, cols: c });
  }
  if (!rows.length) return null;
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const last = rows[rows.length - 1];
  const parts: Partial<Record<FsiPart, number>> = {};
  for (const p of FSI_PARTS) {
    const i = at(p);
    const v = i >= 0 ? num(last.cols[i]) : null;
    if (v != null) parts[p] = v;
  }
  const plain = rows.map((r) => ({ date: r.date, value: r.value }));
  const earlier = plain.slice(0, -1);
  const below = earlier.filter((r) => r.value < last.value).length;
  return {
    date: last.date,
    value: last.value,
    parts,
    weekAgo: onOrBefore(plain, minusDays(last.date, 7)),
    yearAgo: onOrBefore(plain, minusDays(last.date, 365)),
    rank: earlier.length ? round(below / earlier.length, 4) : null,
    days: earlier.length,
    since: plain[0]?.date ?? null,
    trail: plain.slice(-130),
  };
}

/** Plain words for the index level: OFR's own reading of the sign (zero is average stress). */
export function fsiWords(value: number): string {
  if (!Number.isFinite(value)) return "";
  if (Math.abs(value) < 0.25) return "about average stress";
  return value > 0 ? "stress above its long-run average" : "stress below its long-run average";
}

// ------------------------------------------------------------------ OFR money market funds

export type MonthPoint = { month: string; value: number };
export type MmfView = {
  /** Month-end, YYYY-MM-DD. Dollars. */
  latest: MonthPoint;
  monthAgo: MonthPoint | null;
  yearAgo: MonthPoint | null;
  /** Treasury securities held on the same month-end, and their share of the total. */
  treasury: MonthPoint | null;
  treasuryShare: number | null;
  trail: MonthPoint[];
};

/** The OFR API's timeseries answer: [[date, value], ...]. Rows without a date or a finite value are dropped. */
export function parseOfrSeries(json: unknown): MonthPoint[] {
  if (!Array.isArray(json)) return [];
  const out: MonthPoint[] = [];
  for (const row of json) {
    if (!Array.isArray(row)) continue;
    const month = String(row[0] ?? "");
    const value = num(row[1]);
    if (ISO.test(month) && value != null) out.push({ month, value });
  }
  return out.sort((a, b) => a.month.localeCompare(b.month));
}

export function buildMmf(total: MonthPoint[], treasury: MonthPoint[]): MmfView | null {
  const latest = total.at(-1);
  if (!latest) return null;
  const prior = (months: number) => {
    const d = new Date(`${latest.month}T00:00:00Z`);
    const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - months + 1, 0)).toISOString().slice(0, 10);
    return total.find((p) => p.month === target) ?? null;
  };
  const t = treasury.find((p) => p.month === latest.month) ?? null;
  return {
    latest,
    monthAgo: prior(1),
    yearAgo: prior(12),
    treasury: t,
    treasuryShare: t && latest.value > 0 ? round(t.value / latest.value, 4) : null,
    trail: total.slice(-24),
  };
}

// ------------------------------------------------------------------ BIS central bank policy rates

/** BIS area codes to names (the areas WS_CBPOL carries; euro members' own series ended in 1998-2022 and are left out). */
export const BIS_AREAS: Record<string, string> = {
  US: "United States (Fed, middle of the target range)", XM: "Euro area (ECB)", JP: "Japan", GB: "United Kingdom", CN: "China", CA: "Canada",
  AU: "Australia", CH: "Switzerland", SE: "Sweden", NO: "Norway", DK: "Denmark", NZ: "New Zealand", IN: "India", BR: "Brazil",
  MX: "Mexico", KR: "South Korea", ID: "Indonesia", TR: "Turkey", ZA: "South Africa", RU: "Russia", SA: "Saudi Arabia",
  PL: "Poland", CZ: "Czechia", HU: "Hungary", RO: "Romania", IL: "Israel", CL: "Chile", CO: "Colombia", PE: "Peru",
  AR: "Argentina", HK: "Hong Kong", MY: "Malaysia", TH: "Thailand", PH: "Philippines", IS: "Iceland", KW: "Kuwait",
  RS: "Serbia", MK: "North Macedonia", MA: "Morocco", HR: "Croatia",
};
/** Areas listed first, in this order: the largest economies. */
export const BIS_FIRST = ["US", "XM", "JP", "GB", "CN", "CA", "AU", "CH", "IN", "BR", "MX", "KR"];
/** A daily value older than this is a series the BIS no longer updates; it is left out rather than shown as current. */
export const BIS_STALE_DAYS = 120;

export type PolicyRate = {
  area: string;
  name: string;
  rate: number;
  /** The daily observation's date. */
  asOf: string;
  /** Month-end rate twelve months before the newest month-end, and the change since (percentage points). */
  yearAgo: number | null;
  change12m: number | null;
  /** The month the rate last changed (month-end values), or null when it has not changed over the months read. */
  lastMove: { month: string; from: number; to: number } | null;
};

type Obs = { area: string; period: string; value: number };
function parseBis(text: string, freq: "D" | "M"): Obs[] {
  const lines = String(text ?? "").trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const head = cells(lines[0]);
  const iF = head.indexOf("FREQ"), iA = head.indexOf("REF_AREA"), iT = head.indexOf("TIME_PERIOD"), iV = head.indexOf("OBS_VALUE");
  if (iA < 0 || iT < 0 || iV < 0) return [];
  const out: Obs[] = [];
  for (const line of lines.slice(1)) {
    const c = cells(line);
    if (iF >= 0 && c[iF] !== freq) continue;
    const value = num(c[iV]);
    if (value == null || !c[iA] || !c[iT]) continue;
    out.push({ area: c[iA], period: c[iT], value });
  }
  return out;
}

/** The policy-rate table from the daily newest values and the monthly history. Pure; `today` is YYYY-MM-DD. */
export function buildPolicyRates(dailyCsv: string, monthlyCsv: string, today: string): PolicyRate[] {
  const daily = parseBis(dailyCsv, "D");
  const monthly = parseBis(monthlyCsv, "M");
  const byArea = new Map<string, Obs[]>();
  for (const o of monthly) byArea.set(o.area, [...(byArea.get(o.area) ?? []), o]);
  const out: PolicyRate[] = [];
  for (const d of daily) {
    const name = BIS_AREAS[d.area];
    if (!name || !ISO.test(d.period)) continue;
    if (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d.period}T00:00:00Z`) > BIS_STALE_DAYS * 86400_000) continue;
    const months = (byArea.get(d.area) ?? []).sort((a, b) => a.period.localeCompare(b.period));
    const lastM = months.at(-1);
    let yearAgo: number | null = null;
    if (lastM) {
      const [y, m] = lastM.period.split("-").map(Number);
      const key = `${y - 1}-${String(m).padStart(2, "0")}`;
      yearAgo = months.find((o) => o.period === key)?.value ?? null;
    }
    let lastMove: PolicyRate["lastMove"] = null;
    // The newest move: a daily rate unlike the newest month-end counts as this month; otherwise the month-end history.
    if (lastM && lastM.value !== d.value) lastMove = { month: d.period.slice(0, 7), from: lastM.value, to: d.value };
    else
      for (let i = months.length - 1; i > 0; i--) {
        if (months[i].value !== months[i - 1].value) {
          lastMove = { month: months[i].period, from: months[i - 1].value, to: months[i].value };
          break;
        }
      }
    out.push({ area: d.area, name, rate: d.value, asOf: d.period, yearAgo, change12m: yearAgo != null ? round(d.value - yearAgo, 3) : null, lastMove });
  }
  const order = (a: string) => {
    const i = BIS_FIRST.indexOf(a);
    return i < 0 ? 100 : i;
  };
  return out.sort((a, b) => order(a.area) - order(b.area) || a.name.localeCompare(b.name));
}

/** How many of the listed banks moved their rate up, down, or not at all over twelve months (those with a year-ago value). */
export function policyTally(rows: PolicyRate[]): { up: number; down: number; same: number; counted: number } {
  let up = 0, down = 0, same = 0;
  for (const r of rows) {
    if (r.change12m == null) continue;
    if (r.change12m > 0) up++;
    else if (r.change12m < 0) down++;
    else same++;
  }
  return { up, down, same, counted: up + down + same };
}

/** "2026-10" → the first month of the two years read, for the monthly request. Pure. */
export function bisStartMonth(today: string, monthsBack = 26): string {
  const [y, m] = today.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - monthsBack, 1));
  return d.toISOString().slice(0, 7);
}
