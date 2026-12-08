// Loaders for the four free-key sources (see outside/keyed-sources.ts). Each is switched off, with no request and no
// database read, until its variable is set; then it reads through the kv store like every other feed, with a day's
// pause after a refusal. Keys travel only inside the server's own request and are never stored, logged or returned.
// FINRA's OTC weekly summary, once built here behind a credential, is read keyless since 2026-12-07
// (outside/finra-ats.ts). Context only; none of it is used in any score.
import { keyOffText, loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import {
  CENSUS_SERIES, CFBD_API, KEY_SIGNUP, NASS_CROPS,
  cfbdSeason, censusUrl, nassUrl, parseCensusTable, parseCfbdLines, parseCfbdRankings,
  parseNassCrop, parseTmdbList, pickCfbdWeek, readSecret, tmdbRequest,
  type CensusRead, type CfbdGame, type CfbdRank, type CfbdWeek, type CropRead, type Film,
} from "./outside/keyed-sources.ts";
import {
  AVG_WEEKS, FINRA_MAX_PAGES, FINRA_PAGE_LIMIT, FINRA_WEEKLY_URL, TIER_WORDS, buildTier, candidateWeeks, pageBody, parsePage, parseProbe,
  probeBody, sumBySymbol, symbolWeeks, tier1Start, topRows,
  type FinraAtsStore, type FinraRaw, type FinraRow, type Kind, type StoredWeek, type SymbolWeeks, type Tier, type TierStore, type WeekInfo,
} from "./outside/finra-ats.ts";
import { addDays } from "./nyse-calendar.ts";

const HOUR = 3600_000;
export type KeyedDeps = FeedDeps & { env?: Record<string, string | undefined> };

export function loadCensusIndicators(deps: KeyedDeps = {}): Promise<FeedView<CensusRead[]>> {
  const key = readSecret("CENSUS_API_KEY", deps.env);
  const year = new Date(deps.now ?? Date.now()).getUTCFullYear() - 1;
  return loadFeed<CensusRead[]>({
    key: "feed:census-eits", source: "US Census Bureau", refreshMs: 12 * HOUR, off: key ? null : keyOffText(["CENSUS_API_KEY"], KEY_SIGNUP.CENSUS_API_KEY),
    read: async (get) => {
      const out: CensusRead[] = [];
      for (const s of CENSUS_SERIES) {
        const r = parseCensusTable(await get(censusUrl(s.program, year, key as string)), s);
        if (r) out.push(r);
      }
      return out.length ? out : null;
    },
  }, deps);
}

export function loadCropProgress(deps: KeyedDeps = {}): Promise<FeedView<CropRead[]>> {
  const key = readSecret("NASS_API_KEY", deps.env);
  const year = new Date(deps.now ?? Date.now()).getUTCFullYear();
  return loadFeed<CropRead[]>({
    key: "feed:nass-crops", source: "USDA NASS", refreshMs: 12 * HOUR, off: key ? null : keyOffText(["NASS_API_KEY"], KEY_SIGNUP.NASS_API_KEY),
    read: async (get) => {
      const out: CropRead[] = [];
      for (const c of NASS_CROPS) {
        const cond = await get(nassUrl(c.commodity, "CONDITION", year, key as string, c.classDesc));
        const prog = await get(nassUrl(c.commodity, "PROGRESS", year, key as string, c.classDesc));
        const r = parseNassCrop(c.label, cond, prog);
        if (r) out.push(r);
      }
      return out.length ? out : null;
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

/** The Stocks tab's list: the newest week's most-traded stocks on ATSs. The per-stock store stays on the server. */
export async function loadFinraOtc(deps: KeyedDeps & { gapMs?: number } = {}): Promise<FeedView<FinraWeek>> {
  const v = await loadFinraAts(deps);
  const tier: Tier | undefined = v.data?.tiers.T1 ? "T1" : v.data?.tiers.T2 ? "T2" : undefined;
  const w = tier ? (v.data!.tiers[tier] as TierStore).weeks[0] : null;
  return { ...v, data: w && v.data ? { week: w.week, published: w.published, tierWords: TIER_WORDS[tier as Tier], rows: v.data.top } : null };
}

let memo: { at: number; view: FeedView<FinraAtsStore> } | null = null;
const MEMO_MS = 5 * 60_000;

/** Each stock's FINRA weeks (small enough to send to a page). The store is read once per five minutes per server. */
export async function finraWeeksFor(symbols: readonly string[], deps: KeyedDeps & { gapMs?: number } = {}): Promise<{ weeks: Record<string, SymbolWeeks>; note: string | null; readAt: string | null }> {
  const now = deps.now ?? Date.now();
  let view: FeedView<FinraAtsStore>;
  if (!deps.sql && memo && now - memo.at < MEMO_MS) view = memo.view;
  else {
    view = await loadFinraAts(deps);
    if (!deps.sql) memo = { at: now, view };
  }
  const weeks: Record<string, SymbolWeeks> = {};
  for (const s of symbols.slice(0, 400)) {
    const w = symbolWeeks(view.data, s);
    if (w) weeks[w.symbol] = w;
  }
  return { weeks, note: view.note, readAt: view.readAt };
}

export type KeyedSources = { census: FeedView<CensusRead[]>; crops: FeedView<CropRead[]>; films: FeedView<FilmLists>; football: FeedView<CollegeFootball>; finra: FeedView<FinraWeek> };
export type KeyedName = keyof KeyedSources;

const LOADERS: { [K in KeyedName]: (d: KeyedDeps) => Promise<KeyedSources[K]> } = {
  census: loadCensusIndicators, crops: loadCropProgress, films: loadFilms, football: loadCollegeFootball, finra: loadFinraOtc,
};
const NAMES: Record<KeyedName, string> = { census: "US Census Bureau", crops: "USDA NASS", films: "TMDB", football: "CollegeFootballData", finra: "FINRA" };

/** One keyed source by name. */
export function loadKeyed<K extends KeyedName>(name: K, deps: KeyedDeps = {}): Promise<KeyedSources[K]> {
  return safeFeed(LOADERS[name](deps) as Promise<FeedView<unknown>>, NAMES[name]) as Promise<KeyedSources[K]>;
}
