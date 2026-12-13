// Registered test: 2026-12-02-weather-bias-correction (research/register.json).
// Build plan and site-use notes: research/weather-bias-2026-12-02.md.
//
//   node scripts/backtest-weather-bias.mjs
//
// Question: does a fixed per-station, per-season shift of the three weather
// models' forecast of the daily high (GFS, ECMWF IFS 0.25, ICON; each hour as
// predicted 48 hours before it), with a per-station-season spread, give better
// chances for Kalshi's daily-high ranges than the same forecast unshifted?
//
// Order of work, so that nothing is scored before the data checks are done:
//   1. contracts from data/cache/accuracy-kalshi.json 'picked' (no network);
//   2. settled highs from the ACIS station-data service, one request per
//      station, at least 6 s apart, cached to data/cache/weather-bias-acis-*.json;
//   3. the check step (do the settled highs agree with Kalshi's outcomes?),
//      printed and written to the results draft BEFORE any forecast is asked for;
//   4. forecasts from Open-Meteo's previous-runs API, 3 yearly chunks per
//      station, at least 3 s apart, cached to data/cache/weather-bias-om-*.json;
//   5. optional crowd prices, read-only from the Becker archive on disk,
//      cached to data/cache/weather-bias-crowd.json;
//   6. score, print and write src/lib/weather-bias-results.ts.
//
// Network: only data.rcc-acis.org and previous-runs-api.open-meteo.com. Every
// response is cached and never fetched again. On the first 429, 403 or bot
// challenge from a host the script stops using it, keeps the cache and marks
// the run VOID, as the entry says. It never retries and never switches client.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const REGISTER_ID = "2026-12-02-weather-bias-correction";
const entry = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!entry) throw new Error("The registered test is missing from research/register.json.");

// models5 (2026-12-12): PULSE_CACHE names another cache folder; M5_WEATHER_DUMP=<file> writes each scored contract's
// corrected chance and outcome to that file and stops before anything else is written. In dump mode no request is
// made (a missing cached file stops that host, as a refusal would). Neither changes the registered procedure.
const DUMP = process.env.M5_WEATHER_DUMP || null;
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const TARGET = here("../src/lib/weather-bias-results.ts");
const BECKER = `${CACHE}becker/data/kalshi/`;
const BECKER_ARCHIVE = `${CACHE}becker/data.tar.zst`;
const BECKER_REGISTERED_BYTES = 36020641508; // byte count registered for the archive by 2026-12-02-kalshi-longshot-fills

// ---------- registered constants ----------
const ORDER = ["NY", "PHIL", "MIA", "CHI", "AUS", "DEN", "LAX"]; // placebo order, NY follows LAX
const SERIES_STATION = { NY: "KNYC", PHIL: "KPHL", MIA: "KMIA", AUS: "KAUS", DEN: "KDEN", LAX: "KLAX", CHI: null };
const GMT = { NY: 5, PHIL: 5, MIA: 5, CHI: 6, AUS: 6, DEN: 7, LAX: 8 };
const ACIS_STATIONS = ["KNYC", "KPHL", "KMIA", "KMDW", "KORD", "KAUS", "KDEN", "KLAX"];
const ACIS_START = "2010-01-01", ACIS_END = "2026-09-30";
const OM_START = "2024-02-06", OM_END = "2026-09-30";
const OM_CHUNKS = [["2024", "2024-02-06", "2024-12-31"], ["2025", "2025-01-01", "2025-12-31"], ["2026", "2026-01-01", "2026-09-30"]];
const MODELS = ["gfs_seamless", "ecmwf_ifs025", "icon_seamless"];
const SCORE_START = "2025-05-19", SCORE_END = "2026-09-30";
const HALVES = [["H1", "2025-05-19", "2026-01-23"], ["H2", "2026-01-24", "2026-09-30"]];
const CLIM_END = "2025-05-18";
const MIN_CELL = 30, SD_FLOOR = 1.0, CLIP = [0.001, 0.999], SITE_CLIP = [0.01, 0.99];
const DAY_AHEAD_SPREAD = 2.5; // src/lib/events.ts
const CONSISTENCY_MIN = 0.97, COVERAGE_MIN = 0.9, LAG = 7, MIN_HALF_DAYS = 40, MIN_CROWD_HALF = 100;
const ACIS_GAP_MS = 6000, OM_GAP_MS = 3000;
const HOSTS = { acis: "data.rcc-acis.org", om: "previous-runs-api.open-meteo.com" };

// ---------- helpers ----------
/** Standard normal cumulative probability, the same approximation as phi in src/lib/events.ts. */
function phi(x) {
  if (x === Infinity) return 1;
  if (x === -Infinity) return 0;
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
const clip = (p, [a, b] = CLIP) => Math.min(b, Math.max(a, p));
const chanceNormal = (lo, hi, mu, sigma) => phi((hi + 0.5 - mu) / sigma) - phi((lo - 0.5 - mu) / sigma);
const logLoss = (p, y) => -(y ? Math.log(p) : Math.log(1 - p));
const brier = (p, y) => (p - (y ? 1 : 0)) ** 2;
const r = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const dayIdx = (d) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);
const idxDay = (i) => new Date(i * 86400000).toISOString().slice(0, 10);
const lastDayOfPrevMonth = (ym) => idxDay(dayIdx(`${ym}-01`) - 1);
const seasonOf = (d) => { const m = +d.slice(5, 7); return m === 12 || m <= 2 ? "DJF" : m <= 5 ? "MAM" : m <= 8 ? "JJA" : "SON"; };
const SEASONS = ["DJF", "MAM", "JJA", "SON"];
const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const NONLEAP_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
function doy(d) { let m = +d.slice(5, 7), day = +d.slice(8, 10); if (m === 2 && day === 29) day = 28; return NONLEAP_START[m - 1] + day - 1; }
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
function sampleSd(a) { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); }
const rms = (a) => (a.length ? Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length) : null);

/** Mean over station-days with a Bartlett (Newey-West) standard error over calendar dates. */
function hac(items, lag) {
  const N = items.length;
  if (N < 2) return { n: N, mean: N ? items[0].x : null, se: null };
  const m = items.reduce((s, it) => s + it.x, 0) / N;
  const T = new Map();
  for (const it of items) T.set(it.d, (T.get(it.d) ?? 0) + (it.x - m));
  let v = 0;
  for (const t of T.values()) v += t * t;
  for (let l = 1; l <= lag; l++) {
    let s = 0;
    for (const [d, t] of T) { const u = T.get(d - l); if (u !== undefined) s += t * u; }
    v += 2 * (1 - l / (lag + 1)) * s;
  }
  return { n: N, mean: m, se: v > 0 ? Math.sqrt(v) / N : null };
}
function stat(items) {
  const main = hac(items, LAG);
  return { n: main.n, mean: r(main.mean, 5), se: r(main.se, 5), t: main.se ? r(main.mean / main.se, 3) : null, seLag3: r(hac(items, 3).se, 5), seLag14: r(hac(items, 14).se, 5) };
}

// ---------- network (two hosts only) ----------
const network = { requests: 0, refused: [], blocked: {}, log: [] };
let lastCall = { acis: 0, om: 0 };
async function getJson(hostKey, url, init) {
  const u = new URL(url);
  if (u.hostname !== HOSTS[hostKey]) throw new Error(`Refusing a request to ${u.hostname}: only ${Object.values(HOSTS).join(" and ")} are allowed.`);
  if (DUMP) network.blocked[hostKey] ??= "dump mode: no request is made";
  if (network.blocked[hostKey]) return { stopped: true };
  const gap = hostKey === "acis" ? ACIS_GAP_MS : OM_GAP_MS;
  const wait = lastCall[hostKey] + gap - Date.now();
  if (wait > 0) await sleep(wait);
  network.requests++;
  let res, text;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(180000) });
    text = await res.text();
  } catch (e) {
    lastCall[hostKey] = Date.now();
    network.blocked[hostKey] = `network error: ${e.message}`;
    network.log.push(`${u.hostname}: network error ${e.message}; host stopped, no retry`);
    return { stopped: true };
  }
  lastCall[hostKey] = Date.now();
  const challenge = /<html|captcha|challenge|cf-chl/i.test(text.slice(0, 2000));
  if (res.status === 429 || res.status === 403 || challenge) {
    network.blocked[hostKey] = `HTTP ${res.status}${challenge ? " (challenge page)" : ""}`;
    network.refused.push(`${u.hostname}: ${network.blocked[hostKey]}`);
    network.log.push(`${u.hostname}: ${network.blocked[hostKey]}; host stopped, cache kept, no retry`);
    return { stopped: true, refused: true };
  }
  if (!res.ok) {
    network.blocked[hostKey] = `HTTP ${res.status}: ${text.slice(0, 200)}`;
    network.log.push(`${u.hostname}: ${network.blocked[hostKey]}; host stopped, no retry`);
    return { stopped: true };
  }
  return { json: JSON.parse(text) };
}

// ---------- 1. contracts ----------
const accuracy = JSON.parse(readFileSync(`${CACHE}accuracy-kalshi.json`, "utf8"));
const picked = accuracy.picked.filter((c) => String(c.t).startsWith("KXHIGH"));
const TICKER = /^KXHIGH([A-Z]+)-(\d\d)([A-Z]{3})(\d\d)-([BT])(\d+(?:\.\d+)?)$/;
const groups = new Map(); // "SERIES|date" -> { series, code, date, raw: [] }
const droppedReasons = {};
const drop = (why) => { droppedReasons[why] = (droppedReasons[why] ?? 0) + 1; };
let patternFailContracts = 0;
for (const c of picked) {
  const m = String(c.t).match(TICKER);
  // A contract that fails the pattern drops its series-date: group by the part before the last '-'.
  const head = String(c.t).split("-").slice(0, 2).join("-");
  const key = m ? `${m[1]}|20${m[2]}-${String(MONTHS[m[3]] ?? 0).padStart(2, "0")}-${m[4]}` : `?|${head}`;
  let g = groups.get(key);
  if (!g) { g = { code: m?.[1] ?? null, date: m ? key.split("|")[1] : null, raw: [], bad: false }; groups.set(key, g); }
  g.raw.push({ c, m });
  if (!m || !MONTHS[m[3]] || !(m[1] in SERIES_STATION)) { g.bad = true; patternFailContracts++; }
}
const seriesDates = []; // { code, date, contracts: [{ ticker, lo, hi, yes, close }] }
for (const g of groups.values()) {
  if (g.bad) { drop("ticker fails the pattern or names an unknown series"); continue; }
  const bs = [], ts = [];
  let bad = false;
  for (const { c, m } of g.raw) {
    const v = Number(m[6]);
    if (m[5] === "B") { if (Math.abs(v - Math.floor(v) - 0.5) > 1e-9) bad = true; bs.push({ c, v }); }
    else { if (!Number.isInteger(v)) bad = true; ts.push({ c, v }); }
  }
  if (bad) { drop("B value not ending .5 or T value not whole"); continue; }
  const contracts = [];
  for (const { c, v } of bs) contracts.push({ ticker: c.t, lo: v - 0.5, hi: v + 0.5, yes: !!c.yes, close: c.close });
  let tailBad = false;
  for (const { c, v } of ts) {
    const below = bs.every((b) => v < b.v), above = bs.every((b) => v > b.v);
    if (below === above) { tailBad = true; break; }
    if (below) contracts.push({ ticker: c.t, lo: -Infinity, hi: v - 1, yes: !!c.yes, close: c.close });
    else contracts.push({ ticker: c.t, lo: v + 1, hi: Infinity, yes: !!c.yes, close: c.close });
  }
  if (tailBad) { drop("tail neither below nor above every B value"); continue; }
  if (contracts.filter((x) => x.yes).length > 1) { drop("more than one 'yes'"); continue; }
  seriesDates.push({ code: g.code, date: g.date, contracts });
}
seriesDates.sort((a, b) => a.date.localeCompare(b.date) || ORDER.indexOf(a.code) - ORDER.indexOf(b.code));
const contractDates = { from: seriesDates[0]?.date ?? null, to: seriesDates.at(-1)?.date ?? null };
const keptPatternContracts = seriesDates.reduce((s, g) => s + g.contracts.length, 0);
const perSeriesCount = Object.fromEntries(ORDER.map((s) => [s, seriesDates.filter((g) => g.code === s).length]));
const contractsPerDate = {};
for (const g of seriesDates) contractsPerDate[g.contracts.length] = (contractsPerDate[g.contracts.length] ?? 0) + 1;
console.log(`Register ${REGISTER_ID} (registered ${entry.registered}).`);
console.log(`\n1. CONTRACTS. KXHIGH entries in 'picked': ${picked.length.toLocaleString("en-US")} contracts in ${groups.size.toLocaleString("en-US")} series-dates, ticker dates ${contractDates.from}..${contractDates.to}.`);
console.log(`   Series-dates passing the pattern, tail and one-yes checks: ${seriesDates.length.toLocaleString("en-US")} (${keptPatternContracts.toLocaleString("en-US")} contracts). Dropped: ${JSON.stringify(droppedReasons)}${patternFailContracts ? `, ${patternFailContracts} contracts failed the pattern` : ""}.`);
console.log(`   Per series: ${JSON.stringify(perSeriesCount)}. Contracts per series-date: ${JSON.stringify(contractsPerDate)}. Series-dates with no 'yes' among the recorded contracts: ${seriesDates.filter((g) => !g.contracts.some((c) => c.yes)).length}.`);

// ---------- 2. settled highs (ACIS) ----------
console.log(`\n2. SETTLED HIGHS from ${HOSTS.acis} (StnData, maxt, ${ACIS_START}..${ACIS_END}), cached to data/cache/weather-bias-acis-<STATION>.json.`);
const highs = {}; // icao -> Map(date -> int)
const acisRequests = [];
for (const icao of ACIS_STATIONS) {
  const path = `${CACHE}weather-bias-acis-${icao}.json`;
  let json, cached = existsSync(path);
  if (cached) json = JSON.parse(readFileSync(path, "utf8"));
  else {
    const got = await getJson("acis", "https://data.rcc-acis.org/StnData", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sid: icao, sdate: ACIS_START, edate: ACIS_END, elems: [{ name: "maxt" }] }) });
    if (got.stopped) { console.log(`   ${icao}: host stopped (${network.blocked.acis}).`); acisRequests.push({ icao, cached: false, days: 0, firstDate: null, lastDate: null, missing: 0 }); continue; }
    json = got.json;
    writeFileSync(path, JSON.stringify(json));
  }
  const map = new Map();
  let missing = 0;
  for (const row of json.data ?? []) {
    const v = String(row[1]).trim();
    if (/^-?\d+$/.test(v)) map.set(row[0], Number(v)); else missing++;
  }
  highs[icao] = map;
  const dates = [...map.keys()].sort();
  acisRequests.push({ icao, cached, days: map.size, firstDate: dates[0] ?? null, lastDate: dates.at(-1) ?? null, missing });
  if (icao === ACIS_STATIONS[0]) console.log(`   Shape (${icao}): keys ${JSON.stringify(Object.keys(json))}, meta ${JSON.stringify(json.meta)}, first rows ${JSON.stringify((json.data ?? []).slice(0, 2))}, last row ${JSON.stringify((json.data ?? []).at(-1))}.`);
  console.log(`   ${icao}: ${cached ? "from cache" : "fetched"}; ${map.size.toLocaleString("en-US")} numeric days ${dates[0]}..${dates.at(-1)}, ${missing} missing or non-numeric.`);
}

// ---------- 3. check step ----------
function satisfies(contract, R) { return (R >= contract.lo && R <= contract.hi) === contract.yes; }
function checkStation(code, icao) {
  const list = seriesDates.filter((g) => g.code === code);
  let consistent = 0, missingHigh = 0, inconsistent = 0;
  const keptDates = new Set();
  for (const g of list) {
    const R = highs[icao]?.get(g.date);
    if (R == null) { missingHigh++; continue; }
    if (g.contracts.every((c) => satisfies(c, R))) { consistent++; keptDates.add(g.date); } else inconsistent++;
  }
  return { series: code, station: code, icao, seriesDates: list.length, consistent, missingHigh, inconsistent, rate: list.length ? r(consistent / list.length, 4) : null, excluded: false, reason: null, keptDates };
}
const checkRows = [];
const chiMdw = checkStation("CHI", "KMDW"), chiOrd = checkStation("CHI", "KORD");
const chiChosen = (chiOrd.rate ?? -1) > (chiMdw.rate ?? -1) ? "KORD" : "KMDW";
SERIES_STATION.CHI = chiChosen;
for (const code of ORDER) {
  if (code === "CHI") { checkRows.push({ ...chiMdw, chosen: chiChosen === "KMDW" }); checkRows.push({ ...chiOrd, chosen: chiChosen === "KORD" }); }
  else checkRows.push({ ...checkStation(code, SERIES_STATION[code]), chosen: true });
}
for (const row of checkRows) if (row.chosen && (row.rate == null || row.rate < CONSISTENCY_MIN)) { row.excluded = true; row.reason = `consistency ${row.rate == null ? "unknown" : (row.rate * 100).toFixed(2) + "%"} is below 97%`; }
const chosenRows = checkRows.filter((x) => x.chosen);
const excludedStations = chosenRows.filter((x) => x.excluded).map((x) => ({ station: x.series, icao: x.icao, reason: x.reason }));
const keptStations = ORDER.filter((s) => !excludedStations.some((e) => e.station === s));
const keptDatesBy = Object.fromEntries(chosenRows.map((x) => [x.series, x.keptDates]));
console.log(`\n3. CHECK STEP (a series-date is kept only if its ACIS high satisfies every recorded outcome):`);
for (const x of checkRows) console.log(`   ${x.series.padEnd(5)} ${x.icao}: ${x.consistent}/${x.seriesDates} consistent (${x.rate == null ? "n/a" : (x.rate * 100).toFixed(2) + "%"}); ${x.inconsistent} disagree, ${x.missingHigh} without an ACIS high${x.series === "CHI" ? (x.chosen ? "  <- chosen for Chicago" : "  (not chosen)") : ""}${x.excluded ? `  EXCLUDED: ${x.reason}` : ""}`);
console.log(`   Chicago: KMDW ${chiMdw.rate}, KORD ${chiOrd.rate}; chosen ${chiChosen} (higher rate, ties to KMDW). Stations excluded: ${excludedStations.length ? excludedStations.map((e) => `${e.station} (${e.reason})`).join("; ") : "none"}.`);
const kill = [];
if (Object.keys(network.blocked).length && network.blocked.acis) kill.push(`ACIS host stopped during the build: ${network.blocked.acis}`);
if (excludedStations.length > 1) kill.push(`${excludedStations.length} stations are below 97% consistency (more than one)`);

// ---------- output writer ----------
const deviations = [
  "The build plan asks the script to add a 'weather-bias' line to package.json; the task this run was given forbids editing package.json, so no line was added. Run with `node scripts/backtest-weather-bias.mjs`.",
  "Consistency rate = series-dates whose ACIS high satisfies every recorded outcome, divided by all of that station's series-dates; a series-date with no ACIS high counts as not consistent (it cannot be kept). The missing count is reported beside it.",
  "Training days are every day from 2024-02-06 to the end of the month before the refit with both a three-model forecast F and an ACIS high at the station, whether or not Kalshi listed a contract that day (the entry says 'every training day ... that has both F and a settled high').",
  "The 'results draft' of build-plan step 3 is this same results file, written with the check-step data and no scores before any forecast is requested, then overwritten by the full run.",
  "The previous_day1 variant is scored on the registered station-days that also have a complete previous_day1 forecast; it is fitted the same way (station-season cell, 30-day fallback, monthly expanding refits).",
  "Per-model rows in the score table are means over station-days of each station-day's mean contract score (the registered unit). The crowd row and the 'corrected on crowd contracts' row use only contracts with a crowd price.",
  "The central 80% interval is mu +/- 1.2816 sigma of CORRECTED; a settled high counts as inside when it lies within those bounds (no half-degree widening).",
  "The crowd halves are cut by sorting crowd-priced station-days by date (then station order) and taking the first floor(n/2) as the first half, so the counts differ by at most one.",
  "The Becker archive is treated as verified complete because data.tar.zst on disk has exactly the byte count registered for it by 2026-12-02-kalshi-longshot-fills (36,020,641,508) and its Kalshi files are unpacked; no separate owner sign-off for this test was found on disk. Crowd close_time is read from the archive's markets files.",
  "Calendar dates for the standard errors run over each half's own date range; a date with no station-day adds zero.",
];
const STATEMENTS = [
  "This tests the three-model deterministic blend (GFS, ECMWF IFS 0.25, ICON; hourly maximum over the local standard-time day, averaged), not the live ensemble share, which has no day-ahead archive, and not the six-model average the 'open-meteo-models' row shows.",
  "'picked' dropped one contract per day at random (on 583 days the dropped one was the winner); scoring uses only the recorded contracts and their recorded outcome.",
  "previous_day2 puts each hour's forecast about 48 hours before that hour, so the afternoon high comes from a run about two days old, older than what the live page reads.",
  "previous_day1 (a variant, not part of PASS): its last evening hours may come from runs published after the climate day began.",
  "The crowd line covers only the archive's span (trades to 2025-11-25) and crowd prices are 30-36 hours before close, newer than the forecast.",
];
function emit(obj) {
  if (DUMP) return;
  const header = "// Generated by `node scripts/backtest-weather-bias.mjs`. Do not edit by hand.\n";
  const types = `/** A mean over station-days of (comparison score - CORRECTED score); positive means CORRECTED is better. Standard errors are Bartlett/Newey-West over calendar dates; t uses the registered lag 7. */
export type WeatherBiasStat = { n: number; mean: number | null; se: number | null; t: number | null; seLag3: number | null; seLag14: number | null };
export type WeatherBiasGain = { logLoss: WeatherBiasStat; brier: WeatherBiasStat };
export type WeatherBiasGains = { uncorrected: WeatherBiasGain; climatology: WeatherBiasGain; placebo: WeatherBiasGain; pooled: WeatherBiasGain; stationOnly: WeatherBiasGain; previousDay1: WeatherBiasGain; fixedSpread25: WeatherBiasGain; clip1to99: WeatherBiasGain };
export type WeatherBiasHalf = { name: string; from: string; to: string; stationDays: number; contracts: number; gains: WeatherBiasGains };
export type WeatherBiasCheckRow = { series: string; icao: string; chosen: boolean; seriesDates: number; consistent: number; inconsistent: number; missingHigh: number; rate: number | null; excluded: boolean; reason: string | null };
export type WeatherBiasCell = { station: string; icao: string; season: string; n: number; offset: number | null; sd: number | null; rmsUncorrected: number | null; fallback: boolean };
export type WeatherBiasRefit = { month: string; station: string; icao: string; season: string; n: number; offset: number | null; sd: number | null; rmsUncorrected: number | null; fallback: boolean; placeboOffset: number | null; pooledOffset: number | null; pooledSd: number | null; pooledN: number; stationOnlyOffset: number | null; stationOnlySd: number | null; stationOnlyN: number; day1Offset: number | null; day1Sd: number | null; day1N: number };
export type WeatherBiasScoreRow = { half: string; station: string; model: string; stationDays: number; contracts: number; logLoss: number | null; brier: number | null };
export type WeatherBiasCalibrationRow = { bin: string; n: number; meanChance: number | null; observed: number | null };
export type WeatherBiasCoverage = { station: string; icao: string; keptStationDays: number; withF: number; share: number | null; withPreviousDay1: number };
export type WeatherBiasCrowdHalf = { from: string; to: string; stationDays: number; contracts: number; logLoss: WeatherBiasStat; brier: WeatherBiasStat };
export type WeatherBiasResults = {
  generatedAt: string;
  registerId: string;
  registered: string;
  stage: string;
  sources: { contracts: string; settledHighs: string; forecast: string; crowd: string };
  data: {
    contracts: number; seriesDates: number; contractDates: { from: string | null; to: string | null };
    droppedSeriesDates: { reason: string; count: number }[]; perSeriesDates: { series: string; count: number }[];
    check: WeatherBiasCheckRow[]; chicago: { KMDW: number | null; KORD: number | null; chosen: string };
    stationsKept: { station: string; icao: string }[]; stationsExcluded: { station: string; icao: string; reason: string | null }[];
    keptSeriesDates: number; keptContracts: number; scoredStationDays: number | null; scoredContracts: number | null;
    coverage: WeatherBiasCoverage[]; coverageAll: number | null;
    trainingRange: { from: string; to: string }; scoringRange: { from: string; to: string }; climatologyRange: { from: string; to: string };
    acis: { icao: string; cached: boolean; days: number; firstDate: string | null; lastDate: string | null; missing: number }[];
    openMeteo: { station: string; icao: string; year: string; cached: boolean; hours: number }[];
    network: { requests: number; refused: string[]; log: string[] };
  };
  finalFit: WeatherBiasCell[];
  refits: WeatherBiasRefit[];
  halves: WeatherBiasHalf[];
  whole: WeatherBiasHalf | null;
  placebo: { logLoss: WeatherBiasStat; brier: WeatherBiasStat; passed: boolean } | null;
  pooled: { logLoss: WeatherBiasStat; brier: WeatherBiasStat; stationSpecific: boolean; label: string } | null;
  crowd: { status: string; pricedContracts: number; pricedStationDays: number; archiveVerified: boolean; halves: WeatherBiasCrowdHalf[]; note: string };
  scores: WeatherBiasScoreRow[];
  calibration: WeatherBiasCalibrationRow[];
  inside80: { stationDays: number; inside: number; share: number | null };
  statements: string[];
  kill: { void: boolean; reasons: string[] };
  passParts: { a: boolean; b: boolean; c: boolean; d: boolean } | null;
  pass: boolean;
  verdict: string;
  deviations: string[];
};
`;
  writeFileSync(TARGET, `${header}${types}\nexport const weatherBias: WeatherBiasResults = ${JSON.stringify(obj, null, 2)};\n`);
}
const checkOut = checkRows.map(({ series, icao, chosen, seriesDates, consistent, inconsistent, missingHigh, rate, excluded, reason }) => ({ series, icao, chosen, seriesDates, consistent, inconsistent, missingHigh, rate, excluded, reason }));
const keptSeriesDates = seriesDates.filter((g) => keptStations.includes(g.code) && keptDatesBy[g.code]?.has(g.date));
const base = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: entry.registered,
  stage: "check",
  sources: {
    contracts: "data/cache/accuracy-kalshi.json 'picked' (KXHIGH entries)",
    settledHighs: "NOAA ACIS StnData, POST https://data.rcc-acis.org/StnData, maxt, 2010-01-01..2026-09-30",
    forecast: "Open-Meteo Previous Runs API, https://previous-runs-api.open-meteo.com/v1/forecast, hourly temperature_2m_previous_day2 (and previous_day1 for a variant), gfs_seamless + ecmwf_ifs025 + icon_seamless, °F, Etc/GMT+N",
    crowd: "Becker archive on disk (data/cache/becker/data/kalshi/), last trade 30-36 h before close, read-only",
  },
  data: {
    contracts: picked.length, seriesDates: groups.size, contractDates,
    droppedSeriesDates: Object.entries(droppedReasons).map(([reason, count]) => ({ reason, count })),
    perSeriesDates: ORDER.map((s) => ({ series: s, count: perSeriesCount[s] })),
    check: checkOut, chicago: { KMDW: chiMdw.rate, KORD: chiOrd.rate, chosen: chiChosen },
    stationsKept: keptStations.map((s) => ({ station: s, icao: SERIES_STATION[s] })), stationsExcluded: excludedStations,
    keptSeriesDates: keptSeriesDates.length, keptContracts: keptSeriesDates.reduce((s, g) => s + g.contracts.length, 0),
    scoredStationDays: null, scoredContracts: null, coverage: [], coverageAll: null,
    trainingRange: { from: OM_START, to: "2026-08-31" }, scoringRange: { from: SCORE_START, to: SCORE_END }, climatologyRange: { from: ACIS_START, to: CLIM_END },
    acis: acisRequests, openMeteo: [], network: { requests: network.requests, refused: network.refused, log: network.log },
  },
  finalFit: [], refits: [], halves: [], whole: null, placebo: null, pooled: null,
  crowd: { status: "not computed", pricedContracts: 0, pricedStationDays: 0, archiveVerified: false, halves: [], note: "" },
  scores: [], calibration: [], inside80: { stationDays: 0, inside: 0, share: null },
  statements: STATEMENTS, kill: { void: kill.length > 0, reasons: kill }, passParts: null, pass: false,
  verdict: "Draft: check step written; no forecast requested and nothing scored yet.", deviations,
};
emit(base);
console.log(`   Check step written to ${TARGET.split("/pulse-desk/")[1]} (draft) before any forecast request. Kept series-dates: ${base.data.keptSeriesDates.toLocaleString("en-US")} (${base.data.keptContracts.toLocaleString("en-US")} contracts).`);
function finishVoid(stage) {
  base.stage = stage;
  base.kill = { void: true, reasons: kill };
  base.verdict = `VOID: ${kill.join("; ")}. Re-run unchanged only when fixed.`;
  base.data.network = { requests: network.requests, refused: network.refused, log: network.log };
  emit(base);
  console.log(`\n${base.verdict}`);
  process.exit(0);
}
if (kill.length) finishVoid("void after check");

// ---------- 4. forecasts ----------
console.log(`\n4. FORECASTS from ${HOSTS.om} (${OM_START}..${OM_END}, 3 yearly chunks per station), cached to data/cache/weather-bias-om-<STATION>-<YEAR>.json.`);
const stationLatLon = { KNYC: [40.78, -73.97], KPHL: [39.87, -75.23], KMIA: [25.8, -80.29], KMDW: [41.79, -87.75], KORD: [41.98, -87.9], KAUS: [30.19, -97.67], KDEN: [39.85, -104.66], KLAX: [33.94, -118.41] }; // STATIONS in src/lib/outside/nws.ts
{ // confirm against the source file, so a changed table is noticed
  const nws = readFileSync(here("../src/lib/outside/nws.ts"), "utf8");
  for (const [icao, [lat, lon]] of Object.entries(stationLatLon)) {
    const m = nws.match(new RegExp(`id: "${icao}"[^}]*lat: (-?[\\d.]+), lon: (-?[\\d.]+)`));
    if (!m || Number(m[1]) !== lat || Number(m[2]) !== lon) throw new Error(`Station ${icao} lat/lon differ from src/lib/outside/nws.ts`);
  }
}
const forecast = {}; // code -> Map(date -> { f2, f1 })
const omRequests = [];
let shapePrinted = false;
for (const code of ORDER) {
  const icao = SERIES_STATION[code];
  const [lat, lon] = stationLatLon[icao];
  const hourly = new Map(); // time -> { d2: {model: v}, d1: {...} }
  for (const [year, sd, ed] of OM_CHUNKS) {
    const path = `${CACHE}weather-bias-om-${icao}-${year}.json`;
    let json, cached = existsSync(path);
    if (cached) json = JSON.parse(readFileSync(path, "utf8"));
    else {
      const q = new URLSearchParams({ latitude: String(lat), longitude: String(lon), hourly: "temperature_2m_previous_day1,temperature_2m_previous_day2", models: MODELS.join(","), temperature_unit: "fahrenheit", timezone: `Etc/GMT+${GMT[code]}`, start_date: sd, end_date: ed });
      const got = await getJson("om", `https://previous-runs-api.open-meteo.com/v1/forecast?${q}`);
      if (got.stopped) {
        console.log(`   ${icao} ${year}: host stopped (${network.blocked.om}).`);
        if (got.refused) { kill.push(`Open-Meteo previous-runs host refused: ${network.blocked.om}`); finishVoid("void during forecasts"); }
        omRequests.push({ station: code, icao, year, cached: false, hours: 0 });
        continue;
      }
      json = got.json;
      writeFileSync(path, JSON.stringify(json));
    }
    const h = json.hourly ?? {};
    if (!shapePrinted) { console.log(`   Shape (${icao} ${year}): top keys ${JSON.stringify(Object.keys(json))}, timezone ${json.timezone}, utc_offset_seconds ${json.utc_offset_seconds}, grid ${json.latitude},${json.longitude}; hourly keys ${JSON.stringify(Object.keys(h))}; first time ${h.time?.[0]}, last ${h.time?.at(-1)}.`); shapePrinted = true; }
    const times = h.time ?? [];
    for (let i = 0; i < times.length; i++) {
      const rec = { d2: {}, d1: {} };
      for (const m of MODELS) { rec.d2[m] = h[`temperature_2m_previous_day2_${m}`]?.[i] ?? null; rec.d1[m] = h[`temperature_2m_previous_day1_${m}`]?.[i] ?? null; }
      hourly.set(times[i], rec);
    }
    omRequests.push({ station: code, icao, year, cached, hours: times.length });
    console.log(`   ${icao} ${year}: ${cached ? "from cache" : "fetched"}; ${times.length.toLocaleString("en-US")} hours.`);
  }
  // Daily model highs: max of the 24 hourly values 00:00..23:00 of the standard-time day, only if all 24 exist.
  const days = new Map();
  for (let i = dayIdx(OM_START); i <= dayIdx(OM_END); i++) {
    const d = idxDay(i);
    const out = {};
    for (const lead of ["d2", "d1"]) {
      const mh = [];
      for (const m of MODELS) {
        let mx = -Infinity, ok = true;
        for (let hr = 0; hr < 24 && ok; hr++) {
          const v = hourly.get(`${d}T${String(hr).padStart(2, "0")}:00`)?.[lead][m];
          if (v == null || !Number.isFinite(v)) ok = false; else if (v > mx) mx = v;
        }
        if (ok) mh.push(mx);
      }
      out[lead] = mh.length === 3 ? (mh[0] + mh[1] + mh[2]) / 3 : null;
    }
    days.set(d, { f2: out.d2, f1: out.d1 });
  }
  forecast[code] = days;
}
base.data.openMeteo = omRequests;
if (network.blocked.om) kill.push(`Open-Meteo host stopped during the build: ${network.blocked.om}`);

// Training rows per station: date, residual (previous_day2), residual (previous_day1).
const train = {};
for (const code of ORDER) {
  const icao = SERIES_STATION[code];
  const rows = [];
  for (const [d, f] of forecast[code]) {
    const R = highs[icao]?.get(d);
    if (R == null) continue;
    rows.push({ d, season: seasonOf(d), r2: f.f2 == null ? null : R - f.f2, r1: f.f1 == null ? null : R - f.f1 });
  }
  train[code] = rows;
}

// Coverage of kept scoring station-days.
const coverage = [];
let covAll = 0, covWith = 0;
for (const code of keptStations) {
  const list = keptSeriesDates.filter((g) => g.code === code && g.date >= SCORE_START && g.date <= SCORE_END);
  const withF = list.filter((g) => forecast[code].get(g.date)?.f2 != null).length;
  const with1 = list.filter((g) => forecast[code].get(g.date)?.f1 != null).length;
  coverage.push({ station: code, icao: SERIES_STATION[code], keptStationDays: list.length, withF, share: list.length ? r(withF / list.length, 4) : null, withPreviousDay1: with1 });
  covAll += list.length; covWith += withF;
}
base.data.coverage = coverage;
base.data.coverageAll = covAll ? r(covWith / covAll, 4) : null;
console.log(`   Kept scoring station-days with a complete F (all three models, all 24 hours): ${covWith}/${covAll} (${covAll ? ((covWith / covAll) * 100).toFixed(2) : "n/a"}%).`);
for (const c of coverage) console.log(`     ${c.station.padEnd(5)} ${c.icao}: ${c.withF}/${c.keptStationDays} (${c.share == null ? "n/a" : (c.share * 100).toFixed(2) + "%"}); previous_day1 complete on ${c.withPreviousDay1}`);
if (!covAll || covWith / covAll < COVERAGE_MIN) kill.push(`only ${covAll ? ((covWith / covAll) * 100).toFixed(2) : 0}% of kept scoring station-days have a complete F (below 90%)`);
if (kill.length) finishVoid("void after forecasts");

// ---------- 5. crowd prices (optional, read-only) ----------
console.log(`\n5. CROWD PRICES (optional) from the Becker archive on disk.`);
let archiveBytes = null;
try { archiveBytes = (await import("node:fs")).statSync(BECKER_ARCHIVE).size; } catch { archiveBytes = null; }
const archiveVerified = archiveBytes === BECKER_REGISTERED_BYTES && existsSync(`${BECKER}trades`) && existsSync(`${BECKER}markets`);
const crowdPath = `${CACHE}weather-bias-crowd.json`;
let crowd = null; // ticker -> { price, at, close }
if (!archiveVerified) console.log(`   Archive not verified (size ${archiveBytes} vs registered ${BECKER_REGISTERED_BYTES}); no crowd prices.`);
else if (existsSync(crowdPath)) { crowd = JSON.parse(readFileSync(crowdPath, "utf8")).prices; console.log(`   From cache: ${Object.keys(crowd).length} contracts with a crowd price.`); }
else {
  const { asyncBufferFromFile, parquetMetadataAsync, parquetReadObjects } = await import("hyparquet");
  const { compressors } = await import("hyparquet-compressors");
  const ms = (v) => (v instanceof Date ? v.getTime() : typeof v === "bigint" ? Number(v / 1000000n) : Number(v));
  const want = new Set(picked.map((c) => c.t));
  const overlaps = (md, lo, hi) => { // ticker statistics overlap the KXHIGH range?
    const col = md.row_groups.flatMap((g) => g.columns).filter((c) => c.meta_data.path_in_schema[0] === "ticker");
    return col.some((c) => { const s = c.meta_data.statistics; const mn = s?.min_value ?? s?.min, mx = s?.max_value ?? s?.max; return mn == null || mx == null || (String(mx) >= lo && String(mn) <= hi); });
  };
  const close = new Map();
  const mFiles = readdirSync(`${BECKER}markets`).filter((f) => f.endsWith(".parquet")).sort();
  for (const f of mFiles) {
    const file = await asyncBufferFromFile(`${BECKER}markets/${f}`);
    if (!overlaps(await parquetMetadataAsync(file), "KXHIGH", "KXHIGH￿")) continue;
    for (const m of await parquetReadObjects({ file, compressors, columns: ["ticker", "close_time"] })) if (want.has(m.ticker)) close.set(m.ticker, ms(m.close_time));
  }
  console.log(`   Markets files: ${mFiles.length}; recorded KXHIGH contracts found there with a close_time: ${close.size}/${want.size}.`);
  let lo = Infinity, hi = -Infinity;
  for (const c of close.values()) { lo = Math.min(lo, c - 36 * 3600e3); hi = Math.max(hi, c - 30 * 3600e3); }
  const best = new Map();
  const tFiles = readdirSync(`${BECKER}trades`).filter((f) => f.endsWith(".parquet")).sort();
  let read = 0, skipped = 0, lastTrade = -Infinity;
  const started = Date.now();
  for (let i = 0; i < tFiles.length; i++) {
    const file = await asyncBufferFromFile(`${BECKER}trades/${tFiles[i]}`);
    const md = await parquetMetadataAsync(file);
    const tc = md.row_groups.flatMap((g) => g.columns).filter((c) => c.meta_data.path_in_schema[0] === "created_time");
    const tmin = Math.min(...tc.map((c) => ms(c.meta_data.statistics?.min_value ?? -Infinity)));
    const tmax = Math.max(...tc.map((c) => ms(c.meta_data.statistics?.max_value ?? Infinity)));
    if (Number.isFinite(tmax)) lastTrade = Math.max(lastTrade, tmax);
    if (tmax <= lo || tmin > hi || !overlaps(md, "KXHIGH", "KXHIGH￿")) { skipped++; continue; }
    read++;
    for (const t of await parquetReadObjects({ file, compressors, columns: ["ticker", "yes_price", "created_time"] })) {
      const c = close.get(t.ticker);
      if (c === undefined) continue;
      const at = ms(t.created_time);
      if (at > c - 36 * 3600e3 && at <= c - 30 * 3600e3) {
        const b = best.get(t.ticker);
        if (!b || at > b.at) best.set(t.ticker, { price: Number(t.yes_price) / 100, at, close: c });
      }
    }
    if (i % 1000 === 999) console.log(`   ... ${i + 1}/${tFiles.length} trade files (${read} read, ${skipped} skipped by statistics), ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
  crowd = Object.fromEntries(best);
  writeFileSync(crowdPath, JSON.stringify({ note: "Derived read-only from the Becker archive by scripts/backtest-weather-bias.mjs: last trade with created_time in (close-36h, close-30h], yes_price in dollars.", tradeFiles: tFiles.length, filesRead: read, filesSkippedByStatistics: skipped, lastTradeInArchive: Number.isFinite(lastTrade) ? new Date(lastTrade).toISOString() : null, marketsWithClose: close.size, prices: crowd }));
  console.log(`   Trade files read ${read}, skipped by statistics ${skipped}; contracts with a crowd price: ${best.size}. Cached to data/cache/weather-bias-crowd.json.`);
}

// ---------- 6. fit and score ----------
console.log(`\n6. FIT AND SCORE.`);
function cell(rows, key, season) {
  const all = rows.map((x) => x[key]).filter((v) => v != null);
  const inSeason = rows.filter((x) => x.season === season).map((x) => x[key]).filter((v) => v != null);
  const fallback = inSeason.length < MIN_CELL;
  const use = fallback ? all : inSeason;
  const sd = sampleSd(use);
  const rm = rms(use);
  return { n: use.length, offset: mean(use), sd: sd == null ? null : Math.max(SD_FLOOR, sd), rmsUncorrected: rm == null ? null : Math.max(SD_FLOOR, rm), fallback };
}
function fitAll(trainEnd) {
  const fit = {};
  const pooledRows = [];
  for (const code of keptStations) {
    const rows = train[code].filter((x) => x.d <= trainEnd);
    pooledRows.push(...rows);
    fit[code] = { rows };
  }
  for (const code of keptStations) {
    const f = fit[code];
    f.cells = {}; f.cells1 = {}; f.pooled = {};
    const all2 = f.rows.map((x) => x.r2).filter((v) => v != null);
    const sdAll = sampleSd(all2);
    f.stationOnly = { n: all2.length, offset: mean(all2), sd: sdAll == null ? null : Math.max(SD_FLOOR, sdAll) };
    for (const q of SEASONS) { f.cells[q] = cell(f.rows, "r2", q); f.cells1[q] = cell(f.rows, "r1", q); f.pooled[q] = cell(pooledRows, "r2", q); }
  }
  // Placebo: next station in the fixed order (skipping excluded stations).
  for (const code of keptStations) {
    let k = ORDER.indexOf(code);
    do { k = (k + 1) % ORDER.length; } while (!keptStations.includes(ORDER[k]));
    fit[code].next = ORDER[k];
  }
  return fit;
}
const refitMonths = [];
for (let y = 2025, m = 5; y < 2026 || (y === 2026 && m <= 9); m === 12 ? (y++, m = 1) : m++) refitMonths.push(`${y}-${String(m).padStart(2, "0")}`);
const fits = {};
const refits = [];
for (const ym of refitMonths) {
  const fit = fitAll(lastDayOfPrevMonth(ym));
  fits[ym] = fit;
  const q = seasonOf(`${ym}-01`);
  for (const code of keptStations) {
    const c = fit[code].cells[q], c1 = fit[code].cells1[q], p = fit[code].pooled[q], so = fit[code].stationOnly;
    refits.push({ month: ym, station: code, icao: SERIES_STATION[code], season: q, n: c.n, offset: r(c.offset, 3), sd: r(c.sd, 3), rmsUncorrected: r(c.rmsUncorrected, 3), fallback: c.fallback, placeboOffset: r(fit[fit[code].next].cells[q].offset, 3), pooledOffset: r(p.offset, 3), pooledSd: r(p.sd, 3), pooledN: p.n, stationOnlyOffset: r(so.offset, 3), stationOnlySd: r(so.sd, 3), stationOnlyN: so.n, day1Offset: r(c1.offset, 3), day1Sd: r(c1.sd, 3), day1N: c1.n });
  }
}
const finalFitObj = fitAll(SCORE_END);
const finalFit = [];
for (const code of keptStations) for (const q of SEASONS) { const c = finalFitObj[code].cells[q]; finalFit.push({ station: code, icao: SERIES_STATION[code], season: q, n: c.n, offset: r(c.offset, 3), sd: r(c.sd, 3), rmsUncorrected: r(c.rmsUncorrected, 3), fallback: c.fallback }); }

// Climatology: settled highs 2010-01-01..2025-05-18 within 7 days of the contract's day of year (circular).
const climCache = new Map();
function climHighs(code, d) {
  const key = `${code}|${doy(d)}`;
  if (climCache.has(key)) return climCache.get(key);
  const target = doy(d);
  const out = [];
  for (const [day, v] of highs[SERIES_STATION[code]]) {
    if (day < ACIS_START || day > CLIM_END) continue;
    const dd = Math.abs(doy(day) - target);
    if (Math.min(dd, 365 - dd) <= 7) out.push(v);
  }
  climCache.set(key, out);
  return out;
}

const MODEL_NAMES = ["corrected", "uncorrected", "climatology", "placebo", "pooled", "stationOnly", "previousDay1", "fixedSpread25", "clip1to99", "crowd", "correctedOnCrowd"];
const units = []; // one per scored station-day
const calBins = Array.from({ length: 10 }, () => ({ n: 0, p: 0, y: 0 }));
const dumpRows = [];
let inside = 0;
for (const g of keptSeriesDates) {
  if (g.date < SCORE_START || g.date > SCORE_END) continue;
  const f = forecast[g.code].get(g.date);
  if (f?.f2 == null) continue;
  const ym = g.date.slice(0, 7), q = seasonOf(g.date);
  const fit = fits[ym][g.code];
  const c = fit.cells[q], pc = fit.pooled[q], plc = fits[ym][fit.next].cells[q], so = fit.stationOnly, c1 = fit.cells1[q];
  const R = highs[SERIES_STATION[g.code]].get(g.date);
  const clim = climHighs(g.code, g.date);
  const muC = f.f2 + c.offset;
  const z80 = 1.2815516;
  if (R >= muC - z80 * c.sd && R <= muC + z80 * c.sd) inside++;
  const sums = Object.fromEntries(MODEL_NAMES.map((m) => [m, { ll: 0, br: 0, k: 0 }]));
  const add = (m, p, y) => { const s = sums[m]; s.ll += logLoss(p, y); s.br += brier(p, y); s.k++; };
  for (const k of g.contracts) {
    const y = k.yes;
    const pc0 = chanceNormal(k.lo, k.hi, muC, c.sd);
    const pCorr = clip(pc0);
    add("corrected", pCorr, y);
    add("uncorrected", clip(chanceNormal(k.lo, k.hi, f.f2, c.rmsUncorrected)), y);
    const kk = clim.filter((v) => v >= k.lo && v <= k.hi).length;
    add("climatology", clip((kk + 0.5) / (clim.length + 1)), y);
    add("placebo", clip(chanceNormal(k.lo, k.hi, f.f2 + plc.offset, c.sd)), y);
    add("pooled", clip(chanceNormal(k.lo, k.hi, f.f2 + pc.offset, pc.sd)), y);
    add("stationOnly", clip(chanceNormal(k.lo, k.hi, f.f2 + so.offset, so.sd)), y);
    if (f.f1 != null && c1.offset != null) add("previousDay1", clip(chanceNormal(k.lo, k.hi, f.f1 + c1.offset, c1.sd)), y);
    add("fixedSpread25", clip(chanceNormal(k.lo, k.hi, muC, DAY_AHEAD_SPREAD)), y);
    add("clip1to99", clip(pc0, SITE_CLIP), y);
    const cp = crowd?.[k.ticker];
    if (cp) { add("crowd", clip(cp.price), y); add("correctedOnCrowd", pCorr, y); }
    const b = Math.min(9, Math.floor(pCorr * 10));
    calBins[b].n++; calBins[b].p += pCorr; calBins[b].y += y ? 1 : 0;
    if (DUMP) dumpRows.push([g.date, g.code, k.ticker, pCorr, y ? 1 : 0]);
  }
  const s = {};
  for (const m of MODEL_NAMES) s[m] = sums[m].k ? { ll: sums[m].ll / sums[m].k, br: sums[m].br / sums[m].k, k: sums[m].k } : null;
  units.push({ code: g.code, date: g.date, d: dayIdx(g.date), contracts: g.contracts.length, s });
}
console.log(`   Scored station-days: ${units.length.toLocaleString("en-US")} (${units.reduce((a, u) => a + u.contracts, 0).toLocaleString("en-US")} contracts). Refits: ${refitMonths.length} (${refitMonths[0]}..${refitMonths.at(-1)}).`);
if (DUMP) {
  writeFileSync(DUMP, JSON.stringify({ registerId: REGISTER_ID, scoreStart: SCORE_START, scoreEnd: SCORE_END, columns: ["date", "station", "ticker", "corrected chance", "yes"], rows: dumpRows }));
  console.log(`   Dump mode: ${dumpRows.length.toLocaleString("en-US")} contracts written to ${DUMP}; nothing else written.`);
  process.exit(0);
}
base.data.scoredStationDays = units.length;
base.data.scoredContracts = units.reduce((a, u) => a + u.contracts, 0);

const COMPARE = ["uncorrected", "climatology", "placebo", "pooled", "stationOnly", "previousDay1", "fixedSpread25", "clip1to99"];
function gainsOf(list) {
  const g = {};
  for (const m of COMPARE) {
    const sub = list.filter((u) => u.s[m]);
    g[m] = { logLoss: stat(sub.map((u) => ({ d: u.d, x: u.s[m].ll - u.s.corrected.ll }))), brier: stat(sub.map((u) => ({ d: u.d, x: u.s[m].br - u.s.corrected.br }))) };
  }
  return g;
}
const halfBlock = (name, from, to) => { const list = units.filter((u) => u.date >= from && u.date <= to); return { name, from, to, stationDays: list.length, contracts: list.reduce((a, u) => a + u.contracts, 0), gains: gainsOf(list) }; };
const halves = HALVES.map(([n, a, b]) => halfBlock(n, a, b));
const whole = halfBlock("whole", SCORE_START, SCORE_END);

const scores = [];
for (const [half, from, to] of [...HALVES, ["whole", SCORE_START, SCORE_END]]) {
  for (const station of ["all", ...keptStations]) {
    const list = units.filter((u) => u.date >= from && u.date <= to && (station === "all" || u.code === station));
    for (const m of MODEL_NAMES) {
      const sub = list.filter((u) => u.s[m]);
      scores.push({ half, station, model: m, stationDays: sub.length, contracts: sub.reduce((a, u) => a + u.s[m].k, 0), logLoss: r(mean(sub.map((u) => u.s[m].ll)), 5), brier: r(mean(sub.map((u) => u.s[m].br)), 5) });
    }
  }
}
const calibration = calBins.map((b, i) => ({ bin: `${i * 10}-${i * 10 + 10}%`, n: b.n, meanChance: b.n ? r(b.p / b.n, 4) : null, observed: b.n ? r(b.y / b.n, 4) : null }));

// Crowd line.
const priced = units.filter((u) => u.s.crowd).sort((a, b) => a.d - b.d || ORDER.indexOf(a.code) - ORDER.indexOf(b.code));
const crowdHalves = [];
let crowdStatus = "not enough crowd prices";
if (crowd && priced.length >= 2) {
  const cut = Math.floor(priced.length / 2);
  for (const part of [priced.slice(0, cut), priced.slice(cut)]) {
    crowdHalves.push({ from: part[0].date, to: part.at(-1).date, stationDays: part.length, contracts: part.reduce((a, u) => a + u.s.crowd.k, 0), logLoss: stat(part.map((u) => ({ d: u.d, x: u.s.crowd.ll - u.s.correctedOnCrowd.ll }))), brier: stat(part.map((u) => ({ d: u.d, x: u.s.crowd.br - u.s.correctedOnCrowd.br }))) });
  }
  const enough = crowdHalves.every((h) => h.stationDays >= MIN_CROWD_HALF);
  const beats = crowdHalves.every((h) => h.logLoss.mean != null && h.logLoss.se != null && h.logLoss.mean >= 2 * h.logLoss.se);
  crowdStatus = !enough ? "not enough crowd prices" : beats ? "beats the crowd" : "crowd not beaten";
}
const crowdOut = { status: crowdStatus, pricedContracts: priced.reduce((a, u) => a + u.s.crowd.k, 0), pricedStationDays: priced.length, archiveVerified, halves: crowdHalves, note: "Not part of PASS. Covers only the archive's span (trades to 2025-11-25); crowd prices are 30-36 h before close, newer than the forecast." };

// Pass rule.
const twoSe = (st) => st.mean != null && st.se != null && st.mean >= 2 * st.se;
const partA = halves.every((h) => twoSe(h.gains.uncorrected.logLoss));
const partB = halves.every((h) => h.stationDays >= MIN_HALF_DAYS);
const partC = halves.every((h) => h.gains.uncorrected.brier.mean != null && h.gains.uncorrected.brier.mean > 0);
const partD = twoSe(whole.gains.placebo.logLoss);
const pass = partA && partB && partC && partD;
const stationSpecific = twoSe(whole.gains.pooled.logLoss);
const pooledLabel = stationSpecific ? "CORRECTED beat POOLED by 2 SE: the correction may be called station-specific" : "the shift is about the same at every station";

// ---------- print ----------
const fmt = (st) => `${st.mean == null ? "n/a" : st.mean.toFixed(4)} (SE ${st.se == null ? "n/a" : st.se.toFixed(4)}, t ${st.t == null ? "n/a" : st.t.toFixed(2)}; SE lag3 ${st.seLag3 ?? "n/a"}, lag14 ${st.seLag14 ?? "n/a"}; n ${st.n})`;
console.log(`\n   Final fit (all days to ${SCORE_END}), offset / sd / n by station and season:`);
for (const code of keptStations) console.log(`     ${code.padEnd(5)} ${SERIES_STATION[code]}  ` + SEASONS.map((q) => { const c = finalFit.find((x) => x.station === code && x.season === q); return `${q} ${c.offset >= 0 ? "+" : ""}${c.offset?.toFixed(2)} / ${c.sd?.toFixed(2)} / ${c.n}${c.fallback ? "*" : ""}`; }).join("   "));
console.log(`\n   Gains of CORRECTED (comparison score minus CORRECTED score; positive = CORRECTED better), mean (SE lag 7, t):`);
for (const h of [...halves, whole]) {
  console.log(`   ${h.name} ${h.from}..${h.to}: ${h.stationDays} station-days, ${h.contracts} contracts`);
  for (const m of COMPARE) console.log(`     vs ${m.padEnd(14)} log loss ${fmt(h.gains[m].logLoss)}\n     ${"".padEnd(17)} Brier    ${fmt(h.gains[m].brier)}`);
}
console.log(`\n   Mean scores (log loss / Brier), whole period, by station:`);
for (const station of ["all", ...keptStations]) console.log(`     ${station.padEnd(5)} ` + ["corrected", "uncorrected", "climatology", "placebo", "pooled", "crowd", "correctedOnCrowd"].map((m) => { const x = scores.find((s) => s.half === "whole" && s.station === station && s.model === m); return `${m} ${x.logLoss ?? "n/a"}/${x.brier ?? "n/a"}`; }).join("  "));
console.log(`\n   Calibration of CORRECTED: ${calibration.map((c) => `${c.bin}: n ${c.n}, said ${c.meanChance}, happened ${c.observed}`).join("; ")}.`);
console.log(`   Settled high inside CORRECTED's central 80%: ${inside}/${units.length} (${((inside / units.length) * 100).toFixed(1)}%).`);
console.log(`\n   Crowd line: ${crowdStatus}. Priced station-days ${priced.length}; ` + crowdHalves.map((h) => `${h.from}..${h.to}: ${h.stationDays} station-days, log-loss gain ${fmt(h.logLoss)}`).join("; "));

const parts = { a: partA, b: partB, c: partC, d: partD };
let verdict;
if (pass) verdict = `PASS. The per-station, per-season correction beat the uncorrected forecast on log loss by at least 2 SE in both halves (t ${halves.map((h) => h.gains.uncorrected.logLoss.t).join(" and ")}), improved Brier in both, and beat wrong-station offsets (t ${whole.gains.placebo.logLoss.t}). Pooled check: ${pooledLabel}. Crowd: ${crowdStatus}.`;
else {
  const why = [];
  if (!partA) why.push(`log-loss gain over the uncorrected forecast was not 2 SE above zero in both halves (t ${halves.map((h) => h.gains.uncorrected.logLoss.t).join(" and ")})`);
  if (!partB) why.push("a half had fewer than 40 kept station-days");
  if (!partC) why.push(`Brier gain was not above zero in both halves (${halves.map((h) => h.gains.uncorrected.brier.mean).join(" and ")})`);
  if (!partD) why.push(`the correction did not beat wrong-station offsets by 2 SE (t ${whole.gains.placebo.logLoss.t})`);
  verdict = `FAIL: ${why.join("; ")}. ${partA && partB && partC && !partD ? "A correction helped, but not specifically per station. " : ""}Pooled check: ${pooledLabel}. Crowd: ${crowdStatus}. open-meteo-ensemble and any corrected weather chance stay context only.`;
}
console.log(`\n   Pass parts: (a) both halves log-loss gain >= 2 SE: ${partA}; (b) >= 40 station-days per half: ${partB}; (c) Brier gain > 0 both halves: ${partC}; (d) placebo beaten by 2 SE: ${partD}.`);
console.log(`\n${verdict}`);

Object.assign(base, {
  generatedAt: new Date().toISOString(),
  stage: "complete",
  finalFit, refits, halves, whole,
  placebo: { logLoss: whole.gains.placebo.logLoss, brier: whole.gains.placebo.brier, passed: partD },
  pooled: { logLoss: whole.gains.pooled.logLoss, brier: whole.gains.pooled.brier, stationSpecific, label: pooledLabel },
  crowd: crowdOut, scores, calibration,
  inside80: { stationDays: units.length, inside, share: units.length ? r(inside / units.length, 4) : null },
  kill: { void: false, reasons: [] }, passParts: parts, pass, verdict,
});
base.data.network = { requests: network.requests, refused: network.refused, log: network.log };
emit(base);
console.log(`\nWrote ${TARGET.split("/pulse-desk/")[1]}.`);
