// Sources round 3 (owner 2026-12-08, "Please figure out a way to incorporate all of these sources ... We need data"):
// the readers for the Model tab's not-built sources, each through the kv store (feed-cache.server.ts loadFeed: polite
// requests, a day's pause after any refusal, failed reads kept with a note) and each read ONLY by the collector's
// "more keyless feeds" step (warmSources3 below). Page views and question reads use storeOnly, so no visitor waits on
// an outside host and no page view makes an outside request.
//
// Request budget per source (all keyless unless named):
//   Deribit OI          www.deribit.com          2 requests every 12 h (BTC, ETH)                     replaces Bybit
//   Bitfinex perp OI    api-pub.bitfinex.com     ≤24 a run while backfilling 90 days, then 2 a day
//   CDC NHSN            data.cdc.gov             1 every 12 h                                         replaces FluView
//   BLS dates via FRED  api.stlouisfed.org       5 every 12 h (owner's FRED key)                      replaces www.bls.gov
//   Atlanta Fed MPT     www.atlantafed.org       1 (~3 MB) a day
//   NBM text            noaa-nbm-grib2-pds.s3    ≤4 listings + 9 small ranges every 6 h (≤80 while first locating)
//   crates.io           crates.io                1 a day, product name and site address in the User-Agent
//   CoinGecko community api.coingecko.com        3 a day with the Demo key; stops after 3 empty reads
//   TMDB, CFBD          (keyed-sources.server)   their own loaders, warmed here when due (TMDB 4 a day, CFBD 6 a day)
// Context only: none of it is used in any score.
import { FeedRefused, FEED_UA, loadFeed, safeFeed, keyOffText, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { politeRequest } from "./polite-fetch.ts";
import { DERIBIT_OI_COINS, deribitOiUrl, keepDays, parseDeribitOi, type DeribitOi } from "./outside/deribit-oi.ts";
import { BFX_PERPS, bfxOiUrl, closeOf, daysToAsk, parseBfxOiClose, type BfxOiDay } from "./outside/bitfinex-oi.ts";
import { nhsnUrl, parseNhsn, type RespWeek } from "./outside/nhsn-resp.ts";
import { BLS_RELEASES, fredDatesUrl, nextBlsDates, parseFredDates, fredDatesAnswered, type BlsDate, type BlsRelease } from "./outside/bls-dates-fred.ts";
import { MPT_PAGE, parseMpt, type MptRead } from "./outside/atlanta-mpt.ts";
import { candidateCycles, headersIn, nbmFileUrl, nbmListUrl, NBM_WINDOW, nextRange, parseNbmList, parseNbsBlock, type NbmStation, type Probe } from "./outside/nbm-text.ts";
import { STATIONS } from "./outside/nws.ts";
import { CRATES_UA, cratesUrl, parseCrates, type CrateDay } from "./outside/crates-io.ts";
import { CG_EMPTY_STOP, cgCoinUrl, cgDue, hasFigures, parseCgCommunity, type CgCommunity } from "./outside/coingecko-community.ts";
import { readSecret } from "./outside/keyed-sources.ts";

const HOUR = 3600_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export type S3Deps = FeedDeps & { env?: Record<string, string | undefined>; gapMs?: number };
const pause = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** A feed's kept copy (no request), for readers that add to their history. */
async function kept<T>(spec: Parameters<typeof loadFeed<T>>[0], deps: FeedDeps): Promise<T | null> {
  if (deps.storeOnly) return null;
  return (await safeFeed(loadFeed<T>({ ...spec, read: async () => null }, { ...deps, storeOnly: true }), spec.source)).data;
}

// ------------------------------------------------------------------ 3. Deribit open interest (for Bybit)
export function loadDeribitOi(deps: S3Deps = {}): Promise<FeedView<DeribitOi[]>> {
  const spec = { key: "feed:deribit-oi-days", source: "Deribit", refreshMs: 12 * HOUR, budgetMs: 12_000 };
  return (async () => {
    const old = (await kept<DeribitOi[]>({ ...spec, read: async () => null }, deps)) ?? [];
    return loadFeed<DeribitOi[]>({
      ...spec,
      read: async (get) => {
        const day = isoDay(deps.now ?? Date.now());
        const rows: DeribitOi[] = [];
        for (const coin of DERIBIT_OI_COINS) {
          const r = parseDeribitOi(await get(deribitOiUrl(coin)), coin, day);
          if (r) rows.push(r);
        }
        return rows.length ? keepDays(old, rows, 240) : null;
      },
    }, deps);
  })();
}

// ------------------------------------------------------------------ 13. Bitfinex perpetual open interest, daily close
export type BfxOiStore = { BTC: BfxOiDay[]; ETH: BfxOiDay[]; tried: { BTC: string[]; ETH: string[] } };
export function loadBitfinexOi(deps: S3Deps = {}): Promise<FeedView<BfxOiStore>> {
  const spec = { key: "feed:bitfinex-oi-days", source: "Bitfinex", refreshMs: 6 * HOUR, budgetMs: 20_000, timeoutMs: 6000 };
  const gap = Math.max(0, deps.gapMs ?? 300);
  return (async () => {
    const old = (await kept<BfxOiStore>({ ...spec, read: async () => null }, deps)) ?? { BTC: [], ETH: [], tried: { BTC: [], ETH: [] } };
    return loadFeed<BfxOiStore>({
      ...spec,
      read: async (get) => {
        const now = deps.now ?? Date.now();
        const out: BfxOiStore = { BTC: [...old.BTC], ETH: [...old.ETH], tried: { BTC: [...old.tried.BTC], ETH: [...old.tried.ETH] } };
        let asked = 0;
        let got = 0;
        for (const { key, coin } of BFX_PERPS) {
          for (const day of daysToAsk(out[coin].map((d) => d.day), out.tried[coin], now)) {
            if (asked++) await pause(gap);
            const end = closeOf(day);
            const json = await get(bfxOiUrl(key, end));
            if (json == null) return got ? out : null; // a failed request ends this run; the rest waits
            const close = parseBfxOiClose(json, end);
            if (close) {
              out[coin] = keepDays(out[coin], [{ day, coins: close.coins, at: new Date(close.at).toISOString() }], 120);
              got++;
            } else out.tried[coin] = [...out.tried[coin], day].slice(-120);
          }
        }
        return out.BTC.length || out.ETH.length ? out : null;
      },
    }, deps);
  })();
}

// ------------------------------------------------------------------ 4. CDC NHSN hospital admissions (for FluView)
export function loadNhsn(deps: S3Deps = {}): Promise<FeedView<RespWeek[]>> {
  return loadFeed<RespWeek[]>({
    key: "feed:cdc-nhsn-resp", source: "CDC NHSN hospital respiratory data", refreshMs: 12 * HOUR, budgetMs: 12_000,
    read: async (get) => {
      const weeks = parseNhsn(await get(nhsnUrl()));
      return weeks.length ? weeks : null;
    },
  }, deps);
}

// ------------------------------------------------------------------ 7. BLS release dates from FRED (for www.bls.gov)
export type BlsDates = { dates: Partial<Record<BlsRelease["key"], string[]>>; readDay: string };
export function loadBlsDates(deps: S3Deps = {}): Promise<FeedView<BlsDates>> {
  const key = readSecret("FRED_API_KEY", deps.env);
  return loadFeed<BlsDates>({
    key: "feed:bls-dates-fred", source: "FRED (BLS release dates)", refreshMs: 12 * HOUR, budgetMs: 15_000,
    off: key ? null : keyOffText(["FRED_API_KEY"], "fredaccount.stlouisfed.org/apikeys"),
    read: async (get) => {
      const today = isoDay(deps.now ?? Date.now());
      const dates: BlsDates["dates"] = {};
      let answered = 0;
      for (const r of BLS_RELEASES) {
        const json = await get(`${fredDatesUrl(r.id, today)}&api_key=${encodeURIComponent(key as string)}`);
        if (fredDatesAnswered(json)) answered++;
        const list = parseFredDates(json, r.id, today);
        if (list.length) dates[r.key] = list;
      }
      // sources3 (2026-12-20): FRED answering with no date still to come (the next year's schedule not yet in its copy)
      // is a good read that holds nothing, kept as such (an empty read), not a failed one: from 2026-12-15 every read was
      // counted failed and the feed sat late with 80 failures. An error answer is still a failure.
      return Object.keys(dates).length || answered === BLS_RELEASES.length ? { dates, readDay: today } : null;
    },
  }, deps);
}
/** The next release of each BLS report, from the kept dates (no request). */
export async function blsNext(deps: S3Deps = {}): Promise<{ view: FeedView<BlsDates>; next: BlsDate[] }> {
  const view = await safeFeed(loadBlsDates({ ...deps, storeOnly: true }), "FRED (BLS release dates)");
  return { view, next: view.data ? nextBlsDates(view.data.dates, deps.now ?? Date.now()) : [] };
}

// ------------------------------------------------------------------ 12. Atlanta Fed Market Probability Tracker
export function loadMpt(deps: S3Deps = {}): Promise<FeedView<MptRead>> {
  return loadFeed<MptRead>({
    key: "feed:atlanta-mpt", source: "Atlanta Fed Market Probability Tracker", refreshMs: 24 * HOUR, budgetMs: 25_000, timeoutMs: 22_000,
    read: async (get) => {
      const page = await get(MPT_PAGE, { as: "text", headers: { Accept: "text/html" } });
      return typeof page === "string" ? parseMpt(page) : null;
    },
  }, deps);
}

// ------------------------------------------------------------------ 11. NBM station text bulletins
export type NbmStore = { cycle: string | null; key: string | null; stations: NbmStation[]; offsets: Record<string, number>; probes: Probe[] };
export const NBM_STATIONS = [...new Set(STATIONS.map((s) => s.id))].sort();
export const NBM_MAX_RANGES = 80;
const NBM_FETCH: typeof fetch = (...a: Parameters<typeof fetch>) => fetch(...a);

export function loadNbm(deps: S3Deps = {}): Promise<FeedView<NbmStore>> {
  const spec = { key: "feed:nbm-text", source: "NOAA National Blend of Models (AWS open data)", refreshMs: 6 * HOUR, budgetMs: 25_000, timeoutMs: 6000 };
  const fetchImpl = deps.fetch ?? NBM_FETCH;
  return (async () => {
    const old = (await kept<NbmStore>({ ...spec, read: async () => null }, deps)) ?? { cycle: null, key: null, stations: [], offsets: {}, probes: [] };
    return loadFeed<NbmStore>({
      ...spec,
      read: async (get) => {
        const now = deps.now ?? Date.now();
        const deadline = Date.now() + spec.budgetMs - 500;
        let file: { key: string; size: number } | null = null;
        for (const c of candidateCycles(now)) {
          const xml = await get(nbmListUrl(c.day, c.hour), { as: "text", headers: { Accept: "application/xml" } });
          file = typeof xml === "string" ? parseNbmList(xml) : null;
          if (file) break;
        }
        if (!file) return null;
        const range = async (from: number, to: number): Promise<string | null> => {
          const out = await politeRequest(fetchImpl as never, nbmFileUrl(file!.key), { headers: { "User-Agent": FEED_UA, Range: `bytes=${from}-${to}` }, timeoutMs: spec.timeoutMs, deadline, partial: true }, (res) => res.text(), { shareHolds: false });
          if (out.kind === "refused") throw new FeedRefused(out.status, out.host);
          return out.kind === "ok" ? out.value : null;
        };
        // Probes are offsets in one file; a new cycle's file has the same stations in the same order but its own
        // offsets, so old offsets are tried first and old probes only when the file is the same.
        const sameFile = old.key === file.key;
        const probes: Probe[] = sameFile ? [...old.probes] : [];
        const offsets: Record<string, number> = {};
        const stations: NbmStation[] = [];
        let used = 0;
        for (const id of NBM_STATIONS) {
          let block: string | null = null;
          const guess = old.offsets[id];
          if (guess != null && used < NBM_MAX_RANGES) {
            used++;
            const from = Math.max(0, guess - 12_000);
            const text = await range(from, Math.min(file.size - 1, guess + 12_000));
            const h = text ? headersIn(text).find((x) => x.id === id) : undefined;
            if (text && h) {
              offsets[id] = from + h.at;
              block = text.slice(h.at);
            } else if (text) for (const x of headersIn(text)) probes.push({ at: from + x.at, id: x.id });
          }
          while (!block && used < NBM_MAX_RANGES && Date.now() < deadline) {
            const r = nextRange(id, probes, file.size);
            if ("found" in r) {
              used++;
              const text = await range(r.found, Math.min(file.size - 1, r.found + 4000));
              if (!text) break;
              offsets[id] = r.found;
              block = text;
              break;
            }
            used++;
            const text = await range(r.from, r.to);
            if (!text) break;
            const hs = headersIn(text);
            for (const x of hs) probes.push({ at: r.from + x.at, id: x.id });
            const h = hs.find((x) => x.id === id);
            if (h) {
              offsets[id] = r.from + h.at;
              block = text.slice(h.at);
            } else if (r.to - r.from > NBM_WINDOW + 1 || !hs.length) break; // the narrowed window holds no such station
          }
          const parsed = block ? parseNbsBlock(block, id) : null;
          if (parsed) stations.push(parsed);
        }
        if (!stations.length) return null;
        // Stations not reached this run keep their last bulletin (each names its own cycle).
        for (const s of old.stations) if (!stations.some((x) => x.id === s.id)) stations.push(s);
        return { cycle: stations[0]?.cycle ?? null, key: file.key, stations: stations.sort((a, b) => a.id.localeCompare(b.id)), offsets: { ...old.offsets, ...offsets }, probes: probes.sort((a, b) => a.at - b.at).slice(0, 400) };
      },
    }, deps);
  })();
}

// ------------------------------------------------------------------ 9. crates.io download counts
export function loadCrates(deps: S3Deps = {}): Promise<FeedView<CrateDay[]>> {
  const spec = { key: "feed:crates-io-days", source: "crates.io", refreshMs: 24 * HOUR, budgetMs: 10_000 };
  return (async () => {
    const old = (await kept<CrateDay[]>({ ...spec, read: async () => null }, deps)) ?? [];
    return loadFeed<CrateDay[]>({
      ...spec,
      read: async (get) => {
        const rows = parseCrates(await get(cratesUrl(), { headers: { "User-Agent": CRATES_UA } }));
        return rows.length ? keepDays(old, [{ day: isoDay(deps.now ?? Date.now()), rows }], 60) : null;
      },
    }, deps);
  })();
}

// ------------------------------------------------------------------ 8. CoinGecko community and developer figures
export type CgStore = { rows: CgCommunity[]; emptyRuns: number; stopped: boolean };
export function loadCgCommunity(deps: S3Deps = {}): Promise<FeedView<CgStore>> {
  const key = readSecret("COINGECKO_DEMO_API_KEY", deps.env);
  const spec = { key: "feed:coingecko-community", source: "CoinGecko", refreshMs: 24 * HOUR, budgetMs: 12_000, off: key ? null : keyOffText(["COINGECKO_DEMO_API_KEY"], "coingecko.com/en/developers/dashboard") };
  return (async () => {
    const old = (await kept<CgStore>({ ...spec, read: async () => null }, deps)) ?? { rows: [], emptyRuns: 0, stopped: false };
    return loadFeed<CgStore>({
      ...spec,
      read: async (get) => {
        if (old.stopped) return old;
        const day = isoDay(deps.now ?? Date.now());
        const fresh: CgCommunity[] = [];
        for (const c of cgDue(old.rows)) {
          const json = await get(cgCoinUrl(c.id), { headers: { "x-cg-demo-api-key": key as string } });
          if (json == null) continue;
          fresh.push(parseCgCommunity(json, c.id, c.coin, day));
        }
        if (!fresh.length) return null;
        const rows = [...old.rows.filter((r) => !fresh.some((f) => f.id === r.id)), ...fresh];
        const emptyRuns = fresh.some(hasFigures) ? 0 : old.emptyRuns + 1;
        return { rows, emptyRuns, stopped: emptyRuns >= CG_EMPTY_STOP };
      },
    }, deps);
  })();
}

// ------------------------------------------------------------------ 5/6. the site's own news count (no request)
type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export async function houseNewsFor(symbol: string, sql: Sql, now: number) {
  const { houseNews } = await import("./house-news.ts");
  const since = new Date(now - 31 * 86400_000).toISOString();
  const rows = await sql<{ title: string; url: string; source: string; at: Date | string }>`select title, url, source, coalesce(published, fetched) as at from news_items where tickers @> array[${symbol}]::text[] and fetched >= ${since}::timestamptz order by fetched desc limit 400`;
  const active = await sql<{ d: string }>`select distinct to_char(date_trunc('day', fetched at time zone 'UTC'), 'YYYY-MM-DD') as d from news_items where fetched >= ${since}::timestamptz`;
  return houseNews(
    rows.map((r) => ({ title: String(r.title ?? ""), url: String(r.url ?? ""), source: String(r.source ?? ""), at: r.at instanceof Date ? r.at.toISOString() : String(r.at ?? "") })),
    now,
    new Set(active.map((r) => String(r.d))),
  );
}

// ------------------------------------------------------------------ the collector step
type Job = { name: string; budgetMs: number; refreshMs: number; run: (d: S3Deps) => Promise<FeedView<unknown>> };
const asUnknown = <T,>(p: Promise<FeedView<T>>) => p as Promise<FeedView<unknown>>;

export const S3_JOBS: Job[] = [
  { name: "BLS dates (FRED)", budgetMs: 16_000, refreshMs: 12 * HOUR, run: (d) => asUnknown(loadBlsDates(d)) },
  { name: "Deribit open interest", budgetMs: 13_000, refreshMs: 12 * HOUR, run: (d) => asUnknown(loadDeribitOi(d)) },
  { name: "Atlanta Fed MPT", budgetMs: 26_000, refreshMs: 24 * HOUR, run: (d) => asUnknown(loadMpt(d)) },
  { name: "NBM text", budgetMs: 26_000, refreshMs: 6 * HOUR, run: async (d) => asUnknown((await import("./audit37/blend-days.server.ts")).loadNbmAndKeep(d)) },
  { name: "CDC NHSN", budgetMs: 13_000, refreshMs: 12 * HOUR, run: (d) => asUnknown(loadNhsn(d)) },
  { name: "Bitfinex open interest", budgetMs: 21_000, refreshMs: 6 * HOUR, run: (d) => asUnknown(loadBitfinexOi(d)) },
  { name: "crates.io", budgetMs: 11_000, refreshMs: 24 * HOUR, run: (d) => asUnknown(loadCrates(d)) },
  { name: "CoinGecko community", budgetMs: 13_000, refreshMs: 24 * HOUR, run: (d) => asUnknown(loadCgCommunity(d)) },
  // sources2 (2026-12-14): Senate roll-call votes, a ReaderSpec in sources2.server.ts.
  { name: "Senate roll-call votes", budgetMs: 21_000, refreshMs: 12 * HOUR, run: async (d) => asUnknown((await import("./sources2.server.ts")).loadSenateVotes(d)) },
  // sources2 round 2 (2026-12-19): House roll-call votes (an incremental walk, at most 14 files a run) and Coin Metrics
  // on-chain figures, once a day, also written to outside_asof.
  { name: "House roll-call votes", budgetMs: 27_000, refreshMs: 6 * HOUR, run: async (d) => asUnknown((await import("./sources2.server.ts")).loadHouseVotes(d)) },
  { name: "Coin Metrics on-chain", budgetMs: 21_000, refreshMs: 24 * HOUR, run: async (d) => asUnknown((await import("./sources2.server.ts")).collectCoinMetrics(d)) },
  // TMDB and CollegeFootballData (keyed-sources.server.ts): their page views read the store only, so they are read here.
  { name: "TMDB films", budgetMs: 10_000, refreshMs: 6 * HOUR, run: async (d) => asUnknown((await import("./keyed-sources.server.ts")).loadFilms(d)) },
  { name: "college football", budgetMs: 10_000, refreshMs: 12 * HOUR, run: async (d) => asUnknown((await import("./keyed-sources.server.ts")).loadCollegeFootball(d)) },
];

/**
 * The collector's "more keyless feeds" step: each reader above when its kept copy is due and the step's deadline
 * leaves room for its whole budget (the same rules as warmKeylessFeeds). A switched-off reader (no key) is skipped
 * with its reason. Returns the step's note; "partial" marks it degraded, never failed.
 */
export async function warmSources3(until: number, deps: S3Deps = {}, jobs: Job[] = S3_JOBS): Promise<string> {
  const parts: string[] = [];
  let short = false;
  for (const job of jobs) {
    const started = Date.now();
    const at = deps.now ?? started;
    const k = await safeFeed(job.run({ ...deps, storeOnly: true }), job.name);
    if (k.off) {
      parts.push(`${job.name} switched off`);
      continue;
    }
    if (!k.reread && k.readAt && at - Date.parse(k.readAt) < job.refreshMs && !/turned a request down/.test(k.note ?? "")) {
      parts.push(`${job.name} up to date`);
      continue;
    }
    if (until - started < job.budgetMs + 2_000) {
      parts.push(`${job.name} waits its turn`);
      short = true;
      continue;
    }
    const v = await safeFeed(job.run(deps), job.name);
    const readNow = v.readAt != null && Date.parse(v.readAt) >= at - 1_000;
    if (v.note && /turned a request down/.test(v.note)) parts.push(`${job.name} paused after a refusal`);
    else if (v.note) parts.push(`${job.name} not read this time`);
    else parts.push(readNow ? `${job.name} read` : `${job.name} up to date`);
    if (v.note) short = true;
  }
  return `more keyless feeds${short ? " partial" : ""}: ${parts.join("; ")}`;
}

// ------------------------------------------------------------------ what the pages read (store only)
export type Sources3View = {
  deribit: FeedView<DeribitOi[]>;
  bitfinex: FeedView<BfxOiStore>;
  nhsn: FeedView<RespWeek[]>;
  bls: { view: FeedView<BlsDates>; next: BlsDate[] };
  mpt: FeedView<MptRead>;
  nbm: FeedView<NbmStore>;
  crates: FeedView<CrateDay[]>;
  coingecko: FeedView<CgStore>;
};
export type Sources3Name = keyof Sources3View;
export async function loadSources3Part<K extends Sources3Name>(name: K, deps: S3Deps = {}): Promise<Sources3View[K]> {
  const d = { ...deps, storeOnly: true };
  const run: { [N in Sources3Name]: () => Promise<Sources3View[N]> } = {
    deribit: () => safeFeed(loadDeribitOi(d), "Deribit"),
    bitfinex: () => safeFeed(loadBitfinexOi(d), "Bitfinex"),
    nhsn: () => safeFeed(loadNhsn(d), "CDC NHSN"),
    bls: () => blsNext(d),
    mpt: () => safeFeed(loadMpt(d), "Atlanta Fed Market Probability Tracker"),
    nbm: () => safeFeed(loadNbm(d), "NOAA National Blend of Models"),
    crates: () => safeFeed(loadCrates(d), "crates.io"),
    coingecko: () => safeFeed(loadCgCommunity(d), "CoinGecko"),
  };
  return run[name]() as Promise<Sources3View[K]>;
}
