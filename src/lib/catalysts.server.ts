// Upcoming catalysts: the collector step, the stores and the loaders (pure parts in catalysts.ts).
//
// WHO IS READ, AND WHEN. The collector step "catalysts" runs at most `budgetMs` (20 s) a pass:
//   once a day (kv "catalysts-macro" older than 20 hours): BEA's release-dates file (apps.bea.gov), the Census
//     economic-indicator calendar (www.census.gov), Treasury's announced auctions (api.fiscaldata.treasury.gov) - the
//     hosts and requests outside/release-calendar.ts and outside/treasury-auctions.ts already make, one request each;
//     www.fda.gov's advisory committee calendar JSON (one request; the FDA's own page reads it);
//     and on api.nasdaq.com the splits calendar (1 request) and the IPO calendar for the current month plus any of the
//     last six months not yet read (a closed month is read once, ever).
//   per stock, at most 2 requests a day on api.nasdaq.com: the earnings date (again after 24 hours when the date is
//     within 14 days, else after 72 hours) and the dividend history (again after 7 days). Order: the board's named
//     stocks, the explosive board's rows, the Under $10 lists, then every other listed stock, oldest read first.
//   Finnhub (only when FINNHUB_API_KEY is set): one calendar read per stock whose Nasdaq date is within 30 days, at
//     most once a day, so the two vendors' dates can be compared ("confirmed" when they agree).
// ONE READER FOR api.nasdaq.com AT A TIME, GENTLY. One request, then a 1-second pause, one stock at a time, as
// analyst-insider.server.ts does. A 403, 418, 429 or 451, or a web page where JSON was asked for, is a refusal: the
// pass stops at once, the refusal is written to kv "catalysts-refusal" AND to the api.nasdaq.com entry of kv
// "cheap-growth-refusal" (the record every Nasdaq reader on this site honours), and no Nasdaq read happens again until
// a person clears both. A refusal already in either record (or in "analyst-insider-refusal") stops this step's Nasdaq
// reads too. A refusal by another host pauses that host for the day. No retry, no other client or host.
//
// Stored: kv "catalysts:<SYMBOL>" (CompanyRecord), kv "catalysts-macro" (the day's agency rows, splits, IPOs),
// kv "catalysts-next" (one row for every list page: each read stock's company events in the next 45 days, compact,
// and the list of stocks read at all, so a page can tell "nothing scheduled" from "not read yet").
import type { Sql } from "./db.ts";
import {
  parseNasdaqDividends,
  parseNasdaqIpos,
  parseNasdaqSplits,
  parseFdaAdcomm,
  catalystsFor,
  type FdaMeeting,
  sectorTag,
  WINDOW_DAYS,
  type Catalyst,
  type CompanyRecord,
  type CalendarRow,
  NEXT_DAYS,
  parseNasdaqEarningsCalendar,
  type DividendRead,
  type EarningsRead,
  type StoredRelease,
  blsFromFred,
  emptyRecord,
  liteOf,
  type Lite,
} from "./catalysts.ts";
export type { Lite } from "./catalysts.ts";
import { parseEarningsDate } from "./outside/earnings-calendar.ts";
import type { SizeRow } from "./catalyst-size.ts";
import type { SectorTag } from "./catalysts.ts";
import { noteReported, reportIsOut, type ReportedMap } from "./financials-fresh.ts";
import { REPORTED_KEY } from "./financials-fresh.server.ts";
import { parseCensusCalendar } from "./outside/release-calendar.ts";
import { releasePage } from "./src21/bea-fred.ts";
import { parseAuctions } from "./outside/treasury-auctions.ts";
import { parseCalendar as parseFinnhubCalendar } from "./outside/finnhub-earnings.ts";
import { addDays, newYorkNow } from "./nyse-calendar.ts";
import { AV_HORIZON_DAYS } from "./catalysts6/calendar6.ts";

export const NASDAQ_HOST = "api.nasdaq.com";
export const REFUSAL_KEY = "catalysts-refusal";
export const SHARED_REFUSAL_KEY = "cheap-growth-refusal";
const OTHER_NASDAQ_REFUSALS = ["analyst-insider-refusal"];
export const MACRO_KEY = "catalysts-macro";
export const NEXT_KEY = "catalysts-next";
export const RECORD_PREFIX = "catalysts:";
export const FDA_ADCOMM_URL = "https://www.fda.gov/datatables-json/advisory-committee-calendar-json";
const SIZE_KEY = "catalyst-size";

const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)", Accept: "application/json" };
const API = "https://api.nasdaq.com/api";
export const GAP_MS = 1000;
export const BUDGET_MS = 20_000;
const REQUEST_MS = 8000;
const MACRO_EVERY_MS = 20 * 3600_000;
const EARNINGS_NEAR_MS = 24 * 3600_000;
const EARNINGS_FAR_MS = 72 * 3600_000;
const DIVIDENDS_MS = 7 * 86400_000;
/** The stock page may read one stale stock itself, at most this often per stock. */
export const PAGE_STALE_MS = 24 * 3600_000;
const REFUSAL_STATUS = new Set([403, 418, 429, 451]);
const SYMBOL = /^[A-Z]{1,5}(\.[A-Z])?$/;
const FUNDS = new Set(["SPY", "QQQ", "IWM", "DIA", "VOO", "VTI", "TLT", "GLD", "SLV", "XLF", "XLE", "XLK", "SMH", "ARKK", "HYG", "EEM", "EFA", "UUP", "USO", "UNG"]);

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
type RefusalRecord = { host: string; status: number; at: string };
export type MacroStore = {
  at: string;
  releases: StoredRelease[];
  splits: Record<string, { date: string; ratio: string }>;
  ipos: Record<string, string>;
  ipoMonths: Record<string, string>;
  /** FDA advisory committee meetings from today on (www.fda.gov); absent on older stores. */
  fda?: FdaMeeting[];
  /** Hosts that refused today: host -> day. */
  paused: Record<string, string>;
  notes: string[];
};
export type NextStore = {
  at: string;
  day: string;
  recs: Record<string, Lite>;
  /** Stocks whose earnings date for the window is known: a stored read of their own, or (once the calendar is read
   * through WINDOW_DAYS) every covered stock, since one missing from the calendar has no report expected. */
  read: string[];
  refused: boolean;
  /** The last day the whole-market calendar is read through (all weekdays from the store's day), or null. */
  calendarThrough?: string | null;
  /** Covered stocks named on the calendar from today on, and those with a per-stock read. */
  calendarHits?: number;
  ownReads?: number;
};

class Refused extends Error {
  readonly host: string;
  readonly status: number;
  constructor(host: string, status: number) {
    super(`${host} refused (${status})`);
    this.host = host;
    this.status = status;
  }
}

const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** The refusal in force for api.nasdaq.com from any Nasdaq reader's record, or null. */
export async function nasdaqRefusal(sql: Sql): Promise<RefusalRecord | null> {
  const own = await kvGet<RefusalRecord>(sql, REFUSAL_KEY);
  if (own?.host === NASDAQ_HOST) return own;
  for (const k of OTHER_NASDAQ_REFUSALS) {
    const r = await kvGet<RefusalRecord>(sql, k);
    if (r?.host === NASDAQ_HOST) return r;
  }
  const shared = (await kvGet<Record<string, { status: number; at: string }>>(sql, SHARED_REFUSAL_KEY)) ?? {};
  const s = shared[NASDAQ_HOST];
  return s ? { host: NASDAQ_HOST, status: s.status, at: s.at } : null;
}

async function noteNasdaqRefusal(sql: Sql, status: number, now: Date): Promise<void> {
  const at = now.toISOString();
  await kvSet(sql, REFUSAL_KEY, { host: NASDAQ_HOST, status, at });
  const shared = (await kvGet<Record<string, { status: number; at: string }>>(sql, SHARED_REFUSAL_KEY)) ?? {};
  if (!shared[NASDAQ_HOST]) await kvSet(sql, SHARED_REFUSAL_KEY, { ...shared, [NASDAQ_HOST]: { status, at } });
}

/** One GET. A refusal status or a web page where `want` was asked for throws Refused; any other failure returns null. */
async function get(url: string, f: Fetcher, want: "json" | "html", headers: Record<string, string> = HEADERS): Promise<string | null> {
  const host = new URL(url).host;
  let res: Response;
  try {
    res = await f(url, { headers, signal: AbortSignal.timeout(REQUEST_MS) });
  } catch {
    return null;
  }
  const type = res.headers.get("content-type") ?? "";
  if (REFUSAL_STATUS.has(res.status) || (want === "json" && /text\/html/i.test(type))) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(host, res.status);
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  let text: string;
  try {
    text = await res.text();
  } catch {
    return null;
  }
  if (want === "json" && /^\s*<(!doctype|html)/i.test(text)) throw new Refused(host, res.status);
  return text;
}
const json = (t: string | null): unknown => {
  if (t == null) return null;
  try {
    return JSON.parse(t) as unknown;
  } catch {
    return null;
  }
};

// ------------------------------------------------------------------ lists

let listedMemo: Promise<{ order: string[]; sectors: Map<string, { sec: string; ind: string }> }> | null = null;
/** Every stock the site lists ($1 billion list first, then the $100 million list), with sector and industry. */
export function listedStocks(): Promise<{ order: string[]; sectors: Map<string, { sec: string; ind: string }> }> {
  listedMemo ??= Promise.all([import("./universe-data.ts"), import("./cheap-universe-data.ts")]).then(([u, c]) => {
    const sectors = new Map<string, { sec: string; ind: string }>();
    const order: string[] = [];
    for (const m of [...u.universe.markets, ...c.cheapUniverse.markets]) {
      const s = m.s.toUpperCase();
      if (sectors.has(s)) continue;
      sectors.set(s, { sec: m.sec, ind: m.ind });
      order.push(s);
    }
    return { order, sectors };
  });
  return listedMemo;
}

/** Symbols the site's own stores name today, most important first: board, explosive board, Under $10 flags. */
export async function namedToday(sql: Sql): Promise<string[]> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in ('board-today', 'explosive-board', 'sentiment-today')`;
  const by = new Map(rows.map((r) => [r.key, asJson<Record<string, unknown>>(r.value)]));
  const out: string[] = [];
  const board = by.get("board-today") as { signals?: Array<{ firings?: Array<{ symbol?: string }> }> } | undefined;
  for (const s of board?.signals ?? []) for (const f of s.firings ?? []) if (typeof f.symbol === "string") out.push(f.symbol.toUpperCase());
  const ex = by.get("explosive-board") as { rows?: Array<{ s?: string }> } | undefined;
  for (const r of ex?.rows ?? []) if (typeof r.s === "string") out.push(r.s.toUpperCase());
  const st = by.get("sentiment-today") as { bullish?: Array<{ symbol?: string } | string>; bearish?: Array<{ symbol?: string } | string> } | undefined;
  for (const r of [...(st?.bullish ?? []), ...(st?.bearish ?? [])]) {
    const s = typeof r === "string" ? r : r?.symbol;
    if (typeof s === "string") out.push(s.toUpperCase());
  }
  return [...new Set(out)].filter((s) => SYMBOL.test(s) && !FUNDS.has(s));
}

// ------------------------------------------------------------------ records

function earningsDue(rec: CompanyRecord, now: number): boolean {
  if (!rec.earningsAt) return true;
  const age = now - Date.parse(rec.earningsAt);
  const near = rec.earnings?.date && Date.parse(`${rec.earnings.date}T00:00:00Z`) - now < 14 * 86400_000;
  return age >= (near ? EARNINGS_NEAR_MS : EARNINGS_FAR_MS);
}
const dividendsDue = (rec: CompanyRecord, now: number) => !rec.dividendsAt || now - Date.parse(rec.dividendsAt) >= DIVIDENDS_MS;

/** Reads one stock's due parts from Nasdaq (and Finnhub when keyed). Throws Refused. */
async function readStock(rec: CompanyRecord, f: Fetcher, now: number, gapMs: number, finnhubKey: string | null): Promise<{ rec: CompanyRecord; reads: number }> {
  let reads = 0;
  const out: CompanyRecord = { ...rec };
  const at = new Date(now).toISOString();
  if (earningsDue(rec, now)) {
    // A report already out is kept before the source's next date replaces it (financials-fresh.ts reads it).
    // Out by the New York clock and the report's timing (formulas1; the UTC date ran ahead in US evenings).
    if (rec.earnings?.date && reportIsOut(rec.earnings.date, rec.earnings.timing, now) && (!rec.lastReported || rec.lastReported.date < rec.earnings.date)) out.lastReported = { date: rec.earnings.date, fq: rec.earnings.fiscalQuarter ?? null };
    const parsed = parseEarningsDate(json(await get(`${API}/analyst/${encodeURIComponent(rec.symbol)}/earnings-date`, f, "json")), rec.symbol);
    reads++;
    if (parsed) {
      const e: EarningsRead = {
        date: parsed.date,
        timing: parsed.timing === "before the market opens" ? "before the open" : parsed.timing === "after the market closes" ? "after the close" : null,
        fiscalQuarter: parsed.fiscalQuarter,
        consensus: parsed.consensus,
        confirmed: false,
        sources: ["Nasdaq (Zacks)"],
      };
      if (finnhubKey && e.date && Date.parse(`${e.date}T00:00:00Z`) - now <= WINDOW_DAYS * 86400_000) {
        const day = new Date(now).toISOString().slice(0, 10);
        const t = await get(`https://finnhub.io/api/v1/calendar/earnings?symbol=${encodeURIComponent(rec.symbol)}&from=${day}&to=${addDays(day, 45)}`, f, "json", { "X-Finnhub-Token": finnhubKey, Accept: "application/json", "User-Agent": "PulseDesk/1.0" }).catch(() => null);
        const rows = parseFinnhubCalendar(json(t), rec.symbol);
        if (rows.some((r) => r.date === e.date)) {
          e.confirmed = true;
          e.sources.push("Finnhub");
        }
      }
      out.earnings = e;
    }
    out.earningsAt = at;
    await sleep(gapMs);
  }
  if (dividendsDue(rec, now)) {
    const d: DividendRead | null = parseNasdaqDividends(json(await get(`${API}/quote/${encodeURIComponent(rec.symbol)}/dividends?assetclass=stocks`, f, "json")));
    reads++;
    if (d) out.dividends = d;
    out.dividendsAt = at;
    await sleep(gapMs);
  }
  return { rec: out, reads };
}

// ------------------------------------------------------------------ the day's market-wide reads

async function readMacro(sql: Sql, f: Fetcher, now: number, nasdaqOk: boolean, gapMs: number): Promise<{ macro: MacroStore; refused: Refused | null }> {
  const old = await kvGet<MacroStore>(sql, MACRO_KEY);
  const today = newYorkNow(now).day;
  if (old && now - Date.parse(old.at) < MACRO_EVERY_MS) return { macro: old, refused: null };
  const macro: MacroStore = { at: new Date(now).toISOString(), releases: [], splits: old?.splits ?? {}, ipos: old?.ipos ?? {}, ipoMonths: old?.ipoMonths ?? {}, fda: (old?.fda ?? []).filter((m) => m.date >= today), paused: Object.fromEntries(Object.entries(old?.paused ?? {}).filter(([, d]) => d === today)), notes: [] };
  const paused = (host: string) => macro.paused[host] === today;
  const tryHost = async (url: string, want: "json" | "html"): Promise<string | null> => {
    const host = new URL(url).host;
    if (paused(host)) return null;
    try {
      return await get(url, f, want, { "User-Agent": "PulseDesk/1.0", Accept: want === "json" ? "application/json" : "text/html" });
    } catch (e) {
      if (e instanceof Refused) {
        macro.paused[host] = today;
        macro.notes.push(`${host} answered ${e.status}; paused for the day`);
      }
      return null;
    }
  };
  // BEA: GDP and personal income and outlays (PCE), from FRED's kept copy of the dates (src21, 2026-12-28: no request here).
  const { keptBeaMoments } = await import("./src21/feeds.server.ts");
  const bea = Object.entries((await keptBeaMoments({ sql: sql as never, now })) ?? {});
  // BEA lists several releases under each name ("Gross Domestic Product", "GDP by Industry", "GDP by State" all name
  // Gross Domestic Product) on the same morning; the calendar shows one GDP line per moment (bug sweep 2026-12-07).
  const beaSeen = new Set<string>();
  for (const [name, list] of bea) {
    const kind = /Gross Domestic Product/i.test(name) ? "gdp" : /Personal Income and Outlays/i.test(name) ? "pce" : null;
    if (!kind) continue;
    for (const at of list) if (at >= macro.at && at <= new Date(now + 60 * 86400_000).toISOString() && !beaSeen.has(`${kind}|${at}`) && beaSeen.add(`${kind}|${at}`)) macro.releases.push({ kind, title: kind === "gdp" ? "GDP (Bureau of Economic Analysis)" : "Personal income and outlays, with PCE inflation", at, source: "FRED (BEA release dates)", url: releasePage(name) });
  }
  // Census: retail sales, durable goods, housing.
  const census = await tryHost("https://www.census.gov/economic-indicators/calendar-listview.html", "html");
  for (const r of census ? parseCensusCalendar(census) : []) {
    if (!/retail|durable|housing|new residential|construction|trade/i.test(r.name)) continue;
    if (r.at >= macro.at && r.at <= new Date(now + 60 * 86400_000).toISOString()) macro.releases.push({ kind: "census", title: `${r.name} for ${r.period}`, at: r.at, source: "US Census Bureau economic indicator calendar", url: "https://www.census.gov/economic-indicators/calendar-listview.html" });
  }
  // FDA advisory committee meetings (the calendar page's own JSON). A failed read keeps yesterday's list.
  const fdaText = await tryHost(FDA_ADCOMM_URL, "json");
  if (fdaText != null) {
    const meetings = parseFdaAdcomm(json(fdaText), today);
    if (Array.isArray(json(fdaText))) macro.fda = meetings;
  }
  // Treasury: announced auctions still to come (notes and bonds; bills are weekly and left out).
  const { AUCTIONS_URL } = await import("./outside/treasury-auctions.ts");
  const auctions = parseAuctions(json(await tryHost(AUCTIONS_URL, "json"))) ?? [];
  for (const a of auctions) {
    if (a.hasResult || a.kind === "bill" || a.auctionDate < today) continue;
    const [h, m, ap] = (a.closes ?? "01:00 PM").match(/(\d+):(\d+)\s*(AM|PM)/i)?.slice(1) ?? ["1", "00", "PM"];
    const hour = (Number(h) % 12) + (/pm/i.test(ap) ? 12 : 0);
    const { easternToUtc } = await import("./outside/release-calendar.ts");
    macro.releases.push({ kind: "auction", title: `${a.term} Treasury ${a.kind} auction${a.reopening ? " (reopening)" : ""}`, at: new Date(easternToUtc(a.auctionDate, hour, Number(m))).toISOString(), source: "US Treasury (fiscaldata.treasury.gov)", url: "https://fiscaldata.treasury.gov/datasets/treasury-securities-auctions-data/" });
  }
  // pipeline12: CPI, jobs and PPI dates past the hand table, from the FRED copy the site already keeps (no request here).
  const fred = await kvGet<{ data?: { dates?: Partial<Record<string, string[]>> } | null }>(sql, "feed:bls-dates-fred").catch(() => null);
  for (const r of blsFromFred(fred?.data?.dates)) if (r.at >= macro.at) macro.releases.push(r);
  let refused: Refused | null = null;
  if (nasdaqOk) {
    try {
      const splits = parseNasdaqSplits(json(await get(`${API}/calendar/splits`, f, "json")));
      macro.splits = Object.fromEntries(splits);
      await sleep(gapMs);
      const ym = today.slice(0, 7);
      const months = Array.from({ length: 7 }, (_, k) => {
        const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 - k, 1));
        return d.toISOString().slice(0, 7);
      });
      for (const mo of months) {
        if (mo !== ym && macro.ipoMonths[mo]) continue;
        const ipos = parseNasdaqIpos(json(await get(`${API}/ipo/calendar?date=${mo}`, f, "json")));
        for (const [s, d] of ipos) macro.ipos[s] = d;
        macro.ipoMonths[mo] = macro.at;
        await sleep(gapMs);
      }
      // Lock-ups older than a year are of no use.
      const cut = addDays(today, -365);
      for (const [s, d] of Object.entries(macro.ipos)) if (d < cut) delete macro.ipos[s];
    } catch (e) {
      if (e instanceof Refused) refused = e;
      else throw e;
    }
  }
  macro.releases.sort((a, b) => a.at.localeCompare(b.at));
  await kvSet(sql, MACRO_KEY, macro);
  return { macro, refused };
}

// ------------------------------------------------------------------ the whole-market earnings calendar
//
// Added 2026-12-07 (every-asset brief addendum: "74 of 3948 stocks have a stored read"). Reading one stock at a time
// (2 requests a stock, 1 s apart, 20 s a pass) reaches about nine stocks a pass, so most stocks never had a date.
// Nasdaq's own earnings calendar (api.nasdaq.com/api/calendar/earnings?date=YYYY-MM-DD, the same host and vendor,
// Zacks, as the per-stock read) lists every company expected to report on a day in ONE request. The step reads each
// weekday from today through NEXT_DAYS (45) days ahead, nearest first: a day within 14 days again after 20 hours, a
// later day after 72 hours, a failed read after 6 hours. About 32 requests fill it from empty (two passes), then
// about 17 a day. Same rules as every Nasdaq read here: one request, a 1-second pause, a refusal stops everything.
// Weekends and holidays are not read (companies almost never report then): a report dated on one is missed.
//
// Coverage: once every weekday through WINDOW_DAYS (30) has a fresh read, a stock missing from the calendar has no
// report expected in that window, so every listed stock counts as covered for the 30-day chip. A stock on the
// calendar gets that date in its own record (sources "Nasdaq earnings calendar (Zacks)"), so its per-stock earnings
// read waits; its dividends are still read per stock.

export const CALENDAR_KEY = "catalysts-calendar";
const CAL_NEAR_DAYS = 14;
const CAL_NEAR_MS = 20 * 3600_000;
const CAL_FAR_MS = 72 * 3600_000;
const CAL_FAIL_MS = 6 * 3600_000;
export const CALENDAR_SOURCE = "Nasdaq earnings calendar (Zacks)";
/**
 * The replacement route (feeds round 4, 2026-12-08): api.nasdaq.com refused this site and is not asked again, so the
 * whole-market calendar comes from Alpha Vantage's EARNINGS_CALENDAR (owner's key, ONE request for three months, at
 * most once every 20 hours: outside/alpha-vantage.ts). It carries the expected day, the fiscal quarter end and the
 * EPS estimate; before/after the bell only where the answer says. Dividends, splits and IPO dates were Nasdaq's and
 * have no replacement here (splits: price-adjustments.ts reads them from the price history).
 */
export const CALENDAR_SOURCE_AV = "Alpha Vantage earnings calendar";
const CALENDAR_SOURCES: readonly string[] = [CALENDAR_SOURCE, CALENDAR_SOURCE_AV];
const fromCalendar = (sources: readonly string[] | undefined) => !!sources?.some((x) => CALENDAR_SOURCES.includes(x));
const AV_EVERY_MS = 20 * 3600_000;
/**
 * Unlock round (2026-12-09): a calendar read that failed is remembered here with its plain reason and asked again only
 * after CAL_FAIL_MS. Before, nothing was remembered, so every collector run on a new server instance asked again: up to
 * three requests an hour against an allowance of 25 a day.
 */
export const AV_TRY_KEY = "catalysts-calendar-av-try";
/** Days of Alpha Vantage's calendar kept (its "3month" horizon): catalysts6/calendar6.ts. */
export { AV_HORIZON_DAYS };
/**
 * audit13: days of Alpha Vantage's 6-month calendar kept in the store. A quarter is 91 days and a report can come a
 * few weeks later than the last one did; 120 covers the next report of a company that has just reported.
 */
export const EARNINGS_STORE_DAYS = 120;
export type AvCalendarRow = { symbol: string; reportDate: string; fiscalDateEnding: string | null; estimate: number | null; currency: string; timing: "b" | "a" | "-" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Alpha Vantage's calendar as the day-keyed store: every weekday in the window gets a parsed read (an empty one too). */
export function calendarFromAlphaVantage(rows: readonly AvCalendarRow[], today: string, nowIso: string): CalendarStore {
  const days: CalendarStore["days"] = {};
  // EARNINGS_STORE_DAYS of it are kept (audit13: 120, was the 3-month 92), so each company's record and its ticker
  // header carry the next report a whole quarter ahead; the Catalysts tab still shows 90 days (its own `until`), the
  // list pages still read 45 days (liteOf) and calendarThrough still walks 45.
  for (const d of calendarDays(today, EARNINGS_STORE_DAYS)) days[d] = { at: nowIso, ok: true, rows: [] };
  for (const r of rows) {
    const day = days[r.reportDate];
    // Dollar reporters only (the estimate is shown as dollars a share); a weekend or holiday date is outside the store.
    if (!day || r.currency !== "USD") continue;
    const sym = r.symbol.trim().toUpperCase().replace(/[/\- ]/g, ".");
    if (!/^[A-Z]{1,6}(\.[A-Z]{1,2})?$/.test(sym) || day.rows.some((x) => x[0] === sym)) continue;
    const m = r.fiscalDateEnding?.match(/^(\d{4})-(\d{2})-\d{2}$/);
    day.rows.push([sym, r.timing, m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : null, r.estimate]);
  }
  return { days, source: CALENDAR_SOURCE_AV, readAt: nowIso };
}
/**
 * learn7 (migration 0346): the calendar's EPS estimates as point-in-time rows, one per company and fiscal quarter, in
 * the same symbol form the calendar store uses. US-dollar rows with a finite estimate and real days only; the first
 * row of a company and quarter wins (the calendar lists each once).
 */
export function estimateRows(rows: readonly AvCalendarRow[]): Array<{ symbol: string; fiscal_end: string; report_date: string; estimate: number }> {
  const out = new Map<string, { symbol: string; fiscal_end: string; report_date: string; estimate: number }>();
  for (const r of rows) {
    if (r.currency !== "USD" || typeof r.estimate !== "number" || !Number.isFinite(r.estimate)) continue;
    if (!r.fiscalDateEnding || !/^\d{4}-\d{2}-\d{2}$/.test(r.fiscalDateEnding) || !/^\d{4}-\d{2}-\d{2}$/.test(r.reportDate)) continue;
    const sym = r.symbol.trim().toUpperCase().replace(/[/\- ]/g, ".");
    if (!/^[A-Z]{1,6}(\.[A-Z]{1,2})?$/.test(sym)) continue;
    const k = `${sym}|${r.fiscalDateEnding}`;
    if (!out.has(k)) out.set(k, { symbol: sym, fiscal_end: r.fiscalDateEnding, report_date: r.reportDate, estimate: r.estimate });
  }
  return [...out.values()];
}

/** Writes each estimate that is new or differs from the last one kept for its company and quarter. Returns rows written. */
export async function keepEstimates(sql: Sql, rows: readonly AvCalendarRow[], now: number): Promise<number> {
  const list = estimateRows(rows);
  if (!list.length) return 0;
  const got = await sql.query(
    `insert into eps_estimates (symbol, fiscal_end, seen_at, report_date, estimate)
     select x.symbol, x.fiscal_end, $2::timestamptz, x.report_date, x.estimate
     from jsonb_to_recordset($1::jsonb) as x(symbol text, fiscal_end date, report_date date, estimate float8)
     where not exists (
       select 1 from (select e.estimate from eps_estimates e where e.symbol = x.symbol and e.fiscal_end = x.fiscal_end order by e.seen_at desc limit 1) last
       where last.estimate = x.estimate)
     on conflict do nothing returning symbol`,
    [JSON.stringify(list), new Date(now).toISOString()],
  );
  return (got as unknown[]).length;
}

export type CalendarStore = {
  /** Which calendar filled the store (absent: Nasdaq's, the only one before 2026-12-08), and when it was last read whole. */
  source?: string;
  readAt?: string;
  /** Per weekday read: when, whether the answer parsed, and the rows (CalendarRow tuples). */
  days: Record<string, { at: string; ok: boolean; rows: CalendarRow[] }>;
};

/** The weekdays the calendar covers from `today`: today through NEXT_DAYS ahead. */
export function calendarDays(today: string, days: number = NEXT_DAYS): string[] {
  const out: string[] = [];
  const end = addDays(today, days);
  for (let d = today; d <= end; d = addDays(d, 1)) {
    const w = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (w !== 0 && w !== 6) out.push(d);
  }
  return out;
}

/** Whether a calendar day needs (re)reading at `now`. */
export function calendarDayDue(store: CalendarStore, day: string, today: string, now: number): boolean {
  const e = store.days[day];
  if (!e) return true;
  const age = now - Date.parse(e.at);
  if (!e.ok) return age >= CAL_FAIL_MS;
  return age >= (day <= addDays(today, CAL_NEAR_DAYS) ? CAL_NEAR_MS : CAL_FAR_MS);
}

/** The last day through which every weekday from today has a parsed read no older than 72 hours, or null. */
export function calendarThrough(store: CalendarStore, today: string, now: number): string | null {
  let through: string | null = null;
  for (const d of calendarDays(today)) {
    const e = store.days[d];
    if (!e?.ok || now - Date.parse(e.at) > CAL_FAR_MS) break;
    through = d;
  }
  return through;
}

/** Each symbol's first calendar day from today on, with its row. */
export function calendarHits(store: CalendarStore, today: string): Map<string, { date: string; row: CalendarRow }> {
  const out = new Map<string, { date: string; row: CalendarRow }>();
  for (const d of Object.keys(store.days).sort()) {
    if (d < today || !store.days[d].ok) continue;
    for (const row of store.days[d].rows) if (!out.has(row[0])) out.set(row[0], { date: d, row });
  }
  return out;
}

/** A stock's record with the calendar's date applied (the last report kept as per-stock reads keep it), or null when nothing changes. */
export function applyCalendarHit(rec: CompanyRecord, hit: { date: string; row: CalendarRow }, now: number, today: string, source: string = CALENDAR_SOURCE): CompanyRecord | null {
  const [, t, fq, consensus] = hit.row;
  const timing = t === "b" ? "before the open" : t === "a" ? "after the close" : null;
  const e = rec.earnings;
  const same = e?.date === hit.date && e.timing === timing && e.fiscalQuarter === fq && e.consensus === consensus && !!e?.sources.includes(source);
  const fresh = rec.earningsAt != null && now - Date.parse(rec.earningsAt) < CAL_NEAR_MS;
  if (same && fresh) return null;
  const out: CompanyRecord = { ...rec, earningsAt: new Date(now).toISOString() };
  if (e?.date && e.date < hit.date && e.date <= today && (!rec.lastReported || rec.lastReported.date < e.date)) out.lastReported = { date: e.date, fq: e.fiscalQuarter ?? null };
  // Finnhub's agreement is kept only while the day is unchanged.
  const confirmed = e?.date === hit.date && !!e?.confirmed;
  const sources = [source, ...(confirmed ? (e?.sources ?? []).filter((s) => s === "Finnhub") : [])];
  out.earnings = { date: hit.date, timing, fiscalQuarter: fq, consensus, confirmed, sources };
  return out;
}

async function readCalendar(sql: Sql, f: Fetcher, now: number, today: string, gapMs: number, deadline: number): Promise<{ store: CalendarStore; read: number; refused: Refused | null }> {
  const old = (await kvGet<CalendarStore>(sql, CALENDAR_KEY)) ?? { days: {} };
  const store: CalendarStore = { days: Object.fromEntries(Object.entries(old.days ?? {}).filter(([d]) => d >= today)) };
  let read = 0;
  let refused: Refused | null = null;
  for (const d of calendarDays(today)) {
    if (Date.now() > deadline) break;
    if (!calendarDayDue(store, d, today, now)) continue;
    try {
      const rows = parseNasdaqEarningsCalendar(json(await get(`${API}/calendar/earnings?date=${d}`, f, "json")));
      read++;
      store.days[d] = rows ? { at: new Date(now).toISOString(), ok: true, rows } : { at: new Date(now).toISOString(), ok: false, rows: store.days[d]?.rows ?? [] };
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      refused = e;
      break;
    }
    await sleep(gapMs);
  }
  await kvSet(sql, CALENDAR_KEY, store);
  return { store, read, refused };
}

/** Several kv rows in one statement. */
async function kvSetMany(sql: Sql, rows: Array<{ key: string; value: unknown }>): Promise<void> {
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    await sql`insert into kv (key, value, at) select x.key, x.value, now() from jsonb_to_recordset(${JSON.stringify(part)}::jsonb) as x(key text, value jsonb) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  }
}

let boardMemo: Promise<string[]> | null = null;
/** The board's US common stocks and ADRs (every-stock-data.ts) in the site's spelling, for coverage. */
export function boardStocks(): Promise<string[]> {
  boardMemo ??= import("./every-stock-data.ts").then((m) => m.EVERY_US_LISTING.filter((r) => r[3] === "s" || r[3] === "a").map((r) => r[0].replace(/-/g, ".")));
  return boardMemo;
}

/** Every stock the catalysts step covers: the listed stocks, then board stocks outside those lists. */
export async function coverageList(): Promise<string[]> {
  const [{ order }, board] = await Promise.all([listedStocks(), boardStocks()]);
  return [...new Set([...order, ...board])];
}

// ------------------------------------------------------------------ the collector step

export type CollectOptions = { budgetMs?: number; fetch?: Fetcher; now?: number; gapMs?: number; listed?: string[]; finnhubKey?: string | null; /** Alpha Vantage's whole-market calendar (tests hand in a fake). */ avCalendar?: (now: number) => Promise<AvCalendarRow[] | null> };

export async function collectCatalysts(sql: Sql, opts: CollectOptions = {}): Promise<string> {
  const started = Date.now();
  const now = opts.now ?? started;
  const budget = opts.budgetMs ?? BUDGET_MS;
  const f: Fetcher = opts.fetch ?? ((u, i) => fetch(u, i));
  const gap = opts.gapMs ?? GAP_MS;
  const finnhubKey = opts.finnhubKey !== undefined ? opts.finnhubKey : (process.env.FINNHUB_API_KEY ?? null);
  const today = newYorkNow(now).day;
  let refusal = await nasdaqRefusal(sql);
  const { macro, refused: macroRefused } = await readMacro(sql, f, now, !refusal, gap);
  if (macroRefused) {
    await noteNasdaqRefusal(sql, macroRefused.status, new Date(now));
    refusal = { host: NASDAQ_HOST, status: macroRefused.status, at: new Date(now).toISOString() };
  }
  const listed = opts.listed ?? (await coverageList());
  const named = await namedToday(sql);
  const order = [...new Set([...named, ...listed])].filter((s) => SYMBOL.test(s) && !FUNDS.has(s));
  const stored = new Map<string, CompanyRecord>();
  for (let i = 0; i < order.length; i += 1000) {
    const keys = order.slice(i, i + 1000).map((s) => `${RECORD_PREFIX}${s}`);
    const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
    for (const r of rows) stored.set(r.key.slice(RECORD_PREFIX.length), asJson<CompanyRecord>(r.value));
  }
  // Named stocks keep their place; the rest go never-read first, then oldest read first.
  const namedSet = new Set(named);
  const age = (s: string) => stored.get(s)?.earningsAt ?? "";
  const rest = order.filter((s) => !namedSet.has(s)).sort((a, b) => age(a).localeCompare(age(b)));
  const queue = [...named.filter((s) => order.includes(s)), ...rest];
  let readStocks = 0;
  let reads = 0;
  let stopNote = "";
  const changed: string[] = [];
  // The whole-market calendar first: one request covers every company reporting that day.
  let cal: CalendarStore = (await kvGet<CalendarStore>(sql, CALENDAR_KEY)) ?? { days: {} };
  let calReads = 0;
  if (!refusal) {
    const r = await readCalendar(sql, f, now, today, gap, started + budget - 2 * REQUEST_MS);
    cal = r.store;
    calReads = r.read;
    if (r.refused) {
      await noteNasdaqRefusal(sql, r.refused.status, new Date(now));
      stopNote = `; ${NASDAQ_HOST} refused (${r.refused.status}), so its reads are stopped until someone clears kv ${REFUSAL_KEY} and ${SHARED_REFUSAL_KEY}`;
      refusal = { host: NASDAQ_HOST, status: r.refused.status, at: new Date(now).toISOString() };
    }
  }
  // Nasdaq on hold (it is on the refused list): the whole-market calendar from Alpha Vantage, one request, at most
  // once every 20 hours (the stamp is in the store, so a new server instance does not ask again).
  let avNote = "";
  if (refusal) {
    const lastAv = cal.source === CALENDAR_SOURCE_AV && cal.readAt ? Date.parse(cal.readAt) : NaN;
    const lastTry = (await kvGet<{ at: string; why: string }>(sql, AV_TRY_KEY)) ?? null;
    const triedAgo = lastTry ? now - Date.parse(lastTry.at) : NaN;
    if (now - lastAv < AV_EVERY_MS) {
      /* the kept calendar is fresh */
    } else if (triedAgo >= 0 && triedAgo < CAL_FAIL_MS) {
      avNote = `; Alpha Vantage's earnings calendar was not read ${Math.round(triedAgo / 60_000)} min ago (${lastTry!.why}); asked again ${Math.max(1, Math.round((CAL_FAIL_MS - triedAgo) / 3600_000))} h from now`;
    } else {
      let why: string | null = null;
      let rows: AvCalendarRow[] | null = null;
      if (opts.avCalendar) rows = await opts.avCalendar(now).catch(() => null);
      else {
        const r = await (await import("./outside/alpha-vantage.ts")).earningsCalendarRead(now).catch(() => ({ rows: null, why: "the read failed" }));
        rows = r.rows;
        why = r.why;
      }
      if (rows && rows.length) {
        cal = calendarFromAlphaVantage(rows, today, new Date(now).toISOString());
        await kvSet(sql, CALENDAR_KEY, cal);
        calReads = 1;
        // learn7: the estimates kept point in time (no extra request); a failed write never stops the step.
        const kept = await keepEstimates(sql, rows, now).catch(() => null);
        avNote = `; earnings calendar from Alpha Vantage (${rows.length} companies); ${kept == null ? "EPS estimates not kept: the write failed" : `${kept} new or revised EPS estimates kept`}`;
      } else {
        why = why ?? "no answer";
        await kvSet(sql, AV_TRY_KEY, { at: new Date(now).toISOString(), why });
        avNote = `; Alpha Vantage's earnings calendar was not read: ${why}; asked again in ${CAL_FAIL_MS / 3600_000} h`;
      }
    }
  }
  const calSource = cal.source ?? CALENDAR_SOURCE;
  const hits = calendarHits(cal, today);
  const calWrites: Array<{ key: string; value: CompanyRecord }> = [];
  for (const s of order) {
    const hit = hits.get(s);
    if (!hit) {
      // A calendar date the calendar no longer shows (moved, or dropped) is cleared, so the stock's own read is due.
      const rec = stored.get(s);
      const d = rec?.earnings?.date;
      const day = d ? cal.days[d] : undefined;
      if (fromCalendar(rec?.earnings?.sources) && d && d >= today && day?.ok && rec.earningsAt && day.at > rec.earningsAt) {
        const cleared: CompanyRecord = { ...rec, earnings: null, earningsAt: null };
        stored.set(s, cleared);
        calWrites.push({ key: `${RECORD_PREFIX}${s}`, value: cleared });
      }
      continue;
    }
    const next = applyCalendarHit(stored.get(s) ?? emptyRecord(s), hit, now, today, calSource);
    if (!next) continue;
    stored.set(s, next);
    calWrites.push({ key: `${RECORD_PREFIX}${s}`, value: next });
  }
  if (calWrites.length) await kvSetMany(sql, calWrites);
  if (!refusal) {
    for (const s of queue) {
      if (Date.now() - started > budget - 2 * REQUEST_MS) break;
      const rec = stored.get(s) ?? emptyRecord(s);
      if (!earningsDue(rec, now) && !dividendsDue(rec, now)) continue;
      try {
        const r = await readStock(rec, f, now, gap, finnhubKey);
        reads += r.reads;
        readStocks++;
        stored.set(s, r.rec);
        await kvSet(sql, `${RECORD_PREFIX}${s}`, r.rec);
        changed.push(s);
      } catch (e) {
        if (!(e instanceof Refused)) throw e;
        await noteNasdaqRefusal(sql, e.status, new Date(now));
        stopNote = `; ${NASDAQ_HOST} refused (${e.status}), so its reads are stopped until someone clears kv ${REFUSAL_KEY} and ${SHARED_REFUSAL_KEY}`;
        refusal = { host: NASDAQ_HOST, status: e.status, at: new Date(now).toISOString() };
        break;
      }
    }
  }
  // The list pages' one row: company events in the next 45 days for every read stock.
  const through = calendarThrough(cal, today, now);
  const calendarCovers = through != null && through >= addDays(today, WINDOW_DAYS);
  const next: NextStore = { at: new Date(now).toISOString(), day: today, recs: {}, read: [], refused: !!refusal, calendarThrough: through, calendarHits: 0, ownReads: 0 };
  for (const s of order) {
    const rec = stored.get(s);
    if (hits.has(s)) next.calendarHits!++;
    if (rec?.earningsAt && !fromCalendar(rec.earnings?.sources)) next.ownReads!++;
    if (rec?.earningsAt || calendarCovers) next.read.push(s);
    if (!rec) continue;
    const withMarket: CompanyRecord = { ...rec, split: rec.split ?? (macro.splits[s] ? macro.splits[s] : null), ipoDate: rec.ipoDate ?? macro.ipos[s] ?? null };
    const l = liteOf(withMarket, today);
    if (l) next.recs[s] = l;
  }
  // Stocks never read still get announced splits and lock-ups from the market-wide calendars.
  for (const [s, sp] of Object.entries(macro.splits)) if (!next.recs[s]) { const l = liteOf({ ...emptyRecord(s), split: sp }, today); if (l) next.recs[s] = l; }
  for (const [s, d] of Object.entries(macro.ipos)) if (!next.recs[s]) { const l = liteOf({ ...emptyRecord(s), ipoDate: d }, today); if (l) next.recs[s] = l; }
  await kvSet(sql, NEXT_KEY, next);
  // Each read stock's last report already out, one compact row for the stale-financials label and health count.
  const reported = ((await kvGet<ReportedMap>(sql, REPORTED_KEY)) ?? {}) as ReportedMap;
  let reportedChanged = false;
  for (const [s, rec] of stored) {
    if (rec.lastReported) reportedChanged = noteReported(reported, s, rec.lastReported.date, rec.lastReported.fq, today) || reportedChanged;
    if (rec.earnings?.date && rec.earnings.date < today) reportedChanged = noteReported(reported, s, rec.earnings.date, rec.earnings.fiscalQuarter, today) || reportedChanged;
  }
  if (reportedChanged) await kvSet(sql, REPORTED_KEY, reported);
  const covered = next.read.length;
  const calNote = `; calendar: ${calReads} ${cal.source === CALENDAR_SOURCE_AV ? "whole read" : "days read"}, through ${through ?? "–"}, ${next.calendarHits} stocks dated${avNote}`;
  const paused = Object.keys(macro.paused).length ? `; paused today: ${Object.keys(macro.paused).join(", ")}` : "";
  if (refusal && !stopNote) return `catalysts: ${NASDAQ_HOST} is on hold after a refusal recorded ${refusal.at.slice(0, 10)}; ${covered} of ${order.length} stocks have a stored read${calNote}; ${macro.releases.length} agency dates${paused}`;
  return `catalysts: read ${readStocks} stocks (${reads} requests)${stopNote}; ${covered} of ${order.length} stocks have a stored read${calNote}; ${macro.releases.length} agency dates${paused}`;
}

// ------------------------------------------------------------------ loaders

export type CatalystIndex = {
  day: string;
  at: string | null;
  recs: Record<string, Lite>;
  read: string[];
  releases: StoredRelease[];
  refused: boolean;
  readCount: number;
  listedCount: number;
  /** The whole-market earnings calendar's read-through day, or null (catalysts-calendar). */
  calendarThrough: string | null;
  /** FDA advisory committee meetings ahead. */
  fda: FdaMeeting[];
  /** Expected size per stock with a report ahead (catalyst-size.server.ts), the session it was built after, and c. */
  sizes: Record<string, SizeRow>;
  sizeDay: string | null;
  sizeAsOf: string | null;
  /** Sector tags of the stocks with a sector date (drug, device, tobacco, energy, farm), for the calendar. */
  tags: Record<string, SectorTag>;
};

/** The list pages' one read (three kv rows). */
export async function loadCatalystIndex(sql: Sql, now = Date.now()): Promise<CatalystIndex> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${NEXT_KEY}, ${MACRO_KEY}, ${SIZE_KEY})`;
  const by = new Map(rows.map((r) => [r.key, r.value]));
  const next = by.has(NEXT_KEY) ? asJson<NextStore>(by.get(NEXT_KEY)) : null;
  const macro = by.has(MACRO_KEY) ? asJson<MacroStore>(by.get(MACRO_KEY)) : null;
  const size = by.has(SIZE_KEY) ? asJson<{ day: string; asOf: string; rows: Record<string, SizeRow> }>(by.get(SIZE_KEY)) : null;
  const { sectors } = await listedStocks();
  const order = await coverageList();
  const day = newYorkNow(now).day;
  const tags: Record<string, SectorTag> = {};
  for (const s of Object.keys(next?.recs ?? {})) {
    const sec = sectors.get(s);
    const tag = sec ? sectorTag(sec.sec, sec.ind) : null;
    if (tag) tags[s] = tag;
  }
  return {
    day,
    at: next?.at ?? null,
    recs: next?.recs ?? {},
    read: next?.read ?? [],
    releases: macro?.releases ?? [],
    refused: next?.refused ?? false,
    readCount: next?.read.length ?? 0,
    calendarThrough: next?.calendarThrough ?? null,
    listedCount: order.length,
    fda: (macro?.fda ?? []).filter((m) => m.date >= day),
    sizes: size?.rows ?? {},
    sizeDay: size?.day ?? null,
    sizeAsOf: size?.asOf ?? null,
    tags,
  };
}

export type StockCatalysts = { symbol: string; day: string; list: Catalyst[]; readAt: string | null; refused: boolean; note: string | null; sector: string | null };

/**
 * One stock's next 30 days, for its page. When the stored read is more than a day old (or missing) and Nasdaq is not
 * on hold, the stock is read once here (at most 2 requests), with the same refusal rule as the collector.
 */
export async function loadStockCatalysts(sql: Sql, symbolIn: string, now = Date.now(), f: Fetcher = (u, i) => fetch(u, i)): Promise<StockCatalysts> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase();
  const day = newYorkNow(now).day;
  const { sectors } = await listedStocks();
  const sec = sectors.get(symbol) ?? null;
  const macro = await kvGet<MacroStore>(sql, MACRO_KEY);
  let rec = SYMBOL.test(symbol) ? await kvGet<CompanyRecord>(sql, `${RECORD_PREFIX}${symbol}`) : null;
  let refused = false;
  let note: string | null = null;
  const stale = !rec?.earningsAt || now - Date.parse(rec.earningsAt) > PAGE_STALE_MS;
  if (SYMBOL.test(symbol) && !FUNDS.has(symbol) && sec && stale) {
    if (await nasdaqRefusal(sql)) {
      refused = true;
      note = "Nasdaq refused this site earlier, so the stored read is shown and nothing new is asked.";
    } else {
      try {
        const r = await readStock(rec ?? emptyRecord(symbol), f, now, 0, process.env.FINNHUB_API_KEY ?? null);
        rec = r.rec;
        await kvSet(sql, `${RECORD_PREFIX}${symbol}`, rec);
      } catch (e) {
        if (!(e instanceof Refused)) throw e;
        await noteNasdaqRefusal(sql, e.status, new Date(now));
        refused = true;
        note = `Nasdaq refused (${e.status}); every Nasdaq read on this site is stopped until someone has checked.`;
      }
    }
  }
  const full: CompanyRecord | null = rec ? { ...rec, split: rec.split ?? macro?.splits[symbol] ?? null, ipoDate: rec.ipoDate ?? macro?.ipos[symbol] ?? null } : macro?.splits[symbol] || macro?.ipos[symbol] ? { ...emptyRecord(symbol), split: macro?.splits[symbol] ?? null, ipoDate: macro?.ipos[symbol] ?? null } : null;
  const size = (await kvGet<{ rows?: Record<string, SizeRow> }>(sql, SIZE_KEY))?.rows?.[symbol] ?? null;
  const list = catalystsFor({ from: day, rec: full, tag: sec ? sectorTag(sec.sec, sec.ind) : null, macro: macro?.releases ?? [], fda: macro?.fda ?? [], size });
  return { symbol, day, list, readAt: rec?.earningsAt ?? null, refused, note, sector: sec ? `${sec.sec}${sec.ind ? ` · ${sec.ind}` : ""}` : null };
}
