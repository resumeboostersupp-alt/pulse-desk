// Scores the prediction-market crowd on settled daily-temperature contracts,
// and a plain day-ahead forecast against it on the same contracts.
//
//   npm run backtest:crowd
//
// For every settled contract the crowd's price is read about 30 hours before
// the contract closed, the evening before the day in question. The forecast is
// Open-Meteo's run from the day before, blurred by a fixed number of degrees.
// Both are then judged on what the station actually recorded.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { bucketChance, brier, bandOf, PRICE_BANDS, DAY_AHEAD_SPREAD } = await import(new URL("../src/lib/events.ts", import.meta.url).href);

const K = "https://api.elections.kalshi.com/trade-api/v2";
const CITIES = [
  ["KXHIGHCHI", 41.98, -87.9, "Chicago"],
  ["KXHIGHMIA", 25.8, -80.29, "Miami"],
  ["KXHIGHAUS", 30.19, -97.67, "Austin"],
  ["KXHIGHTBOS", 42.37, -71.01, "Boston"],
  ["KXHIGHTDC", 38.85, -77.04, "Washington"],
  ["KXHIGHLAX", 33.94, -118.41, "Los Angeles"],
];
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The exchange allows a modest request rate. Go slowly, and when it says to
// wait, wait: a short pause and one more try, a few times, then give up.
async function get(url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(25000) });
    if (res.status === 429 && attempt < 4) {
      await sleep(3000 * (attempt + 1));
      continue;
    }
    if (res.status === 429 || res.status === 403) throw new Error(`Refused (${res.status}). Stop and try again later.`);
    if (!res.ok) throw new Error(`${res.status} for ${url.slice(0, 90)}`);
    return res.json();
  }
}

function eventDay(eventTicker) {
  const m = eventTicker.match(/(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})/);
  return m ? `20${m[1]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[3]}` : null;
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const MODELS = ["gfs_seamless", "ecmwf_ifs025", "icon_seamless", "gem_seamless", "ncep_nbm_conus"];
// Averages to try. "blend" is the three-model one in use; the wider ones add
// Canada's model and the US National Blend of Models.
const BLENDS = { blend: ["gfs_seamless", "ecmwf_ifs025", "icon_seamless"], blend4: ["gfs_seamless", "ecmwf_ifs025", "icon_seamless", "ncep_nbm_conus"], blend5: MODELS };
/** Each model's day-ahead high, keyed by model, city and day. */
const byModel = new Map();
/** The official reading per city and day. */
const actual = new Map();
const cases = [];
/** Official reading minus the day-ahead forecast, per city and day. */
const misses = new Map();
for (const [series, lat, lon, city] of CITIES) {
  // The forecast made the day before, for each of the last weeks.
  const runs = await get(`https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m_previous_day1&temperature_unit=fahrenheit&timezone=auto&past_days=35&forecast_days=1`);
  const forecast = new Map();
  (runs.hourly?.time ?? []).forEach((stamp, i) => {
    const v = runs.hourly.temperature_2m_previous_day1?.[i];
    if (v == null) return;
    const day = stamp.slice(0, 10);
    forecast.set(day, Math.max(forecast.get(day) ?? -Infinity, v));
  });
  // The same day-ahead forecast from three separate weather models, for the blend test.
  const several = await get(`https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m_previous_day1&models=${MODELS.join(",")}&temperature_unit=fahrenheit&timezone=auto&past_days=35&forecast_days=1`);
  for (const model of MODELS) {
    const column = several.hourly?.[`temperature_2m_previous_day1_${model}`] ?? [];
    const highs = new Map();
    (several.hourly?.time ?? []).forEach((stamp, i) => {
      if (column[i] == null) return;
      const day = stamp.slice(0, 10);
      highs.set(day, Math.max(highs.get(day) ?? -Infinity, column[i]));
    });
    for (const [day, value] of highs) byModel.set(`${model}|${city}|${day}`, value);
  }
  for (const [day, value] of forecast) byModel.set(`best_match|${city}|${day}`, value);
  let markets = [];
  let cursor = "";
  for (let page = 0; page < 3; page++) {
    const data = await get(`${K}/markets?series_ticker=${series}&status=settled&limit=200${cursor ? `&cursor=${cursor}` : ""}`);
    markets = markets.concat(data.markets ?? []);
    cursor = data.cursor ?? "";
    if (!cursor) break;
  }
  for (const m of markets) {
    const day = eventDay(m.event_ticker);
    const value = Number(m.expiration_value);
    if (day && Number.isFinite(value)) actual.set(`${city}|${day}`, value);
    if (day && Number.isFinite(value) && forecast.has(day)) misses.set(`${city}|${day}`, value - forecast.get(day));
  }
  // The newest four weeks: recent enough for the price history to be served quickly.
  const cutoff = Date.now() - 28 * 86400000;
  markets = markets.filter((m) => (m.result === "yes" || m.result === "no") && Date.parse(m.close_time) > cutoff);
  for (let i = 0; i < markets.length; i += 2) {
    await Promise.all(markets.slice(i, i + 2).map(async (m) => {
      const close = Math.floor(Date.parse(m.close_time) / 1000);
      const at = close - 30 * 3600;
      try {
        const data = await get(`${K}/series/${series}/markets/${m.ticker}/candlesticks?start_ts=${at - 3 * 3600}&end_ts=${at + 3600}&period_interval=60`);
        const candle = (data.candlesticks ?? []).filter((c) => c.end_period_ts <= at + 3600).at(-1);
        const bid = Number(candle?.yes_bid?.close_dollars);
        const ask = Number(candle?.yes_ask?.close_dollars);
        if (!Number.isFinite(bid) || !Number.isFinite(ask) || ask < bid || ask - bid > 0.1) return;
        const day = eventDay(m.event_ticker);
        const f = day ? forecast.get(day) : undefined;
        const ours = f == null ? null : bucketChance({ type: m.strike_type, floor: m.floor_strike, cap: m.cap_strike }, [f], DAY_AHEAD_SPREAD);
        cases.push({ city, day, crowd: (bid + ask) / 2, ours, yes: m.result === "yes", f, strike: { type: m.strike_type, floor: m.floor_strike, cap: m.cap_strike } });
      } catch (error) {
        if (String(error.message).includes("Refused")) throw error;
      }
    }));
    await sleep(300);
  }
  process.stdout.write(".");
}

const bands = PRICE_BANDS.map(() => ({ n: 0, yes: 0, price: 0 }));
for (const c of cases) {
  const band = bands[bandOf(c.crowd)];
  band.n += 1;
  band.price += c.crowd;
  if (c.yes) band.yes += 1;
}
const both = cases.filter((c) => c.ours != null);
// A contract-by-contract comparison: positive means the forecast missed by more than the crowd.
const gaps = both.map((c) => brier(c.ours, c.yes) - brier(c.crowd, c.yes));
const gap = mean(gaps);
const gapSe = gaps.length > 1 ? Math.sqrt(gaps.reduce((a, b) => a + (b - gap) ** 2, 0) / (gaps.length - 1) / gaps.length) : null;
// The same forecast, corrected with what the station's own recent misses say:
// shifted by their average and blurred by their spread. Only earlier days are
// used for each case, so nothing is learned from the day being judged.
for (const c of cases) {
  c.fixed = null;
  if (c.f == null) continue;
  const earlier = [];
  for (let back = 1; back <= 21; back++) {
    const day = new Date(Date.parse(`${c.day}T00:00:00Z`) - back * 86400000).toISOString().slice(0, 10);
    const miss = misses.get(`${c.city}|${day}`);
    if (miss != null) earlier.push(miss);
  }
  if (earlier.length < 7) continue;
  const shift = mean(earlier);
  const spreadOf = Math.sqrt(earlier.reduce((a, b) => a + (b - shift) ** 2, 0) / (earlier.length - 1));
  c.fixed = bucketChance(c.strike, [c.f + shift], Math.max(1, spreadOf));
}
const fixedCases = cases.filter((c) => c.fixed != null);
const fixedGaps = fixedCases.map((c) => brier(c.fixed, c.yes) - brier(c.crowd, c.yes));
const fixedGap = mean(fixedGaps);
const fixedSe = fixedGaps.length > 1 ? Math.sqrt(fixedGaps.reduce((a, b) => a + (b - fixedGap) ** 2, 0) / (fixedGaps.length - 1) / fixedGaps.length) : null;
const corrected = { contracts: fixedCases.length, crowd: mean(fixedCases.map((c) => brier(c.crowd, c.yes))), plain: mean(fixedCases.map((c) => brier(c.ours, c.yes))), ours: mean(fixedCases.map((c) => brier(c.fixed, c.yes))), gap: fixedGap, gapSe: fixedSe };
// Which forecast is best once each is corrected for its own recent misses at
// that station? "blend" is the plain average of the three models.
const forecastOf = (source, city, day) => {
  const members = BLENDS[source];
  if (!members) return byModel.get(`${source}|${city}|${day}`);
  const parts = members.map((model) => byModel.get(`${model}|${city}|${day}`)).filter((v) => v != null);
  return parts.length === members.length ? parts.reduce((a, b) => a + b, 0) / parts.length : undefined;
};
const SOURCES = ["best_match", ...MODELS, ...Object.keys(BLENDS)];
for (const c of cases) {
  c.by = {};
  for (const source of SOURCES) {
    const f = forecastOf(source, c.city, c.day);
    if (f == null) continue;
    const earlier = [];
    for (let back = 1; back <= 21; back++) {
      const day = new Date(Date.parse(`${c.day}T00:00:00Z`) - back * 86400000).toISOString().slice(0, 10);
      const seen = actual.get(`${c.city}|${day}`);
      const was = forecastOf(source, c.city, day);
      if (seen != null && was != null) earlier.push(seen - was);
    }
    if (earlier.length < 7) continue;
    const shift = mean(earlier);
    const spreadOf = Math.sqrt(earlier.reduce((a, b) => a + (b - shift) ** 2, 0) / (earlier.length - 1));
    c.by[source] = bucketChance(c.strike, [f + shift], Math.max(1, spreadOf));
  }
}
const shared = cases.filter((c) => SOURCES.every((source) => c.by[source] != null));
const sources = SOURCES.map((id) => ({ id, ours: mean(shared.map((c) => brier(c.by[id], c.yes))) }));
// The single default forecast is kept unless another beats it by a margin worth having.
const bestSource = [...sources].sort((a, b) => a.ours - b.ours)[0];
const plainSource = sources.find((x) => x.id === "best_match");
const current = sources.find((x) => x.id === "blend");
const source = current.ours - bestSource.ours > 0.002 ? bestSource.id : plainSource.ours - current.ours > 0.002 ? "blend" : "best_match";
const sourceTest = { contracts: shared.length, crowd: mean(shared.map((c) => brier(c.crowd, c.yes))), sources, source };
const days = [...new Set(cases.map((c) => c.day))].sort();
// Can the two be combined into something better than the crowd alone? The
// forecast used is the one the site shows: the three-model blend with the
// station correction. Learned on the older half of the days, judged on the newer.
const { combineTest } = await import(new URL("../src/lib/combine.ts", import.meta.url).href);
const combine = combineTest(cases.filter((c) => c.by?.blend != null).map((c) => ({ crowd: c.crowd, ours: c.by.blend, yes: c.yes, when: c.day })));
const results = {
  generatedAt: new Date().toISOString(),
  cities: CITIES.map((c) => c[3]),
  from: days[0] ?? null,
  to: days.at(-1) ?? null,
  contracts: cases.length,
  leadHours: 30,
  bands: bands.map((b, i) => ({ band: i, n: b.n, yes: b.yes, price: b.n ? b.price / b.n : null })),
  crowdBrier: mean(cases.map((c) => brier(c.crowd, c.yes))),
  corrected,
  sourceTest,
  combine,
  headToHead: { contracts: both.length, crowd: mean(both.map((c) => brier(c.crowd, c.yes))), ours: mean(both.map((c) => brier(c.ours, c.yes))), gap, gapSe, spread: DAY_AHEAD_SPREAD },
};

const header = `// Generated by \`npm run backtest:crowd\` (scripts/backtest-crowd.mjs). Do not edit by hand.
import type { CombineResult } from "./combine.ts";
export type CrowdResults = {
  generatedAt: string;
  cities: string[];
  from: string | null;
  to: string | null;
  contracts: number;
  leadHours: number;
  bands: Array<{ band: number; n: number; yes: number; price: number | null }>;
  crowdBrier: number | null;
  headToHead: { contracts: number; crowd: number | null; ours: number | null; gap: number | null; gapSe: number | null; spread: number };
  /** The forecast after correcting each station's recent bias, on the contracts with enough earlier days. */
  corrected: { contracts: number; crowd: number | null; plain: number | null; ours: number | null; gap: number | null; gapSe: number | null };
  /** Each forecast source, corrected for its own recent misses, on the contracts all of them cover. */
  sourceTest: { contracts: number; crowd: number | null; sources: Array<{ id: string; ours: number | null }>; source: string };
  /** Whether mixing this site's forecast into the crowd's price, or tempering the crowd's price, beat the crowd alone on the newer half of the days. */
  combine: CombineResult;
};

export const crowdResults: CrowdResults = `;
const target = fileURLToPath(new URL("../src/lib/crowd-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(results)};\n`);

console.log(`\n\n${cases.length} settled contracts, ${results.from} to ${results.to}, priced ${results.leadHours} hours before the close.\n`);
results.bands.forEach((b, i) => console.log(`  priced ${String(Math.round(PRICE_BANDS[i][0] * 100)).padStart(2)}-${String(Math.min(100, Math.round(PRICE_BANDS[i][1] * 100))).padEnd(3)}%  n ${String(b.n).padStart(4)}  avg price ${b.price == null ? "  n/a" : (100 * b.price).toFixed(1).padStart(5) + "%"}  happened ${b.n ? ((100 * b.yes) / b.n).toFixed(1).padStart(5) + "%" : "  n/a"}`));
console.log(`\nMiss score (lower is better; 0.25 is always saying 50%):`);
console.log(`  crowd, all contracts: ${results.crowdBrier?.toFixed(4)}`);
console.log(`  same ${both.length} contracts: crowd ${results.headToHead.crowd?.toFixed(4)}  day-ahead forecast ${results.headToHead.ours?.toFixed(4)}  gap ${gap?.toFixed(4)} ± ${gapSe?.toFixed(4)}`);
console.log(`  with station bias corrected, ${corrected.contracts} contracts: crowd ${corrected.crowd?.toFixed(4)}  plain forecast ${corrected.plain?.toFixed(4)}  corrected ${corrected.ours?.toFixed(4)}  gap to crowd ${corrected.gap?.toFixed(4)} ± ${corrected.gapSe?.toFixed(4)}`);
console.log(`\nCombining, learned on ${combine.learned} contracts before ${combine.from} and judged on ${combine.judged} after: crowd ${combine.crowd?.toFixed(4)}  ours ${combine.ours?.toFixed(4)}`);
console.log(`  mixing in ${Math.round(combine.mix.share * 100)}% of ours: ${combine.mix.miss?.toFixed(4)}  gap ${combine.mix.gap?.toFixed(4)} ± ${combine.mix.gapSe?.toFixed(4)}  ${combine.mix.verdict}`);
console.log(`  tempering the crowd by ${combine.temper.by}: ${combine.temper.miss?.toFixed(4)}  gap ${combine.temper.gap?.toFixed(4)} ± ${combine.temper.gapSe?.toFixed(4)}  ${combine.temper.verdict}`);
console.log(`\nForecast sources on ${sourceTest.contracts} shared contracts (crowd ${sourceTest.crowd?.toFixed(4)}):`);
for (const x of sources) console.log(`  ${x.id.padEnd(14)} ${x.ours?.toFixed(4)}${x.id === source ? "  <- used" : ""}`);
console.log(`\nWrote ${target}`);
