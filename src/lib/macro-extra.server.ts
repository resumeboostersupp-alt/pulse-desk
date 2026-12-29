// Outside figures gathered once for the Macro and Crypto tabs so a person can see them without opening a card.
// Every figure here is a published fact or another market's price, named with its source. None is this site's
// forecast and none has been tested here as a signal. Display only: nothing here feeds a prediction or a ranking.
//
// How a section is read (the Macro tab):
//   1. The last good answer of every section is kept in the database, in kv under `macro-extra:<section>`, with the
//      time it was read. Memory alone is not enough: the host starts fresh instances all day, and each one used to
//      ask every source again.
//   2. A kept answer younger than the section's refresh time (FRESH_MS) is shown as it is and its source is not
//      contacted at all. That is what keeps each host to the fewest requests.
//   3. Otherwise the source is asked once. A good answer replaces the kept one. A failure, a slow answer or a refusal
//      shows the kept answer with the day it was read; a section is empty only if nothing was ever kept.
//   4. A source that answers 403 or 429, or (the Bureau of Labor Statistics) says its daily allowance is used up, is
//      not asked again for a day: kv `macro-extra:pause:<host>` holds until when. The card says so.
// The Bureau of Labor Statistics is asked for all four series in ONE request (its API takes a list of series in one
// POST, counted as one query); before, four separate requests each spent one of the 25 a day it allows without a key.
//
// Each call is fenced: a failure or a slow answer in one section never throws and never touches another section.

import { shortWait } from "./ingest/stored-pauses.ts";
import { parserVersion } from "./parser-versions.ts";
import { rereadDue } from "./parser-reread.server.ts";
import { fetchNowcastSummary, type Measure, type NowcastSummary, type SeriesKey } from "./outside/cleveland-nowcast.ts";
import { parseBlsResponse, SERIES_IDS, summarise, type BlsMatch, type BlsPoint, type BlsSummary } from "./outside/bls.ts";
import { lastPrints, type Print } from "./econ-calendar.ts";
import { ENV as BLS_ENV, V1 as BLS_V1, V2 as BLS_V2 } from "./outside/bls-keyed.ts";
import { parseClaimsXml, PAGE_URL as CLAIMS_PAGE, type ClaimsWeek } from "./outside/jobless-claims.ts";
import { fetchYieldYear, type Tenor, type YieldRow } from "./outside/treasury-yields.ts";
import { BANK_NAME, fetchBank, lastChange, type Bank, type BankData, type BankMatch } from "./outside/central-banks.ts";
import { boeCurve, mpcAfter, pricedAfter, type Curve } from "./outside/ois-curves.ts";
import { fetchPmms, type PmmsRow } from "./outside/mortgage-rates.ts";
import { loadAaa, PAGE_URL as GAS_PAGE, type AaaNational } from "./outside/gas-prices.ts";
import { fetchTsa, type Day } from "./outside/tsa.ts";
import { nextFomcDecision, type FomcDecision } from "./outside/release-calendar.ts";
import { readReleaseCalendar } from "./outside/release-calendar-read.ts";
import { ENV as EIA_ENV, eiaStopStatus, loadEiaSeries, SERIES as EIA_SERIES, type EiaPoint, type EiaSeriesId } from "./outside/eia-energy.ts";
import { envKey, isStopStatus } from "./outside/env-key.ts";
import { ENV_ALIASES } from "./outside/env-alias.ts";
import { auctionsView, fetchAuctions, withDirectSales, type Auction, type AuctionsView, type DirectSale } from "./outside/treasury-auctions.ts";
import { nextBeaReleases, nextClaimsRelease, NO_BLS_SCHEDULE, type ClaimsRelease, type ReleaseLine } from "./outside/release-times.ts";
import type { OutsideReader } from "./outside/types.ts";
import { fetchFng, FNG_PAGE, type FngDay } from "./outside/crypto-sentiment.ts";
import { fetchFlows, FLOWS_URL, type FlowDay } from "./outside/etf-flows.ts";

/** How long one reader may take before its section falls back to what is kept. */
export const SECTION_TIMEOUT_MS = 9000;
/** How long a gathered result is served from memory. */
export const KEEP_MS = 30 * 60 * 1000;
/** How long a host that refused (403, 429, or a spent daily allowance) is left alone. */
export const PAUSE_MS = 24 * 3600 * 1000;

const HOUR = 3600 * 1000;

/** The sections whose last good answer is kept in kv. The Fed's meeting date is a table in the code and needs none. */
// sources3 (2026-12-20): "energyFred" is the same EIA price series as FRED republishes them, read through the owner's
// FRED key (api.stlouisfed.org) only while the EIA section beside it is not fresh. api.eia.gov has refused the deployed
// server since 2026-12-18 14:28 UTC (source watch), and a refusal pauses both EIA sections for a day, so a fallback
// inside their own read would never run. accuracy2 (2026-12-21): the weekly-stocks backup ("stocksFred") is gone. FRED
// does not carry EIA's weekly stocks (WCESTUS1, WGTSTUS1, WDISTUS1 all "missing" through the server's own key,
// commodities4 2026-12-20), so it could never fill and only made three failing FRED requests on each Macro gather.
export const SECTION_KEYS = ["nowcast", "bls", "claims", "yields", "banks", "boe", "mortgage", "gas", "tsa", "eia", "stocks", "auctions", "releases", "energyFred"] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

/** How old a kept answer may be before its source is asked again. Monthly and weekly figures are asked for rarely. */
export const FRESH_MS: Record<SectionKey, number> = {
  nowcast: KEEP_MS,
  bls: 6 * HOUR, // monthly figures; four requests a day at most, of the 25 allowed without a key
  claims: 3 * HOUR, // weekly
  yields: KEEP_MS,
  banks: KEEP_MS,
  boe: KEEP_MS,
  mortgage: KEEP_MS,
  gas: KEEP_MS,
  tsa: KEEP_MS,
  eia: 3 * HOUR,
  stocks: 6 * HOUR, // weekly
  auctions: 2 * HOUR,
  releases: 6 * HOUR,
  energyFred: 3 * HOUR,
};

/** The host behind a section, where this file makes the request itself and so sees a refusal. */
export const SECTION_HOST: Partial<Record<SectionKey, string>> = {
  bls: "api.bls.gov",
  claims: "oui.doleta.gov",
  auctions: "api.fiscaldata.treasury.gov",
  eia: "api.eia.gov",
  stocks: "api.eia.gov",
  energyFred: "api.stlouisfed.org",
};

/** FRED's copies of the EIA series these sections show (FRED's own series ids; same units as EIA's). */
export const FRED_ENERGY: Record<EiaSeriesId, string> = { gas: "GASREGW", diesel: "GASDESW", wti: "DCOILWTICO", brent: "DCOILBRENTEU", henryhub: "DHHNGSP" };
export const FRED_SOURCE = "FRED (St. Louis Fed), republishing EIA's series";
const fredPage = (id: string) => `https://fred.stlouisfed.org/series/${id}`;
/** FRED's series, newest first, as EIA points; at most the newest 15. Pure. */
export function fredToEia(points: ReadonlyArray<{ d: string; v: number }> | null | undefined): EiaPoint[] {
  return (points ?? []).filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.d) && Number.isFinite(p.v) && p.v > 0).map((p) => ({ period: p.d, value: p.v })).sort((a, b) => b.period.localeCompare(a.period)).slice(0, 15);
}

/**
 * After a read of a section with its own host failed (no figures, but no refusal either), how long before that host
 * is asked again. Without this a source that keeps failing would be asked every half hour by every instance; for the
 * Bureau of Labor Statistics that alone would spend its 25 key-less queries a day.
 */
export const RETRY_MS = 2 * HOUR;

export const storeKey = (section: SectionKey) => `macro-extra:${section}`;
export const pauseKey = (host: string) => `macro-extra:pause:${host}`;
export const triedKey = (section: SectionKey) => `macro-extra:tried:${section}`;
/** Bumped when the shape of what is kept changes, so an older shape is ignored instead of shown wrongly. */
const STORE_VERSION = 1;

/** The kv table, as far as this file needs it. Only keys beginning `macro-extra:` are read or written. */
export type MacroStore = {
  load: () => Promise<Map<string, unknown>>;
  save: (key: string, value: unknown) => Promise<void>;
};

const REAL_STORE: MacroStore = {
  async load() {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${"macro-extra:%"}`;
    return new Map(rows.map((row) => [row.key, typeof row.value === "string" ? safeJson(row.value) : row.value]));
  },
  async save(key, value) {
    if (!key.startsWith("macro-extra:")) return;
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  },
};

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** A store held in memory: for tests, and a stand-in when there is no database. */
export function memoryStore(initial: Record<string, unknown> = {}): MacroStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>(Object.entries(initial));
  return {
    data,
    load: async () => new Map([...data].map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])),
    save: async (key, value) => {
      data.set(key, JSON.parse(JSON.stringify(value)));
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The requests this file makes itself, so it can see a refusal: one each.
// ---------------------------------------------------------------------------------------------------------------

export type BlsBatch = { /** HTTP status; 0 when the request itself failed. */ status: number; /** The Bureau said the daily allowance is used up. */ limit: boolean; series: Record<string, BlsPoint[]> };

/**
 * Several Bureau of Labor Statistics series in ONE request, which the Bureau counts as one query. With BLS_API_KEY
 * set this is the registered v2 request (500 queries a day); with none it is the same POST to v1 (25 a day, up to 25
 * series each). The key travels in the request body only. Never throws.
 */
export async function fetchBlsBatch(seriesIds: string[], _now: number = Date.now(), fetcher: typeof fetch = fetch): Promise<BlsBatch> {
  try {
    const key = envKey(BLS_ENV);
    const res = await fetcher(key ? BLS_V2 : BLS_V1, {
      method: "POST",
      headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(key ? { seriesid: seriesIds, registrationkey: key } : { seriesid: seriesIds }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status !== 200) return { status: res.status, limit: false, series: {} };
    const json = (await res.json()) as { status?: unknown; message?: unknown };
    const series: Record<string, BlsPoint[]> = {};
    for (const id of seriesIds) {
      const points = parseBlsResponse(json, id);
      if (points) series[id] = points;
    }
    // The Bureau's refusal for a spent allowance comes as HTTP 200 with this status and a message naming the "daily
    // threshold". The message can repeat the key, so only this yes/no leaves the function.
    const messages = Array.isArray(json?.message) ? json.message.filter((m): m is string => typeof m === "string").join(" ") : "";
    const limit = json?.status === "REQUEST_NOT_PROCESSED" && /threshold|daily (?:limit|quer)|exceeded/i.test(messages);
    return { status: 200, limit, series };
  } catch {
    return { status: 0, limit: false, series: {} };
  }
}

const CLAIMS_REPORT = "https://oui.doleta.gov/unemploy/wkclaims/report.asp";

/**
 * pipeline9: the Labor Department's database ended on the week of 2026-11-21 when two later weeks were out, and FRED's
 * copy of the same series (ICSA, read through its own service with the site's key) had both. Weeks after the
 * database's newest are added from there and marked; a week the database holds is never replaced. The four-week
 * average of an added week is worked out from the four weeks listed. Oldest first, both ways.
 */
export function withLaterClaims(own: readonly ClaimsLine[], fred: ReadonlyArray<{ d: string; v: number }>): ClaimsLine[] {
  const out = [...own].sort((a, b) => a.weekEnded.localeCompare(b.weekEnded));
  for (const p of [...fred].sort((a, b) => a.d.localeCompare(b.d)).slice(-12)) {
    if (!finite(p.v) || p.v <= 0 || (out.length && p.d <= out[out.length - 1].weekEnded)) continue;
    out.push({ weekEnded: p.d, sa: p.v, sa4: null, via: "FRED" });
    const four = out.slice(-4);
    if (four.length === 4 && addDays(four[0].weekEnded, 21) === p.d) out[out.length - 1].sa4 = four.reduce((s, w) => s + w.sa, 0) / 4;
  }
  return out;
}

/** The Labor Department's weekly claims for this year and last: the same single request jobless-claims.ts makes, with the status kept. Never throws. */
export async function fetchClaims(now: number, fetcher: typeof fetch = fetch): Promise<{ status: number; weeks: ClaimsWeek[] }> {
  try {
    const y = new Date(now).getUTCFullYear();
    const body = new URLSearchParams({ level: "us", final_yr: String(y + 1), strtdate: String(y - 1), enddate: String(y), filetype: "xml" });
    const res = await fetcher(CLAIMS_REPORT, {
      method: "POST",
      headers: { "User-Agent": "PulseDesk/1.0", Accept: "application/xml, text/xml", "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status !== 200) return { status: res.status, weeks: [] };
    return { status: 200, weeks: parseClaimsXml(await res.text()) };
  } catch {
    return { status: 0, weeks: [] };
  }
}

export type StockId = "crude" | "gasoline" | "distillate";
/** The Energy Information Administration's weekly stock series (Weekly Petroleum Status Report), in thousand barrels. */
export const STOCK_SERIES: Record<StockId, { series: string; name: string }> = {
  crude: { series: "WCESTUS1", name: "Crude oil (not counting the government's emergency reserve)" },
  gasoline: { series: "WGTSTUS1", name: "Gasoline" },
  distillate: { series: "WDISTUS1", name: "Distillate (diesel and heating oil)" },
};
export const STOCKS_PAGE = "https://www.eia.gov/petroleum/supply/weekly/";
const STOCK_IDS: StockId[] = ["crude", "gasoline", "distillate"];

/** Rows of one weekly stock series, newest first, in thousand barrels. Rows in another unit are left out. */
export function parseEiaStocks(json: unknown, series: string): EiaPoint[] {
  const data = (json as { response?: { data?: unknown } } | null)?.response?.data;
  if (!Array.isArray(data)) return [];
  const out: EiaPoint[] = [];
  for (const raw of data) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as { period?: unknown; value?: unknown; series?: unknown; units?: unknown };
    if (r.series !== series) continue;
    if (typeof r.units === "string" && r.units.trim() && r.units.trim().toUpperCase() !== "MBBL") continue;
    if (typeof r.period !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.period)) continue;
    const v = typeof r.value === "number" ? r.value : typeof r.value === "string" && r.value.trim() !== "" ? Number(r.value) : NaN;
    if (!Number.isFinite(v) || v <= 0) continue;
    out.push({ period: r.period, value: v });
  }
  return out.sort((a, b) => b.period.localeCompare(a.period));
}

export type StocksBatch = { status: number; series: Partial<Record<StockId, EiaPoint[]>> };

/**
 * Weekly US stocks of crude oil, gasoline and distillate in ONE request (three series on one route). Needs the
 * EIA_API_KEY the price reader uses; with none set this returns null and makes no request. EIA takes its key in the
 * address only, so the address is built here, sent as a Request object, and never returned, kept or logged. Never throws.
 */
export async function fetchEiaStocks(_now: number = Date.now(), fetcher: typeof fetch = fetch): Promise<StocksBatch | null> {
  const key = envKey(EIA_ENV);
  if (!key) return null;
  try {
    const p = new URLSearchParams();
    p.set("api_key", key);
    p.set("frequency", "weekly");
    p.append("data[0]", "value");
    for (const id of STOCK_IDS) p.append("facets[series][]", STOCK_SERIES[id].series);
    p.set("sort[0][column]", "period");
    p.set("sort[0][direction]", "desc");
    p.set("offset", "0");
    p.set("length", "15");
    const req = new Request(`https://api.eia.gov/v2/petroleum/stoc/wstk/data/?${p.toString()}`, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(8000) });
    const res = await fetcher(req);
    if (res.status !== 200) return { status: res.status, series: {} };
    const json = await res.json();
    const series: StocksBatch["series"] = {};
    for (const id of STOCK_IDS) {
      const points = parseEiaStocks(json, STOCK_SERIES[id].series);
      if (points.length) series[id] = points;
    }
    return { status: 200, series };
  } catch {
    return { status: 0, series: {} };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The gathered result.
// ---------------------------------------------------------------------------------------------------------------

/** The readers, so a test can swap in fakes. */
export type MacroExtraDeps = {
  nowcast: (measure: Measure, now: number) => Promise<NowcastSummary | null>;
  /** All the series in one request. */
  bls: (seriesIds: string[], now: number) => Promise<BlsBatch>;
  claims: (now: number) => Promise<{ status: number; weeks: ClaimsWeek[] }>;
  yields: (year: number) => Promise<YieldRow[] | null>;
  bank: (match: BankMatch, now: number) => Promise<BankData | null>;
  curve: (now: number) => Promise<Curve | null>;
  pmms: () => Promise<PmmsRow[] | null>;
  aaa: (now: number) => Promise<AaaNational | null>;
  tsa: (now: number) => Promise<Day[]>;
  fomc: (now: number) => FomcDecision | null;
  eia: (id: EiaSeriesId, now: number) => Promise<EiaPoint[] | null>;
  /** audit12: the status that stopped the EIA reader (eia-energy.ts eiaStopStatus), so the section pauses on a refusal. */
  eiaStatus?: () => number | null;
  /** Weekly stocks in one request; null when no key is set. */
  stocks: (now: number) => Promise<StocksBatch | null>;
  auctions: (now: number) => Promise<{ status: number; rows: Auction[] | null }>;
  /** pipeline9: TreasuryDirect's newest sales as the Rates part last kept them (no request); null with none kept. */
  directSales?: () => Promise<DirectSale[] | null>;
  /** One FRED series, oldest first (the owner's key, api.stlouisfed.org); null with no key or no answer. Absent: no backup. */
  fred?: (id: string) => Promise<Array<{ d: string; v: number }> | null>;
  /** The site's existing release-schedule reader. */
  schedule: OutsideReader;
  /** Whether a key is set under this environment variable name. Never the key itself. */
  keySet: (env: string) => boolean;
  store: MacroStore;
  /** Per-reader time limit; the default is nine seconds. */
  timeoutMs?: number;
};

const REAL: MacroExtraDeps = {
  nowcast: fetchNowcastSummary,
  bls: fetchBlsBatch,
  claims: fetchClaims,
  yields: fetchYieldYear,
  bank: fetchBank,
  curve: boeCurve,
  pmms: fetchPmms,
  aaa: loadAaa,
  tsa: fetchTsa,
  fomc: nextFomcDecision,
  eia: (id, now) => loadEiaSeries(id, now),
  eiaStatus: () => eiaStopStatus(),
  stocks: fetchEiaStocks,
  auctions: fetchAuctions,
  directSales: async () => {
    const sql = await (await import("./db.ts")).getSql();
    const [row] = await sql<{ value: unknown }>`select value from kv where key = 'rates-extra:td-auctioned'`;
    const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { data?: unknown } | undefined;
    return Array.isArray(v?.data) ? (v.data as DirectSale[]) : null;
  },
  fred: async (id) => (await import("./fred.ts")).fredApiPoints(id),
  schedule: readReleaseCalendar,
  keySet: (env) => envKey(env) != null,
  store: REAL_STORE,
};

export type NowcastRow = { measure: Measure; year: number; /** 0 for January. */ month: number; values: Partial<Record<SeriesKey, number>> };
export type BlsLine = { topic: BlsMatch["topic"]; summary: BlsSummary | null; /** The last six monthly prints, newest first (Economy tab); absent on copies kept before 2026-12-07. */ prints?: Print[] };
/** One week's new claims. `via` is set on a week FRED's copy had before the Labor Department's database (pipeline9). */
export type ClaimsLine = { weekEnded: string; sa: number; sa4: number | null; via?: "FRED" };
export type YieldLine = { tenor: Tenor; now: number | null; weekAgo: number | null };
export type BankLine = { bank: Bank; name: string; rate: number | null; asOf: string | null; changed: { date: string; from: number; to: number } | null; overnight: { date: string; value: number } | null };
export type EiaLine = { id: EiaSeriesId; name: string; unit: string; page: string; latest: EiaPoint | null; prior: EiaPoint | null; /** Set when the figures are FRED's copy (sources3). */ via?: string };
/** One weekly stock figure, in thousand barrels, with the week before. */
export type StockLine = { id: StockId; name: string; latest: EiaPoint | null; prior: EiaPoint | null };
/** A key the owner sets on the host: the exact environment variable name, other names also accepted, and whether one is set. */
export type KeyState = { env: string; also: string[]; set: boolean };

export type SectionMeta = {
  /**
   * "fresh": read this time, or kept and still inside its refresh time. "stored": the source did not answer (or is
   * paused), and these are the kept figures from `readAt`. "none": nothing was ever kept.
   */
  state: "fresh" | "stored" | "none";
  /** When the figures shown were read (ISO), or null with none. */
  readAt: string | null;
  /** Set while the section's host is not being asked (ISO): it refused, or its daily allowance was used up. */
  pausedUntil: string | null;
  pauseWhy: "refused" | "limit" | null;
  /** The section's refresh time (FRESH_MS), so the page's as-of line can say when it is late (fresh1). */
  everyMs?: number;
  /** tabs26: past its refresh time and its source is being asked now, after this answer; what is shown is the kept copy.
   *  tabs30: no longer set. A page view never asks a source; the collector does (collectMacroExtra). */
  asking?: true;
  /** tabs30: past its refresh time; the collector's next read (every half hour) asks its source again. */
  due?: true;
  /** tabs30: the collector's last read of this section that failed (ISO), and the HTTP status it got (0: no answer). */
  failedAt?: string | null;
  failedStatus?: number | null;
};

type SectionData = {
  /** Cleveland Fed inflation nowcast: its running estimate of months not yet published. */
  nowcast: { asOf: string; rows: NowcastRow[] };
  /** Bureau of Labor Statistics: the last published CPI, core CPI, unemployment rate and payrolls. */
  bls: BlsLine[];
  /** Department of Labor: new weekly claims for unemployment pay, newest first. */
  claims: { page: string; weeks: ClaimsLine[] };
  /** US Treasury: its published yields, and the same a week earlier. */
  yields: { date: string; weekAgoDate: string | null; rows: YieldLine[] };
  /** Three central banks' own policy rates. */
  banks: BankLine[];
  /** What the Bank of England's own swap curve prices for the period after its next decision. */
  boe: { curveDate: string; decision: string; until: string; rate: number };
  /** Freddie Mac: the average 30-year mortgage rate, newest first. */
  mortgage: PmmsRow[];
  /** AAA: the national average price of regular gasoline. */
  gas: AaaNational & { page: string };
  /** TSA: people screened at US airport checkpoints, newest first, with the same weekday a year earlier. */
  tsa: Array<{ date: string; count: number; yearAgo: number | null }>;
  /** Energy Information Administration prices. Needs a key on the host; a line with no latest figure was not read. */
  eia: EiaLine[];
  /** Energy Information Administration weekly stocks of crude oil, gasoline and distillate. Needs the same key. */
  stocks: { page: string; lines: StockLine[]; /** Set on an older kept copy that was FRED's (sources3; no longer read since accuracy2). */ via?: string };
  /** FRED's copy of the energy prices, read only while the EIA section is not fresh (sources3). */
  energyFred: EiaLine[];
  /** US Treasury auctions: the newest results and the announced sales. */
  auctions: AuctionsView;
  /** Bureau of Economic Analysis: its next scheduled releases. */
  releases: ReleaseLine[];
};

export type MacroExtra = { [K in SectionKey]: SectionData[K] | null } & {
  /** When these were gathered (ISO). */
  at: string;
  /** The next scheduled Federal Reserve decision. */
  fomc: FomcDecision | null;
  /** The next weekly claims release, by the Labor Department's usual rule. */
  claimsRelease: ClaimsRelease | null;
  /** Why no release time is shown for the Bureau of Labor Statistics' figures. */
  blsScheduleNote: string;
  /** The keys that switch sections on: names only. */
  keys: { eia: KeyState; bls: KeyState };
  /** For each kept section: whether its figures are fresh or kept, when they were read, and any pause on its host. */
  meta: Record<SectionKey, SectionMeta>;
};

/** Runs one reader with a time limit. A throw, a rejection or a slow answer all give null. */
export async function fenced<T>(run: () => Promise<T> | T, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(run),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const BLS_LINES: BlsMatch[] = [
  { topic: "cpi", measure: "yoy", seriesId: SERIES_IDS.cpiNsa },
  { topic: "coreCpi", measure: "yoy", seriesId: SERIES_IDS.coreNsa },
  { topic: "unemployment", measure: null, seriesId: SERIES_IDS.unemployment },
  { topic: "payrolls", measure: null, seriesId: SERIES_IDS.payrolls },
];
const BANKS: BankMatch[] = [
  { bank: "boc", ecbRate: "dfr" },
  { bank: "ecb", ecbRate: "dfr" },
  { bank: "boe", ecbRate: "dfr" },
];
const TENORS: Tenor[] = ["2", "5", "10", "30"];
const EIA_IDS: EiaSeriesId[] = ["gas", "diesel", "wti", "brent", "henryhub"];

/** What a section's reader gives back: its figures, and the HTTP status where the request was made here. */
type Reading<T> = { data: T | null; status?: number; limit?: boolean };

type Kept = { readAt: string; data: unknown; /** The version of the parser that made it (parser-versions.ts); none = 1. */ pv?: number };
function readKept(raw: unknown): Kept | null {
  const v = raw as { v?: unknown; readAt?: unknown; data?: unknown; pv?: unknown } | null;
  if (!v || typeof v !== "object" || v.v !== STORE_VERSION || typeof v.readAt !== "string" || !Number.isFinite(Date.parse(v.readAt)) || v.data == null) return null;
  return { readAt: v.readAt, data: v.data, ...(typeof v.pv === "number" ? { pv: v.pv } : {}) };
}
type Pause = { until: string; why: "refused" | "limit" };
function readPause(raw: unknown, now: number): Pause | null {
  const v = raw as { until?: unknown; why?: unknown } | null;
  if (!v || typeof v !== "object" || typeof v.until !== "string") return null;
  const until = Date.parse(v.until);
  // A pause is a day at most: one written further ahead than that is not believed.
  if (!Number.isFinite(until) || until <= now || until - now > PAUSE_MS + HOUR) return null;
  return { until: v.until, why: v.why === "limit" ? "limit" : "refused" };
}

/** Moves an announced auction whose day has passed out of "upcoming", so a kept list never calls a past day upcoming. */
export function ageAuctions(view: AuctionsView, today: string): AuctionsView {
  const passed = view.upcoming.filter((a) => a.auctionDate < today);
  if (!passed.length) return view;
  return { ...view, upcoming: view.upcoming.filter((a) => a.auctionDate >= today), awaiting: [...passed.reverse(), ...view.awaiting] };
}

/** tabs26 `keptOnly`: ask no source; a section past its refresh time shows its kept copy, marked "stored" and `asking`. */
async function gather(now: number, deps: MacroExtraDeps, keptOnly = false): Promise<MacroExtra> {
  const ms = deps.timeoutMs ?? SECTION_TIMEOUT_MS;
  const today = utcDay(now);
  const year = Number(today.slice(0, 4));
  const kv = (await fenced(() => deps.store.load(), Math.min(ms, 4000))) ?? new Map<string, unknown>();
  const keep = (key: string, value: unknown) => fenced(() => deps.store.save(key, value), Math.min(ms, 4000));

  const nowcast = async (): Promise<Reading<SectionData["nowcast"]>> => {
    const both = await Promise.all((["mom", "yoy"] as Measure[]).map((measure) => fenced(() => deps.nowcast(measure, now), ms)));
    const rows: NowcastRow[] = [];
    let asOf = "";
    for (const summary of both) {
      if (!summary) continue;
      if (summary.asOf > asOf) asOf = summary.asOf;
      for (const t of summary.targets) {
        const values: Partial<Record<SeriesKey, number>> = {};
        for (const key of ["cpi", "coreCpi", "pce", "corePce"] as SeriesKey[]) if (finite(t.latest[key])) values[key] = t.latest[key];
        if (Object.keys(values).length) rows.push({ measure: summary.measure, year: t.year, month: t.month, values });
      }
    }
    return { data: rows.length ? { asOf, rows } : null };
  };

  const bls = async (): Promise<Reading<SectionData["bls"]>> => {
    const batch = await fenced(() => deps.bls(BLS_LINES.map((line) => line.seriesId), now), ms);
    const lines = BLS_LINES.map((match): BlsLine => {
      const points = batch?.series?.[match.seriesId];
      let summary: BlsSummary | null = null;
      try {
        summary = Array.isArray(points) ? summarise(match, points) : null;
      } catch {
        summary = null;
      }
      let prints: Print[] = [];
      try {
        prints = Array.isArray(points) ? lastPrints(match.topic, points, 6) : [];
      } catch {
        prints = [];
      }
      return { topic: match.topic, summary, prints };
    });
    return { data: lines.some((line) => line.summary) ? lines : null, status: batch?.status, limit: batch?.limit === true };
  };

  const claims = async (): Promise<Reading<SectionData["claims"]>> => {
    const got = await fenced(() => deps.claims(now), ms);
    const weeks = Array.isArray(got?.weeks) ? got.weeks : [];
    const own: ClaimsLine[] = weeks.filter((w): w is ClaimsWeek & { sa: number } => finite(w?.sa)).map((w) => ({ weekEnded: w.weekEnded, sa: w.sa, sa4: finite(w.sa4) ? w.sa4 : null }));
    // A host that turned the request down is not worked around: what is kept stays.
    if (!own.length && (got?.status == null || isStopStatus(got.status))) return { data: null, status: got?.status };
    const fred = deps.fred;
    const later = fred ? await fenced(() => fred("ICSA"), ms) : null;
    const out = withLaterClaims(own, Array.isArray(later) ? later : []).slice(-8).reverse();
    return { data: out.length ? { page: CLAIMS_PAGE, weeks: out } : null, status: got?.status };
  };

  const yields = async (): Promise<Reading<SectionData["yields"]>> => {
    let rows = (await fenced(() => deps.yields(year), ms)) ?? [];
    // In the first days of January this year's table is too short to look a week back.
    if (rows.length < 8) rows = [...((await fenced(() => deps.yields(year - 1), ms)) ?? []), ...rows];
    rows = [...rows].sort((a, b) => a.date.localeCompare(b.date));
    const latest = rows.at(-1);
    if (!latest) return { data: null };
    const cut = addDays(latest.date, -7);
    const before = rows.filter((r) => r.date <= cut).at(-1) ?? null;
    const lines = TENORS.map((tenor): YieldLine => ({ tenor, now: finite(latest.values[tenor]) ? latest.values[tenor]! : null, weekAgo: before && finite(before.values[tenor]) ? before.values[tenor]! : null }));
    return { data: lines.some((line) => line.now != null) ? { date: latest.date, weekAgoDate: before?.date ?? null, rows: lines } : null };
  };

  const banks = async (): Promise<Reading<SectionData["banks"]>> => {
    const lines = await Promise.all(
      BANKS.map(async (match): Promise<BankLine> => {
        const data = await fenced(() => deps.bank(match, now), ms);
        const last = data?.policy.at(-1);
        const overnight = data?.overnight.at(-1);
        let changed: BankLine["changed"] = null;
        try {
          changed = data ? lastChange(data.policy) : null;
        } catch {
          changed = null;
        }
        return { bank: match.bank, name: BANK_NAME[match.bank], rate: last && finite(last.value) ? last.value : null, asOf: last?.date ?? null, changed, overnight: overnight && finite(overnight.value) ? { date: overnight.date, value: overnight.value } : null };
      }),
    );
    return { data: lines.some((line) => line.rate != null) ? lines : null };
  };

  const boe = async (): Promise<Reading<SectionData["boe"]>> => {
    const curve = await fenced(() => deps.curve(now), ms);
    if (!curve || !curve.points?.length) return { data: null };
    // The first decision after both today and the curve's own date: the one the curve can still speak about.
    const decision = mpcAfter(today > curve.date ? today : curve.date);
    const priced = decision ? pricedAfter(curve, decision) : null;
    return { data: decision && priced && finite(priced.rate) ? { curveDate: curve.date, decision, until: priced.until, rate: priced.rate } : null };
  };

  const mortgage = async (): Promise<Reading<SectionData["mortgage"]>> => {
    const rows = await fenced(() => deps.pmms(), ms);
    const out = (rows ?? []).filter((r) => finite(r.rate30)).slice(-8).reverse();
    return { data: out.length ? out : null };
  };

  const gas = async (): Promise<Reading<SectionData["gas"]>> => {
    const read = await fenced(() => deps.aaa(now), ms);
    return { data: read && finite(read.current) ? { ...read, page: GAS_PAGE } : null };
  };

  const tsa = async (): Promise<Reading<SectionData["tsa"]>> => {
    const days = (await fenced(() => deps.tsa(now), ms)) ?? [];
    const by = new Map(days.map((d) => [d.date, d.count]));
    // 364 days back is the same weekday a year earlier, which is how travel counts are usually compared.
    const out = [...days].sort((a, b) => a.date.localeCompare(b.date)).slice(-7).reverse().map((d) => ({ date: d.date, count: d.count, yearAgo: by.get(addDays(d.date, -364)) ?? null }));
    return { data: out.length ? out : null };
  };

  const eia = async (): Promise<Reading<SectionData["eia"]>> => {
    const lines = await Promise.all(
      EIA_IDS.map(async (id): Promise<EiaLine> => {
        const points = await fenced(() => deps.eia(id, now), ms);
        const def = EIA_SERIES[id];
        return { id, name: def.name, unit: def.unit, page: def.page, latest: points?.[0] ?? null, prior: points?.[1] ?? null };
      }),
    );
    // audit12: the EIA reader keeps its refusal to itself (it returns null); without the status the section never paused,
    // and the header counted macro-extra:eia "late" for days while api.eia.gov answered 403 (source watch, since 12-19).
    const data = lines.some((line) => line.latest) ? lines : null;
    const status = data ? undefined : (deps.eiaStatus?.() ?? undefined);
    return { data, ...(status != null ? { status } : {}) };
  };

  const stocks = async (): Promise<Reading<SectionData["stocks"]>> => {
    const batch = await fenced(() => deps.stocks(now), ms);
    const ok = (p: EiaPoint | undefined): EiaPoint | null => (p && typeof p.period === "string" && finite(p.value) ? { period: p.period, value: p.value } : null);
    const lines = STOCK_IDS.map((id): StockLine => {
      const points = batch?.series?.[id];
      return { id, name: STOCK_SERIES[id].name, latest: ok(points?.[0]), prior: ok(points?.[1]) };
    });
    return { data: lines.some((line) => line.latest) ? { page: STOCKS_PAGE, lines } : null, status: batch?.status };
  };

  const energyFred = async (): Promise<Reading<SectionData["energyFred"]>> => {
    const fred = deps.fred;
    if (!fred) return { data: null };
    const lines = await Promise.all(
      EIA_IDS.map(async (id): Promise<EiaLine> => {
        const points = fredToEia(await fenced(() => fred(FRED_ENERGY[id]), ms));
        const def = EIA_SERIES[id];
        return { id, name: def.name, unit: def.unit, page: fredPage(FRED_ENERGY[id]), latest: points[0] ?? null, prior: points[1] ?? null, via: FRED_SOURCE };
      }),
    );
    return { data: lines.some((line) => line.latest) ? lines : null };
  };

  const auctions = async (): Promise<Reading<SectionData["auctions"]>> => {
    const got = await fenced(() => deps.auctions(now), ms);
    if (!Array.isArray(got?.rows)) return { data: null, status: got?.status };
    const direct = deps.directSales ? await fenced(deps.directSales, ms) : null;
    return { data: auctionsView(withDirectSales(got.rows, Array.isArray(direct) ? direct : []), today), status: got.status };
  };

  const releases = async (): Promise<Reading<SectionData["releases"]>> => {
    const lines = await nextBeaReleases(now, deps.schedule);
    return { data: lines.length ? lines : null };
  };

  /**
   * One section, start to finish: the kept answer if it is still fresh; otherwise one read, with the kept answer as
   * the fallback. Never throws.
   */
  const section = async <K extends SectionKey>(key: K, run: () => Promise<Reading<SectionData[K]>>): Promise<{ data: SectionData[K] | null; meta: SectionMeta }> => {
    const old = readKept(kv.get(storeKey(key)));
    const host = SECTION_HOST[key];
    let pause = host ? readPause(kv.get(pauseKey(host)), now) : null;
    // weak47: a short-wait host's refusal is held by the one gate for every reader (ingest/stored-pauses.ts), not here.
    if (pause?.why === "refused" && host && shortWait(host)) pause = null;
    const from = (state: SectionMeta["state"], readAt: string | null): SectionMeta => ({ state, readAt, pausedUntil: pause?.until ?? null, pauseWhy: pause?.why ?? null, everyMs: FRESH_MS[key] });
    const oldData = (old?.data ?? null) as SectionData[K] | null;
    const pv = old?.pv != null ? { pv: old.pv } : {};
    // e2e14: a copy an older version of its parser made is due early, in the collector's turn for it only (parser-reread.server.ts).
    const triedMs = Date.parse(String((kv.get(triedKey(key)) as { at?: unknown } | null | undefined)?.at));
    const reread = !!old && rereadDue(storeKey(key), { ...pv, at: Date.parse(old.readAt), triedAt: triedMs }, now);
    if (old && !reread && Math.abs(now - Date.parse(old.readAt)) < FRESH_MS[key]) return { data: oldData, meta: from("fresh", old.readAt) };
    const tried = host ? (kv.get(triedKey(key)) as { at?: unknown; status?: unknown } | null) : null;
    const triedAt = typeof tried?.at === "string" ? Date.parse(tried.at) : NaN;
    const triedStatus = typeof tried?.status === "number" && Number.isFinite(tried.status) ? tried.status : null;
    // tabs30: a kept copy past its refresh time, with why: paused, the last failed read and its status, or just due.
    const kept = (): SectionMeta => ({
      ...from(old ? "stored" : "none", old?.readAt ?? null),
      due: true,
      ...(Number.isFinite(triedAt) && (!old || triedAt > Date.parse(old.readAt)) ? { failedAt: new Date(triedAt).toISOString(), failedStatus: triedStatus } : {}),
    });
    if (pause) {
      // audit12: a copy kept while its host is paused says so (feed-cadence.ts reads "pausedAt"), so the header counts it
      // paused, not late, for the whole pause and not only the run that wrote it.
      const since = Date.parse(pause.until) - PAUSE_MS;
      const marked = Number((kv.get(storeKey(key)) as { pausedAt?: unknown } | null)?.pausedAt);
      if (!keptOnly && old && host && Number.isFinite(since) && !(Number.isFinite(marked) && marked >= since)) await keep(storeKey(key), { v: STORE_VERSION, readAt: old.readAt, at: Date.parse(old.readAt), data: old.data, ...pv, pausedAt: since });
      return { data: oldData, meta: kept() };
    }
    // A failed attempt inside the last two hours: leave the host alone and show what is kept.
    if (host && Number.isFinite(triedAt) && now - triedAt >= 0 && now - triedAt < RETRY_MS) return { data: oldData, meta: kept() };
    // tabs30: a page view asks no source. The collector's warm step (collectMacroExtra) reads every section when due.
    if (keptOnly) return { data: oldData, meta: kept() };
    // Fenced a second time as a whole, so a mistake in the shaping above cannot take the others down.
    const got = await fenced(run, ms * 2 + 1000);
    // tabs30: the status is kept with the time, so the card and timing=calendar can say why the read failed.
    if (host && got?.data == null) await keep(triedKey(key), { at: new Date(now).toISOString(), status: typeof got?.status === "number" && Number.isFinite(got.status) ? got.status : 0 });
    if (host && got && ((finite(got.status) && isStopStatus(got.status)) || got.limit)) {
      pause = { until: new Date(now + PAUSE_MS).toISOString(), why: got.limit ? "limit" : "refused" };
      if (!(pause.why === "refused" && shortWait(host))) await keep(pauseKey(host), pause);
      // tabs30: the kept copy says so too (feed-cadence.ts reads "pausedAt"), so the health page names it paused, not late.
      if (old && got?.data == null) await keep(storeKey(key), { v: STORE_VERSION, readAt: old.readAt, at: Date.parse(old.readAt), data: old.data, ...pv, pausedAt: now });
    }
    if (got?.data != null) {
      const readAt = new Date(now).toISOString();
      // tabs30: `at` (ms) is the read time the collector's warm step and the feeds health page read (feed-cadence.ts).
      await keep(storeKey(key), { v: STORE_VERSION, readAt, at: now, pv: parserVersion(storeKey(key)), data: got.data });
      return { data: got.data, meta: from("fresh", readAt) };
    }
    return { data: oldData, meta: from(old ? "stored" : "none", old?.readAt ?? null) };
  };

  const none = <K extends SectionKey>(_key: K): { data: SectionData[K] | null; meta: SectionMeta } => ({ data: null, meta: { state: "none", readAt: null, pausedUntil: null, pauseWhy: null } });
  const safe = async <K extends SectionKey>(key: K, run: () => Promise<Reading<SectionData[K]>>) => {
    try {
      return await section(key, run);
    } catch {
      return none(key);
    }
  };

  const [n, b, c, y, k, o, m, g, t, e, s, a, r, f] = await Promise.all([
    safe("nowcast", nowcast),
    safe("bls", bls),
    safe("claims", claims),
    safe("yields", yields),
    safe("banks", banks),
    safe("boe", boe),
    safe("mortgage", mortgage),
    safe("gas", gas),
    safe("tsa", tsa),
    safe("eia", eia),
    safe("stocks", stocks),
    safe("auctions", auctions),
    safe("releases", releases),
    fenced(() => deps.fomc(now), ms),
  ]);
  // The backups, only while the EIA section beside each is not fresh (refused, paused, failing or never read).
  const ef = e.meta.state === "fresh" ? none("energyFred") : await safe("energyFred", energyFred);
  const newest = (rows: ReadonlyArray<{ latest: EiaPoint | null }> | null | undefined) => (rows ?? []).map((r) => r.latest?.period ?? "").sort().at(-1) ?? "";
  const useEf = ef.data != null && newest(ef.data) >= newest(e.data);

  const keyState = (env: string): KeyState => {
    let set = false;
    try {
      set = deps.keySet(env) === true;
    } catch {
      set = false;
    }
    return { env, also: [...(ENV_ALIASES[env] ?? [])], set };
  };
  // A kept release time that has since passed is no longer "next".
  const ahead = (r.data ?? []).filter((line) => !line.at || Date.parse(line.at) > now);
  let claimsRelease: ClaimsRelease | null = null;
  try {
    claimsRelease = nextClaimsRelease(now);
  } catch {
    claimsRelease = null;
  }

  return {
    at: new Date(now).toISOString(),
    nowcast: n.data,
    bls: b.data,
    claims: c.data,
    yields: y.data,
    banks: k.data,
    boe: o.data,
    mortgage: m.data,
    gas: g.data,
    tsa: t.data,
    eia: useEf ? ef.data : e.data,
    stocks: s.data,
    energyFred: ef.data,
    auctions: a.data ? ageAuctions(a.data, today) : null,
    releases: ahead.length ? ahead : null,
    fomc: f,
    claimsRelease,
    blsScheduleNote: NO_BLS_SCHEDULE,
    keys: { eia: keyState(EIA_ENV), bls: keyState(BLS_ENV) },
    meta: { nowcast: n.meta, bls: b.meta, claims: c.meta, yields: y.meta, banks: k.meta, boe: o.meta, mortgage: m.meta, gas: g.meta, tsa: t.meta, eia: useEf ? ef.meta : e.meta, stocks: s.meta, auctions: a.meta, releases: r.meta, energyFred: ef.meta },
  };
}

let kept: { at: number; data: MacroExtra } | null = null;
let inFlight: Promise<MacroExtra> | null = null;

/** Test hook: forget what is kept in memory. */
export function resetMacroExtraForTests(): void {
  kept = null;
  inFlight = null;
  keptMood = null;
}

/**
 * Every outside figure for the Macro tab, read side by side. Never throws: a reader that fails or takes over nine
 * seconds leaves its own section on the figures kept from its last good read, or null if there never was one.
 * Served from memory for thirty minutes once any section has figures.
 */
export async function loadMacroExtra(now: number = Date.now(), deps: MacroExtraDeps = REAL): Promise<MacroExtra> {
  if (kept && Math.abs(now - kept.at) < KEEP_MS) return kept.data;
  if (inFlight) return inFlight;
  const run = (async () => {
    const data = await gather(now, deps);
    // The Fed's date and the claims release rule come from the code, so they do not count as a reader having answered.
    const answered = SECTION_KEYS.some((key) => data[key] != null);
    if (answered) kept = { at: now, data };
    return data;
  })();
  inFlight = run;
  try {
    return await run;
  } finally {
    if (inFlight === run) inFlight = null;
  }
}

/**
 * The answer a page waits for (tabs26; tabs30: never a page view's read). Every section comes from its kept copy with
 * the time it was read; a copy past its refresh time is marked "stored" and `due`, with the pause or failed read that
 * explains it. No outside source is asked, during the answer or after it: the collector's warm step reads them
 * (collectMacroExtra, every half hour). Before tabs30 a stale copy started a full read behind the answer, so the
 * figures were as fresh as the last visit: 7 hours old on 2026-12-22 at 13:30 UTC after a night with no visits.
 */
export async function loadMacroExtraPage(now: number = Date.now(), deps: MacroExtraDeps = REAL): Promise<MacroExtra> {
  return gather(now, deps, true);
}

/**
 * tabs30: the collector's read (feed-warm.server.ts job "macro extra", feeds lane, every half hour in the database
 * window): every section past its refresh time asks its source once, under the same pause and retry rules as before.
 * Returns one line for the run log.
 */
export async function collectMacroExtra(now: number = Date.now(), deps: MacroExtraDeps = REAL): Promise<string> {
  resetMemoryForCollect();
  const data = await loadMacroExtra(now, deps);
  const by = (state: SectionMeta["state"]) => SECTION_KEYS.filter((k) => data.meta[k].state === state);
  const stored = by("stored");
  const none = by("none");
  return `macro extra: ${by("fresh").length} fresh${stored.length ? `, kept (not read): ${stored.join(", ")}` : ""}${none.length ? `, never read: ${none.join(", ")}` : ""}`;
}

/** The collector must not be answered from an instance's half-hour memory: it is there to read. */
function resetMemoryForCollect(): void {
  kept = null;
}

// ---------------------------------------------------------------------------------------------------------------
// Crypto tab: the mood index and the money going in and out of the US bitcoin funds.
// ---------------------------------------------------------------------------------------------------------------

export type CryptoMoodDeps = { fng: (now: number) => Promise<FngDay[]>; flows: (now: number) => Promise<FlowDay[]>; timeoutMs?: number };
export type CryptoMood = {
  at: string;
  /** alternative.me's Crypto Fear & Greed Index, newest first, up to 31 days. 0 is extreme fear, 100 extreme greed. */
  fng: { page: string; days: FngDay[] } | null;
  /** Net money into (+) or out of (−) each US spot bitcoin fund, in millions of dollars, newest first, up to 10 days. */
  flows: { page: string; funds: string[]; days: FlowDay[] } | null;
};

const REAL_MOOD: CryptoMoodDeps = { fng: fetchFng, flows: fetchFlows };
let keptMood: { at: number; data: CryptoMood } | null = null;

/** The two outside crypto readings. Never throws; a failed or slow reader leaves its section null. Kept thirty minutes. */
export async function loadCryptoMood(now: number = Date.now(), deps: CryptoMoodDeps = REAL_MOOD): Promise<CryptoMood> {
  if (keptMood && Math.abs(now - keptMood.at) < KEEP_MS) return keptMood.data;
  const ms = deps.timeoutMs ?? SECTION_TIMEOUT_MS;
  const [fng, flows] = await Promise.all([fenced(() => deps.fng(now), ms), fenced(() => deps.flows(now), ms)]);
  const days = (fng ?? []).filter((d) => finite(d.value) && finite(d.time)).slice(0, 31);
  const flowDays = (flows ?? []).filter((d) => finite(d.total)).slice(0, 10);
  const funds = [...new Set(flowDays.flatMap((d) => Object.keys(d.byFund)))];
  const data: CryptoMood = {
    at: new Date(now).toISOString(),
    fng: days.length ? { page: FNG_PAGE, days } : null,
    flows: flowDays.length ? { page: FLOWS_URL, funds, days: flowDays } : null,
  };
  if (data.fng || data.flows) keptMood = { at: now, data };
  return data;
}
