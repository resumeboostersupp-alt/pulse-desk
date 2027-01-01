// The collector's warm steps (feeds round 3, owner 2026-12-08: "We need to make sure our feeds are always live").
//
// Every WARMED feed in feed-classes.ts is read here when its kept copy is due, so a visitor never finds a warmed feed
// late and no page view has to ask its host. One step per lane, because each lane owns its hosts (jobs/lanes.ts):
//   "warm feeds"          feeds lane: weather, hazards, tides, rates, fiscal, crypto structure, context feeds
//   "warm exchange feeds" bets lane: Polymarket's price-history feeds (only the bets lane may reach the exchanges)
//   "warm stock feeds"    stocks lane: the Nasdaq Trader Reg SHO list, FINRA/Census/crops (the keyless feeds step)
// How a step works:
//   1. one kv read of every warmed key's read time (no feed data);
//   2. the jobs with a key past its own refresh time are due; the most overdue first (age / cadence);
//   3. a job starts only when the step's deadline leaves room for its whole budget, so it never starves the steps after
//      it; each job calls the feed's own loader (loadFeed / runSections), which keeps every house rule: one request at a
//      time per host, a day's pause after a refusal, no retry after a refusal, the last good copy kept on a failure;
//   4. the feeds lane's step ends with the always-live sample (feed-live.ts).
// Nothing here changes what a feed reads or how often its host is asked: each loader asks its host only when its own
// refresh time has passed, exactly as a page view would. What changes is who asks: the collector, not a visitor.

import { FEED_RULES, WARM_BEAT_MS, warmJobs, type FeedRule, type WarmLane } from "./feed-classes.ts";
import { FEED_ROWS_SQL, judgeFeeds, type FeedRow } from "./feed-cadence.ts";
import { addSample, lateWarmed, LIVE_KEY } from "./feed-live.ts";
import { warmEarly, warmEarlyMs } from "./feed-cache.server.ts";
import { rereadable, rereadOlderParsers } from "./parser-reread.server.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Deps = { sql: Sql; now: number };
/**
 * `due` (bp9): a job whose own rule says when to read (a set hour, a switch) answers here, and the warm step follows it
 * instead of the flat age of the kept row. Without it, a key is due once its refresh time has passed (dueJobs).
 */
export type WarmJob = { budgetMs: number; run: (d: Deps & { until: number }) => Promise<unknown>; due?: (d: Deps) => Promise<boolean> };

const ALL = (xs: Array<Promise<unknown>>) => Promise.allSettled(xs);

/** The warm job behind each rule's `job` name. Each runs the feeds' own loaders; a fresh copy makes no request. */
export const WARM_JOBS: Readonly<Record<string, WarmJob>> = {
  "weather outlooks": { budgetMs: 20_000, run: async (d) => { const m = await import("./weather-outlooks.server.ts"); return ALL([m.loadNwsAlerts(d), m.loadNwsDiscussions(d), m.loadCpcOutlooks(d), m.loadNhcOutlooks(d), m.loadTides(d)]); } },
  "weather live": { budgetMs: 14_000, run: async (d) => (await import("./weather-live.server.ts")).loadWeatherLive(d.now, { sql: d.sql, budgetMs: 12_000 }) },
  hazards: { budgetMs: 14_000, run: async (d) => (await import("./hazards.server.ts")).loadHazards(d.now, { sql: d.sql, budgetMs: 12_000 }) },
  "weather sweep": { budgetMs: 12_000, run: async (d) => (await import("./free-sweep.server.ts")).loadWeatherSweep(d) },
  teleconnections: { budgetMs: 10_000, run: async (d) => (await import("./free-sweep-2.server.ts")).loadTeleconnections(d) },
  snow: { budgetMs: 10_000, run: async (d) => (await import("./free-sweep-2.server.ts")).loadSnow(d) },
  // tabs30: the Macro tab's outside sections; each due one asks its source once (9 s fence each, side by side; FRED's
  // energy copy after them), so 40 s covers the worst case.
  // sentiment6: the News tab board's keyless readers, and the largest coins' tapes.
  "news board": { budgetMs: 27_000, run: async (d) => (await import("./news-board.server.ts")).loadNewsBoardKept({ now: d.now, sql: d.sql }) },
  "coin tapes": { budgetMs: 12_000, run: async (d) => { const m = await import("./coin-desk.server.ts"); const { WARM_TAPE_COINS } = await import("./feed-classes.ts"); return ALL(WARM_TAPE_COINS.map((c) => m.loadTape(c, { sql: d.sql, now: d.now }))); } },
  "macro extra": { budgetMs: 40_000, run: async (d) => (await import("./macro-extra.server.ts")).collectMacroExtra(d.now) },
  "rates extra": { budgetMs: 14_000, run: async (d) => (await import("./rates-extra.server.ts")).loadRatesExtra(d.now, { sql: d.sql, budgetMs: 12_000 }) },
  "activity index": { budgetMs: 14_000, run: async (d) => (await import("./activity-index.server.ts")).loadActivityIndex(d.now, { sql: d.sql, budgetMs: 12_000 }) },
  "market wide": { budgetMs: 22_000, run: async (d) => (await import("./market-wide.server.ts")).collectMarketWide(d.now, { sql: d.sql, budgetMs: 20_000 }) },
  nass: { budgetMs: 27_000, run: async (d) => (await import("./nass-quickstats.server.ts")).collectNassQuickStats(d.now, { sql: d.sql, budgetMs: 25_000 }) },
  "econ calendar": { budgetMs: 12_000, run: async (d) => (await import("./econ-calendar.server.ts")).loadAgencySchedules(d) },
  "fed path": { budgetMs: 12_000, run: async (d) => (await import("./econ-calendar.server.ts")).loadFedPath(d) },
  "economy extras": { budgetMs: 14_000, run: async (d) => { const m = await import("./economy-extras.server.ts"); return ALL([m.loadChicagoFed(d), m.loadSwapLines(d), m.loadEiaWeekly(d)]); } },
  "macro markets": { budgetMs: 20_000, run: async (d) => { const m = await import("./macro-markets.server.ts"); return ALL([m.loadTff(d), m.loadFinCurves(d), m.loadTreasuryCurve(d), m.loadPolicyRates(d)]); } },
  "bls extras": { budgetMs: 12_000, run: async (d) => (await import("./free-sweep.server.ts")).loadBlsExtras(d) },
  "tax receipts": { budgetMs: 10_000, run: async (d) => (await import("./free-sweep.server.ts")).loadTaxReceipts(d) },
  "primary dealers": { budgetMs: 10_000, run: async (d) => (await import("./free-sweep.server.ts")).loadPrimaryDealers(d) },
  "grid demand": { budgetMs: 10_000, run: async (d) => (await import("./free-sweep.server.ts")).loadGridDemand(d) },
  "fx sweep": { budgetMs: 12_000, run: async (d) => (await import("./free-sweep.server.ts")).loadFxSweep(d) },
  "futures sweep": { budgetMs: 15_000, run: async (d) => (await import("./free-sweep.server.ts")).loadFuturesSweep(d) },
  umich: { budgetMs: 10_000, run: async (d) => (await import("./free-sweep-2.server.ts")).loadUmich(d) },
  "interest cost": { budgetMs: 10_000, run: async (d) => (await import("./free-sweep-2.server.ts")).loadInterestCost(d) },
  "tff sweep": { budgetMs: 15_000, run: async (d) => (await import("./free-sweep-2.server.ts")).loadTff(d) },
  "house floor": { budgetMs: 10_000, run: async (d) => (await import("./free-sweep-2.server.ts")).loadHouseFloor(d) },
  trials: { budgetMs: 35_000, run: async (d) => { const m = await import("./free-sweep-2.server.ts"); const a = await m.loadTrials(d); await m.loadTrials5(d); return a; } },
  awards: { budgetMs: 10_000, run: async (d) => (await import("./free-sweep-2.server.ts")).loadAwards(d) },
  "sentiment sce": { budgetMs: 10_000, run: async (d) => (await import("./sentiment-gauges.server.ts")).loadSce(d) },
  commodities: {
    budgetMs: 30_000,
    run: async (d) => {
      const m = await import("./commodities.server.ts");
      const cash = await import("./mars-cash.server.ts");
      return ALL([m.loadCommodityPrices(d), m.loadCommodityCurves(d), m.loadCommoditySeasons(d), m.loadCommodityCot(d), m.loadPetroleum(d), m.loadGasStorage(d), m.loadWasde(d), m.loadRealYields(d), m.loadWorldPrices(d), m.loadFaoFood(d), cash.loadCashPrices(d)]);
    },
  },
  // EIA weekly days of supply (shortages.server.ts): three pages on www.eia.gov, one at a time, when over six hours old.
  shortages: { budgetMs: 22_000, run: async (d) => (await import("./shortages.server.ts")).loadEiaDays(d) },
  // Daily closes of the companies, funds and futures in the commodity companies list (commodity-companies.server.ts):
  // Yahoo spark, twenty symbols a request, two at a time, about thirteen requests once in 20 hours.
  "commodity companies": { budgetMs: 40_000, run: async (d) => (await import("./commodity-companies.server.ts")).loadCommoditySensitivity(d) },
  keyless: { budgetMs: 33_000, run: async (d) => (await import("./keyed-sources.server.ts")).warmKeylessFeeds(d.until, { sql: d.sql }) },
  "crypto derivatives": { budgetMs: 14_000, run: async (d) => { const m = await import("./crypto-derivatives.server.ts"); return ALL([m.loadDeribitVol(d), m.loadCrossFunding(d), m.loadOkxPositioning(d), m.loadKrakenFutures(d), m.loadBitfinexMargin(d)]); } },
  "crypto options": { budgetMs: 12_000, run: async (d) => { const m = await import("./options-flow-crypto.server.ts"); return ALL([m.loadDeribitBigTrades(d), m.loadDeribitOptionsSummary(d)]); } },
  "coin funding": { budgetMs: 10_000, run: async (d) => (await import("./coin-desk.server.ts")).loadDeribitFunding7d(d) },
  "coin supply": { budgetMs: 10_000, run: async (d) => (await import("./coin-desk.server.ts")).loadSupply(d) },
  "bitcoin network": { budgetMs: 10_000, run: async (d) => (await import("./bitcoin-network.server.ts")).loadBitcoinNetwork(d) },
  "etf flows": { budgetMs: 10_000, run: async (d) => (await import("./bitcoin-network.server.ts")).loadEtfFlows(d) },
  "crypto mood": { budgetMs: 12_000, run: async (d) => (await import("./crypto-mood.server.ts")).collectCryptoMood(d) },
  "coin drivers": { budgetMs: 12_000, run: async (d) => { const m = await import("./crypto-drivers.server.ts"); return ALL([m.loadFngHistory(d), m.loadStablesChart(d), m.loadEthSupply(d)]); } },
  "coin drivers macro": { budgetMs: 12_000, run: async (d) => (await import("./crypto-drivers.server.ts")).loadMacroDaily(d) },
  "crypto sweep": { budgetMs: 12_000, run: async (d) => (await import("./free-sweep.server.ts")).loadCryptoSweep(d) },
  "options sweep": { budgetMs: 10_000, run: async (d) => (await import("./free-sweep.server.ts")).loadOptionsSweep(d) },
  basis: { budgetMs: 10_000, run: async (d) => (await import("./free-sweep-2.server.ts")).loadBasis(d) },
  defi: { budgetMs: 12_000, run: async (d) => { const m = await import("./free-sweep-2.server.ts"); return ALL([m.loadStables(d), m.loadDefi(d)]); } },
  liquidations: { budgetMs: 10_000, run: async (d) => (await import("./free-sweep-2.server.ts")).loadLiquidations(d) },
  sources3: { budgetMs: 30_000, run: async (d) => (await import("./sources3.server.ts")).warmSources3(d.until, { sql: d.sql }) },
  // Sources round 4: the job hands its readers the step's deadline; each runs only when its whole budget fits.
  sources4: { budgetMs: 30_000, run: async (d) => (await import("./sources4.server.ts")).warmSources4(d.until, { sql: d.sql }) },
  // Sources round 5 (2026-12-20): the same pattern; three of its four readers stay off until their keys are saved.
  // etherscan1 (2026-12-20): Etherscan, off until ETHERSCAN_API_KEY is saved; 2 requests every 30 minutes, 5 every 3 hours.
  etherscan: { budgetMs: 22_000, run: async (d) => (await import("./etherscan.server.ts")).warmEtherscan(d.until, { sql: d.sql }) },
  // Free sources round 1 (2026-12-24): Chicago Fed labour indicators, Sleeper's trending lists and players file,
  // RocketLaunch.Live's next five; each reader runs only when its whole budget fits the step's deadline.
  src1: { budgetMs: 30_000, run: async (d) => (await import("./src1.server.ts")).warmSrc1(d.until, { sql: d.sql }) },
  // Free sources round 2 (2026-12-25): GFS MOS station bulletins (off until the dry probe and src2-on), and the
  // cflmi-ue-v1 forward record written and graded from the store only.
  src2: { budgetMs: 30_000, run: async (d) => (await import("./src2.server.ts")).warmSrc2(d.until, { sql: d.sql }) },
  // bp5 (2026-12-26): the blend's station bulletin for the Weather board's stations, at most once a UTC day from 14:30Z,
  // off until the dry read and mode=bp5-nbm-on (bp5/nbm-read.server.ts). A copy read today asks nothing. Its own rule
  // says when it is due (bp9).
  "bp5 nbm": { budgetMs: 27_000, run: async (d) => (await import("./bp5/nbm-read.server.ts")).warmBp5Nbm(d.sql, { now: d.now }), due: async (d) => (await import("./bp5/nbm-read.server.ts")).bp5NbmDue(d.sql, d.now) },
  // algo6 (2026-12-28): GFS rain and wind for the Weather board's stations, seven requests every six hours, off until the
  // dry read and mode=algo6-air-on (algo6/air-read.server.ts). Its own rule says when it is due.
  "algo6 air": { budgetMs: 27_000, run: async (d) => (await import("./algo6/air-read.server.ts")).warmAir(d.sql, { now: d.now }), due: async (d) => (await import("./algo6/air-read.server.ts")).airDue(d.sql, d.now) },
  // src21 (2026-12-28): BEA's release dates and figures from FRED, and Canada's policy rate from the BIS, every 12 hours,
  // each off until its dry read and mode=src21-on (src21/feeds.server.ts). Their own rule says when they are due.
  "src21 bea": { budgetMs: 27_000, run: async (d) => (await import("./src21/feeds.server.ts")).warmSrc21(d.sql, "bea", { now: d.now }), due: async (d) => (await import("./src21/feeds.server.ts")).src21Due(d.sql, "bea", d.now) },
  "src21 canada": { budgetMs: 17_000, run: async (d) => (await import("./src21/feeds.server.ts")).warmSrc21(d.sql, "canada", { now: d.now }), due: async (d) => (await import("./src21/feeds.server.ts")).src21Due(d.sql, "canada", d.now) },
  // sent1 (2026-12-30): what people and central banks say, each off until its dry read and mode=voices-on
  // (voices/store.server.ts). The first also carries the cleaner that keeps the privacy rule, reader on or off.
  "voices mastodon": { budgetMs: 55_000, run: async (d) => (await import("./voices/store.server.ts")).warmVoices(d.sql, "mastodon", { now: d.now }), due: async (d) => (await import("./voices/store.server.ts")).voicesDue(d.sql, "mastodon", d.now) },
  "voices lemmy": { budgetMs: 18_000, run: async (d) => (await import("./voices/store.server.ts")).warmVoices(d.sql, "lemmy", { now: d.now }), due: async (d) => (await import("./voices/store.server.ts")).voicesDue(d.sql, "lemmy", d.now) },
  "voices speeches": { budgetMs: 22_000, run: async (d) => (await import("./voices/store.server.ts")).warmVoices(d.sql, "speeches", { now: d.now }), due: async (d) => (await import("./voices/store.server.ts")).voicesDue(d.sql, "speeches", d.now) },
  "voices writing": { budgetMs: 30_000, run: async (d) => (await import("./voices/store.server.ts")).warmVoices(d.sql, "writing", { now: d.now }), due: async (d) => (await import("./voices/store.server.ts")).voicesDue(d.sql, "writing", d.now) },
  // sent7 (2027-01-01): the European Commission's surveys of managers, from Eurostat once a day, off until its dry read and
  // mode=managers-survey-on (sent7/managers.server.ts). Its own rule says when it is due.
  "managers survey": { budgetMs: 16_000, run: async (d) => (await import("./sent7/managers.server.ts")).warmManagers(d.sql, { now: d.now }), due: async (d) => (await import("./sent7/managers.server.ts")).managersDue(d.sql, d.now) },
  // src22 (2026-12-30): station forecasts of the German weather service every six hours and the CFTC's weekly positions every
  // 12, each off until its dry read and mode=src22-on (src22/feeds.server.ts). Their own rule says when they are due.
  "src22 stations": { budgetMs: 52_000, run: async (d) => (await import("./src22/feeds.server.ts")).warmSrc22(d.sql, "stations", { now: d.now }), due: async (d) => (await import("./src22/feeds.server.ts")).src22Due(d.sql, "stations", d.now) },
  "src22 positions": { budgetMs: 27_000, run: async (d) => (await import("./src22/feeds.server.ts")).warmSrc22(d.sql, "positions", { now: d.now }), due: async (d) => (await import("./src22/feeds.server.ts")).src22Due(d.sql, "positions", d.now) },
  // algo8 (2026-12-28): when the board's three models last ran, three small files every two hours, off until the dry read
  // and mode=algo8-runs-on (algo8/run-read.server.ts). Its own rule says when it is due.
  "algo8 runs": { budgetMs: 22_000, run: async (d) => (await import("./algo8/run-read.server.ts")).warmRuns(d.sql, { now: d.now }), due: async (d) => (await import("./algo8/run-read.server.ts")).runsDue(d.sql, d.now) },
  sources5: { budgetMs: 30_000, run: async (d) => (await import("./sources5.server.ts")).warmSources5(d.until, { sql: d.sql }) },
  sentiment: { budgetMs: 14_000, run: async (d) => { const m = await import("./sentiment-gauges.server.ts"); return ALL([m.loadVixFamily(d), m.loadMastodon(d)]); } },
  "ai attention": { budgetMs: 12_000, run: async (d) => { const m = await import("./ai-attention.server.ts"); return ALL([m.loadHfTrending(d), m.loadEpochModels(d)]); } },
  "health signals": { budgetMs: 12_000, run: async (d) => { const m = await import("./health-signals.server.ts"); return ALL([m.loadOpenFda(d), m.loadWastewater(d)]); } },
  polls: { budgetMs: 10_000, run: async (d) => (await import("./politics-extra.server.ts")).loadPolls(d) },
  "cheap sweep": { budgetMs: 10_000, run: async (d) => (await import("./free-sweep.server.ts")).loadCheapSweep(d) },
  "nfl sweep": { budgetMs: 21_000, run: async (d) => (await import("./free-sweep.server.ts")).loadNflSweep(d) },
  "polymarket history": { budgetMs: 12_000, run: async (d) => (await import("./polymarket-history.server.ts")).loadPolymarketHistory(d) },
  "politics history": { budgetMs: 12_000, run: async (d) => (await import("./politics-extra.server.ts")).loadPoliticsHistory(d) },
  "politics sweep": { budgetMs: 12_000, run: async (d) => (await import("./free-sweep.server.ts")).loadPoliticsSweep(d) },
  "polymarket big trades": { budgetMs: 10_000, run: async (d) => (await import("./bets-board.server.ts")).polymarketBigTrades(d.sql, { now: d.now }) },
};

/** The step name of each lane's warm step (ledger.server.ts collectorSteps). */
export const WARM_STEP: Readonly<Record<WarmLane, string>> = { feeds: "warm feeds", bets: "warm exchange feeds", stocks: "warm stock feeds" };

const asObj = (v: unknown): Record<string, unknown> => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : {};
};

export type DueJob = { job: string; overdue: number; keys: string[] };

// jobs1: the early margin lives with loadFeed (feed-cache.server.ts), which applies it inside warmEarly().
export { warmEarlyMs };

/**
 * Pure: the jobs of one lane that are due, most overdue first. A job is due when one of its keys has no good read yet
 * or was last read longer ago than the key's own refresh time (less warmEarlyMs); its weight is the largest age / refresh
 * ratio. `own` holds the answers of the jobs that have their own rule: such a job is due exactly when it says so, first
 * in line (it asks at a set hour, once a day).
 */
export function dueJobs(rows: readonly FeedRow[], lane: WarmLane, now: number, jobs: Map<string, FeedRule[]> = warmJobs(), own: ReadonlyMap<string, boolean> = new Map()): DueJob[] {
  const at = new Map(rows.map((r) => [r.key, Number(asObj(r.value).at) || 0]));
  const out: DueJob[] = [];
  for (const [job, rules] of jobs) {
    const mine = rules.filter((r) => r.lane === lane);
    if (!mine.length) continue;
    if (own.has(job)) {
      if (own.get(job)) out.push({ job, overdue: Infinity, keys: mine.map((r) => r.key) });
      continue;
    }
    let overdue = 0;
    const keys: string[] = [];
    for (const r of mine) {
      const last = at.get(r.key) ?? 0;
      const ratio = last > 0 ? (now - last) / r.everyMs : Infinity;
      if (last <= 0 || now - last >= r.everyMs - warmEarlyMs(r.everyMs)) {
        keys.push(r.key);
        overdue = Math.max(overdue, ratio);
      }
    }
    if (keys.length) out.push({ job, overdue, keys });
  }
  return out.sort((a, b) => b.overdue - a.overdue || a.job.localeCompare(b.job));
}

/**
 * e2e14, pure: the one job of a lane whose copies an older parser made and that may be read again on this run, or null. The
 * turn moves on every half hour, so a job that cannot be read (switched off, no time left) never holds up the others. A
 * job with its own rule for when to read keeps to it.
 */
export function rereadJob(rows: readonly FeedRow[], lane: WarmLane, now: number, own: ReadonlyMap<string, boolean> = new Map(), version?: (key: string) => number): string | null {
  const copies = new Map(rows.map((r) => [r.key, asObj(r.value)]));
  const jobs = [...warmJobs()].filter(([job, rules]) => !own.has(job) && rules.some((r) => r.lane === lane && rereadable(r.key, copies.get(r.key), now, version?.(r.key)))).map(([job]) => job).sort();
  return jobs.length ? jobs[Math.floor(now / WARM_BEAT_MS) % jobs.length] : null;
}

/** One lane's warm step. Returns the step's note ("partial" when a due job had to wait: degraded, never failed). */
export async function warmFeeds(sql: Sql, lane: WarmLane, until: number, opts: { now?: () => number; jobs?: Readonly<Record<string, WarmJob>> } = {}): Promise<string> {
  const clock = opts.now ?? Date.now;
  const table = opts.jobs ?? WARM_JOBS;
  const rows = await sql.query<{ key: string; value: unknown }>(FEED_ROWS_SQL);
  const jobs = warmJobs(clock());
  // The jobs with their own due rule answer first; one that cannot answer falls back to the flat age of its row.
  const own = new Map<string, boolean>();
  for (const [name, rules] of jobs) {
    const ask = table[name]?.due;
    if (!ask || !rules.some((r) => r.lane === lane)) continue;
    try {
      own.set(name, await ask({ sql, now: clock() }));
    } catch {
      /* the flat rule stands */
    }
  }
  const due = dueJobs(rows, lane, clock(), jobs, own);
  const reread = rereadJob(rows, lane, clock(), own);
  if (reread && !due.some((d) => d.job === reread)) due.push({ job: reread, overdue: 0, keys: [] });
  const read: string[] = [];
  const waited: string[] = [];
  const failed: string[] = [];
  for (const d of due) {
    const job = table[d.job];
    if (!job) continue;
    if (until - clock() < job.budgetMs + 2_000) {
      waited.push(d.job);
      continue;
    }
    try {
      const run = () => warmEarly(() => job.run({ sql, now: clock(), until: clock() + job.budgetMs }));
      await (d.job === reread ? rereadOlderParsers(run) : run());
      read.push(d.job === reread ? `${d.job}, its parser changed` : d.job);
    } catch {
      failed.push(d.job);
    }
  }
  let sample = "";
  if (lane === "feeds") {
    try {
      const after = judgeFeeds(await sql.query<{ key: string; value: unknown }>(FEED_ROWS_SQL), clock());
      const late = lateWarmed(after);
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${LIVE_KEY}`;
      const next = addSample(row?.value ?? null, { at: clock(), late });
      await sql`insert into kv (key, value, at) values (${LIVE_KEY}, ${JSON.stringify(next)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
      sample = `; live check: ${late.length} of ${FEED_RULES.filter((r) => r.cls === "warmed" && !r.prefix).length} warmed late`;
    } catch {
      sample = "; live check not written";
    }
    // The per-feed data-quality monitors (feed-monitors.ts), from the store only, when a few seconds are left.
    if (until - clock() > 4_000) {
      try {
        const report = await (await import("./feed-monitors.server.ts")).collectFeedMonitors(sql, clock());
        const n = report.findings.filter((f) => f.level === "amber").length;
        sample += `; monitors: ${n} to look at`;
      } catch {
        sample += "; monitors not run";
      }
    }
  }
  const parts = [
    due.length ? `${read.length} of ${due.length} due jobs read${read.length ? ` (${read.join(", ")})` : ""}` : "nothing due",
    waited.length ? `${waited.length} wait for the next run (${waited.join(", ")})` : null,
    failed.length ? `${failed.length} failed (${failed.join(", ")})` : null,
  ].filter(Boolean);
  return `${WARM_STEP[lane]}${waited.length ? " partial" : ""}: ${parts.join("; ")}${sample}`;
}
