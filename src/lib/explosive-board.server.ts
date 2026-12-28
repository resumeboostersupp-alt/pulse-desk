// "Explosive stocks & assets": the collector step, the grader and the loader. The arithmetic is in explosive-board.ts.
// Register entry 2026-12-08-explosive-board-forward-v2 (board-v2). Its first version, 2026-12-06-explosive-board-forward
// (board-v1), is paused: it named Nasdaq's listing feed and earnings calendar, and api.nasdaq.com refused the site on
// 2026-12-08 and is gated. board-v1 records stay in the table and are never graded into the board-v2 tally.
//
// NEVER READ ON A PAGE VIEW. The page reads one kv row ("explosive-board", with the tally beside it) in one query. The
// board is rebuilt by the collector from what is stored, and the last good board is kept until a new one is built.
//
// WHO IS READ, AND WHEN (collector step "explosive board", time-budgeted, resumable through kv "explosive-board-stage";
// only between 20 minutes after a session's close and 13:30 UTC on the next session):
//  - THE LISTING, once per session, through ONE function: day-listing.server.ts dayListing(). It is built from what
//    the nightly scan and the wider scan already kept of Yahoo's spark feed (regular-session close, the close before
//    it, all-exchange volume: kv "day-quotes") joined with the listing master (Nasdaq Trader's symbol files) and the
//    site's two stock lists (sector, industry, market value). It waits for the wider scan to page through the listing
//    master (several collector runs after the close), or for 04:00 UTC, and is used only when 90% of the site's lists
//    have a close and a volume for the session. Of its own it asks Yahoo for the few list symbols neither scan reads
//    (at most 15 spark requests) and, as a cross-check no rule reads, Alpaca's IEX snapshots (at most 80 requests).
//    api.nasdaq.com is never asked.
//  - THE EARNINGS CALENDAR: from the store only. The catalysts step keeps the whole-market calendar (kv
//    "catalysts-calendar"; Alpha Vantage's EARNINGS_CALENDAR since 2026-12-08); this step copies its days into kv
//    "explosive-board-earnings" on every pass so the session before D is still at hand after the store moves on.
//  - query1.finance.yahoo.com: one daily chart (range 2y) for each stock on the shortlist (50 per price band), one
//    request at a time with a 1.5 s pause, at most the step's budget a pass. A 403, 418, 429, 451 or a web page stops
//    the step's Yahoo reads for 24 hours (kv "explosive-board-yahoo-refusal"); the refusals other readers of the host
//    keep ("cheap-refusal", "explosive-forward-refusal", "breakout-forward-refusal", "exploder-forward-refusal") are
//    honoured for 24 hours too.
//  - feeds.finance.yahoo.com: the per-company headline feed for shortlisted stocks with no stored read in 24 hours, at
//    most 25 a pass, 1 s apart, kept in kv "explosive-news:<SYMBOL>" (the shape sentiment.server.ts keeps). Honours and
//    writes the shared "cheap-growth-refusal" record's entry for that host (stop until a person clears it).
// Everything else is read from the store: FINRA short interest, the Reg SHO list, the OCC day, headline reads of the
// sentiment and Under $10 readers, company figures of both figure readers, and the asset feeds' kv copies.
//
// GRADER (step "grade explosive board"): for written sessions past their due time, Yahoo's spark feed (range 6mo,
// 20 symbols a request, 1 s apart) for the session's arm and panel stocks and the asset charts; progress in kv
// "explosive-board-grade-stage"; the tally in kv "explosive-board-tally".
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import { parseYahooBars } from "./breakout-rules.ts";
import { businessNote, noteSentence, type NoteFigures } from "./business-note.ts";
import { computeFacts, parseYahooRss } from "./cheap-growth.ts";
import { addSeen, mediaFactor, n24Of, newestRecord, optionsFactor, rankDay, type MediaRecord } from "./sentiment.ts";
import { addDays, lastClosedSession, nextSession } from "./nyse-calendar.ts";
import { afterClose, SETTLE_MINUTES } from "./collector-rules.ts";
import { cashPile } from "./cash-pile.ts";
import { listingMarkets } from "./explosive-board.ts";
import { stockBarFeatures } from "./explosive4.ts";
import { loadReported } from "./financials-fresh.server.ts";
import { newerReported, reportedOf, type Reported } from "./financials-fresh.ts";
import { figuresFor, growthCoverage } from "./growth-any.server.ts";
import { checkAgainstIex, dayListing } from "./day-listing.server.ts";
import { earningsFromKept, iexCheckText, keepEarnings, type EarningsKept } from "./day-listing.ts";
import {
  ASSETS,
  BANDS,
  BOARD,
  addVolumes,
  bandOf,
  barRead,
  boardRow,
  boardTally,
  buildAssets,
  dueAt,
  earningsDays,
  eligible,
  giveUpAt,
  inPanel,
  keepRows,
  labelsAfter,
  shortlist,
  siteSymbol,
  storedRelVol,
  universeOf,
  type AssetInputs,
  type AssetRead,
  type Band,
  type BarRead,
  type BoardDay,
  type BoardRow,
  type BoardTally,
  type DayOutcome,
  type HealthCell,
  type ListingRow,
  type MediaCell,
  type OptionsCell,
  type PreRead,
  type UniverseMarket,
  type VolStore,
} from "./explosive-board.ts";

export const BOARD_KEY = "explosive-board";
export const TALLY_KEY = "explosive-board-tally";
export const STAGE_KEY = "explosive-board-stage";
export const LISTING_KEY = "explosive-board-listing";
/**
 * The listing's volumes for the last 25 sessions. A new key from board-v2: the volumes board-v1 stored under
 * "explosive-board-vols" are not carried over, because the one Nasdaq read that could be checked (stored as session
 * 2026-12-07, read 28 minutes after that close) held the session BEFORE's figures (research/movers-parity.md).
 */
export const VOLS_KEY = "explosive-board-vols-v2";
export const GRADE_STAGE_KEY = "explosive-board-grade-stage";
export const EARNINGS_KEY = "explosive-board-earnings";
const CALENDAR_KEY = "catalysts-calendar";
export const YAHOO_REFUSAL_KEY = "explosive-board-yahoo-refusal";
export const NEWS_PREFIX = "explosive-news:";
export const DAY_KIND = "explosive-board-day";
/** The record waits for session D's OCC file until this time (UTC) on the calendar day after D. */
const OCC_WAIT_UTC = "04:00:00Z";
const OTHER_YAHOO_REFUSALS = ["cheap-refusal", "explosive-forward-refusal", "breakout-forward-refusal", "exploder-forward-refusal", "swing-yahoo-refusal"];
const SHARED_REFUSAL_KEY = "cheap-growth-refusal";
const YAHOO = "query1.finance.yahoo.com";
const RSS = "feeds.finance.yahoo.com";
const YAHOO_HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const RSS_HEADERS = { Accept: "application/rss+xml, application/xml, text/xml", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
const REFUSED = new Set([403, 418, 429, 451]);
const DAY_MS = 86400_000;
const CHART_PAUSE_MS = 1500;
const NEWS_PAUSE_MS = 1000;
const MAX_NEWS = 25;
const REBUILD_MS = 3 * 3600_000;
/** The window for session D's reads shuts at 13:30 UTC on the next session (before any US open of the year). */
const SHUTS_UTC = "T13:30:00.000Z";

export type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
export type BoardDeps = {
  fetch?: Fetcher;
  pauseMs?: number;
  /** The universe (default: the site's two stock lists). */
  markets?: ReadonlyArray<UniverseMarket>;
  /** The list the options ranking is made over (default: the $100 million list, as the tested ranking). */
  ranked?: readonly string[];
  shortReadings?: (symbols: readonly string[]) => Promise<Map<string, { daysToCover: number | null; date: string; change: number | null }>>;
  perBand?: number;
  minListingRows?: number;
  /** The listing master's rows and the nightly scan's symbols (tests hand in small ones; default: the stored ones). */
  directory?: ReadonlyArray<readonly [string, string, string, string, 0 | 1]>;
  mainScan?: ReadonlySet<string>;
  /** The Alpaca cross-check's keys and fetch (tests; default: the server's keys, null when unset). */
  iex?: { fetch?: typeof fetch; keys?: { id: string; secret: string } | null };
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

export class Refused extends Error {
  readonly status: number;
  readonly host: string;
  constructor(host: string, status: number) {
    super(`${host} refused (${status})`);
    this.status = status;
    this.host = host;
  }
}

async function getJson(fetcher: Fetcher, host: string, url: string, headers: Record<string, string>, ms = 15_000): Promise<unknown | null> {
  const res = await fetcher(url, { headers, signal: AbortSignal.timeout(ms) });
  const type = res.headers.get("content-type") ?? "";
  if (REFUSED.has(res.status) || /text\/html/i.test(type)) {
    await res.body?.cancel().catch(() => undefined);
    throw new Refused(host, res.status);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  return res.json();
}

// ------------------------------------------------------------------ lists

let marketsMemo: Promise<UniverseMarket[]> | null = null;
function siteMarkets(): Promise<UniverseMarket[]> {
  marketsMemo ??= Promise.all([import("./cheap-universe-data.ts"), import("./universe-data.ts")]).then(([{ cheapUniverse }, { universe }]) => [...universeOf([cheapUniverse.markets, universe.markets]).values()]);
  return marketsMemo;
}
let rankedMemo: Promise<string[]> | null = null;
function rankedList(): Promise<string[]> {
  rankedMemo ??= import("./cheap-universe-data.ts").then(({ cheapUniverse }) => cheapUniverse.markets.map((m) => m.s.toUpperCase()));
  return rankedMemo;
}

// ------------------------------------------------------------------ refusals

export async function yahooStop(sql: Sql, nowMs: number): Promise<string | null> {
  for (const k of [YAHOO_REFUSAL_KEY, ...OTHER_YAHOO_REFUSALS]) {
    const v = await kvGet<{ at?: string; status?: number }>(sql, k);
    if (v?.at && nowMs - Date.parse(v.at) < DAY_MS) return `${YAHOO} refused ${k === YAHOO_REFUSAL_KEY ? "this step" : "another reader"} (${v.status ?? "?"}) within the last day`;
  }
  return null;
}

async function rssStop(sql: Sql): Promise<boolean> {
  const all = await kvGet<Record<string, unknown>>(sql, SHARED_REFUSAL_KEY);
  return !!all && typeof all === "object" && !!all[RSS];
}

async function noteRssRefusal(sql: Sql, status: number, at: string): Promise<void> {
  const all = (await kvGet<Record<string, unknown>>(sql, SHARED_REFUSAL_KEY)) ?? {};
  if (!all[RSS]) await kvSet(sql, SHARED_REFUSAL_KEY, { ...all, [RSS]: { status, at } });
}

// ------------------------------------------------------------------ the stage

/** The stored listing. `source` and the seventh cell (the listing's own name) are there from board-v2 (2026-12-08). */
type Listing = { day: string; readAt: string; source?: string; rows: Record<string, [price: number, chg: number | null, vol: number | null, cap: number | null, sec: string, ind: string, name?: string, chgNote?: string]> };

type Stage = {
  day: string;
  shutsAt: string;
  listingOk: boolean;
  listingAt: string | null;
  listingTries: number;
  listingNote: string | null;
  /** Where the listing came from, in words, and the Alpaca (IEX) cross-check's sentence (board-v2). */
  listingSource?: string | null;
  listingCheck?: string | null;
  /** False while stocks outside the site's lists are still to be added (the wider scan has not finished). */
  listingWhole?: boolean;
  earningsSource?: string | null;
  earnings: Record<string, string> | null;
  earningsNote: string | null;
  list: string[];
  cursor: number;
  bars: Record<string, BarRead>;
  failed: string[];
  yahooNote: string | null;
  newsCursor: number;
  newsNote: string | null;
  built: boolean;
  recordNote: string | null;
};

export const windowFor = (day: string) => `${nextSession(day)}${SHUTS_UTC}`;

/** Session D for a run at `nowMs`, when its read window is open; null otherwise. */
export function sessionWindow(nowMs: number): { day: string; shutsAt: string } | null {
  if (!afterClose(nowMs)) return null;
  const day = lastClosedSession(nowMs, SETTLE_MINUTES);
  const shutsAt = windowFor(day);
  return nowMs < Date.parse(shutsAt) ? { day, shutsAt } : null;
}

/**
 * Session D's listing through dayListing() (day-listing.server.ts), kept in kv in the shape every reader of
 * "explosive-board-listing" already takes. `ready: false` means it only waits for the nightly scans: not a failed try.
 */
const listingDeps = (fetcher: Fetcher, deps: BoardDeps, yahooStopped: string | null) => ({ fetch: fetcher, pauseMs: deps.pauseMs, markets: deps.markets, directory: deps.directory, mainScan: deps.mainScan, yahooStop: yahooStopped, minRows: deps.minListingRows });
const sourceLine = (got: { source: string; counts: { rows: number; listHave: number; listWant: number } }, rows: number) => `${got.source}; ${rows.toLocaleString("en-US")} stocks, ${got.counts.listHave.toLocaleString("en-US")} of the site's ${got.counts.listWant.toLocaleString("en-US")} list stocks`;
const compactRow = (r: ListingRow): Listing["rows"][string] => {
  const name = r.name.slice(0, 80);
  return r.chgNote ? [r.price, r.chg, r.vol, r.cap, r.sec, r.ind, name, r.chgNote] : [r.price, r.chg, r.vol, r.cap, r.sec, r.ind, name];
};

async function readListing(sql: Sql, fetcher: Fetcher, day: string, now: Date, deps: BoardDeps, yahooStopped: string | null): Promise<{ ok: boolean; ready: boolean; whole: boolean; note: string | null; source: string; rows: Map<string, ListingRow> | null }> {
  try {
    const got = await dayListing(sql, day, now, listingDeps(fetcher, deps, yahooStopped));
    if (!got.ok || !got.rows) return { ok: false, ready: got.ready, whole: got.whole, note: got.note ?? "the listing was not built", source: got.source, rows: null };
    const compact: Listing = { day, readAt: now.toISOString(), source: got.source, rows: {} };
    for (const [s, r] of got.rows) compact.rows[s] = compactRow(r);
    await kvSet(sql, LISTING_KEY, compact);
    return { ok: true, ready: true, whole: got.whole, note: got.note, source: sourceLine(got, got.rows.size), rows: got.rows };
  } catch (e) {
    return { ok: false, ready: true, whole: true, note: `listing failed: ${e instanceof Error ? e.message : "unknown"}`, source: "", rows: null };
  }
}

/**
 * A listing built as soon as the site's list stocks were in (day-listing.ts readiness) is topped up once the wider
 * scan has finished: stocks OUTSIDE what is stored are added (display rows only). A stored row is never changed, so
 * the figures the shortlist and the record were drawn from stay as they were first read.
 */
async function topUpListing(sql: Sql, fetcher: Fetcher, stage: Stage, now: Date, deps: BoardDeps): Promise<string | null> {
  try {
    const got = await dayListing(sql, stage.day, now, listingDeps(fetcher, deps, "the top-up asks nobody"));
    if (!got.whole) return null;
    stage.listingWhole = true;
    const stored = await kvGet<Listing>(sql, LISTING_KEY);
    if (!got.ok || !got.rows || stored?.day !== stage.day) return null;
    let added = 0;
    for (const [s, r] of got.rows) {
      if (stored.rows[s]) continue;
      stored.rows[s] = compactRow(r);
      added++;
    }
    if (added) await kvSet(sql, LISTING_KEY, stored);
    stage.listingSource = sourceLine(got, Object.keys(stored.rows).length);
    stage.listingNote = null;
    return `listing topped up: ${added} stocks outside the lists added`;
  } catch {
    return null;
  }
}

/** The stored whole-market earnings calendar's days, copied into this step's own kept row (no outside read). */
async function keepCalendar(sql: Sql, now: Date): Promise<EarningsKept | null> {
  try {
    const [store, kept] = await Promise.all([kvGet<{ days?: Record<string, { ok?: boolean; rows?: unknown[] }>; source?: string }>(sql, CALENDAR_KEY), kvGet<EarningsKept>(sql, EARNINGS_KEY)]);
    if (!store && !kept) return null;
    const next = keepEarnings(kept, store, now.toISOString().slice(0, 10), now.toISOString());
    if (JSON.stringify(next.days) !== JSON.stringify(kept?.days ?? null)) await kvSet(sql, EARNINGS_KEY, next);
    return next;
  } catch {
    return null;
  }
}

/** Report days for session D from the kept calendar: D's previous session through the fifth session after D. */
function readEarnings(kept: EarningsKept | null, day: string): { dates: Record<string, string> | null; note: string | null; source: string | null } {
  const want = earningsDays(day);
  const got = earningsFromKept(kept, want, day);
  const source = kept?.source ?? (kept ? "Nasdaq earnings calendar (stored before 2026-12-08)" : null);
  if (!got.have) return { dates: null, note: "no stored earnings calendar covers this session", source };
  return { dates: got.dates, note: got.missing.length ? `the stored calendar has no read for ${got.missing.join(", ")}` : null, source };
}

// ------------------------------------------------------------------ stored reads for every row

type ShortMap = Map<string, { daysToCover: number | null; date: string; change: number | null }>;

async function shortFor(symbols: readonly string[], deps: BoardDeps): Promise<ShortMap> {
  try {
    if (deps.shortReadings) return await deps.shortReadings(symbols);
    return (await (await import("./short-interest.server.ts")).readingsFor(symbols)) as unknown as ShortMap;
  } catch {
    return new Map();
  }
}

async function regShoList(sql: Sql): Promise<{ day: string | null; set: Set<string> | null }> {
  const store = await kvGet<{ data?: { day?: string; rows?: Array<{ symbol?: string }> } | null }>(sql, "feed:sweep-regsho").catch(() => null);
  const rows = store?.data?.rows;
  if (!Array.isArray(rows)) return { day: null, set: null };
  return { day: store?.data?.day ?? null, set: new Set(rows.map((r) => siteSymbol(String(r?.symbol ?? ""))).filter(Boolean)) };
}

async function optionsCells(sql: Sql, symbols: readonly string[], deps: BoardDeps): Promise<{ day: string | null; cells: Map<string, OptionsCell> }> {
  const cells = new Map<string, OptionsCell>();
  try {
    const { latestOcc } = await import("./sentiment.server.ts");
    const occ = await latestOcc(sql);
    if (!occ) return { day: null, cells };
    const ranks = rankDay(occ.v, deps.ranked ?? (await rankedList()));
    for (const s of symbols) {
      const f = optionsFactor(ranks.get(s), occ.day);
      cells.set(s, { label: f.label, pct: f.pct, share: f.share, calls: f.calls, puts: f.puts, topFifth: f.topFifth, day: f.day });
    }
    return { day: occ.day, cells };
  } catch {
    return { day: null, cells };
  }
}

const MEDIA_PREFIXES = ["sentiment-news:", "cheap-growth-news:", NEWS_PREFIX];

async function mediaRecords(sql: Sql, symbols: readonly string[]): Promise<Map<string, MediaRecord>> {
  const out = new Map<string, MediaRecord>();
  const want = [...new Set(symbols)];
  if (!want.length) return out;
  const keys = want.flatMap((s) => MEDIA_PREFIXES.map((p) => `${p}${s}`));
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
  for (const r of rows) {
    const p = MEDIA_PREFIXES.find((x) => r.key.startsWith(x))!;
    const s = r.key.slice(p.length);
    out.set(s, newestRecord(out.get(s), asJson<MediaRecord>(r.value)) ?? out.get(s)!);
  }
  return out;
}

function mediaCell(rec: MediaRecord | undefined): MediaCell | null {
  if (!rec) return null;
  const m = mediaFactor(rec);
  return { tone: m.tone, count: m.count, net: m.net, attention: m.attention, n24: m.n24, usual24: m.usual24, readAt: m.readAt };
}

function healthCell(symbol: string, name: string, day: string, market: { sec: string; ind: string; cap: number } | null, got: { stored: { readAt: string; status: "ok" | "none" | "error"; figures: NoteFigures | null }; from: "under-10" | "any-price" | "sec-filings" } | undefined, rep: Reported | null = null): HealthCell | null {
  if (!got) return null;
  const note = businessNote({ symbol, name, day, market, stored: got.stored, news: null });
  const f = got.stored.figures ? computeFacts(got.stored.figures, day) : null;
  const sound = note.status === "ok" && f != null;
  return {
    status: note.status,
    revenue: sound ? f!.revenue : null,
    quarterEnd: f?.latestEnd ?? null,
    yoy: sound && !f!.firstRevenue ? f!.yoy : null,
    rises: sound ? f!.rises : null,
    steps: sound ? f!.steps : null,
    ttm: sound ? f!.ttm : null,
    cash: f?.cash ?? null,
    burn: f?.burn ?? null,
    runway: f?.runway ?? null,
    noBurn: f ? f.noBurn : null,
    ageDays: f?.ageDays ?? null,
    note: noteSentence(note),
    cautions: note.cautions,
    readAt: got.stored.readAt,
    from: got.from,
    pile: cashPile(got.stored.figures?.flows ?? (got.stored.figures?.balance ? [got.stored.figures.balance] : null), day),
    newerReported: newerReported(f?.latestEnd ?? got.stored.figures?.balance?.end ?? null, rep, day),
  };
}

// ------------------------------------------------------------------ the assets

const ASSET_FEEDS: Record<keyof AssetInputs, string> = {
  mm: "feed:sweep-cftc-mm",
  tff: "feed:sweep2-tff",
  krakenOi: "feed:sweep-kraken-oi",
  kraken: "feed:kraken-futures",
  etf: "feed:tftc-etf-flows",
  stables: "feed:sweep2-llama-stables",
  liq: "feed:sweep2-okx-liq",
  basis: "feed:sweep2-deribit-basis",
  funding: "feed:hyperliquid-funding",
  drought: "feed:sweep-usdm",
  nino: "feed:sweep-cpc-nino",
  eia: "feed:eia-weekly",
  // sources3 (2026-12-20): the same weekly storage report from ir.eia.gov (Commodities' copy), while api.eia.gov refuses.
  eiaGas: "feed:commod-eia-gas",
  crops: "feed:nass-crops",
};

/** The asset feeds' kept copies, in one query. No outside read. */
export async function assetInputs(sql: Sql): Promise<AssetInputs> {
  const keys = Object.values(ASSET_FEEDS);
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`.catch(() => [] as Array<{ key: string; value: unknown }>);
  const by = new Map(rows.map((r) => [r.key, asJson<{ at?: number; data?: unknown }>(r.value)]));
  const out: Record<string, unknown> = {};
  for (const [name, key] of Object.entries(ASSET_FEEDS)) {
    const s = by.get(key);
    if (s?.data != null) out[name] = { data: s.data, at: s.at ? new Date(s.at).toISOString() : null };
  }
  return out as AssetInputs;
}

// ------------------------------------------------------------------ the board

export type ExplosiveBoard = {
  registerId: string;
  version: string;
  day: string | null;
  builtAt: string;
  rows: BoardRow[];
  universe: { listed: number; eligible: number; byBand: Record<Band, number>; shortlist: number; charted: number; failed: number; inLists: number };
  sources: {
    listingAt: string | null;
    listingNote: string | null;
    /** Where the listing came from and the Alpaca (IEX) cross-check, in words (board-v2; absent on older boards). */
    listingSource?: string | null;
    listingCheck?: string | null;
    earningsSource?: string | null;
    earningsFrom: string | null;
    earningsTo: string | null;
    earningsNote: string | null;
    occDay: string | null;
    siDate: string | null;
    regShoDay: string | null;
    yahooNote: string | null;
    newsNote: string | null;
    recordNote: string | null;
  };
  health: { universe: number; everRead: number; withFigures: number; readThisWeek: number; fromUnder10: number } | null;
  sectors: string[];
  assets: AssetRead[];
  assetsBuiltAt: string;
};

async function buildBoard(sql: Sql, stage: Stage, listing: Map<string, ListingRow>, vols: VolStore | null, deps: BoardDeps, now: Date): Promise<ExplosiveBoard> {
  const markets = deps.markets ?? (await siteMarkets());
  const uni = new Map(markets.map((m) => [siteSymbol(m.s), m]));
  // Every other eligible common stock on the listing feed (display rows only; the forward panel keeps the two lists).
  if (!deps.markets) for (const m of listingMarkets(listing, uni)) uni.set(m.s, m);
  const day = stage.day;
  const elig = [...uni.keys()].filter((s) => eligible(listing.get(s)));
  const byBand = Object.fromEntries(BANDS.map((b) => [b, 0])) as Record<Band, number>;
  for (const s of elig) byBand[bandOf(listing.get(s)!.price)!]++;
  const [short, regSho, opts] = await Promise.all([shortFor(elig, deps), regShoList(sql), optionsCells(sql, elig, deps)]);
  const charted = new Set(Object.keys(stage.bars));
  // Rows: every charted stock, and every other eligible stock with at least one ingredient visible without a chart
  // (keepRows then keeps those with two or more parts).
  const rowsIn = elig.filter((s) => {
    if (charted.has(s)) return true;
    const p = preOf(s, listing.get(s)!, short, regSho.set, stage.earnings, opts.cells, vols, day);
    return (p.dtc != null && p.dtc >= 5) || p.regSho || p.earnings != null || p.callsTopFifth || (p.storedRvol ?? 0) >= 2;
  });
  const [media, figs, reportedMap] = await Promise.all([mediaRecords(sql, rowsIn), figuresFor(sql, rowsIn), loadReported(sql)]);
  // The last report out: the catalysts reader's record, or this board's own calendar when it is newer.
  const repOf = (s: string): Reported | null => {
    const kept = reportedOf(reportedMap, s);
    const own = stage.earnings?.[s];
    return own && own < day && (!kept || own > kept.date) ? { date: own, fq: null } : kept;
  };
  const rows: BoardRow[] = rowsIn.map((s) => {
    const m = uni.get(s)!;
    const l = listing.get(s)!;
    const si = short.get(s) ?? null;
    return boardRow({
      s,
      name: m.n,
      sec: m.sec || l.sec,
      ind: m.ind || l.ind,
      listing: l,
      band: bandOf(l.price)!,
      day,
      bar: stage.bars[s] ?? null,
      storedRvol: storedRelVol(vols, s, day),
      dtc: si?.daysToCover != null && si.daysToCover < 999 ? si.daysToCover : null,
      siDate: si?.date ?? null,
      siChange: si?.change ?? null,
      regSho: regSho.set ? regSho.set.has(s) : null,
      earningsDate: stage.earnings?.[s] ?? null,
      options: opts.cells.get(s) ?? null,
      media: mediaCell(media.get(s)),
      health: healthCell(s, m.n, day, { sec: m.sec, ind: m.ind, cap: m.cap }, figs.get(s), repOf(s)),
    });
  });
  const kept = keepRows(rows);
  const days = earningsDays(day);
  const siDates = [...short.values()].map((r) => r.date).filter(Boolean).sort();
  return {
    registerId: BOARD.registerId,
    version: BOARD.version,
    day,
    builtAt: now.toISOString(),
    rows: kept,
    universe: { listed: listing.size, eligible: elig.length, byBand, shortlist: stage.list.length, charted: charted.size, failed: stage.failed.length, inLists: uni.size },
    sources: {
      listingAt: stage.listingAt,
      listingNote: stage.listingNote,
      listingSource: stage.listingSource ?? null,
      listingCheck: stage.listingCheck ?? null,
      earningsSource: stage.earningsSource ?? null,
      earningsFrom: stage.earnings ? days[0] : null,
      earningsTo: stage.earnings ? days[days.length - 1] : null,
      earningsNote: stage.earningsNote,
      occDay: opts.day,
      siDate: siDates.length ? siDates[siDates.length - 1] : null,
      regShoDay: regSho.day,
      yahooNote: stage.yahooNote,
      newsNote: stage.newsNote,
      recordNote: stage.recordNote,
    },
    health: await growthCoverage(sql, elig, now.getTime()).catch(() => null),
    sectors: [...new Set(kept.map((r) => r.sec).filter(Boolean))].sort(),
    assets: buildAssets(await assetInputs(sql)),
    assetsBuiltAt: now.toISOString(),
  };
}

function preOf(s: string, l: ListingRow, short: ShortMap, regSho: Set<string> | null, earnings: Record<string, string> | null, cells: Map<string, OptionsCell>, vols: VolStore | null, day: string): PreRead {
  const si = short.get(s);
  const e = earnings?.[s];
  const days = earningsDays(day);
  return {
    s,
    band: bandOf(l.price)!,
    price: l.price,
    chg: l.chg,
    dollarVol: (l.vol ?? 0) * l.price,
    dtc: si?.daysToCover != null && si.daysToCover < 999 ? si.daysToCover : null,
    regSho: regSho?.has(s) ?? false,
    earnings: e ? (e > day && e <= days[days.length - 1] ? "ahead" : e <= day && e >= days[0] ? "just reported" : null) : null,
    callsTopFifth: cells.get(s)?.topFifth ?? false,
    storedRvol: storedRelVol(vols, s, day),
  };
}

function listingFrom(stored: Listing | null): Map<string, ListingRow> | null {
  if (!stored?.rows) return null;
  const out = new Map<string, ListingRow>();
  for (const [s, r] of Object.entries(stored.rows)) out.set(s, { s, price: r[0], chg: r[1], vol: r[2], cap: r[3], sec: r[4] ?? "", ind: r[5] ?? "", name: r[6] ?? "", ...(r[7] ? { chgNote: r[7] } : {}) });
  return out;
}

/** The session's record, written once before the next open; the arm is the charted rows with all three parts. */
async function writeRecord(sql: Sql, stage: Stage, board: ExplosiveBoard, listing: Map<string, ListingRow>, markets: ReadonlyArray<UniverseMarket>, now: Date): Promise<string> {
  if (stage.day < BOARD.firstSession) return `no record: the first session is ${BOARD.firstSession}`;
  if (now.getTime() >= Date.parse(stage.shutsAt)) return `no record for ${stage.day}: its window shut`;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${DAY_KIND} and slot = ${stage.day}`;
  if (Number(have?.n)) return `record for ${stage.day} already written`;
  const uni = new Set(markets.map((m) => siteSymbol(m.s)));
  const panel: BoardDay["panel"] = [];
  for (const s of uni) {
    const l = listing.get(s);
    if (!eligible(l) || !inPanel(s)) continue;
    panel.push([s, bandOf(l!.price)!, l!.price]);
  }
  const arm: BoardDay["arm"] = board.rows.filter((r) => r.lined).map((r) => [r.s, r.band, r.price]);
  const rec: BoardDay = {
    day: stage.day,
    version: BOARD.version,
    writtenAt: now.toISOString(),
    eligible: board.universe.byBand,
    panel: panel.sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    arm,
    shortlist: stage.list.length,
    charted: Object.keys(stage.bars).length,
    // models4: why a record holds fewer charted names than its shortlist, kept with it (models3 W8; the 80% count rule
    // reads only `charted`, so the session's count is unchanged).
    failed: stage.failed.length,
    chartsNote: stage.cursor < stage.list.length ? stage.yahooNote : null,
    listingOk: stage.listingOk,
    assets: board.assets.map((a) => [a.id, a.cls, a.tight ? 1 : 0, a.tilt]),
  };
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${DAY_KIND}, ${"day"}, ${stage.day}, ${dueAt(stage.day)}::timestamptz, ${arm.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  return `record for ${stage.day} written: ${arm.length} lined up, panel ${panel.length}`;
}

// ------------------------------------------------------------------ the collector

/**
 * One pass: the session's listing and earnings reads, then as many charts as the budget allows, then headlines, then
 * the board and (once) the session's record. Outside the window the board is rebuilt from the store every 3 hours.
 */
export async function collectExplosiveBoard(sql: Sql, opts: { now?: Date; budgetMs?: number; deps?: BoardDeps } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const deps = opts.deps ?? {};
  const nowMs = now.getTime();
  const budget = Math.max(0, opts.budgetMs ?? 20_000);
  const until = Date.now() + budget;
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  const pause = deps.pauseMs;
  const win = sessionWindow(nowMs);
  let stage = await kvGet<Stage>(sql, STAGE_KEY);
  const notes: string[] = [];

  if (!win || (stage && stage.day === win.day && stage.built)) {
    // Nothing to read now: rebuild from the store when the kept board is old (new headlines, figures, the OCC day).
    const kept = await sql<{ at: string | null }>`select value->>'builtAt' as at from kv where key = ${BOARD_KEY}`;
    const age = kept[0]?.at ? nowMs - Date.parse(kept[0].at) : Infinity;
    if (!stage || age < REBUILD_MS) return win ? `explosive board done for ${win.day}` : "explosive board waits for the close";
    const listing = listingFrom(await kvGet<Listing>(sql, LISTING_KEY));
    if (!listing) return "explosive board waits: no listing stored yet";
    const board = await buildBoard(sql, stage, listing, await kvGet<VolStore>(sql, VOLS_KEY), deps, now);
    if (board.rows.length) await kvSet(sql, BOARD_KEY, board);
    return `explosive board rebuilt from the store: ${board.rows.length} rows`;
  }

  if (!stage || stage.day !== win.day) {
    stage = { day: win.day, shutsAt: win.shutsAt, listingOk: false, listingAt: null, listingTries: 0, listingNote: null, listingSource: null, listingCheck: null, earningsSource: null, earnings: null, earningsNote: null, list: [], cursor: 0, bars: {}, failed: [], yahooNote: null, newsCursor: 0, newsNote: null, built: false, recordNote: null };
    await kvSet(sql, STAGE_KEY, stage);
  }

  // The stored earnings calendar's days are copied on every pass (no outside read), so D's previous session is kept.
  const calendar = await keepCalendar(sql, now);

  // 1. The listing (dayListing) and the earnings dates, once per session.
  let listing: Map<string, ListingRow> | null = null;
  if (!stage.listingOk && stage.listingTries < 4) {
    const got = await readListing(sql, fetcher, stage.day, now, deps, await yahooStop(sql, nowMs));
    // Waiting for the nightly scans is not a try; a listing that came back short is.
    if (got.ready) stage.listingTries++;
    stage.listingOk = got.ok;
    stage.listingAt = got.ok ? now.toISOString() : null;
    stage.listingNote = got.note;
    stage.listingSource = got.ok ? got.source : null;
    stage.listingWhole = got.ok ? got.whole : undefined;
    listing = got.rows;
    if (got.ok && listing) {
      const vols = new Map<string, number | null>();
      // Only the site's stocks are kept, to hold the stored volumes small.
      const keep = new Set((deps.markets ?? (await siteMarkets())).map((m) => siteSymbol(m.s)));
      for (const [s, r] of listing) if (keep.has(s)) vols.set(s, r.vol);
      await kvSet(sql, VOLS_KEY, addVolumes(await kvGet<VolStore>(sql, VOLS_KEY), stage.day, vols));
      const e = readEarnings(calendar, stage.day);
      stage.earnings = e.dates;
      stage.earningsNote = e.note;
      stage.earningsSource = e.source;
      // The Alpaca (IEX) cross-check: a description kept with the listing; never holds the board back.
      stage.listingCheck = iexCheckText(await checkAgainstIex(sql, listing, stage.day, now, { ...(deps.iex ?? {}), until }));
    }
    await kvSet(sql, STAGE_KEY, stage);
    notes.push(stage.listingOk ? `listing built for ${stage.day}` : `listing: ${stage.listingNote}`);
  }
  if (!stage.listingOk) {
    // Without this session's listing nothing new is built: the last good board stays as it is.
    await kvSet(sql, STAGE_KEY, stage);
    return `explosive board ${stage.day}: ${notes.join("; ") || stage.listingNote || "listing not read"}; the last good board is kept`;
  }
  if (!listing && stage.listingWhole === false) {
    const topped = await topUpListing(sql, fetcher, stage, now, deps);
    if (topped) notes.push(topped);
    if (stage.listingWhole) await kvSet(sql, STAGE_KEY, stage);
  }
  listing ??= listingFrom(await kvGet<Listing>(sql, LISTING_KEY));
  const listingFresh = listing != null;
  if (!listing) return `explosive board: ${notes.join("; ") || "no listing stored"}`;
  const vols = await kvGet<VolStore>(sql, VOLS_KEY);
  const markets = deps.markets ?? (await siteMarkets());

  // 2. The shortlist, once the listing for D is in.
  if (listingFresh && !stage.list.length) {
    const uni = markets.map((m) => siteSymbol(m.s));
    const elig = uni.filter((s) => eligible(listing!.get(s)));
    const [short, regSho, opts] = await Promise.all([shortFor(elig, deps), regShoList(sql), optionsCells(sql, elig, deps)]);
    stage.list = shortlist(elig.map((s) => preOf(s, listing!.get(s)!, short, regSho.set, stage!.earnings, opts.cells, vols, stage!.day)), deps.perBand ?? BOARD.perBand);
    await kvSet(sql, STAGE_KEY, stage);
  }

  // 3. Charts for the shortlist, one at a time.
  if (stage.cursor < stage.list.length) {
    const stop = await yahooStop(sql, nowMs);
    if (stop) stage.yahooNote = `charts paused: ${stop}`;
    else {
      const short = await shortFor(stage.list, deps);
      const names = new Map(markets.map((m) => [siteSymbol(m.s), m.n]));
      let refused: Refused | null = null;
      while (stage.cursor < stage.list.length && Date.now() < until) {
        const s = stage.list[stage.cursor];
        try {
          const json = await getJson(fetcher, YAHOO, `https://${YAHOO}/v8/finance/chart/${encodeURIComponent(s)}?interval=1d&range=2y`, YAHOO_HEADERS);
          const bars = json ? parseYahooBars(json, "equity", stage.day) : null;
          const si = short.get(s);
          const read = bars ? barRead(s, names.get(s) ?? s, bars, stage.day, { growth: null, daysToCover: si?.daysToCover ?? null, shortShare: null, shortDate: si?.date ?? null }) : null;
          if (read && bars) {
            // Explosive round 4: the bar features of the same chart (no extra request); a failure leaves them out.
            try {
              read.x4 = stockBarFeatures({ o: bars.open, h: bars.high, l: bars.low, c: bars.close, v: bars.volume }, bars.close.length - 1);
            } catch {
              read.x4 = null;
            }
          }
          if (read) stage.bars[s] = read;
          else stage.failed.push(s);
        } catch (e) {
          if (e instanceof Refused) {
            refused = e;
            break;
          }
          stage.failed.push(s);
        }
        stage.cursor++;
        await sleep(pause ?? CHART_PAUSE_MS);
      }
      if (refused) {
        await kvSet(sql, YAHOO_REFUSAL_KEY, { host: YAHOO, status: refused.status, at: now.toISOString() });
        stage.yahooNote = `charts stopped: ${refused.message}`;
      } else stage.yahooNote = null;
    }
    await kvSet(sql, STAGE_KEY, stage);
    notes.push(`charts ${Object.keys(stage.bars).length} of ${stage.list.length}${stage.failed.length ? `, ${stage.failed.length} without a chart` : ""}${stage.yahooNote ? ` (${stage.yahooNote})` : ""}`);
  }

  // 4. Headlines for shortlisted stocks with no read in a day, once the charts are done.
  const chartsDone = stage.cursor >= stage.list.length || (stage.yahooNote?.startsWith("charts") ?? false);
  if (chartsDone && stage.newsCursor < stage.list.length && Date.now() < until) {
    if (await rssStop(sql)) stage.newsNote = `headlines not read: ${RSS} has a refusal on record`;
    else {
      const have = await mediaRecords(sql, stage.list);
      let n = 0;
      while (stage.newsCursor < stage.list.length && Date.now() < until && n < MAX_NEWS) {
        const s = stage.list[stage.newsCursor];
        const prior = have.get(s);
        if (!prior || nowMs - Date.parse(prior.readAt) > DAY_MS) {
          try {
            const res = await fetcher(`https://${RSS}/rss/2.0/headline?s=${encodeURIComponent(s)}&region=US&lang=en-US`, { headers: RSS_HEADERS, signal: AbortSignal.timeout(10_000) });
            const type = res.headers.get("content-type") ?? "";
            if (REFUSED.has(res.status) || /text\/html/i.test(type)) {
              await res.body?.cancel().catch(() => undefined);
              await noteRssRefusal(sql, res.status, now.toISOString());
              stage.newsNote = `headlines stopped: ${RSS} refused (${res.status})`;
              break;
            }
            if (res.ok) {
              const at = now.toISOString();
              const items = parseYahooRss(await res.text()).filter((i) => Date.parse(i.date) > Date.parse(at) - 14 * DAY_MS).slice(0, 20);
              const own = await kvGet<MediaRecord>(sql, `${NEWS_PREFIX}${s}`);
              await kvSet(sql, `${NEWS_PREFIX}${s}`, { readAt: at, items, seen: addSeen(own?.seen ?? prior?.seen, at, n24Of(items, at)) } satisfies MediaRecord);
            } else await res.body?.cancel().catch(() => undefined);
          } catch {
            /* one feed failing leaves that stock with its older read */
          }
          n++;
          await sleep(pause ?? NEWS_PAUSE_MS);
        }
        stage.newsCursor++;
      }
    }
    await kvSet(sql, STAGE_KEY, stage);
  }

  // 5. The board, and the session's record once the reads are done (or the window is about to shut).
  const readsDone = chartsDone && (stage.newsCursor >= stage.list.length || stage.newsNote != null);
  const board = await buildBoard(sql, stage, listing, vols, deps, now);
  if (board.rows.length || !(await kvGet(sql, BOARD_KEY))) await kvSet(sql, BOARD_KEY, board);
  // The arm's options part is D's own OCC file: the record waits for it until 04:00 UTC after D, then uses the newest stored.
  const occReady = board.sources.occDay === stage.day || nowMs >= Date.parse(`${addDays(stage.day, 1)}T${OCC_WAIT_UTC}`);
  if (readsDone && listingFresh && !occReady) notes.push(`record waits for OCC's file for ${stage.day} (until ${OCC_WAIT_UTC.slice(0, 5)} UTC)`);
  if (readsDone && listingFresh && occReady) {
    stage.recordNote = await writeRecord(sql, stage, board, listing, markets, now);
    stage.built = true;
    board.sources.recordNote = stage.recordNote;
    if (board.rows.length) await kvSet(sql, BOARD_KEY, board);
    await kvSet(sql, STAGE_KEY, stage);
    notes.push(stage.recordNote);
  }
  return `explosive board ${stage.day}: ${notes.join("; ")}${notes.length ? "; " : ""}${board.rows.length} rows, ${board.rows.filter((r) => r.lined).length} lined up`;
}

// ------------------------------------------------------------------ the grader

type GradeStage = { days: string[]; todo: string[]; labels: Record<string, Record<string, [0 | 1 | null, 0 | 1]>>; startedAt: string };

/** Daily closes for up to 20 symbols from Yahoo's spark feed (6 months). Throws Refused. */
export async function spark(fetcher: Fetcher, symbols: readonly string[], range: "6mo" | "5y" = "6mo"): Promise<Map<string, { days: string[]; closes: number[] }>> {
  const out = new Map<string, { days: string[]; closes: number[] }>();
  const json = (await getJson(fetcher, YAHOO, `https://${YAHOO}/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=${range}&interval=1d`, YAHOO_HEADERS, 20_000)) as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } } | null;
  for (const row of json?.spark?.result ?? []) {
    const ts = row.response?.[0]?.timestamp ?? [];
    const raw = row.response?.[0]?.indicators?.quote?.[0]?.close ?? [];
    const days: string[] = [];
    const closes: number[] = [];
    raw.forEach((c, k) => {
      if (c == null || !Number.isFinite(c) || !(c > 0) || !ts[k]) return;
      const d = new Date(ts[k] * 1000).toISOString().slice(0, 10);
      if (days.length && days[days.length - 1] === d) closes[closes.length - 1] = c;
      else {
        days.push(d);
        closes.push(c);
      }
    });
    if (row.symbol && closes.length) out.set(row.symbol, { days, closes });
  }
  // pipeline10: sessions Yahoo's answer left out, filled from the site's stored closes (pipeline10/dropped.ts).
  return (await (await import("./pipeline10/dropped.server.ts")).fillDropped(out)).series;
}

/** Grades due session records, a few at a time, then refreshes the tally. */
export async function gradeExplosiveBoard(sql: Sql, opts: { now?: Date; budgetMs?: number; deps?: BoardDeps } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const deps = opts.deps ?? {};
  const fetcher: Fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  const until = Date.now() + Math.max(0, opts.budgetMs ?? 20_000);
  const due = await sql<{ id: number; slot: string; detail: unknown }>`select id, slot, detail from estimates where kind = ${DAY_KIND} and graded_at is null and due_at < ${now.toISOString()}::timestamptz order by slot limit 3`;
  let graded = 0;
  let closed = 0;
  let note = "";
  if (due.length) {
    const recs = due.map((d) => ({ id: d.id, rec: asJson<BoardDay>(d.detail) }));
    let gs = await kvGet<GradeStage>(sql, GRADE_STAGE_KEY);
    const days = recs.map((r) => r.rec.day);
    if (!gs || gs.days.join() !== days.join()) {
      const syms = new Set<string>();
      for (const { rec } of recs) for (const [s] of [...rec.arm, ...rec.panel]) syms.add(s);
      const charts = ASSETS.map((a) => a.chart);
      gs = { days, todo: [...charts, ...[...syms].sort()], labels: {}, startedAt: now.toISOString() };
    }
    const stop = await yahooStop(sql, now.getTime());
    if (stop) note = `; grading paused: ${stop}`;
    else {
      while (gs.todo.length && Date.now() < until) {
        const chunk = gs.todo.slice(0, BOARD.sparkChunk);
        try {
          const got = await spark(fetcher, chunk);
          for (const s of chunk) {
            const ser = got.get(s);
            gs.labels[s] = {};
            for (const d of days) {
              const l = ser ? labelsAfter(ser.days, ser.closes, d) : null;
              if (l) gs.labels[s][d] = [l.ex1d == null ? null : l.ex1d ? 1 : 0, l.run ? 1 : 0];
            }
          }
        } catch (e) {
          if (e instanceof Refused) {
            await kvSet(sql, YAHOO_REFUSAL_KEY, { host: YAHOO, status: e.status, at: now.toISOString() });
            note = `; grading stopped: ${e.message}`;
            break;
          }
          for (const s of chunk) gs.labels[s] ??= {};
        }
        gs.todo = gs.todo.slice(chunk.length);
        await sleep(deps.pauseMs ?? 1000);
      }
    }
    await kvSet(sql, GRADE_STAGE_KEY, gs);
    if (!gs.todo.length) {
      for (const { id, rec } of recs) {
        const lab = (s: string) => gs!.labels[s]?.[rec.day];
        const arm = rec.arm.flatMap(([s, b]) => (lab(s) && lab(s)![0] != null ? [[s, b, lab(s)![0] as 0 | 1, lab(s)![1]] as [string, Band, 0 | 1, 0 | 1]] : []));
        const panel = rec.panel.flatMap(([s, b]) => (lab(s) && lab(s)![0] != null ? [[s, b, lab(s)![0] as 0 | 1, lab(s)![1]] as [string, Band, 0 | 1, 0 | 1]] : []));
        const assets = rec.assets.flatMap(([id, cls, tight]) => {
          const a = ASSETS.find((x) => x.id === id);
          const l = a ? lab(a.chart) : undefined;
          return l && l[0] != null ? [[id, cls, tight, l[0], l[1]] as DayOutcome["assets"][number]] : [];
        });
        const out: DayOutcome = { gradedAt: now.toISOString(), arm, panel, missingArm: rec.arm.length - arm.length, missingPanel: rec.panel.length - panel.length, assets };
        const nothing = rec.panel.length > 0 && panel.length === 0;
        if (nothing && now.toISOString() < giveUpAt(rec.day)) continue;
        await sql`update estimates set graded_at = now(), hit = ${null}, outcome = ${JSON.stringify(nothing ? { noPrice: true } : out)}::jsonb where id = ${id} and graded_at is null`;
        if (nothing) closed++;
        else graded++;
      }
      await sql`delete from kv where key = ${GRADE_STAGE_KEY}`;
    }
  }
  const tally = await refreshTally(sql, now);
  return `explosive board graded ${graded}${closed ? `, ${closed} closed without prices` : ""}${note}; ${tally.verdict.toLowerCase()} (${tally.counted} counted sessions)`;
}

export async function refreshTally(sql: Sql, now: Date): Promise<BoardTally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${DAY_KIND} order by slot`;
  // Only this version's records: board-v1 sessions (Nasdaq's listing) belong to the paused first entry and are not mixed in.
  const days = rows
    .map((r) => {
      const o = r.outcome == null ? null : asJson<DayOutcome & { noPrice?: boolean }>(r.outcome);
      return { rec: asJson<BoardDay>(r.detail), out: o && !o.noPrice ? o : null };
    })
    .filter((d) => d.rec.version === BOARD.version);
  const fresh = boardTally(days, now.toISOString().slice(0, 10));
  const tally = await keepVerdict(sql, fresh.registerId, fresh, (x) => x.verdict !== "COLLECTING");
  await kvSet(sql, TALLY_KEY, tally);
  return tally;
}

// ------------------------------------------------------------------ the loader

export type BoardLoad = { board: ExplosiveBoard | null; tally: BoardTally | null; at: string | null };

/** The page's one read: the kept board and the tally, in one query. */
export async function readExplosiveBoard(sql: Sql): Promise<BoardLoad> {
  const rows = await sql<{ key: string; value: unknown; at: string }>`select key, value, at::text as at from kv where key in (${BOARD_KEY}, ${TALLY_KEY})`;
  const by = new Map(rows.map((r) => [r.key, r]));
  const b = by.get(BOARD_KEY);
  const t = by.get(TALLY_KEY);
  return { board: b ? asJson<ExplosiveBoard>(b.value) : null, tally: t ? asJson<BoardTally>(t.value) : null, at: b?.at ?? null };
}

export async function loadExplosiveBoard(): Promise<BoardLoad> {
  const { getSql } = await import("@/lib/db");
  return readExplosiveBoard(await getSql());
}

export const EXPLOSIVE_BOARD_HOSTS = { listing: YAHOO, charts: YAHOO, headlines: RSS } as const;
