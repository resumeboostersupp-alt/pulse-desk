// Loaders for the three free-key sources (see outside/keyed-sources.ts), plus Census economic indicators and USDA crop
// progress, which need no key since 2026-12-08 (below). Each keyed one is switched off, with no request and no
// database read, until its variable is set; then it reads through the kv store like every other feed, with a day's
// pause after a refusal. Keys travel only inside the server's own request and are never stored, logged or returned.
// FINRA's OTC weekly summary, once built here behind a credential, is read keyless since 2026-12-07
// (outside/finra-ats.ts). Context only; none of it is used in any score.
import { keyOffText, loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import {
  CFBD_API, KEY_SIGNUP,
  cfbdSeason, parseCfbdLines, parseCfbdRankings,
  parseTmdbList, pickCfbdWeek, readSecret, tmdbRequest,
  type CfbdGame, type CfbdRank, type CfbdWeek, type Film,
} from "./outside/keyed-sources.ts";
import {
  AVG_WEEKS, FINRA_MAX_PAGES, FINRA_PAGE_LIMIT, FINRA_WEEKLY_URL, TIER_WORDS, buildTier, candidateWeeks, pageBody, parsePage, parseProbe,
  probeBody, sumBySymbol, symbolWeeks, tier1Start, topRows,
  type FinraAtsStore, type FinraRaw, type FinraRow, type Kind, type StoredWeek, type SymbolWeeks, type Tier, type TierStore, type WeekInfo,
} from "./outside/finra-ats.ts";
import { addDays } from "./nyse-calendar.ts";
import { CENSUS_PROGRAMS, CENSUS_SERIES, CENSUS_ZIP_URL, censusSeries, parseCensusCsv, type CensusRead, type CensusTable } from "./outside/census-currentdata.ts";
import { CROP_PROGRESS_PAGE, latestCropProgressTxt, parseCropProgress, type CropRead } from "./outside/esmis-crop-progress.ts";
import { unzipEntry } from "./zip-entry.ts";

export type { CensusRead } from "./outside/census-currentdata.ts";
export type { CropRead } from "./outside/esmis-crop-progress.ts";

const HOUR = 3600_000;
export type KeyedDeps = FeedDeps & { env?: Record<string, string | undefined> };

// Census economic indicators and USDA crop progress need no key (2026-12-08): they read public downloads, so they are
// never switched off. Both live here because the panels and server functions for the free-key sources serve them too.

/** Census Bureau: the "Download all data" zip of each report (MARTS, RESCONST, RESSALES), one at a time, every 12 hours. */
export function loadCensusIndicators(deps: FeedDeps = {}): Promise<FeedView<CensusRead[]>> {
  return loadFeed<CensusRead[]>({
    key: "feed:census-currentdata", source: "US Census Bureau", refreshMs: 12 * HOUR, budgetMs: 20000, timeoutMs: 10000,
    read: async (get) => {
      const tables = new Map<string, CensusTable | null>();
      for (const program of CENSUS_PROGRAMS) {
        const zip = await get(CENSUS_ZIP_URL(program), { as: "bytes" });
        const csv = zip instanceof Uint8Array ? unzipEntry(zip, `${program}-mf.csv`) : null;
        tables.set(program, csv ? parseCensusCsv(new TextDecoder("utf-8").decode(csv)) : null);
      }
      const out = CENSUS_SERIES.map((s) => censusSeries(tables.get(s.program) ?? null, s)).filter((r): r is CensusRead => r != null);
      return out.length ? out : null;
    },
  }, deps);
}

/**
 * USDA NASS Crop Progress from ESMIS: the publication page, then the newest release's text file. Two requests every 12
 * hours. Kept as one row per crop under the key the keyed reader had (feed:nass-crops), which the explosive board's
 * grain rows already read; each row carries its report's release date, file and end-of-season note.
 */
export function loadCropProgress(deps: FeedDeps = {}): Promise<FeedView<CropRead[]>> {
  return loadFeed<CropRead[]>({
    key: "feed:nass-crops", source: "USDA NASS Crop Progress", refreshMs: 12 * HOUR, budgetMs: 15000,
    read: async (get) => {
      const latest = latestCropProgressTxt(await get(CROP_PROGRESS_PAGE, { as: "text" }));
      if (!latest) return null;
      return parseCropProgress(await get(latest.url, { as: "text" }), latest.url)?.crops ?? null;
    },
  }, deps);
}

export type FilmLists = { nowPlaying: Film[]; upcoming: Film[] };
export function loadFilms(deps: KeyedDeps = {}): Promise<FeedView<FilmLists>> {
  const key = readSecret("TMDB_API_KEY", deps.env);
  return loadFeed<FilmLists>({
    key: "feed:tmdb-films", source: "TMDB", refreshMs: 6 * HOUR, off: key ? null : keyOffText(["TMDB_API_KEY"], KEY_SIGNUP.TMDB_API_KEY),
    read: async (get) => {
      const a = tmdbRequest("now_playing", key as string);
      const b = tmdbRequest("upcoming", key as string);
      const [x, y] = await Promise.all([get(a.url, { headers: a.headers }), get(b.url, { headers: b.headers })]);
      const out = { nowPlaying: parseTmdbList(x), upcoming: parseTmdbList(y) };
      return out.nowPlaying.length || out.upcoming.length ? out : null;
    },
  }, deps);
}

export type CollegeFootball = { season: number; week: CfbdWeek | null; games: CfbdGame[]; poll: { poll: string; week: number | null; ranks: CfbdRank[] } | null };
export function loadCollegeFootball(deps: KeyedDeps = {}): Promise<FeedView<CollegeFootball>> {
  const key = readSecret("CFBD_API_KEY", deps.env);
  const now = deps.now ?? Date.now();
  const season = cfbdSeason(now);
  return loadFeed<CollegeFootball>({
    // Three calls every 12 hours is about 180 a month, under the free 1,000.
    key: "feed:cfbd", source: "CollegeFootballData", refreshMs: 12 * HOUR, off: key ? null : keyOffText(["CFBD_API_KEY"], KEY_SIGNUP.CFBD_API_KEY),
    read: async (get) => {
      const headers = { Authorization: `Bearer ${key}` };
      const week = pickCfbdWeek(await get(`${CFBD_API}/calendar?year=${season}`, { headers }), now);
      const games = week ? parseCfbdLines(await get(`${CFBD_API}/lines?year=${season}&week=${week.week}&seasonType=${encodeURIComponent(week.seasonType)}`, { headers })) : [];
      const poll = parseCfbdRankings(await get(`${CFBD_API}/rankings?year=${season}`, { headers }));
      return week || games.length || poll ? { season, week, games, poll } : null;
    },
  }, deps);
}

export type FinraWeek = { week: string; published: string | null; tierWords: string; rows: FinraRow[] };

/**
 * FINRA's OTC weekly summary, keyless (outside/finra-ats.ts): for NMS Tier 1 and Tier 2, the newest published week's
 * ATS and other-OTC shares per stock and the three weeks of ATS shares before it. About 21 requests a day, one at a
 * time with a short gap, all to api.finra.org; no credential and no Authorization header is sent. A 403/418/429/451
 * pauses it for a day (loadFeed), and nothing retries or switches host.
 */
export function loadFinraAts(deps: KeyedDeps & { gapMs?: number } = {}): Promise<FeedView<FinraAtsStore>> {
  const today = new Date(deps.now ?? Date.now()).toISOString().slice(0, 10);
  const gap = Math.max(0, deps.gapMs ?? 300);
  return loadFeed<FinraAtsStore>({
    key: "feed:finra-otc-weekly", source: "FINRA", refreshMs: 24 * HOUR, budgetMs: 30_000, timeoutMs: 10_000,
    read: async (get) => {
      let first = true;
      const post = async (body: string) => {
        if (!first && gap) await new Promise((r) => setTimeout(r, gap));
        first = false;
        return get(FINRA_WEEKLY_URL, { method: "POST", body });
      };
      const latest = async (tier: Tier, start: string): Promise<WeekInfo | null> => {
        for (const w of candidateWeeks(start)) {
          const info = parseProbe(await post(probeBody(w, tier)), w);
          if (info) return info;
        }
        return null;
      };
      const week = async (w: string, kind: Kind, tier: Tier): Promise<{ map: Map<string, number>; raw: FinraRaw[]; complete: boolean }> => {
        const raw: FinraRaw[] = [];
        for (let page = 0; page < FINRA_MAX_PAGES; page++) {
          const json = await post(pageBody(w, kind, tier, page * FINRA_PAGE_LIMIT));
          if (!Array.isArray(json)) return { map: sumBySymbol(raw), raw, complete: false };
          raw.push(...parsePage(json));
          if (json.length < FINRA_PAGE_LIMIT) return { map: sumBySymbol(raw), raw, complete: true };
        }
        return { map: sumBySymbol(raw), raw, complete: false };
      };
      const found: Partial<Record<Tier, WeekInfo>> = {};
      const reads: Partial<Record<Tier, { ats: Array<{ map: Map<string, number>; complete: boolean } | null>; otc: { map: Map<string, number>; complete: boolean } | null; raw: FinraRaw[] }>> = {};
      // Newest weeks first (they are what the pages show), then the older weeks for the 4-week share.
      const t1 = await latest("T1", tier1Start(today));
      if (t1) found.T1 = t1;
      // Tier 2 is published two weeks after Tier 1: start one week before Tier 1's newest.
      const t2 = await latest("T2", t1 ? addDays(t1.week, -7) : addDays(tier1Start(today), -14));
      if (t2) found.T2 = t2;
      for (const tier of ["T1", "T2"] as Tier[]) {
        const info = found[tier];
        if (!info) continue;
        const a = await week(info.week, "ATS_W_SMBL", tier);
        const o = await week(info.week, "OTC_W_SMBL", tier);
        reads[tier] = { ats: [a], otc: o, raw: a.raw };
      }
      for (const tier of ["T1", "T2"] as Tier[]) {
        const info = found[tier];
        const r = reads[tier];
        if (!info || !r) continue;
        for (let i = 1; i < AVG_WEEKS; i++) r.ats.push(await week(addDays(info.week, -7 * i), "ATS_W_SMBL", tier));
      }
      const store: FinraAtsStore = { tiers: {}, top: [] };
      for (const tier of ["T1", "T2"] as Tier[]) {
        const info = found[tier];
        const r = reads[tier];
        if (!info || !r || !r.ats[0]?.complete) continue;
        const weeks: StoredWeek[] = r.ats.map((x, i) => (i === 0 ? { ...info, complete: true } : { week: addDays(info.week, -7 * i), published: null, lastReported: null, complete: !!x?.complete }));
        store.tiers[tier] = buildTier(weeks, r.ats.map((x) => x?.map ?? null), r.otc?.map ?? null, !!r.otc?.complete);
        if (!store.top.length) store.top = topRows(r.raw);
      }
      return Object.keys(store.tiers).length ? store : null;
    },
  }, deps);
}

/**
 * The Stocks tab's list: the newest week's most-traded stocks on ATSs. The per-stock store stays on the server.
 * Page views read the kept store only (storeOnly, 2026-12-08): the collector's "keyless feeds" step reads FINRA, so
 * no visitor waits on about 21 requests, and none is shown an empty line while the read runs.
 */
export async function loadFinraOtc(deps: KeyedDeps & { gapMs?: number } = {}): Promise<FeedView<FinraWeek>> {
  const v = await loadFinraAts({ storeOnly: true, ...deps });
  const tier: Tier | undefined = v.data?.tiers.T1 ? "T1" : v.data?.tiers.T2 ? "T2" : undefined;
  const w = tier ? (v.data!.tiers[tier] as TierStore).weeks[0] : null;
  return { ...v, data: w && v.data ? { week: w.week, published: w.published, tierWords: TIER_WORDS[tier as Tier], rows: v.data.top } : null };
}

let memo: { at: number; view: FeedView<FinraAtsStore> } | null = null;
const MEMO_MS = 5 * 60_000;

/**
 * Each stock's FINRA weeks (small enough to send to a page). The store is read once per five minutes per server, and
 * only read: FINRA itself is asked by the collector's "keyless feeds" step (storeOnly, 2026-12-08).
 */
export async function finraWeeksFor(symbols: readonly string[], deps: KeyedDeps & { gapMs?: number } = {}): Promise<{ weeks: Record<string, SymbolWeeks>; note: string | null; readAt: string | null }> {
  const now = deps.now ?? Date.now();
  let view: FeedView<FinraAtsStore>;
  if (!deps.sql && memo && now - memo.at < MEMO_MS) view = memo.view;
  else {
    view = await loadFinraAts({ storeOnly: true, ...deps });
    if (!deps.sql) memo = { at: now, view };
  }
  const weeks: Record<string, SymbolWeeks> = {};
  for (const s of symbols.slice(0, 400)) {
    const w = symbolWeeks(view.data, s);
    if (w) weeks[w.symbol] = w;
  }
  return { weeks, note: view.note, readAt: view.readAt };
}

/**
 * The collector's "keyless feeds" step (2026-12-08): FINRA's weekly ATS store first, then the Census indicators and
 * USDA crop progress, each only when its kept copy is due (loadFeed asks nothing otherwise) and only when the step's
 * deadline leaves room for that reader's whole budget. Page views of FINRA read the store only; Census and crops still
 * read on a page view when stale, which this step makes rare. Returns the step's note.
 */
export async function warmKeylessFeeds(until: number, deps: KeyedDeps & { gapMs?: number } = {}): Promise<string> {
  const clock = () => Date.now();
  const parts: string[] = [];
  type Job = { name: string; budgetMs: number; refreshMs: number; run: (d: KeyedDeps & { gapMs?: number }) => Promise<FeedView<unknown>> };
  const jobs: Job[] = [
    { name: "FINRA weekly", budgetMs: 31_000, refreshMs: 24 * HOUR, run: (d) => loadFinraAts(d) as Promise<FeedView<unknown>> },
    { name: "Census indicators", budgetMs: 21_000, refreshMs: 12 * HOUR, run: (d) => loadCensusIndicators(d) as Promise<FeedView<unknown>> },
    { name: "crop progress", budgetMs: 16_000, refreshMs: 12 * HOUR, run: (d) => loadCropProgress(d) as Promise<FeedView<unknown>> },
  ];
  let short = false;
  for (const job of jobs) {
    const started = clock();
    const at = deps.now ?? started;
    // A look at the kept copy first (no request): a reader that is not due needs no time at all.
    const kept = await safeFeed(job.run({ ...deps, storeOnly: true }), job.name);
    if (!kept.reread && kept.readAt && at - Date.parse(kept.readAt) < job.refreshMs && !/turned a request down/.test(kept.note ?? "")) {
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
    else if (v.note) parts.push(`${job.name} not read this time (kept figures from ${v.readAt ? v.readAt.slice(0, 16).replace("T", " ") + " UTC" : "no earlier read"})`);
    else parts.push(readNow ? `${job.name} read` : `${job.name} up to date`);
    if (v.note) short = true;
  }
  // "partial" marks the run degraded (collector-budget.ts noteState), never failed: one context feed missing a read
  // is shown on its own panel and in the feed check, and does not fail the whole collector run.
  return `keyless feeds${short ? " partial" : ""}: ${parts.join("; ")}`;
}

export type KeyedSources = { census: FeedView<CensusRead[]>; crops: FeedView<CropRead[]>; films: FeedView<FilmLists>; football: FeedView<CollegeFootball>; finra: FeedView<FinraWeek> };
export type KeyedName = keyof KeyedSources;

const LOADERS: { [K in KeyedName]: (d: KeyedDeps) => Promise<KeyedSources[K]> } = {
  census: loadCensusIndicators, crops: loadCropProgress, films: loadFilms, football: loadCollegeFootball, finra: loadFinraOtc,
};
const NAMES: Record<KeyedName, string> = { census: "US Census Bureau", crops: "USDA NASS Crop Progress", films: "TMDB", football: "CollegeFootballData", finra: "FINRA" };

/** One keyed source by name. */
export function loadKeyed<K extends KeyedName>(name: K, deps: KeyedDeps = {}): Promise<KeyedSources[K]> {
  return safeFeed(LOADERS[name](deps) as Promise<FeedView<unknown>>, NAMES[name]) as Promise<KeyedSources[K]>;
}
