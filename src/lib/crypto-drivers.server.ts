// The crypto drivers' loaders, the daily forward snapshot and its grader (owner 2026-12-06 crypto drivers brief;
// register 2026-12-07-crypto-drivers-history and 2026-12-07-crypto-drivers-forward).
//
// Page feeds (kv-kept, feed-cache.server.ts; a host that refuses is paused for a day, never switched):
//   feed:coin-daily:<COIN>     Coinbase daily candles, 300 days, every 6 hours (one request).
//   feed:coin-network:<COIN>   DefiLlama chain TVL and fees, or protocol fees, by the register's maps; 12 hours.
//   (commit sums)              GitHub stats/commit_activity of the coin's main repository, read from the crypto
//                              developer collector's store (crypto-dev.server.ts, the one GitHub reader for crypto,
//                              daily per repository); no GitHub request from a page view.
//   feed:coin-drivers-fng      alternative.me Fear and Greed, 400 days, 6 hours.
//   feed:coin-drivers-stables  DefiLlama total dollar stablecoin supply, last 400 days, 12 hours.
//   feed:coin-drivers-macro    Yahoo daily DX-Y.NYB, ^TNX and ^IXIC for a year, 6 hours.
//   feed:coin-eth-supply       ultrasound.money ether supply over 30 days (ETH page only), 6 hours.
//   feed:sweep-paprika         CoinPaprika global (shared with the Crypto tab's sweep card: same key and parser).
//   and coin-desk.server.ts's feeds (order flow, OKX history, CoinGecko supply, ETF flows, liquidations, positioning).
// Collector steps (ledger.server.ts): "coin drivers day" writes one row per coin and UTC day (estimates kind
// 'coin-drivers-day', kept 400 days) and the strip summary in kv 'coin-drivers-strip'; "grade coin drivers" grades
// them from Coinbase hourly candles and keeps the tally in kv 'coin-drivers-forward-tally'.
import type { Sql } from "./db.ts";
import { SHARED_FETCH } from "./polite-fetch.ts";
import { FeedRefused, loadFeed, makeGetter, safeFeed, type FeedDeps, type FeedView, type Getter } from "./feed-cache.server.ts";
import { COINBASE_API, coinOf, fundingIntervalHours, fundingPer8h, lastDayTaker, oiChange, parseCoinbaseCandles, type Candle } from "./coin-flow.ts";
import { BOARD_COIN_IDS } from "./market-lists.ts";
import { parsePaprikaGlobal, PAPRIKA_URL, type PaprikaGlobal } from "./outside/crypto-sweep.ts";
import { DERIBIT_API } from "./outside/deribit-vol.ts";
import * as D from "./crypto-drivers.ts";
import { COIN_REPOS, comboParts, corrReturns, divergence, driverCards, driverStrip, outlook, type DriverCard, type DriverInputs, type ComboView, type Divergence, type OutlookRow, type StripItem } from "./coin-drivers.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const STRIP_KEY = "coin-drivers-strip";
const TALLY_KEY = "coin-drivers-forward-tally";
const PAUSE_KEY = "coin-drivers-collector-pause";

// ------------------------------------------------------------------ pure helpers for the loaders

/** Coinbase daily candles -> the test's day candles (today's unfinished day dropped). */
export function dayCandles(c: readonly Candle[], now: number): D.DayCandle[] {
  const today = D.dayOf(now);
  const m = new Map<number, D.DayCandle>();
  for (const x of c) {
    const day = D.dayOf(x.t);
    if (day < today) m.set(day, { day, close: x.close, volume: x.volume });
  }
  return [...m.values()].sort((a, b) => a.day - b.day);
}

/** GitHub commit_activity: 52 weeks of { total, week }; sums of the last 4 and 13 weeks and the ones before. */
export function commitSums(json: unknown): { last4w: number; prior4w: number; last13w: number; prior13w: number; weekOf: string } | null {
  if (!Array.isArray(json) || json.length < 26) return null;
  const xs = (json as Array<{ total?: unknown; week?: unknown }>).map((w) => (typeof w?.total === "number" ? w.total : NaN));
  if (xs.some((x) => !Number.isFinite(x))) return null;
  const s = (a: number, b: number) => xs.slice(xs.length - b, xs.length - a).reduce((t, x) => t + x, 0);
  const wk = (json as Array<{ week?: number }>)[json.length - 1]?.week;
  return { last4w: s(0, 4), prior4w: s(4, 8), last13w: s(0, 13), prior13w: s(13, 26), weekOf: typeof wk === "number" ? new Date(wk * 1000).toISOString().slice(0, 10) : "" };
}

/** ultrasound.money supply-over-time: the d30 series' change, first to last. */
export function ethSupply30(json: unknown): number | null {
  const d30 = (json as { d30?: Array<{ supply?: unknown }> } | null)?.d30;
  if (!Array.isArray(d30) || d30.length < 2) return null;
  const a = d30[0]?.supply, b = d30[d30.length - 1]?.supply;
  return typeof a === "number" && typeof b === "number" && a > 0 ? b / a - 1 : null;
}

const trim = (s: D.Series, days: number, now: number): D.Series => s.filter(([d]) => d >= D.dayOf(now) - days);

/** Change of a daily series over N days, using the value dated the day before (as the test does). */
export function seriesChange(s: D.Series | undefined, now: number, days: number): number | null {
  if (!s?.length) return null;
  const d = D.dayOf(now);
  const a = D.atOrBefore(s, d - 1), b = D.atOrBefore(s, d - 1 - days);
  return a != null && b != null && b > 0 ? a / b - 1 : null;
}

/** Sum of fees over the last N days and the N before, from the day before. */
export function feeChange(s: D.Series | undefined, now: number, days: number): { last: number | null; change: number | null } {
  if (!s?.length) return { last: null, change: null };
  const d = D.dayOf(now);
  let a = 0, na = 0, b = 0, nb = 0;
  for (const [day, v] of s) {
    if (day > d - 1 - days && day <= d - 1) {
      a += v;
      na++;
    } else if (day > d - 1 - 2 * days && day <= d - 1 - days) {
      b += v;
      nb++;
    }
  }
  const enough = (n: number) => n >= Math.floor(days * 0.66);
  return { last: enough(na) ? a : null, change: enough(na) && enough(nb) && b > 0 ? a / b - 1 : null };
}

// ------------------------------------------------------------------ page feeds

export function loadCoinDaily(coin: string, deps: FeedDeps = {}): Promise<FeedView<D.DayCandle[]>> {
  const now = deps.now ?? Date.now();
  return loadFeed<D.DayCandle[]>({
    key: `feed:coin-daily:${coin}`, source: "Coinbase Exchange", refreshMs: 6 * HOUR,
    read: async (get) => {
      const rows = dayCandles(parseCoinbaseCandles(await get(`${COINBASE_API}/products/${encodeURIComponent(coin)}-USD/candles?granularity=86400`)), now);
      return rows.length ? rows : null;
    },
  }, deps);
}

export function loadFngHistory(deps: FeedDeps = {}): Promise<FeedView<D.Series>> {
  return loadFeed<D.Series>({ key: "feed:coin-drivers-fng", source: "alternative.me", refreshMs: 6 * HOUR, read: async (get) => { const s = D.parseFng(await get("https://api.alternative.me/fng/?limit=400")); return s.length ? s : null; } }, deps);
}

export function loadStablesChart(deps: FeedDeps = {}): Promise<FeedView<D.Series>> {
  const now = deps.now ?? Date.now();
  return loadFeed<D.Series>({ key: "feed:coin-drivers-stables", source: "DefiLlama", refreshMs: 12 * HOUR, timeoutMs: 15_000, read: async (get) => { const s = trim(D.parseStables(await get(D.llamaUrls.stables)), 400, now); return s.length ? s : null; } }, deps);
}

export type MacroDaily = { dxy: D.Series; tnx: D.Series; ixic: D.Series };
export function loadMacroDaily(deps: FeedDeps = {}): Promise<FeedView<MacroDaily>> {
  const y = (s: string) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?interval=1d&range=1y`;
  return loadFeed<MacroDaily>({
    key: "feed:coin-drivers-macro", source: "Yahoo", refreshMs: 6 * HOUR,
    read: async (get) => {
      const dxy = D.parseYahooDaily(await get(y("DX-Y.NYB")));
      const tnx = D.parseYahooDaily(await get(y("^TNX")));
      const ixic = D.parseYahooDaily(await get(y("^IXIC")));
      return dxy.length || tnx.length || ixic.length ? { dxy, tnx, ixic } : null;
    },
  }, deps);
}

export type NetworkSeries = { name: string; kind: "chain" | "protocol"; tvl: D.Series; fees: D.Series };
export function loadNetwork(coin: string, deps: FeedDeps = {}): Promise<FeedView<NetworkSeries>> | null {
  const chain = D.LLAMA_CHAIN[coin], slug = D.LLAMA_PROTOCOL[coin];
  if (!chain && !slug) return null;
  const now = deps.now ?? Date.now();
  return loadFeed<NetworkSeries>({
    key: `feed:coin-network:${coin}`, source: "DefiLlama", refreshMs: 12 * HOUR, timeoutMs: 15_000, budgetMs: 20_000,
    read: async (get) => {
      const tvl = chain ? trim(D.parseChainTvl(await get(D.llamaUrls.chainTvl(chain))), 400, now) : [];
      const fees = trim(D.parseFeesChart(await get(chain ? D.llamaUrls.chainFees(chain) : D.llamaUrls.protocolFees(slug!))), 400, now);
      return tvl.length || fees.length ? { name: chain ?? slug!, kind: chain ? "chain" : "protocol", tvl, fees } : null;
    },
  }, deps);
}

/**
 * The coin's main repository's commit sums, read from the crypto developer collector's store (crypto-dev.server.ts,
 * the site's one GitHub reader for crypto, 2026-12-07): no GitHub request is made from a page view.
 */
export function loadDev(coin: string, deps: FeedDeps = {}): Promise<FeedView<NonNullable<ReturnType<typeof commitSums>>>> | null {
  const repo = COIN_REPOS[coin];
  if (!repo) return null;
  return import("./crypto-dev.server.ts").then((m) => m.devCommitSums(repo.repo, deps));
}

export function loadEthSupply(deps: FeedDeps = {}): Promise<FeedView<{ change30d: number }>> {
  return loadFeed<{ change30d: number }>({ key: "feed:coin-eth-supply", source: "ultrasound.money", refreshMs: 6 * HOUR, timeoutMs: 15_000, read: async (get) => { const c = ethSupply30(await get("https://ultrasound.money/api/v2/fees/supply-over-time")); return c == null ? null : { change30d: c }; } }, deps);
}

export function loadPaprika(deps: FeedDeps = {}): Promise<FeedView<PaprikaGlobal>> {
  // Same key, source, cadence and parser as the Crypto tab's sweep card (free-sweep.server.ts): one shared copy.
  return loadFeed<PaprikaGlobal>({ key: "feed:sweep-paprika", source: "CoinPaprika", refreshMs: HOUR / 2, read: async (get) => parsePaprikaGlobal(await get(PAPRIKA_URL)) }, deps);
}

// ------------------------------------------------------------------ the page view

export type CoinDriversView = {
  coin: string;
  today: string;
  cards: DriverCard[];
  combo: ComboView;
  divergence: Divergence;
  outlook: { rows: OutlookRow[]; context: string | null };
  score: { value: number; drivers: D.ArmADrivers } | null;
  weights: typeof D.WEIGHTS;
  history: { verdict: string; headline: string; generatedAt: string | null; coins: number; registerId: string };
  forward: ForwardTally | null;
  sources: Array<{ name: string; readAt: string | null; note: string | null }>;
};

const empty = <T,>(source: string): FeedView<T> => ({ source, data: null, readAt: null, note: null, off: null });

async function readJson<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? ((typeof row.value === "string" ? JSON.parse(row.value) : row.value) as T) : null;
}

async function results(): Promise<D.CryptoDriversResults | null> {
  try {
    return (await import("./crypto-drivers-results.ts")).cryptoDriversResults;
  } catch {
    return null;
  }
}

/** Features, percentiles and the owner's score for one coin from the page feeds. */
export function liveFeatures(candles: readonly D.DayCandle[], market: D.Market, net: NetworkSeries | null, funding7d: number | null): { rows: D.FeatureRow[]; last: D.FeatureRow | null; pct: Partial<Record<D.Feature, number>>; score: ReturnType<typeof D.armA> | null } {
  const rows = D.coinFeatureRows({ candles, tvl: net?.kind === "chain" ? net.tvl : undefined, fees: net?.fees }, market);
  const last = rows[rows.length - 1] ?? null;
  if (last && funding7d != null) last.f.FUND7 = funding7d;
  const pct = D.lastRowPercentiles(rows);
  if (last && funding7d != null) delete pct.FUND7; // no year of daily funding is kept live: no percentile
  return { rows, last, pct, score: last ? D.armA(pct) : null };
}

/** Everything the "What's pushing this coin" panel shows for one coin. Each part fails on its own. */
export async function loadCoinDrivers(id: string, deps: FeedDeps = {}): Promise<CoinDriversView | null> {
  const coin = coinOf(id);
  if (!coin) return null;
  const now = deps.now ?? Date.now();
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const d = { ...deps, sql };
  const { loadCoinDesk } = await import("./coin-desk.server.ts");
  const netP = loadNetwork(coin, d);
  const devP = loadDev(coin, d);
  const [desk, daily, fng, stables, macro, net, dev, eth, paprika, res, forward] = await Promise.all([
    loadCoinDesk(coin, d).catch(() => null),
    safeFeed(loadCoinDaily(coin, d), "Coinbase Exchange"),
    safeFeed(loadFngHistory(d), "alternative.me"),
    safeFeed(loadStablesChart(d), "DefiLlama"),
    safeFeed(loadMacroDaily(d), "Yahoo"),
    netP ? safeFeed(netP, "DefiLlama") : Promise.resolve(empty<NetworkSeries>("DefiLlama")),
    devP ? safeFeed(devP, "GitHub") : Promise.resolve(null),
    coin === "ETH" ? safeFeed(loadEthSupply(d), "ultrasound.money") : Promise.resolve(null),
    safeFeed(loadPaprika(d), "CoinPaprika"),
    results(),
    readJson<ForwardTally>(sql, TALLY_KEY).catch(() => null),
  ]);
  const today = new Date(now).toISOString().slice(0, 10);
  const market: D.Market = { fng: fng.data ?? [], stables: stables.data ?? [], dxy: macro.data?.dxy ?? [], tnx: macro.data?.tnx ?? [] };
  const deribitMean = desk?.funding7d.data?.[coin]?.mean ?? null;
  const lf = liveFeatures(daily.data ?? [], market, net.data, deribitMean);
  const f = lf.last?.f ?? null;
  const fc = res?.status === "scored" && lf.last && lf.score ? D.forecastRow(lf.last, lf.score.score, res.frozen) : null;
  const hist = desk?.history.data;
  // OKX's mean is per its own funding interval (8, 4 or 1 hours); restated per 8 hours, as the cards say and as Deribit's is.
  const okxHours = hist ? fundingIntervalHours(hist.funding) : null;
  const okxWeek = hist?.funding.filter((x) => now - x.t <= 7 * DAY) ?? [];
  const okxFund = okxWeek.length && okxHours ? fundingPer8h(okxWeek.reduce((s, x) => s + x.rate, 0) / okxWeek.length, okxHours) : null;
  const closes: D.Series = (daily.data ?? []).map((c) => [c.day, c.close]);
  const liq = desk?.liq.data?.find((x) => x.coin === coin) ?? null;
  const pos = desk?.positioning.data?.find((x) => x.coin === coin) ?? null;
  const etf = desk?.etf?.data ?? null;
  const supplyRow = desk?.supply.data?.[coin.toLowerCase()] ?? null;
  const tvlNow = net.data?.tvl.length ? net.data.tvl[net.data.tvl.length - 1][1] : null;
  const f30 = feeChange(net.data?.fees, now, 30), f90 = feeChange(net.data?.fees, now, 90);
  const fngNow = market.fng.length ? market.fng[market.fng.length - 1] : null;
  const nextMacro = desk?.catalysts.find((c) => c.scope === "market-wide") ?? null;
  const nextTech = desk?.catalysts.find((c) => c.scope === "network") ?? null;
  const priceNow = closes.length ? closes[closes.length - 1][1] : null;
  const price90 = closes.length ? D.atOrBefore(closes, closes[closes.length - 1][0] - 90) : null;
  const inputs: DriverInputs = {
    coin, today,
    takerImbalance24h: hist ? (lastDayTaker(hist.hours, now)?.imbalance ?? null) : null,
    takerAt: desk?.history.readAt ?? null,
    tapeImbalance: desk?.tape.data?.tape?.imbalance ?? null, tapeSeconds: desk?.tape.data?.tape?.seconds ?? null, tapeAt: desk?.tape.readAt ?? null,
    book: desk?.tape.data?.book ? { imbalance1: desk.tape.data.book.imbalance1, bid1: desk.tape.data.book.bid1, ask1: desk.tape.data.book.ask1, bid2: desk.tape.data.book.bid2, ask2: desk.tape.data.book.ask2, spreadBps: desk.tape.data.book.spreadBps, at: desk.tape.readAt } : null,
    volume24hUsd: desk?.tape.data?.stats?.volumeUsd ?? null, volumeAt: desk?.tape.readAt ?? null,
    features: f, featuresAt: daily.readAt, pct: lf.pct,
    stables: desk?.stables.data ? { total: desk.stables.data.total, change7d: desk.stables.data.change7d, change30d: desk.stables.data.change30d } : null, stablesAt: desk?.stables.readAt ?? null,
    fundingOkx7d: okxFund, fundingAt: desk?.history.readAt ?? null,
    fundingDeribit7d: deribitMean, deribitAt: desk?.funding7d.readAt ?? null,
    oiChange7d: hist ? oiChange(hist.oi, 7) : null, oiAt: desk?.history.readAt ?? null,
    liq: liq ? { longUsd: liq.longUsd, shortUsd: liq.shortUsd, minutes: liq.minutes } : null, liqAt: desk?.liq.readAt ?? null,
    longShort: pos ? { ratio: pos.ratio, ratioWeekAgo: pos.ratioWeekAgo } : null, longShortAt: desk?.positioning.readAt ?? null,
    etf: etf ? { sum5: etf.sum5, sum20: etf.sum20, through: etf.updatedThrough } : null, etfAt: desk?.etf?.readAt ?? null,
    circulating: desk?.supplyView.circulating ?? null, max: desk?.supplyView.max ?? null, inflation: desk?.supplyView.inflation ?? null, supplyAt: desk?.supply.readAt ?? null, supplyOff: desk?.supply.off ?? null,
    ethSupply30d: eth?.data?.change30d ?? null, ethSupplyAt: eth?.readAt ?? null,
    halving: coin === "BTC" && desk?.halving ? { estDate: desk.halving.estDate, blocksLeft: desk.halving.blocksLeft } : null,
    tvl: net.data?.kind === "chain" ? { now: tvlNow, change30d: seriesChange(net.data.tvl, now, 30), change90d: seriesChange(net.data.tvl, now, 90) } : null,
    fees: net.data ? { last30: f30.last, change30d: f30.change, change90d: f90.change } : null,
    networkAt: net.readAt, networkName: net.data ? `${net.data.name}${net.data.kind === "protocol" ? " (protocol)" : ""}` : D.LLAMA_CHAIN[coin] ?? D.LLAMA_PROTOCOL[coin] ?? null,
    dev: dev?.data ?? null, devAt: dev?.readAt ?? null, devNote: COIN_REPOS[coin] ? `GitHub ${COIN_REPOS[coin].repo}` : null,
    dxy30: f?.DXY30 ?? null, tnx30: f?.TNX30 ?? null,
    corrDxy90: corrReturns(closes, macro.data?.dxy ?? [], 90), corrNasdaq90: corrReturns(closes, macro.data?.ixic ?? [], 90), macroAt: macro.readAt,
    nextMacro: nextMacro ? `${nextMacro.title} ${nextMacro.date}` : null,
    nextCatalyst: nextTech ? `${nextTech.title} ${nextTech.date}${nextTech.confidence === "estimated" ? " (estimated)" : ""}` : null, catalystSource: nextTech?.source ?? null,
    fng: fngNow ? fngNow[1] : null, fngWeekAgo: fngNow ? D.atOrBefore(market.fng, fngNow[0] - 7) : null, fngAt: fng.readAt,
    mom7: f?.MOM7 ?? null, mom30: f?.MOM30 ?? null, price90: priceNow != null && price90 != null ? priceNow / price90 - 1 : null,
    btcDominance: paprika.data?.btcDominance ?? null, marketCap: supplyRow?.marketCap ?? null, paprikaAt: paprika.readAt,
    h8: desk?.h8, orderflow: desk?.forward ? `${desk.forward.written} hours written, ${desk.forward.graded} graded; judged 2027-03-07` : "forward record filling in; judged 2027-03-07",
  };
  const sources = [daily, fng, stables, macro, net, ...(dev ? [dev] : []), ...(eth ? [eth] : []), paprika].map((x) => ({ name: x.source, readAt: x.readAt, note: x.note ?? x.off }));
  return {
    coin, today,
    cards: driverCards(inputs, res),
    combo: comboParts(inputs),
    divergence: divergence(inputs),
    outlook: outlook(res, fc, lf.score?.score ?? null),
    score: lf.score ? { value: lf.score.score, drivers: lf.score.drivers } : null,
    weights: D.WEIGHTS,
    history: { verdict: res?.verdict ?? "not yet run", headline: res?.headline ?? "The history test has not been scored yet.", generatedAt: res?.generatedAt ?? null, coins: res?.coins.eligible.length ?? 0, registerId: D.HISTORY_ID },
    forward,
    sources,
  };
}

// ------------------------------------------------------------------ the strip (Crypto tab, Explosive coin rows)

export type StripRow = { drivers: D.ArmADrivers | null; scoreA: number | null; fng: number | null; net30: number | null; voltrend: number | null; dxy30: number | null; fund7: number | null; combo: number | null; comboKnown: number | null };
export type StripStore = { day: string; at: string; coins: Record<string, StripRow> };

/** The strip for every coin from the last daily snapshot (one kv read), as chips. */
export async function loadDriverStrip(deps: FeedDeps = {}): Promise<{ day: string | null; at: string | null; coins: Record<string, StripItem[]> }> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const s = await readJson<StripStore>(sql, STRIP_KEY).catch(() => null);
  if (!s) return { day: null, at: null, coins: {} };
  return { day: s.day, at: s.at, coins: Object.fromEntries(Object.entries(s.coins).map(([c, r]) => [c, driverStrip(r)])) };
}

// ------------------------------------------------------------------ the collector: one snapshot per coin and UTC day

/**
 * The collector's refusal record per host. Feeds round 3 (2026-12-08): the record keeps the answer and the host's
 * Retry-After, so a rate limit (429, or 418) pauses the host for its Retry-After, at least an hour (backend plan
 * host_state rule), and only a refusal proper (403, 451, a challenge) for a day. Before this every refusal paused the
 * host for a day, so one 429 from Coinbase's candles endpoint left 17 coins without a snapshot for the whole write
 * window ("coin drivers day: paused: api.exchange.coinbase.com"). An older record (a bare time) still pauses a day.
 */
type PauseEntry = number | { at: number; status: number; until: number };
type Pause = Record<string, PauseEntry>;
/** When a refusal recorded at `at` with `status` (and the host's Retry-After) stops pausing the host. */
export function pauseUntil(at: number, status: number, retryAfterMs: number | null): number {
  const rateLimit = status === 429 || status === 418;
  return rateLimit ? at + Math.max(HOUR, retryAfterMs ?? 0) : at + DAY;
}
const untilOf = (e: PauseEntry): number => (typeof e === "number" ? e + DAY : e.until);
async function pausedHosts(sql: Sql, now: number): Promise<Pause> {
  const p = (await readJson<Pause>(sql, PAUSE_KEY).catch(() => null)) ?? {};
  for (const [h, e] of Object.entries(p)) if (now >= untilOf(e)) delete p[h];
  return p;
}
async function savePause(sql: Sql, p: Pause) {
  await sql`insert into kv (key, value, at) values (${PAUSE_KEY}, ${JSON.stringify(p)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
}
function guarded(sql: Sql, get: Getter, p: Pause, now: number): Getter {
  return async (url, init) => {
    const host = new URL(url).host;
    if (p[host] != null) return null;
    try {
      return await get(url, init);
    } catch (e) {
      if (e instanceof FeedRefused) {
        p[host] = { at: now, status: e.status, until: pauseUntil(now, e.status, e.retryAfterMs) };
        await savePause(sql, p);
      }
      return null;
    }
  };
}
/** The pause note: each paused host with its answer and when it is asked again. */
function pauseNote(p: Pause): string {
  return Object.entries(p).map(([h, e]) => (typeof e === "number" ? h : `${h} (answer ${e.status}, asked again after ${new Date(e.until).toISOString().slice(11, 16)} UTC)`)).join(", ");
}

export type SnapshotRecord = {
  v: string; coin: string; day: string; writtenAt: string;
  f: Record<D.Feature, number | null>; pct: Partial<Record<D.Feature, number>>; vol90: number; close: number;
  scoreA: number; drivers: D.ArmADrivers; forecasts: D.Forecast[];
};

/** The UTC day a pass at `now` writes (the day just closed), or null outside 00:05-12:00 UTC. */
export function dayToWrite(now: number): string | null {
  const into = now % DAY;
  if (into < 5 * MIN || into >= 12 * HOUR) return null;
  return D.isoDay(D.dayOf(now) - 1);
}

/** Pure: one coin's snapshot from its inputs (null when the day's features cannot be formed). */
export function snapshot(coin: string, day: string, writtenAt: string, candles: readonly D.DayCandle[], market: D.Market, net: NetworkSeries | null, funding: ReadonlyArray<[number, number]> | undefined, frozen: readonly D.FrozenHorizon[]): SnapshotRecord | null {
  const d = D.dayFromIso(day);
  const rows = D.coinFeatureRows({ candles: candles.filter((c) => c.day <= d), tvl: net?.kind === "chain" ? net.tvl : undefined, fees: net?.fees, funding }, market, { to: d });
  const last = rows[rows.length - 1];
  if (!last || last.day !== d) return null;
  const pct = D.lastRowPercentiles(rows);
  const a = D.armA(pct);
  return { v: D.VERSION, coin, day, writtenAt, f: last.f, pct, vol90: last.vol90, close: last.close, scoreA: a.score, drivers: a.drivers, forecasts: frozen.length ? D.forecastRow(last, a.score, frozen) : [] };
}

/** Collector step "coin drivers day". */
export async function collectCoinDriversDay(sql: Sql, opts: { now?: number; fetch?: typeof fetch; budgetMs?: number } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const day = dayToWrite(now);
  if (!day) return "coin drivers day: outside the write window";
  const coins = BOARD_COIN_IDS.map((x) => x.replace(/-USD$/, ""));
  const have = await sql<{ subject: string }>`select subject from estimates where kind = ${D.RECORD_KIND} and slot = ${day}`;
  const todo = coins.filter((c) => !have.some((h) => h.subject === c));
  if (!todo.length) return `coin drivers day ${day}: already written`;
  const fetchImpl = opts.fetch ?? (SHARED_FETCH as typeof fetch);
  const deps: FeedDeps = { sql, fetch: fetchImpl, now };
  const [fng, stables, macro] = await Promise.all([safeFeed(loadFngHistory(deps), "alternative.me"), safeFeed(loadStablesChart(deps), "DefiLlama"), safeFeed(loadMacroDaily(deps), "Yahoo")]);
  const market: D.Market = { fng: fng.data ?? [], stables: stables.data ?? [], dxy: macro.data?.dxy ?? [], tnx: macro.data?.tnx ?? [] };
  if (D.onDay(market.fng, D.dayFromIso(day)) == null) return `coin drivers day ${day}: alternative.me has not published ${day} in the kept copy yet; next pass`;
  const res = await results();
  const frozen = res?.status === "scored" ? res.frozen : [];
  const p = await pausedHosts(sql, now);
  const deadline = Date.now() + (opts.budgetMs ?? 25_000);
  const get = guarded(sql, makeGetter(fetchImpl, 8000, deadline), p, now);
  const strip = (await readJson<StripStore>(sql, STRIP_KEY).catch(() => null)) ?? { day, at: new Date(now).toISOString(), coins: {} };
  // The strip is only started over for a new day once a coin of that day has been formed (bug sweep 3): with Coinbase
  // paused at the day's first pass every coin was skipped and yesterday's strip was replaced by an empty one, so the
  // Crypto tab and the Explosive coin rows showed no driver chips until a later pass got through.
  const newDay = strip.day !== day;
  let started = !newDay;
  let wrote = 0;
  const skipped: string[] = [];
  const end = (D.dayFromIso(day) + 1) * DAY;
  for (const coin of todo) {
    if (Date.now() > deadline - 2000) break;
    const candles = dayCandles(parseCoinbaseCandles(await get(`${COINBASE_API}/products/${encodeURIComponent(coin)}-USD/candles?granularity=86400`)), now);
    if (!candles.length) {
      skipped.push(coin);
      continue;
    }
    const netP = loadNetwork(coin, deps);
    const net = netP ? (await safeFeed(netP, "DefiLlama")).data : null;
    let funding: Array<[number, number]> | undefined;
    if (coin === "BTC" || coin === "ETH") {
      const j = (await get(`${DERIBIT_API}/get_funding_rate_history?instrument_name=${coin}-PERPETUAL&start_timestamp=${end - 7 * DAY}&end_timestamp=${end}`)) as { result?: Array<{ timestamp?: unknown; interest_8h?: unknown }> } | null;
      funding = (j?.result ?? []).filter((r) => typeof r?.timestamp === "number" && typeof r?.interest_8h === "number").map((r) => [r.timestamp as number, r.interest_8h as number]);
    }
    const writtenAt = new Date(now).toISOString();
    const rec = snapshot(coin, day, writtenAt, candles, market, net, funding, frozen);
    if (!rec) {
      skipped.push(coin);
      continue;
    }
    const due = new Date(Date.parse(writtenAt) + DAY + 2 * HOUR).toISOString();
    const ins = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${D.RECORD_KIND}, ${coin}, ${day}, ${due}::timestamptz, ${rec.close}, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
    if (ins.length) wrote++;
    const cp = comboParts({ coin, today: day, features: rec.f, pct: rec.pct, fundingDeribit7d: rec.f.FUND7 });
    if (!started) {
      strip.day = day;
      strip.coins = {};
      started = true;
    }
    strip.coins[coin] = { drivers: rec.drivers, scoreA: rec.scoreA, fng: rec.f.FNG, net30: rec.f.NET30, voltrend: rec.f.VOLTREND, dxy30: rec.f.DXY30, fund7: rec.f.FUND7, combo: cp.present, comboKnown: cp.known };
  }
  if (started) strip.at = new Date(now).toISOString();
  if (started) await sql`insert into kv (key, value, at) values (${STRIP_KEY}, ${JSON.stringify(strip)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
  await sql`delete from estimates where kind = ${D.RECORD_KIND} and made_at < now() - make_interval(days => ${D.KEEP_DAYS})`.catch(() => undefined);
  const paused = Object.keys(p).length ? pauseNote(p) : "";
  return `coin drivers day ${day}: ${wrote} written, ${todo.length - wrote - skipped.length} left for the next pass${skipped.length ? `, nothing formed for ${skipped.join(", ")}` : ""}${paused ? `; paused: ${paused}` : ""}`;
}

// ------------------------------------------------------------------ grading

export type DriversOutcome = { p0: number | null; p: Partial<Record<string, number | null>>; gaveUp: number[] };

/** Pure: the anchor and exit prices from hourly candles (open of the first candle at or after the time, within 2 hours). */
export function gradeSnapshot(writtenAt: string, candles: readonly Candle[], now: number, prior: DriversOutcome | null): { outcome: DriversOutcome; done: boolean } {
  const A = Date.parse(writtenAt);
  const openAt = (t: number) => candles.find((c) => c.t >= t && c.t - t <= 2 * HOUR)?.open ?? null;
  const out: DriversOutcome = prior ? { p0: prior.p0, p: { ...prior.p }, gaveUp: [...prior.gaveUp] } : { p0: null, p: {}, gaveUp: [] };
  if (out.p0 == null) out.p0 = openAt(A);
  for (const h of D.HORIZONS) {
    const k = String(h);
    if (out.p[k] != null || out.gaveUp.includes(h)) continue;
    const exit = A + h * DAY;
    if (exit > now) continue;
    const px = openAt(exit);
    if (px != null) out.p[k] = px;
    else if (now - exit > 3 * DAY) out.gaveUp.push(h);
  }
  const done = D.HORIZONS.every((h) => out.p[String(h)] != null || out.gaveUp.includes(h)) || (out.p0 == null && now - A > 3 * DAY);
  return { outcome: out, done };
}

/** Pure: whether a row moved on to a later horizon still lacks a price it could have had by now (its anchor, or an exit over 2 hours past, not given up). */
export function missedHorizon(writtenAt: string, outcome: DriversOutcome | null, now: number): boolean {
  if (!outcome) return false;
  const A = Date.parse(writtenAt);
  if (!Number.isFinite(A)) return false;
  if (outcome.p0 == null && now - A > 2 * HOUR) return true;
  return D.HORIZONS.some((h) => outcome.p?.[String(h)] == null && !(outcome.gaveUp ?? []).includes(h) && now - (A + h * DAY) > 2 * HOUR);
}

export type ForwardTally = { at: string; written: number; days: number; graded: Record<string, number>; brier: Record<string, Record<string, number | null>>; verdict: string };

/** Collector step "grade coin drivers": exit prices from Coinbase hourly candles; then the tally (descriptive until the judge day). */
export async function gradeCoinDrivers(sql: Sql, opts: { now?: number; fetch?: typeof fetch; budgetMs?: number } = {}): Promise<string> {
  const now = opts.now ?? Date.now();
  const due = await sql<{ id: number; subject: string; detail: unknown; outcome: unknown }>`select id, subject, detail, outcome from estimates where kind = ${D.RECORD_KIND} and graded_at is null and due_at < ${new Date(now).toISOString()}::timestamptz order by slot limit 80`;
  // Bug sweep 3 (2026-12-08). A read that was not answered (the host paused after a refusal, or the pass out of time)
  // came back as "no candles", and the row was still moved on to its next horizon: of the first 62 rows only 19 had a
  // 1-day price a day later, the rest were not asked again for six days, and one more cut pass at that point would
  // have given the horizon up for good (gradeSnapshot gives up 3 days after an exit with no candle). Now a row is
  // only judged when every read it needs was answered; the others stay due and are asked again on the next pass.
  // Rows an earlier pass moved on without a price are picked up again here (missedHorizon).
  const late = due.length >= 80 ? [] : await sql<{ id: number; subject: string; detail: unknown; outcome: unknown }>`select id, subject, detail, outcome from estimates where kind = ${D.RECORD_KIND} and graded_at is null and outcome is not null and due_at >= ${new Date(now).toISOString()}::timestamptz and (${D.HORIZONS.map(String)}::text[] && array(select h from unnest(${D.HORIZONS.map(String)}::text[], ${D.HORIZONS.map((h) => D.isoDay(D.dayOf(now) - h - 1))}::text[]) as x(h, last) where slot <= x.last and (outcome->'p'->>x.h) is null)) order by slot limit 400`;
  const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
  for (const r of late) {
    if (due.length >= 80) break;
    if (missedHorizon(asJson<SnapshotRecord>(r.detail).writtenAt, asJson<DriversOutcome>(r.outcome), now)) due.push(r);
  }
  let touched = 0;
  if (due.length) {
    const p = await pausedHosts(sql, now);
    const until = Date.now() + (opts.budgetMs ?? 20_000);
    const host = new URL(COINBASE_API).host;
    const get = guarded(sql, makeGetter(opts.fetch ?? (SHARED_FETCH as typeof fetch), 8000, until), p, now);
    for (const r of due) {
      if (p[host] != null || Date.now() >= until) break;
      const rec = (typeof r.detail === "string" ? JSON.parse(r.detail) : r.detail) as SnapshotRecord;
      const prior = (r.outcome == null ? null : typeof r.outcome === "string" ? JSON.parse(r.outcome) : r.outcome) as DriversOutcome | null;
      const A = Date.parse(rec.writtenAt);
      const candles: Candle[] = [];
      // Only the times still wanted: a price already kept, or a horizon already given up, is not asked again.
      const want = [...(prior?.p0 == null ? [A] : []), ...D.HORIZONS.filter((h) => prior?.p[String(h)] == null && !prior?.gaveUp.includes(h)).map((h) => A + h * DAY)].filter((t) => t <= now);
      let unread = false;
      for (const t of want) {
        const j = await get(`${COINBASE_API}/products/${encodeURIComponent(r.subject)}-USD/candles?granularity=3600&start=${new Date(t - HOUR).toISOString()}&end=${new Date(t + 3 * HOUR).toISOString()}`);
        if (j == null) {
          unread = true;
          break;
        }
        candles.push(...parseCoinbaseCandles(j));
      }
      if (unread) continue;
      candles.sort((a, b) => a.t - b.t);
      const g = gradeSnapshot(rec.writtenAt, candles, now, prior);
      const next = D.HORIZONS.map((h) => A + h * DAY + 2 * HOUR).find((t) => t > now);
      const up7 = g.outcome.p0 != null && g.outcome.p["7"] != null ? g.outcome.p["7"]! > g.outcome.p0 : null;
      if (g.done) await sql`update estimates set graded_at = now(), hit = ${up7}, outcome = ${JSON.stringify(g.outcome)}::jsonb where id = ${r.id}`;
      else await sql`update estimates set outcome = ${JSON.stringify(g.outcome)}::jsonb, due_at = ${new Date(next ?? now + DAY).toISOString()}::timestamptz where id = ${r.id}`;
      touched++;
    }
  }
  const t = await writeTally(sql, now);
  return `grade coin drivers: ${touched} of ${due.length} due read; ${t}`;
}

/** Pure: the tally over stored rows (Brier per arm and horizon; the verdict waits for the judge day). */
export function tally(rows: ReadonlyArray<{ slot: string; detail: SnapshotRecord; outcome: DriversOutcome | null }>, now: number): ForwardTally {
  const graded: Record<string, number> = {}, brier: Record<string, Record<string, number | null>> = {};
  for (const h of D.HORIZONS) {
    const k = String(h);
    const acc = { A: 0, B: 0, base: 0, momentum: 0, n: 0 };
    for (const r of rows) {
      const o = r.outcome;
      const ph = o?.p[k];
      if (o?.p0 == null || ph == null || ph === o.p0) continue;
      const fc = r.detail.forecasts.find((x) => x.h === h);
      if (!fc) continue;
      const up = ph > o.p0 ? 1 : 0;
      acc.A += D.brier(fc.pA, up);
      acc.B += D.brier(fc.pB, up);
      acc.base += D.brier(fc.base, up);
      acc.momentum += D.brier(fc.momentum, up);
      acc.n++;
    }
    graded[k] = acc.n;
    brier[k] = acc.n ? { A: acc.A / acc.n, B: acc.B / acc.n, base: acc.base / acc.n, momentum: acc.momentum / acc.n } : { A: null, B: null, base: null, momentum: null };
  }
  const today = new Date(now).toISOString().slice(0, 10);
  return { at: new Date(now).toISOString(), written: rows.length, days: new Set(rows.map((r) => r.slot)).size, graded, brier, verdict: today < D.JUDGE_DAY ? `filling in (judged ${D.JUDGE_DAY})` : "due for judging" };
}

async function writeTally(sql: Sql, now: number): Promise<string> {
  const kept = await readJson<ForwardTally>(sql, TALLY_KEY).catch(() => null);
  if (kept && now - Date.parse(kept.at) < HOUR) return "tally up to date";
  const rows = await sql<{ slot: string; detail: unknown; outcome: unknown }>`select slot, detail, outcome from estimates where kind = ${D.RECORD_KIND} order by slot`;
  const parse = <T,>(v: unknown): T | null => (v == null ? null : ((typeof v === "string" ? JSON.parse(v) : v) as T));
  const t = tally(rows.map((r) => ({ slot: String(r.slot), detail: parse<SnapshotRecord>(r.detail)!, outcome: parse<DriversOutcome>(r.outcome) })).filter((r) => r.detail), now);
  await sql`insert into kv (key, value, at) values (${TALLY_KEY}, ${JSON.stringify(t)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `${D.FORWARD_ID}: ${t.written} rows over ${t.days} days, graded 1d ${t.graded["1"]}, 7d ${t.graded["7"]}, 30d ${t.graded["30"]}; ${t.verdict}`;
}
