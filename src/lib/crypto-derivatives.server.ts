// Loaders for the Crypto tab's derivatives panel: Deribit volatility and funding, cross-venue funding from
// Hyperliquid, OKX positioning, Kraken Futures, Bybit (switched off by default) and Bitfinex margin. Each is kept in
// kv under its own key with its own refresh interval and pauses for a day after a refusal (see feed-cache.server.ts).
// Shown as context only; none of it is used in any score.
import { loadFeed, safeFeed as safe, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { DERIBIT_COINS, deribitRow, DVOL_DAYS, dvolUrl, fundingUrl, hvUrl, lastDvolDays, type DeribitCoin, type DeribitVol } from "./outside/deribit-vol.ts";
import { dvolDays, dvolSpec, KEEP } from "./sent5/keep.ts";
import { beside, keepDays, pastMissing } from "./sent5/keep.server.ts";
import { HL_FUNDING_BODY, HL_INFO, parseCrossFunding, type CrossFunding } from "./outside/hyperliquid-funding.ts";
import { OKX_COINS, okxUrls, parseOkxPositioning, type OkxPositioning } from "./outside/okx-positioning.ts";
import { KRAKEN_FUTURES_API, KRAKEN_HISTORY_SYMBOL, parseKrakenFundingHistory, parseKrakenTickers, type KrakenFutures } from "./outside/kraken-futures.ts";
import { BYBIT_ENV, BYBIT_SYMBOLS, bybitOn, bybitUrls, parseBybit, type BybitPositioning } from "./outside/bybit-positioning.ts";
import { BITFINEX_PAIRS, bitfinexRow, bitfinexUrl, type BitfinexMargin } from "./outside/bitfinex-margin.ts";

const MIN = 60_000;

export async function loadDeribitVol(deps: FeedDeps = {}): Promise<FeedView<DeribitVol[]>> {
  const now = deps.now ?? Date.now();
  const candles: Array<[DeribitCoin, unknown]> = [];
  const view = await loadFeed<DeribitVol[]>({
    key: "feed:deribit-vol", source: "Deribit", refreshMs: 15 * MIN,
    read: async (get) => {
      const rows = await Promise.all(DERIBIT_COINS.map(async (coin) => {
        // sent6: the same request asks further back while days of the past are not kept yet (switch mood-days).
        let days = DVOL_DAYS;
        await beside(async (sql) => { if (await pastMissing(sql, dvolSpec(coin), DVOL_DAYS, now)) days = KEEP.backDays; }, deps.sql);
        const [d, h, f] = await Promise.all([get(dvolUrl(coin, now, days)), get(hvUrl(coin)), get(fundingUrl(coin, now))]);
        candles.push([coin, d]);
        return deribitRow(coin, days > DVOL_DAYS ? lastDvolDays(d, now) : d, h, f);
      }));
      const ok = rows.filter((r): r is DeribitVol => r != null);
      return ok.length ? ok : null;
    },
  }, deps);
  // sent5: each finished day's close is kept from the same answer (switch mood-days).
  if (candles.length) await beside(async (sql) => { for (const [coin, d] of candles) await keepDays(sql, dvolSpec(coin), dvolDays(d), now); }, deps.sql);
  return view;
}

export function loadCrossFunding(deps: FeedDeps = {}): Promise<FeedView<CrossFunding>> {
  return loadFeed<CrossFunding>({
    key: "feed:hyperliquid-funding", source: "Hyperliquid", refreshMs: 10 * MIN,
    read: async (get) => parseCrossFunding(await get(HL_INFO, { method: "POST", body: HL_FUNDING_BODY })),
  }, deps);
}

export function loadOkxPositioning(deps: FeedDeps = {}): Promise<FeedView<OkxPositioning[]>> {
  return loadFeed<OkxPositioning[]>({
    key: "feed:okx-positioning", source: "OKX", refreshMs: 30 * MIN,
    read: async (get) => {
      const out: OkxPositioning[] = [];
      // One after another: OKX allows five of these a second or two.
      for (const coin of OKX_COINS) {
        const u = okxUrls(coin);
        const ratio = await get(u.ratio);
        const taker = await get(u.taker);
        const oi = await get(u.oi);
        const row = parseOkxPositioning(coin, ratio, taker, oi);
        if (row) out.push(row);
      }
      return out.length ? out : null;
    },
  }, deps);
}

export function loadKrakenFutures(deps: FeedDeps = {}): Promise<FeedView<KrakenFutures>> {
  return loadFeed<KrakenFutures>({
    key: "feed:kraken-futures", source: "Kraken Futures", refreshMs: 60 * MIN, timeoutMs: 9000,
    read: async (get) => {
      const [t, h] = await Promise.all([get(`${KRAKEN_FUTURES_API}/tickers`), get(`${KRAKEN_FUTURES_API}/historical-funding-rates?symbol=${KRAKEN_HISTORY_SYMBOL}`)]);
      const perps = parseKrakenTickers(t);
      const hist = parseKrakenFundingHistory(h);
      if (!perps.length && hist.day == null) return null;
      return { perps, btcFundingDay: hist.day, btcFundingWeek: hist.week };
    },
  }, deps);
}

export function loadBybit(deps: FeedDeps & { env?: Record<string, string | undefined> } = {}): Promise<FeedView<BybitPositioning[]>> {
  return loadFeed<BybitPositioning[]>({
    key: "feed:bybit-positioning", source: "Bybit", refreshMs: 30 * MIN,
    off: bybitOn(deps.env) ? null : `Switched off: Bybit refused this site's machine on 2026-12-05 (it blocks the country). Set ${BYBIT_ENV}=1 in Vercel to try it from the server.`,
    read: async (get) => {
      const out: BybitPositioning[] = [];
      for (const [symbol, coin] of BYBIT_SYMBOLS) {
        const u = bybitUrls(symbol);
        const row = parseBybit(symbol, coin, await get(u.oi), await get(u.ratio));
        if (row) out.push(row);
      }
      return out.length ? out : null;
    },
  }, deps);
}

export function loadBitfinexMargin(deps: FeedDeps = {}): Promise<FeedView<BitfinexMargin[]>> {
  const now = deps.now ?? Date.now();
  return loadFeed<BitfinexMargin[]>({
    key: "feed:bitfinex-margin", source: "Bitfinex", refreshMs: 15 * MIN,
    read: async (get) => {
      const out: BitfinexMargin[] = [];
      const dayAgo = now - 86400_000;
      // One after another, eight in all: Bitfinex allows 15 stats requests a minute.
      for (const [pair, coin] of BITFINEX_PAIRS) {
        const l = await get(bitfinexUrl(pair, "long"));
        const s = await get(bitfinexUrl(pair, "short"));
        const la = await get(bitfinexUrl(pair, "long", dayAgo));
        const sa = await get(bitfinexUrl(pair, "short", dayAgo));
        const row = bitfinexRow(coin, l, s, la, sa);
        if (row) out.push(row);
      }
      return out.length ? out : null;
    },
  }, deps);
}

export type CryptoDerivatives = {
  deribit: FeedView<DeribitVol[]>;
  funding: FeedView<CrossFunding>;
  okx: FeedView<OkxPositioning[]>;
  kraken: FeedView<KrakenFutures>;
  bybit: FeedView<BybitPositioning[]>;
  bitfinex: FeedView<BitfinexMargin[]>;
};

/** Every derivatives feed at once; each fails on its own. */
export async function loadCryptoDerivatives(deps: FeedDeps = {}): Promise<CryptoDerivatives> {
  const [deribit, funding, okx, kraken, bybit, bitfinex] = await Promise.all([
    safe(loadDeribitVol(deps), "Deribit"), safe(loadCrossFunding(deps), "Hyperliquid"), safe(loadOkxPositioning(deps), "OKX"),
    safe(loadKrakenFutures(deps), "Kraken Futures"), safe(loadBybit(deps), "Bybit"), safe(loadBitfinexMargin(deps), "Bitfinex"),
  ]);
  return { deribit, funding, okx, kraken, bybit, bitfinex };
}
