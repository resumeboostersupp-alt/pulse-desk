import { politeFetch } from "../polite-fetch.ts";
import { ensureEnvAliases } from "./env-alias.ts";
// Alpha Vantage (free key): the one extra market source worth adding beside Finnhub, Tiingo and the key-less Yahoo
// reads, for two things none of them give:
//  1. A company's WHOLE record of earnings against the forecast. Alpha Vantage's EARNINGS answer lists every quarter
//     back to the mid-1990s with the reported and the estimated earnings per share; Finnhub's free tier and Nasdaq's
//     pages give only the last four. A reader shows the long-run count of beats for questions about a company's
//     next report. Context only, never a chance: a long-run beat rate is a base rate for the company, not a chance
//     for this report, and the question's own bar can differ from Alpha Vantage's estimate.
//  2. For research scripts: the list of US stocks and funds that were DELISTED as of any day since 2010
//     (LISTING_STATUS, state=delisted), the "who died" list that a survivorship-free back-test needs, to feed
//     Tiingo's daily prices (tiingo.ts). Not shown on the site.
//
// Documented requests (https://www.alphavantage.co/documentation/, read 2026-12-02; the documentation's own
// "apikey=demo" examples were opened to see the exact shapes):
//   GET https://www.alphavantage.co/query?function=EARNINGS&symbol=IBM&apikey=…   (JSON)
//     { "symbol": "IBM", "annualEarnings": [ { "fiscalDateEnding": "2025-12-31", "reportedEPS": "11.57" } ],
//       "quarterlyEarnings": [ { "fiscalDateEnding": "2026-09-30", "reportedDate": "2026-10-21", "reportedEPS": "2.95",
//         "estimatedEPS": "2.88", "surprise": "0.07", "surprisePercentage": "2.4306", "reportTime": "post-market" } ] }
//     Numbers come as strings, newest first; a missing figure can be the string "None".
//   GET https://www.alphavantage.co/query?function=LISTING_STATUS&date=2014-07-10&state=delisted&apikey=…  (CSV)
//     symbol,name,exchange,assetType,ipoDate,delistingDate,status
//     AACC,Asset Acceptance Capital Corp,NASDAQ,Stock,2004-02-05,2013-10-17,Delisted
//   Over the limit or on a premium-only call the answer is still HTTP 200, with a JSON body holding "Information" or
//   "Note"; a bad call gives "Error Message".
//
// Free tier (https://www.alphavantage.co/support/): "25 API requests per day". The key can only be sent as the
// "apikey" query parameter, so the request URL is built at call time, never kept, logged or returned; caches are
// keyed by symbol or date only. Terms (https://www.alphavantage.co/terms_of_service/, a PDF, read 2026-12-02), section
// 2a: the right to "install, use, access, display and run" it "for personal, non-commercial use". Use counts as
// commercial if it goes "beyond investment analysis, research, testing, monitoring, and any other activities that are
// private and individual in nature", or provides the information "as part of any type of commercial activity" others
// can reach. Pulse Desk is non-commercial, but it is a public page: whether showing this read publicly is "private and
// individual" is the owner's call (premium@alphavantage.co can confirm). Failed answers are remembered for an hour.
//
// The key is read from process.env.ALPHA_VANTAGE_API_KEY; with none set nothing is asked. This file counts its own
// requests and stops at 20 a UTC day for the reader and 24 in all, so a research script always has some left.
// Answers are kept in memory: a company's record for 24 hours (it changes once a quarter), a delisted list for 7 days.
// On an "Information" or "Note" answer, or a 401, 403 or 429, it stops asking Alpha Vantage for the rest of the process.

import { matchEarnings } from "./earnings-calendar.ts";
import type { OutsideRead, OutsideReader } from "./types.ts";
import { stampReaderLater } from "../reader-stamp.ts";
import { SITE_NONCOMMERCIAL } from "../site-terms.ts";
// Unlock round (2026-12-09). The owner's answer ("Personal non commercial") settles the licence question above: the
// key is used under its personal-use terms, and with SITE_NONCOMMERCIAL=0 nothing is asked.
// Why the earnings calendar was "not read" with the key found (health counted 7 answered requests to this host in a
// day, none refused, none failed, so the answers were 200s that were not the calendar):
//  1. The daily count below lived only in each server instance's memory. The per-question record reader may take 20 a
//     day PER INSTANCE, so a handful of instances could spend the provider's real 25 before the collector's one
//     calendar request, which then got the "Information" answer (over the allowance) and set the stop switch.
//  2. The collector kept no memory of a failed calendar read, so every run on a new instance asked again: up to 3 an
//     hour, by itself more than 25 a day once the first one failed.
//  3. The failure was reported as one sentence covering three causes, so nobody could tell which.
// Now: the count is shared through the database (ingest/quota.ts: 20 a day in all, of which the record reader may take
// 14, so six are always left for the calendar); a failed calendar read is retried after six hours (catalysts.server.ts);
// and every outcome has its own plain reason (lastOutcome). The provider's "Information" text is never kept or shown:
// it can quote the key back.

export const ALPHA_VANTAGE_ENV = "ALPHA_VANTAGE_API_KEY";
const API = "https://www.alphavantage.co/query";
/** The page a person can open: Alpha Vantage shows no per-company page, so this is the documented data set. */
export const DOC_PAGE = "https://www.alphavantage.co/documentation/#earnings";
export const DAILY = { reader: 20, total: 24 };

export type Quarter = { fiscalDateEnding: string; reportedDate: string | null; reported: number; estimated: number };
export type Delisted = { symbol: string; name: string; exchange: string; assetType: string; ipoDate: string | null; delistingDate: string | null };

const n = (v: unknown): number | null => {
  if (typeof v !== "string" || !/^-?\d+(\.\d+)?$/.test(v.trim())) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The EARNINGS answer's quarters with both a reported and an estimated figure, newest first. [] on any odd shape. */
export function parseQuarters(json: unknown, symbol: string): Quarter[] {
  const j = json as { symbol?: unknown; quarterlyEarnings?: unknown };
  if (!j || typeof j !== "object" || !Array.isArray(j.quarterlyEarnings)) return [];
  if (typeof j.symbol === "string" && j.symbol.toUpperCase() !== symbol.toUpperCase()) return [];
  const out: Quarter[] = [];
  for (const r of j.quarterlyEarnings as Array<Record<string, unknown>>) {
    if (!r || typeof r !== "object" || !isDay(r.fiscalDateEnding)) continue;
    const reported = n(r.reportedEPS);
    const estimated = n(r.estimatedEPS);
    if (reported == null || estimated == null) continue;
    out.push({ fiscalDateEnding: r.fiscalDateEnding, reportedDate: isDay(r.reportedDate) ? r.reportedDate : null, reported, estimated });
  }
  return out.sort((a, b) => (a.fiscalDateEnding < b.fiscalDateEnding ? 1 : a.fiscalDateEnding > b.fiscalDateEnding ? -1 : 0));
}

/** The LISTING_STATUS CSV. [] unless the header is the documented one. */
export function parseListing(csv: unknown): Delisted[] {
  if (typeof csv !== "string") return [];
  const lines = csv.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines[0]?.trim() !== "symbol,name,exchange,assetType,ipoDate,delistingDate,status") return [];
  const out: Delisted[] = [];
  for (const line of lines.slice(1)) {
    // Names can hold commas; the last five fields cannot, so take them from the right.
    const parts = line.split(",");
    if (parts.length < 7) continue;
    const tail = parts.slice(-5);
    const symbol = parts[0].trim();
    const name = parts.slice(1, parts.length - 5).join(",").trim().replace(/^"(.*)"$/, "$1");
    if (!symbol) continue;
    out.push({
      symbol,
      name,
      exchange: tail[0].trim(),
      assetType: tail[1].trim(),
      ipoDate: isDay(tail[2].trim()) ? tail[2].trim() : null,
      delistingDate: isDay(tail[3].trim()) ? tail[3].trim() : null,
    });
  }
  return out;
}

export type CalendarEntry = { symbol: string; reportDate: string; fiscalDateEnding: string | null; estimate: number | null; currency: string; timing: "b" | "a" | "-" };

/**
 * The EARNINGS_CALENDAR CSV (feeds round 4): every company expected to report in the next three months, in ONE
 * request. Documented header: symbol,name,reportDate,fiscalDateEnding,estimate,currency (newer answers add
 * timeOfTheDay: "pre-market" / "post-market"). Columns are found by header name, so an added column is harmless;
 * [] unless symbol and reportDate are both there. Names can hold commas, so fields are taken from the right.
 */
export function parseEarningsCalendar(csv: unknown): CalendarEntry[] {
  if (typeof csv !== "string") return [];
  const lines = csv.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const head = (lines[0] ?? "").split(",").map((h) => h.trim());
  if (head[0] !== "symbol" || head[1] !== "name" || !head.includes("reportDate")) return [];
  const fromRight = (name: string) => { const i = head.indexOf(name); return i < 0 ? null : head.length - i; };
  const at = { reportDate: fromRight("reportDate"), fiscal: fromRight("fiscalDateEnding"), estimate: fromRight("estimate"), currency: fromRight("currency"), time: fromRight("timeOfTheDay") };
  const out: CalendarEntry[] = [];
  const seen = new Set<string>();
  for (const line of lines.slice(1)) {
    const parts = line.split(",");
    if (parts.length < head.length) continue;
    const pick = (k: number | null) => (k == null ? "" : (parts[parts.length - k] ?? "").trim());
    const symbol = parts[0].trim().toUpperCase();
    const reportDate = pick(at.reportDate);
    if (!symbol || !isDay(reportDate)) continue;
    // A company's first listed date is kept (the calendar can list a later, tentative one too).
    if (seen.has(symbol)) continue;
    seen.add(symbol);
    const t = pick(at.time).toLowerCase();
    out.push({ symbol, reportDate, fiscalDateEnding: isDay(pick(at.fiscal)) ? pick(at.fiscal) : null, estimate: n(pick(at.estimate)), currency: pick(at.currency) || "USD", timing: /pre/.test(t) ? "b" : /post|after/.test(t) ? "a" : "-" });
  }
  return out.sort((a, b) => (a.reportDate < b.reportDate ? -1 : a.reportDate > b.reportDate ? 1 : a.symbol < b.symbol ? -1 : 1));
}

const times = (k: number) => (k === 1 ? "once" : `${k} times`);

/** The long-run record read. Null with fewer than eight quarters (four is already shown by other readers). Pure. */
export function buildRecordRead(symbol: string, quarters: Quarter[], now: number): OutsideRead | null {
  if (quarters.length < 8) return null;
  const beat = (q: Quarter) => q.reported > q.estimated;
  const all = quarters.filter(beat).length;
  const last12 = quarters.slice(0, 12);
  const recent = last12.filter(beat).length;
  const missed = quarters.filter((q) => q.reported < q.estimated).length;
  const first = quarters[quarters.length - 1].fiscalDateEnding.slice(0, 4);
  return {
    id: "alpha-vantage-earnings",
    source: "Alpha Vantage",
    url: DOC_PAGE,
    label: "The company's whole record against the earnings forecast",
    value: `beat ${all} of ${quarters.length} quarters since ${first}; ${recent} of the last ${last12.length}`,
    detail:
      `${symbol}'s reported earnings per share against the analysts' estimate at the time, every quarter Alpha Vantage lists since ${first}: ` +
      `above it ${times(all)}, below it ${times(missed)}, level the rest. A long record is a steadier base rate than the last four reports, ` +
      `but it is the company's habit, not a chance for this report, and the estimate here can differ from the bar this question settles on.`,
    asOf: new Date(now).toISOString(),
  };
}

// ---- requests: budget, cache and the stop switch ----
/** Why the last call under a cache key gave nothing (or "read"). Plain words; never a key, an address or the provider's own message. */
const outcomes = new Map<string, string>();
export const lastOutcome = (cacheKey: string): string | null => outcomes.get(cacheKey) ?? null;
/** The database-wide count (ingest/quota.ts). True when a request may be made; true with no database (tests, a local run). */
async function takeShared(now: number, forReader: boolean): Promise<boolean> {
  if (typeof process === "undefined" || !process.env?.DATABASE_URL) return true;
  try {
    const [{ getSql }, q] = await Promise.all([import("../db.ts"), import("../ingest/quota.server.ts")]);
    const sql = await getSql();
    if (forReader && !(await q.takeQuota(sql, "alpha-vantage-reader", now)).ok) return false;
    return (await q.takeQuota(sql, "alpha-vantage", now)).ok;
  } catch {
    // A database that does not answer must not stop the read: the in-memory count below still holds.
    return true;
  }
}
let stopped = false;
let counted = { day: "", reader: 0, total: 0 };
const cache = new Map<string, { at: number; value: Promise<unknown | null>; failed?: boolean }>();
const FAILED_KEEP_MS = 3600_000;

/** For tests. */
export function resetAlphaVantage(): void {
  stopped = false;
  counted = { day: "", reader: 0, total: 0 };
  cache.clear();
  outcomes.clear();
}

function take(now: number, forReader: boolean): boolean {
  const day = new Date(now).toISOString().slice(0, 10);
  if (counted.day !== day) counted = { day, reader: 0, total: 0 };
  if (counted.total >= DAILY.total || (forReader && counted.reader >= DAILY.reader)) return false;
  counted.total++;
  if (forReader) counted.reader++;
  return true;
}

/** One call. `params` never holds the key; it is added here and the URL is never kept. */
async function call(cacheKey: string, params: Record<string, string>, keepMs: number, now: number, forReader: boolean, csv: boolean): Promise<unknown | null> {
  ensureEnvAliases();
  const say = (why: string) => {
    outcomes.set(cacheKey, why);
    return null;
  };
  if (!SITE_NONCOMMERCIAL) return say("switched off: the site is marked commercial (SITE_NONCOMMERCIAL=0) and the key is for personal use");
  const key = process.env[ALPHA_VANTAGE_ENV];
  if (!key) return say("no key found");
  if (stopped) return say("stopped earlier in this server process (the provider said the allowance was spent, or refused)");
  const hit = cache.get(cacheKey);
  if (hit && now - hit.at < (hit.failed ? FAILED_KEEP_MS : keepMs)) return hit.value;
  if (!take(now, forReader)) return say("this server's own count for the day is used up");
  if (!(await takeShared(now, forReader))) return say("the site's shared count for the day (20 of the provider's 25) is used up");
  const value = (async () => {
    try {
      const res = await politeFetch(`${API}?${new URLSearchParams({ ...params, apikey: key })}`, {
        // The calendar file is served as a download (application/x-download), not text/csv: asking for text/csv alone was
        // answered 406 (seen live 2026-12-09), so the CSV request accepts any type and the parser checks the header line.
        headers: { Accept: csv ? "text/csv, application/x-download, application/octet-stream, */*" : "application/json", "User-Agent": "PulseDesk/1.0" },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        stopped = true;
        return say(`the provider refused the request (${res.status})`);
      }
      if (res.status !== 200) return say(`the provider answered ${res.status}`);
      // A byte-order mark before the first column name would make the header check fail.
      const text = (await res.text()).replace(/^\uFEFF/, "");
      if (/^\s*\{/.test(text)) {
        const j = JSON.parse(text) as Record<string, unknown>;
        if ("Information" in j || "Note" in j) {
          stopped = true;
          // The message itself is not kept: it can quote the key back.
          return say("the provider answered with a notice instead of data: the day's 25 requests are spent, or the call needs a paid plan");
        }
        if ("Error Message" in j) return say("the provider said the call was not valid");
        if (csv) return say("the provider answered JSON where a CSV file was expected");
        stampReaderLater("alpha-vantage");
        outcomes.set(cacheKey, "read");
        return j;
      }
      if (!csv) return say("the provider's answer was not JSON");
      stampReaderLater("alpha-vantage");
      outcomes.set(cacheKey, "read");
      return text;
    } catch (e) {
      return say((e as { name?: string } | null)?.name === "TimeoutError" || (e as { name?: string } | null)?.name === "AbortError" ? "no answer within 15 seconds" : "the request failed before an answer");
    }
  })();
  const entry: { at: number; value: Promise<unknown | null>; failed?: boolean } = { at: now, value };
  cache.set(cacheKey, entry);
  // With 25 requests a day, a failure is remembered for an hour (not forgotten at once), so one unknown ticker
  // asked about again and again cannot spend the whole day's allowance.
  void value.then((v) => {
    if (v === null) entry.failed = true;
  });
  return value;
}

/** A company's quarterly record, newest first. [] with no key, on failure or over budget. */
export async function earningsHistory(symbol: string, now = Date.now(), forReader = false): Promise<Quarter[]> {
  try {
    const s = String(symbol ?? "").trim().toUpperCase();
    if (!/^[A-Z]{1,5}(\.[A-Z])?$/.test(s)) return [];
    return parseQuarters(await call(`EARNINGS:${s}`, { function: "EARNINGS", symbol: s }, 24 * 3600_000, now, forReader, false), s);
  } catch {
    return [];
  }
}

/**
 * For research scripts: US stocks and funds delisted as of a day (YYYY-MM-DD, 2010-01-01 or later), or as of the
 * latest trading day when no day is given. [] with no key, on failure or over budget.
 */
export async function delistedAsOf(date?: string, now = Date.now()): Promise<Delisted[]> {
  try {
    if (date !== undefined && (!isDay(date) || date < "2010-01-01")) return [];
    const params: Record<string, string> = { function: "LISTING_STATUS", state: "delisted" };
    if (date) params.date = date;
    return parseListing(await call(`LISTING:${date ?? "latest"}`, params, 7 * 86_400_000, now, false, true));
  } catch {
    return [];
  }
}

/**
 * Every company expected to report in the next six months (audit13; was three; one request; kept 20 hours in this process, and the
 * caller keeps its own stamp so a new server instance does not ask again). Null with no key, on failure, over budget
 * or when the answer is not the calendar; [] is never returned for a failed read.
 */
export async function earningsCalendar(now = Date.now()): Promise<CalendarEntry[] | null> {
  return (await earningsCalendarRead(now)).rows;
}
// audit13 2026-12-23: the 6-month horizon, not 3: a company that has just reported (Carnival on 2026-12-19) reports
// next about 95 days later, past the 3-month answer, so its header said "none on the calendar ahead". Still ONE request
// at most every 20 hours; the answer is about twice as long.
export const EARNINGS_CALENDAR_HORIZON = "6month";
const CAL_KEY = `EARNINGS_CALENDAR:${EARNINGS_CALENDAR_HORIZON}`;
/** The calendar with the plain reason when it could not be read (never a key or the provider's own message). */
export async function earningsCalendarRead(now = Date.now()): Promise<{ rows: CalendarEntry[] | null; why: string | null }> {
  try {
    const csv = await call(CAL_KEY, { function: "EARNINGS_CALENDAR", horizon: EARNINGS_CALENDAR_HORIZON }, 20 * 3600_000, now, false, true);
    if (typeof csv !== "string") return { rows: null, why: lastOutcome(CAL_KEY) ?? "no answer" };
    const rows = parseEarningsCalendar(csv);
    if (rows.length) return { rows, why: null };
    // The column names are the provider's public header, safe to show: they say how the file differed.
    const head = (csv.split("\n")[0] ?? "").replace(/[^A-Za-z,_ ]/g, "").slice(0, 80);
    return { rows: null, why: `the file was not the calendar (its first line: "${head}")` };
  } catch {
    return { rows: null, why: "the read failed" };
  }
}

export const readAlphaVantageEarnings: OutsideReader = async (question, now) => {
  try {
    ensureEnvAliases();
    if (!process.env[ALPHA_VANTAGE_ENV]) return [];
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const symbol = matchEarnings(question);
    if (!symbol) return [];
    const name = question.title.match(/Will (.+?) \(/)?.[1];
    if (name && question.rules && !question.rules.toLowerCase().includes(name.toLowerCase().replace(/['’]s$/, ""))) return [];
    const read = buildRecordRead(symbol, await earningsHistory(symbol, now, true), now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default readAlphaVantageEarnings;
