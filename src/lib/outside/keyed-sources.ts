// Five free sources that each need a free key or credential the owner creates. Each is SWITCHED OFF until its
// environment variable is set in Vercel; with no key nothing is requested. None of these hosts was contacted while
// building (no key exists here), so every request and answer shape below is from the provider's documentation and is
// marked "built from docs, not yet tried live" on the page until a first read succeeds.
//
//  1. Census Economic Indicators (EITS), api.census.gov/data/timeseries/eits/{program}, key CENSUS_API_KEY
//     (free at api.census.gov/data/key_signup.html). Public domain. Answers a table as an array of arrays whose first
//     row is the header. Read: advance retail sales (marts, 44X72 / SM), housing starts (resconst, STARTS / TOTAL)
//     and new-home sales (ressales, SOLD / TOTAL), seasonally adjusted.
//  2. USDA NASS Quick Stats, quickstats.nass.usda.gov/api/api_GET/, key NASS_API_KEY (free at
//     quickstats.nass.usda.gov/api). National crop condition and progress for corn, soybeans and winter wheat.
//     NASS requires the notice NASS_NOTICE on any page that shows the data.
//  3. TMDB, api.themoviedb.org/3/movie/{now_playing,upcoming}?region=US, key TMDB_API_KEY (free at
//     themoviedb.org/settings/api; the v3 "API Key" or the v4 "API Read Access Token" both work). Non-commercial;
//     TMDB requires the notice TMDB_NOTICE.
//  4. CollegeFootballData, api.collegefootballdata.com/{calendar,lines,rankings}, key CFBD_API_KEY (free at
//     collegefootballdata.com/key, 1,000 calls a month; the site uses about 180). Sent as a Bearer token.
//  5. FINRA OTC Transparency weekly summary, api.finra.org/data/group/otcMarket/name/weeklySummary, credentials
//     FINRA_CLIENT_ID and FINRA_CLIENT_SECRET (free "Public" credential at developer.finra.org). A token is fetched
//     from FINRA's identity service with the client credentials, then the data is asked for. FINRA allows showing
//     the data if FINRA is named, no fee is charged and onward redistribution is forbidden: FINRA_NOTICE.
import { ensureEnvAliases } from "./env-alias.ts";

export const KEY_SIGNUP = {
  CENSUS_API_KEY: "api.census.gov/data/key_signup.html",
  NASS_API_KEY: "quickstats.nass.usda.gov/api",
  TMDB_API_KEY: "themoviedb.org/settings/api",
  CFBD_API_KEY: "collegefootballdata.com/key",
  FINRA: "developer.finra.org",
} as const;

export const NASS_NOTICE = "This product uses the NASS API but is not endorsed or certified by NASS.";
export const TMDB_NOTICE = "This product uses the TMDB API but is not endorsed or certified by TMDB.";
export const FINRA_NOTICE = "Source: FINRA OTC Transparency data. Shown free of charge; FINRA does not allow it to be redistributed onward.";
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
    const v = raw.trim();
    return v.length >= 8 && v.length <= 400 && /^[A-Za-z0-9_.=-]+$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

const n = (x: unknown): number | null => {
  const v = typeof x === "string" ? Number(x.replace(/,/g, "").trim()) : x;
  return typeof v === "number" && Number.isFinite(v) && !(typeof x === "string" && x.trim() === "") ? v : null;
};
const s = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);

// ---------------------------------------------------------------- 1. Census EITS

export type CensusSeries = { id: string; label: string; unit: string; program: string; category: string; dataType: string };
export const CENSUS_SERIES: CensusSeries[] = [
  { id: "retail", label: "Retail and food services sales (advance)", unit: "$ millions a month", program: "marts", category: "44X72", dataType: "SM" },
  { id: "starts", label: "Housing starts", unit: "thousand units a year", program: "resconst", category: "STARTS", dataType: "TOTAL" },
  { id: "newhomes", label: "New single-family homes sold", unit: "thousand homes a year", program: "ressales", category: "SOLD", dataType: "TOTAL" },
];
export const censusUrl = (program: string, fromYear: number, key: string) =>
  `https://api.census.gov/data/timeseries/eits/${program}?get=cell_value,data_type_code,category_code,seasonally_adj,time_slot_id&for=us:*&time=from+${fromYear}&key=${encodeURIComponent(key)}`;

export type CensusPoint = { month: string; value: number };
export type CensusRead = { id: string; label: string; unit: string; latest: CensusPoint | null; prior: CensusPoint | null; yearAgo: CensusPoint | null; change: number | null; yearChange: number | null };

/** One EITS table, filtered to one series (seasonally adjusted), monthly, oldest first. Pure. */
export function parseCensusTable(json: unknown, series: CensusSeries): CensusRead | null {
  if (!Array.isArray(json) || json.length < 2 || !Array.isArray(json[0])) return null;
  const head = (json[0] as unknown[]).map((h) => String(h));
  const i = (k: string) => head.indexOf(k);
  const [iv, idt, ic, isa, it] = [i("cell_value"), i("data_type_code"), i("category_code"), i("seasonally_adj"), i("time")];
  if (iv < 0 || it < 0 || idt < 0 || ic < 0) return null;
  const pts = new Map<string, number>();
  for (const row of json.slice(1)) {
    if (!Array.isArray(row)) continue;
    if (row[idt] !== series.dataType || row[ic] !== series.category) continue;
    if (isa >= 0 && String(row[isa]).toLowerCase() !== "yes") continue;
    const month = String(row[it]);
    const v = n(row[iv]);
    if (!/^\d{4}-\d{2}$/.test(month) || v == null) continue;
    pts.set(month, v);
  }
  const list = [...pts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, value]) => ({ month, value }));
  if (!list.length) return null;
  const latest = list[list.length - 1];
  const prior = list.length > 1 ? list[list.length - 2] : null;
  const [y, m] = latest.month.split("-").map(Number);
  const ya = list.find((p) => p.month === `${y - 1}-${String(m).padStart(2, "0")}`) ?? null;
  return {
    id: series.id, label: series.label, unit: series.unit, latest, prior, yearAgo: ya,
    change: prior && prior.value ? latest.value / prior.value - 1 : null, yearChange: ya && ya.value ? latest.value / ya.value - 1 : null,
  };
}

// ---------------------------------------------------------------- 2. NASS crop progress

export const NASS_CROPS: Array<{ commodity: string; label: string; classDesc?: string }> = [
  { commodity: "CORN", label: "Corn" },
  { commodity: "SOYBEANS", label: "Soybeans" },
  { commodity: "WHEAT", label: "Winter wheat", classDesc: "WINTER" },
];
export const nassUrl = (commodity: string, stat: "CONDITION" | "PROGRESS", year: number, key: string, classDesc?: string) => {
  const p = new URLSearchParams({ key, source_desc: "SURVEY", sector_desc: "CROPS", commodity_desc: commodity, statisticcat_desc: stat, agg_level_desc: "NATIONAL", year: String(year), format: "JSON" });
  if (classDesc) p.set("class_desc", classDesc);
  return `https://quickstats.nass.usda.gov/api/api_GET/?${p.toString()}`;
};

export type CropRead = { crop: string; weekEnding: string | null; goodExcellent: number | null; poorVeryPoor: number | null; progress: Array<{ stage: string; pct: number }>; progressWeek: string | null };

/** The latest week's condition (good + excellent, poor + very poor) and progress stages. Pure. */
export function parseNassCrop(crop: string, condition: unknown, progress: unknown): CropRead | null {
  const rows = (j: unknown) => {
    const d = (j as { data?: unknown } | null)?.data;
    return Array.isArray(d) ? (d as Array<Record<string, unknown>>).filter((r) => typeof r?.week_ending === "string" && n(r?.Value) != null) : [];
  };
  const c = rows(condition);
  const p = rows(progress);
  if (!c.length && !p.length) return null;
  const latest = (list: Array<Record<string, unknown>>) => list.reduce<string | null>((m, r) => (!m || String(r.week_ending) > m ? String(r.week_ending) : m), null);
  const cw = latest(c);
  const cRows = c.filter((r) => r.week_ending === cw);
  const pct = (unit: string) => n(cRows.find((r) => String(r.unit_desc).toUpperCase() === unit)?.Value);
  const sum = (a: number | null, b: number | null) => (a == null || b == null ? null : a + b);
  const pw = latest(p);
  const stages = p.filter((r) => r.week_ending === pw).map((r) => ({ stage: String(r.unit_desc ?? "").replace(/^PCT\s+/i, "").toLowerCase(), pct: n(r.Value) as number })).filter((x) => x.stage);
  return {
    crop, weekEnding: cw, goodExcellent: sum(pct("PCT GOOD"), pct("PCT EXCELLENT")), poorVeryPoor: sum(pct("PCT POOR"), pct("PCT VERY POOR")),
    progress: stages, progressWeek: pw,
  };
}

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

// ---------------------------------------------------------------- 5. FINRA OTC weekly summary

export const FINRA_TOKEN_URL = "https://ews.fip.finra.org/fip/rest/ews/oauth2/access_token?grant_type=client_credentials";
export const FINRA_WEEKLY_URL = "https://api.finra.org/data/group/otcMarket/name/weeklySummary";
export const finraBasic = (id: string, secret: string) => `Basic ${btoa(`${id}:${secret}`)}`;
/** The newest week FINRA has published for Tier 1 (NMS) stocks traded on ATSs (dark pools). */
export const FINRA_LATEST_BODY = JSON.stringify({ limit: 1, sortFields: ["-weekStartDate"], compareFilters: [{ compareType: "EQUAL", fieldName: "summaryTypeCode", fieldValue: "ATS_W_SMBL" }, { compareType: "EQUAL", fieldName: "tierIdentifier", fieldValue: "T1" }] });
export const finraWeekBody = (week: string) => JSON.stringify({
  limit: 25, sortFields: ["-totalWeeklyShareQuantity"],
  compareFilters: [{ compareType: "EQUAL", fieldName: "summaryTypeCode", fieldValue: "ATS_W_SMBL" }, { compareType: "EQUAL", fieldName: "tierIdentifier", fieldValue: "T1" }, { compareType: "EQUAL", fieldName: "weekStartDate", fieldValue: week }],
});

export const parseFinraToken = (json: unknown): string | null => s((json as { access_token?: unknown } | null)?.access_token);
export const parseFinraLatestWeek = (json: unknown): string | null => {
  const r = Array.isArray(json) ? (json[0] as Record<string, unknown> | undefined) : undefined;
  const w = s(r?.weekStartDate);
  return w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? w : null;
};

export type FinraRow = { symbol: string; name: string | null; shares: number; trades: number | null };
/** The week's rows: shares and trades on ATSs per stock, most shares first. Pure. */
export function parseFinraWeek(json: unknown): FinraRow[] {
  if (!Array.isArray(json)) return [];
  return (json as Array<Record<string, unknown>>)
    .map((r) => ({ symbol: s(r?.issueSymbolIdentifier) ?? "", name: s(r?.issueName), shares: n(r?.totalWeeklyShareQuantity) as number, trades: n(r?.totalWeeklyTradeCount) }))
    .filter((r) => r.symbol && r.shares != null)
    .sort((a, b) => b.shares - a.shares)
    .slice(0, 25);
}
