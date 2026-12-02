// Freezes the model for the registered forward test 2026-12-02-mortgage-treasury-conditional (research/register.json).
//
// What it fits, exactly as the entry says: for each Freddie Mac PMMS week dated 2022-12-01 to 2026-11-26 (after the
// November 2022 method change), the change in the 30-year rate from the week before, regressed on the change in the
// US Treasury 10-year par yield from LAST week's Monday-Wednesday average to THIS week's Monday-Tuesday average.
// Model: predicted rate = last published rate + beta x (10-year change). No intercept (decided before the fit was
// run: a drift term fitted on 2022-2026 would only carry that spell's trend); the intercept fit is kept as a
// diagnostic. The "miss table" is every in-sample residual (actual change minus beta x 10-year change).
//
// Never reads any prediction-market price or outcome. Downloads (cached under data/cache/mortgage-treasury/):
//   https://www.freddiemac.com/pmms/docs/PMMS_history.csv
//   https://home.treasury.gov/.../par-yield-curve-rates-<year>.csv for 2022..2026 (the route of treasury-yields.ts)
// Re-run: node scripts/fit-mortgage-treasury.mjs   (reads only the cache once it exists; --refresh is never used)
//
// Writes research/frozen/mortgage-treasury-fit.json and src/lib/mortgage-fit.ts (the same numbers as a typed const).
// If the frozen JSON already exists with a different content hash, it refuses to overwrite (the fit is frozen).

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, "data/cache/mortgage-treasury");
const OUT_JSON = join(ROOT, "research/frozen/mortgage-treasury-fit.json");
const OUT_TS = join(ROOT, "src/lib/mortgage-fit.ts");
const UA = "PulseDesk/1.0 (personal research)";
const PMMS_URL = "https://www.freddiemac.com/pmms/docs/PMMS_history.csv";
const TREAS_URL = (y) => `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rate-archives/par-yield-curve-rates-${y}.csv`;
// Yearly files exist from 2024 on; 1990-2023 sits in one combined archive file (the yearly 2022 and 2023 paths 404).
const YEARS = ["1990-2023", 2024, 2025, 2026];
const FIT_FROM = "2022-12-01";
const FIT_TO = "2026-11-26";
const ENTRY_ID = "2026-12-02-mortgage-treasury-conditional";
const FROZEN_ON = "2026-12-02";

// ---------------------------------------------------------------------------------------------------------------
// Download once, then cache. One reader per host, at least 1.5 s between requests; stop on 403/429/challenge.
// ---------------------------------------------------------------------------------------------------------------
const lastHit = new Map();
async function cached(name, url, check) {
  const path = join(CACHE, name);
  if (existsSync(path)) return readFileSync(path, "utf8");
  mkdirSync(CACHE, { recursive: true });
  const host = new URL(url).host;
  const wait = (lastHit.get(host) ?? 0) + 1500 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHit.set(host, Date.now());
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/csv" } });
  const text = await res.text();
  if (res.status === 403 || res.status === 429 || /captcha|challenge|access denied/i.test(text.slice(0, 2000))) {
    throw new Error(`STOP: ${host} answered ${res.status} (blocked or challenged); not retried.`);
  }
  if (res.status !== 200 || !check(text)) throw new Error(`${url} answered ${res.status} with an unexpected body`);
  writeFileSync(path, text);
  return text;
}
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

// ---------------------------------------------------------------------------------------------------------------
// Parsing (same rules as src/lib/outside/mortgage-rates.ts parsePmmsCsv and treasury-yields.ts parseTreasuryCsv).
// ---------------------------------------------------------------------------------------------------------------
function parsePmms(csv) {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const head = lines[0].split(",").map((h) => h.replace(/"/g, "").trim().toLowerCase());
  const di = head.indexOf("date");
  const ri = head.indexOf("pmms30");
  const rows = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",").map((x) => x.replace(/"/g, "").trim());
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(c[di] ?? "");
    const r = Number(c[ri]);
    if (!m || c[ri] === "" || !Number.isFinite(r) || r <= 0 || r > 25) continue;
    rows.push({ date: `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`, rate30: r });
  }
  return rows.sort((a, b) => (a.date < b.date ? -1 : 1));
}
function parseTreasury(csv) {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  // The 1990-2023 archive writes its header in lower case ("date,...,10 yr"); the yearly files in title case.
  const head = lines[0].split(",").map((h) => h.replace(/"/g, "").trim().toLowerCase());
  const i10 = head.indexOf("10 yr");
  if (head[0] !== "date" || i10 < 0) throw new Error("not a Treasury par yield CSV");
  const out = new Map();
  for (const line of lines.slice(1)) {
    const c = line.split(",").map((x) => x.replace(/"/g, "").trim());
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(c[0] ?? "");
    const v = c[i10] === "" ? NaN : Number(c[i10]);
    if (m && Number.isFinite(v) && v > 0 && v < 30) out.set(`${m[3]}-${m[1]}-${m[2]}`, v);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Dates and windows.
// ---------------------------------------------------------------------------------------------------------------
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const mondayOf = (d) => addDays(d, -((dow(d) + 6) % 7));
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
/** Closes on the given weekday offsets (0 = Monday) of the week starting `monday`; holidays simply absent. */
function closes(y10, monday, offsets) {
  return offsets.map((o) => addDays(monday, o)).filter((d) => y10.has(d)).map((d) => ({ date: d, y10: y10.get(d) }));
}

// ---------------------------------------------------------------------------------------------------------------
// Scoring helpers (diagnostics only; no crowd prices exist here).
// ---------------------------------------------------------------------------------------------------------------
const round2 = (x) => Math.round(x * 100) / 100;
/** Chance the published rate (2 decimals) is strictly above `level`, from a centre and a residual table. */
function chanceAbove(centre, residuals, level) {
  let hit = 0;
  for (const r of residuals) if (round2(centre + r) > level + 1e-9) hit++;
  const floor = 1 / (residuals.length + 1);
  return Math.min(1 - floor, Math.max(floor, hit / residuals.length));
}
/** Synthetic rungs (no market rungs are read here): every 0.05 level within 0.25 of last week's rate. */
function syntheticRungs(last) {
  const out = [];
  const base = Math.round(last * 20) / 20;
  for (let k = -5; k <= 5; k++) out.push(Math.round((base + k * 0.05) * 100) / 100);
  return out;
}
function brierEvent(centre, residuals, last, actual) {
  const rungs = syntheticRungs(last);
  return mean(rungs.map((L) => (chanceAbove(centre, residuals, L) - (actual > L + 1e-9 ? 1 : 0)) ** 2));
}
function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Moving-block bootstrap of the mean: 4-week blocks, 2,000 resamples, 90% interval. */
function blockBoot(xs, seed, blocks = 4, n = 2000) {
  const rnd = mulberry32(seed);
  const means = [];
  for (let b = 0; b < n; b++) {
    const s = [];
    while (s.length < xs.length) {
      const start = Math.floor(rnd() * (xs.length - blocks + 1));
      for (let j = 0; j < blocks && s.length < xs.length; j++) s.push(xs[start + j]);
    }
    means.push(mean(s));
  }
  means.sort((a, b) => a - b);
  return { lo: means[Math.floor(0.05 * n)], hi: means[Math.ceil(0.95 * n) - 1] };
}
function olsNoIntercept(xs, ys) {
  let sxy = 0, sxx = 0;
  for (let i = 0; i < xs.length; i++) { sxy += xs[i] * ys[i]; sxx += xs[i] * xs[i]; }
  return sxy / sxx;
}
function olsWithIntercept(xs, ys) {
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0;
  for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const b = sxy / sxx;
  return { beta: b, intercept: my - b * mx };
}
function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
const r4 = (x) => Math.round(x * 10000) / 10000;
const r6 = (x) => Math.round(x * 1e6) / 1e6;

// ---------------------------------------------------------------------------------------------------------------
// Main.
// ---------------------------------------------------------------------------------------------------------------
const pmmsText = await cached("PMMS_history.csv", PMMS_URL, (t) => /pmms30/i.test(t.slice(0, 500)));
const treasTexts = [];
for (const y of YEARS) treasTexts.push(await cached(`par-yield-curve-rates-${y}.csv`, TREAS_URL(y), (t) => /^"?date"?,/i.test(t)));

const pmms = parsePmms(pmmsText);
const y10 = new Map();
for (const t of treasTexts) for (const [d, v] of parseTreasury(t)) y10.set(d, v);

const weeks = [];
const dropped = [];
for (let i = 1; i < pmms.length; i++) {
  const cur = pmms[i], prev = pmms[i - 1];
  if (cur.date < FIT_FROM || cur.date > FIT_TO) continue;
  const gap = daysBetween(prev.date, cur.date);
  if (gap < 5 || gap > 9) { dropped.push({ date: cur.date, why: `previous survey ${gap} days earlier` }); continue; }
  const lastWin = closes(y10, mondayOf(prev.date), [0, 1, 2]);
  const thisWin = closes(y10, mondayOf(cur.date), [0, 1]);
  if (!lastWin.length || !thisWin.length) { dropped.push({ date: cur.date, why: "no Treasury close in a window" }); continue; }
  weeks.push({
    date: cur.date,
    prevDate: prev.date,
    last: prev.rate30,
    actual: cur.rate30,
    dy: r4(cur.rate30 - prev.rate30),
    dT: r4(mean(thisWin.map((c) => c.y10)) - mean(lastWin.map((c) => c.y10))),
    nLast: lastWin.length,
    nThis: thisWin.length,
  });
}
if (weeks.length < 150) throw new Error(`only ${weeks.length} usable weeks`);

const xs = weeks.map((w) => w.dT), ys = weeks.map((w) => w.dy);
const beta = olsNoIntercept(xs, ys);
const withInt = olsWithIntercept(xs, ys);
const residuals = weeks.map((w) => r4(w.dy - beta * w.dT));
const sortedRes = [...residuals].sort((a, b) => a - b);
const sortedRaw = [...ys].sort((a, b) => a - b);
const sse = residuals.reduce((s, r) => s + r * r, 0);
const sst = ys.reduce((s, y) => s + y * y, 0);
const qs = [0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99];

// In-sample diagnostics on synthetic rungs (labelled: NOT the exam).
const inBrierModel = mean(weeks.map((w) => brierEvent(w.last + beta * w.dT, residuals, w.last, w.actual)));
const inBrierZero = mean(weeks.map((w) => brierEvent(w.last, ys, w.last, w.actual)));

// Held-out-in-time split of the FIT data: first two thirds fit, last third scored. Fit diagnostic, not the exam.
const cut = Math.floor((weeks.length * 2) / 3);
const train = weeks.slice(0, cut), test = weeks.slice(cut);
const bTrain = olsNoIntercept(train.map((w) => w.dT), train.map((w) => w.dy));
const resTrain = train.map((w) => w.dy - bTrain * w.dT);
const rawTrain = train.map((w) => w.dy);
const bsModel = test.map((w) => brierEvent(w.last + bTrain * w.dT, resTrain, w.last, w.actual));
const bsZero = test.map((w) => brierEvent(w.last, rawTrain, w.last, w.actual));
const gaps = test.map((_, i) => bsZero[i] - bsModel[i]);
const gapCI = blockBoot(gaps, 20261202);

// Placebo 1 (diagnostic): the 10-year change taken from a random other week of the same calendar year, 200 draws.
// "Passes" = gap (beta-0 Brier minus placebo Brier) > 0 with the 90% block-bootstrap interval excluding zero.
const rnd = mulberry32(7);
let placeboPasses = 0;
const placeboGaps = [];
for (let d = 0; d < 200; d++) {
  const g = test.map((w, i) => {
    const pool = weeks.filter((o) => o.date.slice(0, 4) === w.date.slice(0, 4) && o.date !== w.date);
    const o = pool[Math.floor(rnd() * pool.length)];
    return bsZero[i] - brierEvent(w.last + bTrain * o.dT, resTrain, w.last, w.actual);
  });
  const ci = blockBoot(g, 1000 + d, 4, 500);
  if (mean(g) > 0 && ci.lo > 0) placeboPasses++;
  placeboGaps.push(mean(g));
}
placeboGaps.sort((a, b) => a - b);

const bigMoves = weeks.filter((w) => Math.abs(w.dT) > 0.1).length;
const dataHashes = { "PMMS_history.csv": sha256(pmmsText) };
YEARS.forEach((y, i) => (dataHashes[`par-yield-curve-rates-${y}.csv`] = sha256(treasTexts[i])));

const fit = {
  entryId: ENTRY_ID,
  frozenOn: FROZEN_ON,
  fitWindow: { from: FIT_FROM, to: FIT_TO, by: "PMMS row date (the week's survey release day)" },
  definition:
    "dy = this week's PMMS 30-year rate minus last week's. dT = mean of this week's Monday and Tuesday Treasury 10-year par closes minus mean of last week's Monday-Wednesday closes (weeks are Monday-start calendar weeks of the PMMS dates; holidays just drop out of the mean). Predicted rate = last rate + beta x dT. Chance above L = share of residuals r with round2(predicted + r) > L, kept between 1/(n+1) and n/(n+1).",
  beta: r6(beta),
  intercept: 0,
  n: weeks.length,
  residuals,
  residualQuantiles: Object.fromEntries(qs.map((q) => [String(q), r4(quantile(sortedRes, q))])),
  rawChangeQuantiles: Object.fromEntries(qs.map((q) => [String(q), r4(quantile(sortedRaw, q))])),
  dataHashes,
  sources: { pmms: PMMS_URL, treasury: TREAS_URL("<year>") },
  dropped,
  diagnostics: {
    label: "Fit diagnostics on the fit data only, with synthetic rungs (every 0.05 within 0.25 of last week's rate). NOT the registered exam, which needs the crowd's prices.",
    interceptFit: { beta: r6(withInt.beta), intercept: r6(withInt.intercept) },
    rSquaredUncentred: r4(1 - sse / sst),
    residualSd: r4(Math.sqrt(sse / (weeks.length - 1))),
    rawChangeSd: r4(Math.sqrt(sst / (weeks.length - 1))),
    inSampleBrier: { model: r6(inBrierModel), betaZero: r6(inBrierZero) },
    heldOutInTime: {
      trainWeeks: `${train[0].date} to ${train[train.length - 1].date} (${train.length})`,
      testWeeks: `${test[0].date} to ${test[test.length - 1].date} (${test.length})`,
      betaOnTrain: r6(bTrain),
      brierModel: r6(mean(bsModel)),
      brierBetaZero: r6(mean(bsZero)),
      gapBetaZeroMinusModel: r6(mean(gaps)),
      gap90: { lo: r6(gapCI.lo), hi: r6(gapCI.hi) },
    },
    placeboRandomWeekSameYear: {
      draws: 200,
      passRule: "gap (beta-0 minus placebo) > 0 with 90% moving-block interval (4-week blocks, 500 resamples per draw) excluding zero",
      passes: placeboPasses,
      passShare: r4(placeboPasses / 200),
      gapMedian: r6(quantile(placeboGaps, 0.5)),
      gap95th: r6(quantile(placeboGaps, 0.95)),
    },
    shareWeeksTenYearMoveOver10bp: r4(bigMoves / weeks.length),
  },
};

const fitVersion = sha256(JSON.stringify({ beta: fit.beta, intercept: fit.intercept, residuals: fit.residuals, dataHashes })).slice(0, 16);
fit.fitVersion = fitVersion;
const json = JSON.stringify(fit, null, 2) + "\n";
if (existsSync(OUT_JSON)) {
  const old = JSON.parse(readFileSync(OUT_JSON, "utf8"));
  if (old.fitVersion !== fitVersion) throw new Error(`Frozen fit ${old.fitVersion} differs from this run's ${fitVersion}: refusing to overwrite a frozen fit.`);
}
mkdirSync(dirname(OUT_JSON), { recursive: true });
writeFileSync(OUT_JSON, json);

const ts = `// GENERATED by scripts/fit-mortgage-treasury.mjs from research/frozen/mortgage-treasury-fit.json. Do not edit by hand.
// The frozen fit for the registered forward test ${ENTRY_ID} (frozen ${FROZEN_ON}, before any crowd price was read).

export type MortgageFit = {
  entryId: string;
  fitVersion: string;
  frozenOn: string;
  fitWindow: { from: string; to: string };
  beta: number;
  intercept: number;
  n: number;
  residuals: readonly number[];
};

export const MORTGAGE_FIT: MortgageFit = {
  entryId: ${JSON.stringify(ENTRY_ID)},
  fitVersion: ${JSON.stringify(fitVersion)},
  frozenOn: ${JSON.stringify(FROZEN_ON)},
  fitWindow: { from: ${JSON.stringify(FIT_FROM)}, to: ${JSON.stringify(FIT_TO)} },
  beta: ${fit.beta},
  intercept: ${fit.intercept},
  n: ${fit.n},
  residuals: ${JSON.stringify(residuals)},
};
`;
writeFileSync(OUT_TS, ts);

console.log(JSON.stringify({ fitVersion, beta: fit.beta, n: fit.n, dropped: dropped.length, diagnostics: fit.diagnostics }, null, 2));
