// Loaders for the Commodities tab (2026-12-06). Each source is one feed kept in kv (feed-cache.server.ts): a page view
// or the collector reads the kept copy and asks the host only when the copy is older than the feed's refresh time.
// House rules kept here:
//   - every read has a time budget and a per-request timeout;
//   - a 403, 418, 429 or 451, or a bot-check page in place of data, pauses that feed for a day (kept in kv); the
//     site never retries a refusing host and never switches host or client to get round it;
//   - one reader per host: the Yahoo feeds run one after another (never side by side), and if one is refused the
//     others make no request that run; the five EIA history pages are read one at a time;
//   - a failed read keeps the last figures and says so.
// Nothing here is a forecast. Every figure is context and is not used in any score.
// Parsers: src/lib/outside/commodities.ts (prices, curves, seasonality, spreads, CFTC) and
// src/lib/outside/commodity-supply.ts (EIA, USDA WASDE, Treasury real yields).
// Round 2 (2026-12-07): six more Yahoo markets (same reader, same requests), the month about a year out on each curve,
// the World Bank Pink Sheet and the FAO Food Price Index (src/lib/outside/world-prices.ts; each read once a month),
// and the Weather tab's own NOAA CPC outlook feed (same kv key, same reader) for the natural gas card.
// USDA cash prices (2026-12-07): the keyless Livestock Mandatory Reporting data mart, read by mars-cash.server.ts.
import { FeedRefused, loadFeed, safeFeed, type FeedDeps, type FeedView, type Getter } from "./feed-cache.server.ts";
import {
  COMMODITIES,
  buildCurve,
  keepMissingCurves,
  buildSpreads,
  chunks,
  commodityCotUrl,
  curveFarSymbols,
  curveSymbols,
  parseCommodityCot,
  monthEnds,
  parseSpark,
  parseSparkPrints,
  priceRows,
  seasonality,
  sparkUrl,
  type CotRead,
  type Curve,
  type PriceRow,
  type SparkPrint,
  type Season,
  type SpreadStat,
} from "./outside/commodities.ts";
import {
  EIA_LEAF,
  EIA_LEAF_IDS,
  ESMIS_WASDE_PAGE,
  WNGSR_URL,
  latestWasdeTxt,
  looksLikeChallenge,
  parseEiaLeaf,
  parseRealYields,
  parseWasde,
  parseWngsr,
  realYieldUrl,
  weeklyStat,
  type EiaSeriesId,
  type GasStorage,
  type RealYields,
  type Wasde,
  type WeeklyStat,
} from "./outside/commodity-supply.ts";
import { FAO_CSV_URL, PINK_PAGE, monthlyRefreshMs, parseFaoCsv, parsePinkXlsx, pinkLinkFrom, type FaoView, type PinkView } from "./outside/world-prices.ts";
import type { WeatherSweep } from "./free-sweep.server.ts";
import { loadCashPrices } from "./mars-cash.server.ts";
import { CASH_SOURCE, type CashData } from "./mars-cash.ts";
import type { CpcView } from "./weather-outlooks.server.ts";
import type { Close } from "./tab-extras.ts";
import { sharedAnswer } from "./shared-answer.ts";
import { eiaOwnCurrent } from "./outside/petroleum-fred.ts";
import type { SecondRow } from "./commodity-second.ts";
import { KEPT_SOURCE, MACRO_EIA_PAUSE_KEY, MACRO_STOCKS_KEY, keptNote, petroleumFromMacro } from "./petroleum-kept.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const YAHOO_UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";

export type CommodityDeps = FeedDeps & {
  weather?: () => Promise<WeatherSweep | null>;
  /** The Weather tab's CPC 6-10 and 8-14 day outlooks at its stations (its own feed and kv key), or null. */
  outlooks?: () => Promise<FeedView<CpcView> | null>;
};
const nowOf = (deps: FeedDeps) => deps.now ?? Date.now();

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};

/** Text from a host; a bot-check page in place of data counts as a refusal (the feed pauses for a day). */
async function getText(get: Getter, url: string, headers?: Record<string, string>, timeoutMs?: number): Promise<string | null> {
  const t = await get(url, { as: "text", headers, timeoutMs });
  if (typeof t !== "string") return null;
  if (looksLikeChallenge(t)) throw new FeedRefused(403, hostOf(url));
  return t;
}

async function getJson(get: Getter, url: string, headers?: Record<string, string>, timeoutMs?: number): Promise<unknown | null> {
  const t = await getText(get, url, { Accept: "application/json", ...(headers ?? {}) }, timeoutMs);
  if (t == null) return null;
  try {
    return JSON.parse(t.replace(/^﻿/, "")) as unknown;
  } catch {
    return null;
  }
}

const yahoo = { "User-Agent": YAHOO_UA };

/** Spark answers for many symbols, twenty a request, two requests at a time. */
export async function sparkAll(get: Getter, symbols: string[], range: "5d" | "2y" | "10y", interval: "1d"): Promise<Map<string, Close[]>> {
  const out = new Map<string, Close[]>();
  const parts = chunks(symbols);
  for (let i = 0; i < parts.length; i += 2) {
    const got = await Promise.all(parts.slice(i, i + 2).map((c) => getJson(get, sparkUrl(c, range, interval), yahoo)));
    for (const g of got) for (const [k, v] of parseSpark(g)) out.set(k, v);
  }
  return out;
}

/** Latest prints (price, previous close, trade time) for many symbols: one-day spark answers, twenty a request. */
export async function sparkPrintsAll(get: Getter, symbols: string[]): Promise<Map<string, SparkPrint>> {
  const out = new Map<string, SparkPrint>();
  const parts = chunks(symbols);
  for (let i = 0; i < parts.length; i += 2) {
    const got = await Promise.all(parts.slice(i, i + 2).map((c) => getJson(get, sparkUrl(c, "1d", "1d"), yahoo)));
    for (const g of got) for (const [k, v] of parseSparkPrints(g)) out.set(k, v);
  }
  return out;
}

// ------------------------------------------------------------------ the feeds

export type PricesData = { rows: PriceRow[]; spreads: SpreadStat[] };

export function loadCommodityPrices(deps: FeedDeps = {}): Promise<FeedView<PricesData>> {
  return loadFeed<PricesData>({
    key: "feed:commod-prices", source: "Yahoo Finance (front-month futures)", refreshMs: 30 * MIN, budgetMs: 12000,
    read: async (get) => {
      const symbols = COMMODITIES.map((c) => c.yahoo);
      const closes = await sparkAll(get, symbols, "2y", "1d");
      if (!closes.size) return null;
      // Each market's latest print and previous close (two small requests), to join a contract roll at the newest bar
      // (commodities3); without them the bars stand as read.
      const prints = await sparkPrintsAll(get, symbols).catch(() => null);
      // accuracy2: the same store as the Futures board (futures-session-prev.server.ts): each session's previous close
      // as Yahoo gave it while the session traded, used once it is over instead of the bars' (the old contract's across a roll).
      const now = Date.now();
      const store = await import("./futures-session-prev.server.ts");
      const { sessionPrevOf } = await import("./futures-prior.ts");
      store.noteSessionPrevs([...(prints ?? new Map<string, SparkPrint>())].map(([s, p]) => [s, p.prev ? sessionPrevOf({ price: p.price, change: p.price / p.prev - 1, asOf: p.at }, now) : null] as const), now);
      await store.syncSessionPrevs(now, { db: true, ...(deps.sql ? { sqlOf: async () => deps.sql! } : {}) });
      // e2e14: a refresh started by a page view outside the window ran no merge and measured from the bars. This read is
      // already on the database (the kept copy lives there), so the stored closes are read with it.
      await store.readKvSessionPrevs(now, { awake: true, ...(deps.sql ? { sqlOf: async () => deps.sql! } : {}) });
      // e2e6 (2026-12-25-e2e6-futures-rolls-kept-joined): rolls found on earlier reads are laid on again; a roll found at
      // today's newest bar is added to the kept log (written only inside the database window).
      const rollStore = await import("./e2e6/roll-log.server.ts");
      const rolls = await rollStore.readRollLog(deps.sql).catch(() => null);
      const rows = priceRows(closes, prints, now, store.heldSessionPrevs(), rolls);
      await rollStore.keepNewRolls(deps.sql, rolls, rows.flatMap((r) => (r.changes.rollJoin ? [[COMMODITIES.find((c) => c.id === r.id)?.yahoo ?? r.id, r.changes.rollJoin] as const] : [])), now).catch(() => null);
      return { rows, spreads: buildSpreads(closes) };
    },
  }, deps);
}

export function loadCommodityCurves(deps: FeedDeps = {}): Promise<FeedView<Record<string, Curve>>> {
  const now = nowOf(deps);
  return loadFeed<Record<string, Curve>>({
    key: "feed:commod-curve", source: "Yahoo Finance (listed contract months)", refreshMs: 2 * HOUR, budgetMs: 15000,
    read: async (get) => {
      const symbols = [...new Set(COMMODITIES.flatMap((c) => [...curveSymbols(c, now), ...curveFarSymbols(c, now)].map((s) => s.symbol)))];
      const closes = await sparkAll(get, symbols, "5d", "1d");
      const out: Record<string, Curve> = {};
      for (const c of COMMODITIES) {
        const curve = buildCurve(c, closes, now);
        if (curve) out[c.id] = curve;
      }
      if (!Object.keys(out).length) return null;
      // fresh1: a market this read did not answer for keeps its earlier curve, marked kept (keepMissingCurves).
      const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
      const [row] = await sql<{ value: { data?: Record<string, Curve> } | null }>`select value from kv where key = 'feed:commod-curve'`.catch(() => [] as Array<{ value: { data?: Record<string, Curve> } | null }>);
      const before = typeof row?.value === "string" ? (JSON.parse(row.value) as { data?: Record<string, Curve> }) : row?.value;
      return keepMissingCurves(out, before?.data ?? null, now);
    },
  }, deps);
}

export function loadCommoditySeasons(deps: FeedDeps = {}): Promise<FeedView<Record<string, Season[]>>> {
  const now = nowOf(deps);
  return loadFeed<Record<string, Season[]>>({
    // Ten years of daily closes (about 1 MB in two requests), once a day; month-ends are built from them.
    key: "feed:commod-season", source: "Yahoo Finance (ten years of daily closes)", refreshMs: DAY, budgetMs: 15000, timeoutMs: 14000,
    read: async (get) => {
      const closes = await sparkAll(get, COMMODITIES.map((c) => c.yahoo), "10y", "1d");
      const out: Record<string, Season[]> = {};
      for (const c of COMMODITIES) {
        const daily = closes.get(c.yahoo);
        const bars = daily ? monthEnds(daily) : null;
        if (bars && bars.length >= 25) out[c.id] = Array.from({ length: 12 }, (_, m) => seasonality(bars, m, now));
      }
      return Object.keys(out).length ? out : null;
    },
  }, deps);
}

export function loadCommodityCot(deps: FeedDeps = {}): Promise<FeedView<CotRead[]>> {
  const from = new Date(nowOf(deps) - 3 * 365 * DAY - 7 * DAY).toISOString().slice(0, 10);
  return loadFeed<CotRead[]>({
    key: "feed:commod-cftc", source: "CFTC Commitments of Traders (Disaggregated, futures only)", refreshMs: 12 * HOUR, budgetMs: 15000, timeoutMs: 14000,
    read: async (get) => parseCommodityCot(await getJson(get, commodityCotUrl(from))),
  }, deps);
}

export type PetroleumData = Partial<Record<EiaSeriesId, WeeklyStat>>;

export function loadPetroleum(deps: FeedDeps = {}): Promise<FeedView<PetroleumData>> {
  return loadFeed<PetroleumData>({
    key: "feed:commod-eia-petroleum", source: "US Energy Information Administration (weekly petroleum)", refreshMs: 6 * HOUR, budgetMs: 25000, timeoutMs: 12000,
    read: async (get) => {
      const out: PetroleumData = {};
      // One page at a time: each is 125-250 KB of history.
      for (const id of EIA_LEAF_IDS) {
        const stat = weeklyStat(parseEiaLeaf(await getText(get, EIA_LEAF[id].page)), EIA_LEAF[id].unit === "%");
        if (stat) out[id] = stat;
      }
      return Object.keys(out).length ? out : null;
    },
  }, deps);
}

/**
 * The Commodities tab's weekly petroleum: EIA's own history pages while they are current; else EIA's own weekly stocks
 * as the Macro tab last read them from EIA's API (petroleum-kept.ts: one kv read, no outside request), with a note of
 * when, since when EIA has refused and what that copy lacks; EIA's own view (with its refusal note) when neither holds a
 * newer week.
 *
 * commodities4 (2026-12-20): sources3's FRED backup is gone. FRED carries none of WCESTUS1, WGTSTUS1, WDISTUS1 or
 * WPULEUS3 (the server's own key: "missing" for all four, 2026-12-20), so it failed every read and filled nothing.
 */
export async function loadPetroleumBest(deps: FeedDeps = {}, own?: FeedView<PetroleumData>): Promise<FeedView<PetroleumData>> {
  const eia = own ?? (await loadPetroleum(deps));
  const now = nowOf(deps);
  if (eiaOwnCurrent(eia.data, now)) return eia;
  const rows = await readKv(deps, [MACRO_STOCKS_KEY, MACRO_EIA_PAUSE_KEY]);
  const kept = petroleumFromMacro(rows.get(MACRO_STOCKS_KEY));
  if (!kept || (eia.data && newestWeek(eia.data) >= kept.week)) return eia;
  const pause = rows.get(MACRO_EIA_PAUSE_KEY) as { until?: unknown } | null | undefined;
  const until = typeof pause?.until === "string" && Date.parse(pause.until) > now ? pause.until : null;
  return {
    source: KEPT_SOURCE,
    data: kept.data,
    readAt: kept.readAt,
    note: keptNote(kept, { pagesRefusedSince: eia.refusedSince ?? null, apiPausedUntil: until }),
    off: null,
    // A weekly report: the copy is current until the next Wednesday's, so the page's as-of line is judged on a week.
    everyMs: 7 * DAY,
    ...(eia.refusedSince ? { refusedSince: eia.refusedSince } : {}),
  };
}

/** Several kv rows in one read (parsed), from the feeds' own database; an empty map when it does not answer. */
async function readKv(deps: FeedDeps, keys: string[]): Promise<Map<string, unknown>> {
  try {
    const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
    const got = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
    return new Map(got.map((r) => [r.key, typeof r.value === "string" ? safeJson(r.value) : r.value]));
  } catch {
    return new Map();
  }
}
const safeJson = (t: string): unknown => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};

const newestWeek = (d: PetroleumData): string => Object.values(d).reduce((m, s) => (s && s.date > m ? s.date : m), "");

export function loadGasStorage(deps: FeedDeps = {}): Promise<FeedView<GasStorage>> {
  return loadFeed<GasStorage>({
    key: "feed:commod-eia-gas", source: "US Energy Information Administration (weekly natural gas storage)", refreshMs: 6 * HOUR,
    read: async (get) => parseWngsr(await getText(get, WNGSR_URL)),
  }, deps);
}

export type WasdeData = Wasde & { url: string; month: string };

export function loadWasde(deps: FeedDeps = {}): Promise<FeedView<WasdeData>> {
  return loadFeed<WasdeData>({
    key: "feed:commod-wasde", source: "USDA World Agricultural Supply and Demand Estimates", refreshMs: 12 * HOUR, budgetMs: 15000,
    read: async (get) => {
      const latest = latestWasdeTxt(await getText(get, ESMIS_WASDE_PAGE));
      if (!latest) return null;
      const w = parseWasde(await getText(get, latest.url));
      return w ? { ...w, url: latest.url, month: latest.month } : null;
    },
  }, deps);
}

export function loadRealYields(deps: FeedDeps = {}): Promise<FeedView<RealYields>> {
  const year = new Date(nowOf(deps)).getUTCFullYear();
  return loadFeed<RealYields>({
    key: "feed:commod-real-yields", source: "US Treasury (daily real yield curve)", refreshMs: 6 * HOUR,
    read: async (get) => {
      const cur = await getText(get, realYieldUrl(year));
      const prev = await getText(get, realYieldUrl(year - 1));
      return parseRealYields(cur, prev);
    },
  }, deps);
}

// Monthly world prices (round 2). Each file is read once a month, after the next 9th following the last read
// (monthlyRefreshMs), so a refusal or a moved file costs one request a day at most.

export function loadWorldPrices(deps: FeedDeps = {}): Promise<FeedView<PinkView>> {
  return loadFeed<PinkView>({
    key: "feed:commod-pink", source: "World Bank Commodity Price Data (Pink Sheet)", refreshMs: monthlyRefreshMs(nowOf(deps)), budgetMs: 25000, timeoutMs: 20000,
    read: async (get) => {
      // The workbook's address changes with each year's folder: take it from the World Bank's own page.
      const url = pinkLinkFrom(await getText(get, PINK_PAGE));
      if (!url) return null;
      const bytes = await get(url, { as: "bytes", headers: { Accept: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, */*" } });
      if (bytes instanceof Uint8Array && !(bytes[0] === 0x50 && bytes[1] === 0x4b) && looksLikeChallenge(new TextDecoder().decode(bytes.subarray(0, 4096)))) throw new FeedRefused(403, hostOf(url));
      return parsePinkXlsx(bytes, url);
    },
  }, deps);
}

export function loadFaoFood(deps: FeedDeps = {}): Promise<FeedView<FaoView>> {
  return loadFeed<FaoView>({
    key: "feed:commod-fao", source: "FAO Food Price Index", refreshMs: monthlyRefreshMs(nowOf(deps)), budgetMs: 12000,
    read: async (get) => parseFaoCsv(await getText(get, FAO_CSV_URL)),
  }, deps);
}

// ------------------------------------------------------------------ the tab

export type CommoditiesView = {
  at: string;
  prices: FeedView<PricesData>;
  curves: FeedView<Record<string, Curve>>;
  seasons: FeedView<Record<string, Season[]>>;
  cot: FeedView<CotRead[]>;
  petroleum: FeedView<PetroleumData>;
  gas: FeedView<GasStorage>;
  wasde: FeedView<WasdeData>;
  realYields: FeedView<RealYields>;
  pink: FeedView<PinkView>;
  fao: FeedView<FaoView>;
  /** USDA cash prices for cattle, hogs, boxed beef, pork and dairy products (mars-cash.server.ts; 2026-12-07). */
  cash: FeedView<CashData>;
  /** The Weather tab's CPC temperature outlooks at its stations (same feed), or null. */
  outlooks: FeedView<CpcView> | null;
  /** Drought and ENSO from the Weather tab's own feeds (same kv keys), or null. */
  weather: WeatherSweep | null;
  /**
   * commodities4: Marketstack's stored daily commodity prices (marketstack_asof, newest ten days; no outside request),
   * the second source the overview checks each last close against (commodity-second.ts). Null when none are stored.
   */
  second?: SecondRow[] | null;
};

/** The newest ten days of Marketstack's stored commodity prices; null when the table holds none or does not answer. */
export async function loadSecondPrices(deps: FeedDeps = {}): Promise<SecondRow[] | null> {
  try {
    const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
    const since = new Date(nowOf(deps) - 10 * DAY).toISOString();
    const rows = await sql<{ id: string; as_of: string; value: number }>`select id, as_of::text as as_of, value from marketstack_asof where series = 'commodity' and as_of >= ${since}::timestamptz order by as_of desc limit 300`;
    const out = rows.map((r) => ({ id: String(r.id), asOf: new Date(r.as_of).toISOString(), value: Number(r.value) })).filter((r) => Number.isFinite(r.value) && Number.isFinite(Date.parse(r.asOf)));
    return out.length ? out : null;
  } catch {
    return null;
  }
}

const refusedNote = (v: FeedView<unknown>) => typeof v.note === "string" && /turned a request down/.test(v.note);

/** The Yahoo feeds one after another; once one is refused, the rest read only their kept copies this time. */
async function yahooFeeds(deps: FeedDeps) {
  const prices = await safeFeed(loadCommodityPrices(deps), "Yahoo Finance (front-month futures)");
  const quiet = refusedNote(prices);
  const keptOnly = <T,>(load: (d: FeedDeps) => Promise<FeedView<T>>, source: string): Promise<FeedView<T>> =>
    // A fetch that never leaves the process: the feed shows its kept copy and says it could not be read just now.
    safeFeed(load({ ...deps, fetch: (async () => new Response("", { status: 503 })) as unknown as typeof fetch }), source);
  const curves = quiet ? await keptOnly(loadCommodityCurves, "Yahoo Finance (listed contract months)") : await safeFeed(loadCommodityCurves(deps), "Yahoo Finance (listed contract months)");
  const seasons = quiet || refusedNote(curves) ? await keptOnly(loadCommoditySeasons, "Yahoo Finance (ten years of daily closes)") : await safeFeed(loadCommoditySeasons(deps), "Yahoo Finance (ten years of daily closes)");
  return { prices, curves, seasons };
}

export async function loadCommodities(deps: CommodityDeps = {}): Promise<CommoditiesView> {
  const weather = deps.weather ?? (async () => (await import("./free-sweep.server.ts")).loadWeatherSweep(deps));
  const outlooks = deps.outlooks ?? (async () => (await import("./weather-outlooks.server.ts")).loadCpcOutlooks(deps));
  const [y, cot, petroleum, gas, wasde, realYields, pink, fao, cash, w, o, second] = await Promise.all([
    yahooFeeds(deps),
    safeFeed(loadCommodityCot(deps), "CFTC Commitments of Traders (Disaggregated, futures only)"),
    safeFeed(loadPetroleumBest(deps), "US Energy Information Administration (weekly petroleum)"),
    safeFeed(loadGasStorage(deps), "US Energy Information Administration (weekly natural gas storage)"),
    safeFeed(loadWasde(deps), "USDA World Agricultural Supply and Demand Estimates"),
    safeFeed(loadRealYields(deps), "US Treasury (daily real yield curve)"),
    safeFeed(loadWorldPrices(deps), "World Bank Commodity Price Data (Pink Sheet)"),
    safeFeed(loadFaoFood(deps), "FAO Food Price Index"),
    safeFeed(loadCashPrices(deps), CASH_SOURCE),
    weather().catch(() => null),
    outlooks().catch(() => null),
    loadSecondPrices(deps),
  ]);
  return { at: new Date(nowOf(deps)).toISOString(), ...y, cot, petroleum, gas, wasde, realYields, pink, fao, cash, outlooks: o, weather: w, second };
}

// One combined answer per server, fresh for two minutes; after that a page gets the kept answer at once while a new
// read runs behind it (shared-answer.ts; live check 49279023696 waited 15 s on a full re-read).
//
// Cold start (commodities3): a new server process answers its first pages from the stored copies the collector keeps
// (storeOnly: one kv read a feed, no outside request) while the full read runs behind it.
export async function commoditiesSeed(load: (deps: CommodityDeps) => Promise<CommoditiesView> = loadCommodities): Promise<CommoditiesView | null> {
  try {
    const v = await load({ storeOnly: true });
    return v.prices?.data ? v : null;
  } catch {
    return null;
  }
}
const shared = sharedAnswer(() => loadCommodities(), 2 * MIN, Date.now, { seed: () => commoditiesSeed() });
export function loadCommoditiesShared(): Promise<CommoditiesView> {
  return shared();
}

/** Collector step: brings every commodity feed up to date (each asks its host only when its copy is stale). */
export async function collectCommodities(sql: NonNullable<FeedDeps["sql"]>, opts: { budgetMs?: number } = {}): Promise<string> {
  const budget = Math.max(0, opts.budgetMs ?? 40_000);
  if (budget < 5_000) return "commodities skipped: out of time";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), budget);
  });
  try {
    // The Weather tab's collector keeps its own drought, ENSO and outlook feeds; this step reads none of them.
    const v = await Promise.race([loadCommodities({ sql, weather: async () => null, outlooks: async () => null }), over]);
    if (!v) return "commodities partial: out of time";
    const feeds = [v.prices, v.curves, v.seasons, v.cot, v.petroleum, v.gas, v.wasde, v.realYields, v.pink, v.fao, v.cash];
    const withData = feeds.filter((f) => f.data != null).length;
    const paused = feeds.filter(refusedNote).map((f) => f.source);
    return `commodities ${withData} of ${feeds.length} feeds hold figures${paused.length ? `; paused: ${paused.join(", ")}` : ""}`;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
