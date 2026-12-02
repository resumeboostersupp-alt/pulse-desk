// Registered test: 2026-12-02-weather-corrected-pick-hit (research/register.json).
//
//   node scripts/backtest-weather-pick.mjs
//
// Question: on station-days the crowd had priced 30-36 hours before close, is the
// registered corrected weather model's likeliest range right at least as often as
// the crowd's top range?
//
// This script makes NO network request. It reads only caches written by
// scripts/backtest-weather-bias.mjs (data/cache/accuracy-kalshi.json,
// data/cache/weather-bias-acis-*.json, data/cache/weather-bias-om-*.json,
// data/cache/weather-bias-crowd.json). The loaders, fit and corrected-model
// chances below are copied from that script unchanged (it cannot be imported:
// importing it would run it and rewrite its results file). Nothing is refitted
// or tuned. Before scoring, the script checks that it reproduces that script's
// crowd block (1,322 station-days, 5,289 contracts, the two halves and their
// Brier gaps) and stops if it does not.
//
// Writes src/lib/weather-pick-results.ts.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pickIndex, admitted, clusteredMean, interval90, verdictOf, dOf, isBoundary, rng, shuffled, ADMIT_MIN_SUM } from "./weather-pick-lib.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const REGISTER_ID = "2026-12-02-weather-corrected-pick-hit";
const entry = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!entry) throw new Error("The registered test is missing from research/register.json.");
const CACHE = here("../data/cache/");
const TARGET = here("../src/lib/weather-pick-results.ts");
const BIAS_RESULTS = here("../src/lib/weather-bias-results.ts");
const SHUFFLES = 200, SHUFFLE_SEED = 20261202, PLACEBO_BEAT_MAX = 0.05;

// ---------- copied from scripts/backtest-weather-bias.mjs: registered constants ----------
const ORDER = ["NY", "PHIL", "MIA", "CHI", "AUS", "DEN", "LAX"];
const SERIES_STATION = { NY: "KNYC", PHIL: "KPHL", MIA: "KMIA", AUS: "KAUS", DEN: "KDEN", LAX: "KLAX", CHI: null };
const ACIS_STATIONS = ["KNYC", "KPHL", "KMIA", "KMDW", "KORD", "KAUS", "KDEN", "KLAX"];
const OM_START = "2024-02-06", OM_END = "2026-09-30";
const OM_CHUNKS = [["2024", "2024-02-06", "2024-12-31"], ["2025", "2025-01-01", "2025-12-31"], ["2026", "2026-01-01", "2026-09-30"]];
const MODELS = ["gfs_seamless", "ecmwf_ifs025", "icon_seamless"];
const SCORE_START = "2025-05-19", SCORE_END = "2026-09-30";
const MIN_CELL = 30, SD_FLOOR = 1.0, CLIP = [0.001, 0.999];
const CONSISTENCY_MIN = 0.97;

// ---------- copied helpers ----------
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
const brier = (p, y) => (p - (y ? 1 : 0)) ** 2;
const r = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const dayIdx = (d) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);
const idxDay = (i) => new Date(i * 86400000).toISOString().slice(0, 10);
const lastDayOfPrevMonth = (ym) => idxDay(dayIdx(`${ym}-01`) - 1);
const seasonOf = (d) => { const m = +d.slice(5, 7); return m === 12 || m <= 2 ? "DJF" : m <= 5 ? "MAM" : m <= 8 ? "JJA" : "SON"; };
const SEASONS = ["DJF", "MAM", "JJA", "SON"];
const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
function sampleSd(a) { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); }
const rms = (a) => (a.length ? Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length) : null);
const need = (path) => { if (!existsSync(path)) throw new Error(`Missing cache ${path}: run node scripts/backtest-weather-bias.mjs first (this script makes no network request).`); return JSON.parse(readFileSync(path, "utf8")); };

// ---------- 1. contracts (copied) ----------
const accuracy = need(`${CACHE}accuracy-kalshi.json`);
const picked = accuracy.picked.filter((c) => String(c.t).startsWith("KXHIGH"));
const TICKER = /^KXHIGH([A-Z]+)-(\d\d)([A-Z]{3})(\d\d)-([BT])(\d+(?:\.\d+)?)$/;
const groups = new Map();
for (const c of picked) {
  const m = String(c.t).match(TICKER);
  const head = String(c.t).split("-").slice(0, 2).join("-");
  const key = m ? `${m[1]}|20${m[2]}-${String(MONTHS[m[3]] ?? 0).padStart(2, "0")}-${m[4]}` : `?|${head}`;
  let g = groups.get(key);
  if (!g) { g = { code: m?.[1] ?? null, date: m ? key.split("|")[1] : null, raw: [], bad: false }; groups.set(key, g); }
  g.raw.push({ c, m });
  if (!m || !MONTHS[m[3]] || !(m[1] in SERIES_STATION)) g.bad = true;
}
const seriesDates = [];
for (const g of groups.values()) {
  if (g.bad) continue;
  const bs = [], ts = [];
  let bad = false;
  for (const { c, m } of g.raw) {
    const v = Number(m[6]);
    if (m[5] === "B") { if (Math.abs(v - Math.floor(v) - 0.5) > 1e-9) bad = true; bs.push({ c, v }); }
    else { if (!Number.isInteger(v)) bad = true; ts.push({ c, v }); }
  }
  if (bad) continue;
  const contracts = [];
  for (const { c, v } of bs) contracts.push({ ticker: c.t, lo: v - 0.5, hi: v + 0.5, yes: !!c.yes, close: c.close });
  let tailBad = false;
  for (const { c, v } of ts) {
    const below = bs.every((b) => v < b.v), above = bs.every((b) => v > b.v);
    if (below === above) { tailBad = true; break; }
    if (below) contracts.push({ ticker: c.t, lo: -Infinity, hi: v - 1, yes: !!c.yes, close: c.close });
    else contracts.push({ ticker: c.t, lo: v + 1, hi: Infinity, yes: !!c.yes, close: c.close });
  }
  if (tailBad) continue;
  if (contracts.filter((x) => x.yes).length > 1) continue;
  seriesDates.push({ code: g.code, date: g.date, contracts });
}
seriesDates.sort((a, b) => a.date.localeCompare(b.date) || ORDER.indexOf(a.code) - ORDER.indexOf(b.code));

// ---------- 2. settled highs (copied, cache only) ----------
const highs = {};
for (const icao of ACIS_STATIONS) {
  const json = need(`${CACHE}weather-bias-acis-${icao}.json`);
  const map = new Map();
  for (const row of json.data ?? []) { const v = String(row[1]).trim(); if (/^-?\d+$/.test(v)) map.set(row[0], Number(v)); }
  highs[icao] = map;
}

// ---------- 3. check step (copied) ----------
function satisfies(contract, R) { return (R >= contract.lo && R <= contract.hi) === contract.yes; }
function checkStation(code, icao) {
  const list = seriesDates.filter((g) => g.code === code);
  let consistent = 0;
  const keptDates = new Set();
  for (const g of list) {
    const R = highs[icao]?.get(g.date);
    if (R == null) continue;
    if (g.contracts.every((c) => satisfies(c, R))) { consistent++; keptDates.add(g.date); }
  }
  return { series: code, icao, rate: list.length ? r(consistent / list.length, 4) : null, keptDates };
}
const chiMdw = checkStation("CHI", "KMDW"), chiOrd = checkStation("CHI", "KORD");
const chiChosen = (chiOrd.rate ?? -1) > (chiMdw.rate ?? -1) ? "KORD" : "KMDW";
SERIES_STATION.CHI = chiChosen;
const chosenRows = ORDER.map((code) => (code === "CHI" ? (chiChosen === "KORD" ? chiOrd : chiMdw) : checkStation(code, SERIES_STATION[code])));
const excluded = chosenRows.filter((x) => x.rate == null || x.rate < CONSISTENCY_MIN).map((x) => x.series);
const keptStations = ORDER.filter((s) => !excluded.includes(s));
const keptDatesBy = Object.fromEntries(chosenRows.map((x) => [x.series, x.keptDates]));
const keptSeriesDates = seriesDates.filter((g) => keptStations.includes(g.code) && keptDatesBy[g.code]?.has(g.date));

// ---------- 4. forecasts (copied, cache only) ----------
const forecast = {};
for (const code of ORDER) {
  const icao = SERIES_STATION[code];
  const hourly = new Map();
  for (const [year] of OM_CHUNKS) {
    const json = need(`${CACHE}weather-bias-om-${icao}-${year}.json`);
    const h = json.hourly ?? {};
    const times = h.time ?? [];
    for (let i = 0; i < times.length; i++) {
      const rec = { d2: {}, d1: {} };
      for (const m of MODELS) { rec.d2[m] = h[`temperature_2m_previous_day2_${m}`]?.[i] ?? null; rec.d1[m] = h[`temperature_2m_previous_day1_${m}`]?.[i] ?? null; }
      hourly.set(times[i], rec);
    }
  }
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

// ---------- 5. crowd prices (cache only) ----------
const crowd = need(`${CACHE}weather-bias-crowd.json`).prices;

// ---------- 6. fit (copied: corrected cells only) ----------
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
  for (const code of keptStations) {
    const rows = train[code].filter((x) => x.d <= trainEnd);
    fit[code] = { cells: Object.fromEntries(SEASONS.map((q) => [q, cell(rows, "r2", q)])) };
  }
  return fit;
}
const fits = {};
for (let y = 2025, m = 5; y < 2026 || (y === 2026 && m <= 9); m === 12 ? (y++, m = 1) : m++) { const ym = `${y}-${String(m).padStart(2, "0")}`; fits[ym] = fitAll(lastDayOfPrevMonth(ym)); }
/** The registered corrected model's distribution for a station on a date: centre and spread. */
function corrected(code, date) {
  const f = forecast[code].get(date);
  const fit = fits[date.slice(0, 7)]?.[code];
  if (f?.f2 == null || !fit) return null;
  const c = fit.cells[seasonOf(date)];
  return { mu: f.f2 + c.offset, sd: c.sd };
}

// ---------- 7. the priced station-days and the two registered halves ----------
const units = [];
for (const g of keptSeriesDates) {
  if (g.date < SCORE_START || g.date > SCORE_END) continue;
  const model = corrected(g.code, g.date);
  if (!model) continue;
  const pricedContracts = g.contracts.filter((k) => crowd[k.ticker]).map((k) => ({ ...k, price: crowd[k.ticker].price, pModel: clip(chanceNormal(k.lo, k.hi, model.mu, model.sd)) }));
  if (!pricedContracts.length) continue;
  units.push({ code: g.code, date: g.date, d: dayIdx(g.date), model, contracts: g.contracts, priced: pricedContracts });
}
units.sort((a, b) => a.d - b.d || ORDER.indexOf(a.code) - ORDER.indexOf(b.code));
const cut = Math.floor(units.length / 2);
const halves = [units.slice(0, cut), units.slice(cut)];
for (const [i, h] of halves.entries()) h.forEach((u) => { u.half = i; });

// Reproduction check against the crowd block of src/lib/weather-bias-results.ts.
const biasSrc = readFileSync(BIAS_RESULTS, "utf8");
const crowdBlock = JSON.parse(biasSrc.slice(biasSrc.indexOf("= {", biasSrc.indexOf("export const weatherBias")) + 2).replace(/;\s*$/, "")).crowd;
const brierGapOf = (u) => mean(u.priced.map((k) => brier(clip(k.price), k.yes) - brier(k.pModel, k.yes)));
const reproduction = halves.map((h, i) => {
  const want = crowdBlock.halves[i];
  const got = { from: h[0].date, to: h.at(-1).date, stationDays: h.length, contracts: h.reduce((s, u) => s + u.priced.length, 0), brierMean: r(mean(h.map(brierGapOf)), 5) };
  const ok = got.from === want.from && got.to === want.to && got.stationDays === want.stationDays && got.contracts === want.contracts && got.brierMean === want.brier.mean;
  return { ...got, expectedBrierMean: want.brier.mean, ok };
});
const reproduced = units.length === crowdBlock.pricedStationDays && reproduction.every((x) => x.ok);
console.log(`Register ${REGISTER_ID} (registered ${entry.registered}).`);
console.log(`Reproduction of the weather-bias crowd block: ${units.length} priced station-days (expected ${crowdBlock.pricedStationDays}); ` + reproduction.map((x, i) => `half ${i + 1} ${x.from}..${x.to}, ${x.stationDays} days, ${x.contracts} contracts, Brier gap ${x.brierMean} (expected ${x.expectedBrierMean}) ${x.ok ? "OK" : "MISMATCH"}`).join("; "));
if (!reproduced) throw new Error("This script does not reproduce the registered crowd block; nothing is scored.");

// ---------- 8. score ----------
/** Score one station-day given the model distribution to use for 'our' pick. */
function scoreDay(u, model) {
  const prices = u.priced.map((k) => k.price);
  if (!admitted(prices)) return { status: "excluded-sum" };
  const cp = pickIndex(prices);
  if (cp.tie) return { status: "excluded-tie" };
  const pm = model === u.model ? u.priced.map((k) => k.pModel) : u.priced.map((k) => clip(chanceNormal(k.lo, k.hi, model.mu, model.sd)));
  const op = pickIndex(pm);
  const oursRight = u.priced[op.index].yes, crowdRight = u.priced[cp.index].yes;
  return { status: "admitted", ours: op.index, crowd: cp.index, modelTie: op.tie, oursRight, crowdRight, x: dOf(oursRight, crowdRight) };
}
const statOut = (items) => { const s = clusteredMean(items); const iv = interval90(s.mean, s.se); return { n: s.n, dates: s.clusters, mean: r(s.mean, 5), se: r(s.se, 5), t: r(s.t, 3), interval90: iv ? [r(iv[0], 5), r(iv[1], 5)] : null }; };
function halfStats(scored) { // scored: [{u, s}] admitted only
  return halves.map((_, i) => clusteredMean(scored.filter((z) => z.u.half === i).map((z) => ({ d: z.u.d, x: z.s.x }))));
}

const main = units.map((u) => ({ u, s: scoreDay(u, u.model) }));
const adm = main.filter((z) => z.s.status === "admitted");
function summary(list) {
  const n = list.length;
  const differ = list.filter((z) => z.s.ours !== z.s.crowd).length;
  return {
    days: n,
    oursRight: list.filter((z) => z.s.oursRight).length,
    crowdRight: list.filter((z) => z.s.crowdRight).length,
    picksDiffer: differ, shareDiffer: n ? r(differ / n, 4) : null,
    oursOnlyRight: list.filter((z) => z.s.x === 1).length,
    crowdOnlyRight: list.filter((z) => z.s.x === -1).length,
    meanD: r(mean(list.map((z) => z.s.x)), 5),
  };
}
const halfOut = halves.map((h, i) => {
  const all = main.filter((z) => z.u.half === i);
  const a = adm.filter((z) => z.u.half === i);
  const st = statOut(a.map((z) => ({ d: z.u.d, x: z.s.x })));
  const brierSt = statOut(a.map((z) => ({ d: z.u.d, x: brierGapOf(z.u) })));
  return {
    half: i + 1, from: h[0].date, to: h.at(-1).date, stationDays: h.length,
    admitted: a.length, excludedSumBelow80: all.filter((z) => z.s.status === "excluded-sum").length, excludedCrowdTie: all.filter((z) => z.s.status === "excluded-tie").length,
    modelTies: a.filter((z) => z.s.modelTie).length,
    ...summary(a), d: st, brierGap: brierSt,
  };
});
const verdictMain = verdictOf(halfStats(adm).map((s) => ({ mean: s.mean, se: s.se, t: s.t })));

// By station, by month, boundary days.
const byStation = keptStations.map((code) => ({ station: code, icao: SERIES_STATION[code], ...summary(adm.filter((z) => z.u.code === code)) })).filter((x) => x.days);
const months = [...new Set(adm.map((z) => z.u.date.slice(0, 7)))].sort();
const byMonth = months.map((m) => ({ month: m, ...summary(adm.filter((z) => z.u.date.startsWith(m))) }));
const isB = (z) => isBoundary(z.u.model.mu, z.u.contracts);
const boundary = {
  boundary: { ...summary(adm.filter(isB)), d: statOut(adm.filter(isB).map((z) => ({ d: z.u.d, x: z.s.x }))) },
  notBoundary: { ...summary(adm.filter((z) => !isB(z))), d: statOut(adm.filter((z) => !isB(z)).map((z) => ({ d: z.u.d, x: z.s.x }))) },
};

// ---------- 9. placebos ----------
// Placebo 1: the corrected model's distribution (centre and spread) shuffled among the
// stations priced on the same date, 200 seeded shuffles; BEAT may fire in at most 5%.
const byDate = new Map();
for (const u of units) { if (!byDate.has(u.d)) byDate.set(u.d, []); byDate.get(u.d).push(u); }
const rand = rng(SHUFFLE_SEED);
const shuffleVerdicts = { BEAT: 0, TIE: 0, LOSES: 0, VOID: 0 };
const shuffleMeans = [[], []];
let datesWithOneStation = 0;
for (const list of byDate.values()) if (list.length < 2) datesWithOneStation++;
for (let s = 0; s < SHUFFLES; s++) {
  const donor = new Map();
  for (const list of byDate.values()) { const perm = shuffled(list.map((u) => u.model), rand); list.forEach((u, i) => donor.set(u, perm[i])); }
  const scored = units.map((u) => ({ u, s: scoreDay(u, donor.get(u)) })).filter((z) => z.s.status === "admitted");
  const hs = halfStats(scored);
  hs.forEach((h, i) => shuffleMeans[i].push(h.mean));
  shuffleVerdicts[verdictOf(hs.map((h) => ({ mean: h.mean, se: h.se, t: h.t })))]++;
}
const placebo1Pass = shuffleVerdicts.BEAT / SHUFFLES <= PLACEBO_BEAT_MAX;
const pct = (a, q) => { const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(q * b.length))]; };
const placebo1 = {
  shuffles: SHUFFLES, seed: SHUFFLE_SEED, verdicts: shuffleVerdicts, beatShare: r(shuffleVerdicts.BEAT / SHUFFLES, 4), passed: placebo1Pass,
  datesWithOneStation, dates: byDate.size,
  meanDByHalf: shuffleMeans.map((a) => ({ average: r(mean(a), 5), p05: r(pct(a, 0.05), 5), p95: r(pct(a, 0.95), 5) })),
};

// Placebo 2: the same station's corrected distribution for the previous date. Must score LOSES.
const prev = [];
let prevMissing = 0;
for (const u of units) {
  const pm = corrected(u.code, idxDay(u.d - 1));
  if (!pm) { prevMissing++; continue; }
  const s = scoreDay(u, pm);
  if (s.status === "admitted") prev.push({ u, s });
}
const prevHalves = halves.map((_, i) => statOut(prev.filter((z) => z.u.half === i).map((z) => ({ d: z.u.d, x: z.s.x }))));
const placebo2Verdict = verdictOf(prevHalves.map((h) => ({ mean: h.mean, se: h.se, t: h.t })));
const placebo2 = { verdict: placebo2Verdict, passed: placebo2Verdict === "LOSES", admitted: prev.length, missingPreviousForecast: prevMissing, halves: prevHalves, shareDiffer: r(prev.filter((z) => z.s.ours !== z.s.crowd).length / prev.length, 4) };

// ---------- 10. verdict ----------
let verdict = verdictMain;
const voidReasons = [];
if (!placebo1Pass) voidReasons.push(`shuffled-station placebo declared BEAT in ${shuffleVerdicts.BEAT} of ${SHUFFLES} shuffles (more than 5%)`);
if (!placebo2.passed) voidReasons.push(`previous-date placebo scored ${placebo2Verdict}, not LOSES`);
if (voidReasons.length) verdict = "VOID";

const fmtH = (h) => `half ${h.half} ${h.from}..${h.to}: admitted ${h.admitted} of ${h.stationDays} (excluded: ${h.excludedSumBelow80} sum below 0.80, ${h.excludedCrowdTie} crowd ties; ${h.modelTies} model ties kept); ours right ${h.oursRight}, crowd right ${h.crowdRight}; picks differ on ${h.picksDiffer} (${(h.shareDiffer * 100).toFixed(1)}%); decisive ours ${h.oursOnlyRight} vs crowd ${h.crowdOnlyRight}; mean d ${h.d.mean} (clustered SE ${h.d.se}, t ${h.d.t}, ${h.d.dates} dates), 90% interval ${JSON.stringify(h.d.interval90)}; Brier gap (crowd minus ours, positive = ours better) ${h.brierGap.mean} (SE ${h.brierGap.se}, t ${h.brierGap.t})`;
for (const h of halfOut) console.log(fmtH(h));
console.log(`By station: ${byStation.map((x) => `${x.station} ${x.days} days, ours ${x.oursRight} / crowd ${x.crowdRight}, differ ${x.picksDiffer}, mean d ${x.meanD}`).join("; ")}`);
console.log(`By month: ${byMonth.map((x) => `${x.month} ${x.days} days, ours ${x.oursRight} / crowd ${x.crowdRight}, mean d ${x.meanD}`).join("; ")}`);
console.log(`Boundary days (model centre within 0.5 F of a range edge): ${boundary.boundary.days}, ours ${boundary.boundary.oursRight} / crowd ${boundary.boundary.crowdRight}, mean d ${boundary.boundary.d.mean} (SE ${boundary.boundary.d.se}); other days ${boundary.notBoundary.days}, ours ${boundary.notBoundary.oursRight} / crowd ${boundary.notBoundary.crowdRight}, mean d ${boundary.notBoundary.d.mean} (SE ${boundary.notBoundary.d.se}).`);
console.log(`Placebo 1 (shuffled among stations on the same date, ${SHUFFLES} shuffles): ${JSON.stringify(shuffleVerdicts)}; passed ${placebo1Pass}. Mean d by half: ${JSON.stringify(placebo1.meanDByHalf)}.`);
console.log(`Placebo 2 (previous date's distribution): ${placebo2Verdict}; passed ${placebo2.passed}; ${prev.length} admitted, ${prevMissing} without a previous-date forecast; halves ${prevHalves.map((h) => `mean d ${h.mean} (SE ${h.se}, t ${h.t})`).join(" and ")}.`);

const plain = {
  BEAT: "The corrected model's likeliest range was right more often than the market's favourite range, clearly enough in both halves of the test.",
  TIE: "The corrected model's likeliest range was right about as often as the market's favourite range; it ties at best and does not beat the market.",
  LOSES: "The corrected model's likeliest range was right less often than the market's favourite range, or too uncertain to call it even; it ties at best and does not beat the market.",
  VOID: `The test could not be judged: ${voidReasons.join("; ")}.`,
}[verdict];
console.log(`\nVERDICT: ${verdict}. ${plain}`);

const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: entry.registered,
  verdict,
  verdictBeforePlacebos: verdictMain,
  plain,
  voidReasons,
  rule: "d = (our likeliest range right) - (market's top-priced range right), 1 or 0 each, per admitted station-day. BEAT: mean d above 0 with t of at least 2 in both halves. TIE: not BEAT, and the low end of the 90% range of mean d is above -0.03 in both halves. LOSES: otherwise.",
  source: "Crowd block of src/lib/weather-bias-results.ts reproduced exactly (1,322 station-days, 5,289 contracts); market price = last Becker trade 30-36 hours before close; model = the registered corrected model, no refit; outcome = cached ACIS high.",
  reproduction,
  halves: halfOut,
  byStation, byMonth, boundary,
  placebos: { shuffledStations: placebo1, previousDate: placebo2 },
  notes: [
    "Both picks are made among the same ranges: the recorded contracts of that station-day that have a market price. A day's winning range may be missing from that list (the source sample dropped one contract per day at random); then both picks are wrong and d is 0.",
    "Our pick uses the corrected model's chances as built (clipped to 0.1%-99.9%). Exact ties in our chances are kept (first range in list order) and counted; the entry excludes only market ties.",
    "Standard errors are clustered by calendar date with the usual G/(G-1) small-sample factor; the 90% interval is mean +/- 1.645 SE.",
    "Halves are the crowd block's own halves: priced station-days sorted by date then station order, first half = first floor(n/2). The cut falls inside 2025-08-21, so that date has station-days in both halves.",
    "Placebo 1 shuffles each station-day's model centre and spread among the stations priced on the same date (the stations' range sets differ, so the distribution is moved, then turned into chances on the receiving station's ranges). Plain random permutations, seeded; dates with one station keep their own model.",
    "Placebo 2 uses the same station's corrected centre and spread for the previous calendar date (that date's forecast and that date's month's fit). A failed placebo of either kind makes the result VOID.",
    "Boundary days: the corrected model's centre lies within 0.5 F of any finite edge (lo - 0.5 or hi + 0.5) of that station-day's recorded ranges.",
    "The Brier gap is the mean over admitted station-days of (market Brier minus corrected Brier) averaged over that day's priced contracts; positive means the corrected model is better.",
  ],
};
const types = `// Generated by \`node scripts/backtest-weather-pick.mjs\`. Do not edit by hand.
/** Mean of d over station-days, standard error clustered by calendar date; interval90 = mean +/- 1.645 SE. */
export type WeatherPickStat = { n: number; dates: number; mean: number | null; se: number | null; t: number | null; interval90: [number, number] | null };
export type WeatherPickSummary = { days: number; oursRight: number; crowdRight: number; picksDiffer: number; shareDiffer: number | null; oursOnlyRight: number; crowdOnlyRight: number; meanD: number | null };
export type WeatherPickHalf = WeatherPickSummary & { half: number; from: string; to: string; stationDays: number; admitted: number; excludedSumBelow80: number; excludedCrowdTie: number; modelTies: number; d: WeatherPickStat; brierGap: WeatherPickStat };
export type WeatherPickResults = {
  generatedAt: string; registerId: string; registered: string;
  verdict: "BEAT" | "TIE" | "LOSES" | "VOID"; verdictBeforePlacebos: "BEAT" | "TIE" | "LOSES" | "VOID"; plain: string; voidReasons: string[];
  rule: string; source: string;
  reproduction: { from: string; to: string; stationDays: number; contracts: number; brierMean: number | null; expectedBrierMean: number; ok: boolean }[];
  halves: WeatherPickHalf[];
  byStation: (WeatherPickSummary & { station: string; icao: string })[];
  byMonth: (WeatherPickSummary & { month: string })[];
  boundary: { boundary: WeatherPickSummary & { d: WeatherPickStat }; notBoundary: WeatherPickSummary & { d: WeatherPickStat } };
  placebos: {
    shuffledStations: { shuffles: number; seed: number; verdicts: Record<"BEAT" | "TIE" | "LOSES" | "VOID", number>; beatShare: number | null; passed: boolean; datesWithOneStation: number; dates: number; meanDByHalf: { average: number | null; p05: number | null; p95: number | null }[] };
    previousDate: { verdict: "BEAT" | "TIE" | "LOSES" | "VOID"; passed: boolean; admitted: number; missingPreviousForecast: number; halves: WeatherPickStat[]; shareDiffer: number | null };
  };
  notes: string[];
};
`;
writeFileSync(TARGET, `${types}\nexport const weatherPick: WeatherPickResults = ${JSON.stringify(out, null, 2)};\n`);
console.log(`Wrote ${TARGET.split("/pulse-desk/")[1]}.`);
