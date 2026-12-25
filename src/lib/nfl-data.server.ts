// Loaders for the NFL desk. Each one is kept in the site's kv table with a time budget, keeps the last figures on any
// failure, and says how old they are.
//
//   nfl-desk-core     github.com (nflverse release files): the games file, team statistics by week for this season and
//                     the last, the injury report and the newest depth-chart snapshot. At most once every 6 hours; a
//                     failed read is not tried again for 30 minutes. One file at a time. The depth-chart file is large,
//                     so it is streamed and the read stops at the end of the newest day's snapshot.
//   nfl-desk-weather  api.open-meteo.com: one request for every outdoor stadium with a game in the next 7 days, at most
//                     once every 3 hours (sooner when the list of games changes).
//   nfl-game-forward  the forward record of register entry 2026-12-05-nfl-game-model-forward (no outside request).
//   nfl-anchored-forward  the forward record of 2026-12-06-nfl-game-anchored-forward: the market-anchored figure
//                     (nfl-anchored.ts), built from the figures above (no outside request).
//   Kalshi and Polymarket prices are read from the site's own bets table; no exchange is asked anything here.
//
// A 403, 418, 429 or 451, or a web page where a data file was asked for, pauses that host for a day; the site never
// retries around a refusal and never switches host. github.com is also left alone while the player-usage loader
// (nflverse-usage) has it paused, and api.open-meteo.com while the weather forward test (weather-forward-refusals) has.
import { NFLVERSE_BASE, parseCsv, seasonFor } from "./outside/nflverse-usage.ts";
import { gamesFromRows, teamGamesFromRows, type Game, type QbRef, type TeamGame } from "./nfl-game-model.ts";
import {
  buildCore, csvSink, depthSink, startersOf, exchangePrices, forwardTally, forwardWrite, injurySink, latestInjuries, parseWeather, weatherTargets, weatherUrl,
  type BetRow, type DepthChart, type ExchangePrice, type ForwardRow, type ForwardTally, type Injury, type NflCore, type RowSink, type Weather,
} from "./nfl-data.ts";
import { nflGameResults } from "./nfl-game-results.ts";
import { preKickoffDue, reportChanges } from "./models2/pre-kickoff.ts";
import { clvSummary } from "./nfl-clv.ts";
import { anchoredFor, anchoredTally, anchoredWrite, type Anchored, type AnchoredRow, type AnchoredTally } from "./nfl-anchored.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;
export type NflDeps = { sql?: Sql; fetch?: FetchLike; budgetMs?: number };

const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const CORE_KEEP_MS = 6 * HOUR;
export const CORE_RETRY_MS = HOUR / 2;
export const WEATHER_KEEP_MS = 3 * HOUR;
export const PAUSE_MS = DAY;
const UA = "PulseDesk/1.0 (personal research)";
const REFUSED = new Set([403, 418, 429, 451]);

export class NflRefused extends Error {
  status: number;
  host: string;
  constructor(status: number, host: string) {
    super(`${host} refused (${status})`);
    this.status = status;
    this.host = host;
  }
}

type Kept<T> = { at?: number; data?: T | null; triedAt?: number; pausedAt?: number; status?: number; host?: string; extra?: Record<string, unknown>; preKickoff?: PreKickoff };
/**
 * The game day's extra injury-report read (register 2026-12-25-models2-injury-report-pre-kickoff-read): when it was
 * made, for which kickoff, how many players' statuses differed from the report it replaced (null when the read failed)
 * and the report week it found. full: the core's own read fell due in the same span and served as the day's read.
 */
export type PreKickoff = { at: number; kickoff: number; changed: number | null; week: number | null; full?: boolean };
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

async function readKv<T>(sql: Sql, key: string): Promise<T | null> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
    return row ? asJson<T>(row.value) : null;
  } catch {
    return null;
  }
}
async function writeKv(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
}

/** Streams one CSV (gunzipped for .gz) through a sink. "missing" on 404; throws NflRefused on a refusal or a web page. */
export async function streamCsv(fetchImpl: FetchLike, url: string, sink: RowSink, signal: AbortSignal): Promise<"ok" | "missing"> {
  const res = await fetchImpl(url, { headers: { "User-Agent": UA, Accept: "*/*" }, signal });
  const host = new URL(url).host;
  if (REFUSED.has(res.status)) throw new NflRefused(res.status, host);
  if (res.status === 404) return "missing";
  if (res.status !== 200 || !res.body) throw new Error(`status ${res.status}`);
  if (/text\/html/i.test(res.headers.get("content-type") ?? "")) throw new NflRefused(res.status, host);
  const s = csvSink(sink);
  const bytes = url.endsWith(".gz") ? res.body.pipeThrough(new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>) : res.body;
  const reader = bytes.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (s.push(decoder.decode(value, { stream: true }))) {
      // The sink has what it needs: stop reading the rest of the file.
      await reader.cancel().catch(() => undefined);
      return "ok";
    }
  }
  s.push(decoder.decode());
  s.end();
  return "ok";
}

export const gamesUrl = () => `${NFLVERSE_BASE}/schedules/games.csv.gz`;
export const teamWeekUrl = (season: number) => `${NFLVERSE_BASE}/stats_team/stats_team_week_${season}.csv.gz`;
export const injuriesUrl = (season: number) => `${NFLVERSE_BASE}/injuries/injuries_${season}.csv.gz`;
export const depthUrl = (season: number) => `${NFLVERSE_BASE}/depth_charts/depth_charts_${season}.csv.gz`;

/** Fetches the nflverse files and builds the desk's figures. Throws NflRefused on any refusal. */
export async function readCore(now: number, fetchImpl: FetchLike, budgetMs: number, firstSpread: Record<string, number> = {}, sql?: Sql): Promise<NflCore | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), budgetMs);
  const leftOut: string[] = [];
  try {
    const season = seasonFor(now);
    // The games file: its header is needed, so it is read as raw text rows.
    const gamesText = await rawText(fetchImpl, gamesUrl(), stop.signal);
    if (gamesText == null) return null;
    const games: Game[] = gamesFromRows(parseCsv(gamesText));
    if (!games.length) return null;
    const stats: TeamGame[] = [];
    for (const y of [season - 1, season]) {
      const text = await rawText(fetchImpl, teamWeekUrl(y), stop.signal);
      if (text == null) leftOut.push(`Team statistics for ${y}: no file yet`);
      else stats.push(...teamGamesFromRows(parseCsv(text)));
    }
    const injuries: Injury[] = [];
    try {
      if ((await streamCsv(fetchImpl, injuriesUrl(season), injurySink(injuries), stop.signal)) === "missing") leftOut.push("Injury report: no file for this season yet");
    } catch (e) {
      if (e instanceof NflRefused) throw e;
      injuries.length = 0;
      leftOut.push("Injury report: could not be read in time");
    }
    let depth: DepthChart | null = { at: "", rows: [] };
    try {
      if ((await streamCsv(fetchImpl, depthUrl(season), depthSink(depth), stop.signal)) === "missing" || !depth.rows.length) {
        depth = null;
        leftOut.push("Depth charts: no file for this season yet");
      }
    } catch (e) {
      if (e instanceof NflRefused) throw e;
      depth = null;
      leftOut.push("Depth charts: could not be read in time");
    }
    // Finished games' quarterbacks from play-by-play, through the season record (register
    // 2026-12-20-nfl2-qb-starter-from-play-by-play); without it the schedule's named starters stand, as before.
    let starters = new Map<string, { home?: QbRef; away?: QbRef }>();
    try {
      // With the database at hand, the newer of its copy and the built-in file (nfl-season.server.ts); else the file.
      starters = startersOf(sql ? await (await import("./nfl-season.server.ts")).loadNflSeason({ sql, now }) : (await import("./nfl-season.ts")).nflSeason);
    } catch {
      leftOut.push("Quarterbacks of finished games: the season record could not be read, so the schedule's named starters are used");
    }
    return buildCore({ games, stats, injuries, depth, fit: nflGameResults.fit, now, firstSpread, leftOut, starters });
  } finally {
    clearTimeout(timer);
  }
}

/** A whole file as text (gunzipped for .gz), or null on 404. */
async function rawText(fetchImpl: FetchLike, url: string, signal: AbortSignal): Promise<string | null> {
  const res = await fetchImpl(url, { headers: { "User-Agent": UA, Accept: "*/*" }, signal });
  const host = new URL(url).host;
  if (REFUSED.has(res.status)) throw new NflRefused(res.status, host);
  if (res.status === 404) return null;
  if (res.status !== 200 || !res.body) throw new Error(`status ${res.status}`);
  if (/text\/html/i.test(res.headers.get("content-type") ?? "")) throw new NflRefused(res.status, host);
  const bytes = url.endsWith(".gz") ? res.body.pipeThrough(new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>) : res.body;
  return await new Response(bytes).text();
}

export type KeptView<T> = { data: T | null; readAt: string | null; note: string | null };

/** Whether github.com is paused by this loader, the player-usage loader or the injury section's reads. */
async function githubPaused(sql: Sql, store: Kept<unknown>, now: number): Promise<boolean> {
  if (store.pausedAt != null && now - store.pausedAt < PAUSE_MS) return true;
  // The player-usage loader's pause, and the injury section's (nfl-injury.server.ts: reserve list, last season).
  for (const key of ["nflverse-usage", "nfl-injury-reserve"]) {
    const other = await readKv<{ pausedAt?: number }>(sql, key);
    if (other?.pausedAt != null && now - other.pausedAt < PAUSE_MS) return true;
  }
  return false;
}

export const CORE_KEY = "nfl-desk-core";

export async function loadNflCore(now: number = Date.now(), deps: NflDeps = {}): Promise<KeptView<NflCore>> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const store: Kept<NflCore> = (await readKv<Kept<NflCore>>(sql, CORE_KEY)) ?? {};
  const view = (note: string | null): KeptView<NflCore> => ({ data: store.data ?? null, readAt: store.data && store.at ? new Date(store.at).toISOString() : null, note });
  if (await githubPaused(sql, store, now)) return view(`GitHub turned a request down, so the site is not asking it again for a day.${store.data ? " The figures below are the last ones read." : ""}`);
  // models2: one more read of the injury report alone, 90 to 125 minutes before a game day's first kickoff.
  const due = store.data ? preKickoffDue(store.data.matchups, now, store.preKickoff?.at ?? null) : null;
  if (store.data && store.at != null && now - store.at < CORE_KEEP_MS) return due == null ? view(null) : view(await preKickoffRead(sql, store as Kept<NflCore> & { data: NflCore }, due, now, deps));
  if (store.triedAt != null && now - store.triedAt < CORE_RETRY_MS) return view(store.data ? "The newest nflverse files could not be read a little while ago; these are the last figures read." : "The nflverse files could not be read a little while ago. The site will try again within half an hour.");
  store.triedAt = now;
  let note: string | null = null;
  try {
    const core = await readCore(now, deps.fetch ?? (fetch as FetchLike), deps.budgetMs ?? 15000, store.data?.firstSpread ?? {}, sql);
    if (core) {
      // A full read in the game day's span is that day's read (the injuries file is one of its files).
      if (due != null) store.preKickoff = { at: now, kickoff: due, changed: reportChanges(store.data?.report, core.report ?? []), week: core.injuryWeek, full: true };
      store.data = core;
      store.at = now;
      delete store.pausedAt;
    } else note = store.data ? "nflverse's games file was not found; these are the last figures read." : "nflverse's games file was not found.";
  } catch (e) {
    if (e instanceof NflRefused) {
      store.pausedAt = now;
      store.status = e.status;
      store.host = e.host;
      note = `GitHub turned a request down just now (answer ${e.status}), so the site is not asking it again for a day.${store.data ? " The figures below are the last ones read." : ""}`;
    } else note = store.data ? "The newest nflverse files could not be read in time; these are the last figures read." : "The nflverse files could not be read in time.";
  }
  await writeKv(sql, CORE_KEY, store);
  return view(note);
}

const politeDefault: FetchLike = async (url, init) => (await import("./polite-fetch.ts")).politeFetch(url, { headers: init?.headers, signal: init?.signal ?? null, timeoutMs: 30_000 });

/**
 * The game day's one extra request (owner YES 2026-12-25): the injuries file alone, through the pacer, from the host the
 * core already reads. Replaces only the stored report; the core's other figures stay as last read. One try a game day,
 * failed or not; a refusal pauses github.com for a day like the core's own read. Returns the page note (null when fine).
 */
async function preKickoffRead(sql: Sql, store: Kept<NflCore> & { data: NflCore }, kickoff: number, now: number, deps: NflDeps): Promise<string | null> {
  const core = store.data;
  store.preKickoff = { at: now, kickoff, changed: null, week: null };
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), deps.budgetMs ?? 15000);
  let note: string | null = null;
  try {
    const rows: Injury[] = [];
    if ((await streamCsv(deps.fetch ?? politeDefault, injuriesUrl(core.season), injurySink(rows), stop.signal)) === "ok" && rows.length) {
      const latest = latestInjuries(rows);
      const weeks = latest.map((r) => r.week);
      store.preKickoff = { at: now, kickoff, changed: reportChanges(core.report, latest), week: weeks.length ? Math.max(...weeks) : null };
      core.report = latest;
      core.injuryWeek = store.preKickoff.week;
      // The injury step reads the new report on its next turn rather than up to 55 minutes later.
      await sql`update kv set at = now() - interval '1 day' where key = 'nfl-injury-turn'`.catch(() => undefined);
    }
  } catch (e) {
    if (e instanceof NflRefused) {
      store.pausedAt = now;
      store.status = e.status;
      store.host = e.host;
      note = `GitHub turned a request down just now (answer ${e.status}), so the site is not asking it again for a day. The figures below are the last ones read.`;
    }
  } finally {
    clearTimeout(timer);
  }
  await writeKv(sql, CORE_KEY, store);
  return note;
}

// ---------------------------------------------------------------- weather

export const WEATHER_KEY = "nfl-desk-weather";
type WeatherStore = { byGame: Record<string, Weather>; targets: string };

export async function loadNflWeather(core: NflCore | null, now: number = Date.now(), deps: NflDeps = {}): Promise<KeptView<Record<string, Weather>>> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const store: Kept<WeatherStore> = (await readKv<Kept<WeatherStore>>(sql, WEATHER_KEY)) ?? {};
  const view = (note: string | null): KeptView<Record<string, Weather>> => ({ data: store.data?.byGame ?? null, readAt: store.data && store.at ? new Date(store.at).toISOString() : null, note });
  const targets = core ? weatherTargets(core.matchups, now) : [];
  const targetKey = targets.map((m) => m.id).sort().join(",");
  if (!targets.length) return view(null);
  if (store.pausedAt != null && now - store.pausedAt < PAUSE_MS) return view(`Open-Meteo turned a request down, so the site is not asking it again for a day.${store.data ? " The forecasts below are the last ones read." : ""}`);
  const shared = await readKv<Record<string, string>>(sql, "weather-forward-refusals");
  const sharedAt = shared?.["api.open-meteo.com"] ? Date.parse(String(shared["api.open-meteo.com"]).split(" ")[0]) : NaN;
  if (Number.isFinite(sharedAt) && now - sharedAt < PAUSE_MS) return view("Open-Meteo turned a request from the weather pages down, so the site is not asking it again for a day.");
  if (store.data && store.at != null && now - store.at < WEATHER_KEEP_MS && store.data.targets === targetKey) return view(null);
  if (store.triedAt != null && now - store.triedAt < CORE_RETRY_MS && store.data?.targets === targetKey) return view(store.data ? "The newest forecast could not be read a little while ago; these are the last ones read." : "The forecast could not be read a little while ago.");
  store.triedAt = now;
  let note: string | null = null;
  const url = weatherUrl(targets)!;
  try {
    const res = await (deps.fetch ?? (fetch as FetchLike))(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(deps.budgetMs ?? 8000) });
    if (REFUSED.has(res.status)) throw new NflRefused(res.status, "api.open-meteo.com");
    if (res.status !== 200) throw new Error(`status ${res.status}`);
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      // A web page where JSON was asked for is a refusal.
      throw new NflRefused(res.status, "api.open-meteo.com");
    }
    const byGame = parseWeather(body, targets);
    store.data = { byGame, targets: targetKey };
    store.at = now;
  } catch (e) {
    if (e instanceof NflRefused) {
      store.pausedAt = now;
      store.status = e.status;
      note = `Open-Meteo turned a request down just now (answer ${e.status}), so the site is not asking it again for a day.`;
    } else note = store.data ? "The newest forecast could not be read just now; these are the last ones read." : "The forecast could not be read just now.";
  }
  await writeKv(sql, WEATHER_KEY, store);
  return view(note);
}

// ---------------------------------------------------------------- Kalshi and Polymarket, from the site's own store

export async function loadNflExchanges(core: NflCore | null, deps: NflDeps = {}): Promise<KeptView<Record<string, { kalshi: ExchangePrice | null; polymarket: ExchangePrice | null }>>> {
  if (!core) return { data: null, readAt: null, note: null };
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const nicks = ["Cardinals", "Falcons", "Ravens", "Bills", "Panthers", "Bears", "Bengals", "Browns", "Cowboys", "Broncos", "Lions", "Packers", "Texans", "Colts", "Jaguars", "Chiefs", "Rams", "Chargers", "Raiders", "Dolphins", "Vikings", "Patriots", "Saints", "Giants", "Jets", "Eagles", "Steelers", "Seahawks", "49ers", "Buccaneers", "Titans", "Commanders"];
  try {
    const rows = (await sql.query(
      `select venue, id, event, outcome, other, price, bid, ask, change_day, closes_at::text as closes_at, seen_at::text as seen_at, url from bets
       where (venue = 'kalshi' and id like 'KXNFLGAME-%') or (venue = 'polymarket' and outcome = any($1::text[]) and other = any($1::text[]))`,
      [nicks],
    )) as BetRow[];
    const seen = rows.map((r) => (r.seen_at ? Date.parse(r.seen_at) : NaN)).filter(Number.isFinite);
    return { data: exchangePrices(rows, core.matchups), readAt: seen.length ? new Date(Math.max(...seen)).toISOString() : null, note: rows.length ? null : "No Kalshi or Polymarket NFL game prices are stored right now." };
  } catch {
    return { data: null, readAt: null, note: "The stored exchange prices could not be read just now." };
  }
}

// ---------------------------------------------------------------- the forward record

export const FORWARD_KEY = "nfl-game-forward";
type ForwardStore = { rows: Record<string, ForwardRow>; at?: number };

/** Writes this week's rows (rewritable until an hour before kickoff) and returns the tally. Never edits a locked row. */
export async function recordNflForward(core: NflCore | null, prices: Record<string, { kalshi: ExchangePrice | null; polymarket: ExchangePrice | null }> | null, now: number = Date.now(), deps: NflDeps = {}): Promise<ForwardTally | null> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const store: ForwardStore = (await readKv<ForwardStore>(sql, FORWARD_KEY)) ?? { rows: {} };
  store.rows ??= {};
  if (core && (store.at == null || now - store.at >= 30 * 60_000)) {
    const changed = forwardWrite(store.rows, core.matchups, prices ?? {}, now);
    store.at = now;
    if (changed) await writeKv(sql, FORWARD_KEY, store);
  }
  if (!core) return null;
  // accuracy2: closing-line value of the model's leans (2026-12-21-accuracy2-nfl-closing-line-value), described only.
  const clv = clvSummary("model", Object.values(store.rows).map((r) => ({ id: r.id, season: r.season, week: r.week, market: r.market.home, figure: r.model.home })), core.results);
  return { ...forwardTally(store.rows, core.results), clv };
}

// ---------------------------------------------------------------- the market-anchored record (2026-12-06-nfl-game-anchored-forward)

export const ANCHORED_KEY = "nfl-anchored-forward";
type AnchoredStore = { rows: Record<string, AnchoredRow>; at?: number };

/** The market-anchored figure and chips for every matchup of the week. */
export function anchoredFigures(core: NflCore | null, weather: Record<string, Weather> | null): Record<string, Anchored> {
  const out: Record<string, Anchored> = {};
  for (const m of core?.matchups ?? []) out[m.id] = anchoredFor(m, weather?.[m.id] ?? null);
  return out;
}

/** Writes this week's market-anchored rows (rewritable until an hour before kickoff) and returns the tally. */
export async function recordNflAnchored(core: NflCore | null, figures: Record<string, Anchored>, now: number = Date.now(), deps: NflDeps = {}): Promise<AnchoredTally | null> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const store: AnchoredStore = (await readKv<AnchoredStore>(sql, ANCHORED_KEY)) ?? { rows: {} };
  store.rows ??= {};
  if (core && (store.at == null || now - store.at >= 30 * 60_000)) {
    const changed = anchoredWrite(store.rows, core.matchups, figures, now);
    store.at = now;
    if (changed) await writeKv(sql, ANCHORED_KEY, store);
  }
  if (!core) return null;
  const clv = clvSummary("anchored", Object.values(store.rows).map((r) => ({ id: r.id, season: r.season, week: r.week, market: r.market, figure: r.anchored })), core.results);
  return { ...anchoredTally(store.rows, core.results), clv };
}

// ---------------------------------------------------------------- the whole desk

export type NflDeskView = {
  core: KeptView<NflCore>;
  weather: KeptView<Record<string, Weather>>;
  exchanges: KeptView<Record<string, { kalshi: ExchangePrice | null; polymarket: ExchangePrice | null }>>;
  forward: ForwardTally | null;
  /** The market-anchored figure and variable chips per game id (2026-12-06-nfl-game-anchored-forward). */
  anchored: Record<string, Anchored>;
  anchoredForward: AnchoredTally | null;
};

export async function loadNflDesk(now: number = Date.now(), deps: NflDeps = {}): Promise<NflDeskView> {
  const core = await loadNflCore(now, deps);
  const [weather, exchanges] = await Promise.all([
    loadNflWeather(core.data, now, deps).catch(() => ({ data: null, readAt: null, note: "The forecast could not be read just now." })),
    loadNflExchanges(core.data, deps),
  ]);
  const forward = await recordNflForward(core.data, exchanges.data, now, deps).catch(() => null);
  const anchored = anchoredFigures(core.data, weather.data);
  const anchoredForward = await recordNflAnchored(core.data, anchored, now, deps).catch(() => null);
  return { core, weather, exchanges, forward, anchored, anchoredForward };
}

/**
 * The collector's step: reads the desk (each loader keeps its own interval, so most runs ask nothing outside) and
 * writes the forward record's rows for games inside their window. The note is plain: routine, paused (degraded) or
 * kept-old (degraded); never a failure for a host that is merely slow.
 */
export async function collectNflDesk(sql?: Sql, now: number = Date.now()): Promise<string> {
  const desk = await loadNflDesk(now, { sql });
  const core = desk.core.data;
  // bets11: the exchanges' own closing line for each game (2026-12-21-bets11-nfl-exchange-closing-line), from the
  // stored quotes only; never fails the step.
  const closes = core ? await captureExchangeCloses(core, desk.exchanges.data, now, { sql }).catch(() => "") : "";
  if (!core) return desk.core.note && /turned a request down/.test(desk.core.note) ? "nfl desk paused for a day after a refusal by GitHub; nothing kept yet" : "nfl desk has no figures yet; the nflverse read timed out or found no file";
  const head = `nfl desk ${core.season} week ${core.week}, ${core.matchups.length} games, forward ${desk.forward?.written ?? 0} written, ${desk.forward?.graded ?? 0} graded, anchored ${desk.anchoredForward?.written ?? 0} written, ${desk.anchoredForward?.graded ?? 0} graded`;
  if (desk.core.note && /turned a request down/.test(desk.core.note)) return `${head}; paused for a day after a refusal by GitHub, last figures kept`;
  if (desk.core.note) return `${head}; last figures kept (the newest read timed out)`;
  return `${head}${closes}`;
}

// ---------------------------------------------------------------- the exchanges' closing line (bets11)

/**
 * Learns each upcoming game's Kalshi and Polymarket market ids from the stored list, then copies each kicked-off
 * game's closing quote (the newest stored quote at or before kickoff, nfl-exchange-close.ts) from bet_snaps and the
 * stored list into kv 'nfl-exchange-close' before bet_snaps' 30 hours run out. No outside request. Returns a short
 * note for the collector's line ("" when nothing changed).
 */
export async function captureExchangeCloses(core: NflCore, prices: Record<string, { kalshi: ExchangePrice | null; polymarket: ExchangePrice | null }> | null, now: number = Date.now(), deps: NflDeps = {}): Promise<string> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const x = await import("./nfl-exchange-close.ts");
  const store: import("./nfl-exchange-close.ts").ExchangeCloseStore = (await readKv<import("./nfl-exchange-close.ts").ExchangeCloseStore>(sql, x.EXCHANGE_CLOSE_KEY)) ?? { games: {} };
  store.games ??= {};
  let changed = x.learnMarkets(store, core.matchups, prices ?? {}, now);
  const due = x.closesDue(store, now);
  const venues: string[] = [];
  const ids: string[] = [];
  for (const g of due) for (const v of x.EXCHANGE_VENUES) if (g.markets[v]) (venues.push(v), ids.push(g.markets[v]!.id));
  let quotes: import("./nfl-exchange-close.ts").StoredQuote[] = [];
  if (ids.length) {
    const rows = (await sql.query(
      `with k as (select * from unnest($1::text[], $2::text[]) as k(venue, id))
       select s.venue, s.id, extract(epoch from s.at) * 1000 as at, s.price from bet_snaps s join k on s.venue = k.venue and s.id = k.id
       union all
       select b.venue, b.id, extract(epoch from b.seen_at) * 1000 as at, b.price from bets b join k on b.venue = k.venue and b.id = k.id`,
      [venues, ids],
    )) as Array<{ venue: string; id: string; at: number; price: number | null }>;
    quotes = rows.map((r) => ({ venue: r.venue, id: r.id, at: Number(r.at), price: r.price == null ? null : Number(r.price) }));
  }
  changed += x.applyCloses(store, quotes, now);
  if (!changed) return "";
  store.at = now;
  await writeKv(sql, x.EXCHANGE_CLOSE_KEY, store);
  const caught = Object.values(store.games).filter((g) => Object.keys(g.close).length).length;
  return `; exchange closes ${caught} of ${Object.keys(store.games).length} games`;
}

// ---------------------------------------------------------------- closing-line value, read only (accuracy2)

/**
 * The closing-line value of both forward figures from the stored rows and the kept core (no outside request, no
 * write): /api/jobs?nfl=clv. `closes` counts played games whose kept core carries a closing line (core figures stored
 * before accuracy2 carry none until the next core read, at most six hours later).
 */
export async function readNflClv(deps: NflDeps = {}): Promise<{ coreAt: string | null; played: number; closes: number; model: import("./nfl-clv.ts").ClvSummary | null; anchored: import("./nfl-clv.ts").ClvSummary | null; placebo: { model: number; anchored: number } | null; exchange: Awaited<ReturnType<typeof readExchangeClv>> }> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const { clvPlacebo } = await import("./nfl-clv.ts");
  const core = await readKv<Kept<NflCore>>(sql, CORE_KEY);
  const results = core?.data?.results ?? [];
  const fwd = (await readKv<ForwardStore>(sql, FORWARD_KEY))?.rows ?? {};
  const anc = (await readKv<AnchoredStore>(sql, ANCHORED_KEY))?.rows ?? {};
  const modelRows = Object.values(fwd).map((r) => ({ id: r.id, season: r.season, week: r.week, market: r.market.home, figure: r.model.home }));
  const anchoredRows = Object.values(anc).map((r) => ({ id: r.id, season: r.season, week: r.week, market: r.market, figure: r.anchored }));
  return {
    coreAt: core?.at != null ? new Date(core.at).toISOString() : null,
    played: results.length,
    closes: results.filter((r) => r.close != null && Number.isFinite(r.close)).length,
    model: core?.data ? clvSummary("model", modelRows, results) : null,
    anchored: core?.data ? clvSummary("anchored", anchoredRows, results) : null,
    placebo: core?.data ? { model: clvPlacebo(modelRows, results), anchored: clvPlacebo(anchoredRows, results) } : null,
    exchange: await readExchangeClv(sql, fwd, anc),
  };
}

/**
 * bets11 (2026-12-21-bets11-nfl-exchange-closing-line): each figure against each exchange's own price written in the
 * game's forward row and that exchange's captured close. Described only; read only.
 */
async function readExchangeClv(sql: Sql, fwd: Record<string, ForwardRow>, anc: Record<string, AnchoredRow>) {
  const x = await import("./nfl-exchange-close.ts");
  const store = (await readKv<import("./nfl-exchange-close.ts").ExchangeCloseStore>(sql, x.EXCHANGE_CLOSE_KEY)) ?? { games: {} };
  store.games ??= {};
  const out: Array<import("./nfl-exchange-close.ts").ExchangeClvSummary & { placebo: number }> = [];
  for (const venue of x.EXCHANGE_VENUES) {
    const written = (id: string) => (fwd[id]?.[venue] ?? null) as number | null;
    const model = Object.values(fwd).map((r) => ({ id: r.id, season: r.season, week: r.week, written: written(r.id), figure: r.model.home }));
    const anchored = Object.values(anc).map((r) => ({ id: r.id, season: r.season, week: r.week, written: written(r.id), figure: r.anchored }));
    out.push({ ...x.exchangeClvSummary("model", venue, model, store), placebo: x.exchangeClvPlacebo(model, store, venue) });
    out.push({ ...x.exchangeClvSummary("anchored", venue, anchored, store), placebo: x.exchangeClvPlacebo(anchored, store, venue) });
  }
  const games = Object.values(store.games);
  return { registerId: x.EXCHANGE_CLV_ID, at: store.at != null ? new Date(store.at).toISOString() : null, games: games.length, withClose: { kalshi: games.filter((g) => g.close.kalshi).length, polymarket: games.filter((g) => g.close.polymarket).length }, summaries: out };
}
