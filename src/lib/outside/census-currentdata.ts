// Census Bureau economic indicators, keyless. The Census "Time Series / Trend Charts" tool
// (www.census.gov/econ/currentdata/) links each report's whole dataset as one zip ("Download all data for this
// report/survey"): https://www.census.gov/econ_getzippedfile/?programCode=<PROGRAM>. The zip holds <PROGRAM>-mf.csv,
// laid out as the README in the same zip describes: sections CATEGORIES, DATA TYPES, ERROR TYPES, GEO LEVELS,
// TIME PERIODS, NOTES, DATA UPDATED ON and DATA, each a small CSV, with DATA rows linked to the others by index.
// Checked from this machine on 2026-12-08: MARTS, RESCONST and RESSALES each answered 200 with a zip (about 240, 360
// and 110 KB). No key, no sign-up. Public domain (US government work). The api.census.gov route needs a key and is
// not used.
//
// Pure: parsing only. The server loader (keyed-sources.server.ts, loadCensusIndicators) fetches and unzips.

export const CENSUS_ZIP_URL = (program: string) => `https://www.census.gov/econ_getzippedfile/?programCode=${encodeURIComponent(program)}`;
export const CENSUS_PAGE = "https://www.census.gov/econ/currentdata/";

export type CensusSeries = { id: string; label: string; unit: string; program: string; category: string; dataType: string; note?: string };

/** The headline monthly figures, seasonally adjusted, national. Starts, permits and home sales are annual rates. */
export const CENSUS_SERIES: CensusSeries[] = [
  { id: "retail", label: "Retail and food services sales", unit: "$ millions in the month", program: "MARTS", category: "44X72", dataType: "SM", note: "The newest month is the advance estimate, revised the next month." },
  { id: "starts", label: "Housing starts", unit: "thousand units, annual rate", program: "RESCONST", category: "ASTARTS", dataType: "TOTAL" },
  { id: "permits", label: "Building permits", unit: "thousand units, annual rate", program: "RESCONST", category: "APERMITS", dataType: "TOTAL" },
  { id: "newhomes", label: "New single-family homes sold", unit: "thousand homes, annual rate", program: "RESSALES", category: "ASOLD", dataType: "TOTAL" },
];
/** The reports to download, each once, in the order of CENSUS_SERIES. */
export const CENSUS_PROGRAMS = [...new Set(CENSUS_SERIES.map((s) => s.program))];

export type CensusPoint = { month: string; value: number };
export type CensusRead = {
  id: string;
  label: string;
  unit: string;
  program: string;
  latest: CensusPoint | null;
  /** The calendar month before the latest; null when that month has no figure (never a further-back month). */
  prior: CensusPoint | null;
  yearAgo: CensusPoint | null;
  /** latest / prior - 1, as a fraction; null without a prior month or with a zero prior. */
  change: number | null;
  yearChange: number | null;
  /** When the Census Bureau last updated the dataset (its own "DATA UPDATED ON" line), as YYYY-MM-DD. */
  updated: string | null;
  note: string | null;
};

/** One line of a CSV section: fields split on commas outside double quotes. */
function csvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const SECTIONS = new Set(["CATEGORIES", "DATA TYPES", "ERROR TYPES", "GEO LEVELS", "TIME PERIODS", "NOTES", "DATA UPDATED ON", "DATA"]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Oct-2026" or "Oct2026" to "2026-10"; quarters and years give null (only monthly series are read). */
export function censusMonth(name: string): string | null {
  const m = /^([A-Z][a-z]{2})-?(\d{4})$/.exec(name.trim());
  if (!m) return null;
  const i = MONTHS.indexOf(m[1]);
  return i < 0 ? null : `${m[2]}-${String(i + 1).padStart(2, "0")}`;
}

/** "Tuesday, 17-Nov-26 07:30:44 EST" to "2026-11-17". */
export function censusUpdated(line: string | null | undefined): string | null {
  const m = /(\d{1,2})-([A-Z][a-z]{2})-(\d{2,4})/.exec(line ?? "");
  if (!m) return null;
  const i = MONTHS.indexOf(m[2]);
  if (i < 0) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${y}-${String(i + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

export type CensusTable = {
  categories: Map<string, string>;
  dataTypes: Map<string, string>;
  geos: Map<string, string>;
  periods: Map<string, string>;
  updated: string | null;
  /** DATA rows as objects keyed by the section's own header. */
  rows: Array<Record<string, string>>;
};

/** A <PROGRAM>-mf.csv file, split into its sections. Null when it is not one. Pure. */
export function parseCensusCsv(text: unknown): CensusTable | null {
  if (typeof text !== "string" || !text.includes("TIME PERIODS") || !/\nDATA\r?\n/.test(text)) return null;
  const sections = new Map<string, string[]>();
  let cur: string[] | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\r$/, "");
    if (SECTIONS.has(line.trim())) {
      cur = [];
      sections.set(line.trim(), cur);
      continue;
    }
    if (cur && line.trim()) cur.push(line);
  }
  const idxMap = (name: string, codeCol: string) => {
    const lines = sections.get(name) ?? [];
    const head = lines.length ? csvLine(lines[0]) : [];
    const ii = head.findIndex((h) => /_idx$/.test(h));
    const ic = head.indexOf(codeCol);
    const out = new Map<string, string>();
    if (ii < 0 || ic < 0) return out;
    for (const l of lines.slice(1)) {
      const f = csvLine(l);
      if (f[ii] && f[ic]) out.set(f[ii].trim(), f[ic].trim());
    }
    return out;
  };
  const data = sections.get("DATA") ?? [];
  if (data.length < 2) return null;
  const head = csvLine(data[0]).map((h) => h.trim());
  if (!head.includes("per_idx") || !head.includes("val")) return null;
  const rows = data.slice(1).map((l) => {
    const f = csvLine(l);
    const r: Record<string, string> = {};
    head.forEach((h, i) => (r[h] = (f[i] ?? "").trim()));
    return r;
  });
  return {
    categories: idxMap("CATEGORIES", "cat_code"),
    dataTypes: idxMap("DATA TYPES", "dt_code"),
    geos: idxMap("GEO LEVELS", "geo_code"),
    periods: idxMap("TIME PERIODS", "per_name"),
    updated: censusUpdated((sections.get("DATA UPDATED ON") ?? [])[0]),
    rows,
  };
}

const keyOf = (map: Map<string, string>, code: string) => [...map.entries()].find(([, c]) => c === code)?.[0] ?? null;
const prevMonth = (m: string, back: number) => {
  const [y, mo] = m.split("-").map(Number);
  const t = y * 12 + (mo - 1) - back;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};

/**
 * One series out of a parsed file: national (US), seasonally adjusted, estimates only (no error rows), monthly.
 * The latest month is the newest with a numeric value; "NA" and "Z" are skipped, never read as zero. The month
 * before and the year before must be exactly those calendar months, or they are null. Pure.
 */
export function censusSeries(t: CensusTable | null, s: CensusSeries): CensusRead | null {
  if (!t) return null;
  const cat = keyOf(t.categories, s.category);
  const dt = keyOf(t.dataTypes, s.dataType);
  const geo = keyOf(t.geos, "US");
  if (!cat || !dt || !geo) return null;
  const pts = new Map<string, number>();
  for (const r of t.rows) {
    if (r.cat_idx !== cat || r.dt_idx !== dt || r.geo_idx !== geo || r.is_adj !== "1") continue;
    if (r.et_idx != null && r.et_idx !== "" && r.et_idx !== "0") continue;
    const month = censusMonth(t.periods.get(r.per_idx) ?? "");
    const v = /^-?\d+(\.\d+)?$/.test(r.val.replace(/,/g, "")) ? Number(r.val.replace(/,/g, "")) : null;
    if (!month || v == null || !Number.isFinite(v)) continue;
    pts.set(month, v);
  }
  const months = [...pts.keys()].sort();
  if (!months.length) return null;
  const lm = months[months.length - 1];
  const at = (m: string): CensusPoint | null => (pts.has(m) ? { month: m, value: pts.get(m)! } : null);
  const latest = at(lm)!;
  const prior = at(prevMonth(lm, 1));
  const yearAgo = at(prevMonth(lm, 12));
  return {
    id: s.id, label: s.label, unit: s.unit, program: s.program, latest, prior, yearAgo,
    // Simple percent change on the month and on the year, as the Census Bureau reports them.
    change: prior && prior.value ? latest.value / prior.value - 1 : null,
    yearChange: yearAgo && yearAgo.value ? latest.value / yearAgo.value - 1 : null,
    updated: t.updated, note: s.note ?? null,
  };
}
