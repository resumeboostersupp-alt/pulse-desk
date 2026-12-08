// Loaders for the free-data sweep of 2026-12-06: one card per tab, each source kept in kv (feed-cache.server.ts), read
// with a time budget and a per-request timeout, and paused for a day after a 403, 418, 429 or 451. A failed read keeps
// the last figures. Nothing here is a forecast; every figure is shown as context and is not used in any score.
// Parsers and the facts each relies on are in src/lib/outside/{macro,fx,weather,futures,crypto,politics,nfl,cheap}-sweep.ts.
import { keyOffText, loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { readSecret } from "./outside/keyed-sources.ts";
import {
  BLS_V1_URL,
  EIA_SIGNUP_930,
  PD_SERIES,
  blsExtrasBody,
  dtsTaxUrl,
  gridDemandUrl,
  parseBlsExtras,
  parseGridDemand,
  parsePdSeries,
  parseTaxReceipts,
  pdSeriesUrl,
  type BlsExtra,
  type GridDemand,
  type PdSeries,
  type TaxReceipts,
} from "./outside/macro-sweep.ts";
import { H10_URL, parseH10, parseTreasuryFx, treasuryFxUrl, type H10View, type TreasuryFxView } from "./outside/fx-sweep.ts";
import { NINO_URL, parseDrought, parseNinoWeekly, usdmUrl, type DroughtView, type NinoView } from "./outside/weather-sweep.ts";
import { managedMoneyUrl, parseManagedMoney, type MmRow } from "./outside/futures-sweep.ts";
import {
  KRAKEN_OI_SYMBOLS,
  OKX_OPTION_COINS,
  PAPRIKA_URL,
  krakenOiUrl,
  okxOptionRatioUrl,
  parseKrakenOi,
  parseOkxOptionRatio,
  parsePaprikaGlobal,
  type OiHistory,
  type PaprikaGlobal,
  type PutCall,
} from "./outside/crypto-sweep.ts";
import { POLITICS_EVENTS_URL, buildPoliticsTape, parsePoliticsEvents, politicsTradesUrl, type PoliticsTape } from "./outside/politics-sweep.ts";
import { QBR_URL, parseQbr, type QbrView } from "./outside/nfl-sweep.ts";
import { compareRegSho, lastWeekdays, parseRegSho, regShoUrl, type ThresholdList, type ThresholdView } from "./outside/cheap-sweep.ts";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
export type SweepDeps = FeedDeps & { env?: Record<string, string | undefined> };
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const nowOf = (deps: FeedDeps) => deps.now ?? Date.now();

// ---------------------------------------------------------------- Economy tab

export function loadBlsExtras(deps: SweepDeps = {}): Promise<FeedView<BlsExtra[]>> {
  // v1 allows 25 queries a day per address, shared with the site's other BLS reader: one query every 12 hours.
  const year = new Date(nowOf(deps)).getUTCFullYear();
  return loadFeed<BlsExtra[]>({ key: "feed:sweep-bls-extras", source: "Bureau of Labor Statistics", refreshMs: 12 * HOUR, read: async (get) => parseBlsExtras(await get(BLS_V1_URL, { method: "POST", body: blsExtrasBody(year) })) }, deps);
}

export function loadTaxReceipts(deps: SweepDeps = {}): Promise<FeedView<TaxReceipts>> {
  const from = isoDay(nowOf(deps) - 400 * DAY);
  return loadFeed<TaxReceipts>({ key: "feed:sweep-dts-taxes", source: "US Treasury, Daily Treasury Statement", refreshMs: 6 * HOUR, read: async (get) => parseTaxReceipts(await get(dtsTaxUrl(from))) }, deps);
}

export function loadPrimaryDealers(deps: SweepDeps = {}): Promise<FeedView<PdSeries[]>> {
  // Weekly (as of Wednesday, out the next Thursday): a day is plenty. Three requests, one per series.
  return loadFeed<PdSeries[]>({
    key: "feed:sweep-nyfed-pd", source: "New York Fed", refreshMs: DAY, budgetMs: 12000,
    read: async (get) => {
      const xs = await Promise.all(PD_SERIES.map(async (s) => parsePdSeries(await get(pdSeriesUrl(s.key)), s.key)));
      const out = xs.filter((x): x is PdSeries => x != null);
      return out.length ? out : null;
    },
  }, deps);
}

export function loadGridDemand(deps: SweepDeps = {}): Promise<FeedView<GridDemand>> {
  const key = readSecret("EIA_API_KEY", deps.env);
  return loadFeed<GridDemand>({
    key: "feed:sweep-eia930", source: "US Energy Information Administration (EIA-930)", refreshMs: 6 * HOUR,
    off: key ? null : keyOffText(["EIA_API_KEY"], EIA_SIGNUP_930),
    // The key travels only in this request's address; it is never returned, stored or logged.
    read: async (get) => parseGridDemand(await get(gridDemandUrl(key as string))),
  }, deps);
}

export type EconomySweep = { bls: FeedView<BlsExtra[]>; taxes: FeedView<TaxReceipts>; dealers: FeedView<PdSeries[]>; grid: FeedView<GridDemand> };

export async function loadEconomySweep(deps: SweepDeps = {}): Promise<EconomySweep> {
  const [bls, taxes, dealers, grid] = await Promise.all([
    safeFeed(loadBlsExtras(deps), "Bureau of Labor Statistics"),
    safeFeed(loadTaxReceipts(deps), "US Treasury, Daily Treasury Statement"),
    safeFeed(loadPrimaryDealers(deps), "New York Fed"),
    safeFeed(loadGridDemand(deps), "US Energy Information Administration (EIA-930)"),
  ]);
  return { bls, taxes, dealers, grid };
}

// ---------------------------------------------------------------- Currencies tab

export type FxSweep = { h10: FeedView<H10View>; treasury: FeedView<TreasuryFxView> };

export async function loadFxSweep(deps: SweepDeps = {}): Promise<FxSweep> {
  const from = isoDay(nowOf(deps) - 400 * DAY);
  const [h10, treasury] = await Promise.all([
    safeFeed(loadFeed<H10View>({ key: "feed:sweep-h10", source: "Federal Reserve Board (H.10)", refreshMs: 12 * HOUR, read: async (get) => parseH10(await get(H10_URL, { as: "text" })) }, deps), "Federal Reserve Board (H.10)"),
    safeFeed(loadFeed<TreasuryFxView>({ key: "feed:sweep-treasury-fx", source: "US Treasury, reporting rates of exchange", refreshMs: DAY, read: async (get) => parseTreasuryFx(await get(treasuryFxUrl(from))) }, deps), "US Treasury, reporting rates of exchange"),
  ]);
  return { h10, treasury };
}

// ---------------------------------------------------------------- Weather tab

export type WeatherSweep = { nino: FeedView<NinoView>; drought: FeedView<DroughtView> };

export async function loadWeatherSweep(deps: SweepDeps = {}): Promise<WeatherSweep> {
  const now = nowOf(deps);
  const [nino, drought] = await Promise.all([
    safeFeed(loadFeed<NinoView>({ key: "feed:sweep-cpc-nino", source: "NOAA Climate Prediction Center", refreshMs: 12 * HOUR, conditional: true /* one static file; CPC answers If-Modified-Since with 304 (checked 2026-12-08) */, read: async (get) => parseNinoWeekly(await get(NINO_URL, { as: "text" })) }, deps), "NOAA Climate Prediction Center"),
    safeFeed(loadFeed<DroughtView>({ key: "feed:sweep-usdm", source: "US Drought Monitor", refreshMs: 12 * HOUR, read: async (get) => parseDrought(await get(usdmUrl(isoDay(now - 120 * DAY), isoDay(now)), { as: "text" })) }, deps), "US Drought Monitor"),
  ]);
  return { nino, drought };
}

// ---------------------------------------------------------------- Futures tab

export type FuturesSweep = { managedMoney: FeedView<{ date: string; rows: MmRow[] }> };

export async function loadFuturesSweep(deps: SweepDeps = {}): Promise<FuturesSweep> {
  const from = isoDay(nowOf(deps) - 371 * DAY);
  const managedMoney = await safeFeed(
    loadFeed<{ date: string; rows: MmRow[] }>({ key: "feed:sweep-cftc-mm", source: "CFTC Commitments of Traders (Disaggregated)", refreshMs: 12 * HOUR, read: async (get) => parseManagedMoney(await get(managedMoneyUrl(from))) }, deps),
    "CFTC Commitments of Traders (Disaggregated)",
  );
  return { managedMoney };
}

// ---------------------------------------------------------------- Crypto and Options tabs

export type CryptoSweep = { paprika: FeedView<PaprikaGlobal>; krakenOi: FeedView<OiHistory[]> };

export async function loadCryptoSweep(deps: SweepDeps = {}): Promise<CryptoSweep> {
  const now = nowOf(deps);
  const [paprika, krakenOi] = await Promise.all([
    // Keyless CoinPaprika allows 20,000 calls a month per address; every 30 minutes is about 1,500.
    safeFeed(loadFeed<PaprikaGlobal>({ key: "feed:sweep-paprika", source: "CoinPaprika", refreshMs: HOUR / 2, read: async (get) => parsePaprikaGlobal(await get(PAPRIKA_URL)) }, deps), "CoinPaprika"),
    safeFeed(
      loadFeed<OiHistory[]>({
        key: "feed:sweep-kraken-oi", source: "Kraken Futures", refreshMs: 3 * HOUR,
        read: async (get) => {
          const xs = await Promise.all(KRAKEN_OI_SYMBOLS.map(async (s) => parseKrakenOi(await get(krakenOiUrl(s.symbol, now)), s.coin)));
          const out = xs.filter((x): x is OiHistory => x != null);
          return out.length ? out : null;
        },
      }, deps),
      "Kraken Futures",
    ),
  ]);
  return { paprika, krakenOi };
}

export type OptionsSweep = { putCall: FeedView<PutCall[]> };

export async function loadOptionsSweep(deps: SweepDeps = {}): Promise<OptionsSweep> {
  const putCall = await safeFeed(
    loadFeed<PutCall[]>({
      key: "feed:sweep-okx-putcall", source: "OKX", refreshMs: 3 * HOUR,
      read: async (get) => {
        const xs = await Promise.all(OKX_OPTION_COINS.map(async (c) => parseOkxOptionRatio(await get(okxOptionRatioUrl(c)), c)));
        const out = xs.filter((x): x is PutCall => x != null);
        return out.length ? out : null;
      },
    }, deps),
    "OKX",
  );
  return { putCall };
}

// ---------------------------------------------------------------- Politics tab

export type PoliticsSweep = { tape: FeedView<PoliticsTape> };

export async function loadPoliticsSweep(deps: SweepDeps = {}): Promise<PoliticsSweep> {
  const tape = await safeFeed(
    loadFeed<PoliticsTape>({
      // The events list is about 1 MB (every market inline); once an hour is enough for a day's tape.
      key: "feed:sweep-poly-politics", source: "Polymarket", refreshMs: HOUR, budgetMs: 12000,
      read: async (get) => {
        const events = parsePoliticsEvents(await get(POLITICS_EVENTS_URL));
        if (!events) return null;
        return buildPoliticsTape(events, await get(politicsTradesUrl(events.flatMap((e) => e.conditions))), nowOf(deps));
      },
    }, deps),
    "Polymarket",
  );
  return { tape };
}

// ---------------------------------------------------------------- NFL tab

export type NflSweep = { qbr: FeedView<QbrView> };

export async function loadNflSweep(deps: SweepDeps = {}): Promise<NflSweep> {
  const qbr = await safeFeed(
    // About 2.5 MB of CSV, updated after each week's games: twelve hours, with a longer timeout for the file.
    loadFeed<QbrView>({ key: "feed:sweep-qbr", source: "nflverse (ESPN Total QBR)", refreshMs: 12 * HOUR, budgetMs: 20000, timeoutMs: 18000, read: async (get) => parseQbr(await get(QBR_URL, { as: "text" })) }, deps),
    "nflverse (ESPN Total QBR)",
  );
  return { qbr };
}

// ---------------------------------------------------------------- Under $10 tab

export type CheapSweep = { threshold: FeedView<ThresholdView> };

export async function loadCheapSweep(deps: SweepDeps = {}): Promise<CheapSweep> {
  const days = lastWeekdays(nowOf(deps), 3);
  const threshold = await safeFeed(
    loadFeed<ThresholdView>({
      key: "feed:sweep-regsho", source: "Nasdaq Trader (Reg SHO threshold list)", refreshMs: 6 * HOUR,
      read: async (get) => {
        // The newest two lists found among the last three weekdays (a holiday has no file and answers 404).
        const got: ThresholdList[] = [];
        for (const d of days) {
          if (got.length === 2) break;
          const list = parseRegSho(await get(regShoUrl(d), { as: "text" }), `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`);
          if (list) got.push(list);
        }
        return got.length ? compareRegSho(got[0], got[1] ?? null) : null;
      },
    }, deps),
    "Nasdaq Trader (Reg SHO threshold list)",
  );
  return { threshold };
}
