import { createServerFn } from "@tanstack/react-start";
import { bucketChance, ENSEMBLE_SPREAD } from "@/lib/events";
import { eventKey } from "@/lib/feed-math";
import { eventDay, gridTemps, stationDays } from "@/lib/market.functions";
import { kalshi } from "@/lib/odds.functions";

export type WeatherRow = { label: string; crowd: number; ours: number | null; ticker: string; closes: string | null };
export type WeatherDay = {
  eventId: string;
  day: string;
  closes: string | null;
  /** The Weather Service's own number for the day, when it still publishes one. */
  nws: number | null;
  /** True when the crowd has all but settled the day: it can see the thermometer and the model cannot. */
  settled: boolean;
  /** Our central estimate: the ensemble's average, moved by this station's recent bias. */
  center: number | null;
  ensemble: number | null;
  members: number;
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
};

const CITIES: Array<[string, number, number, "high" | "low", string, string]> = [
  ["KXHIGHCHI", 41.98, -87.9, "high", "Chicago O'Hare", "KORD"],
  ["KXHIGHMIA", 25.8, -80.29, "high", "Miami International", "KMIA"],
  ["KXHIGHAUS", 30.19, -97.67, "high", "Austin-Bergstrom", "KAUS"],
  ["KXHIGHTBOS", 42.37, -71.01, "high", "Boston Logan", "KBOS"],
  ["KXHIGHTDC", 38.85, -77.04, "high", "Washington National", "KDCA"],
  ["KXHIGHLAX", 33.94, -118.41, "high", "Los Angeles International", "KLAX"],
  ["KXLOWTNYC", 40.78, -73.97, "low", "New York Central Park", "KNYC"],
];

type KMarket = { ticker?: string; yes_sub_title?: string; yes_bid_dollars?: string; yes_ask_dollars?: string; last_price_dollars?: string; close_time?: string; strike_type?: string | null; floor_strike?: number | null; cap_strike?: number | null };

async function json(url: string, ms = 15000): Promise<unknown> {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`Upstream ${res.status}`);
  return res.json();
}

/** Every ensemble member's high or low for the next few local days, in °F, by date. */
async function ensembleByDay(lat: number, lon: number, kind: "high" | "low"): Promise<Map<string, number[]>> {
  const field = kind === "high" ? "temperature_2m_max" : "temperature_2m_min";
  const out = new Map<string, number[]>();
  try {
    const data = (await json(`https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lon}&daily=${field}&models=gfs_seamless,ecmwf_ifs025&temperature_unit=fahrenheit&timezone=auto&forecast_days=4`)) as { daily?: Record<string, Array<number | string | null>> };
    const days = (data.daily?.time ?? []) as string[];
    days.forEach((day, at) => {
      const values: number[] = [];
      for (const [key, column] of Object.entries(data.daily ?? {})) {
        const value = column[at];
        if (key.startsWith(field) && typeof value === "number" && Number.isFinite(value)) values.push(value);
      }
      out.set(day, values);
    });
  } catch { /* the page still shows the crowd */ }
  return out;
}

/**
 * How far the station's official reading has been from a day-ahead forecast
 * lately. This is the correction that was scored: on settled contracts it cut
 * the forecast's miss score, though not to the crowd's level.
 */
async function stationMisses(lat: number, lon: number, station: string, kind: "high" | "low"): Promise<number[]> {
  try {
    const [runs, official] = await Promise.all([
      json(`https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m_previous_day1&temperature_unit=fahrenheit&timezone=auto&past_days=21&forecast_days=1`) as Promise<{ hourly?: { time?: string[]; temperature_2m_previous_day1?: Array<number | null> } }>,
      stationDays(station),
    ]);
    const byDay = new Map<string, { high: number; low: number; n: number }>();
    (runs.hourly?.time ?? []).forEach((stamp, i) => {
      const value = runs.hourly?.temperature_2m_previous_day1?.[i];
      if (value == null) return;
      const day = stamp.slice(0, 10);
      const cell = byDay.get(day) ?? { high: value, low: value, n: 0 };
      cell.high = Math.max(cell.high, value);
      cell.low = Math.min(cell.low, value);
      cell.n += 1;
      byDay.set(day, cell);
    });
    const misses: number[] = [];
    for (const [day, cell] of byDay) {
      const seen = official.get(day);
      if (seen && cell.n >= 24) misses.push(seen[kind] - cell[kind]);
    }
    return misses;
  } catch {
    return [];
  }
}

function priceOf(m: KMarket): number | null {
  const bid = Number(m.yes_bid_dollars);
  const ask = Number(m.yes_ask_dollars);
  if (Number.isFinite(bid) && Number.isFinite(ask) && ask >= bid && ask > 0 && ask - bid <= 0.1) return (bid + ask) / 2;
  return null;
}

const strikeOrder = (m: KMarket) => m.floor_strike ?? (m.cap_strike != null ? m.cap_strike - 100 : 0);

let cache: { at: number; rows: WeatherCity[] } | null = null;

export const loadWeather = createServerFn({ method: "GET" }).handler(async (): Promise<WeatherCity[]> => {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.rows;
  // Forecast inputs for every city load together; the exchange is asked one city at a time.
  const inputs = await Promise.all(CITIES.map(async ([, lat, lon, kind, , station]) => ({
    members: await ensembleByDay(lat, lon, kind),
    misses: await stationMisses(lat, lon, station, kind),
  })));
  const out: WeatherCity[] = [];
  for (let c = 0; c < CITIES.length; c++) {
    const [series, lat, lon, kind, place, station] = CITIES[c];
    const { members, misses } = inputs[c];
    const sample = misses.length;
    const shift = sample >= 7 ? misses.reduce((a, b) => a + b, 0) / sample : null;
    const spread = shift != null ? Math.max(1, Math.sqrt(misses.reduce((a, b) => a + (b - shift) ** 2, 0) / (sample - 1))) : null;
    const city: WeatherCity = { series, place, station, kind, shift, spread, sample, within2: misses.filter((m) => Math.abs(m) <= 2).length, days: [] };
    try {
      const events = ((await kalshi(`/events?status=open&series_ticker=${series}&limit=8`)) as { events?: Array<{ event_ticker?: string }> }).events ?? [];
      const ids = events.map((e) => e.event_ticker).filter((id): id is string => !!id).sort((a, b) => eventKey(a) - eventKey(b)).slice(0, 2);
      for (const eventId of ids) {
        const day = eventDay(eventId);
        if (!day) continue;
        const markets = (((await kalshi(`/markets?limit=100&status=open&event_ticker=${eventId}`)) as { markets?: KMarket[] }).markets ?? []).sort((a, b) => strikeOrder(a) - strikeOrder(b));
        const values = members.get(day) ?? [];
        const ensemble = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
        const center = ensemble != null && shift != null ? ensemble + shift : ensemble;
        const rows: WeatherRow[] = [];
        for (const m of markets) {
          const crowd = priceOf(m);
          if (crowd == null || !m.ticker) continue;
          const strike = { type: m.strike_type, floor: m.floor_strike, cap: m.cap_strike };
          // The scored model when the station has a recent record; otherwise the raw ensemble.
          const ours = center != null && shift != null && spread != null ? bucketChance(strike, [center], spread) : values.length >= 20 ? bucketChance(strike, values, ENSEMBLE_SPREAD) : null;
          rows.push({ label: (m.yes_sub_title ?? "Contract").replace(/\*\*/g, ""), crowd, ours, ticker: m.ticker, closes: m.close_time ?? null });
        }
        if (!rows.length) continue;
        const nws = await gridTemps(lat, lon, day).then((t) => (kind === "high" ? t.high : t.low)).catch(() => null);
        city.days.push({ eventId, day, closes: rows[0].closes, nws, settled: Math.max(...rows.map((row) => row.crowd)) >= 0.9, center, ensemble, members: values.length, rows });
      }
    } catch { /* this city is shown without contracts */ }
    out.push(city);
  }
  if (out.some((city) => city.days.length)) cache = { at: Date.now(), rows: out };
  return out;
});
