import { createServerFn } from "@tanstack/react-start";
import { bucketChance, DAY_AHEAD_SPREAD, rangeQuote, standardDay } from "@/lib/events";
import type { PassedDay } from "@/lib/algo22/weather-yes";
import { eventKey } from "@/lib/feed-math";
import { eventDay, gridTemps, stationHistory } from "@/lib/market.functions";
import { missesFrom, shiftOf, type CorrectionDays, type Misses, type ModelVoices } from "@/lib/bp11/correction";
import { kalshi } from "@/lib/odds.functions";
import { stdZone } from "@/lib/weather-forward";
import { BOARD_INPUTS_KEY, InputRefused, keptRead, pruneCool, reviveInputs, type BoardInputs, type KeptRead } from "@/lib/audit14/weather-inputs";

/** `loose` marks a range whose bid and ask are far apart: its figure is a rough middle, not an agreed price. */
export type WeatherRow = { label: string; crowd: number; ours: number | null; /** The plain three-model average's chance, before the station correction (forward record 2026-12-14-weather-correction-cli-forward). */ oursRaw?: number | null; ticker: string; closes: string | null; loose?: boolean; /** bp13: the quote the figure was made from, kept so our chance can be held to a price that could be bought. */ bid?: number; ask?: number; /** The contract's own strike, for the observed-so-far check on the page (display only). */ strike?: { type: string | null; floor: number | null; cap: number | null } };
export type WeatherDay = {
  eventId: string;
  day: string;
  closes: string | null;
  /** The Weather Service's own number for the day, when it still publishes one. */
  nws: number | null;
  /** True when the crowd has all but settled the day: it can see the thermometer and the model cannot. */
  settled: boolean;
  /** Our central estimate: the three models' average, moved by this station's recent bias. `ensemble` is that average before the move. */
  center: number | null;
  ensemble: number | null;
  members: number;
  /** algo5: the three models' own figures for the day (GFS, ECMWF, ICON), read only by the shadow challengers. */
  models?: number[];
  /** algo22: a version of our forecast whose test passed, for the page (asShown); `ours` on the rows stays the tested one. */
  passed?: PassedDay;
  rows: WeatherRow[];
};
export type WeatherCity = {
  series: string;
  place: string;
  station: string;
  kind: "high" | "low";
  /** Official reading minus the day-ahead forecast over recent days: its average, its spread and how many days. */
  shift: number | null;
  spread: number | null;
  sample: number;
  within2: number;
  days: WeatherDay[];
  /** algo5: the three models' record over the correction's days; null when a copy kept before algo5 is used. */
  voices?: ModelVoices | null;
  /** Hours the station's standard time is behind UTC. Kalshi settles on the climate day in standard time, all year. */
  stdOffset: number;
  /**
   * The station's own date right now, in standard time (YYYY-MM-DD). A contract for this day or earlier is a day
   * already under way, not a forecast (audit M1: the collector compared with the UTC date).
   */
  today: string;
  /** When this site read the city (ISO). A kept copy keeps its first read time (audit H4). */
  readAt: string;
  /** Set when Kalshi did not answer for this city just now, so its contracts are missing, not absent (audit H3). */
  failed: string | null;
  /**
   * audit14: when each slow input was read (ISO) and how it was had: "read" now, "kept" (young enough, not asked),
   * "stale" (the read failed or the host was cooling off, an older copy stood in) or "none".
   */
  inputs?: { forecastAt: string | null; forecast: KeptRead<unknown>["source"]; correctionAt: string | null; correction: KeptRead<unknown>["source"]; /** bp11: the correction's finished days by source; null when a copy kept before bp11 is used. */ correctionDays?: CorrectionDays | null; eventsAt: string | null; events: KeptRead<unknown>["source"] };
};

// The last figure is the station's standard-time offset (hours behind UTC), the same as the weather forward log's.
/** One board city: series, latitude, longitude, kind, place, station, standard-time offset (src7: the type is shared with the more-stations record). */
export type CityDef = [string, number, number, "high" | "low", string, string, number];
const CITIES: CityDef[] = [
  ["KXHIGHCHI", 41.79, -87.75, "high", "Chicago Midway", "KMDW", 6],
  ["KXHIGHMIA", 25.8, -80.29, "high", "Miami International", "KMIA", 5],
  ["KXHIGHAUS", 30.19, -97.67, "high", "Austin-Bergstrom", "KAUS", 6],
  ["KXHIGHTBOS", 42.37, -71.01, "high", "Boston Logan", "KBOS", 5],
  ["KXHIGHTDC", 38.85, -77.04, "high", "Washington National", "KDCA", 5],
  ["KXHIGHLAX", 33.94, -118.41, "high", "Los Angeles International", "KLAX", 8],
  ["KXLOWTNYC", 40.78, -73.97, "low", "New York Central Park", "KNYC", 5],
];

/** A complete read is kept for ten minutes; one where a city failed for a minute, so the next visit asks again (audit H3). */
const FULL_KEEP_MS = 10 * 60 * 1000;
const PARTIAL_KEEP_MS = 60 * 1000;

type KMarket = { ticker?: string; yes_sub_title?: string; yes_bid_dollars?: string; yes_ask_dollars?: string; last_price_dollars?: string; close_time?: string; strike_type?: string | null; floor_strike?: number | null; cap_strike?: number | null; status?: string };

/** audit20: an event's contracts from this refresh's one price batch (null: list it as before), and keeping a listed event's. */
type EventPrices = { batched: (eventId: string) => KMarket[] | null; keep: (eventId: string, markets: KMarket[]) => void; /** the kept close of an event's contracts (ms), or null */ closesAt: (eventId: string) => number | null };

async function json(url: string, ms = 15000): Promise<unknown> {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(ms) });
  // audit14: a refusal is told apart, so the board leaves that host alone for a while (weather-inputs.ts COOL_MS).
  if (res.status === 403 || res.status === 429) {
    await res.body?.cancel().catch(() => undefined);
    throw new InputRefused(new URL(url).host, res.status);
  }
  if (!res.ok) throw new Error(`Upstream ${res.status}`);
  return res.json();
}

const FORECAST_HOST = "api.open-meteo.com";
const RUNS_HOST = "previous-runs-api.open-meteo.com";

// Three separate weather models. Their average, corrected for the station's
// recent misses, scored best on settled contracts (see scripts/backtest-crowd.mjs).
const MODELS = ["gfs_seamless", "ecmwf_ifs025", "icon_seamless"];

/**
 * Each model's high or low for the next few days, in °F, by date. The days are the station's STANDARD-time days, all
 * year, because Kalshi settles on the climate report's day, which does not move with daylight saving (audit M3). With
 * the local clock ("auto") the hour from midnight to 1 a.m. daylight time fell in the wrong day from March to November.
 */
async function modelsByDay(lat: number, lon: number, kind: "high" | "low", stdOffset: number): Promise<Record<string, number[]>> {
  const field = kind === "high" ? "temperature_2m_max" : "temperature_2m_min";
  const out: Record<string, number[]> = {};
  // audit14: a failed read throws (it used to answer an empty map), so a kept forecast can stand in for it.
  {
    const data = (await json(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=${field}&models=${MODELS.join(",")}&temperature_unit=fahrenheit&timezone=${encodeURIComponent(stdZone(stdOffset))}&forecast_days=4`)) as { daily?: Record<string, Array<number | string | null>> };
    const days = (data.daily?.time ?? []) as string[];
    days.forEach((day, at) => {
      const values: number[] = [];
      for (const model of MODELS) {
        const value = data.daily?.[`${field}_${model}`]?.[at];
        if (typeof value === "number" && Number.isFinite(value)) values.push(value);
      }
      // The blend is only the blend when all three models answered.
      if (values.length === MODELS.length) out[day] = values;
    });
  }
  return out;
}

/**
 * How far the station's official reading has been from the three-model
 * day-ahead blend lately. This is the correction that was scored.
 */
async function stationMisses(lat: number, lon: number, station: string, kind: "high" | "low", stdOffset: number): Promise<Misses> {
  // audit14: a failed previous-runs read throws (it used to answer no misses, which silently dropped the correction),
  // so the kept misses can stand in for it. Hours are grouped into the station's standard-time days, the days the
  // climate report covers (audit M3); the arithmetic is bp11/correction.ts missesFrom.
  const [runs, official] = await Promise.all([previousRuns(lat, lon, stdOffset), stationHistory(station)]);
  return missesFrom(runs, MODELS, official, kind, standardDay(stdOffset));
}

/** The three models' hourly temperatures as forecast the day before, for the last 21 days. */
const previousRuns = (lat: number, lon: number, stdOffset: number) =>
  json(`https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m_previous_day1&models=${MODELS.join(",")}&temperature_unit=fahrenheit&timezone=${encodeURIComponent(stdZone(stdOffset))}&past_days=21&forecast_days=1`) as Promise<{ hourly?: Record<string, Array<number | string | null>> }>;

/** bp11's dry read and check: the page's cities, then the more-stations record's two other stations, once each. */
export async function correctionRoute(sql: import("@/lib/db").Sql, dry: boolean) {
  const [{ correctionDry, correctionCheck }, { MORE_CITIES }] = await Promise.all([import("@/lib/bp11/correction.server"), import("@/lib/src7/params")]);
  const cities = [...CITIES, ...MORE_CITIES].map(([, lat, lon, kind, , station, stdOffset], i) => ({ lat, lon, kind, station, stdOffset, page: i < CITIES.length }));
  if (!dry) return correctionCheck(sql, [...new Map(cities.map((c) => [c.station, c])).values()]);
  return correctionDry(sql, { cities: cities.filter((c, i) => cities.findIndex((x) => x.station === c.station) === i), models: MODELS, runs: (c) => previousRuns(c.lat, c.lon, c.stdOffset) });
}

/**
 * A range's price and whether it is a tight one (rangeQuote in events.ts). A wide quote is kept and marked loose; its
 * figure is Kalshi's last trade held inside the quote, not the middle of the quote (audit H5: bid 0 / ask 0.99 used to
 * read as 50%). `mid` is the old middle, used only for the "all but settled" test so that test is unchanged.
 */
function priceOf(m: KMarket): { p: number; mid: number; loose: boolean } | null {
  return rangeQuote(Number(m.yes_bid_dollars), Number(m.yes_ask_dollars), Number(m.last_price_dollars));
}

const strikeOrder = (m: KMarket) => m.floor_strike ?? (m.cap_strike != null ? m.cap_strike - 100 : 0);


/** One city: its forecast inputs, its open contracts for the next two days, and the Weather Service's figure. */
async function readCity(def: CityDef, readAt: string, ask: (path: string) => Promise<unknown>, inputs: BoardInputs, prices?: EventPrices): Promise<WeatherCity> {
  const [series, lat, lon, kind, place, station, stdOffset] = def;
  const now = Date.parse(readAt);
  const kept = (inputs.cities[series] ??= {});
  const cooling = (host: string) => inputs.cool[host] ?? null;
  const noteCool = (host: string, r: KeptRead<unknown>) => {
    if (r.coolUntil) inputs.cool[host] = Math.max(inputs.cool[host] ?? 0, r.coolUntil);
  };
  // The models, the station's record and the exchange are asked at the same time (audit L11). audit14: each slow input
  // is kept between reads (weather-inputs.ts); the markets' prices below are still read every time.
  // audit20: the series' event list is kept up to EVENTS_KEEP_MS (audit20/weather-kept.ts eventsKeepMs) while its two
  // soonest events, the ones the board shows, are both listed and neither has closed; else an hour, as before.
  const { eventsKeepMs } = await import("@/lib/audit20/weather-kept");
  const eventsKeep = eventsKeepMs(kept.events?.value ?? null, now, (id) => prices?.closesAt(id) ?? null, eventKey);
  // bp11: which source each of the correction's days came from, kept beside the kept misses.
  const readNow: { days: CorrectionDays | null; voices: ModelVoices | null } = { days: null, voices: null };
  const [forecastRead, missesRead, eventsRead] = await Promise.all([
    keptRead("forecast", kept.forecast, now, { coolingUntil: cooling(FORECAST_HOST), ok: (v) => Object.keys(v).length > 0 }, () => modelsByDay(lat, lon, kind, stdOffset)),
    keptRead("misses", kept.misses, now, { coolingUntil: cooling(RUNS_HOST), ok: (v) => v.length >= 7 }, async () => {
      const m = await stationMisses(lat, lon, station, kind, stdOffset);
      readNow.days = m.days;
      readNow.voices = m.voices;
      return m.misses;
    }),
    keptRead("events", kept.events, now, { ok: (v) => v.length > 0, keepMs: eventsKeep }, async () =>
      ((await ask(`/events?status=open&series_ticker=${series}&limit=8`)) as { events?: Array<{ event_ticker?: string }> }).events?.map((e) => e.event_ticker).filter((id): id is string => !!id) ?? []),
  ]);
  noteCool(FORECAST_HOST, forecastRead);
  noteCool(RUNS_HOST, missesRead);
  kept.forecast = forecastRead.next;
  kept.misses = missesRead.next;
  if (missesRead.source === "read" && readNow.days && missesRead.next && missesRead.next.at === missesRead.at) kept.missDays = { at: missesRead.next.at, value: readNow.days };
  const correctionDays = missesRead.source === "read" ? readNow.days : kept.missDays && kept.missDays.at === missesRead.at ? kept.missDays.value : null;
  // algo5: the models' own record over the same days, kept beside the misses for the two shadow challengers.
  if (missesRead.source === "read" && readNow.voices && missesRead.next && missesRead.next.at === missesRead.at) kept.missVoices = { at: missesRead.next.at, value: readNow.voices };
  const voices = missesRead.source === "read" ? readNow.voices : kept.missVoices && kept.missVoices.at === missesRead.at ? kept.missVoices.value : null;
  kept.events = eventsRead.next;
  const members = new Map(Object.entries(forecastRead.value ?? {}));
  const misses = missesRead.value ?? [];
  const listed: { events: Array<{ event_ticker?: string }>; error: string | null } = eventsRead.value
    ? { events: eventsRead.value.map((event_ticker) => ({ event_ticker })), error: null }
    : { events: [], error: eventsRead.error ?? "Kalshi did not answer" };
  const iso = (t: number | null) => (t == null ? null : new Date(t).toISOString());
  const sample = misses.length;
  const { shift, spread } = shiftOf(misses);
  const city: WeatherCity = {
    series, place, station, kind, shift, spread, sample, within2: misses.filter((m) => Math.abs(m) <= 2).length, days: [], voices, stdOffset, today: standardDay(stdOffset, Date.parse(readAt)), readAt, failed: listed.error,
    inputs: { forecastAt: iso(forecastRead.at), forecast: forecastRead.source, correctionAt: iso(missesRead.at), correction: missesRead.source, correctionDays, eventsAt: iso(eventsRead.at), events: eventsRead.source },
  };
  if (listed.error) return city;
  const ids = listed.events.map((e) => e.event_ticker).filter((id): id is string => !!id).sort((a, b) => eventKey(a) - eventKey(b)).slice(0, 2);
  const days = await Promise.all(ids.map(async (eventId): Promise<WeatherDay | null> => {
    const day = eventDay(eventId);
    if (!day) return null;
    let markets: KMarket[];
    try {
      // audit20: the kept contracts' prices from this refresh's one batch (audit20/weather-kept.ts); else listed as before.
      const batched = prices?.batched(eventId) ?? null;
      const listed = batched ?? (((await ask(`/markets?limit=100&status=open&event_ticker=${eventId}`)) as { markets?: KMarket[] }).markets ?? []);
      if (!batched) prices?.keep(eventId, listed);
      markets = [...listed].sort((a, b) => strikeOrder(a) - strikeOrder(b));
    } catch (error) {
      city.failed = error instanceof Error ? error.message : "Kalshi did not answer";
      return null;
    }
    const values = members.get(day) ?? [];
    const ensemble = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    const center = ensemble != null && shift != null ? ensemble + shift : ensemble;
    const rows: WeatherRow[] = [];
    let topMid = 0;
    for (const m of markets) {
      const quote = priceOf(m);
      if (quote == null || !m.ticker) continue;
      topMid = Math.max(topMid, quote.mid);

      const strike = { type: m.strike_type, floor: m.floor_strike, cap: m.cap_strike };
      // The scored model when the station has a recent record; otherwise the raw ensemble.
      const oursRaw = values.length ? bucketChance(strike, [ensemble!], DAY_AHEAD_SPREAD) : null;
      const ours = center != null && shift != null && spread != null ? bucketChance(strike, [center], spread) : oursRaw;
      rows.push({ label: (m.yes_sub_title ?? "Contract").replace(/\*\*/g, ""), crowd: quote.p, ours, oursRaw, ticker: m.ticker, closes: m.close_time ?? null, loose: quote.loose || undefined, bid: Number(m.yes_bid_dollars), ask: Number(m.yes_ask_dollars), strike: { type: m.strike_type ?? null, floor: m.floor_strike ?? null, cap: m.cap_strike ?? null } });
    }
    if (!rows.length) return null;
    // audit14: the Weather Service's figure is kept an hour per station and day (its grid is updated about hourly);
    // a failed read (gridTemps answers null) falls back to the kept figure up to six hours old.
    const nwsKept = kept.nws?.[day];
    const nwsRead = await keptRead<number | null>("nws", nwsKept, now, { ok: (v) => v != null }, () => gridTemps(lat, lon, day).then((t) => (kind === "high" ? t.high : t.low)).catch(() => null));
    const nws = nwsRead.value ?? null;
    if (nwsRead.next && nwsRead.next.value != null) (kept.nws ??= {})[day] = nwsRead.next as { at: number; value: number };
    return { eventId, day, closes: rows[0].closes, nws, settled: topMid >= 0.9, center, ensemble, members: values.length, models: values, rows };
  }));
  city.days = days.filter((d): d is WeatherDay => d != null);
  return city;
}

/**
 * The weather board, answered from its stored copy (stored-answer.server.ts, latency round 2026-12-07): a full read
 * took about 8 s on a cold server. Each city keeps its own read time, so a stored copy never looks newer than it is.
 */
export const weatherAnswer = {
  name: "weather",
  refreshMs: FULL_KEEP_MS,
  // algo22: a version whose test passed rides beside our own chance once its card is switched on; nothing until then.
  compute: async () => {
    const cities = await readWeather(), sql = await import("@/lib/db").then((m) => m.getSql()).catch(() => null);
    return sql ? (await import("@/lib/algo22/weather-yes.server")).withPassed(sql, cities, Date.now()) : cities;
  },
  // Each row carries Kalshi's price: never served past the ten minutes (one minute after a partial read) it was kept before.
  priced: true,
  keep: (rows: WeatherCity[]) => rows.some((city) => city.days.length > 0),
  refreshFor: (rows: WeatherCity[]) => (rows.some((city) => city.failed) ? PARTIAL_KEEP_MS : FULL_KEEP_MS),
};

export const loadWeather = createServerFn({ method: "GET" }).handler(async (): Promise<WeatherCity[]> => {
  const { storedAnswer } = await import("@/lib/stored-answer.server");
  return storedAnswer(weatherAnswer);
});

async function readWeather(): Promise<WeatherCity[]> {
  return readWeatherFor(CITIES);
}

/**
 * src7 (register 2026-12-27-src7-weather-more-stations-nbm-forward): the board's own read for any list of cities, with
 * its own kept copies. The Weather page passes CITIES and the board's keys (unchanged); the more-stations record passes
 * its own list and keys, so neither read prunes or overwrites the other's kept events or inputs.
 */
export async function readWeatherFor(cities: readonly CityDef[], keys: { kept?: string; inputs?: string; /** false: the kept copies are read but never written (a dry read). */ store?: boolean } = {}): Promise<WeatherCity[]> {
  const readAt = new Date().toISOString();
  // Every city at once. Kalshi's requests still go one after another (a refusal-safe queue that never waits long
  // enough to be turned away as "full"); the forecast and Weather Service reads run meanwhile.
  let line: Promise<unknown> = Promise.resolve();
  const ask = (path: string) => {
    const turn = line.then(() => kalshi(path, "other", "weather board"));
    line = turn.catch(() => undefined);
    return turn;
  };
  // audit14: the slow inputs kept between reads (weather-inputs.ts), one kv row; without the store every input is read.
  const sql = await import("@/lib/db").then((m) => m.getSql()).catch(() => null);
  let inputs = reviveInputs(null);
  if (sql) {
    try {
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${keys.inputs ?? BOARD_INPUTS_KEY}`;
      inputs = reviveInputs(typeof row?.value === "string" ? JSON.parse(row.value) : row?.value);
    } catch { /* read every input */ }
  }
  inputs.cool = pruneCool(inputs.cool, Date.parse(readAt));
  // audit20: every kept event's open contracts priced in one batch (at most 100 a request) instead of one list read an
  // event; an event with nothing kept, a copy due again, or a contract the batch did not answer is listed as before.
  const nowMs = Date.parse(readAt);
  const { WEATHER_KEPT_KEY: BOARD_KEPT_KEY, batchPaths, keepFrom, marketsFromBatch, pruneKept, relistDue, reviveKept } = await import("@/lib/audit20/weather-kept");
  const WEATHER_KEPT_KEY = keys.kept ?? BOARD_KEPT_KEY;
  let kept = reviveKept(null);
  if (sql) {
    try {
      const [row] = await sql<{ value: unknown }>`select value from kv where key = ${WEATHER_KEPT_KEY}`;
      kept = reviveKept(typeof row?.value === "string" ? JSON.parse(row.value) : row?.value);
    } catch { /* every event is listed */ }
  }
  const keptBefore = JSON.stringify(kept);
  const due = Object.keys(kept).filter((id) => !relistDue(kept[id], nowMs));
  const byTicker = new Map<string, KMarket>();
  try {
    for (const path of batchPaths(due.flatMap((id) => kept[id].tickers))) {
      const data = (await ask(path)) as { markets?: KMarket[] };
      for (const m of data.markets ?? []) if (m?.ticker) byTicker.set(m.ticker, m);
    }
  } catch {
    // The batch failed (a refusal, a full queue): every event is listed below, as before.
    byTicker.clear();
  }
  const seen = new Set<string>();
  const prices: EventPrices = {
    batched: (eventId) => {
      seen.add(eventId);
      return due.includes(eventId) ? marketsFromBatch(kept[eventId], byTicker) : null;
    },
    keep: (eventId, markets) => {
      const k = keepFrom(markets, nowMs);
      if (k) kept[eventId] = k;
      else delete kept[eventId];
    },
    closesAt: (eventId) => {
      const t = kept[eventId]?.firstClose ? Date.parse(kept[eventId].firstClose as string) : NaN;
      return Number.isFinite(t) ? t : null;
    },
  };
  const out = await Promise.all(cities.map((def) => readCity(def, readAt, ask, inputs, prices)));
  // Written only when an event was listed again or dropped (most refreshes change nothing kept). A refresh that read no
  // event at all (Kalshi did not answer the lists) keeps the row as it was.
  kept = seen.size ? pruneKept(kept, seen) : kept;
  if (sql && keys.store !== false && JSON.stringify(kept) !== keptBefore) {
    try {
      await sql`insert into kv (key, value, at) values (${WEATHER_KEPT_KEY}, ${JSON.stringify(kept)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    } catch { /* listed again next time */ }
  }
  if (sql && keys.store !== false) {
    try {
      await sql`insert into kv (key, value, at) values (${keys.inputs ?? BOARD_INPUTS_KEY}, ${JSON.stringify(inputs)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    } catch { /* kept next time */ }
  }
  return out;
}
