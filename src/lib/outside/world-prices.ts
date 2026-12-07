// World prices, monthly (Commodities tab, 2026-12-07): global benchmarks Yahoo does not carry. Pure: no request is made
// here; commodities.server.ts reads the hosts once a month and keeps the results in kv. Context only; not a forecast
// and not used in any score.
//
// Sources, each shape confirmed with one live request on 2026-12-07 (fixtures in src/lib/__fixtures__/commodities/):
//   World Bank Commodity Price Data, "The Pink Sheet" (CC BY 4.0). The monthly workbook's address changes with each
//     year's folder, so the site reads the World Bank's commodity-markets page (www.worldbank.org) for the
//     "CMO-Historical-Data-Monthly.xlsx" link and then the file itself (thedocs.worldbank.org, about 590 KB). Sheet
//     "Monthly Prices": a title block ("Updated on December 02, 2026"), a row of series names, a row of units
//     ("($/mt)"), then one row per month, "2026M11" in column A. Missing values are written "…".
//   FAO Food Price Index (www.fao.org, CC BY-NC-SA 3.0 IGO): food_price_indices_data.csv, nominal, 2014-2016 = 100.
//     Two title lines, a header "Date,Food Price Index,Meat,Dairy,Cereals,Oils,Sugar", a blank line, then "2026-11,...".
import { num } from "./feed-parse.ts";
import { xlsxSheet } from "./activity-feeds.ts";

export const PINK_PAGE = "https://www.worldbank.org/en/research/commodity-markets";
export const PINK_SHEET = "Monthly Prices";
export const PINK_CREDIT = "World Bank Commodity Price Data (The Pink Sheet), CC BY 4.0.";
export const FAO_PAGE = "https://www.fao.org/worldfoodsituation/foodpricesindex/en/";
export const FAO_CSV_URL = "https://www.fao.org/media/docs/worldfoodsituationlibraries/wfs-library/food_price_indices_data.csv";
export const FAO_CREDIT = "Source: FAO. 2026. FAO Food Price Index. Rome. Licence CC BY-NC-SA 3.0 IGO.";

/** The Pink Sheet series shown, matched by the start of the workbook's own column name. */
export const PINK_SERIES: ReadonlyArray<{ id: string; name: string; match: string; group: string }> = [
  { id: "ironore", name: "Iron ore (China import, CFR spot)", match: "Iron ore", group: "Metals" },
  { id: "nickel", name: "Nickel", match: "Nickel", group: "Metals" },
  { id: "zinc", name: "Zinc", match: "Zinc", group: "Metals" },
  { id: "tin", name: "Tin", match: "Tin", group: "Metals" },
  { id: "lead", name: "Lead", match: "Lead", group: "Metals" },
  { id: "aluminium", name: "Aluminium (London)", match: "Aluminum", group: "Metals" },
  { id: "coal", name: "Coal, Australian (Newcastle)", match: "Coal, Australian", group: "Energy" },
  { id: "lng", name: "Liquefied natural gas, Japan", match: "Liquefied natural gas, Japan", group: "Energy" },
  { id: "gaseu", name: "Natural gas, Europe (TTF)", match: "Natural gas, Europe", group: "Energy" },
  { id: "urea", name: "Urea (fertiliser)", match: "Urea", group: "Fertilisers" },
  { id: "dap", name: "DAP (fertiliser)", match: "DAP", group: "Fertilisers" },
  { id: "potash", name: "Potash (potassium chloride)", match: "Potassium chloride", group: "Fertilisers" },
  { id: "palm", name: "Palm oil", match: "Palm oil", group: "Food" },
  { id: "rice", name: "Rice, Thai 5% broken", match: "Rice, Thai 5%", group: "Food" },
  { id: "cobalt", name: "Cobalt", match: "Cobalt", group: "Metals" },
];

export type MonthPoint = { month: string; value: number };
export type WorldSeries = {
  id: string;
  name: string;
  group: string;
  unit: string;
  /** Up to the last thirteen months that hold a value, oldest first ("2026-11"). */
  points: MonthPoint[];
  /** Newest month's value against the month before and the same month a year earlier. */
  m1: number | null;
  y1: number | null;
};
export type PinkView = { updated: string | null; latest: string | null; series: WorldSeries[]; missing: string[]; url: string | null };
export type FaoView = { latest: string | null; series: WorldSeries[] };

const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The monthly workbook's address from the World Bank's commodity-markets page; null when the link is not there. Pure. */
export function pinkLinkFrom(html: unknown): string | null {
  if (typeof html !== "string") return null;
  const m = /href="(https:\/\/thedocs\.worldbank\.org\/[^"]*\/CMO-Historical-Data-Monthly\.xlsx)"/i.exec(html);
  return m ? m[1] : null;
}

/** Changes from a series' points: last against the month before and against twelve months earlier. Pure. */
export function monthChanges(points: MonthPoint[]): { m1: number | null; y1: number | null } {
  const last = points[points.length - 1];
  if (!last) return { m1: null, y1: null };
  const back = (k: number) => {
    const [y, m] = last.month.split("-").map(Number);
    const t = y * 12 + (m - 1) - k;
    const key = `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
    return points.find((p) => p.month === key)?.value ?? null;
  };
  const p1 = back(1);
  const p12 = back(12);
  return { m1: p1 ? round(last.value / p1 - 1) : null, y1: p12 ? round(last.value / p12 - 1) : null };
}

const series = (id: string, name: string, group: string, unit: string, all: MonthPoint[]): WorldSeries => {
  const points = all.slice(-13);
  return { id, name, group, unit, points, ...monthChanges(points) };
};

/** The Pink Sheet's "Monthly Prices" rows (cell text by column letter, from xlsxSheet). Pure. */
export function parsePinkRows(rows: Array<Record<string, string>> | null): Omit<PinkView, "url"> | null {
  if (!Array.isArray(rows) || !rows.length) return null;
  const updatedText = rows.slice(0, 10).map((r) => r.A ?? "").find((a) => /^Updated on /i.test(a));
  const updatedAt = updatedText ? Date.parse(`${updatedText.replace(/^Updated on /i, "").trim()} 12:00 UTC`) : NaN;
  const headIx = rows.findIndex((r) => Object.values(r).some((v) => /^Crude oil, Brent/i.test(v)));
  if (headIx < 0) return null;
  const head = rows[headIx];
  const units = rows[headIx + 1] ?? {};
  const data = rows.slice(headIx + 2).filter((r) => /^\d{4}M\d{2}$/.test((r.A ?? "").trim()));
  if (!data.length) return null;
  const out: WorldSeries[] = [];
  const missing: string[] = [];
  for (const s of PINK_SERIES) {
    const col = Object.keys(head).find((k) => k !== "A" && (head[k] ?? "").trim().toLowerCase().startsWith(s.match.toLowerCase()));
    if (!col) {
      missing.push(s.name);
      continue;
    }
    const pts: MonthPoint[] = [];
    for (const r of data) {
      const v = num(r[col]);
      if (v == null || v <= 0) continue;
      const a = r.A.trim();
      pts.push({ month: `${a.slice(0, 4)}-${a.slice(5, 7)}`, value: v });
    }
    if (!pts.length) {
      missing.push(s.name);
      continue;
    }
    const unit = (units[col] ?? "").replace(/^\(|\)$/g, "").trim();
    out.push(series(s.id, s.name, s.group, unit, pts));
  }
  if (!out.length) return null;
  const latest = out.map((s) => s.points[s.points.length - 1].month).sort().pop() ?? null;
  return { updated: Number.isFinite(updatedAt) ? new Date(updatedAt).toISOString().slice(0, 10) : null, latest, series: out, missing };
}

/** The Pink Sheet workbook (bytes) to the series shown. Null when it is not a readable workbook. */
export async function parsePinkXlsx(bytes: unknown, url: string | null = null): Promise<PinkView | null> {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;
  try {
    const parsed = parsePinkRows(await xlsxSheet(bytes, PINK_SHEET));
    return parsed ? { ...parsed, url } : null;
  } catch {
    return null;
  }
}

const FAO_COLS: ReadonlyArray<{ id: string; head: string; name: string }> = [
  { id: "ffpi", head: "Food Price Index", name: "FAO Food Price Index" },
  { id: "cereals", head: "Cereals", name: "Cereals" },
  { id: "oils", head: "Oils", name: "Vegetable oils" },
  { id: "dairy", head: "Dairy", name: "Dairy" },
  { id: "meat", head: "Meat", name: "Meat" },
  { id: "sugar", head: "Sugar", name: "Sugar" },
];

/** The FAO Food Price Index CSV: the index and its five sub-indexes, nominal, 2014-2016 = 100. Pure. */
export function parseFaoCsv(text: unknown): FaoView | null {
  if (typeof text !== "string") return null;
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const hi = lines.findIndex((l) => /^Date,/i.test(l.trim()));
  if (hi < 0) return null;
  const head = lines[hi].split(",").map((h) => h.trim());
  const cols = FAO_COLS.map((c) => ({ ...c, ix: head.findIndex((h) => h.toLowerCase() === c.head.toLowerCase()) }));
  if (cols.some((c) => c.ix < 0)) return null;
  const pts = new Map<string, MonthPoint[]>(cols.map((c) => [c.id, []]));
  for (const l of lines.slice(hi + 1)) {
    const cells = l.split(",");
    const d = (cells[0] ?? "").trim();
    if (!/^\d{4}-\d{2}$/.test(d)) continue;
    for (const c of cols) {
      const v = num(cells[c.ix]);
      if (v != null && v > 0) pts.get(c.id)!.push({ month: d, value: v });
    }
  }
  const out = cols.filter((c) => pts.get(c.id)!.length).map((c) => series(c.id, c.name, "FAO", "index, 2014-2016 = 100", pts.get(c.id)!.sort((a, b) => a.month.localeCompare(b.month))));
  if (!out.length) return null;
  return { latest: out[0].points[out[0].points.length - 1].month, series: out };
}

/** "2026-11" as "November 2026". */
export const monthWords = (m: string | null | undefined): string => {
  if (!m || !/^\d{4}-\d{2}$/.test(m)) return "–";
  return `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
};

/**
 * A monthly file's refresh time for loadFeed: the kept copy counts as fresh until the next `day` of the month (UTC)
 * after it was read, so each file is read once a month, a few days after its usual release (the Pink Sheet comes out
 * on about the second working day, the FAO index on the first Friday). Returned as the age the copy may reach now.
 */
export function monthlyRefreshMs(now: number, day = 9): number {
  const d = new Date(now);
  let cut = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), day);
  if (cut > now) cut = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, day);
  return Math.max(60 * 60_000, now - cut);
}
