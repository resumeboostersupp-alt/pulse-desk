// Macro vintages (feeds round 4, 2026-12-08; the outside review in intel-brief.md): for the headline macro series,
// what each figure was WHEN IT WAS PUBLISHED and every later revision, each with the day it became known. Written to
// the point-in-time store models4 built (tables series and observations, migration 0068; pit.ts alfredToObservations):
// revision 0 is the first print, each revision a new row with known_at and the value it replaced. No second store.
//
// SOURCE. ALFRED, through the FRED API's real-time periods (api.stlouisfed.org/fred/series/observations with
// realtime_start and realtime_end; the owner's FRED key, server only; the key is never logged or returned). One request
// a series returns every vintage of every observation in the window. Not fred.stlouisfed.org (the CSV host, refused).
// PACE. At most SERIES_PER_RUN series a run and one read a series every 20 hours (FRED allows 120 requests a minute);
// through politeFetch. A 403 or 429 stops the step for a day. Re-reading is safe: revisions are numbered in vintage
// order from a fixed window start, so a row already stored is skipped (on conflict do nothing).
// Why these series: they are the monthly and weekly releases that get revised and that the site quotes or tests
// against (payrolls, unemployment, CPI, PCE prices, GDP, retail sales, industrial production, housing starts, durable
// goods, job openings, sentiment, jobless claims). Daily market series (yields, spreads) are not revised.
import type { Sql } from "../db.ts";
import { shortWait } from "../ingest/stored-pauses.ts";
import { politeFetch } from "../polite-fetch.ts";
import { alfredToObservations, type Observation, type SeriesSpec } from "./pit.ts";
import { ensureSeries } from "./pit.server.ts";

export const VINTAGE_SERIES: ReadonlyArray<{ id: string; unit: string; frequency: SeriesSpec["frequency"]; what: string; lagDays: number }> = [
  { id: "PAYEMS", unit: "thousands of jobs", frequency: "1mo", what: "Nonfarm payrolls (level)", lagDays: 5 },
  { id: "UNRATE", unit: "%", frequency: "1mo", what: "Unemployment rate", lagDays: 5 },
  { id: "CPIAUCSL", unit: "index", frequency: "1mo", what: "Consumer prices, all items, seasonally adjusted", lagDays: 13 },
  { id: "CPILFESL", unit: "index", frequency: "1mo", what: "Consumer prices less food and energy", lagDays: 13 },
  { id: "PCEPI", unit: "index", frequency: "1mo", what: "PCE price index", lagDays: 28 },
  { id: "PCEPILFE", unit: "index", frequency: "1mo", what: "PCE price index less food and energy", lagDays: 28 },
  { id: "RSAFS", unit: "$ millions", frequency: "1mo", what: "Retail and food services sales", lagDays: 15 },
  { id: "INDPRO", unit: "index", frequency: "1mo", what: "Industrial production", lagDays: 16 },
  { id: "HOUST", unit: "thousands, annual rate", frequency: "1mo", what: "Housing starts", lagDays: 18 },
  { id: "DGORDER", unit: "$ millions", frequency: "1mo", what: "Durable goods new orders", lagDays: 26 },
  { id: "JTSJOL", unit: "thousands", frequency: "1mo", what: "Job openings (JOLTS)", lagDays: 38 },
  { id: "UMCSENT", unit: "index", frequency: "1mo", what: "University of Michigan consumer sentiment", lagDays: 14 },
  { id: "ICSA", unit: "claims", frequency: "1w", what: "Initial jobless claims", lagDays: 5 },
  { id: "GDPC1", unit: "$ billions, chained", frequency: "1mo", what: "Real GDP (quarterly; the period is the quarter's first day)", lagDays: 30 },
];
export const VINTAGE_READER = "alfred";
export const VINTAGE_WINDOW_START = "2015-01-01";
export const SERIES_PER_RUN = 3;
const EVERY_MS = 20 * 3600_000;
const STATE_KEY = "store:alfred";
const seriesKey = (id: string) => `fred:${id}:vintages`;

export const vintageSpecs = (): SeriesSpec[] =>
  VINTAGE_SERIES.map((s) => ({ seriesId: seriesKey(s.id), source: "ALFRED (FRED real-time periods), Federal Reserve Bank of St. Louis", unit: s.unit, frequency: s.frequency, description: `${s.what}: the first print and every revision, each with the day it was published`, publicationLag: { days: s.lagDays, note: "typical days from the period's end to the first print; known_at is ALFRED's own vintage day" }, readerId: VINTAGE_READER }));

/** The request for one series (the key is added by the caller and never kept). */
export const vintageUrl = (id: string, key: string): string =>
  `https://api.stlouisfed.org/fred/series/observations?${new URLSearchParams({ series_id: id, api_key: key, file_type: "json", realtime_start: VINTAGE_WINDOW_START, realtime_end: "9999-12-31", observation_start: VINTAGE_WINDOW_START, limit: "100000" })}`;

type Raw = { date?: unknown; realtime_start?: unknown; realtime_end?: unknown; value?: unknown };
const DAYRE = /^\d{4}-\d{2}-\d{2}$/;
/** FRED's observations answer to vintage rows; [] on any other shape. */
export function parseVintages(json: unknown): Array<{ date: string; realtime_start: string; realtime_end: string; value: string }> {
  const list = (json as { observations?: unknown } | null)?.observations;
  if (!Array.isArray(list)) return [];
  const out: Array<{ date: string; realtime_start: string; realtime_end: string; value: string }> = [];
  for (const r of list as Raw[]) {
    if (typeof r?.date !== "string" || typeof r.realtime_start !== "string" || typeof r.realtime_end !== "string" || typeof r.value !== "string") continue;
    if (!DAYRE.test(r.date) || !DAYRE.test(r.realtime_start) || !DAYRE.test(r.realtime_end)) continue;
    out.push({ date: r.date, realtime_start: r.realtime_start, realtime_end: r.realtime_end, value: r.value });
  }
  return out;
}

/**
 * Vintage rows in batches of 500 a statement (a first read of one series is over a thousand rows; one statement a row
 * would not fit the step's time). The same columns and the same "a stored row is never overwritten" rule as
 * pit.server.ts insertObservation.
 */
async function insertMany(sql: Sql, obs: readonly Observation[]): Promise<void> {
  for (let i = 0; i < obs.length; i += 500) {
    const part = obs.slice(i, i + 500).map((o) => ({ s: o.seriesId, ps: o.periodStart, pe: o.periodEnd, r: o.revision, v: o.value, pv: o.prevValue, k: o.knownAt, b: o.knownBasis, f: o.fetchedAt, re: o.realtimeEnd ?? null, rd: o.readerId ?? "" }));
    await sql`insert into observations (series_id, period_start, period_end, revision, value, prev_value, known_at, known_basis, fetched_at, realtime_end, linked, reader_id)
      select x.s, x.ps::date, x.pe::date, x.r, x.v, x.pv, x.k::timestamptz, x.b, x.f::timestamptz, x.re::timestamptz, null, x.rd
      from jsonb_to_recordset(${JSON.stringify(part)}::jsonb) as x(s text, ps text, pe text, r int, v float8, pv float8, k text, b text, f text, re text, rd text)
      on conflict (series_id, period_start, revision) do nothing`;
  }
}

type State = { read?: Record<string, number>; pausedAt?: number; pausedWhy?: string };
export type VintageDeps = { now?: number; fetch?: (url: string, init?: RequestInit) => Promise<Response>; key?: string | null; budgetMs?: number };
const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/** The collector step "macro vintages". One line for the run log; never the key. */
export async function collectVintages(sql: Sql, deps: VintageDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  let key = deps.key;
  if (key === undefined) {
    (await import("../outside/env-alias.ts")).ensureEnvAliases();
    key = process.env.FRED_API_KEY?.trim() || null;
  }
  if (!key) return "macro vintages not run: no FRED key is set on this server";
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${STATE_KEY}`;
  const state: State = asJson<State>(kept?.value) ?? {};
  // weak47: FRED is a short-wait host: the one gate keeps its wait for every reader (ingest/stored-pauses.ts).
  if ((deps.fetch || !shortWait("api.stlouisfed.org")) && state.pausedAt && now - state.pausedAt < 86_400_000) return `macro vintages paused: ${state.pausedWhy ?? "FRED refused"}; not asked for a day`;
  const read = { ...(state.read ?? {}) };
  const due = VINTAGE_SERIES.filter((s) => !(now - (read[s.id] ?? 0) < EVERY_MS)).sort((a, b) => (read[a.id] ?? 0) - (read[b.id] ?? 0));
  if (!due.length) return "macro vintages up to date";
  await ensureSeries(sql, vintageSpecs());
  const until = Date.now() + Math.max(0, Math.min(deps.budgetMs ?? 15_000, 20_000));
  const fetchedAt = new Date(now).toISOString();
  let series = 0;
  let rows = 0;
  let failed = 0;
  let paused = "";
  for (const s of due.slice(0, SERIES_PER_RUN)) {
    if (Date.now() >= until) break;
    try {
      const res = await politeFetch(vintageUrl(s.id, key), { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, timeoutMs: 12_000 }, deps.fetch ? { fetchFn: deps.fetch, shareHolds: false } : {});
      if (res.status === 403 || res.status === 429) {
        paused = `api.stlouisfed.org answered ${res.status}`;
        break;
      }
      if (res.status !== 200) { failed++; continue; }
      const obs = alfredToObservations(seriesKey(s.id), parseVintages(await res.json()), fetchedAt, VINTAGE_READER);
      if (!obs.length) { failed++; continue; }
      // Rows already stored are skipped by the insert itself; only the new vintages cost a write each.
      const [have] = await sql<{ n: number }>`select count(*)::int as n from observations where series_id = ${seriesKey(s.id)}`;
      if ((have?.n ?? 0) < obs.length) await insertMany(sql, obs);
      rows += Math.max(0, obs.length - (have?.n ?? 0));
      read[s.id] = now;
      series++;
    } catch {
      failed++;
    }
  }
  const next: State = { read, ...(paused ? { pausedAt: now, pausedWhy: paused } : {}) };
  await sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  if (paused) return `macro vintages paused: ${paused}; ${series} series read before it`;
  return `macro vintages: ${series} series read, ${rows} new vintage rows${failed ? `, ${failed} not answered` : ""}; ${Math.max(0, due.length - series)} still due`;
}

/** A series' first print and newest value for each period, for the page that shows revisions. Newest periods first. */
export async function revisionsOf(sql: Sql, fredId: string, periods = 12): Promise<Array<{ period: string; first: number | null; firstKnown: string; latest: number | null; latestKnown: string; revisions: number }>> {
  const rows = await sql<{ period: string; first: number | null; first_known: string; latest: number | null; latest_known: string; revisions: number }>`
    select period_start::text as period,
           (array_agg(value order by revision asc))[1] as first, min(known_at)::text as first_known,
           (array_agg(value order by revision desc))[1] as latest, max(known_at)::text as latest_known, (count(*) - 1)::int as revisions
    from observations where series_id = ${seriesKey(fredId)} group by period_start order by period_start desc limit ${periods}`;
  return rows.map((r) => ({ period: r.period, first: r.first == null ? null : Number(r.first), firstKnown: r.first_known, latest: r.latest == null ? null : Number(r.latest), latestKnown: r.latest_known, revisions: Number(r.revisions) }));
}
