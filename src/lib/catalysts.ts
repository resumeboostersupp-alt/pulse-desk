// Upcoming catalysts for every stock (owner 2026-12-06: "add upcoming catalysts ... important for swing trades ...
// make sure there are catalysts shown for each stock"). Pure: the hand tables, the computed market calendar, the
// parsers of the Nasdaq answers, and the merge that gives each stock its next 30 days. No network, no database; the
// collector step, the kv store and the loaders are in catalysts.server.ts.
//
// What a stock is shown, and from where:
//   company   next earnings (api.nasdaq.com earnings-date, the vendor's date; "confirmed" only when a second source,
//             Finnhub, gives the same day), ex-dividend and pay dates (api.nasdaq.com dividends), announced splits
//             (api.nasdaq.com splits calendar), IPO lock-up expiry (IPO date + 180 days, api.nasdaq.com IPO calendar).
//             Shareholder meetings are in none of these feeds and show as "–".
//   market    monthly options expiry (third Friday), quad witching and the S&P quarterly rebalance (third Friday of
//             March, June, September, December), the Russell reconstitution (last Friday of June), the Nasdaq-100
//             annual reconstitution (announced the second Friday of December, effective the Monday after the third
//             Friday), NYSE holidays and half days. Computed; no read. S&P 500 additions and deletions are not covered:
//             S&P Dow Jones Indices' announcements page refused this site (403, 2026-12-07).
//   macro     FOMC decisions (the Fed's table in outside/release-calendar.ts), CPI / jobs / PPI (hand table below,
//             BLS's published schedule as reproduced by secondary calendars: www.bls.gov refuses this site),
//             weekly jobless claims (Thursday 8:30 ET), GDP / PCE (BEA's release-dates file), retail sales and other
//             Census indicators (Census calendar), Treasury auctions (fiscaldata.treasury.gov). Shown on every stock
//             as "market-wide".
//   sector    EIA weekly petroleum status (Wednesday 10:30 ET) and natural-gas storage (Thursday 10:30 ET) for energy
//             names; WASDE (USDA, noon ET) for farm names; FDA advisory committee meetings (www.fda.gov's own calendar
//             JSON, once a day) for drug and biotech names (drug and biologics committees), medical-device names (device
//             panels) and tobacco names (tobacco committee). The meeting page names the product; the site does not match
//             a meeting to one company, so it is a sector date. Company PDUFA (approval decision) dates are in no free
//             source this site reads: not covered. Investor days and conferences: no free source, not covered.
//
// SIZE: each company earnings date carries its expected size (catalyst-size.ts) when the "catalyst size" step has one.
//
// Honesty: catalysts are context only. Register 2026-12-07-catalyst-range-coverage found that earnings weeks break
// the weekly stock range far more often (passed in part: the registered widening did not repair it), so no range,
// score or list changes because of a catalyst. The window warning is "untested" until 2026-12-07-catalyst-window-forward
// is judged.
import { FOMC_MEETINGS } from "./outside/release-calendar.ts";
import { addDays, isHalfDay, isSession, nextSession, nyseHolidays, previousSession } from "./nyse-calendar.ts";
import { chipSize, pctMove, sizeOfRow, sizeWords, type SizeInfo, type SizeRow } from "./catalyst-size.ts";

export const WINDOW_DAYS = 30;
export const UNTESTED = "Untested — shown as context, not used in any score.";
export const RANGE_REGISTER_ID = "2026-12-07-catalyst-range-coverage";
export const FORWARD_REGISTER_ID = "2026-12-07-catalyst-window-forward";

export type CatalystKind =
  | "earnings"
  | "ex-dividend"
  | "dividend-pay"
  | "split"
  | "lockup"
  | "options-expiry"
  | "quad-witching"
  | "index-rebalance"
  | "index-reconstitution"
  | "market-holiday"
  | "half-day"
  | "fomc"
  | "cpi"
  | "jobs"
  | "ppi"
  | "claims"
  | "gdp"
  | "pce"
  | "census"
  | "auction"
  | "eia-petroleum"
  | "eia-gas"
  | "wasde"
  | "fda-adcomm";
export type CatalystScope = "company" | "market" | "macro" | "sector";
/** confirmed: the company or two sources agree; estimated: one vendor's date; scheduled: an agency's or exchange's published calendar; computed: a fixed rule. */
export type Confidence = "confirmed" | "estimated" | "scheduled" | "computed";

export type Catalyst = {
  kind: CatalystKind;
  scope: CatalystScope;
  title: string;
  /** The day, YYYY-MM-DD, New York. */
  date: string;
  /** "before the open", "after the close", "8:30 AM ET", or null when not given. */
  time: string | null;
  confidence: Confidence;
  source: string;
  url: string | null;
  detail?: string | null;
  /** Expected size (company earnings only), from the "catalyst size" step. */
  size?: SizeInfo | null;
};

export const CONFIDENCE_WORD: Record<Confidence, string> = {
  confirmed: "confirmed",
  estimated: "estimated",
  scheduled: "scheduled",
  computed: "by the calendar rule",
};

export const KIND_WORD: Record<CatalystKind, string> = {
  earnings: "Earnings",
  "ex-dividend": "Ex-dividend",
  "dividend-pay": "Dividend paid",
  split: "Split",
  lockup: "IPO lock-up ends",
  "options-expiry": "Options expiry",
  "quad-witching": "Quad witching",
  "index-rebalance": "Index rebalance",
  "index-reconstitution": "Nasdaq-100 reconstitution",
  "market-holiday": "Market closed",
  "half-day": "Half day",
  fomc: "Fed decision",
  cpi: "CPI",
  jobs: "Jobs report",
  ppi: "PPI",
  claims: "Jobless claims",
  gdp: "GDP",
  pce: "PCE inflation",
  census: "Census release",
  auction: "Treasury auction",
  "eia-petroleum": "EIA oil inventories",
  "eia-gas": "EIA gas storage",
  wasde: "WASDE crop report",
  "fda-adcomm": "FDA advisory committee",
};

// ------------------------------------------------------------------ hand tables

/**
 * BLS releases (8:30 a.m. ET), as BLS published them and as reproduced on 2026-12-06 by chartwatch.tv/cpi-nfp-release-dates
 * (CPI, jobs) and fedratecalc.com / freshcalendars.com (agreeing); PPI from a single secondary calendar and therefore
 * marked estimated. www.bls.gov refuses this site, so these are hand-entered; the test in catalysts.test.ts fails when
 * the table stops covering the next 60 days, so it must be extended from BLS's 2027 schedule before then.
 */
export const BLS_TABLE: ReadonlyArray<{ kind: "cpi" | "jobs" | "ppi"; date: string; period: string; confidence: Confidence }> = [
  { kind: "jobs", date: "2026-12-04", period: "November 2026", confidence: "scheduled" },
  { kind: "cpi", date: "2026-12-10", period: "November 2026", confidence: "scheduled" },
  { kind: "ppi", date: "2026-12-15", period: "November 2026", confidence: "estimated" },
  { kind: "jobs", date: "2027-01-08", period: "December 2026", confidence: "scheduled" },
  { kind: "cpi", date: "2027-01-13", period: "December 2026", confidence: "scheduled" },
  { kind: "ppi", date: "2027-01-14", period: "December 2026", confidence: "estimated" },
  { kind: "jobs", date: "2027-02-05", period: "January 2027", confidence: "scheduled" },
  { kind: "cpi", date: "2027-02-11", period: "January 2027", confidence: "scheduled" },
  { kind: "ppi", date: "2027-02-12", period: "January 2027", confidence: "estimated" },
  { kind: "jobs", date: "2027-03-05", period: "February 2027", confidence: "scheduled" },
  { kind: "cpi", date: "2027-03-10", period: "February 2027", confidence: "scheduled" },
  { kind: "ppi", date: "2027-03-12", period: "February 2027", confidence: "estimated" },
  // jobs1 (2026-12-20): two more PPI rows from fedratecalc.com/ppi-release-date (it cites BLS's PPI schedule; its Jan to
  // Mar 2027 rows agree with the three above). Without them the table ran out first for PPI and the 60-day test turned
  // main's CI red on 2027-01-12. Estimated, like the other PPI rows (one secondary calendar).
  { kind: "ppi", date: "2027-04-14", period: "March 2027", confidence: "estimated" },
  { kind: "ppi", date: "2027-05-13", period: "April 2027", confidence: "estimated" },
  { kind: "jobs", date: "2027-04-02", period: "March 2027", confidence: "scheduled" },
  { kind: "cpi", date: "2027-04-13", period: "March 2027", confidence: "scheduled" },
  { kind: "jobs", date: "2027-05-07", period: "April 2027", confidence: "scheduled" },
  { kind: "cpi", date: "2027-05-12", period: "April 2027", confidence: "scheduled" },
];
export const BLS_SOURCE = "Bureau of Labor Statistics schedule (hand table; bls.gov refuses this site)";

/** USDA WASDE, 12:00 p.m. ET, 2026 dates from usda.gov/oce/commodity/wasde. 2027's are not yet in the table: "–". */
export const WASDE_TABLE: readonly string[] = ["2026-01-12", "2026-02-10", "2026-03-10", "2026-04-09", "2026-05-12", "2026-06-11", "2026-07-10", "2026-08-12", "2026-09-11", "2026-10-09", "2026-11-10", "2026-12-10"];

// ------------------------------------------------------------------ calendar helpers

const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const ym = (y: number, m0: number) => `${y}-${String(m0 + 1).padStart(2, "0")}`;

/** The third Friday of a month. */
export function thirdFriday(y: number, m0: number): string {
  const first = `${ym(y, m0)}-01`;
  const off = (5 - dow(first) + 7) % 7;
  return addDays(first, off + 14);
}
/** The second Friday of a month. */
export function secondFriday(y: number, m0: number): string {
  return addDays(thirdFriday(y, m0), -7);
}
/** The last Friday of a month. */
export function lastFriday(y: number, m0: number): string {
  const next = m0 === 11 ? `${y + 1}-01-01` : `${ym(y, m0 + 1)}-01`;
  const last = addDays(next, -1);
  return addDays(last, -((dow(last) - 5 + 7) % 7));
}
/** A rule day that lands on a holiday moves to the session before. */
const onSession = (d: string) => (isSession(d) ? d : previousSession(d));

/** Calendar days from `today` to `day` (both YYYY-MM-DD). */
export const daysAway = (today: string, day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);

/** Sessions after `from` up to and including `day` (0 when `day` is on or before `from`). */
export function sessionsAway(from: string, day: string, cap = 400): number {
  let n = 0;
  let d = from;
  while (d < day && n < cap) {
    d = nextSession(d);
    n++;
  }
  return n;
}

const inWindow = (d: string, from: string, to: string) => d >= from && d <= to;

// ------------------------------------------------------------------ market and macro (computed or tabled)

/** Market-wide events between `from` and `from + days`, both inclusive. No reads. */
export function marketCatalysts(from: string, days = WINDOW_DAYS): Catalyst[] {
  const to = addDays(from, days);
  const out: Catalyst[] = [];
  const y0 = Number(from.slice(0, 4));
  for (const y of [y0, y0 + 1]) {
    for (let m0 = 0; m0 < 12; m0++) {
      const tf = onSession(thirdFriday(y, m0));
      if (!inWindow(tf, from, to)) continue;
      const quarter = m0 % 3 === 2;
      out.push({
        kind: quarter ? "quad-witching" : "options-expiry",
        scope: "market",
        title: quarter ? "Quad witching: stock options, index options, index futures and single-stock futures expire" : "Monthly options expiry",
        date: tf,
        time: "during the session",
        confidence: "computed",
        source: "Exchange rule: third Friday of the month",
        url: null,
      });
      if (quarter) out.push({ kind: "index-rebalance", scope: "market", title: "S&P 500 quarterly rebalance takes effect after the close", date: tf, time: "after the close", confidence: "computed", source: "S&P Dow Jones Indices rule: third Friday of March, June, September, December", url: null });
    }
    // Nasdaq-100 annual reconstitution: announced after the close on the second Friday of December, effective before
    // the open on the Monday after the third Friday (index funds trade at that Friday's close).
    const ndxAnnounce = onSession(secondFriday(y, 11));
    if (inWindow(ndxAnnounce, from, to)) out.push({ kind: "index-reconstitution", scope: "market", title: "Nasdaq-100 annual reconstitution announced after the close", date: ndxAnnounce, time: "after the close", confidence: "computed", source: "Nasdaq-100 methodology: announced the second Friday of December", url: "https://indexes.nasdaqomx.com/docs/Methodology_NDX.pdf" });
    const ndxEffective = nextSession(thirdFriday(y, 11));
    if (inWindow(ndxEffective, from, to)) out.push({ kind: "index-reconstitution", scope: "market", title: "Nasdaq-100 annual reconstitution takes effect before the open (index funds trade at Friday's close)", date: ndxEffective, time: "before the open", confidence: "computed", source: "Nasdaq-100 methodology: effective the Monday after the third Friday of December", url: "https://indexes.nasdaqomx.com/docs/Methodology_NDX.pdf" });
    const russell = onSession(lastFriday(y, 5));
    if (inWindow(russell, from, to)) out.push({ kind: "index-rebalance", scope: "market", title: "Russell reconstitution takes effect after the close", date: russell, time: "after the close", confidence: "computed", source: "FTSE Russell rule: last Friday of June", url: null });
    for (const h of nyseHolidays(y)) if (inWindow(h, from, to) && dow(h) !== 0 && dow(h) !== 6) out.push({ kind: "market-holiday", scope: "market", title: "US stock market closed", date: h, time: null, confidence: "scheduled", source: "NYSE holiday calendar", url: "https://www.nyse.com/markets/hours-calendars" });
  }
  for (let d = from; d <= to; d = addDays(d, 1)) if (isHalfDay(d)) out.push({ kind: "half-day", scope: "market", title: "Early close at 1:00 PM ET", date: d, time: "1:00 PM ET", confidence: "scheduled", source: "NYSE holiday calendar", url: "https://www.nyse.com/markets/hours-calendars" });
  return out;
}

export type StoredRelease = { kind: "gdp" | "pce" | "census" | "auction" | "cpi" | "jobs" | "ppi"; title: string; at: string; source: string; url: string | null };

/**
 * pipeline12 (brief item 4): CPI, jobs and PPI dates past the hand table, from FRED's copy of BLS's schedule, which the
 * site already reads every 12 hours with its own key (kv feed:bls-dates-fred, sources3.server.ts loadBlsDates; FRED
 * gives up to six dates ahead per release). www.bls.gov itself is refused and never asked. Pure: the dates in, rows out.
 */
export const BLS_FRED_SOURCE = "FRED's copy of the BLS release schedule (api.stlouisfed.org); the time is BLS's standing 8:30 AM ET";
export function blsFromFred(dates: Partial<Record<string, string[]>> | null | undefined): StoredRelease[] {
  const out: StoredRelease[] = [];
  for (const kind of ["cpi", "jobs", "ppi"] as const) {
    const name = kind === "cpi" ? "Consumer prices (CPI)" : kind === "jobs" ? "Jobs report (employment situation)" : "Producer prices (PPI)";
    for (const d of dates?.[kind] ?? []) if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out.push({ kind, title: name, at: new Date(easternToUtcMs(d, 8, 30)).toISOString(), source: BLS_FRED_SOURCE, url: kind === "cpi" ? "https://fred.stlouisfed.org/release?rid=10" : kind === "jobs" ? "https://fred.stlouisfed.org/release?rid=50" : "https://fred.stlouisfed.org/release?rid=46" });
  }
  return out;
}
/** 8:30 in New York on `day`, in ms (EST or EDT by the US rule: second Sunday of March to first Sunday of November). */
function easternToUtcMs(day: string, h: number, m: number): number {
  const y = Number(day.slice(0, 4));
  const sunday = (month: number, nth: number) => { const first = new Date(Date.UTC(y, month, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + 7 * (nth - 1); };
  const start = `${y}-03-${String(sunday(2, 2)).padStart(2, "0")}`, end = `${y}-11-${String(sunday(10, 1)).padStart(2, "0")}`;
  const offset = day >= start && day < end ? 4 : 5;
  return Date.parse(`${day}T00:00:00Z`) + (h + offset) * 3_600_000 + m * 60_000;
}
/** The last CPI, jobs and PPI date the lists know, from the hand table and the stored FRED rows. */
export function blsKnownThrough(stored: readonly StoredRelease[] = []): Record<"cpi" | "jobs" | "ppi", string | null> {
  const last = (k: "cpi" | "jobs" | "ppi") => [...BLS_TABLE.filter((r) => r.kind === k).map((r) => r.date), ...stored.filter((r) => r.kind === k).map((r) => easternParts(r.at).day)].sort().at(-1) ?? null;
  return { cpi: last("cpi"), jobs: last("jobs"), ppi: last("ppi") };
}

/** New York day and "h:mm AM ET" of a UTC moment. */
export function easternParts(iso: string): { day: string; time: string } {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const time = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  return { day, time: `${time} ET` };
}

/** Macro events: FOMC, the BLS table, weekly claims, and stored BEA / Census / auction rows. */
export function macroCatalysts(from: string, days = WINDOW_DAYS, stored: readonly StoredRelease[] = []): Catalyst[] {
  const to = addDays(from, days);
  const out: Catalyst[] = [];
  for (const m of FOMC_MEETINGS) {
    if (!inWindow(m.decision, from, to)) continue;
    out.push({ kind: "fomc", scope: "macro", title: `Fed rate decision${m.projections ? " with new projections" : ""}`, date: m.decision, time: "2:00 PM ET", confidence: "scheduled", source: "Federal Reserve FOMC calendar", url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm", detail: m.note ?? null });
  }
  for (const r of BLS_TABLE) {
    if (!inWindow(r.date, from, to)) continue;
    const name = r.kind === "cpi" ? "Consumer prices (CPI)" : r.kind === "jobs" ? "Jobs report (employment situation)" : "Producer prices (PPI)";
    out.push({ kind: r.kind, scope: "macro", title: `${name} for ${r.period}`, date: r.date, time: "8:30 AM ET", confidence: r.confidence, source: BLS_SOURCE, url: null });
  }
  // Weekly claims: Thursday 8:30 ET; a Thursday holiday moves it to Wednesday.
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (dow(d) !== 4) continue;
    const day = isSession(d) || !nyseHolidays(Number(d.slice(0, 4))).has(d) ? d : addDays(d, -1);
    if (inWindow(day, from, to)) out.push({ kind: "claims", scope: "macro", title: "Weekly jobless claims", date: day, time: "8:30 AM ET", confidence: "computed", source: "Labor Department's usual rule: Thursday 8:30 AM ET", url: null });
  }
  for (const s of stored) {
    const { day, time } = easternParts(s.at);
    if (!inWindow(day, from, to)) continue;
    // A FRED date the hand table already holds (within 5 days: the same month's release) is the table's row.
    if ((s.kind === "cpi" || s.kind === "jobs" || s.kind === "ppi") && BLS_TABLE.some((r) => r.kind === s.kind && Math.abs(Date.parse(r.date) - Date.parse(day)) <= 5 * 86_400_000)) continue;
    out.push({ kind: s.kind, scope: "macro", title: s.title, date: day, time, confidence: "scheduled", source: s.source, url: s.url });
  }
  return out;
}

export type SectorTag = "energy" | "farm" | "biotech" | "devices" | "tobacco" | null;

/** The sector catalysts a stock gets, from its sector and industry words. */
export function sectorTag(sec: string | null | undefined, ind: string | null | undefined): SectorTag {
  const s = `${sec ?? ""} ${ind ?? ""}`;
  if (/\benergy\b|oil|gas|petroleum|refin|drilling|coal|uranium/i.test(s)) return "energy";
  if (/agricultur|farm|fertili|grain|food products|packaged foods/i.test(s)) return "farm";
  if (/tobacco/i.test(s)) return "tobacco";
  if (/medical\/dental instruments|medical electronics|electromedical|in vitro|medical specialities|medical devices|medical instruments|diagnostics/i.test(s)) return "devices";
  if (/biotech|drug manufacturers|pharmaceutical/i.test(s)) return "biotech";
  return null;
}

/** One FDA advisory committee meeting from www.fda.gov's calendar JSON. center: "drugs" (CDER, CBER), "devices" (CDRH), "tobacco" (CTP), else "other". */
export type FdaMeeting = { date: string; title: string; center: "drugs" | "devices" | "tobacco" | "other"; url: string | null };

const FDA_ROOT = "https://www.fda.gov";
/** www.fda.gov/datatables-json/advisory-committee-calendar-json: meetings on or after `from`, by start date. */
export function parseFdaAdcomm(json: unknown, from: string): FdaMeeting[] {
  if (!Array.isArray(json)) return [];
  const out: FdaMeeting[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    const date = typeof r.field_start_date === "string" ? mdY(r.field_start_date.slice(0, 10)) : null;
    if (!date || date < from) continue;
    const raw = typeof r.title === "string" ? r.title : "";
    const href = raw.match(/href="([^"]+)"/)?.[1] ?? null;
    const title = raw.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").replace(/\s*-\s*\d{2}\/\d{2}\/\d{4}\s*$/, "").trim();
    if (!title) continue;
    const c = typeof r.field_center === "string" ? r.field_center : "";
    const center = /Drug Evaluation|Biologics/i.test(c) ? "drugs" : /Devices/i.test(c) ? "devices" : /Tobacco/i.test(c) ? "tobacco" : "other";
    out.push({ date, title, center, url: href ? (href.startsWith("http") ? href : `${FDA_ROOT}${href}`) : null });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const FDA_FOR: Record<string, FdaMeeting["center"]> = { biotech: "drugs", devices: "devices", tobacco: "tobacco" };

/** EIA weekly reports (energy), WASDE (farm) and FDA advisory committees (drug, device and tobacco names). EIA moves a day later in a week with a Monday holiday. */
export function sectorCatalysts(tag: SectorTag, from: string, days = WINDOW_DAYS, fda: readonly FdaMeeting[] = []): Catalyst[] {
  if (tag && FDA_FOR[tag]) {
    const to = addDays(from, days);
    return fda.filter((m) => m.center === FDA_FOR[tag] && inWindow(m.date, from, to)).map((m) => ({ kind: "fda-adcomm" as const, scope: "sector" as const, title: `FDA: ${m.title}`, date: m.date, time: null, confidence: "scheduled" as const, source: "FDA advisory committee calendar (fda.gov); the meeting page names the product, not matched to a company here", url: m.url ?? "https://www.fda.gov/advisory-committees/advisory-committee-calendar" }));
  }
  if (tag !== "energy" && tag !== "farm") return [];
  const to = addDays(from, days);
  const out: Catalyst[] = [];
  if (tag === "energy") {
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const w = dow(d);
      if (w !== 3 && w !== 4) continue;
      const monday = addDays(d, -(w - 1));
      const shift = !isSession(monday) && nyseHolidays(Number(monday.slice(0, 4))).has(monday) ? 1 : 0;
      const day = addDays(d, shift);
      if (!inWindow(day, from, to)) continue;
      out.push(
        w === 3
          ? { kind: "eia-petroleum", scope: "sector", title: "EIA weekly petroleum status (crude and fuel inventories)", date: day, time: "10:30 AM ET", confidence: "computed", source: "EIA's usual rule: Wednesday 10:30 AM ET", url: "https://www.eia.gov/petroleum/supply/weekly/" }
          : { kind: "eia-gas", scope: "sector", title: "EIA weekly natural gas storage", date: day, time: "10:30 AM ET", confidence: "computed", source: "EIA's usual rule: Thursday 10:30 AM ET", url: "https://ir.eia.gov/ngs/ngs.html" },
      );
    }
  }
  if (tag === "farm") for (const d of WASDE_TABLE) if (inWindow(d, from, to)) out.push({ kind: "wasde", scope: "sector", title: "USDA world crop supply and demand (WASDE)", date: d, time: "12:00 PM ET", confidence: "scheduled", source: "USDA WASDE schedule", url: "https://www.usda.gov/oce/commodity/wasde" });
  return out;
}

// ------------------------------------------------------------------ company (stored reads)

export type EarningsRead = { date: string | null; timing: "before the open" | "after the close" | null; fiscalQuarter: string | null; consensus: number | null; confirmed: boolean; sources: string[] };
export type DividendRead = { exDate: string | null; payDate: string | null; amount: number | null; declared: string | null };
export type CompanyRecord = {
  symbol: string;
  /** When each part was last read (ISO); null when never. */
  earningsAt: string | null;
  dividendsAt: string | null;
  earnings: EarningsRead | null;
  dividends: DividendRead | null;
  split: { date: string; ratio: string } | null;
  ipoDate: string | null;
  /** The newest earnings report already out (date on or before the read), with the fiscal quarter it covered, kept
   * when the source moves on to the next date. For the stale-financials label (financials-fresh.ts). */
  lastReported?: { date: string; fq: string | null } | null;
};

const mdY = (s: unknown): string | null => {
  const m = typeof s === "string" ? s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) : null;
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
};
const num = (s: unknown): number | null => {
  const v = typeof s === "number" ? s : typeof s === "string" ? Number(s.replace(/[$,]/g, "")) : NaN;
  return Number.isFinite(v) ? v : null;
};

/**
 * Nasdaq's /api/quote/{SYMBOL}/dividends?assetclass=stocks answer: the newest row's ex-date, pay date and amount.
 * Null when the shape is not there; a stock that pays none gives { all null }.
 */
export function parseNasdaqDividends(json: unknown): DividendRead | null {
  const d = (json as { data?: { dividends?: { rows?: unknown }; exDividendDate?: unknown; dividendPaymentDate?: unknown } } | null)?.data;
  if (!d || typeof d !== "object") return null;
  const rows = Array.isArray(d.dividends?.rows) ? (d.dividends!.rows as Array<Record<string, unknown>>) : [];
  const newest = rows
    .map((r) => ({ ex: mdY(r.exOrEffDate), pay: mdY(r.paymentDate), amount: num(r.amount), declared: mdY(r.declarationDate) }))
    .filter((r) => r.ex)
    .sort((a, b) => (a.ex! < b.ex! ? 1 : -1))[0];
  const ex = newest?.ex ?? mdY(d.exDividendDate);
  const pay = newest?.pay ?? mdY(d.dividendPaymentDate);
  return { exDate: ex ?? null, payDate: pay ?? null, amount: newest?.amount ?? null, declared: newest?.declared ?? null };
}

/** Nasdaq's /api/calendar/splits answer: symbol -> { date (execution), ratio }. */
export function parseNasdaqSplits(json: unknown): Map<string, { date: string; ratio: string }> {
  const rows = (json as { data?: { rows?: unknown } } | null)?.data?.rows;
  const out = new Map<string, { date: string; ratio: string }>();
  if (!Array.isArray(rows)) return out;
  for (const r of rows as Array<Record<string, unknown>>) {
    const sym = typeof r.symbol === "string" ? r.symbol.trim().toUpperCase() : "";
    const date = mdY(r.executionDate);
    if (sym && date) out.set(sym, { date, ratio: typeof r.ratio === "string" ? r.ratio : "–" });
  }
  return out;
}

/** Nasdaq's /api/ipo/calendar?date=YYYY-MM answer: symbol -> priced date. */
export function parseNasdaqIpos(json: unknown): Map<string, string> {
  const rows = (json as { data?: { priced?: { rows?: unknown } } } | null)?.data?.priced?.rows;
  const out = new Map<string, string>();
  if (!Array.isArray(rows)) return out;
  for (const r of rows as Array<Record<string, unknown>>) {
    const sym = typeof r.proposedTickerSymbol === "string" ? r.proposedTickerSymbol.trim().toUpperCase() : "";
    const date = mdY(r.pricedDate);
    if (sym && date) out.set(sym, date);
  }
  return out;
}

/** One company on Nasdaq's whole-market earnings calendar for a day: [symbol, timing (b before the open, a after the
 * close, - not given), fiscal quarter ("Oct 2026") or null, consensus EPS or null]. */
export type CalendarRow = [symbol: string, timing: "b" | "a" | "-", fiscalQuarter: string | null, consensus: number | null];

/**
 * Nasdaq's /api/calendar/earnings?date=YYYY-MM-DD answer (every company expected to report that day, figures from
 * Zacks). Null when the answer is not that shape (a failed read); an empty list when the day has no reports.
 * Symbols are put in the site's spelling (class shares with a dot: "BRK.B").
 */
export function parseNasdaqEarningsCalendar(json: unknown): CalendarRow[] | null {
  const d = (json as { data?: { rows?: unknown } | null } | null)?.data;
  if (!d || typeof d !== "object") return null;
  if (d.rows == null) return [];
  if (!Array.isArray(d.rows)) return null;
  const out: CalendarRow[] = [];
  const seen = new Set<string>();
  for (const r of d.rows as Array<Record<string, unknown>>) {
    const sym = typeof r.symbol === "string" ? r.symbol.trim().toUpperCase().replace(/[/\- ]/g, ".") : "";
    if (!/^[A-Z]{1,6}(\.[A-Z]{1,2})?$/.test(sym) || seen.has(sym)) continue;
    seen.add(sym);
    const t = String(r.time ?? "");
    const timing = /pre-market/i.test(t) ? "b" : /after-hours/i.test(t) ? "a" : "-";
    const fqm = typeof r.fiscalQuarterEnding === "string" ? r.fiscalQuarterEnding.match(/^([A-Z][a-z]{2})\/(\d{4})$/) : null;
    const cs = typeof r.epsForecast === "string" ? r.epsForecast.trim() : "";
    const cm = cs.match(/^\(?\$?\(?(-?\d+(?:\.\d+)?)\)?$/);
    const consensus = cm ? (/^\(|\(\$|-/.test(cs) ? -Math.abs(Number(cm[1])) : Number(cm[1])) : null;
    out.push([sym, timing, fqm ? `${fqm[1]} ${fqm[2]}` : null, consensus]);
  }
  return out;
}

export const LOCKUP_DAYS = 180;

/** A stock's company catalysts within the window. */
export function companyCatalysts(rec: CompanyRecord | null, from: string, days = WINDOW_DAYS): Catalyst[] {
  if (!rec) return [];
  const to = addDays(from, days);
  const out: Catalyst[] = [];
  const page = `https://www.nasdaq.com/market-activity/stocks/${rec.symbol.toLowerCase()}`;
  const e = rec.earnings;
  if (e?.date && inWindow(e.date, from, to)) {
    out.push({
      kind: "earnings",
      scope: "company",
      title: `Earnings${e.fiscalQuarter ? ` for the quarter ending ${e.fiscalQuarter}` : ""}`,
      date: e.date,
      time: e.timing,
      confidence: e.confirmed ? "confirmed" : "estimated",
      source: e.sources.join(" + ") || "Nasdaq (Zacks)",
      url: `${page}/earnings`,
      detail: e.consensus != null ? `Consensus EPS ${e.consensus < 0 ? "−" : ""}$${Math.abs(e.consensus).toFixed(2)}` : null,
    });
  }
  const dv = rec.dividends;
  if (dv?.exDate && inWindow(dv.exDate, from, to)) out.push({ kind: "ex-dividend", scope: "company", title: `Ex-dividend${dv.amount != null ? ` ($${dv.amount.toFixed(dv.amount < 0.1 ? 4 : 2)} a share)` : ""}`, date: dv.exDate, time: "before the open", confidence: "confirmed", source: "Nasdaq dividend history (declared by the company)", url: `${page}/dividend-history` });
  if (dv?.payDate && inWindow(dv.payDate, from, to)) out.push({ kind: "dividend-pay", scope: "company", title: "Dividend paid", date: dv.payDate, time: null, confidence: "confirmed", source: "Nasdaq dividend history (declared by the company)", url: `${page}/dividend-history` });
  if (rec.split && inWindow(rec.split.date, from, to)) out.push({ kind: "split", scope: "company", title: `Stock split ${rec.split.ratio}`, date: rec.split.date, time: null, confidence: "confirmed", source: "Nasdaq stock splits calendar", url: "https://www.nasdaq.com/market-activity/stock-splits" });
  if (rec.ipoDate) {
    const lock = addDays(rec.ipoDate, LOCKUP_DAYS);
    if (inWindow(lock, from, to)) out.push({ kind: "lockup", scope: "company", title: "IPO lock-up expiry (usual 180 days; the prospectus can differ)", date: lock, time: null, confidence: "estimated", source: `IPO priced ${rec.ipoDate} (Nasdaq IPO calendar) + 180 days`, url: "https://www.nasdaq.com/market-activity/ipos" });
  }
  return out;
}

/** Compact per-stock company events for list pages: e = [date, timing b|a|-, confirmed 0|1], x ex-date, p pay date, s = [date, ratio], i IPO date. */
export type Lite = { e?: [string, "b" | "a" | "-", 0 | 1]; x?: string; p?: string; s?: [string, string]; i?: string };

export const NEXT_DAYS = 45;

export function emptyRecord(symbol: string): CompanyRecord {
  return { symbol, earningsAt: null, dividendsAt: null, earnings: null, dividends: null, split: null, ipoDate: null };
}

export function liteOf(rec: CompanyRecord, today: string): Lite | null {
  const to = addDays(today, NEXT_DAYS);
  const inside = (d: string | null | undefined) => !!d && d >= today && d <= to;
  const l: Lite = {};
  const e = rec.earnings;
  if (e?.date && inside(e.date)) l.e = [e.date, e.timing === "before the open" ? "b" : e.timing === "after the close" ? "a" : "-", e.confirmed ? 1 : 0];
  if (inside(rec.dividends?.exDate)) l.x = rec.dividends!.exDate!;
  if (inside(rec.dividends?.payDate)) l.p = rec.dividends!.payDate!;
  if (rec.split && inside(rec.split.date)) l.s = [rec.split.date, rec.split.ratio];
  if (rec.ipoDate && inside(addDays(rec.ipoDate, 180))) l.i = rec.ipoDate;
  return Object.keys(l).length ? l : null;
}

/** A compact row back into a record (for the chip's pure functions on the browser). */
export function recordOfLite(symbol: string, l: Lite | null | undefined): CompanyRecord {
  const rec = emptyRecord(symbol);
  if (!l) return rec;
  if (l.e) rec.earnings = { date: l.e[0], timing: l.e[1] === "b" ? "before the open" : l.e[1] === "a" ? "after the close" : null, fiscalQuarter: null, consensus: null, confirmed: l.e[2] === 1, sources: [] };
  if (l.x || l.p) rec.dividends = { exDate: l.x ?? null, payDate: l.p ?? null, amount: null, declared: null };
  if (l.s) rec.split = { date: l.s[0], ratio: l.s[1] };
  if (l.i) rec.ipoDate = l.i;
  return rec;
}

// ------------------------------------------------------------------ merge, order, words

const KIND_ORDER: CatalystKind[] = ["earnings", "split", "lockup", "ex-dividend", "dividend-pay", "fda-adcomm", "fomc", "cpi", "jobs", "ppi", "gdp", "pce", "quad-witching", "index-rebalance", "index-reconstitution", "options-expiry", "market-holiday", "half-day", "eia-petroleum", "eia-gas", "wasde", "census", "auction", "claims"];
const SCOPE_ORDER: CatalystScope[] = ["company", "sector", "macro", "market"];

export function sortCatalysts(list: readonly Catalyst[]): Catalyst[] {
  return [...list].sort((a, b) => a.date.localeCompare(b.date) || SCOPE_ORDER.indexOf(a.scope) - SCOPE_ORDER.indexOf(b.scope) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

/** Every catalyst for one stock in the next `days` days, in date order. */
export function catalystsFor(args: { from: string; rec: CompanyRecord | null; tag?: SectorTag; macro?: readonly StoredRelease[]; days?: number; includeMarket?: boolean; fda?: readonly FdaMeeting[]; size?: SizeRow | null }): Catalyst[] {
  const days = args.days ?? WINDOW_DAYS;
  return sortCatalysts([
    ...withSize(companyCatalysts(args.rec, args.from, days), args.size ?? null),
    ...sectorCatalysts(args.tag ?? null, args.from, days, args.fda ?? []),
    ...(args.includeMarket === false ? [] : [...macroCatalysts(args.from, days, args.macro ?? []), ...marketCatalysts(args.from, days)]),
  ]);
}

/** Catalysts that matter enough to lead a chip: anything company-level, then the big macro days. Claims and auctions never lead. */
const LEADS = new Set<CatalystKind>(["earnings", "split", "lockup", "ex-dividend", "fomc", "cpi", "jobs", "quad-witching", "index-rebalance", "index-reconstitution", "market-holiday"]);

/**
 * The stock's earnings catalyst with its size attached, the size sentence added to its detail and "· ±4% typical" to
 * its title (so the chart's tooltip, which shows titles, carries it too). Other catalysts are unchanged.
 */
export function withSize(list: readonly Catalyst[], row: SizeRow | null): Catalyst[] {
  const size = sizeOfRow(row);
  if (!size || (size.score == null && size.typical == null)) return [...list];
  return list.map((c) => (c.kind !== "earnings" ? c : { ...c, size, title: `${c.title} · ${chipSize(size) ?? pctMove(size.score)}`, detail: [c.detail, `Size: ${sizeWords(size)}.`].filter(Boolean).join(" · ") }));
}

/** The one catalyst a row's chip shows: the stock's own next company event, else the next big market-wide one. */
export function nextCatalyst(list: readonly Catalyst[]): Catalyst | null {
  const own = list.find((c) => c.scope === "company" && c.kind !== "dividend-pay");
  return own ?? list.find((c) => LEADS.has(c.kind)) ?? null;
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const timingShort = (t: string | null) => (t === "before the open" ? " before open" : t === "after the close" ? " after close" : t && /ET$/.test(t) ? ` ${t.replace(/:00 /, " ")}` : "");

/** "Earnings Thu after close · 4 days", "Fed decision Wed 2 PM ET · today". */
export function chipText(c: Catalyst, today: string): string {
  const n = daysAway(today, c.date);
  const when = n <= 0 ? "today" : n === 1 ? "tomorrow" : `${n} days`;
  const sz = c.kind === "earnings" ? chipSize(c.size) : null;
  return `${KIND_WORD[c.kind]} ${WEEKDAY[dow(c.date)]}${timingShort(c.time)} · ${when}${sz ? ` · ${sz}` : ""}`;
}

/** "AAPL earnings Thu after close (confirmed): typically moves ±4.1% (last 8), options imply ±5.0% to Dec 18". */
export function sizeSentence(symbol: string, c: Catalyst): string {
  return `${symbol} earnings ${WEEKDAY[dow(c.date)]}${timingShort(c.time)} (${CONFIDENCE_WORD[c.confidence]}): ${sizeWords(c.size)}`;
}

/** Whether an earnings date falls inside a holding window: from ENTRY, the session after `day`, through the `sessions`-th session after ENTRY (algo12: the last one was left out). */
export function earningsInsideWindow(earningsDate: string | null | undefined, day: string, sessions: number): "inside" | "outside" | "unknown" {
  if (!earningsDate) return "unknown";
  const entry = nextSession(day);
  let last = entry;
  for (let k = 0; k < sessions; k++) last = nextSession(last);
  return earningsDate >= entry && earningsDate <= last ? "inside" : "outside";
}

/** The compact next-catalyst summary kept per symbol in one kv row for the list pages. */
export type NextSummary = { kind: CatalystKind; date: string; time: string | null; confidence: Confidence; scope: CatalystScope; earnings: string | null; earningsConfirmed: boolean };

export function summaryOf(list: readonly Catalyst[], rec: CompanyRecord | null): NextSummary | null {
  const c = nextCatalyst(list);
  if (!c) return null;
  return { kind: c.kind, date: c.date, time: c.time, confidence: c.confidence, scope: c.scope, earnings: rec?.earnings?.date ?? null, earningsConfirmed: rec?.earnings?.confirmed ?? false };
}

/** A summary turned back into a catalyst for the chip (title and source are not kept in the summary). */
export function fromSummary(s: NextSummary): Catalyst {
  return { kind: s.kind, scope: s.scope, title: KIND_WORD[s.kind], date: s.date, time: s.time, confidence: s.confidence, source: "", url: null };
}

/** Days grouped for the "Catalysts this week" calendar view. */
export function groupByDay(list: readonly Catalyst[]): Array<{ date: string; items: Catalyst[] }> {
  const out: Array<{ date: string; items: Catalyst[] }> = [];
  for (const c of sortCatalysts(list)) {
    const g = out[out.length - 1];
    if (g && g.date === c.date) g.items.push(c);
    else out.push({ date: c.date, items: [c] });
  }
  return out;
}

/** The two quoted verdicts that bear on catalysts, in plain words, for the method folds. */
export const EARLIER_VERDICTS = {
  earningsWeek: "2026-12-02-earnings-week-swing was VOID: its check that volume at least doubles around each listed earnings day held for only 57 in 100 report days, so that forecast was never tried.",
  fomcWeek: "2026-12-02-fomc-week-swing did NOT PASS: a bump for Fed-decision weeks did not improve the weekly swing forecast for two Treasury funds.",
} as const;
