// The Catalysts tab's upcoming list, pure (catalysts5). No network, no database: the server module hands in the stored
// calendar (catalysts.server.ts index), the trial and lock-up rows, closes and short interest; this file builds the
// rows, the untested readings, the tested set-up figure, filters, sort, the calendar grid and the CSV.
//
// Honesty rules (binding): "what history says" comes only from stored runs (study-view.ts); the set-up figure uses
// TESTED ingredients only (today: the catalyst size score, 2026-12-07-catalyst-size-history, passed, for earnings);
// every other reading is a chip with the untested badge and moves no rank. No buy, sell, order or size words.
import type { HistoryLine, CompanyKind, StoredStudy } from "./study-view.ts";
import { historyLine, testedReadings } from "./study-view.ts";
import { signedFixed } from "../signed-text.ts";

export const UPCOMING_DAYS = 90;
export const FORWARD_SESSIONS = 10;
export const LOCKUP_DAYS = 180;

export const KIND_LABEL: Record<CompanyKind, string> = {
  earnings: "Earnings",
  lockup: "IPO lock-up ends (estimated)",
  ipo: "IPO may price",
  trial: "Trial completion",
  split: "Split",
  "ex-dividend": "Ex-dividend",
  "dividend-pay": "Dividend paid",
  "fda-adcomm": "FDA advisory committee",
  "fda-decision": "FDA decision date (PDUFA)",
  "index-change": "S&P index change",
};

// ------------------------------------------------------------------ ClinicalTrials.gov (phase 2/3, industry)

/** Phase 2 and 3 industry-led trials whose primary completion falls between two dates, soonest first. */
export function trialsUrl5(from: string, to: string, pageToken?: string | null): string {
  const adv = `(AREA[Phase]PHASE2 OR AREA[Phase]PHASE3) AND AREA[LeadSponsorClass]INDUSTRY AND AREA[PrimaryCompletionDate]RANGE[${from},${to}]`;
  const q: Array<[string, string]> = [
    ["filter.advanced", adv],
    ["filter.overallStatus", "ACTIVE_NOT_RECRUITING,COMPLETED,RECRUITING,ENROLLING_BY_INVITATION"],
    ["sort", "PrimaryCompletionDate:asc"],
    ["countTotal", "true"],
    ["pageSize", "1000"],
    ["fields", "NCTId,BriefTitle,LeadSponsorName,PrimaryCompletionDate,Phase,Condition,OverallStatus,EnrollmentCount"],
  ];
  if (pageToken) q.push(["pageToken", pageToken]);
  return `https://clinicaltrials.gov/api/v2/studies?${q.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ",").replace(/%3A/g, ":")}`).join("&")}`;
}

const SUFFIX = /\b(incorporated|inc|corporation|corp|company|co|limited|ltd|plc|llc|lp|ag|sa|se|nv|bv|ab|asa|oyj|spa|kk|holdings?|group|the)\b/g;
/** A company name reduced for matching: lower case, no punctuation, no legal suffixes. */
export function normCompany(name: string): string {
  return name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(SUFFIX, " ").replace(/\s+/g, " ").trim();
}

/** Sponsor name -> listed symbol, by exact match of the reduced names (at least 5 characters); ambiguous names drop. */
export function sponsorIndex(listed: ReadonlyArray<{ s: string; n: string }>): Map<string, string> {
  const out = new Map<string, string>();
  const dup = new Set<string>();
  for (const x of listed) {
    const k = normCompany(x.n);
    if (k.length < 5) continue;
    if (out.has(k) && out.get(k) !== x.s) dup.add(k);
    else out.set(k, x.s);
  }
  for (const k of dup) out.delete(k);
  return out;
}

export type TrialRow5 = { nct: string; title: string; sponsor: string; date: string; estimated: boolean; phase: string; status: string; enrollment: number | null };

/** ClinicalTrials.gov v2 answer -> rows and the next page token. Month-only dates go to the month's last day. Pure. */
export function parseTrials5(json: unknown): { rows: TrialRow5[]; next: string | null; total: number | null } | null {
  const j = json as { studies?: unknown; nextPageToken?: unknown; totalCount?: unknown } | null;
  if (!j || !Array.isArray(j.studies)) return null;
  const rows: TrialRow5[] = [];
  for (const s of j.studies as Array<{ protocolSection?: Record<string, Record<string, unknown>> }>) {
    const p = s.protocolSection;
    const nct = p?.identificationModule?.nctId;
    const dt = p?.statusModule?.primaryCompletionDateStruct as { date?: unknown; type?: unknown } | undefined;
    if (typeof nct !== "string" || typeof dt?.date !== "string") continue;
    let date = dt.date;
    if (/^\d{4}-\d{2}$/.test(date)) {
      const [y, m] = date.split("-").map(Number);
      date = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const sponsor = (p?.sponsorCollaboratorsModule?.leadSponsor as { name?: unknown } | undefined)?.name;
    const phases = p?.designModule?.phases;
    const enr = (p?.designModule?.enrollmentInfo as { count?: unknown } | undefined)?.count;
    rows.push({
      nct, title: String(p?.identificationModule?.briefTitle ?? ""), sponsor: typeof sponsor === "string" ? sponsor : "",
      date, estimated: dt.type === "ESTIMATED", phase: Array.isArray(phases) ? (phases as unknown[]).map(String).join("/").replace(/PHASE/g, "Phase ") : "",
      status: String(p?.statusModule?.overallStatus ?? "").replace(/_/g, " ").toLowerCase(), enrollment: typeof enr === "number" ? enr : null,
    });
  }
  return { rows, next: typeof j.nextPageToken === "string" ? j.nextPageToken : null, total: typeof j.totalCount === "number" ? j.totalCount : null };
}

// ------------------------------------------------------------------ lock-ups from stored SEC filings

/** A company's first stored final prospectus (424B4) as its IPO day: lock-up end = +180 calendar days (estimated). */
export function lockupDate(firstProspectus: string): string {
  return new Date(Date.parse(`${firstProspectus}T00:00:00Z`) + LOCKUP_DAYS * 86_400_000).toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ readings (untested chips) from stored closes

export type Reading = { key: "drift" | "rs" | "bbsqueeze" | "shortfuel" | "dilution"; label: string; on: boolean; value: string; tested: boolean; note: string };

/** Readings at the newest stored close, as the set-up lift entry defines them. Pure. */
export function readings(closes: readonly number[], spy: readonly number[] | null, dtc: number | null, dilution: { form: string; date: string } | null, tested: readonly string[]): Reading[] {
  const out: Reading[] = [];
  const n = closes.length;
  const pct = (x: number) => `${signedFixed(x * 100, 0)}%`;
  const t = (key: string) => tested.includes(key);
  if (n >= 6) {
    const d = Math.log(closes[n - 1] / closes[n - 6]);
    out.push({ key: "drift", label: "Run-up 5 sessions", on: d >= Math.log(1.1), value: pct(Math.exp(d) - 1), tested: t("drift"), note: "A rise of 10% or more over the last 5 sessions. Measured by 2026-12-14-catalysts5-setup-lift-history." });
  }
  if (n >= 64 && spy && spy.length >= 64) {
    const rs = Math.log(closes[n - 1] / closes[n - 64]) - Math.log(spy[spy.length - 1] / spy[spy.length - 64]);
    out.push({ key: "rs", label: "Strength vs SPY", on: rs >= 0.2, value: pct(rs), tested: t("rs"), note: "63-session return minus SPY's, 20 points or more." });
  }
  if (n >= 271) {
    const w: number[] = [];
    for (let i = n - 271; i < n; i++) {
      const win = closes.slice(i - 19, i + 1);
      const m = win.reduce((a, b) => a + b, 0) / 20;
      const sd = Math.sqrt(win.reduce((a, b) => a + (b - m) ** 2, 0) / 20);
      w.push(m ? (4 * sd) / m : Number.NaN);
    }
    const cur = w[w.length - 1];
    const prev = w.slice(w.length - 251, w.length - 1);
    const pctile = prev.filter((x) => x < cur).length / prev.length;
    out.push({ key: "bbsqueeze", label: "Tight bands", on: pctile <= 0.2, value: `${Math.round(pctile * 100)}th pct`, tested: t("bbsqueeze"), note: "20-day Bollinger width in the narrowest 20% of its own last 250." });
  }
  if (dtc != null) out.push({ key: "shortfuel", label: "Days to cover", on: dtc >= 5, value: dtc.toFixed(1), tested: t("shortfuel"), note: "Newest stored short-interest report (FINRA)." });
  if (dilution) out.push({ key: "dilution", label: "Dilution overhang", on: true, value: `${dilution.form} ${dilution.date}`, tested: false, note: "Offering paper filed in the last 365 days: the company can sell shares into a jump." });
  return out;
}

// ------------------------------------------------------------------ the upcoming rows

export type UpcomingRow = {
  date: string;
  sessionsAway: number;
  symbol: string;
  name: string;
  kind: CompanyKind;
  title: string;
  confidence: "confirmed" | "declared" | "estimated" | "scheduled" | "computed" | "name match";
  source: string;
  url: string | null;
  price: number | null;
  sector: string | null;
  capM: number | null;
  history: HistoryLine;
  /** The tested set-up figure: the catalyst size score (expected |move|) for earnings; null for other kinds. */
  setup: number | null;
  setupNote: string;
  readings: Reading[];
  /** catalysts6: this stock's own past results days with the two-session move SIZE around each (earnings rows). */
  past?: { n: number; median: number | null; max: number | null; maxDay: string | null; moves: Array<{ day: string; size: number }> } | null;
  /** catalysts6: the company's last results 8-K, newest 10-Q/10-K and EDGAR filing list. */
  links?: Array<{ label: string; url: string }>;
  /** catboll: calendar days until the event. */
  daysUntil?: number;
  /** catboll: the options market's priced move to the first expiry after the event (straddle / price), stored chains only. */
  opt?: { move: number; expiry: string; source: string; readAt: string } | null;
  /** catboll: the close change since the session 10 sessions before the event (null change: not started or no close). */
  runUp?: { from: string; change: number | null; started: boolean } | null;
  /** catboll: BUY / NOT A BUY code (signals1 VerdictCode) and its reason. */
  v?: number;
  /** media7: when the source said it (the read of the calendar it came from, or the story's publication time). */
  asOf?: string | null;
  why?: string;
};

export type RawEvent = { date: string; symbol: string; kind: CompanyKind; title: string; confidence: UpcomingRow["confidence"]; source: string; url: string | null; size?: number | null; asOf?: string | null };
export type StockFacts = { name: string; sector: string | null; capM: number | null; price: number | null; closes: number[]; dtc: number | null; dilution: { form: string; date: string } | null };

export function buildRows(events: readonly RawEvent[], facts: (s: string) => StockFacts | null, spy: readonly number[] | null, study: StoredStudy, sessionsAway: (date: string) => number): UpcomingRow[] {
  const tested = testedReadings(study, "all events");
  const testedEarn = [...tested, ...testedReadings(study, "earnings")];
  return events.map((e) => {
    const f = facts(e.symbol);
    const isEarn = e.kind === "earnings";
    return {
      date: e.date, sessionsAway: sessionsAway(e.date), symbol: e.symbol, name: f?.name ?? "", kind: e.kind, title: e.title, confidence: e.confidence, source: e.source, url: e.url, asOf: e.asOf ?? null,
      price: f?.price ?? null, sector: f?.sector ?? null, capM: f?.capM ?? null,
      history: historyLine(study, e.kind, f?.price ?? null),
      setup: isEarn ? (e.size ?? null) : null,
      setupNote: isEarn ? (e.size != null ? "Expected size of the report move from the catalyst size score (2026-12-07-catalyst-size-history, passed): a size, not a direction." : "No size score stored for this report yet.") : "No tested set-up ingredient for this kind of event yet.",
      readings: f ? readings(f.closes, spy, f.dtc, f.dilution, isEarn ? testedEarn : tested) : [],
    };
  });
}

// ------------------------------------------------------------------ filters, sort, calendar, CSV

export type PriceBand = "all" | "u1" | "1to5" | "5to10" | "10plus";
export type CapBand = "all" | "micro" | "small" | "mid" | "large";
export type Filters = { kinds: ReadonlySet<CompanyKind> | null; maxDays: number; price: PriceBand; sector: string | null; cap: CapBand; watch: ReadonlySet<string> | null; text: string };
export const DEFAULT_FILTERS: Filters = { kinds: null, maxDays: 30, price: "all", cap: "all", sector: null, watch: null, text: "" };

export const inPriceBand = (p: number | null, b: PriceBand) => b === "all" || (p != null && (b === "u1" ? p < 1 : b === "1to5" ? p >= 1 && p < 5 : b === "5to10" ? p >= 5 && p < 10 : p >= 10));
/** Cap bands in $ millions: micro under 300, small 300-2,000, mid 2,000-10,000, large 10,000+. */
export const inCapBand = (c: number | null, b: CapBand) => b === "all" || (c != null && (b === "micro" ? c < 300 : b === "small" ? c >= 300 && c < 2000 : b === "mid" ? c >= 2000 && c < 10000 : c >= 10000));

export function filterRows(rows: readonly UpcomingRow[], f: Filters, today: string): UpcomingRow[] {
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + f.maxDays * 86_400_000).toISOString().slice(0, 10);
  const q = f.text.trim().toUpperCase();
  return rows.filter((r) => r.date >= today && r.date <= until && (!f.kinds || f.kinds.has(r.kind)) && inPriceBand(r.price, f.price) && inCapBand(r.capM, f.cap) && (!f.sector || r.sector === f.sector) && (!f.watch || f.watch.has(r.symbol)) && (!q || r.symbol.includes(q) || r.name.toUpperCase().includes(q)));
}

export type SortKey = "date" | "history" | "setup" | "symbol" | "price";
export function sortRows(rows: readonly UpcomingRow[], key: SortKey, desc = false): UpcomingRow[] {
  const v = (r: UpcomingRow): number | string => (key === "date" ? r.date : key === "symbol" ? r.symbol : key === "price" ? r.price ?? -1 : key === "history" ? r.history.share ?? -1 : r.setup ?? -1);
  const out = [...rows].sort((a, b) => {
    const x = v(a), y = v(b);
    const c = typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number);
    return (desc ? -c : c) || a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol);
  });
  return out;
}

/** Monday-first weeks covering [from, from + weeks*7), each day with its rows. */
export function calendarGrid(rows: readonly UpcomingRow[], from: string, weeks: number): Array<Array<{ day: string; rows: UpcomingRow[] }>> {
  const start = new Date(`${from}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const by = new Map<string, UpcomingRow[]>();
  for (const r of rows) by.set(r.date, [...(by.get(r.date) ?? []), r]);
  const out: Array<Array<{ day: string; rows: UpcomingRow[] }>> = [];
  for (let w = 0; w < weeks; w++) {
    const week: Array<{ day: string; rows: UpcomingRow[] }> = [];
    for (let d = 0; d < 7; d++) {
      const day = new Date(start.getTime() + (w * 7 + d) * 86_400_000).toISOString().slice(0, 10);
      week.push({ day, rows: by.get(day) ?? [] });
    }
    out.push(week);
  }
  return out;
}

/** buys6: a catalyst rule's own result, on the page and in the download; it is not the stock's BUY word. */
export const catalystCall = (v: number): string => (v === 1 || v === 2 ? "catalyst rule met, not a BUY call" : "no direction call");

export const CSV_HEADER = ["date", "symbol", "name", "event", "confidence", "price", "sector", "market cap ($M)", "history", "history N", "tested", "expected size", "readings on (untested unless marked)", "source", "catalyst rule", "reason", "days until", "options move to expiry", "options expiry", "run-up since 10 sessions before"] as const;
export function csvRows(rows: readonly UpcomingRow[]): Array<Array<string | number | null>> {
  return rows.map((r) => [r.date, r.symbol, r.name, KIND_LABEL[r.kind] + (r.title ? `: ${r.title}` : ""), r.confidence, r.price, r.sector, r.capM, r.history.short, r.history.n, r.history.tested, r.setup != null ? Number((r.setup * 100).toFixed(1)) : null, r.readings.filter((x) => x.on).map((x) => `${x.label}${x.tested ? " (tested)" : ""}`).join("; "), r.source, r.v == null ? null : catalystCall(r.v), r.why ?? null, r.daysUntil ?? null, r.opt ? Number((r.opt.move * 100).toFixed(1)) : null, r.opt?.expiry ?? null, r.runUp?.change != null ? Number((r.runUp.change * 100).toFixed(1)) : null]);
}
