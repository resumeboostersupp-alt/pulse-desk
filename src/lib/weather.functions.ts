import { createServerFn } from "@tanstack/react-start";
import { bucketChance, DAY_AHEAD_SPREAD } from "@/lib/events";
import { eventKey } from "@/lib/feed-math";
import { eventDay, gridTemps, stationDays } from "@/lib/market.functions";
import { kalshi } from "@/lib/odds.functions";

/** `loose` marks a range whose bid and ask are far apart: its figure is a rough middle, not an agreed price. */
export type WeatherRow = { label: string; crowd: number; ours: number | null; ticker: string; closes: string | null; loose?: boolean };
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
  ["KXHIGHCHI", 41.79, -87.75, "high", "Chicago Midway", "KMDW"],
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

// Three separate weather models. Their average, corrected for the station's
// recent misses, scored best on settled contracts (see scripts/backtest-crowd.mjs).
const MODELS = ["gfs_seamless", "ecmwf_ifs025", "icon_seamless"];

/** Each model's high or low for the next few local days, in °F, by date. */
async function modelsByDay(lat: number, lon: number, kind: "high" | "low"): Promise<Map<string, number[]>> {
  const field = kind === "high" ? "temperature_2m_max" : "temperature_2m_min";
  const out = new Map<string, number[]>();
  try {
    const data = (await json(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=${field}&models=${MODELS.join(",")}&temperature_unit=fahrenheit&timezone=auto&forecast_days=4`)) as { daily?: Record<string, Array<number | string | null>> };
    const days = (data.daily?.time ?? []) as string[];
    days.forEach((day, at) => {
      const values: number[] = [];
      for (const model of MODELS) {
        const value = data.daily?.[`${field}_${model}`]?.[at];
        if (typeof value === "number" && Number.isFinite(value)) values.push(value);
      }
      // The blend is only the blend when all three models answered.
      if (values.length === MODELS.length) out.set(day, values);
    });
  } catch { /* the page still shows the crowd */ }
  return out;
}

/**
 * How far the station's official reading has been from the three-model
 * day-ahead blend lately. This is the correction that was scored.
 */
async function stationMisses(lat: number, lon: number, station: string, kind: "high" | "low"): Promise<number[]> {
  try {
    const [runs, official] = await Promise.all([
      json(`https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m_previous_day1&models=${MODELS.join(",")}&temperature_unit=fahrenheit&timezone=auto&past_days=21&forecast_days=1`) as Promise<{ hourly?: Record<string, Array<number | string | null>> }>,
      stationDays(station),
    ]);
    const times = (runs.hourly?.time ?? []) as string[];
    // Per model and day: the day's high and low from the forecast made the day before.
    const perModel = MODELS.map((model) => {
      const column = runs.hourly?.[`temperature_2m_previous_day1_${model}`] ?? [];
      const byDay = new Map<string, { high: number; low: number; n: number }>();
      times.forEach((stamp, i) => {
        const value = column[i];
        if (typeof value !== "number") return;
        const day = stamp.slice(0, 10);
        const cell = byDay.get(day) ?? { high: value, low: value, n: 0 };
        cell.high = Math.max(cell.high, value);
        cell.low = Math.min(cell.low, value);
        cell.n += 1;
        byDay.set(day, cell);
      });
      return byDay;
    });
    const misses: number[] = [];
    for (const day of new Set(times.map((stamp) => stamp.slice(0, 10)))) {
      const seen = official.get(day);
      const cells = perModel.map((byDay) => byDay.get(day));
      if (!seen || cells.some((cell) => !cell || cell.n < 24)) continue;
      const blend = cells.reduce((sum, cell) => sum + cell![kind], 0) / cells.length;
      misses.push(seen[kind] - blend);
    }
    return misses;
  } catch {
    return [];
  }
}

/**
 * A range's price and whether it is a tight one. A wide quote used to be left
 * out altogether, which could remove the two likeliest ranges of a day and
 * leave a 1% long shot looking like the favorite. It is now kept and marked.
 */
function priceOf(m: KMarket): { p: number; loose: boolean } | null {
  const bid = Number(m.yes_bid_dollars);
  const ask = Number(m.yes_ask_dollars);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || ask < bid || ask <= 0) return null;
  if (ask - bid <= 0.1) return { p: (bid + ask) / 2, loose: false };
  // Nobody is bidding and the offer is at the ceiling: there is no price at all.
  if (bid <= 0 && ask >= 1) return null;
  return { p: (bid + ask) / 2, loose: true };
}

const strikeOrder = (m: KMarket) => m.floor_strike ?? (m.cap_strike != null ? m.cap_strike - 100 : 0);

let cache: { at: number; rows: WeatherCity[] } | null = null;

export const loadWeather = createServerFn({ method: "GET" }).handler(async (): Promise<WeatherCity[]> => {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.rows;
  // Forecast inputs for every city load together; the exchange is asked one city at a time.
  const inputs = await Promise.all(CITIES.map(async ([, lat, lon, kind, , station]) => ({
    members: await modelsByDay(lat, lon, kind),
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
          const quote = priceOf(m);
          if (quote == null || !m.ticker) continue;
          const crowd = quote.p;
          const strike = { type: m.strike_type, floor: m.floor_strike, cap: m.cap_strike };
          // The scored model when the station has a recent record; otherwise the raw ensemble.
          const ours = center != null && shift != null && spread != null ? bucketChance(strike, [center], spread) : values.length ? bucketChance(strike, [ensemble!], DAY_AHEAD_SPREAD) : null;
          rows.push({ label: (m.yes_sub_title ?? "Contract").replace(/\*\*/g, ""), crowd, ours, ticker: m.ticker, closes: m.close_time ?? null, loose: quote.loose || undefined });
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
