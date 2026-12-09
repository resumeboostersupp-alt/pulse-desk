// The unlock round (owner 2026-12-09: "Personal non commercial"): the pure side of the readers that decision allows.
// No request, no clock, no key value: each function builds an address (the key is added by the loader at request time
// only) or turns an answer into typed rows. Terms and quotes: research/unlock-verdicts.md.
//
// How each answer shape is known (no keyed host was asked from the builder's machine):
//   Tomorrow.io, Xweather, Massive, EODHD, API-Ninjas, TheSportsDB, GridIron Data: the provider's documentation pages.
//   MySportsFeeds: its documentation sits behind a sign-in and was NOT read; the v2.1 addresses and field names here
//     are from general knowledge of that API. The parsers accept only rows that carry the fields they need, so a
//     different shape gives an empty read (the kept copy is not replaced), never a wrong figure.
import { stdDay, type DayForecast, type S4Station } from "./parse.ts";

const num = (x: unknown): number | null => {
  const v = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const str = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim() : null);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const arr = (x: unknown): Array<Record<string, unknown>> => (Array.isArray(x) ? (x.filter((r) => r && typeof r === "object") as Array<Record<string, unknown>>) : []);
const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const okF = (v: number | null) => (v != null && v > -90 && v < 140 ? Math.round(v * 10) / 10 : null);
const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/**
 * Storage limits that still apply under personal use, in hours a kept copy may live. Enforced by the purge in
 * sources4.server.ts (purgeLimited) on every run of the job, so a reader that has stopped cannot leave old data behind.
 *   WeatherAPI.com terms: "forecast data — maximum 24 hours".
 *   Tomorrow.io terms 8.1.14: must not "store or otherwise collect or copy the unaltered Datafeed": its forecast is
 *     held only as the working copy between two reads and dropped after a day; nothing goes to the long store.
 *   Xweather service description 4.6: caching may not outlast the answer's own cache headers; held a day at most.
 *   TMDB terms 1.C: may not "Cache, for longer than 6 months, any information obtained".
 *   Massive market data terms: on the plan ending, delete "within thirty (30) days"; summaries are kept 30 days.
 */
export const KEEP_LIMIT_HOURS: Readonly<Record<string, number>> = {
  "feed:s4-weatherapi-forecast": 24,
  "feed:s4-tomorrow-forecast": 24,
  "feed:s4-xweather-forecast": 24,
  "feed:tmdb-films": 183 * 24,
  "feed:s4-massive-minutes": 30 * 24,
};
/** The kept copies past their limit. `at` is when the copy was last written. Pure. */
export function overLimit(rows: ReadonlyArray<{ key: string; atMs: number }>, now: number, limits: Readonly<Record<string, number>> = KEEP_LIMIT_HOURS): string[] {
  return rows.filter((r) => limits[r.key] != null && Number.isFinite(r.atMs) && now - r.atMs > limits[r.key] * 3600_000).map((r) => r.key);
}

// ================================================================== Tomorrow.io (owner's key; nothing stored, nothing shown)
export const TOMORROW_HOST = "api.tomorrow.io";
/** Hourly steps (120 hours on the free plan), so the daily high and low follow the station's standard-time day. */
export const tomorrowUrl = (s: S4Station) => `https://${TOMORROW_HOST}/v4/weather/forecast?location=${s.lat},${s.lon}&timesteps=1h&units=imperial`;
/** Hourly temperatures to a daily high and low per standard-time day; a day with fewer than 20 of its 24 hours is left out. */
export function parseTomorrow(json: unknown, s: S4Station): DayForecast[] {
  const by = new Map<string, { hi: number; lo: number; n: number }>();
  for (const r of arr(obj(obj(json).timelines).hourly)) {
    const ms = Date.parse(str(r.time) ?? "");
    const f = okF(num(obj(r.values).temperature));
    if (!Number.isFinite(ms) || f == null) continue;
    const d = stdDay(ms, s.tz);
    const cur = by.get(d);
    by.set(d, cur ? { hi: Math.max(cur.hi, f), lo: Math.min(cur.lo, f), n: cur.n + 1 } : { hi: f, lo: f, n: 1 });
  }
  return [...by.entries()].filter(([, v]) => v.n >= 20).map(([date, v]) => ({ station: s.id, date, highF: v.hi, lowF: v.lo })).sort((a, b) => a.date.localeCompare(b.date));
}

// ================================================================== Xweather (two credentials; OFF until both are found)
export const XWEATHER_HOST = "data.api.xweather.com";
export const xweatherUrl = (s: S4Station) => `https://${XWEATHER_HOST}/forecasts/${s.lat},${s.lon}?filter=day&limit=5`;
/** Daily periods; the day is the period's own local date. An answer with success false gives nothing. */
export function parseXweather(json: unknown, s: S4Station): DayForecast[] {
  const j = obj(json);
  if (j.success === false) return [];
  const first = arr(j.response)[0];
  return arr(first?.periods)
    .map((p) => ({ station: s.id, date: (str(p.dateTimeISO) ?? "").slice(0, 10), highF: okF(num(p.maxTempF)), lowF: okF(num(p.minTempF)) }))
    .filter((d) => isDay(d.date) && (d.highF != null || d.lowF != null));
}

// ================================================================== MySportsFeeds (NFL games, box scores, injuries)
export const MSF_HOST = "api.mysportsfeeds.com";
const msfDay = (ms: number) => isoDay(ms).replace(/-/g, "");
/** v2 sign-in: HTTP Basic with the key as the user and the fixed word MYSPORTSFEEDS as the password. */
export const msfHeaders = (key: string) => ({ Authorization: `Basic ${Buffer.from(`${key}:MYSPORTSFEEDS`).toString("base64")}` });
/** The games of the nine days from six days back: last week's finals and this week's schedule in one request. */
export const msfGamesUrl = (now: number) => `https://${MSF_HOST}/v2.1/pull/nfl/current/games.json?date=from-${msfDay(now - 6 * DAY)}-to-${msfDay(now + 2 * DAY)}`;
export const msfBoxUrl = (gameKey: string) => `https://${MSF_HOST}/v2.1/pull/nfl/current/games/${gameKey}/boxscore.json`;
export const msfInjuriesUrl = () => `https://${MSF_HOST}/v2.1/pull/nfl/injuries.json`;
export type MsfTeamBox = { team: string; points: number | null; passYards: number | null; rushYards: number | null; turnovers: number | null; plays: number | null; firstDowns: number | null };
export type MsfPlayerLine = { team: string; name: string; position: string | null; passYards: number | null; passTd: number | null; rushYards: number | null; rushTd: number | null; recYards: number | null; receptions: number | null; recTd: number | null };
export type MsfGame = { id: number; key: string; week: number | null; start: string; away: string; home: string; status: string; final: boolean; awayScore: number | null; homeScore: number | null; box: { away: MsfTeamBox; home: MsfTeamBox; players: MsfPlayerLine[]; readAt: string } | null };
export function parseMsfGames(json: unknown): MsfGame[] {
  const out: MsfGame[] = [];
  for (const g of arr(obj(json).games)) {
    const sch = obj(g.schedule);
    const id = num(sch.id);
    const start = str(sch.startTime);
    const away = str(obj(sch.awayTeam).abbreviation);
    const home = str(obj(sch.homeTeam).abbreviation);
    if (id == null || !start || !Number.isFinite(Date.parse(start)) || !away || !home) continue;
    const status = str(sch.playedStatus) ?? "UNPLAYED";
    const sc = obj(g.score);
    out.push({ id, key: `${msfDay(Date.parse(start) - 5 * 3600_000)}-${away}-${home}`, week: num(sch.week), start, away, home, status, final: /^COMPLETED/i.test(status), awayScore: num(sc.awayScoreTotal), homeScore: num(sc.homeScoreTotal), box: null });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id);
}
const stat = (group: unknown, name: string) => num(obj(group)[name]);
function msfTeam(side: unknown, team: string, points: number | null): MsfTeamBox {
  const t = obj(arr(obj(side).teamStats)[0] ?? obj(side).teamStats);
  const give = [stat(t.interceptions, "interceptions") ?? stat(t.passing, "passInt"), stat(t.fumbles, "fumLost")].filter((v): v is number => v != null);
  return { team, points, passYards: stat(t.passing, "passNetYards") ?? stat(t.passing, "passGrossYards"), rushYards: stat(t.rushing, "rushYards"), turnovers: give.length ? give.reduce((a, b) => a + b, 0) : null, plays: stat(t.miscellaneous, "offensePlays"), firstDowns: stat(t.miscellaneous, "firstDownsTotal") };
}
function msfPlayers(side: unknown, team: string): MsfPlayerLine[] {
  const out: MsfPlayerLine[] = [];
  for (const p of arr(obj(side).players)) {
    const who = obj(p.player);
    const name = [str(who.firstName), str(who.lastName)].filter(Boolean).join(" ");
    const s = obj(arr(p.playerStats)[0] ?? p.playerStats);
    const line: MsfPlayerLine = { team, name, position: str(who.position) ?? str(who.primaryPosition), passYards: stat(s.passing, "passYards"), passTd: stat(s.passing, "passTD"), rushYards: stat(s.rushing, "rushYards"), rushTd: stat(s.rushing, "rushTD"), recYards: stat(s.receiving, "recYards"), receptions: stat(s.receiving, "receptions"), recTd: stat(s.receiving, "recTD") };
    // Only players with a passing, rushing or receiving line are kept (the model's inputs), 40 a side at most.
    if (name && [line.passYards, line.rushYards, line.recYards].some((v) => v != null && v !== 0)) out.push(line);
  }
  return out.slice(0, 40);
}
/** A game's box score: both teams' totals and the skill players' lines. Null unless both sides carry team stats. */
export function parseMsfBox(json: unknown, game: Pick<MsfGame, "away" | "home" | "awayScore" | "homeScore">, readAt: string): MsfGame["box"] {
  const stats = obj(obj(json).stats);
  if (!arr(obj(stats.away).teamStats).length && !Object.keys(obj(obj(stats.away).teamStats)).length) return null;
  if (!arr(obj(stats.home).teamStats).length && !Object.keys(obj(obj(stats.home).teamStats)).length) return null;
  const away = msfTeam(stats.away, game.away, game.awayScore);
  const home = msfTeam(stats.home, game.home, game.homeScore);
  if (away.passYards == null && away.rushYards == null && home.passYards == null && home.rushYards == null) return null;
  return { away, home, players: [...msfPlayers(stats.away, game.away), ...msfPlayers(stats.home, game.home)], readAt };
}
/** The finals with no box score yet, oldest first: what the next requests ask for. Pure. */
export const msfBoxDue = (games: readonly MsfGame[], max: number) => games.filter((g) => g.final && !g.box).slice(0, Math.max(0, max));
/** New games carry over the box scores already kept. Pure. */
export const msfMerge = (fresh: readonly MsfGame[], kept: readonly MsfGame[]) => fresh.map((g) => ({ ...g, box: g.box ?? kept.find((k) => k.id === g.id)?.box ?? null }));

export type MsfInjury = { id: number; name: string; team: string | null; position: string | null; injury: string; probability: string | null };
export function parseMsfInjuries(json: unknown): MsfInjury[] {
  const out: MsfInjury[] = [];
  for (const p of arr(obj(json).players)) {
    const inj = obj(p.currentInjury);
    const id = num(p.id);
    const name = [str(p.firstName), str(p.lastName)].filter(Boolean).join(" ");
    const injury = str(inj.description);
    if (id == null || !name || !injury) continue;
    out.push({ id, name, team: str(obj(p.currentTeam).abbreviation), position: str(p.primaryPosition), injury, probability: str(inj.playingProbability) });
  }
  return out.sort((a, b) => (a.team ?? "").localeCompare(b.team ?? "") || a.name.localeCompare(b.name));
}

// ================================================================== GridIron Data (NFL players' injury status)
export const GRIDIRON_HOST = "api.gridirondata.com";
export const gridironHeaders = (key: string) => ({ "x-api-key": key });
export const gridironPlayersUrl = () => `https://${GRIDIRON_HOST}/api/v1/players`;
export type GridPlayer = { id: string; name: string; position: string | null; team: string | null; injury: string | null; injuryRaw: string | null; available: boolean | null };
/** The players list, as an array or under players / data / items / results. Rows without an id and a name are left out. */
export function parseGridPlayers(json: unknown): GridPlayer[] {
  const j = obj(json);
  const list = Array.isArray(json) ? arr(json) : arr(j.players).length ? arr(j.players) : arr(j.data).length ? arr(j.data) : arr(j.items).length ? arr(j.items) : arr(j.results);
  const out: GridPlayer[] = [];
  for (const p of list) {
    const id = str(p.player_id) ?? (num(p.player_id) != null ? String(num(p.player_id)) : null);
    const name = str(p.player_name);
    if (!id || !name) continue;
    out.push({ id, name, position: str(p.position), team: str(p.team), injury: str(p.injury_status), injuryRaw: str(p.injury_status_raw), available: typeof p.available === "boolean" ? p.available : null });
  }
  return out;
}

// ================================================================== Massive (formerly Polygon.io): research minute bars
export const MASSIVE_HOST = "api.massive.com";
export const massiveHeaders = (key: string) => ({ Authorization: `Bearer ${key}` });
/** One ticker, one session, one-minute bars (the free plan answers end of day, two years back). */
export const massiveMinuteUrl = (ticker: string, day: string) => `https://${MASSIVE_HOST}/v2/aggs/ticker/${encodeURIComponent(ticker)}/range/1/minute/${day}/${day}?adjusted=true&sort=asc&limit=50000`;
/** The research list: the broad funds and the most traded names. One ticker-day a request, four requests a run. */
export const MASSIVE_TICKERS: readonly string[] = ["SPY", "QQQ", "IWM", "DIA", "AAPL", "MSFT", "NVDA", "AMZN", "TSLA", "META", "GOOGL", "AMD"];
export const MASSIVE_PER_RUN = 4;
/** The last weekday strictly before `now`'s UTC day (the free plan is end of day). Holidays simply answer no bars. */
export function lastWeekday(now: number): string {
  let t = now - DAY;
  while ([0, 6].includes(new Date(t).getUTCDay())) t -= DAY;
  return isoDay(t);
}
/** The tickers one run asks: slices in turn, so every ticker comes round before any repeats. Pure. */
export function massiveBatch(runIndex: number, tickers = MASSIVE_TICKERS, perRun = MASSIVE_PER_RUN): string[] {
  const n = Math.ceil(tickers.length / perRun);
  const i = ((runIndex % n) + n) % n;
  return tickers.slice(i * perRun, i * perRun + perRun);
}
export type MinuteDay = { ticker: string; day: string; bars: number; open: number; close: number; high: number; low: number; volume: number; vwap: number | null; realizedVolPct: number; first: string; last: string };
/**
 * A session's minute bars as ONE summary row: the bars themselves are not kept (a kept copy is no place for 390 rows a
 * ticker a day, and Massive's licence is for personal research, not for a public copy). Realized volatility is the
 * root of the summed squared one-minute log returns, in percent for the session: the standard intraday estimate.
 * Null with fewer than 30 bars.
 */
export function parseMassiveMinutes(json: unknown, ticker: string, day: string): MinuteDay | null {
  const bars = arr(obj(json).results).map((r) => ({ t: num(r.t), o: num(r.o), h: num(r.h), l: num(r.l), c: num(r.c), v: num(r.v) ?? 0, vw: num(r.vw) })).filter((b): b is { t: number; o: number; h: number; l: number; c: number; v: number; vw: number | null } => b.t != null && b.o != null && b.h != null && b.l != null && b.c != null && b.c > 0 && b.o > 0).sort((a, b) => a.t - b.t);
  if (bars.length < 30) return null;
  let sq = 0;
  for (let i = 1; i < bars.length; i++) sq += Math.log(bars[i].c / bars[i - 1].c) ** 2;
  const volume = bars.reduce((a, b) => a + b.v, 0);
  const pv = bars.reduce((a, b) => a + (b.vw ?? b.c) * b.v, 0);
  return { ticker, day, bars: bars.length, open: bars[0].o, close: bars[bars.length - 1].c, high: Math.max(...bars.map((b) => b.h)), low: Math.min(...bars.map((b) => b.l)), volume, vwap: volume > 0 ? Math.round((pv / volume) * 10_000) / 10_000 : null, realizedVolPct: Math.round(Math.sqrt(sq) * 100_000) / 1000, first: new Date(bars[0].t).toISOString(), last: new Date(bars[bars.length - 1].t).toISOString() };
}

// ================================================================== EODHD (spot checks; 20 calls a day on the free plan)
export const EODHD_HOST = "eodhd.com";
/** Foreign listings checked against the site's other end-of-day reads, one request each, four a run. */
export const EODHD_SYMBOLS: readonly string[] = ["SHEL.LSE", "BP.LSE", "HSBA.LSE", "AZN.LSE", "SAP.XETRA", "SIE.XETRA", "MC.PA", "TTE.PA", "ASML.AS", "NESN.SW", "NOVN.SW", "RY.TO"];
export const EODHD_PER_RUN = 4;
export const eodhdUrl = (symbol: string, now: number) => `https://${EODHD_HOST}/api/eod/${encodeURIComponent(symbol)}?fmt=json&order=d&from=${isoDay(now - 10 * DAY)}`;
export const eodhdBatch = (runIndex: number) => massiveBatch(runIndex, EODHD_SYMBOLS, EODHD_PER_RUN);
export type EodCheck = { symbol: string; date: string; close: number; adjClose: number | null; volume: number | null };
/** The newest row of an end-of-day answer (a JSON array). Null on any other shape. */
export function parseEodhd(json: unknown, symbol: string): EodCheck | null {
  const rows = arr(json).map((r) => ({ date: str(r.date), close: num(r.close), adj: num(r.adjusted_close), volume: num(r.volume) })).filter((r): r is { date: string; close: number; adj: number | null; volume: number | null } => isDay(r.date) && r.close != null && r.close > 0).sort((a, b) => b.date.localeCompare(a.date));
  return rows.length ? { symbol, date: rows[0].date, close: rows[0].close, adjClose: rows[0].adj, volume: rows[0].volume } : null;
}

// ================================================================== API-Ninjas (NFL games: a score cross-check)
export const NINJAS_HOST = "api.api-ninjas.com";
export const ninjasHeaders = (key: string) => ({ "X-Api-Key": key });
export const ninjasGamesUrl = (day: string) => `https://${NINJAS_HOST}/v1/americanfootballgames?league=nfl&date=${day}`;
export type NinjaGame = { id: string; date: string; home: string; away: string; homeScore: number | null; awayScore: number | null; status: string | null; week: number | null };
const teamName = (x: unknown) => str(x) ?? str(obj(x).name) ?? str(obj(x).abbreviation);
/** Free answers mask live values with a sentence; a score that is not a number is kept as null. */
export function parseNinjaGames(json: unknown): NinjaGame[] {
  const out: NinjaGame[] = [];
  for (const g of arr(json)) {
    const id = str(g.game_id) ?? (num(g.game_id) != null ? String(num(g.game_id)) : null);
    const date = (str(g.date) ?? "").slice(0, 10);
    const home = teamName(g.home_team);
    const away = teamName(g.away_team);
    if (!id || !isDay(date) || !home || !away) continue;
    out.push({ id, date, home, away, homeScore: typeof g.home_score === "number" ? g.home_score : null, awayScore: typeof g.away_score === "number" ? g.away_score : null, status: str(g.status), week: typeof g.week === "number" ? g.week : null });
  }
  return out;
}

// ================================================================== TheSportsDB (last results per league; the free key answers one row)
export const TSDB_HOST = "www.thesportsdb.com";
/** League ids as listed on its site (not re-read this round): NFL, NBA, MLB, NHL. */
export const TSDB_LEAGUES: ReadonlyArray<{ id: number; league: string }> = [{ id: 4391, league: "NFL" }, { id: 4387, league: "NBA" }, { id: 4424, league: "MLB" }, { id: 4380, league: "NHL" }];
/** The key is part of the path, so the loader builds the address at request time and never keeps it. */
export const tsdbPastUrl = (key: string, leagueId: number) => `https://${TSDB_HOST}/api/v1/json/${encodeURIComponent(key)}/eventspastleague.php?id=${leagueId}`;
export type TsdbEvent = { league: string; id: string; event: string; date: string; home: string | null; away: string | null; homeScore: number | null; awayScore: number | null };
export function parseTsdbEvents(json: unknown, league: string): TsdbEvent[] {
  const out: TsdbEvent[] = [];
  for (const e of arr(obj(json).events)) {
    const id = str(e.idEvent);
    const date = str(e.dateEvent);
    const event = str(e.strEvent);
    if (!id || !isDay(date) || !event) continue;
    out.push({ league, id, event, date, home: str(e.strHomeTeam), away: str(e.strAwayTeam), homeScore: num(e.intHomeScore), awayScore: num(e.intAwayScore) });
  }
  return out;
}
