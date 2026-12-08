// Three free sources that each need a free key the owner creates (FINRA, once here, is now read keyless). Each is SWITCHED OFF until its
// environment variable is set in Vercel; with no key nothing is requested. None of these hosts was contacted while
// building (no key exists here), so every request and answer shape below is from the provider's documentation and is
// marked "built from docs, not yet tried live" on the page until a first read succeeds.
//
//  (Census economic indicators and USDA NASS crop progress were here; since 2026-12-08 they are read keyless from public
//  downloads: outside/census-currentdata.ts and outside/esmis-crop-progress.ts.)
//  3. TMDB, api.themoviedb.org/3/movie/{now_playing,upcoming}?region=US, key TMDB_API_KEY (free at
//     themoviedb.org/settings/api; the v3 "API Key" or the v4 "API Read Access Token" both work). Non-commercial;
//     TMDB requires the notice TMDB_NOTICE.
//  4. CollegeFootballData, api.collegefootballdata.com/{calendar,lines,rankings}, key CFBD_API_KEY (free at
//     collegefootballdata.com/key, 1,000 calls a month; the site uses about 180). Sent as a Bearer token.
//  5. FINRA OTC Transparency weekly summary: no longer keyed. Since 2026-12-07 it is read keyless from FINRA's public
//     dataset (outside/finra-ats.ts); its notice and row type are re-exported here for the panels that import them.
import { ensureEnvAliases } from "./env-alias.ts";

export const KEY_SIGNUP = {
  TMDB_API_KEY: "themoviedb.org/settings/api",
  CFBD_API_KEY: "collegefootballdata.com/key",
} as const;

export const TMDB_NOTICE = "This product uses the TMDB API but is not endorsed or certified by TMDB.";
export { FINRA_NOTICE } from "./finra-ats.ts";
export const BUILT_FROM_DOCS = "Built from the provider's documentation; not yet tried live.";

/** A key or credential from the server's environment: trimmed, 8 to 400 characters of letters, digits and - _ . = Null otherwise. Never logged. */
export function readSecret(name: string, env?: Record<string, string | undefined>): string | null {
  try {
    if (!env) {
      if (typeof process === "undefined" || !process.env) return null;
      ensureEnvAliases();
    }
    const raw = (env ?? process.env)[name];
    if (typeof raw !== "string") return null;
    // A key pasted with its "Bearer " prefix is read without it. Base64 keys (CollegeFootballData's) carry "+" and "/":
    // before 2026-12-08 those were refused here and the reader said "switched off" with the key set.
    const v = raw.trim().replace(/^Bearer\s+/i, "");
    return v.length >= 8 && v.length <= 400 && /^[A-Za-z0-9_.=+/-]+$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

const n = (x: unknown): number | null => {
  const v = typeof x === "string" ? Number(x.replace(/,/g, "").trim()) : x;
  return typeof v === "number" && Number.isFinite(v) && !(typeof x === "string" && x.trim() === "") ? v : null;
};
const s = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);

// ---------------------------------------------------------------- 3. TMDB

export const TMDB_API = "https://api.themoviedb.org/3";
/** URL and headers for one list. A v4 read token (long, with dots) goes in a Bearer header; a v3 key goes in the query. */
export function tmdbRequest(list: "now_playing" | "upcoming", key: string): { url: string; headers: Record<string, string> } {
  const bearer = key.length > 60 && key.includes(".");
  const q = new URLSearchParams({ region: "US", language: "en-US", page: "1" });
  if (!bearer) q.set("api_key", key);
  return { url: `${TMDB_API}/movie/${list}?${q.toString()}`, headers: bearer ? { Authorization: `Bearer ${key}` } : {} };
}

export type Film = { id: number; title: string; release: string | null; popularity: number | null; rating: number | null; votes: number | null; url: string };

/** A TMDB movie list. Pure. */
export function parseTmdbList(json: unknown, keep = 10): Film[] {
  const r = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(r)) return [];
  return (r as Array<Record<string, unknown>>)
    .filter((m) => n(m?.id) != null && s(m?.title))
    .map((m) => ({ id: m.id as number, title: m.title as string, release: s(m.release_date), popularity: n(m.popularity), rating: n(m.vote_average), votes: n(m.vote_count), url: `https://www.themoviedb.org/movie/${m.id}` }))
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .slice(0, keep);
}

// ---------------------------------------------------------------- 4. CollegeFootballData

export const CFBD_API = "https://api.collegefootballdata.com";
/** The college season a date belongs to: August onward is that year's season; January to July, the year before. */
export const cfbdSeason = (now: number) => {
  const d = new Date(now);
  return d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
};

export type CfbdWeek = { week: number; seasonType: string; start: string | null; end: string | null };
/** /calendar: the week now running, else the next one, else the last. Pure. */
export function pickCfbdWeek(json: unknown, now: number): CfbdWeek | null {
  if (!Array.isArray(json)) return null;
  const weeks = (json as Array<Record<string, unknown>>)
    .map((w) => ({ week: n(w?.week), seasonType: s(w?.seasonType) ?? s(w?.season_type), start: s(w?.startDate) ?? s(w?.firstGameStart) ?? s(w?.first_game_start), end: s(w?.endDate) ?? s(w?.lastGameStart) ?? s(w?.last_game_start) }))
    .filter((w): w is CfbdWeek => w.week != null && w.seasonType != null)
    .sort((a, b) => String(a.start ?? "").localeCompare(String(b.start ?? "")));
  if (!weeks.length) return null;
  const t = new Date(now).toISOString();
  return weeks.find((w) => w.end != null && w.end.slice(0, 10) >= t.slice(0, 10)) ?? weeks[weeks.length - 1];
}

export type CfbdGame = { start: string | null; home: string; away: string; provider: string | null; spread: string | null; overUnder: number | null; homeMoneyline: number | null; awayMoneyline: number | null };
/** /lines: one line per game, the first provider listed. Pure. */
export function parseCfbdLines(json: unknown, keep = 20): CfbdGame[] {
  if (!Array.isArray(json)) return [];
  const out: CfbdGame[] = [];
  for (const g of json as Array<Record<string, unknown>>) {
    const home = s(g?.homeTeam) ?? s(g?.home_team);
    const away = s(g?.awayTeam) ?? s(g?.away_team);
    if (!home || !away) continue;
    const lines = Array.isArray(g.lines) ? (g.lines as Array<Record<string, unknown>>) : [];
    const l = lines[0] ?? {};
    out.push({
      start: s(g.startDate) ?? s(g.start_date), home, away, provider: s(l.provider), spread: s(l.formattedSpread) ?? s(l.formatted_spread),
      overUnder: n(l.overUnder) ?? n(l.over_under), homeMoneyline: n(l.homeMoneyline) ?? n(l.home_moneyline), awayMoneyline: n(l.awayMoneyline) ?? n(l.away_moneyline),
    });
  }
  return out.sort((a, b) => String(a.start ?? "").localeCompare(String(b.start ?? ""))).slice(0, keep);
}

export type CfbdRank = { rank: number; school: string; points: number | null; firstPlace: number | null };
/** /rankings: the newest week's AP Top 25 (or the first poll listed), top 10. Pure. */
export function parseCfbdRankings(json: unknown): { poll: string; week: number | null; ranks: CfbdRank[] } | null {
  if (!Array.isArray(json) || !json.length) return null;
  const weeks = (json as Array<Record<string, unknown>>).filter((w) => Array.isArray(w?.polls)).sort((a, b) => (n(b.week) ?? 0) - (n(a.week) ?? 0));
  const w = weeks[0];
  if (!w) return null;
  const polls = w.polls as Array<Record<string, unknown>>;
  const p = polls.find((x) => x?.poll === "AP Top 25") ?? polls[0];
  if (!p || !Array.isArray(p.ranks)) return null;
  const ranks = (p.ranks as Array<Record<string, unknown>>)
    .map((r) => ({ rank: n(r?.rank) as number, school: s(r?.school) ?? "", points: n(r?.points), firstPlace: n(r?.firstPlaceVotes) ?? n(r?.first_place_votes) }))
    .filter((r) => r.rank != null && r.school)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 10);
  return ranks.length ? { poll: String(p.poll ?? "Poll"), week: n(w.week), ranks } : null;
}

// ---------------------------------------------------------------- 5. FINRA OTC weekly summary (keyless: outside/finra-ats.ts)

export type { FinraRow } from "./finra-ats.ts";
