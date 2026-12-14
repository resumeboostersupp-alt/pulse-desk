// Loaders for free-data sweep 2 (2026-12-06): new free sources, one loader per host, each kept in kv
// (feed-cache.server.ts), read with a time budget and a per-request timeout, and paused for a day after a 403, 418,
// 429 or 451. A failed read keeps the last figures. Nothing here is a forecast; every figure is shown as context and
// is not used in any score. Parsers, and the facts each relies on, are in src/lib/outside/*-sweep2.ts.
import { loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { UMICH_ICS_URL, UMICH_PX_URL, avgRatesUrl, interestExpenseUrl, parseInterestCost, parseUmich, type InterestCost, type UmichView } from "./outside/macro-sweep2.ts";
import { SNOW_URL, TELE_INDEXES, parseSnow, parseTele, type SnowView, type TeleView } from "./outside/weather-sweep2.ts";
import { parseTff, tffUrl, type TffView } from "./outside/futures-sweep2.ts";
import {
  DERIBIT_COINS,
  LLAMA_CHAINS_URL,
  LLAMA_DEXS_URL,
  LLAMA_STABLES_URL,
  OKX_LIQ,
  deribitFuturesUrl,
  okxLiqUrl,
  parseBasis,
  parseChains,
  parseDexs,
  parseLiquidations,
  parseStables,
  type BasisView,
  type ChainsView,
  type DexView,
  type LiqView,
  type StablesView,
} from "./outside/crypto-sweep2.ts";
import { floorWeeks, houseFloorUrl, parseHouseFloor, type FloorView } from "./outside/politics-sweep2.ts";
import { type FpiView } from "./outside/nfl-sweep2.ts";
import { ESPN_UNAVAILABLE } from "./refused-hosts.ts";
import { USASPENDING_URL, awardsBody, parseAwards, parseTrials, trialsUrl, type AwardRow, type TrialsView } from "./outside/stocks-sweep2.ts";
import { parseTrials5, trialsUrl5, type TrialRow5 } from "./catalysts5/calendar.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const nowOf = (deps: FeedDeps) => deps.now ?? Date.now();
const all = <T,>(xs: Array<T | null>) => {
  const out = xs.filter((x): x is T => x != null);
  return out.length ? out : null;
};

// ---------------------------------------------------------------- Economy and Macro

/** University of Michigan sentiment and inflation expectations: two small CSVs, monthly; read twice a day. */
export function loadUmich(deps: FeedDeps = {}): Promise<FeedView<UmichView>> {
  return loadFeed<UmichView>({
    key: "feed:sweep2-umich", source: "University of Michigan Surveys of Consumers", refreshMs: 12 * HOUR,
    read: async (get) => {
      const ics = await get(UMICH_ICS_URL, { as: "text" });
      return parseUmich(ics, ics == null ? null : await get(UMICH_PX_URL, { as: "text" }));
    },
  }, deps);
}

/** Treasury interest expense and average rates: monthly; read twice a day. */
export function loadInterestCost(deps: FeedDeps = {}): Promise<FeedView<InterestCost>> {
  const now = nowOf(deps);
  const from = `${isoDay(now - 400 * DAY).slice(0, 7)}-01`;
  return loadFeed<InterestCost>({
    key: "feed:sweep2-interest", source: "US Treasury Fiscal Data", refreshMs: 12 * HOUR,
    read: async (get) => {
      const [exp, avg] = await Promise.all([get(interestExpenseUrl(from)), get(avgRatesUrl(from))]);
      return parseInterestCost(exp, avg);
    },
  }, deps);
}

export type EconomySweep2 = { umich: FeedView<UmichView> };
export type MacroSweep2 = { interest: FeedView<InterestCost> };

export async function loadEconomySweep2(deps: FeedDeps = {}): Promise<EconomySweep2> {
  return { umich: await safeFeed(loadUmich(deps), "University of Michigan Surveys of Consumers") };
}
export async function loadMacroSweep2(deps: FeedDeps = {}): Promise<MacroSweep2> {
  return { interest: await safeFeed(loadInterestCost(deps), "US Treasury Fiscal Data") };
}

// ---------------------------------------------------------------- Weather

/** AO and NAO with the GFS 15-day forecast: two 85 KB files, updated daily; read every six hours. */
export function loadTeleconnections(deps: FeedDeps = {}): Promise<FeedView<TeleView[]>> {
  return loadFeed<TeleView[]>({
    key: "feed:sweep2-tele", source: "NOAA Climate Prediction Center", refreshMs: 6 * HOUR, budgetMs: 12000,
    read: async (get) => all(await Promise.all(TELE_INDEXES.map(async (t) => parseTele(await get(t.url, { as: "text" }), t.key, t.name)))),
  }, deps);
}

/** NOHRSC national snow analysis: one page, daily; read every six hours. */
export function loadSnow(deps: FeedDeps = {}): Promise<FeedView<SnowView>> {
  return loadFeed<SnowView>({ key: "feed:sweep2-snow", source: "NOAA NOHRSC", refreshMs: 6 * HOUR, read: async (get) => parseSnow(await get(SNOW_URL, { as: "text" })) }, deps);
}

export type WeatherSweep2 = { tele: FeedView<TeleView[]>; snow: FeedView<SnowView> };

export async function loadWeatherSweep2(deps: FeedDeps = {}): Promise<WeatherSweep2> {
  const [tele, snow] = await Promise.all([safeFeed(loadTeleconnections(deps), "NOAA Climate Prediction Center"), safeFeed(loadSnow(deps), "NOAA NOHRSC")]);
  return { tele, snow };
}

// ---------------------------------------------------------------- Futures, Currencies, Options (CFTC TFF)

/** CFTC Traders in Financial Futures: one 330 KB request for a year of fifteen markets; weekly, read twice a day. */
export function loadTff(deps: FeedDeps = {}): Promise<FeedView<TffView>> {
  const from = isoDay(nowOf(deps) - 371 * DAY);
  return safeFeed(
    loadFeed<TffView>({ key: "feed:sweep2-tff", source: "CFTC Traders in Financial Futures", refreshMs: 12 * HOUR, budgetMs: 12000, timeoutMs: 11000, read: async (get) => parseTff(await get(tffUrl(from))) }, deps),
    "CFTC Traders in Financial Futures",
  );
}

/** Deribit dated futures for BTC and ETH: two requests; read every 30 minutes. */
export function loadBasis(deps: FeedDeps = {}): Promise<FeedView<BasisView[]>> {
  const now = nowOf(deps);
  return safeFeed(
    loadFeed<BasisView[]>({
      key: "feed:sweep2-deribit-basis", source: "Deribit", refreshMs: 30 * MIN,
      read: async (get) => all(await Promise.all(DERIBIT_COINS.map(async (c) => parseBasis(await get(deribitFuturesUrl(c)), c, now)))),
    }, deps),
    "Deribit",
  );
}

export type FuturesSweep2 = { tff: FeedView<TffView>; basis: FeedView<BasisView[]> };

export async function loadFuturesSweep2(deps: FeedDeps = {}): Promise<FuturesSweep2> {
  const [tff, basis] = await Promise.all([loadTff(deps), loadBasis(deps)]);
  return { tff, basis };
}

// ---------------------------------------------------------------- Crypto and Live

/** DefiLlama stablecoins (600 KB): every six hours. */
export function loadStables(deps: FeedDeps = {}): Promise<FeedView<StablesView>> {
  return safeFeed(
    loadFeed<StablesView>({ key: "feed:sweep2-llama-stables", source: "DefiLlama", refreshMs: 6 * HOUR, budgetMs: 12000, timeoutMs: 11000, read: async (get) => parseStables(await get(LLAMA_STABLES_URL)) }, deps),
    "DefiLlama",
  );
}

/** DefiLlama chains (60 KB) and DEX overview (2.7 MB): every six hours. */
export function loadDefi(deps: FeedDeps = {}): Promise<FeedView<{ chains: ChainsView | null; dexs: DexView | null }>> {
  return safeFeed(
    loadFeed<{ chains: ChainsView | null; dexs: DexView | null }>({
      key: "feed:sweep2-llama-defi", source: "DefiLlama", refreshMs: 6 * HOUR, budgetMs: 18000, timeoutMs: 16000,
      read: async (get) => {
        const [c, d] = await Promise.all([get(LLAMA_CHAINS_URL), get(LLAMA_DEXS_URL)]);
        const chains = parseChains(c);
        const dexs = parseDexs(d);
        return chains || dexs ? { chains, dexs } : null;
      },
    }, deps),
    "DefiLlama",
  );
}

export type CryptoSweep2 = { stables: FeedView<StablesView>; defi: FeedView<{ chains: ChainsView | null; dexs: DexView | null }> };

export async function loadCryptoSweep2(deps: FeedDeps = {}): Promise<CryptoSweep2> {
  const [stables, defi] = await Promise.all([loadStables(deps), loadDefi(deps)]);
  return { stables, defi };
}

/** OKX forced closes on the BTC and ETH perpetuals: two requests; read every five minutes. */
export function loadLiquidations(deps: FeedDeps = {}): Promise<FeedView<LiqView[]>> {
  return safeFeed(
    loadFeed<LiqView[]>({
      key: "feed:sweep2-okx-liq", source: "OKX", refreshMs: 5 * MIN,
      read: async (get) => all(await Promise.all(OKX_LIQ.map(async (x) => parseLiquidations(await get(okxLiqUrl(x.family)), x.coin, x.ctVal)))),
    }, deps),
    "OKX",
  );
}

export type LiveSweep2 = { liquidations: FeedView<LiqView[]> };
export async function loadLiveSweep2(deps: FeedDeps = {}): Promise<LiveSweep2> {
  return { liquidations: await loadLiquidations(deps) };
}

// ---------------------------------------------------------------- Politics

/** The House floor schedule: one small XML a week (two tries at a weekend); read every three hours. */
export function loadHouseFloor(deps: FeedDeps = {}): Promise<FeedView<FloorView>> {
  const weeks = floorWeeks(nowOf(deps));
  return safeFeed(
    loadFeed<FloorView>({
      key: "feed:sweep2-house-floor", source: "US House, Majority Leader's floor schedule", refreshMs: 3 * HOUR,
      read: async (get) => {
        for (const w of weeks) {
          const v = parseHouseFloor(await get(houseFloorUrl(w), { as: "text" }));
          if (v) return v;
        }
        return null;
      },
    }, deps),
    "US House, Majority Leader's floor schedule",
  );
}

export type PoliticsSweep2 = { floor: FeedView<FloorView> };
export async function loadPoliticsSweep2(deps: FeedDeps = {}): Promise<PoliticsSweep2> {
  return { floor: await loadHouseFloor(deps) };
}

// ---------------------------------------------------------------- NFL

/** ESPN FPI: not read (feeds round 2, 2026-12-08). ESPN refuses this site, so the panel says so and no request is made. */
export async function loadFpi(_deps: FeedDeps = {}): Promise<FeedView<FpiView>> {
  return { source: "ESPN Football Power Index", data: null, readAt: null, note: ESPN_UNAVAILABLE, off: ESPN_UNAVAILABLE };
}

export type NflSweep2 = { fpi: FeedView<FpiView> };
export async function loadNflSweep2(deps: FeedDeps = {}): Promise<NflSweep2> {
  return { fpi: await loadFpi(deps) };
}

// ---------------------------------------------------------------- Stocks, Under $10, Before a sharp rise

/** Phase 3 trials completing in the next 30 days: one request; read every twelve hours. */
export function loadTrials(deps: FeedDeps = {}): Promise<FeedView<TrialsView>> {
  const now = nowOf(deps);
  return safeFeed(
    loadFeed<TrialsView>({ key: "feed:sweep2-trials", source: "ClinicalTrials.gov", refreshMs: 12 * HOUR, read: async (get) => parseTrials(await get(trialsUrl(isoDay(now), isoDay(now + 30 * DAY)))) }, deps),
    "ClinicalTrials.gov",
  );
}

/**
 * catalysts5: phase 2 and 3 industry trials whose primary completion falls in the next 120 days, for the Catalysts
 * tab's calendar (sponsor names are matched to listed companies there). Up to three pages of 1,000; read every twelve
 * hours by the same "trials" warm step as the 30-day list above (one reader of clinicaltrials.gov).
 */
export function loadTrials5(deps: FeedDeps = {}): Promise<FeedView<{ rows: TrialRow5[]; total: number | null; from: string; to: string }>> {
  const now = nowOf(deps);
  const from = isoDay(now), to = isoDay(now + 120 * DAY);
  return safeFeed(
    loadFeed<{ rows: TrialRow5[]; total: number | null; from: string; to: string }>({
      key: "feed:catalysts5-trials", source: "ClinicalTrials.gov", refreshMs: 12 * HOUR, budgetMs: 25_000, timeoutMs: 20_000,
      read: async (get) => {
        const rows: TrialRow5[] = [];
        let token: string | null = null, total: number | null = null;
        for (let page = 0; page < 3; page++) {
          const got = parseTrials5(await get(trialsUrl5(from, to, token)));
          if (!got) return rows.length ? { rows, total, from, to } : null;
          rows.push(...got.rows);
          total = got.total ?? total;
          token = got.next;
          if (!token) break;
        }
        return { rows, total, from, to };
      },
    }, deps),
    "ClinicalTrials.gov",
  );
}

/** The largest new federal contracts of the last ten days: one POST; read every twelve hours. */
export function loadAwards(deps: FeedDeps = {}): Promise<FeedView<AwardRow[]>> {
  const now = nowOf(deps);
  return safeFeed(
    loadFeed<AwardRow[]>({
      key: "feed:sweep2-usaspending", source: "USAspending.gov", refreshMs: 12 * HOUR, budgetMs: 15000, timeoutMs: 14000,
      read: async (get) => {
        const rows = parseAwards(await get(USASPENDING_URL, { method: "POST", body: awardsBody(isoDay(now - 10 * DAY), isoDay(now)) }));
        return rows && rows.length ? rows : null;
      },
    }, deps),
    "USAspending.gov",
  );
}

export type TrialsSweep2 = { trials: FeedView<TrialsView> };
export type StocksSweep2 = { awards: FeedView<AwardRow[]> };
export async function loadTrialsSweep2(deps: FeedDeps = {}): Promise<TrialsSweep2> {
  return { trials: await loadTrials(deps) };
}
export async function loadStocksSweep2(deps: FeedDeps = {}): Promise<StocksSweep2> {
  return { awards: await loadAwards(deps) };
}

// ---------------------------------------------------------------- Today: a few headline figures from the feeds above

export type TodaySweep2 = {
  umich: UmichView | null;
  ao: TeleView | null;
  snow: SnowView | null;
  stables: StablesView | null;
  interest: InterestCost | null;
};

/** Reads the same kv-kept feeds as the tab cards (no extra outside request when they are fresh). */
export async function loadTodaySweep2(deps: FeedDeps = {}): Promise<TodaySweep2> {
  const [u, t, s, st, i] = await Promise.all([
    safeFeed(loadUmich(deps), "University of Michigan Surveys of Consumers"),
    safeFeed(loadTeleconnections(deps), "NOAA Climate Prediction Center"),
    safeFeed(loadSnow(deps), "NOAA NOHRSC"),
    loadStables(deps),
    safeFeed(loadInterestCost(deps), "US Treasury Fiscal Data"),
  ]);
  return { umich: u.data, ao: t.data?.find((x) => x.key === "ao") ?? null, snow: s.data, stables: st.data, interest: i.data };
}
