// Loaders for the five free-key sources (see outside/keyed-sources.ts). Each is switched off, with no request and no
// database read, until its variable is set; then it reads through the kv store like every other feed, with a day's
// pause after a refusal. Keys travel only inside the server's own request and are never stored, logged or returned.
// Context only; none of it is used in any score.
import { keyOffText, loadFeed, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import {
  CENSUS_SERIES, CFBD_API, FINRA_LATEST_BODY, FINRA_TOKEN_URL, FINRA_WEEKLY_URL, KEY_SIGNUP, NASS_CROPS,
  cfbdSeason, censusUrl, finraBasic, finraWeekBody, nassUrl, parseCensusTable, parseCfbdLines, parseCfbdRankings, parseFinraLatestWeek,
  parseFinraToken, parseFinraWeek, parseNassCrop, parseTmdbList, pickCfbdWeek, readSecret, tmdbRequest,
  type CensusRead, type CfbdGame, type CfbdRank, type CfbdWeek, type CropRead, type Film, type FinraRow,
} from "./outside/keyed-sources.ts";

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

export type FinraWeek = { week: string; rows: FinraRow[] };
export function loadFinraOtc(deps: KeyedDeps = {}): Promise<FeedView<FinraWeek>> {
  const id = readSecret("FINRA_CLIENT_ID", deps.env);
  const secret = readSecret("FINRA_CLIENT_SECRET", deps.env);
  return loadFeed<FinraWeek>({
    key: "feed:finra-otc-weekly", source: "FINRA", refreshMs: 24 * HOUR, off: id && secret ? null : keyOffText(["FINRA_CLIENT_ID", "FINRA_CLIENT_SECRET"], KEY_SIGNUP.FINRA),
    read: async (get) => {
      const token = parseFinraToken(await get(FINRA_TOKEN_URL, { method: "POST", headers: { Authorization: finraBasic(id as string, secret as string) } }));
      if (!token) return null;
      const headers = { Authorization: `Bearer ${token}` };
      const week = parseFinraLatestWeek(await get(FINRA_WEEKLY_URL, { method: "POST", body: FINRA_LATEST_BODY, headers }));
      if (!week) return null;
      const rows = parseFinraWeek(await get(FINRA_WEEKLY_URL, { method: "POST", body: finraWeekBody(week), headers }));
      return rows.length ? { week, rows } : null;
    },
  }, deps);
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
