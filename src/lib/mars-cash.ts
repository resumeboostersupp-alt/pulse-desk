// USDA cash prices for the Commodities tab (2026-12-07), read from the keyless USDA AMS Livestock Mandatory Reporting
// data mart (mpr.datamart.ams.usda.gov). Pure: URLs, parsers and the basis arithmetic. The reading is in
// mars-cash.server.ts.
//
// What answers without a key (checked 2026-12-07 from this machine, one request each):
//   /ws/report/v1/cattle/LM_CT100   5-area daily weighted average direct slaughter cattle, negotiated (XML)
//   /ws/report/v1/cattle/LM_CT150   5-area weekly weighted average direct slaughter cattle (XML)
//   /ws/report/v1/hogs/LM_HG201     national daily direct hog prior day, slaughtered swine (XML)
//   /ws/report/v1/beef/LM_XB403     national daily boxed beef cutout, negotiated, afternoon (XML)
//   /ws/report/v1/pork/LM_PK602     national daily pork FOB plant, negotiated, afternoon (XML)
//   /services/v1.1/reports/2993     National Dairy Products Sales Report, weekly (JSON, every section)
// Not used: LM_HG203 (the data mart's own list says it last published 31 Dec 2020), LM_XL501 lamb (no rows in the
// week read), /ws/report/v1/dairy/LM_WK100 ("Unknown report"), grain bids and feeder cattle (not in this data mart).
// The MyMarketNews API itself (marsapi.ams.usda.gov) needs a personal key, which this site does not have.
//
// Every figure is context only: no lean, no score, never tested as a predictor.

import { NYSE_HOLIDAYS } from "./nyse-calendar.ts";

export const DATAMART = "https://mpr.datamart.ams.usda.gov";
export const DATAMART_HOST = "mpr.datamart.ams.usda.gov";
/** The data mart's own web service guide (USDA AMS, v2.1, May 2024). */
export const DATAMART_GUIDE = "https://mpr.ams.usda.gov/mpr/webServiceGuide.pdf";
export const CASH_SOURCE = "USDA AMS Livestock Mandatory Reporting data mart (cash cattle, hogs, beef, pork and dairy)";
export const DAIRY_SLUG_ID = 2993;

export type CashReport = "LM_CT100" | "LM_CT150" | "LM_HG201" | "LM_XB403" | "LM_PK602" | "NDPSR";
export const CASH_REPORTS: Array<{ id: CashReport; species: string | null; days: number; title: string }> = [
  { id: "LM_CT150", species: "cattle", days: 9, title: "5 Area Weekly Weighted Average Direct Slaughter Cattle" },
  { id: "LM_CT100", species: "cattle", days: 7, title: "5 Area Daily Weighted Average Direct Slaughter Cattle - Negotiated" },
  { id: "LM_HG201", species: "hogs", days: 7, title: "National Daily Direct Hog Prior Day - Slaughtered Swine" },
  { id: "LM_XB403", species: "beef", days: 5, title: "National Daily Boxed Beef Cutout & Boxed Beef Cuts - Negotiated Sales - Afternoon" },
  { id: "LM_PK602", species: "pork", days: 5, title: "National Daily Pork Report FOB Plant - Negotiated Sales - Afternoon" },
  { id: "NDPSR", species: null, days: 21, title: "National Dairy Products Sales Report" },
];

const DAY = 86400_000;

/** MM/DD/YYYY in US Central time (the data mart's clock). */
export function centralDate(t: number): string {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(t));
  const g = (k: string) => p.find((x) => x.type === k)?.value ?? "";
  return `${g("month")}/${g("day")}/${g("year")}`;
}

/** The report's address for the last `days` calendar days up to today (Central). */
export function cashUrl(r: (typeof CASH_REPORTS)[number], now: number): string {
  const from = centralDate(now - r.days * DAY);
  const to = centralDate(now);
  if (r.id === "NDPSR") return `${DATAMART}/services/v1.1/reports/${DAIRY_SLUG_ID}?q=week_ending_date=${from}:${to}&allSections=true`;
  const filter = JSON.stringify({ filters: [{ fieldName: "Report date", operatorType: "BETWEEN", values: [from, to] }] });
  return `${DATAMART}/ws/report/v1/${r.species}/${r.id}?filter=${encodeURIComponent(filter)}`;
}

/** Twelve hours on weekdays; over a Central-time weekend the Friday read stands (no reports are published). */
export function cashRefreshMs(now: number): number {
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short" }).format(new Date(now));
  return wd === "Sat" || wd === "Sun" ? 60 * 3600_000 : 12 * 3600_000;
}

// ------------------------------------------------------------------ the data mart's XML

/** One element: its tag, attributes and child elements. The data mart's XML carries everything in attributes. */
export type XNode = { tag: string; a: Record<string, string>; kids: XNode[] };

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()]));

/** A small parser for attribute-only XML (elements, attributes, self-closing tags). Null when it is not well nested. */
export function parseXml(text: unknown): XNode | null {
  if (typeof text !== "string") return null;
  const root: XNode = { tag: "#root", a: {}, kids: [] };
  const stack: XNode[] = [root];
  const tagRe = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const attrRe = /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  const body = text.replace(/<\?[\s\S]*?\?>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  for (const m of body.matchAll(tagRe)) {
    const [, close, tag, attrs, self] = m;
    if (close) {
      const top = stack.pop();
      if (!top || top.tag !== tag) return null;
      continue;
    }
    const a: Record<string, string> = {};
    for (const x of attrs.matchAll(attrRe)) a[x[1]] = unescape(x[2] ?? x[3] ?? "");
    const node: XNode = { tag, a, kids: [] };
    stack[stack.length - 1].kids.push(node);
    if (!self) stack.push(node);
  }
  return stack.length === 1 ? root : null;
}

/** A number from the data mart: "1,038" and ".70" read; "null", "" and anything else are null. */
export function num(s: unknown): number | null {
  if (typeof s !== "string") return null;
  const t = s.replace(/,/g, "").trim();
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** "12/07/2026" to "2026-12-07"; null for anything else. */
export function isoDate(s: unknown): string | null {
  const m = typeof s === "string" ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim()) : null;
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

/** One report date: its own attributes and its sections (label to rows). */
export type ReportDay = { date: string; a: Record<string, string>; sections: Map<string, Array<Record<string, string>>> };

/**
 * The report days in a data mart answer, newest first. Null when the answer is not this report (wrong slug, or not
 * the results/report/record shape): a changed format shows as a missing figure and fails the recorded-answer tests.
 */
export function reportDays(xml: unknown, slug: string): ReportDay[] | null {
  const root = parseXml(xml);
  const results = root?.kids.find((k) => k.tag === "results");
  if (!results) return null;
  const report = results.kids.find((k) => k.tag === "report" && k.a.slug === slug);
  if (!report) return null;
  const days: ReportDay[] = [];
  for (const rec of report.kids) {
    if (rec.tag !== "record") continue;
    const date = isoDate(rec.a.report_date);
    if (!date) continue;
    const sections = new Map<string, Array<Record<string, string>>>();
    for (const sec of rec.kids) if (sec.tag === "report" && sec.a.label) sections.set(sec.a.label, sec.kids.filter((r) => r.tag === "record").map((r) => r.a));
    days.push({ date, a: rec.a, sections });
  }
  return days.sort((x, y) => y.date.localeCompare(x.date));
}

// ------------------------------------------------------------------ the figures

export type SteerPrice = {
  /** Report date (ISO). */
  date: string;
  /** Weighted average price, $ per hundredweight (100 lb) live weight, FOB the feedlot. */
  price: number;
  head: number | null;
  lo: number | null;
  hi: number | null;
};
export type HogPrice = {
  date: string;
  /** The slaughter days averaged (ISO), oldest first. */
  slaughterDays: string[];
  /** Weighted average net price, $ per hundredweight carcass weight. */
  price: number;
  head: number;
};
export type BeefCutout = { date: string; choice: number | null; select: number | null };
export type PorkCutout = { date: string; carcass: number };
export type DairyPrices = { week: string; cheese: number | null; butter: number | null; whey: number | null; nfdm: number | null };

export type CashData = {
  steersWeek: SteerPrice | null;
  steersDay: SteerPrice | null;
  hogs: HogPrice | null;
  beef: BeefCutout | null;
  pork: PorkCutout | null;
  dairy: DairyPrices | null;
  /** Reports that answered nothing usable this read. */
  failed: CashReport[];
};

/** Live steers, FOB, all grades: the row the 5-area reports total for steers sold on a live basis. */
function steerRow(day: ReportDay): SteerPrice | null {
  const row = (day.sections.get("Detail") ?? []).find((r) => r.class_description === "STEER" && r.selling_basis_description === "LIVE FOB" && r.grade_description?.trim() === "Total all grades");
  const price = num(row?.weighted_avg_price);
  if (!row || price == null || price <= 0) return null;
  return { date: day.date, price, head: num(row.head_count), lo: num(row.price_range_low), hi: num(row.price_range_high) };
}

/** The newest report day that has a live-steer price (a thin day reports none). */
export function parseSteers(xml: unknown, slug: "LM_CT100" | "LM_CT150"): SteerPrice | null {
  for (const d of reportDays(xml, slug) ?? []) {
    const s = steerRow(d);
    if (s) return s;
  }
  return null;
}

/** The producer-sold purchase types averaged for the hog price. */
export const HOG_TYPES = ["Prod. Sold Negotiated", "Prod. Sold Negotiated Formula", "Prod. Sold Swine or Pork Market Formula"];

/**
 * A two-day lean hog price from LM_HG201: barrows and gilts bought on the negotiated, negotiated-formula and
 * swine-or-pork-market-formula types over the two newest slaughter days, each type's average net price weighted by
 * its carcass pounds (head x average carcass weight), so the result is total dollars over total carcass pounds.
 * This is the shape of the CME Lean Hog Index, which the lean hog futures settle to, but it is computed here and is
 * not CME's published figure. A type with no price (a thin day) is left out of both sums.
 */
export function parseHogs(xml: unknown): HogPrice | null {
  const days = reportDays(xml, "LM_HG201");
  if (!days) return null;
  let dollars = 0;
  let pounds = 0;
  let head = 0;
  const used: ReportDay[] = [];
  for (const d of days) {
    let any = false;
    for (const r of d.sections.get("Barrows/Gilts") ?? []) {
      if (!HOG_TYPES.includes(r.purchase_type ?? "")) continue;
      const h = num(r.head_count), w = num(r.avg_carcass_weight), p = num(r.avg_net_price);
      if (h == null || w == null || p == null || h <= 0 || w <= 0 || p <= 0) continue;
      dollars += h * w * p;
      pounds += h * w;
      head += h;
      any = true;
    }
    if (any) used.push(d);
    if (used.length === 2) break;
  }
  if (!used.length || pounds <= 0) return null;
  const slaughter = used.map((d) => isoDate(d.a.for_date_begin) ?? d.date).sort();
  return { date: used[0].date, slaughterDays: slaughter, price: Math.round((dollars / pounds) * 100) / 100, head };
}

export function parseBeef(xml: unknown): BeefCutout | null {
  for (const d of reportDays(xml, "LM_XB403") ?? []) {
    const r = d.sections.get("Current Cutout Values")?.[0];
    const choice = num(r?.choice_600_900_current), select = num(r?.select_600_900_current);
    if (choice != null || select != null) return { date: d.date, choice, select };
  }
  return null;
}

export function parsePork(xml: unknown): PorkCutout | null {
  for (const d of reportDays(xml, "LM_PK602") ?? []) {
    const carcass = num(d.sections.get("Cutout and Primal Values")?.[0]?.pork_carcass);
    if (carcass != null && carcass > 0) return { date: d.date, carcass };
  }
  return null;
}

/**
 * The newest week in the National Dairy Products Sales Report (JSON, every section). Each weekly report repeats the
 * weeks before it, so the newest "Week Ending Date" row across the answer is taken for each product.
 */
export function parseDairy(json: unknown): DairyPrices | null {
  if (!Array.isArray(json)) return null;
  const sec = (name: string) => (json.find((s) => s && typeof s === "object" && (s as { reportSection?: unknown }).reportSection === name) as { results?: unknown } | undefined)?.results;
  const newest = (name: string, field: string): { week: string; v: number } | null => {
    const rows = sec(name);
    if (!Array.isArray(rows)) return null;
    let best: { week: string; v: number } | null = null;
    for (const r of rows as Array<Record<string, unknown>>) {
      const week = isoDate(r["Week Ending Date"]);
      const v = num(r[field]);
      if (week && v != null && v > 0 && (!best || week > best.week)) best = { week, v };
    }
    return best;
  };
  const cheese = newest("40 Pound Block Cheddar Cheese Prices and Sales", "cheese_40_Price");
  const butter = newest("Butter Prices and Sales", "Butter_Price");
  const whey = newest("Dry Whey Prices and Sales", "whey_Price");
  const nfdm = newest("Nonfat Dry Milk Prices and Sales", "nonfat_milk_Price");
  const weeks = [cheese, butter, whey, nfdm].filter((x): x is { week: string; v: number } => x != null).map((x) => x.week).sort();
  if (!weeks.length) return null;
  const week = weeks[weeks.length - 1];
  // Only figures for the newest week are shown together; an older one is left out rather than mixed in.
  const at = (x: { week: string; v: number } | null) => (x && x.week === week ? x.v : null);
  return { week, cheese: at(cheese), butter: at(butter), whey: at(whey), nfdm: at(nfdm) };
}

// ------------------------------------------------------------------ basis

/**
 * Cash minus futures, in cents a pound. USDA quotes cattle and hogs in dollars per hundredweight (100 lb); a dollar per
 * hundredweight is one cent a pound (100 cents over 100 pounds), the unit CME quotes live cattle and lean hogs in, so
 * the two figures subtract as they stand. Null unless the futures unit is cents a pound and both are positive.
 */
export function basisCentsLb(cashPerCwt: number | null | undefined, futures: number | null | undefined, futuresUnit: string): number | null {
  if (futuresUnit !== "cents a pound") return null;
  if (typeof cashPerCwt !== "number" || typeof futures !== "number" || !(cashPerCwt > 0) || !(futures > 0)) return null;
  return Math.round((cashPerCwt - futures) * 100) / 100;
}

// ------------------------------------------------------------------ which contract the basis uses (2026-12-08)

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Weekdays of a month that are not NYSE holidays (CME's livestock holidays match them closely). */
function businessDaysOf(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const out: string[] = [];
  for (let d = 1; d <= 31; d++) {
    const t = Date.UTC(y, m - 1, d);
    const day = new Date(t);
    if (day.getUTCMonth() !== m - 1) break;
    const iso = day.toISOString().slice(0, 10);
    const wd = day.getUTCDay();
    if (wd !== 0 && wd !== 6 && !NYSE_HOLIDAYS.has(iso)) out.push(iso);
  }
  return out;
}

/**
 * The last trading day of a livestock contract month (CME rules): lean hogs on the 10th business day of the contract
 * month, live cattle on the last business day. Null for any other market (no rule kept here). `month` is "YYYY-MM".
 */
export function livestockLastTrade(id: string, month: string): string | null {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const days = businessDaysOf(month);
  if (id === "HE") return days[9] ?? null;
  if (id === "LE") return days[days.length - 1] ?? null;
  return null;
}

/**
 * 12:00 noon Central time on `day` (YYYY-MM-DD) as a UTC instant: CME livestock contracts stop trading at noon CT on
 * their last day. 18:00 UTC in winter (CST) and 17:00 UTC in summer (CDT); a fixed 18:00 UTC kept an expired June or
 * August contract as "nearest" for an hour after it stopped (math audit 2026-12-08).
 */
export function chicagoNoonUtc(day: string): number {
  const at18 = Date.parse(`${day}T18:00:00Z`);
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(new Date(at18)));
  // 18:00 UTC reads 12 in CST and 13 in CDT.
  return at18 - (hour - 12) * 3600_000;
}

export type BasisFuture = { price: number; asOf: number | null; label: string; named: boolean };

/**
 * The future the cash line is set against: the nearest contract month on the curve that has not expired (its last
 * trading day not yet past, CME's livestock rules above), with its month named. Yahoo's continuous symbol (HE=F, LE=F)
 * can already point at a later month (on 2026-12-07 HE=F was Feb 2027 at 59.200 while Dec 2026 still traded at
 * 54.350), so it is used only when no curve month answered, and then labelled as an unnamed front month.
 */
export function basisFuture(
  id: string,
  curve: { points: Array<{ price: number; date: string; label: string; month?: string }> } | null | undefined,
  continuous: { price: number | null; asOf: number | null },
  now: number,
): BasisFuture | null {
  const today = new Date(now).toISOString().slice(0, 10);
  const nowMonth = today.slice(0, 7);
  const live = (curve?.points ?? [])
    .filter((p) => typeof p.price === "number" && p.price > 0 && typeof p.month === "string")
    .filter((p) => {
      const last = livestockLastTrade(id, p.month!);
      // Past its last trading day (after that day's 12:00 Central close): expired. Without a rule, a past month is.
      return last ? chicagoNoonUtc(last) > now : p.month! >= nowMonth;
    })
    .sort((a, b) => (a.month! < b.month! ? -1 : a.month! > b.month! ? 1 : 0));
  const p = live[0];
  if (p) {
    const [y, m] = p.month!.split("-").map(Number);
    return { price: p.price, asOf: Date.parse(`${p.date}T00:00:00Z`), label: `${MONTH_NAMES[m - 1]} ${y}`, named: true };
  }
  if (typeof continuous.price === "number" && continuous.price > 0) return { price: continuous.price, asOf: continuous.asOf, label: "the continuous front month (Yahoo does not say which)", named: false };
  return null;
}
