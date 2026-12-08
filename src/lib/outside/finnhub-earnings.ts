// Finnhub (free key) for questions about one company's next earnings report ("Will Kroger (KR) beat quarterly
// earnings?", "NVIDIA (NVDA) EPS above $1.19?"): Finnhub's consensus forecast of earnings per share (EPS: profit
// divided by the number of shares) and the expected report day, how the company's last reports compared with the
// forecast, and what analysts currently recommend.
//
// Context only, never a chance. Finnhub publishes forecasts and a record of past reports, not a chance for this
// report: a record of beats is a base rate, stated as a count, and analysts' buy / hold / sell ratings are about the
// share price over months, not about one report. Questions are found by the same test as the Nasdaq earnings reader
// (matchEarnings in earnings-calendar.ts): a title about earnings with exactly one ticker in brackets.
//
// Documented requests (https://finnhub.io/docs/api, read from its OpenAPI file https://finnhub.io/static/swagger.json
// on 2026-12-02; base https://finnhub.io/api/v1; the key goes in the "X-Finnhub-Token" header):
//   GET /calendar/earnings?symbol=AAPL&from=YYYY-MM-DD&to=YYYY-MM-DD   free tier: "1 month of historical earnings and
//       new updates"; EPS is non-GAAP (adjusted). Answer:
//       { "earningsCalendar": [ { "date": "2020-01-28", "epsActual": 4.99, "epsEstimate": 4.5474, "hour": "amc",
//         "quarter": 1, "revenueActual": 91819000000, "revenueEstimate": 88496400810, "symbol": "AAPL", "year": 2020 } ] }
//       hour: "bmo" before market open, "amc" after market close, "dmh" during market hours.
//   GET /stock/earnings?symbol=AAPL   free tier: "Last 4 quarters". Answer, newest first:
//       [ { "actual": 1.88, "estimate": 1.9744, "period": "2023-03-31", "quarter": 1, "surprise": -0.0944,
//           "surprisePercent": -4.7812, "symbol": "AAPL", "year": 2023 } ]
//   GET /stock/recommendation?symbol=AAPL   (no tier note: free). Answer, newest month first:
//       [ { "buy": 24, "hold": 7, "period": "2025-03-01", "sell": 0, "strongBuy": 13, "strongSell": 0, "symbol": "AAPL" } ]
//
// Free tier (https://finnhub.io/pricing): 60 API calls a minute; the terms (https://finnhub.io/terms-of-service) add a
// cap of 30 a second and say plans are "strictly for personal use", and that you agree "to not redistribute or share
// access to data or derived results" without Finnhub's written approval. So these reads suit a site only its owner
// uses; showing them to the public needs Finnhub's written approval first.
//
// DO NOT WIRE (review 2026-12-02): Pulse Desk is a public page (README: live on Vercel), so adding this reader to
// readers.ts would share Finnhub's data with everyone who opens it, against the terms above. Wire it only after
// Finnhub's written approval, or if the site is put behind a sign-in that only its owner has. The code (header key,
// endpoints, shapes, free-tier notes) was checked against https://finnhub.io/docs/api and swagger.json and is ready.
//
// The key is read from process.env.FINNHUB_API_KEY at call time; with none set the reader returns [] and asks
// nothing. Requests per question: 3 (calendar, past reports, ratings), each kept in memory (calendar 6 hours, past
// reports 12 hours, ratings 24 hours: ratings are monthly), with at most 50 requests a minute. On a 401, 403 or 429 the
// reader stops asking Finnhub for the rest of the process.

import { politeFetch } from "../polite-fetch.ts";
import { matchEarnings, questionBar } from "./earnings-calendar.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export const FINNHUB_ENV = "FINNHUB_API_KEY";
const API = "https://finnhub.io/api/v1";
const ID = "finnhub-earnings";
const SOURCE = "Finnhub";
const PER_MINUTE = 50;
/** Pages a person can open (Finnhub's own widgets for a symbol), never the API. */
export const epsPage = (symbol: string) => `https://widget.finnhub.io/widgets/historical-eps?symbol=${encodeURIComponent(symbol)}`;
export const ratingsPage = (symbol: string) => `https://widget.finnhub.io/widgets/recommendation?symbol=${encodeURIComponent(symbol)}`;

export type CalendarRow = { date: string; hour: "bmo" | "amc" | "dmh" | null; epsEstimate: number | null; epsActual: number | null; year: number | null; quarter: number | null };
export type PastReport = { period: string; actual: number; estimate: number };
export type Ratings = { period: string; strongBuy: number; buy: number; hold: number; sell: number; strongSell: number };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

/** /calendar/earnings rows for one symbol, oldest first. [] on any odd shape. */
export function parseCalendar(json: unknown, symbol: string): CalendarRow[] {
  const rows = (json as { earningsCalendar?: unknown })?.earningsCalendar;
  if (!Array.isArray(rows)) return [];
  const out: CalendarRow[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    if (!r || typeof r !== "object") continue;
    if (typeof r.symbol === "string" && r.symbol.toUpperCase() !== symbol.toUpperCase()) continue;
    if (typeof r.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    const hour = r.hour === "bmo" || r.hour === "amc" || r.hour === "dmh" ? r.hour : null;
    out.push({ date: r.date, hour, epsEstimate: num(r.epsEstimate), epsActual: num(r.epsActual), year: int(r.year), quarter: int(r.quarter) });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** /stock/earnings rows, newest first, only those with both an actual and an estimate. [] on any odd shape. */
export function parsePastReports(json: unknown): PastReport[] {
  if (!Array.isArray(json)) return [];
  const out: PastReport[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    if (!r || typeof r !== "object") continue;
    const actual = num(r.actual);
    const estimate = num(r.estimate);
    if (actual == null || estimate == null || typeof r.period !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.period)) continue;
    out.push({ period: r.period, actual, estimate });
  }
  return out.sort((a, b) => (a.period < b.period ? 1 : a.period > b.period ? -1 : 0));
}

/** /stock/recommendation rows, newest month first. [] on any odd shape. */
export function parseRatings(json: unknown): Ratings[] {
  if (!Array.isArray(json)) return [];
  const out: Ratings[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    if (!r || typeof r !== "object" || typeof r.period !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.period)) continue;
    const v = [int(r.strongBuy), int(r.buy), int(r.hold), int(r.sell), int(r.strongSell)];
    if (v.some((x) => x == null)) continue;
    const [strongBuy, buy, hold, sell, strongSell] = v as number[];
    if (strongBuy + buy + hold + sell + strongSell === 0) continue;
    out.push({ period: r.period, strongBuy, buy, hold, sell, strongSell });
  }
  return out.sort((a, b) => (a.period < b.period ? 1 : a.period > b.period ? -1 : 0));
}

const usd = (x: number) => (x < 0 ? `−$${Math.abs(x).toFixed(2)}` : `$${x.toFixed(2)}`);
const HOUR_TEXT = { bmo: "before the market opens", amc: "after the market closes", dmh: "during market hours" } as const;
const dayText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const monthText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

/** The report this question is about: the first one from today on, and not well after the question closes. */
export function nextReport(rows: CalendarRow[], now: number, closesAt: string | null): CalendarRow | null {
  const today = new Date(now).toISOString().slice(0, 10);
  const closes = closesAt ? Date.parse(closesAt) : NaN;
  for (const r of rows) {
    if (r.date < today) continue;
    if (Number.isFinite(closes) && Date.parse(`${r.date}T00:00:00Z`) > closes + 3 * 86_400_000) return null;
    return r;
  }
  return null;
}

/** The reads for a matched question. Pure. */
export function buildFinnhubReads(args: {
  symbol: string;
  question: OutsideQuestion;
  calendar: CalendarRow[];
  past: PastReport[];
  ratings: Ratings[];
  now: number;
}): OutsideRead[] {
  const { symbol, question, calendar, past, ratings, now } = args;
  const asOf = new Date(now).toISOString();
  const reads: OutsideRead[] = [];
  const next = nextReport(calendar, now, question.closesAt);
  const bar = questionBar(question.rules);
  if (next) {
    const when = `${dayText(next.date)}${next.hour ? `, ${HOUR_TEXT[next.hour]}` : ""}`;
    const est = next.epsEstimate != null ? `forecast ${usd(next.epsEstimate)} a share` : "no forecast yet";
    const vsBar =
      bar != null && next.epsEstimate != null
        ? ` This question's own bar is ${usd(bar)}${Math.abs(bar - next.epsEstimate) >= 0.005 ? `, ${bar > next.epsEstimate ? "above" : "below"} Finnhub's forecast` : ", the same as Finnhub's forecast"}; the two can differ in timing and in which adjustments they count.`
        : "";
    reads.push({
      id: ID,
      source: SOURCE,
      url: epsPage(symbol),
      label: "Finnhub's earnings forecast and expected report day",
      value: `${when}; ${est}`,
      detail: `Finnhub expects ${symbol} to report on ${when}${next.epsEstimate != null ? `, with a consensus forecast of ${usd(next.epsEstimate)} earnings per share on an adjusted (non-GAAP) basis, drawn from analysts at banks and at funds` : ""}.${vsBar} The day is expected until the company confirms it.`,
      asOf,
    });
  }
  if (past.length) {
    const beats = past.filter((p) => p.actual > p.estimate).length;
    const list = past.map((p) => `${p.period}: ${usd(p.actual)} vs ${usd(p.estimate)}`).join("; ");
    reads.push({
      id: ID,
      source: SOURCE,
      url: epsPage(symbol),
      label: `Last ${past.length === 1 ? "report" : `${past.length} reports`} against Finnhub's forecast`,
      value: `beat ${beats} of ${past.length}`,
      detail: `Reported earnings per share against the forecast at the time, by quarter end: ${list}. Most large companies beat forecasts most quarters, so this count is a base rate, not a prediction for the next report.`,
      asOf,
    });
  }
  const latest = ratings[0];
  if (latest) {
    const total = latest.strongBuy + latest.buy + latest.hold + latest.sell + latest.strongSell;
    const buyShare = (r: Ratings) => (r.strongBuy + r.buy) / (r.strongBuy + r.buy + r.hold + r.sell + r.strongSell);
    const earlier = ratings.find((r) => Date.parse(`${r.period}T00:00:00Z`) <= Date.parse(`${latest.period}T00:00:00Z`) - 80 * 86_400_000);
    const change = earlier
      ? ` Three months earlier (${monthText(earlier.period)}) ${Math.round(buyShare(earlier) * 100)}% said buy or strong buy.`
      : "";
    reads.push({
      id: ID,
      source: SOURCE,
      url: ratingsPage(symbol),
      label: "What analysts recommend (buy, hold or sell)",
      value: `${Math.round(buyShare(latest) * 100)}% buy of ${total} (${latest.strongBuy} strong buy, ${latest.buy} buy, ${latest.hold} hold, ${latest.sell} sell, ${latest.strongSell} strong sell)`,
      detail: `Analysts' ratings on ${symbol}'s shares as of ${monthText(latest.period)}.${change} Ratings are about the share price over months, not about whether one report beats its forecast, so they are background only.`,
      asOf,
    });
  }
  return reads;
}

// ---- requests: cache, budget and the stop switch, all in memory ----
let stopped = false;
let calls: number[] = [];
const cache = new Map<string, { at: number; value: Promise<unknown | null> }>();

/** For tests. */
export function resetFinnhub(): void {
  stopped = false;
  calls = [];
  cache.clear();
}

async function getJson(path: string, keepMs: number, now: number): Promise<unknown | null> {
  const key = process.env[FINNHUB_ENV];
  if (!key || stopped) return null;
  const hit = cache.get(path);
  if (hit && now - hit.at < keepMs) return hit.value;
  calls = calls.filter((t) => now - t < 60_000);
  if (calls.length >= PER_MINUTE) return null;
  calls.push(now);
  const value = (async () => {
    try {
      const res = await politeFetch(`${API}${path}`, {
        headers: { "X-Finnhub-Token": key, Accept: "application/json", "User-Agent": "PulseDesk/1.0" },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        stopped = true;
        return null;
      }
      if (res.status !== 200) return null;
      const text = await res.text();
      if (/^\s*</.test(text)) return null;
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  })();
  cache.set(path, { at: now, value });
  void value.then((v) => {
    if (v === null && cache.get(path)?.value === value) cache.delete(path);
  });
  return value;
}

export const readFinnhubEarnings: OutsideReader = async (question, now) => {
  try {
    if (!process.env[FINNHUB_ENV]) return [];
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const symbol = matchEarnings(question);
    if (!symbol || !/^[A-Z]{1,5}(\.[A-Z])?$/.test(symbol)) return [];
    // As in the Nasdaq reader: the company named before the ticker must appear in the rules, when there are any.
    const name = question.title.match(/Will (.+?) \(/)?.[1];
    if (name && question.rules && !question.rules.toLowerCase().includes(name.toLowerCase().replace(/['’]s$/, ""))) return [];
    const s = encodeURIComponent(symbol);
    const from = new Date(now).toISOString().slice(0, 10);
    const to = new Date(now + 120 * 86_400_000).toISOString().slice(0, 10);
    const [cal, past, rec] = await Promise.all([
      getJson(`/calendar/earnings?symbol=${s}&from=${from}&to=${to}`, 6 * 3600_000, now),
      getJson(`/stock/earnings?symbol=${s}`, 12 * 3600_000, now),
      getJson(`/stock/recommendation?symbol=${s}`, 24 * 3600_000, now),
    ]);
    return buildFinnhubReads({ symbol, question, calendar: parseCalendar(cal, symbol), past: parsePastReports(past), ratings: parseRatings(rec), now });
  } catch {
    return [];
  }
};

export default readFinnhubEarnings;
