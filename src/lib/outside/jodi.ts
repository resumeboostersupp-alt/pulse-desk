// JODI-Oil World Database (www.jodidata.org), free and keyless (global macro round, 2026-12-07). The year's
// "primary" file (crude oil: production, refinery intake, closing stocks) and "secondary" file (oil products: total
// demand) are public CSV downloads, 8 and 19 MB, one row per economy, month, product, flow and unit, updated about
// once a month. The reader streams each file line by line and keeps only the few series below, so the store holds a
// few kilobytes; a file that has not changed since the last read (If-Modified-Since) is not downloaded again.
//
// JODI publishes no world total. The "reporting economies" line sums the economies that gave a figure in both of the
// two months compared (the latest month most of them have reported), so it is a sum of reporters, not the world.
// Values "-" (not available) and "x" (confidential) are missing, never zero. Context only; used in no score.

import { csvLine, num } from "./feed-parse.ts";

export const JODI_SOURCE = "JODI-Oil World Database";
export const JODI_PAGE = "https://www.jodidata.org/oil/database/data-downloads.aspx";
const FILES = "https://www.jodidata.org/_resources/files/downloads/oil-data/annual-csv";

/** The running year's file is named "primaryyear2026.csv"; closed years are "2025.csv". */
export const jodiUrl = (kind: "primary" | "secondary", year: number, running: boolean) => `${FILES}/${kind}/${running ? `${kind}year${year}` : year}.csv`;

/** The series kept: what, which file, which product and flow, and the unit. */
export const JODI_SERIES = {
  production: { file: "primary", product: "CRUDEOIL", flow: "INDPROD", unit: "KBD", label: "Crude production", units: "thousand barrels a day" },
  refinery: { file: "primary", product: "CRUDEOIL", flow: "REFINOBS", unit: "KBD", label: "Refinery crude intake", units: "thousand barrels a day" },
  stocks: { file: "primary", product: "CRUDEOIL", flow: "CLOSTLV", unit: "KBBL", label: "Crude closing stocks", units: "thousand barrels" },
  demand: { file: "secondary", product: "TOTPRODS", flow: "TOTDEMO", unit: "KBD", label: "Oil demand (all products)", units: "thousand barrels a day" },
} as const;
export type JodiSeriesId = keyof typeof JODI_SERIES;
export const JODI_SERIES_IDS = Object.keys(JODI_SERIES) as JodiSeriesId[];

/** The economies shown by name (ISO 2-letter codes as JODI uses them), biggest producers and consumers. */
export const JODI_ECONOMIES: Array<{ code: string; name: string }> = [
  { code: "US", name: "United States" },
  { code: "SA", name: "Saudi Arabia" },
  { code: "RU", name: "Russia" },
  { code: "CA", name: "Canada" },
  { code: "IQ", name: "Iraq" },
  { code: "CN", name: "China" },
  { code: "BR", name: "Brazil" },
  { code: "AE", name: "United Arab Emirates" },
  { code: "IN", name: "India" },
  { code: "JP", name: "Japan" },
  { code: "KR", name: "South Korea" },
  { code: "DE", name: "Germany" },
];

/** Every economy's monthly values for one series: code → month → value. */
export type SeriesTable = Map<string, Map<string, number>>;
/** What one file's stream collects: a table per series that lives in that file. */
export type JodiTables = Partial<Record<JodiSeriesId, SeriesTable>>;

/** A collector for one file's lines. Call `line` for each line (the header first), then `tables()`. */
export function jodiCollector(kind: "primary" | "secondary") {
  const wanted = JODI_SERIES_IDS.filter((id) => JODI_SERIES[id].file === kind);
  const key = new Map(wanted.map((id) => [`${JODI_SERIES[id].product}|${JODI_SERIES[id].flow}|${JODI_SERIES[id].unit}`, id]));
  const tables: JodiTables = Object.fromEntries(wanted.map((id) => [id, new Map()]));
  let cols: { area: number; time: number; product: number; flow: number; unit: number; value: number } | null = null;
  let rows = 0;
  return {
    line(raw: string) {
      const l = raw.trim();
      if (!l) return;
      if (!cols) {
        const h = csvLine(l).map((x) => x.trim().replace(/^\uFEFF/, ""));
        const at = (n: string) => h.indexOf(n);
        const c = { area: at("REF_AREA"), time: at("TIME_PERIOD"), product: at("ENERGY_PRODUCT"), flow: at("FLOW_BREAKDOWN"), unit: at("UNIT_MEASURE"), value: at("OBS_VALUE") };
        if (Object.values(c).some((i) => i < 0)) throw new Error("not a JODI file");
        cols = c;
        return;
      }
      // Cheap test before splitting: most of the file is other products and units.
      if (!l.includes(",KBD,") && !l.includes(",KBBL,")) return;
      const c = l.split(",");
      const id = key.get(`${c[cols.product]}|${c[cols.flow]}|${c[cols.unit]}`);
      if (!id) return;
      const v = num(c[cols.value]);
      const month = c[cols.time];
      if (v == null || !/^\d{4}-\d{2}$/.test(month ?? "")) return;
      const t = tables[id]!;
      const m = t.get(c[cols.area]) ?? new Map<string, number>();
      m.set(month, v);
      t.set(c[cols.area], m);
      rows++;
    },
    tables: () => (cols ? tables : null),
    rows: () => rows,
  };
}

/** Collects a whole file held as text (tests and small reads). */
export function jodiTablesFromText(kind: "primary" | "secondary", text: string): JodiTables | null {
  const c = jodiCollector(kind);
  try {
    for (const l of text.split(/\r?\n/)) c.line(l);
  } catch {
    return null;
  }
  return c.tables();
}

/** Merges two tables of the same series (an earlier year's file under the running year's). */
export function mergeTables(a: JodiTables | null, b: JodiTables | null): JodiTables {
  const out: JodiTables = {};
  for (const id of JODI_SERIES_IDS) {
    const ta = a?.[id];
    const tb = b?.[id];
    if (!ta && !tb) continue;
    const t: SeriesTable = new Map();
    for (const src of [ta, tb]) for (const [area, months] of src ?? []) t.set(area, new Map([...(t.get(area) ?? []), ...months]));
    out[id] = t;
  }
  return out;
}

export type JodiPoint = { month: string; value: number };
export type JodiEconomy = { code: string; name: string; latest: JodiPoint | null; prev: JodiPoint | null; series: JodiPoint[] };
export type JodiReporters = { month: string; prevMonth: string; economies: number; total: number; prevTotal: number; change: number };
export type JodiSeriesView = { id: JodiSeriesId; label: string; units: string; economies: JodiEconomy[]; reporters: JodiReporters | null };
export type JodiOil = { series: JodiSeriesView[]; latestMonth: string | null };

const prevMonth = (m: string) => {
  const y = Number(m.slice(0, 4));
  const mo = Number(m.slice(5, 7));
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
};
const r0 = (x: number) => Math.round(x);

/** The month most economies have reported: the latest whose count is at least 90% of the best month's count. */
export function settledMonth(t: SeriesTable): string | null {
  const counts = new Map<string, number>();
  for (const months of t.values()) for (const m of months.keys()) counts.set(m, (counts.get(m) ?? 0) + 1);
  if (!counts.size) return null;
  const best = Math.max(...counts.values());
  const ok = [...counts].filter(([, n]) => n >= 0.9 * best).map(([m]) => m).sort();
  return ok[ok.length - 1] ?? null;
}

/** One series' view: the named economies (their own latest month) and the sum of reporters for the settled month. */
export function seriesView(id: JodiSeriesId, t: SeriesTable | undefined): JodiSeriesView {
  const def = JODI_SERIES[id];
  const economies: JodiEconomy[] = JODI_ECONOMIES.map(({ code, name }) => {
    const months = [...(t?.get(code) ?? new Map<string, number>())].map(([month, value]) => ({ month, value })).sort((a, b) => a.month.localeCompare(b.month));
    const latest = months[months.length - 1] ?? null;
    const prev = latest ? months.find((p) => p.month === prevMonth(latest.month)) ?? null : null;
    return { code, name, latest: latest && { month: latest.month, value: r0(latest.value) }, prev: prev && { month: prev.month, value: r0(prev.value) }, series: months.slice(-12).map((p) => ({ month: p.month, value: r0(p.value) })) };
  });
  let reporters: JodiReporters | null = null;
  const m = t ? settledMonth(t) : null;
  if (t && m) {
    const pm = prevMonth(m);
    let total = 0;
    let prevTotal = 0;
    let n = 0;
    for (const months of t.values()) {
      const a = months.get(m);
      const b = months.get(pm);
      if (a == null || b == null) continue;
      total += a;
      prevTotal += b;
      n++;
    }
    if (n > 0) reporters = { month: m, prevMonth: pm, economies: n, total: r0(total), prevTotal: r0(prevTotal), change: r0(total - prevTotal) };
  }
  return { id, label: def.label, units: def.units, economies, reporters };
}

/** The whole JODI view from the two files' tables. Null when neither file gave anything. */
export function jodiView(tables: JodiTables | null): JodiOil | null {
  if (!tables || !JODI_SERIES_IDS.some((id) => tables[id]?.size)) return null;
  const series = JODI_SERIES_IDS.map((id) => seriesView(id, tables[id]));
  const months = series.flatMap((s) => s.economies.map((e) => e.latest?.month ?? "")).filter(Boolean).sort();
  return { series, latestMonth: months[months.length - 1] ?? null };
}

/** The tables as plain JSON (kept in kv so a file unchanged since the last read need not be downloaded again). */
export const tablesToJson = (t: JodiTables): Record<string, Record<string, Record<string, number>>> =>
  Object.fromEntries(Object.entries(t).map(([id, tab]) => [id, Object.fromEntries([...(tab as SeriesTable)].map(([a, m]) => [a, Object.fromEntries(m)]))]));
export const tablesFromJson = (j: unknown): JodiTables | null => {
  if (!j || typeof j !== "object") return null;
  const out: JodiTables = {};
  for (const id of JODI_SERIES_IDS) {
    const tab = (j as Record<string, unknown>)[id];
    if (!tab || typeof tab !== "object") continue;
    const t: SeriesTable = new Map();
    for (const [area, months] of Object.entries(tab as Record<string, unknown>)) {
      if (!months || typeof months !== "object") continue;
      const m = new Map<string, number>();
      for (const [k, v] of Object.entries(months as Record<string, unknown>)) if (typeof v === "number" && Number.isFinite(v)) m.set(k, v);
      t.set(area, m);
    }
    out[id] = t;
  }
  return out;
}
