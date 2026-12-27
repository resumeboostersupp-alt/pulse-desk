// Sources round 4 (owner 2026-12-08). Every reader here is a ReaderSpec (ingest/reader.ts) run through runReader: one
// host each, polite requests, a day's pause after any refusal and no retry, the last good copy kept on a failure, the
// shared quota taken BEFORE a keyed request (ingest/quota.ts, 80% of the provider's stated limit or less), quality
// checks before a read replaces the kept copy. Readers are asked ONLY by the collector's warm step (feeds lane, job
// "sources4"); page views read the kept copies (storeOnly). A read that brought something new is also written to the
// point-in-time store (store/pit.ts) with the time it could first have been known, so a later test replays only what
// was known on each day. Verdicts and terms per provider: research/sources4-verdicts.md and sources4/catalog.ts.
//
// Keys are read from the environment at request time, travel only in that request, and are never logged, stored or
// returned. A keyed reader with no key found is OFF: no request and no database read.
//
// Requests per day when everything is on (each reader's own count is beside it):
//   BALLDONTLIE 2 every 30 min while games are near, else every 6 h; tier check 2 a run until done, then weekly
//   Synoptic 1 every 15 min (96 a day, research only) | CFBD 2 every 12 h + 3 ratings a week
//   Gold-API 4 an hour | GISTEMP 1 a day | Climate Pulse 1 a day | EIA retail 1 every 12 h
//   funding history ≤6 a run while backfilling, then 0 | NBP ≤4 listings + ~9 small ranges every 6 h
//   OpenWeatherMap / WeatherAPI / Visual Crossing 9 a day each (one per station) | Marketstack 2 a day
//
// The unlock round (owner 2026-12-09: "Personal non commercial"; site-terms.ts): a source marked `personal` in the
// catalog is read only while SITE_NONCOMMERCIAL holds. New readers: Tomorrow.io 18 a day (ON: its key is saved);
// OFF until a key is found: Xweather 18 a day | MySportsFeeds ≤12 a day | GridIron Data 1 a day | Massive 8 a day |
// EODHD 8 a day | API-Ninjas 4 a day | TheSportsDB 4 a day. Storage limits that still apply are enforced by
// purgeLimited (sources4/unlock.ts KEEP_LIMIT_HOURS) on every run of the job.
import { FeedRefused, FEED_UA, keyOffText, safeFeed, type FeedDeps, type FeedView } from "./feed-cache.server.ts";
import { checks, runReader, type ReaderOut, type ReaderSpec } from "./ingest/reader.ts";
import { politeRequest } from "./polite-fetch.ts";
import { readSecret } from "./outside/keyed-sources.ts";
import { NBM_BUCKET, NBM_WINDOW, nbmFileUrl, nextRange, type Probe } from "./outside/nbm-text.ts";
import { STATIONS } from "./outside/nws.ts";
import { BLOCK_BYTES, wholeBlock } from "./bp5/nbm-read.server.ts";
import { lagRuleKnownAt, type KnownBasis, type Reading, type SeriesSpec } from "./store/pit.ts";
import { keyHealth, personalSources, PERSONAL_SENTENCE, s4ById, S4_SOURCES, type KeyHealth } from "./sources4/catalog.ts";
import {
  BDL_HOST, BDL_LADDER, bdlDays, bdlGamesUrl, bdlHeaders, bdlNextRungs, bdlTierLine, parseBdlGames, type BdlGame, type BdlTier,
  CFBD_HOST, cfbdLinesUrl, cfbdRatingsUrl, cfbdWpUrl, cfbReference, parseCfbdAllLines, parseCfbdRatings, parseCfbdWp, type CfbRef,
  SYNOPTIC_HOST, synopticUrl, parseSynoptic, type ObsDay, type S4Station, stdDay,
  OWM_HOST, owmUrl, parseOwm, WEATHERAPI_HOST, weatherApiUrl, parseWeatherApi, VC_HOST, vcUrl, parseVc, type DayForecast,
  nbpCycles, nbpHeadersIn, nbpListUrl, parseNbpBlock, parseNbpList, type NbpStation,
  GOLD_HOST, GOLD_METALS, goldUrl, parseGold, type SpotMetal,
  eiaRetailUrl, parseEiaRetail, EIA_RETAIL, type RetailWeek,
  GISTEMP_URL, parseGistemp, type MonthValue, ERA5_URL, parseEra5, type Era5Day,
  FUNDING_BOOKS, deribitFundingUrl, HL_INFO, hlFundingBody, krakenFundingUrl, parseFunding, wholeDayMeans, nextBackfillWindow,
  MARKETSTACK_HOST, MS_SYMBOLS, MS_CALLS_PER_DAY, parseMarketstackEod, type EodRow,
} from "./sources4/parse.ts";
import { cfbdSeason, type CfbdWeek } from "./outside/keyed-sources.ts";
import { SITE_NONCOMMERCIAL } from "./site-terms.ts";
import {
  KEEP_LIMIT_HOURS, overLimit,
  TOMORROW_HOST, tomorrowUrl, parseTomorrow, XWEATHER_HOST, xweatherUrl, parseXweather,
  MSF_HOST, msfBoxDue, msfBoxUrl, msfGamesUrl, msfHeaders, msfInjuriesUrl, msfMerge, parseMsfBox, parseMsfGames, parseMsfInjuries, type MsfGame, type MsfInjury,
  GRIDIRON_HOST, gridironHeaders, gridironPlayersUrl, parseGridPlayers, type GridPlayer,
  MASSIVE_HOST, lastWeekday, massiveBatch, massiveHeaders, massiveMinuteUrl, parseMassiveMinutes, type MinuteDay,
  EODHD_HOST, eodhdBatch, eodhdUrl, parseEodhd, type EodCheck,
  NINJAS_HOST, ninjasGamesUrl, ninjasHeaders, parseNinjaGames, type NinjaGame,
  TSDB_HOST, TSDB_LEAGUES, tsdbPastUrl, parseTsdbEvents, type TsdbEvent,
} from "./sources4/unlock.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const pause = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
/** A store write: the series and its readings. Tests hand in their own; the default writes to the database's store. */
export type Record4 = (spec: SeriesSpec, readings: Reading[], fetchedAt: string, opts?: { basis?: KnownBasis; knownAt?: (r: Reading) => string }) => Promise<number>;
export type S4Deps = FeedDeps & { env?: Record<string, string | undefined>; gapMs?: number; record?: Record4; /** Tests only: stands in for site-terms.ts SITE_NONCOMMERCIAL. */ nonCommercial?: boolean };

export const S4_STATIONS: readonly S4Station[] = STATIONS.map((s) => ({ id: s.id, lat: s.lat, lon: s.lon, tz: s.tz }));

/** A source read under personal-use terms is off the moment the site is marked commercial (SITE_NONCOMMERCIAL=0). */
const termsOff = (id: string, deps: S4Deps) => !!s4ById(id)?.personal && !(deps.nonCommercial ?? SITE_NONCOMMERCIAL);
const firstSecret = (names: readonly string[], deps: S4Deps): string | null => {
  for (const name of names) {
    // The owner's saved names mix cases ("Tomorrow_DATA"): a handed-in environment is searched without regard to case.
    const real = deps.env ? Object.keys(deps.env).find((k) => k.toLowerCase() === name.toLowerCase()) ?? name : name;
    const v = readSecret(real, deps.env);
    if (v) return v;
  }
  return null;
};
const keyOf = (id: string, deps: S4Deps): string | null => (termsOff(id, deps) ? null : firstSecret(s4ById(id)?.env ?? [], deps));
/** The second credential of a source that needs two (Xweather's secret). */
const alsoKeyOf = (id: string, deps: S4Deps): string | null => (termsOff(id, deps) ? null : firstSecret(s4ById(id)?.envAlso ?? [], deps));
export const TERMS_OFF_TEXT = "Off: this source is read under personal, non-commercial terms and the site is marked commercial (SITE_NONCOMMERCIAL=0).";
/** The switched-off text of a keyed reader: which names were looked for. Never a value. */
const offText = (id: string, deps: S4Deps = {}) => {
  const s = s4ById(id)!;
  if (termsOff(id, deps)) return TERMS_OFF_TEXT;
  const names = [...s.env, ...(s.envAlso ?? [])];
  return `No key found under ${names.join(", ")}. ${keyOffText([s.env[0]], s.signup ?? s.name)}`;
};

async function defaultRecord(sqlIn: Sql | undefined): Promise<Record4> {
  const [{ getSql }, pit] = await Promise.all([import("./db.ts"), import("./store/pit.server.ts")]);
  const sql = sqlIn ?? (await getSql());
  const seen = new Set<string>();
  return async (spec, readings, fetchedAt, opts) => {
    if (!readings.length) return 0;
    if (!seen.has(spec.seriesId)) {
      await pit.ensureSeries(sql, [spec]);
      seen.add(spec.seriesId);
    }
    return pit.recordReadings(sql, spec, readings, fetchedAt, opts);
  };
}
/** Store writes never fail a read: a store that cannot be reached leaves the kept copy as the only record. */
async function toStore(deps: S4Deps, write: (rec: Record4) => Promise<number>): Promise<number> {
  try {
    return await write(deps.record ?? (await defaultRecord(deps.sql)));
  } catch {
    return 0;
  }
}
const series = (seriesId: string, source: string, unit: string, frequency: SeriesSpec["frequency"], description: string, lagDays: number, lagNote: string, readerId: string): SeriesSpec => ({ seriesId, source, unit, frequency, description, publicationLag: { days: lagDays, note: lagNote }, readerId });
/** Whether a view was read from its host on this call (not served from the kept copy). */
const readNow = (v: FeedView<unknown>, at: number) => v.readAt != null && Date.parse(v.readAt) >= at - 1000 && !v.note && !v.off;
async function keptRows<Row>(spec: ReaderSpec<unknown, Row>, deps: S4Deps): Promise<Row[]> {
  if (deps.storeOnly) return [];
  return (await safeFeed(runReader({ ...spec, read: async () => null }, { ...deps, storeOnly: true }), spec.source)).data?.rows ?? [];
}
type View<Row> = FeedView<ReaderOut<Row>>;
/**
 * runReader takes ONE request from a reader's quota before a read. A read that makes more requests takes each further
 * one here first, so the counts on health are requests, not reads. False = the quota is spent: the read stops there.
 * With no database (tests, a local run) the reader's own cadence is the only guard, as in runReader.
 */
async function another(deps: S4Deps, quota: string, now: number): Promise<boolean> {
  if (deps.fetch || typeof process === "undefined" || !process.env?.DATABASE_URL) return true;
  const [{ getSql }, q] = await Promise.all([import("./db.ts"), import("./ingest/quota.server.ts")]);
  return (await q.takeQuota(deps.sql ?? (await getSql()), quota, now)).ok;
}

// ------------------------------------------------------------------ BALLDONTLIE
function bdlGamesSpec(deps: S4Deps, cadenceMs: number): ReaderSpec<unknown[], BdlGame> {
  const key = keyOf("balldontlie", deps);
  return {
    id: "balldontlie:games", key: "feed:s4-bdl-games", source: "BALLDONTLIE", host: BDL_HOST, lane: "feeds", cadenceMs, quota: "balldontlie", budgetMs: 12_000, timeoutMs: 6000,
    off: key ? null : offText("balldontlie"),
    read: async (get, now) => {
      const nba = await get(bdlGamesUrl("nba", bdlDays("nba", now)), { headers: bdlHeaders(key as string) });
      if (nba == null || !(await another(deps, "balldontlie", now))) return nba == null ? null : [nba, null];
      const nfl = await get(bdlGamesUrl("nfl", bdlDays("nfl", now)), { headers: bdlHeaders(key as string) });
      return [nba, nfl];
    },
    parse: (raw) => [...parseBdlGames(raw[0], "nba"), ...parseBdlGames(raw[1], "nfl")],
    checks: [
      checks.range<BdlGame>((g) => g.homeScore, 0, 250, "home scores"),
      checks.range<BdlGame>((g) => g.awayScore, 0, 250, "away scores"),
      checks.uniqueBy<BdlGame>((g) => `${g.league}:${g.id}`, "games"),
    ],
  };
}
/** Games are read every 30 minutes on a day with a game within 12 hours either side of now, else every 6 hours. */
export async function loadBdlGames(deps: S4Deps = {}): Promise<View<BdlGame>> {
  const now = deps.now ?? Date.now();
  const kept = await keptRows(bdlGamesSpec(deps, DAY) as never as ReaderSpec<unknown, BdlGame>, deps);
  const near = kept.some((g) => !g.final && g.start != null && Math.abs(Date.parse(g.start) - now) < 12 * HOUR);
  return runReader(bdlGamesSpec(deps, near ? 30 * MIN : 6 * HOUR), deps);
}

export type BdlTierRow = { id: string; what: string; tier: string; returned: boolean; at: string };
/**
 * The tier check: which paid endpoints the key returns, asked once each (two a run, cheapest tier first per league,
 * stopping a league at the first one not returned), then again weekly. A gated endpoint answers "not authorised"
 * (kept as "not returned"); a refusal (403/429) pauses this check for a day like any feed and is never retried.
 */
export async function loadBdlTier(deps: S4Deps = {}): Promise<View<BdlTierRow>> {
  const key = keyOf("balldontlie", deps);
  const base = { id: "balldontlie:tier", key: "feed:s4-bdl-tier", source: "BALLDONTLIE (tier check)", host: BDL_HOST, lane: "feeds" as const, quota: "balldontlie", budgetMs: 12_000, timeoutMs: 6000, off: key ? null : offText("balldontlie") };
  const probe: ReaderSpec<unknown, BdlTierRow> = { ...base, cadenceMs: 7 * DAY, read: async () => null, parse: () => [] };
  const old = await keptRows(probe, deps);
  const now = deps.now ?? Date.now();
  // A week-old check starts again from the top.
  const stale = old.length > 0 && old.every((r) => now - Date.parse(r.at) > 7 * DAY);
  const state: BdlTier = { asked: Object.fromEntries((stale ? [] : old).map((r) => [r.id, { at: r.at, returned: r.returned }])), done: false };
  const next = bdlNextRungs(state);
  return runReader<BdlTierRow[], BdlTierRow>({
    ...base,
    cadenceMs: next.length ? 30 * MIN : 7 * DAY,
    read: async (get, at) => {
      const rows: BdlTierRow[] = (stale ? [] : old).slice();
      for (const [i, r] of next.entries()) {
        if (i > 0 && !(await another(deps, "balldontlie", at))) break;
        const json = await get(`https://${BDL_HOST}${r.path(at)}`, { headers: bdlHeaders(key as string) });
        rows.push({ id: r.id, what: r.what, tier: r.tier, returned: json != null && Array.isArray((json as { data?: unknown }).data), at: new Date(at).toISOString() });
      }
      return rows.length ? rows : null;
    },
    parse: (raw) => raw,
  }, deps);
}
export const bdlTierFromRows = (rows: readonly BdlTierRow[]): BdlTier => ({ asked: Object.fromEntries(rows.map((r) => [r.id, { at: r.at, returned: r.returned }])), done: bdlNextRungs({ asked: Object.fromEntries(rows.map((r) => [r.id, { at: r.at, returned: r.returned }])), done: false }).length === 0 });

// ------------------------------------------------------------------ Synoptic (research only: never shown on a page)
export async function loadSynoptic(deps: S4Deps = {}): Promise<View<ObsDay>> {
  const key = keyOf("synoptic", deps);
  const at = deps.now ?? Date.now();
  const v = await runReader<unknown, ObsDay>({
    id: "synoptic:obs", key: "feed:s4-synoptic-obs", source: "Synoptic Data", host: SYNOPTIC_HOST, lane: "feeds", cadenceMs: 15 * MIN, quota: "synoptic", budgetMs: 10_000, timeoutMs: 8000,
    off: key ? null : offText("synoptic"),
    read: async (get) => {
      const json = await get(`${synopticUrl(S4_STATIONS.map((s) => s.id))}&token=${encodeURIComponent(key as string)}`);
      return json != null && parseSynoptic(json, S4_STATIONS, at).error == null ? json : null;
    },
    parse: (raw, now) => parseSynoptic(raw, S4_STATIONS, now).rows,
    checks: [checks.nonEmpty<ObsDay>(), checks.range<ObsDay>((r) => r.maxF, -60, 135, "highs")],
  }, deps);
  if (readNow(v, at) && v.data) {
    const fetchedAt = new Date(at).toISOString();
    await toStore(deps, async (rec) => {
      let n = 0;
      for (const r of v.data!.rows) {
        n += await rec(series(`synoptic:${r.station}:tmax-1d`, "Synoptic Data", "°F", "1d", `${r.station} highest reading of the standard-time day so far (research only)`, 0, "known as observed", "sources4/synoptic"), [{ periodStart: r.date, value: r.maxF }], fetchedAt);
        n += await rec(series(`synoptic:${r.station}:tmin-1d`, "Synoptic Data", "°F", "1d", `${r.station} lowest reading of the standard-time day so far (research only)`, 0, "known as observed", "sources4/synoptic"), [{ periodStart: r.date, value: r.minF }], fetchedAt);
      }
      return n;
    });
  }
  return v;
}

// ------------------------------------------------------------------ CollegeFootballData: reference chance per game
export type CfbRefRow = CfbRef & { week: number; season: number };
type CfbRaw = { lines: unknown; wp: unknown; elo: unknown; sp: unknown; fpi: unknown; week: CfbdWeek; season: number; ratingsAt: string | null };
export async function loadCfbReference(deps: S4Deps = {}): Promise<View<CfbRefRow>> {
  const key = keyOf("cfbd", deps);
  const at = deps.now ?? Date.now();
  const season = cfbdSeason(at);
  type Ratings = { elo: Array<{ team: string; value: number }>; sp: Array<{ team: string; value: number }>; fpi: Array<{ team: string; value: number }> };
  const box: { ratings: Ratings | null } = { ratings: null };
  const v = await runReader<CfbRaw, CfbRefRow>({
    id: "cfbd:reference", key: "feed:s4-cfbd-ref", source: "CollegeFootballData", host: CFBD_HOST, lane: "feeds", cadenceMs: 12 * HOUR, quota: "cfbd", budgetMs: 20_000, timeoutMs: 7000,
    off: key ? null : offText("cfbd"),
    read: async (get) => {
      // The week comes from the kept calendar read (feed:cfbd, keyed-sources.server.ts): no extra request.
      const { loadCollegeFootball } = await import("./keyed-sources.server.ts");
      const cal = await safeFeed(loadCollegeFootball({ ...deps, storeOnly: true }), "CollegeFootballData");
      const week = cal.data?.week ?? null;
      if (!week) return null;
      const headers = { Authorization: `Bearer ${key}` };
      const lines = await get(cfbdLinesUrl(season, week.week, week.seasonType), { headers });
      if (lines == null) return null;
      const wp = !(await another(deps, "cfbd", at)) ? null : await get(cfbdWpUrl(season, week.week, week.seasonType), { headers });
      // Ratings move once a week: asked on Tuesdays (UTC) only, three requests; otherwise the kept Elo is not re-read.
      const tuesday = new Date(at).getUTCDay() === 2;
      const rating = async (kind: "elo" | "sp" | "fpi") => (tuesday && (await another(deps, "cfbd", at)) ? get(cfbdRatingsUrl(kind, season), { headers }) : null);
      const [elo, sp, fpi] = [await rating("elo"), await rating("sp"), await rating("fpi")];
      return { lines, wp, elo, sp, fpi, week, season, ratingsAt: tuesday ? new Date(at).toISOString() : null };
    },
    parse: (raw) => {
      const elo = parseCfbdRatings(raw.elo, "elo");
      if (raw.ratingsAt) box.ratings = { elo, sp: parseCfbdRatings(raw.sp, "sp"), fpi: parseCfbdRatings(raw.fpi, "fpi") };
      return cfbReference(parseCfbdAllLines(raw.lines), new Map(elo.map((r) => [r.team, r.value])), parseCfbdWp(raw.wp)).map((r) => ({ ...r, week: raw.week.week, season: raw.season }));
    },
    checks: [checks.range<CfbRefRow>((r) => r.pRef, 0.001, 0.999, "reference chances"), checks.uniqueBy<CfbRefRow>((r) => `${r.away}@${r.home}`, "games")],
  }, deps);
  const r = box.ratings;
  if (readNow(v, at) && r) {
    const fetchedAt = new Date(at).toISOString();
    await toStore(deps, async (rec) => {
      let n = 0;
      for (const [kind, rows] of [["elo", r.elo], ["sp", r.sp], ["fpi", r.fpi]] as const) for (const x of rows) n += await rec(series(`cfbd:${x.team}:${kind}-1w`, "CollegeFootballData", "rating points", "1w", `${x.team} ${kind.toUpperCase()} rating, as read each Tuesday`, 0, "known when read", "sources4/cfbd"), [{ periodStart: isoDay(at), value: x.value }], fetchedAt);
      return n;
    });
  }
  return v;
}

// ------------------------------------------------------------------ Gold-API (keyless)
export async function loadSpotMetals(deps: S4Deps = {}): Promise<View<SpotMetal>> {
  const at = deps.now ?? Date.now();
  const gap = Math.max(0, deps.gapMs ?? 400);
  const v = await runReader<unknown[], SpotMetal>({
    id: "gold-api:spot", key: "feed:s4-gold-api", source: "Gold-API", host: GOLD_HOST, lane: "feeds", cadenceMs: HOUR, quota: "gold-api", budgetMs: 12_000, timeoutMs: 5000,
    read: async (get) => {
      const out: unknown[] = [];
      for (const m of GOLD_METALS) {
        if (out.length && !(await another(deps, "gold-api", at))) break;
        if (out.length) await pause(gap);
        out.push(await get(goldUrl(m.symbol)));
      }
      return out.some((x) => x != null) ? out : null;
    },
    parse: (raw, now) => GOLD_METALS.map((m, i) => parseGold(raw[i], m.symbol, now)).filter((x): x is SpotMetal => x != null),
    // A stale stamp is flagged, not hidden: the operator publishes no source for its prices.
    checks: [checks.nonEmpty<SpotMetal>(), { id: "fresh", level: "warn", test: (rows) => (rows.some((r) => at - Date.parse(r.at) > 3 * DAY) ? "a price stamped more than three days ago" : null) }],
  }, deps);
  // One stored figure a day: the first read at or after 21:00 UTC (after the New York close), never rewritten that day.
  if (readNow(v, at) && v.data && new Date(at).getUTCHours() >= 21) {
    const fetchedAt = new Date(at).toISOString();
    await toStore(deps, async (rec) => {
      let n = 0;
      for (const m of v.data!.rows) if (at - Date.parse(m.at) < DAY) n += await rec(series(`goldapi:${m.symbol}:spot-1d`, "Gold-API", "USD per troy ounce", "1d", `${m.name} spot, the first read at or after 21:00 UTC`, 0, "known when read", "sources4/gold-api"), [{ periodStart: isoDay(at), value: m.usd }], fetchedAt, { basis: "fetched", knownAt: () => fetchedAt });
      return n;
    });
  }
  return v;
}

// ------------------------------------------------------------------ EIA weekly retail gasoline and diesel
export async function loadEiaRetail(deps: S4Deps = {}): Promise<View<RetailWeek>> {
  const key = keyOf("eia-retail", deps);
  const at = deps.now ?? Date.now();
  const v = await runReader<unknown, RetailWeek>({
    id: "eia:retail-fuel", key: "feed:s4-eia-retail", source: "US Energy Information Administration", host: "api.eia.gov", lane: "feeds", cadenceMs: 12 * HOUR, budgetMs: 12_000, timeoutMs: 9000,
    off: key ? null : offText("eia-retail"),
    read: async (get) => get(`${eiaRetailUrl()}&api_key=${encodeURIComponent(key as string)}`),
    parse: (raw) => parseEiaRetail(raw),
    checks: [checks.nonEmpty<RetailWeek>(), checks.uniqueBy<RetailWeek>((r) => `${r.series}:${r.week}`, "weeks")],
  }, deps);
  if (readNow(v, at) && v.data) {
    const fetchedAt = new Date(at).toISOString();
    await toStore(deps, async (rec) => {
      let n = 0;
      for (const s of EIA_RETAIL) n += await rec(series(s.id, "US Energy Information Administration", "USD per gallon", "1w", `${s.name}, weekly retail average (Monday survey)`, 0, "released the survey Monday at about 17:00 Eastern", "sources4/eia-retail"), v.data!.rows.filter((r) => r.seriesId === s.id).map((r) => ({ periodStart: r.week, value: r.usdPerGallon, releasedAt: r.releasedAt })), fetchedAt);
      return n;
    });
  }
  return v;
}

// ------------------------------------------------------------------ global temperature: GISTEMP and Climate Pulse
export async function loadGistemp(deps: S4Deps = {}): Promise<View<MonthValue>> {
  const at = deps.now ?? Date.now();
  const v = await runReader<string, MonthValue>({
    id: "nasa:gistemp", key: "feed:s4-gistemp", source: "NASA GISS (GISTEMP v4)", host: "data.giss.nasa.gov", lane: "feeds", cadenceMs: DAY, conditional: true, budgetMs: 12_000, timeoutMs: 9000,
    read: async (get) => {
      const csv = await get(GISTEMP_URL, { as: "text" });
      return typeof csv === "string" ? csv : null;
    },
    parse: (raw) => parseGistemp(raw),
    checks: [{ id: "rows", level: "reject", test: (rows) => (rows.length >= 1500 ? null : `only ${rows.length} months (the table starts in 1880)`) }],
  }, deps);
  if (readNow(v, at) && v.data) {
    const fetchedAt = new Date(at).toISOString();
    // Every month is offered to the store on every read: NASA rewrites past months, and a changed value becomes a new
    // revision known from this read. History first stored today is known "when read", never earlier (no look-ahead).
    await toStore(deps, (rec) => rec(series("gistemp:global:anomaly-1mo", "NASA GISS (GISTEMP v4)", "°C against 1951-1980", "1mo", "Global land-ocean temperature anomaly, monthly; every revision kept from 2026-12", 10, "published about the 10th of the next month; rewritten each release", "sources4/gistemp"), v.data!.rows.map((r) => ({ periodStart: r.month, value: r.value })), fetchedAt));
  }
  return v;
}
export async function loadEra5(deps: S4Deps = {}): Promise<View<Era5Day>> {
  const at = deps.now ?? Date.now();
  const v = await runReader<string, Era5Day>({
    id: "c3s:era5-daily", key: "feed:s4-era5-daily", source: "Copernicus Climate Change Service (Climate Pulse, ERA5)", host: "sites.ecmwf.int", lane: "feeds", cadenceMs: DAY, conditional: true, budgetMs: 20_000, timeoutMs: 15_000,
    read: async (get) => {
      const csv = await get(ERA5_URL, { as: "text" });
      return typeof csv === "string" ? csv : null;
    },
    // The last 800 days are kept and offered to the store (older days are final and never change).
    parse: (raw) => parseEra5(raw).slice(-800),
    checks: [{ id: "rows", level: "reject", test: (rows) => (rows.length >= 300 ? null : `only ${rows.length} days`) }],
  }, deps);
  if (readNow(v, at) && v.data) {
    const fetchedAt = new Date(at).toISOString();
    await toStore(deps, async (rec) => (await rec(series("era5:global:t2m-1d", "Copernicus Climate Change Service (ERA5)", "°C", "1d", "Global mean 2 m air temperature, daily; preliminary days are revised when final", 2, "posted about two days later", "sources4/era5"), v.data!.rows.map((r) => ({ periodStart: r.date, value: r.t })), fetchedAt))
      + (await rec(series("era5:global:t2m-anomaly-1d", "Copernicus Climate Change Service (ERA5)", "°C against 1991-2020", "1d", "Global mean 2 m air temperature anomaly, daily", 2, "posted about two days later", "sources4/era5"), v.data!.rows.map((r) => ({ periodStart: r.date, value: r.anomaly })), fetchedAt)));
  }
  return v;
}

// ------------------------------------------------------------------ funding history backfill (three venues, hosts already read)
export type BackfillRow = { seriesId: string; venue: string; doneBack: string | null; complete: boolean; days: number; firstDay: string | null };
export const FUNDING_KEY = { deribit: "feed:s4-funding-deribit", hyperliquid: "feed:s4-funding-hyperliquid", kraken: "feed:s4-funding-kraken" } as const;
const SPAN_DAYS: Record<string, number> = { deribit: 30, hyperliquid: 20, kraken: 4000 };
/**
 * One window per book per run, going back from today to the venue's start, then nothing. Whole UTC days only; each
 * day's known time is its own end (funding is public as it accrues), marked 'lag-rule'. One reader per host: the three
 * venues are three specs sharing the step.
 */
export async function loadFundingBackfill(venue: "deribit" | "hyperliquid" | "kraken", deps: S4Deps = {}): Promise<View<BackfillRow>> {
  const books = FUNDING_BOOKS.filter((b) => b.venue === venue);
  const at = deps.now ?? Date.now();
  const base = { id: `${venue}:funding-backfill`, key: FUNDING_KEY[venue], source: `${venue === "deribit" ? "Deribit" : venue === "hyperliquid" ? "Hyperliquid" : "Kraken Futures"} funding history`, host: books[0].host, lane: "feeds" as const, budgetMs: 15_000, timeoutMs: 9000 };
  const old = await keptRows<BackfillRow>({ ...base, cadenceMs: DAY, read: async () => null, parse: () => [] }, deps);
  const allDone = old.length === books.length && old.every((r) => r.complete);
  const fresh = new Map<string, Array<[string, number]>>();
  const v = await runReader<BackfillRow[], BackfillRow>({
    ...base,
    // Done: nothing more is asked; the kept record is re-stamped every 6 hours so the feed check sees it accounted for.
    cadenceMs: allDone ? 6 * HOUR : 30 * MIN,
    read: async (get) => {
      if (allDone) return old;
      const rows: BackfillRow[] = [];
      let asked = 0;
      for (const b of books) {
        const prev = old.find((r) => r.seriesId === b.seriesId) ?? { seriesId: b.seriesId, venue, doneBack: null, complete: false, days: 0, firstDay: null };
        const win = prev.complete ? null : nextBackfillWindow(b.start, prev.doneBack, at, SPAN_DAYS[venue]);
        if (!win) {
          rows.push({ ...prev, complete: true });
          continue;
        }
        if (asked++) await pause(Math.max(0, deps.gapMs ?? 1100));
        const json = venue === "deribit" ? await get(deribitFundingUrl(b.symbol, win.from, win.to)) : venue === "hyperliquid" ? await get(HL_INFO, { method: "POST", body: hlFundingBody(b.symbol, win.from, win.to) }) : await get(krakenFundingUrl(b.symbol));
        if (json == null) {
          rows.push(prev);
          continue;
        }
        const days = wholeDayMeans(parseFunding(venue, json), at);
        fresh.set(b.seriesId, days);
        // Kraken answers its whole history at once; the others move their mark back one window (an empty window still moves it).
        const doneBack = venue === "kraken" ? b.start : isoDay(win.from);
        rows.push({ seriesId: b.seriesId, venue, doneBack, complete: doneBack <= b.start, days: prev.days + days.length, firstDay: days[0]?.[0] ?? prev.firstDay });
      }
      return rows;
    },
    parse: (raw) => raw,
  }, deps);
  if (readNow(v, at) && fresh.size) {
    const fetchedAt = new Date(at).toISOString();
    await toStore(deps, async (rec) => {
      let n = 0;
      for (const b of books) {
        const days = fresh.get(b.seriesId);
        if (days?.length) n += await rec(series(b.seriesId, base.source, b.unit, "1d", `${b.symbol} perpetual funding, mean of the hourly rates over the UTC day`, 0, "known at the day's end, 00:00 UTC", `sources4/funding-${venue}`), days.map(([d, val]) => ({ periodStart: d, value: val })), fetchedAt, { basis: "lag-rule", knownAt: (r) => lagRuleKnownAt(r.periodStart, 0) });
      }
      return n;
    });
  }
  return v;
}

// ------------------------------------------------------------------ NBM probabilistic bulletin (NBP)
export type NbpRow = NbpStation & { offset: number | null; file: string };
const NBP_MAX_RANGES = 80;
const RAW_FETCH: typeof fetch = (...a: Parameters<typeof fetch>) => fetch(...a);
/**
 * The station blocks of one NBP bulletin, found with the caller's byte-range reader (src7, register
 * 2026-12-27-src7-s4-nbm-percentiles-input-amendment). The kept offset is tried first (a 24 KB window), then a binary
 * search of small ranges (outside/nbm-text.ts nextRange). A block is kept only whole: bp6's wholeBlock (the next
 * station's header follows it in the range, or the range reaches the file's end); otherwise, once the header's offset is
 * known, BLOCK_BYTES are read from it, one more range under the same cap. Before src7 the reader kept text.slice(header)
 * to the range's end, so a header found in the last ~3.7 KB of a range was cut before its TXN rows and the station was
 * never kept (bp6, research/bp6/audit.md section 1). Pure apart from `range`.
 */
export async function nbpBlocks(range: (from: number, to: number) => Promise<string | null>, size: number, ids: readonly string[], old: ReadonlyArray<{ id: string; offset: number | null }>, opts: { maxRanges: number; deadline: number; now?: () => number }): Promise<Array<NbpStation & { offset: number | null }>> {
  const now = opts.now ?? Date.now;
  const probes: Probe[] = [];
  const rows: Array<NbpStation & { offset: number | null }> = [];
  let used = 0;
  for (const id of ids) {
    let block: string | null = null;
    let offset: number | null = null;
    const guess = old.find((r) => r.id === id)?.offset;
    if (guess != null && used < opts.maxRanges) {
      used++;
      const from = Math.max(0, guess - 12_000);
      const text = await range(from, Math.min(size - 1, guess + 12_000));
      const hs = text ? nbpHeadersIn(text) : [];
      const h = hs.find((x) => x.id === id);
      if (text && h) {
        offset = from + h.at;
        block = wholeBlock(text, h.at, from, size);
      } else for (const x of hs) probes.push({ at: from + x.at, id: x.id });
    }
    while (!block && offset == null && used < opts.maxRanges && now() < opts.deadline) {
      const r = nextRange(id, probes, size);
      if ("found" in r) {
        offset = r.found;
        break;
      }
      used++;
      const text = await range(r.from, r.to);
      if (!text) break;
      const hs = nbpHeadersIn(text);
      for (const x of hs) probes.push({ at: r.from + x.at, id: x.id });
      const h = hs.find((x) => x.id === id);
      if (h) {
        offset = r.from + h.at;
        block = wholeBlock(text, h.at, r.from, size);
      } else if (r.to - r.from > NBM_WINDOW + 1 || !hs.length) break;
    }
    // The header is located but no range held the whole block: read the block from its header.
    if (!block && offset != null && used < opts.maxRanges && now() < opts.deadline) {
      used++;
      const text = await range(offset, Math.min(size - 1, offset + BLOCK_BYTES - 1));
      const h = text ? nbpHeadersIn(text).find((x) => x.id === id && x.at === 0) : null;
      if (text && h) block = wholeBlock(text, 0, offset, size) ?? text;
    }
    const parsed = block ? parseNbpBlock(block, id) : null;
    if (parsed) rows.push({ ...parsed, offset });
  }
  return rows;
}

export async function loadNbp(deps: S4Deps = {}): Promise<View<NbpRow>> {
  const at = deps.now ?? Date.now();
  const host = new URL(NBM_BUCKET).host;
  const base = { id: "noaa:nbm-nbp", key: "feed:s4-nbm-nbp", source: "NOAA National Blend of Models, probabilistic bulletin (AWS open data)", host, lane: "feeds" as const, cadenceMs: 6 * HOUR, budgetMs: 25_000, timeoutMs: 6000 };
  const old = await keptRows<NbpRow>({ ...base, read: async () => null, parse: () => [] }, deps);
  const ids = [...new Set(S4_STATIONS.map((s) => s.id))].sort();
  const fetchImpl = deps.fetch ?? RAW_FETCH;
  const v = await runReader<NbpRow[], NbpRow>({
    ...base,
    read: async (get) => {
      const deadline = Date.now() + base.budgetMs - 500;
      let file: { key: string; size: number } | null = null;
      for (const c of nbpCycles(at)) {
        const xml = await get(nbpListUrl(NBM_BUCKET, c.day, c.hour), { as: "text", headers: { Accept: "application/xml" } });
        file = typeof xml === "string" ? parseNbpList(xml) : null;
        if (file) break;
      }
      if (!file) return null;
      if (old.length && old.every((r) => r.file === file!.key)) return old;
      const range = async (from: number, to: number): Promise<string | null> => {
        const out = await politeRequest(fetchImpl as never, nbmFileUrl(file!.key), { headers: { "User-Agent": FEED_UA, Range: `bytes=${from}-${to}` }, timeoutMs: base.timeoutMs, deadline, partial: true }, (res) => res.text(), { shareHolds: false });
        if (out.kind === "refused") throw new FeedRefused(out.status, out.host);
        return out.kind === "ok" ? out.value : null;
      };
      // Each cycle's file lists the same stations in the same order at nearly the same offsets: the kept offset is
      // tried first (one small range), then a binary search of small ranges, as the NBS reader does.
      // src7 (register 2026-12-27-src7-s4-nbm-percentiles-input-amendment): the search is nbpBlocks (above loadNbp), which keeps a
      // station's block only whole (bp6's wholeBlock) and otherwise reads BLOCK_BYTES from the located header.
      const rows: NbpRow[] = (await nbpBlocks(range, file.size, ids, old, { maxRanges: NBP_MAX_RANGES, deadline })).map((r) => ({ ...r, file: file!.key }));
      if (!rows.length) return null;
      // A station not reached this run keeps its last bulletin (each row names its own cycle and file).
      for (const o of old) if (!rows.some((x) => x.id === o.id)) rows.push(o);
      return rows.sort((a, b) => a.id.localeCompare(b.id));
    },
    parse: (raw) => raw,
    checks: [checks.nonEmpty<NbpRow>()],
  }, deps);
  if (readNow(v, at) && v.data) {
    const fetchedAt = new Date(at).toISOString();
    await toStore(deps, async (rec) => {
      let n = 0;
      for (const st of v.data!.rows) {
        const tz = S4_STATIONS.find((s) => s.id === st.id)?.tz ?? "America/New_York";
        // Stored: the forecast for TOMORROW (the station's standard-time day after the cycle), one row per cycle day.
        const target = isoDay(Date.parse(`${stdDay(Date.parse(st.cycle), tz)}T00:00:00Z`) + DAY);
        for (const t of st.temps.filter((x) => x.date === target)) {
          for (const [q, val] of [["p10", t.p10], ["p50", t.p50], ["p90", t.p90]] as const) {
            if (val != null) n += await rec(series(`nbp:${st.id}:${t.kind}-${q}-d1-1d`, "NOAA National Blend of Models (NBP)", "°F", "1d", `${st.id} daily ${t.kind}, ${q.slice(1)}th percentile, forecast the day before`, 0, "known at the cycle's posting, read within hours", "sources4/nbm-nbp"), [{ periodStart: t.date, value: val }], fetchedAt);
          }
        }
      }
      return n;
    });
  }
  return v;
}

// ------------------------------------------------------------------ three extra forecasts (keyed, OFF until a key is found)
type FcId = "openweathermap" | "weatherapi" | "visual-crossing" | "tomorrow-io" | "xweather";
const FC: Record<FcId, { key: string; source: string; host: string; url: (s: S4Station) => string; withKey: (url: string, key: string, also: string | null) => string; parse: (json: unknown, s: S4Station) => DayForecast[]; store: string | null; two?: boolean }> = {
  // Unlock round. Tomorrow.io bars storing its unaltered feed and Xweather bars caching past the answer's own cache
  // headers: neither is written to the store, and purgeLimited drops their working copies after 24 hours.
  "tomorrow-io": { key: "feed:s4-tomorrow-forecast", source: "Tomorrow.io", host: TOMORROW_HOST, url: tomorrowUrl, withKey: (u, k) => `${u}&apikey=${encodeURIComponent(k)}`, parse: parseTomorrow, store: null },
  xweather: { key: "feed:s4-xweather-forecast", source: "Xweather", host: XWEATHER_HOST, url: xweatherUrl, withKey: (u, k, also) => `${u}&client_id=${encodeURIComponent(k)}&client_secret=${encodeURIComponent(also ?? "")}`, parse: parseXweather, store: null, two: true },
  openweathermap: { key: "feed:s4-owm-forecast", source: "OpenWeatherMap", host: OWM_HOST, url: owmUrl, withKey: (u, k) => `${u}&appid=${encodeURIComponent(k)}`, parse: parseOwm, store: "owm" },
  // WeatherAPI.com allows a forecast to be kept 24 hours at most: nothing of it is written to the store.
  weatherapi: { key: "feed:s4-weatherapi-forecast", source: "WeatherAPI.com", host: WEATHERAPI_HOST, url: weatherApiUrl, withKey: (u, k) => `${u}&key=${encodeURIComponent(k)}`, parse: parseWeatherApi, store: null },
  "visual-crossing": { key: "feed:s4-vc-forecast", source: "Visual Crossing", host: VC_HOST, url: vcUrl, withKey: (u, k) => `${u}&key=${encodeURIComponent(k)}`, parse: parseVc, store: "vc" },
};
export async function loadExtraForecast(id: FcId, deps: S4Deps = {}): Promise<View<DayForecast>> {
  const f = FC[id];
  const also = f.two ? alsoKeyOf(id, deps) : null;
  const key = f.two && !also ? null : keyOf(id, deps);
  const at = deps.now ?? Date.now();
  const gap = Math.max(0, deps.gapMs ?? 1300);
  const v = await runReader<Array<[S4Station, unknown]>, DayForecast>({
    id: `${id}:forecast`, key: f.key, source: f.source, host: f.host, lane: "feeds", cadenceMs: 12 * HOUR, budgetMs: 25_000, timeoutMs: 6000,
    off: key ? null : offText(id, deps),
    read: async (get, now) => {
      const out: Array<[S4Station, unknown]> = [];
      for (const s of S4_STATIONS) {
        // One request per station, each taken from the quota first; a spent quota ends the run with what was read.
        if (!(await another(deps, id, now))) break;
        if (out.length) await pause(gap);
        const json = await get(f.withKey(f.url(s), key as string, also));
        if (json != null) out.push([s, json]);
      }
      return out.length ? out : null;
    },
    parse: (raw) => raw.flatMap(([s, json]) => f.parse(json, s)),
    checks: [checks.nonEmpty<DayForecast>(), checks.range<DayForecast>((r) => r.highF, -60, 135, "highs"), checks.range<DayForecast>((r) => (r.highF != null && r.lowF != null ? r.highF - r.lowF : null), 0, 90, "high minus low")],
  }, deps);
  if (readNow(v, at) && v.data && f.store) {
    const fetchedAt = new Date(at).toISOString();
    await toStore(deps, async (rec) => {
      let n = 0;
      for (const s of S4_STATIONS) {
        const target = isoDay(Date.parse(`${stdDay(at, s.tz)}T00:00:00Z`) + DAY);
        const row = v.data!.rows.find((r) => r.station === s.id && r.date === target);
        if (!row) continue;
        for (const [kind, val] of [["high", row.highF], ["low", row.lowF]] as const) if (val != null) n += await rec(series(`${f.store}:${s.id}:${kind}-fcst-d1-1d`, f.source, "°F", "1d", `${s.id} daily ${kind} forecast made the day before`, 0, "known when read", `sources4/${id}`), [{ periodStart: target, value: val }], fetchedAt);
      }
      return n;
    });
  }
  return v;
}

// ------------------------------------------------------------------ Marketstack (paid plan since 2026-12-09)
// This reader no longer asks Marketstack anything: the foreign listings are in the Marketstack step's own work list
// (marketstack.server.ts), where every request is counted against the month's hard stop. Here the kept copy is filled
// from that step's store, so the page that reads this copy is unchanged and no request escapes the count.
export type MsRow = EodRow & { readAt: string };
export async function loadMarketstack(deps: S4Deps = {}): Promise<View<MsRow>> {
  const key = keyOf("marketstack", deps);
  const base = { id: "marketstack:eod", key: "feed:s4-marketstack-eod", source: "Marketstack, end of day", host: MARKETSTACK_HOST, lane: "feeds" as const, cadenceMs: Math.floor(DAY / MS_CALLS_PER_DAY), budgetMs: 15_000, timeoutMs: 12_000, off: key ? null : offText("marketstack", deps) };
  const old = key ? await keptRows<MsRow>({ ...base, read: async () => null, parse: () => [] }, deps) : [];
  return runReader<unknown, MsRow>({
    ...base,
    // The call index is the half-day count since the epoch: every listing comes round before any repeats.
    read: async () => {
      const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
      const rows = await sql<{ symbol: string; date: string; close: number; volume: number | null }>`select distinct on (symbol) symbol, day::text as date, close, volume from marketstack_eod where symbol = any(${[...MS_SYMBOLS]}::text[]) order by symbol, day desc`.catch(() => []);
      return { data: rows.map((r) => ({ ...r, exchange: r.symbol.split(".")[1] ?? null })) };
    },
    parse: (raw, now) => {
      const got = parseMarketstackEod(raw).map((r) => ({ ...r, readAt: new Date(now).toISOString() }));
      return [...old.filter((o) => !got.some((g) => g.symbol === o.symbol)), ...got].sort((a, b) => a.symbol.localeCompare(b.symbol));
    },
    checks: [checks.uniqueBy<MsRow>((r) => r.symbol, "listings")],
  }, deps);
}


// ================================================================== the unlock round (owner 2026-12-09: "Personal non commercial")
// Every reader below keeps its rows for the site's own models and research and is shown on no page (the catalog's
// display is "internal"): each provider's terms allow personal use and bar passing the data on, or say nothing of it.

// ------------------------------------------------------------------ MySportsFeeds: NFL games with box scores, and injuries
const MSF_BOX_PER_RUN = 3;
/**
 * One request for the nine days of games, then up to three box scores of finished games not kept yet (oldest first),
 * each taken from the quota first. A box score, once kept, is never asked again. Read every 6 hours: at most 16
 * requests a day, 12 on a usual one.
 */
export async function loadMsfGames(deps: S4Deps = {}): Promise<View<MsfGame>> {
  const key = keyOf("mysportsfeeds", deps);
  const base = { id: "mysportsfeeds:games", key: "feed:s4-msf-games", source: "MySportsFeeds", host: MSF_HOST, lane: "feeds" as const, cadenceMs: 6 * HOUR, quota: "mysportsfeeds", budgetMs: 24_000, timeoutMs: 6000, off: key ? null : offText("mysportsfeeds", deps) };
  const old = key ? await keptRows<MsfGame>({ ...base, read: async () => null, parse: () => [] }, deps) : [];
  const gap = Math.max(0, deps.gapMs ?? 1500);
  return runReader<MsfGame[], MsfGame>({
    ...base,
    read: async (get, now) => {
      const headers = msfHeaders(key as string);
      const json = await get(msfGamesUrl(now), { headers });
      if (json == null) return null;
      const games = msfMerge(parseMsfGames(json), old);
      if (!games.length) return null;
      for (const g of msfBoxDue(games, MSF_BOX_PER_RUN)) {
        if (!(await another(deps, "mysportsfeeds", now))) break;
        await pause(gap);
        g.box = parseMsfBox(await get(msfBoxUrl(g.key), { headers }), g, new Date(now).toISOString());
      }
      return games;
    },
    parse: (raw) => raw,
    checks: [checks.nonEmpty<MsfGame>(), checks.uniqueBy<MsfGame>((g) => String(g.id), "games"), checks.range<MsfGame>((g) => g.homeScore, 0, 100, "home scores"), checks.range<MsfGame>((g) => g.awayScore, 0, 100, "away scores")],
  }, deps);
}
export async function loadMsfInjuries(deps: S4Deps = {}): Promise<View<MsfInjury>> {
  const key = keyOf("mysportsfeeds", deps);
  return runReader<unknown, MsfInjury>({
    id: "mysportsfeeds:injuries", key: "feed:s4-msf-injuries", source: "MySportsFeeds (injuries)", host: MSF_HOST, lane: "feeds", cadenceMs: 12 * HOUR, quota: "mysportsfeeds", budgetMs: 10_000, timeoutMs: 8000,
    off: key ? null : offText("mysportsfeeds", deps),
    read: async (get) => get(msfInjuriesUrl(), { headers: msfHeaders(key as string) }),
    parse: (raw) => parseMsfInjuries(raw),
    checks: [checks.nonEmpty<MsfInjury>(), checks.uniqueBy<MsfInjury>((p) => String(p.id), "players")],
  }, deps);
}

// ------------------------------------------------------------------ GridIron Data: each player's injury status, once a day
export async function loadGridiron(deps: S4Deps = {}): Promise<View<GridPlayer>> {
  const key = keyOf("gridiron", deps);
  return runReader<unknown, GridPlayer>({
    id: "gridiron:players", key: "feed:s4-gridiron-players", source: "GridIron Data", host: GRIDIRON_HOST, lane: "feeds", cadenceMs: DAY, quota: "gridiron", budgetMs: 12_000, timeoutMs: 10_000,
    off: key ? null : offText("gridiron", deps),
    read: async (get) => get(gridironPlayersUrl(), { headers: gridironHeaders(key as string) }),
    parse: (raw) => parseGridPlayers(raw),
    checks: [checks.nonEmpty<GridPlayer>(), checks.uniqueBy<GridPlayer>((p) => p.id, "players")],
  }, deps);
}

/** A reader that asks a few names a run in rotation and keeps the newest row per name beside the older ones. */
async function rotating<Row>(id: string, deps: S4Deps, spec: { readerId: string; key: string; source: string; host: string; cadenceMs: number; names: (runIndex: number) => string[]; ask: (get: Parameters<ReaderSpec<unknown, Row>["read"]>[0], name: string, now: number, key: string) => Promise<Row[]>; rowKey: (r: Row) => string; keep: number; gapMs: number }): Promise<View<Row>> {
  const key = keyOf(id, deps);
  const base = { id: spec.readerId, key: spec.key, source: spec.source, host: spec.host, lane: "feeds" as const, cadenceMs: spec.cadenceMs, quota: id, budgetMs: 24_000, timeoutMs: 6000, off: key ? null : offText(id, deps) };
  const old = key ? await keptRows<Row>({ ...base, read: async () => null, parse: () => [] }, deps) : [];
  const gap = Math.max(0, deps.gapMs ?? spec.gapMs);
  return runReader<Row[], Row>({
    ...base,
    read: async (get, now) => {
      const got: Row[] = [];
      let asked = 0;
      for (const name of spec.names(Math.floor(now / spec.cadenceMs))) {
        // runReader took the first request from the quota; each further one is taken here.
        if (asked && !(await another(deps, id, now))) break;
        if (asked++) await pause(gap);
        got.push(...(await spec.ask(get, name, now, key as string)));
      }
      if (!got.length) return null;
      // One row per key: the later answer wins (a game listed on two days), then the kept rows not read this time.
      const fresh = [...new Map(got.map((r) => [spec.rowKey(r), r])).values()];
      const seen = new Set(fresh.map(spec.rowKey));
      return [...fresh, ...old.filter((o) => !seen.has(spec.rowKey(o)))].slice(0, spec.keep);
    },
    parse: (raw) => raw,
    checks: [checks.nonEmpty<Row>(), checks.uniqueBy<Row>(spec.rowKey, "rows")],
  }, deps);
}

// ------------------------------------------------------------------ Massive: minute bars as one summary a session (research only)
export type MinuteRow = MinuteDay & { readAt: string };
/** Four ticker-days a run, four seconds apart (inside its 5 calls a minute), twice a day: 8 requests a day. */
export const loadMassive = (deps: S4Deps = {}): Promise<View<MinuteRow>> =>
  rotating<MinuteRow>("massive", deps, {
    readerId: "massive:minutes", key: "feed:s4-massive-minutes", source: "Massive (minute bars, research only)", host: MASSIVE_HOST, cadenceMs: 12 * HOUR, names: (i) => massiveBatch(i), rowKey: (r) => `${r.ticker}:${r.day}`, keep: 400, gapMs: 4000,
    ask: async (get, ticker, now, key) => {
      const day = lastWeekday(now);
      const row = parseMassiveMinutes(await get(massiveMinuteUrl(ticker, day), { headers: massiveHeaders(key) }), ticker, day);
      return row ? [{ ...row, readAt: new Date(now).toISOString() }] : [];
    },
  });

// ------------------------------------------------------------------ EODHD: the latest close of a few foreign listings (research only)
export type EodCheckRow = EodCheck & { readAt: string };
export const loadEodhd = (deps: S4Deps = {}): Promise<View<EodCheckRow>> =>
  rotating<EodCheckRow>("eodhd", deps, {
    readerId: "eodhd:eod", key: "feed:s4-eodhd-eod", source: "EODHD (spot checks, research only)", host: EODHD_HOST, cadenceMs: 12 * HOUR, names: (i) => eodhdBatch(i), rowKey: (r) => r.symbol, keep: 60, gapMs: 1500,
    ask: async (get, symbol, now, key) => {
      const row = parseEodhd(await get(`${eodhdUrl(symbol, now)}&api_token=${encodeURIComponent(key)}`), symbol);
      return row ? [{ ...row, readAt: new Date(now).toISOString() }] : [];
    },
  });

// ------------------------------------------------------------------ API-Ninjas: NFL scores for yesterday and today (cross-check only)
export const loadNinjasNfl = (deps: S4Deps = {}): Promise<View<NinjaGame>> =>
  rotating<NinjaGame>("api-ninjas", deps, {
    readerId: "api-ninjas:nfl", key: "feed:s4-apininjas-nfl", source: "API-Ninjas (NFL games)", host: NINJAS_HOST, cadenceMs: 12 * HOUR, names: () => ["-1", "0"], rowKey: (r) => r.id, keep: 80, gapMs: 1500,
    ask: async (get, back, now, key) => parseNinjaGames(await get(ninjasGamesUrl(isoDay(now + Number(back) * DAY)), { headers: ninjasHeaders(key) })),
  });

// ------------------------------------------------------------------ TheSportsDB: each league's last result (cross-check only)
export const loadTsdb = (deps: S4Deps = {}): Promise<View<TsdbEvent>> =>
  rotating<TsdbEvent>("thesportsdb", deps, {
    readerId: "thesportsdb:events", key: "feed:s4-thesportsdb-events", source: "TheSportsDB", host: TSDB_HOST, cadenceMs: DAY, names: () => TSDB_LEAGUES.map((l) => l.league), rowKey: (r) => `${r.league}:${r.id}`, keep: 80, gapMs: 2500,
    ask: async (get, league, _now, key) => parseTsdbEvents(await get(tsdbPastUrl(key, TSDB_LEAGUES.find((l) => l.league === league)!.id)), league),
  });

// ------------------------------------------------------------------ storage limits that still apply under personal use
/**
 * Drops every kept copy that has outlived its provider's limit (sources4/unlock.ts KEEP_LIMIT_HOURS: WeatherAPI.com,
 * Tomorrow.io and Xweather forecasts 24 hours, TMDB 6 months, Massive 30 days). A live reader rewrites its copy well
 * inside the limit, so this only ever removes the copy of a reader that has stopped. Returns the keys dropped.
 */
export async function purgeLimited(deps: S4Deps = {}, now: number = deps.now ?? Date.now()): Promise<string[]> {
  try {
    const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
    const keys = Object.keys(KEEP_LIMIT_HOURS);
    const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
    const withData = rows.map((r) => ({ key: r.key, v: (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as { at?: number; data?: unknown } | null })).filter((r) => r.v?.data != null);
    const gone = overLimit(withData.map((r) => ({ key: r.key, atMs: Number(r.v?.at) })), now);
    for (const key of gone) await sql`delete from kv where key = ${key}`;
    return gone;
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ the collector's job (feeds lane, warm step "sources4")
type Job = { name: string; id: string; key?: string; everyMs?: number; budgetMs: number; run: (d: S4Deps) => Promise<FeedView<unknown>> };
const u = <T,>(p: Promise<FeedView<T>>) => p as Promise<FeedView<unknown>>;
export const S4_JOBS: readonly Job[] = [
  { name: "Synoptic observations", key: "feed:s4-synoptic-obs", everyMs: 15 * MIN, id: "synoptic", budgetMs: 11_000, run: (d) => u(loadSynoptic(d)) },
  { name: "BALLDONTLIE games", key: "feed:s4-bdl-games", everyMs: 6 * HOUR, id: "balldontlie", budgetMs: 13_000, run: (d) => u(loadBdlGames(d)) },
  { name: "BALLDONTLIE tier check", key: "feed:s4-bdl-tier", everyMs: 7 * DAY, id: "balldontlie", budgetMs: 13_000, run: (d) => u(loadBdlTier(d)) },
  { name: "Gold-API spot metals", id: "gold-api", budgetMs: 13_000, run: (d) => u(loadSpotMetals(d)) },
  { name: "college football reference", key: "feed:s4-cfbd-ref", everyMs: 12 * HOUR, id: "cfbd", budgetMs: 21_000, run: (d) => u(loadCfbReference(d)) },
  { name: "EIA retail fuel", key: "feed:s4-eia-retail", everyMs: 12 * HOUR, id: "eia-retail", budgetMs: 13_000, run: (d) => u(loadEiaRetail(d)) },
  { name: "NBM percentiles", id: "nbm-nbp", budgetMs: 26_000, run: (d) => u(loadNbp(d)) },
  { name: "GISTEMP", id: "gistemp", budgetMs: 13_000, run: (d) => u(loadGistemp(d)) },
  { name: "Climate Pulse", id: "era5", budgetMs: 21_000, run: (d) => u(loadEra5(d)) },
  { name: "Deribit funding history", id: "funding-history", budgetMs: 16_000, run: (d) => u(loadFundingBackfill("deribit", d)) },
  { name: "Hyperliquid funding history", id: "funding-history", budgetMs: 16_000, run: (d) => u(loadFundingBackfill("hyperliquid", d)) },
  { name: "Kraken funding history", id: "funding-history", budgetMs: 16_000, run: (d) => u(loadFundingBackfill("kraken", d)) },
  { name: "OpenWeatherMap forecast", key: "feed:s4-owm-forecast", everyMs: 12 * HOUR, id: "openweathermap", budgetMs: 26_000, run: (d) => u(loadExtraForecast("openweathermap", d)) },
  { name: "WeatherAPI.com forecast", key: "feed:s4-weatherapi-forecast", everyMs: 12 * HOUR, id: "weatherapi", budgetMs: 26_000, run: (d) => u(loadExtraForecast("weatherapi", d)) },
  { name: "Visual Crossing forecast", key: "feed:s4-vc-forecast", everyMs: 12 * HOUR, id: "visual-crossing", budgetMs: 26_000, run: (d) => u(loadExtraForecast("visual-crossing", d)) },
  { name: "Marketstack end of day", key: "feed:s4-marketstack-eod", everyMs: 12 * HOUR, id: "marketstack", budgetMs: 16_000, run: (d) => u(loadMarketstack(d)) },
  // Unlock round (2026-12-09): read under personal-use terms. Tomorrow.io's key is saved; the rest wait for theirs.
  { name: "Tomorrow.io forecast", key: "feed:s4-tomorrow-forecast", everyMs: 12 * HOUR, id: "tomorrow-io", budgetMs: 26_000, run: (d) => u(loadExtraForecast("tomorrow-io", d)) },
  { name: "Xweather forecast", key: "feed:s4-xweather-forecast", everyMs: 12 * HOUR, id: "xweather", budgetMs: 26_000, run: (d) => u(loadExtraForecast("xweather", d)) },
  { name: "MySportsFeeds NFL games and box scores", key: "feed:s4-msf-games", everyMs: 6 * HOUR, id: "mysportsfeeds", budgetMs: 25_000, run: (d) => u(loadMsfGames(d)) },
  { name: "MySportsFeeds NFL injuries", key: "feed:s4-msf-injuries", everyMs: 12 * HOUR, id: "mysportsfeeds", budgetMs: 11_000, run: (d) => u(loadMsfInjuries(d)) },
  { name: "GridIron Data players", key: "feed:s4-gridiron-players", everyMs: DAY, id: "gridiron", budgetMs: 13_000, run: (d) => u(loadGridiron(d)) },
  { name: "Massive minute bars", key: "feed:s4-massive-minutes", everyMs: 12 * HOUR, id: "massive", budgetMs: 25_000, run: (d) => u(loadMassive(d)) },
  { name: "EODHD spot checks", key: "feed:s4-eodhd-eod", everyMs: 12 * HOUR, id: "eodhd", budgetMs: 25_000, run: (d) => u(loadEodhd(d)) },
  { name: "API-Ninjas NFL games", key: "feed:s4-apininjas-nfl", everyMs: 12 * HOUR, id: "api-ninjas", budgetMs: 25_000, run: (d) => u(loadNinjasNfl(d)) },
  { name: "TheSportsDB last results", key: "feed:s4-thesportsdb-events", everyMs: DAY, id: "thesportsdb", budgetMs: 25_000, run: (d) => u(loadTsdb(d)) },
];

/**
 * A switched-off reader has no kept copy, and the feed check counts a warmed feed with no copy as late for ever. So the
 * job leaves a marker under the reader's key: no data, the time, and "off". The feed check then sees a feed that is
 * accounted for (health and the Sources tab say "off: no key found"); the reader itself still finds no data, so the
 * first run after a key is saved reads at once. A key that already holds data is never touched.
 */
async function markOff(job: Job, deps: S4Deps, at: number): Promise<void> {
  if (!job.key) return;
  try {
    const sql = deps.sql ?? (await (await import("./db.ts")).getSql());
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${job.key}`;
    const kept = row ? (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { data?: unknown } : null;
    // Unlock round: a copy held under personal-use terms is dropped, not kept, once the site is marked commercial.
    if (kept?.data != null && !termsOff(job.id, deps)) return;
    await sql`insert into kv (key, value, at) values (${job.key}, ${JSON.stringify({ at, data: null, off: termsOff(job.id, deps) ? "site marked commercial" : "no key found", every: job.everyMs ?? DAY })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  } catch {
    /* the marker is a convenience for the feed check; a database that does not answer changes nothing */
  }
}

/**
 * Runs each reader in turn while the step's deadline leaves room for its whole budget. A reader whose kept copy is
 * fresh asks nothing (runReader); a switched-off reader asks nothing and reads no database. "partial" marks the step
 * degraded, never failed.
 */
export async function warmSources4(until: number, deps: S4Deps = {}, jobs: readonly Job[] = S4_JOBS): Promise<string> {
  const parts: string[] = [];
  let short = false;
  // Storage limits first (a few rows of the site's own database, no outside request).
  const gone = deps.sql || (typeof process !== "undefined" && process.env?.DATABASE_URL) ? await purgeLimited(deps) : [];
  if (gone.length) parts.push(`dropped past their storage limit: ${gone.join(", ")}`);
  // Unlock round (2026-12-09). Health showed eight of this job's feeds "never read yet" a day after it shipped: jobs
  // ran in list order, each needing its whole budget free, so the ones at the end (and every switched-off reader with
  // a 26-second budget) never got a turn. Now a switched-off reader, which asks nothing, is always visited; the others
  // start from a different place each run (the 10-minute count), so every reader comes to the front in turn.
  const isOff = (job: Job) => {
    const src = s4ById(job.id);
    return !!src && src.env.length > 0 && (keyOf(job.id, deps) == null || (!!src.envAlso && alsoKeyOf(job.id, deps) == null));
  };
  const on = jobs.filter((j) => !isOff(j));
  const from = on.length ? Math.floor((deps.now ?? Date.now()) / (10 * MIN)) % on.length : 0;
  const ordered = jobs === S4_JOBS ? [...jobs.filter(isOff), ...on.slice(from), ...on.slice(0, from)] : jobs;
  for (const job of ordered) {
    const started = Date.now();
    if (!isOff(job) && until - started < job.budgetMs + 2000) {
      parts.push(`${job.name} waits its turn`);
      short = true;
      continue;
    }
    const at = deps.now ?? started;
    const v = await safeFeed(job.run(deps), job.name);
    if (v.off) {
      parts.push(`${job.name} off (${termsOff(job.id, deps) ? "site marked commercial" : "no key"})`);
      await markOff(job, deps, at);
    }
    else if (v.note && /turned a request down/.test(v.note)) parts.push(`${job.name} paused after a refusal`);
    else if (v.note) {
      parts.push(`${job.name} not read this time`);
      short = true;
    } else parts.push(v.readAt != null && Date.parse(v.readAt) >= at - 1000 ? `${job.name} read` : `${job.name} up to date`);
  }
  return `sources round 4${short ? " partial" : ""}: ${parts.join("; ")}`;
}

// ------------------------------------------------------------------ health and the Sources page (kept copies only)
export type S4Health = { keys: KeyHealth[]; readers: Array<{ name: string; state: string; readAt: string | null }>; balldontlieTier: string; marketstack: string; note: string; /** Unlock round: the switch (site-terms.ts) and the sources read under personal-use terms. */ personalUse: { nonCommercial: boolean; sentence: string; sources: string[]; storageLimits: Record<string, number> } };
/** Names and yes/no only. No key value, length or fragment is read into the answer. */
export async function sources4Health(deps: S4Deps = {}): Promise<S4Health> {
  const { ensureEnvAliases } = await import("./outside/env-alias.ts");
  if (!deps.env) ensureEnvAliases();
  const env = deps.env ?? (typeof process !== "undefined" ? process.env : {});
  const d = { ...deps, storeOnly: true };
  const readers: S4Health["readers"] = [];
  for (const job of S4_JOBS) {
    const v = await safeFeed(job.run(d), job.name);
    readers.push({ name: job.name, state: v.off ? (termsOff(job.id, d) ? "off: site marked commercial" : "off: no key found") : v.note ? v.note : v.readAt ? "read" : "not read yet", readAt: v.readAt });
  }
  const tier = await safeFeed(loadBdlTier(d), "BALLDONTLIE");
  return {
    keys: keyHealth(env, S4_SOURCES),
    readers,
    balldontlieTier: tier.off ? "off: no key found" : bdlTierLine(tier.data ? bdlTierFromRows(tier.data.rows) : null),
    marketstack: "Paid plan since 2026-12-09: requests used and allowed this month are in the marketstack block of this page (hard stop at 97,000).",
    note: "Synoptic observations are kept for research only and shown on no page (its terms limit public data to internal use). The BALLDONTLIE ladder lists which paid endpoints the key returned.",
    personalUse: personalUseView(deps),
  };
}
export { BDL_LADDER };
/** The Sources page's personal-use block: the switch, the sentence and the sources it covers. No request, no key. */
export function personalUseView(deps: S4Deps = {}) {
  const nonCommercial = deps.nonCommercial ?? SITE_NONCOMMERCIAL;
  return { nonCommercial, sentence: nonCommercial ? `${PERSONAL_SENTENCE}.` : "The site is marked commercial (SITE_NONCOMMERCIAL=0): every source read under personal-use terms is switched off.", sources: personalSources().map((s) => s.name), storageLimits: { ...KEEP_LIMIT_HOURS } };
}

/** The Sources page's "Data use" table (sources4/catalog.ts dataUseRows) from the store's coverage. */
export async function loadDataUse(sqlIn?: Sql, now: number = Date.now()) {
  const [{ getSql }, pit, { dataUseRows }] = await Promise.all([import("./db.ts"), import("./store/pit.server.ts"), import("./sources4/catalog.ts")]);
  const cov = await pit.storeCoverage(sqlIn ?? (await getSql()));
  return { ...dataUseRows(cov.series, now), features: cov.features.length, featuresReadByAModel: 0, at: new Date(now).toISOString() };
}
