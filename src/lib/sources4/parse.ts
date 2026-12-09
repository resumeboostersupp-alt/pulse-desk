// Sources round 4 (2026-12-08): the pure side of every new reader. No request, no clock, no key value: each function
// builds an address (the key is added by the loader at request time only) or turns an answer into typed rows.
// Answer shapes: Gold-API, GISTEMP, the Climate Pulse file, the NBP bulletin and the three funding-history endpoints
// were each confirmed with one request while the terms were read (research/sources4-verdicts.md); every keyed API is
// "built from the provider's documentation, not yet tried live" (no keyed host was asked from the builder's machine).
import { normCdf } from "../harness.ts";
import { proportional } from "../bet-models/devig.ts";

const num = (x: unknown): number | null => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const str = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);
const arr = (x: unknown): Array<Record<string, unknown>> => (Array.isArray(x) ? (x.filter((r) => r && typeof r === "object") as Array<Record<string, unknown>>) : []);
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// ================================================================== BALLDONTLIE
export const BDL_HOST = "api.balldontlie.io";
export type BdlLeague = "nba" | "nfl";
const bdlPrefix = (l: BdlLeague) => (l === "nba" ? "/v1" : "/nfl/v1");
/** Its key travels as the bare Authorization header (no "Bearer"). */
export const bdlHeaders = (key: string) => ({ Authorization: key });
export const bdlGamesUrl = (league: BdlLeague, days: readonly string[]) => `https://${BDL_HOST}${bdlPrefix(league)}/games?per_page=100&${days.map((d) => `dates[]=${d}`).join("&")}`;
/** NBA: yesterday to tomorrow. NFL: the 8 days from 2 days back (a week's games). */
export const bdlDays = (league: BdlLeague, now: number) => Array.from({ length: league === "nba" ? 3 : 8 }, (_, i) => isoDay(now + (i - (league === "nba" ? 1 : 2)) * DAY));

export type BdlGame = { league: BdlLeague; id: number; date: string; start: string | null; status: string; final: boolean; period: number | null; clock: string | null; home: string; away: string; homeScore: number | null; awayScore: number | null; postseason: boolean; week: number | null };
export function parseBdlGames(json: unknown, league: BdlLeague): BdlGame[] {
  const out: BdlGame[] = [];
  for (const g of arr((json as { data?: unknown } | null)?.data)) {
    const id = num(g.id);
    const team = (t: unknown) => str((t as { abbreviation?: unknown } | null)?.abbreviation) ?? str((t as { name?: unknown } | null)?.name);
    const home = team(g.home_team);
    const away = team(g.visitor_team);
    const date = str(g.date)?.slice(0, 10) ?? null;
    if (id == null || !home || !away || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const status = str(g.status) ?? "";
    const hs = num(g.home_team_score);
    const as = num(g.visitor_team_score);
    const final = /^final/i.test(status);
    // A game not yet started carries 0-0: that is "no score", never a score of zero.
    const started = final || (num(g.period) ?? 0) > 0;
    out.push({ league, id, date, start: str(g.datetime) ?? (/T\d\d:/.test(String(g.date)) ? String(g.date) : null), status, final, period: num(g.period), clock: str(g.time), home, away, homeScore: started ? hs : null, awayScore: started ? as : null, postseason: g.postseason === true, week: num(g.week) });
  }
  return out.sort((a, b) => (a.start ?? a.date).localeCompare(b.start ?? b.date) || a.id - b.id);
}

/** The paid endpoints, cheapest tier first per league: the tier check stops a league's ladder at the first one not returned. */
export type BdlRung = { id: string; league: BdlLeague; what: string; tier: "ALL-STAR" | "GOAT"; path: (now: number) => string };
const season = (now: number, startMonth: number) => (new Date(now).getUTCMonth() >= startMonth ? new Date(now).getUTCFullYear() : new Date(now).getUTCFullYear() - 1);
export const BDL_LADDER: readonly BdlRung[] = [
  { id: "nba-injuries", league: "nba", what: "NBA player injuries", tier: "ALL-STAR", path: () => "/v1/player_injuries?per_page=1" },
  { id: "nba-standings", league: "nba", what: "NBA standings", tier: "GOAT", path: (now) => `/v1/standings?season=${season(now, 9)}` },
  { id: "nba-box", league: "nba", what: "NBA box scores", tier: "GOAT", path: (now) => `/v1/box_scores?date=${isoDay(now - DAY)}` },
  { id: "nba-odds", league: "nba", what: "NBA betting odds", tier: "GOAT", path: (now) => `/v2/odds?dates[]=${isoDay(now)}&per_page=1` },
  { id: "nfl-injuries", league: "nfl", what: "NFL player injuries", tier: "ALL-STAR", path: () => "/nfl/v1/player_injuries?per_page=1" },
  { id: "nfl-stats", league: "nfl", what: "NFL player game stats (box scores)", tier: "ALL-STAR", path: (now) => `/nfl/v1/stats?seasons[]=${season(now, 8)}&per_page=1` },
  { id: "nfl-standings", league: "nfl", what: "NFL standings", tier: "ALL-STAR", path: (now) => `/nfl/v1/standings?season=${season(now, 8)}` },
];
export type BdlTier = { asked: Record<string, { at: string; returned: boolean }>; done: boolean };
/** The next rungs to ask (at most `n`): per league, the first not yet asked, and none after one that was not returned. Pure. */
export function bdlNextRungs(state: BdlTier | null, n = 2): BdlRung[] {
  const out: BdlRung[] = [];
  for (const league of ["nba", "nfl"] as const) {
    for (const r of BDL_LADDER.filter((x) => x.league === league)) {
      const got = state?.asked[r.id];
      if (!got) {
        out.push(r);
        break;
      }
      if (!got.returned) break;
    }
  }
  return out.slice(0, n);
}
/** Plain words for health: what the key's tier returned. */
export function bdlTierLine(state: BdlTier | null): string {
  if (!state || !Object.keys(state.asked).length) return "tier not checked yet: games (free tier) only until it is";
  const yes = BDL_LADDER.filter((r) => state.asked[r.id]?.returned).map((r) => r.what);
  const no = BDL_LADDER.filter((r) => state.asked[r.id] && !state.asked[r.id].returned).map((r) => `${r.what} (${r.tier})`);
  return `returned: games${yes.length ? `, ${yes.join(", ")}` : ""}${no.length ? `; not returned to this key: ${no.join(", ")}` : ""}`;
}

// ================================================================== CollegeFootballData, fuller use
export const CFBD_HOST = "api.collegefootballdata.com";
export const cfbdRatingsUrl = (kind: "sp" | "elo" | "fpi", year: number) => `https://${CFBD_HOST}/ratings/${kind}?year=${year}`;
export const cfbdLinesUrl = (year: number, week: number, seasonType: string) => `https://${CFBD_HOST}/lines?year=${year}&week=${week}&seasonType=${encodeURIComponent(seasonType)}`;
export const cfbdWpUrl = (year: number, week: number, seasonType: string) => `https://${CFBD_HOST}/metrics/wp/pregame?year=${year}&week=${week}&seasonType=${encodeURIComponent(seasonType)}`;

export type CfbdRating = { team: string; value: number };
export function parseCfbdRatings(json: unknown, kind: "sp" | "elo" | "fpi"): CfbdRating[] {
  const field = kind === "sp" ? "rating" : kind;
  return arr(json).map((r) => ({ team: str(r.team) ?? "", value: num(r[field]) })).filter((r): r is CfbdRating => r.team !== "" && r.team !== "nationalAverages" && r.value != null);
}

export type CfbdBook = { provider: string; spread: number | null; spreadOpen: number | null; total: number | null; homeMl: number | null; awayMl: number | null };
export type CfbdLineGame = { id: number | null; start: string | null; home: string; away: string; books: CfbdBook[] };
export function parseCfbdAllLines(json: unknown): CfbdLineGame[] {
  const out: CfbdLineGame[] = [];
  for (const g of arr(json)) {
    const home = str(g.homeTeam) ?? str(g.home_team);
    const away = str(g.awayTeam) ?? str(g.away_team);
    if (!home || !away) continue;
    const books = arr(g.lines).map((l): CfbdBook => ({ provider: str(l.provider) ?? "?", spread: num(l.spread), spreadOpen: num(l.spreadOpen) ?? num(l.spread_open), total: num(l.overUnder) ?? num(l.over_under), homeMl: num(l.homeMoneyline) ?? num(l.home_moneyline), awayMl: num(l.awayMoneyline) ?? num(l.away_moneyline) }));
    out.push({ id: num(g.id), start: str(g.startDate) ?? str(g.start_date), home, away, books });
  }
  return out;
}
export function parseCfbdWp(json: unknown): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of arr(json)) {
    const home = str(r.homeTeam);
    const away = str(r.awayTeam);
    const p = num(r.homeWinProbability) ?? num(r.homeWinProb);
    if (home && away && p != null && p >= 0 && p <= 1) out.set(`${away}@${home}`, p);
  }
  return out;
}

/** American odds to decimal. Null for the impossible values (0, or between -100 and 100). */
export const americanToDecimal = (ml: number | null): number | null => (ml == null || !Number.isFinite(ml) || Math.abs(ml) < 100 ? null : ml > 0 ? 1 + ml / 100 : 1 + 100 / -ml);
const medianOf = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Fixed before any outcome was read (register entry s4-cfb-reference): the spread-to-chance spread of results, and Elo's home edge. */
export const CFB_MARGIN_SD = 16;
export const CFB_ELO_HOME = 55;

export type CfbRef = {
  home: string; away: string; start: string | null; books: number;
  /** Median over books of the home chance from each book's two moneylines with the margin taken out in proportion. */
  pMoneyline: number | null;
  /** Home chance from the median spread: Normal(−spread, CFB_MARGIN_SD). */
  pSpread: number | null; spread: number | null; spreadOpen: number | null;
  pElo: number | null;
  /** The provider's own pregame win chance. */
  pModel: number | null;
  /** The reference: the moneyline figure when two or more books quote one, else the spread figure, else null. Never the ratings alone. */
  pRef: number | null; refFrom: "moneylines" | "spread" | null;
  /** Line shopping: the longest price on each side and who quotes it. */
  bestHome: { provider: string; ml: number } | null; bestAway: { provider: string; ml: number } | null;
};
export function cfbReference(games: readonly CfbdLineGame[], elo: ReadonlyMap<string, number>, wp: ReadonlyMap<string, number>): CfbRef[] {
  return games.map((g): CfbRef => {
    const fair: number[] = [];
    let bestHome: CfbRef["bestHome"] = null;
    let bestAway: CfbRef["bestAway"] = null;
    for (const b of g.books) {
      const dh = americanToDecimal(b.homeMl);
      const da = americanToDecimal(b.awayMl);
      if (dh != null && da != null) {
        const p = proportional([dh, da]);
        if (p) fair.push(p[0]);
      }
      if (dh != null && (!bestHome || dh > (americanToDecimal(bestHome.ml) as number))) bestHome = { provider: b.provider, ml: b.homeMl as number };
      if (da != null && (!bestAway || da > (americanToDecimal(bestAway.ml) as number))) bestAway = { provider: b.provider, ml: b.awayMl as number };
    }
    const spread = medianOf(g.books.map((b) => b.spread).filter((v): v is number => v != null));
    const spreadOpen = medianOf(g.books.map((b) => b.spreadOpen).filter((v): v is number => v != null));
    const pMoneyline = fair.length >= 2 ? medianOf(fair) : null;
    const pSpread = spread != null ? normCdf(-spread / CFB_MARGIN_SD) : null;
    const eh = elo.get(g.home);
    const ea = elo.get(g.away);
    const pElo = eh != null && ea != null ? 1 / (1 + 10 ** (-(eh - ea + CFB_ELO_HOME) / 400)) : null;
    const pRef = pMoneyline ?? pSpread;
    return { home: g.home, away: g.away, start: g.start, books: g.books.length, pMoneyline, pSpread, spread, spreadOpen, pElo, pModel: wp.get(`${g.away}@${g.home}`) ?? null, pRef, refFrom: pMoneyline != null ? "moneylines" : pSpread != null ? "spread" : null, bestHome, bestAway };
  });
}

// ================================================================== station forecasts and observations
export type S4Station = { id: string; lat: number; lon: number; tz: string };
/** Hours behind UTC in standard time: the climate day (and the settlement day) runs on standard time all year. */
export const STD_OFFSET: Readonly<Record<string, number>> = { "America/New_York": 5, "America/Chicago": 6, "America/Denver": 7, "America/Los_Angeles": 8 };
/** Standard-time calendar day of a moment at a station. */
export const stdDay = (ms: number, tz: string) => isoDay(ms - (STD_OFFSET[tz] ?? 5) * HOUR);
export type DayForecast = { station: string; date: string; highF: number | null; lowF: number | null };
const okF = (v: number | null) => (v != null && v > -90 && v < 140 ? Math.round(v * 10) / 10 : null);

export const SYNOPTIC_HOST = "api.synopticdata.com";
/** 26 hours of air temperature, °F, for every station in one request. The token is added by the loader. */
export const synopticUrl = (stations: readonly string[]) => `https://${SYNOPTIC_HOST}/v2/stations/timeseries?stid=${stations.join(",")}&vars=air_temp&units=english&recent=1560&obtimezone=UTC`;
export type ObsDay = { station: string; date: string; maxF: number; maxAt: string; minF: number; minAt: string; reports: number; lastAt: string; lastF: number; medianGapMin: number | null };
/** Per station: the running high and low of the standard-time day holding `now`. Missing readings stay out. Pure. */
export function parseSynoptic(json: unknown, stations: readonly S4Station[], now: number): { rows: ObsDay[]; error: string | null } {
  const sum = (json as { SUMMARY?: { RESPONSE_CODE?: unknown; RESPONSE_MESSAGE?: unknown } } | null)?.SUMMARY;
  const code = num(sum?.RESPONSE_CODE);
  if (code != null && code !== 1) return { rows: [], error: code === 2 ? "no observations returned" : code === 200 ? "the token was not accepted" : `answer code ${code}` };
  const rows: ObsDay[] = [];
  for (const s of arr((json as { STATION?: unknown } | null)?.STATION)) {
    const st = stations.find((x) => x.id === str(s.STID));
    const o = s.OBSERVATIONS as { date_time?: unknown; air_temp_set_1?: unknown } | undefined;
    if (!st || !Array.isArray(o?.date_time) || !Array.isArray(o?.air_temp_set_1)) continue;
    const today = stdDay(now, st.tz);
    const pts: Array<[number, number]> = [];
    (o.date_time as unknown[]).forEach((t, i) => {
      const ms = typeof t === "string" ? Date.parse(t) : NaN;
      const f = okF(num((o.air_temp_set_1 as unknown[])[i]));
      if (Number.isFinite(ms) && ms <= now + 10 * 60_000 && f != null && stdDay(ms, st.tz) === today) pts.push([ms, f]);
    });
    if (!pts.length) continue;
    pts.sort((a, b) => a[0] - b[0]);
    let hi = pts[0];
    let lo = pts[0];
    for (const p of pts) {
      if (p[1] > hi[1]) hi = p;
      if (p[1] < lo[1]) lo = p;
    }
    const gaps = pts.slice(1).map((p, i) => (p[0] - pts[i][0]) / 60_000);
    const last = pts[pts.length - 1];
    rows.push({ station: st.id, date: today, maxF: hi[1], maxAt: new Date(hi[0]).toISOString(), minF: lo[1], minAt: new Date(lo[0]).toISOString(), reports: pts.length, lastAt: new Date(last[0]).toISOString(), lastF: last[1], medianGapMin: medianOf(gaps) });
  }
  return { rows, error: null };
}

export const OWM_HOST = "api.openweathermap.org";
export const owmUrl = (s: S4Station) => `https://${OWM_HOST}/data/2.5/forecast?lat=${s.lat}&lon=${s.lon}&units=imperial`;
/** 3-hour steps to daily high and low per standard-time day; a day with fewer than 6 of its 8 steps is left out. */
export function parseOwm(json: unknown, s: S4Station): DayForecast[] {
  const by = new Map<string, { hi: number; lo: number; n: number }>();
  for (const r of arr((json as { list?: unknown } | null)?.list)) {
    const t = num(r.dt);
    const m = r.main as { temp?: unknown; temp_max?: unknown; temp_min?: unknown } | undefined;
    const hi = okF(num(m?.temp_max) ?? num(m?.temp));
    const lo = okF(num(m?.temp_min) ?? num(m?.temp));
    if (t == null || hi == null || lo == null) continue;
    const d = stdDay(t * 1000, s.tz);
    const cur = by.get(d);
    by.set(d, cur ? { hi: Math.max(cur.hi, hi), lo: Math.min(cur.lo, lo), n: cur.n + 1 } : { hi, lo, n: 1 });
  }
  return [...by.entries()].filter(([, v]) => v.n >= 6).map(([date, v]) => ({ station: s.id, date, highF: v.hi, lowF: v.lo })).sort((a, b) => a.date.localeCompare(b.date));
}
export const WEATHERAPI_HOST = "api.weatherapi.com";
export const weatherApiUrl = (s: S4Station) => `https://${WEATHERAPI_HOST}/v1/forecast.json?q=${s.lat},${s.lon}&days=3&aqi=no&alerts=no`;
export function parseWeatherApi(json: unknown, s: S4Station): DayForecast[] {
  return arr((json as { forecast?: { forecastday?: unknown } } | null)?.forecast?.forecastday)
    .map((d) => ({ station: s.id, date: str(d.date) ?? "", highF: okF(num((d.day as { maxtemp_f?: unknown } | undefined)?.maxtemp_f)), lowF: okF(num((d.day as { mintemp_f?: unknown } | undefined)?.mintemp_f)) }))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && (d.highF != null || d.lowF != null));
}
export const VC_HOST = "weather.visualcrossing.com";
export const vcUrl = (s: S4Station) => `https://${VC_HOST}/VisualCrossingWebServices/rest/services/timeline/${s.lat},${s.lon}/next3days?unitGroup=us&include=days&elements=datetime,tempmax,tempmin&contentType=json`;
export function parseVc(json: unknown, s: S4Station): DayForecast[] {
  return arr((json as { days?: unknown } | null)?.days)
    .map((d) => ({ station: s.id, date: str(d.datetime) ?? "", highF: okF(num(d.tempmax)), lowF: okF(num(d.tempmin)) }))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && (d.highF != null || d.lowF != null));
}

// ================================================================== NBM probabilistic bulletin (NBP)
export const NBP_CYCLES = [1, 7, 13, 19];
export const NBP_HEADER = /^ ?(\S+)\s+NBM\s+NBP GUIDANCE\s+(\d{1,2})\/(\d{2})\/(\d{4})\s+(\d{2})00 UTC/;
export const nbpListUrl = (bucket: string, day: string, hour: string) => `${bucket}/?list-type=2&prefix=${encodeURIComponent(`blend.${day}/${hour}/text/blend_nbptx`)}`;
export function parseNbpList(xml: string): { key: string; size: number } | null {
  const m = /<Key>(blend\.\d{8}\/\d{2}\/text\/blend_nbptx\.t\d{2}z)<\/Key>[\s\S]*?<Size>(\d+)<\/Size>/.exec(xml ?? "");
  return m && Number(m[2]) > 100_000 ? { key: m[1], size: Number(m[2]) } : null;
}
/** The newest NBP cycles to try (01, 07, 13, 19 UTC), newest first, starting 90 minutes back. Pure. */
export function nbpCycles(now: number, n = 3): Array<{ day: string; hour: string }> {
  const out: Array<{ day: string; hour: string }> = [];
  for (let t = Math.floor((now - 90 * 60_000) / HOUR) * HOUR; out.length < n; t -= HOUR) {
    const d = new Date(t);
    if (NBP_CYCLES.includes(d.getUTCHours())) out.push({ day: d.toISOString().slice(0, 10).replace(/-/g, ""), hour: String(d.getUTCHours()).padStart(2, "0") });
  }
  return out;
}
export function nbpHeadersIn(chunk: string): Array<{ id: string; at: number }> {
  const out: Array<{ id: string; at: number }> = [];
  let pos = 0;
  for (const line of chunk.split("\n")) {
    const m = NBP_HEADER.exec(line);
    // A header cut off at the chunk's start is not trusted.
    if (m && (pos > 0 || line.startsWith(" "))) out.push({ id: m[1], at: pos });
    pos += line.length + 1;
  }
  return out;
}
export type NbpTemp = { kind: "high" | "low"; date: string; p10: number | null; p50: number | null; p90: number | null; mean: number | null; sd: number | null; validAt: string };
export type NbpStation = { id: string; cycle: string; temps: NbpTemp[] };
/** One station's block: the 10th, 50th and 90th percentile, mean and spread of the daily high (00 UTC column) and low (12 UTC). Pure. */
export function parseNbpBlock(block: string, id: string): NbpStation | null {
  const lines = block.split("\n");
  const h = lines.findIndex((l) => NBP_HEADER.exec(l)?.[1] === id);
  if (h < 0) return null;
  const m = NBP_HEADER.exec(lines[h])!;
  const cycleMs = Date.UTC(Number(m[4]), Number(m[2]) - 1, Number(m[3]), Number(m[5]));
  const body: string[] = [];
  for (let i = h + 1; i < lines.length && !NBP_HEADER.test(lines[i]); i++) body.push(lines[i]);
  const row = (label: string) => body.find((l) => new RegExp(`^ ?${label}\\b`).test(l));
  const fhr = row("FHR");
  if (!fhr || !row("TXNP5")) return null;
  const cols: Array<{ end: number; hour: number }> = [];
  const re = /\d+/g;
  let t: RegExpExecArray | null;
  const start = fhr.indexOf("FHR") + 3;
  re.lastIndex = start;
  while ((t = re.exec(fhr))) cols.push({ end: t.index + t[0].length, hour: Number(t[0]) });
  const cell = (line: string | undefined, end: number) => {
    const s = line?.slice(Math.max(0, end - 3), end).trim() ?? "";
    if (!/^-?\d+$/.test(s)) return null;
    const v = Number(s);
    return v >= -80 && v <= 140 ? v : null;
  };
  const [p1, p5, p9, mn, sdRow] = ["TXNP1", "TXNP5", "TXNP9", "TXNMN", "TXNSD"].map(row);
  const temps: NbpTemp[] = [];
  for (const c of cols) {
    const valid = cycleMs + c.hour * HOUR;
    const vh = new Date(valid).getUTCHours();
    if (vh !== 0 && vh !== 12) continue;
    const p50 = cell(p5, c.end);
    if (p50 == null) continue;
    const p10 = cell(p1, c.end);
    const p90 = cell(p9, c.end);
    // Percentiles out of order mean the columns were misread: the row is dropped, never repaired.
    if ((p10 != null && p10 > p50) || (p90 != null && p90 < p50)) continue;
    const sd = cell(sdRow, c.end);
    temps.push({ kind: vh === 0 ? "high" : "low", date: isoDay(vh === 0 ? valid - HOUR : valid), p10, p50, p90, mean: cell(mn, c.end), sd: sd != null && sd >= 0 ? sd : null, validAt: new Date(valid).toISOString() });
  }
  return temps.length ? { id, cycle: new Date(cycleMs).toISOString(), temps } : null;
}

// ================================================================== Gold-API
export const GOLD_HOST = "api.gold-api.com";
export const GOLD_METALS = [{ symbol: "XAU", name: "Gold", lo: 200, hi: 20_000 }, { symbol: "XAG", name: "Silver", lo: 2, hi: 500 }, { symbol: "XPT", name: "Platinum", lo: 100, hi: 10_000 }, { symbol: "XPD", name: "Palladium", lo: 100, hi: 15_000 }] as const;
export const goldUrl = (symbol: string) => `https://${GOLD_HOST}/price/${symbol}`;
export type SpotMetal = { symbol: string; name: string; usd: number; at: string };
/** One metal's answer. A price outside the metal's plausible band, in another currency, or stamped in the future is refused. */
export function parseGold(json: unknown, symbol: string, now: number): SpotMetal | null {
  const j = json as Record<string, unknown> | null;
  const meta = GOLD_METALS.find((m) => m.symbol === symbol);
  const price = num(j?.price);
  const at = typeof j?.updatedAt === "string" ? Date.parse(j.updatedAt) : NaN;
  if (!meta || str(j?.symbol) !== symbol || price == null || price < meta.lo || price > meta.hi) return null;
  if (j?.currency != null && j.currency !== "USD") return null;
  if (!Number.isFinite(at) || at > now + 5 * 60_000) return null;
  return { symbol, name: meta.name, usd: price, at: new Date(at).toISOString() };
}

// ================================================================== EIA weekly retail gasoline and diesel
export const EIA_RETAIL = [{ series: "EMM_EPMR_PTE_NUS_DPG", id: "eia:gasoline-regular-us:retail-1w", name: "US regular gasoline, all formulations" }, { series: "EMD_EPD2D_PTE_NUS_DPG", id: "eia:diesel-us:retail-1w", name: "US No. 2 diesel" }] as const;
export const eiaRetailUrl = (length = 60) => `https://api.eia.gov/v2/petroleum/pri/gnd/data/?frequency=weekly&data[0]=value&${EIA_RETAIL.map((s) => `facets[series][]=${s.series}`).join("&")}&sort[0][column]=period&sort[0][direction]=desc&length=${length}`;
export type RetailWeek = { series: string; seriesId: string; week: string; usdPerGallon: number; releasedAt: string };
/** EIA posts Monday's survey that evening (about 17:00 Eastern; a day later after a Monday holiday): 23:00 UTC on the survey day is taken. */
export const eiaReleasedAt = (week: string) => `${week}T23:00:00.000Z`;
export function parseEiaRetail(json: unknown): RetailWeek[] {
  const out: RetailWeek[] = [];
  for (const r of arr((json as { response?: { data?: unknown } } | null)?.response?.data)) {
    const meta = EIA_RETAIL.find((s) => s.series === str(r.series));
    const week = str(r.period);
    const v = num(r.value);
    // A gap is never a zero: a row with no value, or one outside $0.50 to $15, is left out.
    if (!meta || !week || !/^\d{4}-\d{2}-\d{2}$/.test(week) || v == null || v < 0.5 || v > 15) continue;
    out.push({ series: meta.series, seriesId: meta.id, week, usdPerGallon: v, releasedAt: eiaReleasedAt(week) });
  }
  return out.sort((a, b) => a.week.localeCompare(b.week) || a.series.localeCompare(b.series));
}

// ================================================================== global temperature
export const GISTEMP_URL = "https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv";
export type MonthValue = { month: string; value: number };
/** NASA's table: a title line, "Year,Jan,...,Dec,...", then one row a year; "***" is a month not yet published. °C against 1951-1980. */
export function parseGistemp(csv: string): MonthValue[] {
  const lines = String(csv ?? "").split(/\r?\n/);
  const h = lines.findIndex((l) => /^Year,Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec/.test(l));
  if (h < 0) return [];
  const out: MonthValue[] = [];
  for (const l of lines.slice(h + 1)) {
    const c = l.split(",");
    if (!/^\d{4}$/.test(c[0] ?? "")) continue;
    for (let m = 1; m <= 12; m++) {
      const raw = (c[m] ?? "").trim();
      if (!/^-?\d*\.?\d+$/.test(raw)) continue;
      const v = Number(raw);
      if (Math.abs(v) < 5) out.push({ month: `${c[0]}-${String(m).padStart(2, "0")}-01`, value: v });
    }
  }
  return out;
}
export const ERA5_URL = "https://sites.ecmwf.int/data/climatepulse/data/series/era5_daily_series_2t_global.csv";
export type Era5Day = { date: string; t: number; anomaly: number; final: boolean };
/** Climate Pulse's daily file: "#" comment lines, "date,2t,clim_91-20,ano_91-20,status". °C. */
export function parseEra5(csv: string): Era5Day[] {
  const out: Era5Day[] = [];
  let cols: string[] | null = null;
  for (const l of String(csv ?? "").split(/\r?\n/)) {
    if (!l || l.startsWith("#")) continue;
    const c = l.split(",");
    if (!cols) {
      cols = c.map((x) => x.trim());
      if (cols[0] !== "date" || !cols.includes("2t") || !cols.includes("ano_91-20")) return [];
      continue;
    }
    const t = num(c[cols.indexOf("2t")]);
    const a = num(c[cols.indexOf("ano_91-20")]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c[0]) || t == null || a == null || t < 5 || t > 25 || Math.abs(a) > 5) continue;
    out.push({ date: c[0], t, anomaly: a, final: (c[cols.indexOf("status")] ?? "").trim().toUpperCase() === "FINAL" });
  }
  return out;
}

// ================================================================== funding history (backfill)
export type FundingVenue = "deribit" | "hyperliquid" | "kraken";
export const FUNDING_BOOKS: ReadonlyArray<{ venue: FundingVenue; coin: "BTC" | "ETH"; symbol: string; seriesId: string; host: string; start: string; unit: string }> = [
  { venue: "deribit", coin: "BTC", symbol: "BTC-PERPETUAL", seriesId: "deribit:BTC-PERPETUAL:funding-8h-1d", host: "www.deribit.com", start: "2019-05-01", unit: "8-hour funding rate (fraction)" },
  { venue: "deribit", coin: "ETH", symbol: "ETH-PERPETUAL", seriesId: "deribit:ETH-PERPETUAL:funding-8h-1d", host: "www.deribit.com", start: "2019-05-01", unit: "8-hour funding rate (fraction)" },
  { venue: "hyperliquid", coin: "BTC", symbol: "BTC", seriesId: "hyperliquid:BTC:funding-1h-1d", host: "api.hyperliquid.xyz", start: "2023-05-15", unit: "1-hour funding rate (fraction)" },
  { venue: "hyperliquid", coin: "ETH", symbol: "ETH", seriesId: "hyperliquid:ETH:funding-1h-1d", host: "api.hyperliquid.xyz", start: "2023-05-15", unit: "1-hour funding rate (fraction)" },
  { venue: "kraken", coin: "BTC", symbol: "PF_XBTUSD", seriesId: "kraken:PF_XBTUSD:funding-1h-1d", host: "futures.kraken.com", start: "2022-01-01", unit: "1-hour relative funding rate (fraction)" },
  { venue: "kraken", coin: "ETH", symbol: "PF_ETHUSD", seriesId: "kraken:PF_ETHUSD:funding-1h-1d", host: "futures.kraken.com", start: "2022-01-01", unit: "1-hour relative funding rate (fraction)" },
];
export const deribitFundingUrl = (symbol: string, from: number, to: number) => `https://www.deribit.com/api/v2/public/get_funding_rate_history?instrument_name=${symbol}&start_timestamp=${from}&end_timestamp=${to}`;
export const HL_INFO = "https://api.hyperliquid.xyz/info";
export const hlFundingBody = (coin: string, from: number, to: number) => JSON.stringify({ type: "fundingHistory", coin, startTime: from, endTime: to });
export const krakenFundingUrl = (symbol: string) => `https://futures.kraken.com/derivatives/api/v3/historical-funding-rates?symbol=${symbol}`;
/** Each venue's answer to [time ms, hourly rate] rows. Pure. */
export function parseFunding(venue: FundingVenue, json: unknown): Array<[number, number]> {
  const rows: Array<[number, number]> = [];
  const push = (t: number | null, v: number | null) => {
    // An hourly funding rate beyond 5% is not a rate: the row is left out.
    if (t != null && v != null && Number.isFinite(t) && Math.abs(v) < 0.05) rows.push([t, v]);
  };
  if (venue === "deribit") for (const r of arr((json as { result?: unknown } | null)?.result)) push(num(r.timestamp), num(r.interest_8h));
  else if (venue === "hyperliquid") for (const r of arr(json)) push(num(r.time), num(r.fundingRate));
  else for (const r of arr((json as { rates?: unknown } | null)?.rates)) push(typeof r.timestamp === "string" ? Date.parse(r.timestamp) : null, num(r.relativeFundingRate));
  return rows.sort((a, b) => a[0] - b[0]);
}
/** Daily means of hourly rows, whole UTC days only (at least `min` of the day's 24 hours), never today. Pure. */
export function wholeDayMeans(rows: ReadonlyArray<readonly [number, number]>, now: number, min = 22): Array<[string, number]> {
  const by = new Map<string, { s: number; n: number }>();
  for (const [t, v] of rows) {
    const d = isoDay(t);
    const o = by.get(d) ?? { s: 0, n: 0 };
    o.s += v;
    o.n++;
    by.set(d, o);
  }
  const today = isoDay(now);
  return [...by.entries()].filter(([d, o]) => d < today && o.n >= min).sort().map(([d, o]) => [d, o.s / o.n]);
}
/** The next window to ask going back in time: [from, to] in ms, or null when the book's start is reached. Pure. */
export function nextBackfillWindow(start: string, doneBack: string | null, now: number, spanDays: number): { from: number; to: number } | null {
  const to = doneBack ? Date.parse(`${doneBack}T00:00:00Z`) : Date.parse(`${isoDay(now)}T00:00:00Z`);
  const floor = Date.parse(`${start}T00:00:00Z`);
  if (to <= floor) return null;
  return { from: Math.max(floor, to - spanDays * DAY), to };
}

// ================================================================== Marketstack (100 requests a month)
export const MARKETSTACK_HOST = "api.marketstack.com";
export const MS_PER_CALL = 100;
export const MS_CALLS_PER_DAY = 2;
/** Foreign listings shown on the world-exchanges tab that no other allowed source covers end of day (Marketstack's "SYMBOL.MIC" form). */
export const MS_SYMBOLS: readonly string[] = [
  "SHEL.XLON", "AZN.XLON", "HSBA.XLON", "ULVR.XLON", "BP.XLON", "RIO.XLON", "GSK.XLON", "DGE.XLON", "REL.XLON", "BATS.XLON",
  "SAP.XETRA", "SIE.XETRA", "ALV.XETRA", "DTE.XETRA", "MBG.XETRA", "BMW.XETRA", "BAS.XETRA", "VOW3.XETRA", "IFX.XETRA", "RHM.XETRA",
  "MC.XPAR", "OR.XPAR", "TTE.XPAR", "SAN.XPAR", "AIR.XPAR", "SU.XPAR", "BNP.XPAR", "ASML.XAMS", "INGA.XAMS", "NESN.XSWX",
  "NOVN.XSWX", "ROG.XSWX", "7203.XTKS", "6758.XTKS", "9984.XTKS", "8306.XTKS", "6861.XTKS", "0700.XHKG", "9988.XHKG", "0005.XHKG",
  "1299.XHKG", "005930.XKRX", "000660.XKRX", "2330.XTAI", "RELIANCE.XNSE", "TCS.XNSE", "INFY.XNSE", "HDFCBANK.XNSE", "BHP.XASX", "CBA.XASX",
  "CSL.XASX", "RY.XTSE", "TD.XTSE", "SHOP.XTSE", "ENB.XTSE", "NOVO-B.XCSE", "EQNR.XOSL", "VOLV-B.XSTO", "ITX.XMAD", "ENEL.XMIL",
];
export const marketstackEodUrl = (symbols: readonly string[]) => `https://${MARKETSTACK_HOST}/v2/eod/latest?symbols=${symbols.map(encodeURIComponent).join(",")}&limit=1000`;
export type EodRow = { symbol: string; exchange: string | null; date: string; close: number; volume: number | null };
export function parseMarketstackEod(json: unknown): EodRow[] {
  const out: EodRow[] = [];
  for (const r of arr((json as { data?: unknown } | null)?.data)) {
    const symbol = str(r.symbol);
    const date = str(r.date)?.slice(0, 10);
    const close = num(r.close);
    if (!symbol || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || close == null || !(close > 0)) continue;
    out.push({ symbol, exchange: str(r.exchange), date, close, volume: num(r.volume) });
  }
  return out;
}
/** The symbols one call asks: slices of MS_PER_CALL in turn, so every symbol comes round before any repeats. Pure. */
export function marketstackBatch(symbols: readonly string[], callIndex: number, perCall = MS_PER_CALL): string[] {
  const batches = Math.max(1, Math.ceil(symbols.length / perCall));
  const i = ((callIndex % batches) + batches) % batches;
  return symbols.slice(i * perCall, (i + 1) * perCall);
}
/** The arithmetic shown on health: what 100 requests a month can keep fresh. Pure. */
export function marketstackBudget(symbols = MS_SYMBOLS.length, cap = 80, perCall = MS_PER_CALL, perDay = MS_CALLS_PER_DAY): string {
  const callsPerRound = Math.max(1, Math.ceil(symbols / perCall));
  const daily = Math.min(perDay, callsPerRound);
  const monthly = daily * 31;
  return `Free plan: 100 requests a month; the site stops at ${cap}. ${symbols} listings at up to ${perCall} a request is ${callsPerRound} request${callsPerRound === 1 ? "" : "s"} a round; at ${daily} a day that is about ${monthly} a month, every listing refreshed each trading day. At ${perDay} requests a day (${perDay * 31} a month, inside ${cap}) the plan can keep at most ${perDay * perCall} listings fresh daily, or ${cap * perCall} once a month.`;
}
