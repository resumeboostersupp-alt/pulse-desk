// Register entry 2026-12-02-devig-method (registered 2026-12-02, before any of its data was read).
//
// Question: for three-way soccer odds (home win / draw / away win), does Shin's method or the power method turn the
// bookmakers' pre-closing odds into chances that score better (lower three-outcome log loss) than the proportional
// rule (1/odds scaled to add up to 1) that src/lib/outside/soccer-odds.ts fairTriple uses today?
//
// Run with `node scripts/backtest-devig.mjs` from the repo root. Re-runnable. Plain Node, no dependencies.
//   --fetch-only   only download the missing season files (resumable; run it in the background), then stop.
//   --no-fetch     never touch the network; use whatever is cached.
//
// What it does, in this order (the order is the registered contract):
//   1. Downloads football-data.co.uk/mmz4281/<season>/<div>.csv for seasons 0506..2425 and the 22 registered divisions,
//      plus notes.txt, one reader, at most one request every 2 s, caching each as data/cache/devig-csv-<season>-<div>.csv
//      and never re-fetching a cached file. Any 429, 403, redirect or non-CSV page stops the host for good
//      (data/cache/devig-fetch-log.json records it, and later runs never ask again).
//   2. Reads ONLY the header line of each file and logs which columns decide (BbAvH/D/A up to 1819, AvgH/D/A from
//      1920) and which report-only columns exist (B365, BFE, AvgC).
//   3. Reads the odds columns only (no result column) and builds the universe of games with a full deciding triple
//      that the live fairTriple accepts; counts every drop by division and season.
//   4. POWER, from odds alone: 200 worlds with outcomes drawn from the power-method chances (P1 true) and 200 from the
//      proportional chances (P0 true); the share in which the pass rule fires.
//   5. Writes steps 2-4 (header mapping, universe, date lists, power statement) to data/cache/devig-preresult.json
//      and prints its sha256. Nothing has read a result yet.
//   6. Only now reads FTR (the full-time result), drops games without one, and scores P0, P1 (power), P2 (Shin).
//   7. The two registered placebos (simulated null; shuffle within date and favourite band), the report-only arms
//      (B365, Betfair Exchange, closing average), calibration, margins, by-division and by-season tables.
//   8. Writes src/lib/devig-results.ts.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { writeTs, mulberry32, sig, roundTree } from "./xasset-ranges-lib.mjs";

export const REGISTER_ID = "2026-12-02-devig-method";
const REGISTERED = "2026-12-02";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const OUT = fileURLToPath(new URL("../src/lib/devig-results.ts", import.meta.url));
const HOST = "https://football-data.co.uk";
const UA = "pulse-desk-research/1.0 (personal odds backtest; one request every 2 seconds)";
const GAP_MS = 2100;

export const SEASONS = Array.from({ length: 20 }, (_, i) => `${String(5 + i).padStart(2, "0")}${String(6 + i).padStart(2, "0")}`);
export const DIVS = ["E0", "E1", "E2", "E3", "EC", "SC0", "SC1", "SC2", "SC3", "D1", "D2", "I1", "I2", "SP1", "SP2", "F1", "F2", "N1", "B1", "P1", "T1", "G1"];
export const LEAGUES = ["E0", "SP1", "D1", "I1"];
export const T_PASS = 2.24;
export const FLOOR = 1e-6;
const BOOT_DRAWS = 1000;
const BLOCK_WEEKS = 4;
const WORLDS = 200;
const PLACEBO_SEEDS = 200;
const PLACEBO_MAX = 10; // "more than 5% of 200" = 11 or more
const FIRST_HALF = new Set(SEASONS.slice(0, 10)); // 0506..1415
const decidingPrefix = (season) => (Number(season.slice(0, 2)) <= 18 ? "BbAv" : "Avg"); // BbAv up to 1819, Avg from 1920
const METHOD_NAMES = ["proportional (today's rule)", "power method", "Shin's method"];

// ---------------------------------------------------------------- pure arithmetic (tested) ----------------
/** Mirror of the live fairTriple's acceptance: all three 1/odds finite and positive, their sum in [0.99, 1.2]. */
export function liveAccepts(o) {
  const inv = o.map((x) => 1 / x);
  const s = inv[0] + inv[1] + inv[2];
  return inv.every((x) => Number.isFinite(x) && x > 0) && s >= 0.99 && s <= 1.2;
}
/** P0, the incumbent: 1/odds scaled to add up to 1 (identical to fairTriple's chances). */
export function proportional(o) {
  const inv = o.map((x) => 1 / x);
  const s = inv[0] + inv[1] + inv[2];
  return inv.map((x) => x / s);
}
/** P1, power method: p_i = (1/o_i)^k with k solved (bisection to 1e-12) so the three add up to 1. */
export function powerMethod(o) {
  const inv = o.map((x) => 1 / x);
  const f = (k) => Math.pow(inv[0], k) + Math.pow(inv[1], k) + Math.pow(inv[2], k) - 1; // decreasing in k
  let lo = 0, hi = 1;
  while (f(hi) > 0) { lo = hi; hi *= 2; if (hi > 1e6) return null; }
  for (let it = 0; it < 200 && hi - lo > 1e-12; it++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) lo = mid; else hi = mid;
  }
  const k = (lo + hi) / 2;
  return { p: inv.map((x) => Math.pow(x, k)), k };
}
/** P2, Shin's method: z by the standard fixed-point iteration (Jullien and Salanie), at most 1,000 steps, tolerance 1e-12. */
export function shinMethod(o, maxIter = 1000, tol = 1e-12) {
  const inv = o.map((x) => 1 / x);
  const S = inv[0] + inv[1] + inv[2];
  const n = 3;
  let z = 0, iterations = 0, converged = false;
  while (iterations < maxIter) {
    iterations++;
    let r = 0;
    for (const x of inv) r += Math.sqrt(z * z + 4 * (1 - z) * x * x / S);
    const zNew = (r - 2) / (n - 2);
    const step = Math.abs(zNew - z);
    z = zNew;
    if (step < tol) { converged = true; break; }
  }
  const p = inv.map((x) => (Math.sqrt(z * z + 4 * (1 - z) * x * x / S) - z) / (2 * (1 - z)));
  return { p, z, iterations, converged };
}
/** Three-outcome log loss of the outcome that happened (0 home, 1 draw, 2 away), chance held at 1e-6 or more. */
export const logLoss = (p, outcome) => -Math.log(Math.max(p[outcome], FLOOR));
/** Mean of game-level values with SE clustered by cluster id (small-sample factor G/(G-1)). */
export function clusteredMean(values, clusters) {
  const S = new Map(), N = new Map();
  let tot = 0;
  for (let i = 0; i < values.length; i++) {
    S.set(clusters[i], (S.get(clusters[i]) ?? 0) + values[i]);
    N.set(clusters[i], (N.get(clusters[i]) ?? 0) + 1);
    tot += values[i];
  }
  const n = values.length, m = tot / n, G = S.size;
  let v = 0;
  for (const [c, s] of S) v += (s - m * N.get(c)) ** 2;
  const se = G > 1 ? Math.sqrt((G / (G - 1)) * v) / n : NaN;
  return { mean: m, se, clusters: G };
}
/** The registered pass rule for one challenger. */
export function passRule({ halfT, leagueMeans }) {
  const bothHalves = halfT.length === 2 && halfT.every((t) => t != null && t >= T_PASS);
  const leaguesPositive = leagueMeans.filter((m) => m != null && m > 0).length;
  return { bothHalves, leaguesPositive, pass: bothHalves && leaguesPositive >= 3 };
}
/** dd/mm/yy or dd/mm/yyyy to a day number (days since 1970-01-01), or null. */
export function dayNumber(s) {
  const d = (s ?? "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!d) return null;
  const y = d[3].length === 2 ? 2000 + Number(d[3]) : Number(d[3]);
  const ms = Date.UTC(y, Number(d[2]) - 1, Number(d[1]));
  return Number.isFinite(ms) ? Math.round(ms / 86400000) : null;
}
/** Monday-start week number of a day number (1970-01-01 was a Thursday). */
export const weekOf = (day) => Math.floor((day + 3) / 7);
export const favouriteBand = (p) => { const m = Math.max(...p); return m < 0.45 ? 0 : m < 0.6 ? 1 : m < 0.75 ? 2 : 3; };

/** One CSV line split into cells (quoted cells may hold commas). Same rule as soccer-odds.ts csvCells. */
export function csvCells(line) {
  const out = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}
const decOdd = (s) => { const v = Number(s); return s && Number.isFinite(v) && v > 1 ? v : null; };

// ---------------------------------------------------------------- statistics on compiled groups --------------
/** A set of games prepared once: local cluster (calendar date) and contiguous week ids. */
export function makeGroup(idx, day) {
  const cl = new Int32Array(idx.length), wk = new Int32Array(idx.length);
  const dmap = new Map();
  let wmin = Infinity, wmax = -Infinity;
  for (let k = 0; k < idx.length; k++) {
    const dd = day[idx[k]];
    if (!dmap.has(dd)) dmap.set(dd, dmap.size);
    cl[k] = dmap.get(dd);
    const w = weekOf(dd);
    if (w < wmin) wmin = w;
    if (w > wmax) wmax = w;
  }
  for (let k = 0; k < idx.length; k++) wk[k] = weekOf(day[idx[k]]) - wmin;
  return { idx, cl, wk, nCl: dmap.size, nWk: idx.length ? wmax - wmin + 1 : 0, n: idx.length };
}
/** Circular 4-week block bootstrap SE of a ratio mean (sum of d over games), `draws` resamples. */
function blockBoot(wS, wN, seed, draws = BOOT_DRAWS) {
  const W = wS.length;
  if (W < 2) return NaN;
  const rnd = mulberry32(seed);
  let s1 = 0, s2 = 0, ok = 0;
  for (let d = 0; d < draws; d++) {
    let S = 0, N = 0, got = 0;
    while (got < W) {
      const st = Math.floor(rnd() * W);
      const len = Math.min(BLOCK_WEEKS, W - got);
      for (let j = 0; j < len; j++) { const w = (st + j) % W; S += wS[w]; N += wN[w]; }
      got += len;
    }
    if (N === 0) continue;
    const m = S / N;
    s1 += m; s2 += m * m; ok++;
  }
  const mean = s1 / ok;
  return Math.sqrt(Math.max(0, (s2 - ok * mean * mean) / (ok - 1)));
}
/** Mean d over a group, SE clustered by date, 4-week block bootstrap SE, the deciding (larger) SE and t. */
export function groupStat(g, dval, seed, withBoot = true) {
  if (!g.n) return { mean: null, seDate: null, seBlock: null, se: null, t: null, games: 0, dates: 0 };
  const cS = new Float64Array(g.nCl), cN = new Float64Array(g.nCl), wS = new Float64Array(g.nWk), wN = new Float64Array(g.nWk);
  let tot = 0;
  for (let k = 0; k < g.n; k++) {
    const v = dval[g.idx[k]];
    tot += v; cS[g.cl[k]] += v; cN[g.cl[k]]++; wS[g.wk[k]] += v; wN[g.wk[k]]++;
  }
  const m = tot / g.n;
  let v = 0;
  for (let c = 0; c < g.nCl; c++) v += (cS[c] - m * cN[c]) ** 2;
  const seDate = g.nCl > 1 ? Math.sqrt((g.nCl / (g.nCl - 1)) * v) / g.n : NaN;
  const seBlock = withBoot ? blockBoot(wS, wN, seed) : NaN;
  const se = Math.max(seDate, Number.isFinite(seBlock) ? seBlock : -Infinity);
  return { mean: m, seDate, seBlock: withBoot ? seBlock : null, se, t: se > 0 ? m / se : null, games: g.n, dates: g.nCl };
}
function groupMean(g, dval) {
  if (!g.n) return null;
  let t = 0;
  for (let k = 0; k < g.n; k++) t += dval[g.idx[k]];
  return t / g.n;
}

// ---------------------------------------------------------------- compiled game set -------------------------
/** Per-game log-loss gains d_j(outcome) = LL(P0) - LL(Pj) for each possible outcome; built from odds only. */
export function compile(games) {
  const n = games.length;
  const day = new Int32Array(n), half = new Uint8Array(n), league = new Int8Array(n), band = new Uint8Array(n);
  const P = [new Float64Array(3 * n), new Float64Array(3 * n), new Float64Array(3 * n)];
  const D = [null, new Float64Array(3 * n), new Float64Array(3 * n)];
  for (let i = 0; i < n; i++) {
    const g = games[i];
    day[i] = g.day; half[i] = FIRST_HALF.has(g.season) ? 0 : 1; league[i] = LEAGUES.indexOf(g.div); band[i] = favouriteBand(g.p[0]);
    for (let m = 0; m < 3; m++) for (let o = 0; o < 3; o++) P[m][3 * i + o] = g.p[m][o];
    for (let j = 1; j <= 2; j++) for (let o = 0; o < 3; o++) D[j][3 * i + o] = logLoss(g.p[0], o) - logLoss(g.p[j], o);
  }
  const all = [...Array(n).keys()];
  const groups = {
    halves: [0, 1].map((h) => makeGroup(Int32Array.from(all.filter((i) => half[i] === h)), day)),
    leagues: LEAGUES.map((_, l) => makeGroup(Int32Array.from(all.filter((i) => league[i] === l)), day)),
    full: makeGroup(Int32Array.from(all), day),
  };
  return { n, day, half, league, band, P, D, groups, games };
}
const dvals = (C, outcomes, j) => {
  const out = new Float64Array(C.n);
  for (let i = 0; i < C.n; i++) out[i] = C.D[j][3 * i + outcomes[i]];
  return out;
};
/** The pass rule for both challengers on one set of outcomes. */
export function evaluate(C, outcomes, seedBase, full = false) {
  const res = {};
  for (const j of [1, 2]) {
    const dv = dvals(C, outcomes, j);
    const halves = C.groups.halves.map((g, h) => groupStat(g, dv, seedBase + 10 * j + h));
    const leagueMeans = C.groups.leagues.map((g) => groupMean(g, dv));
    const rule = passRule({ halfT: halves.map((x) => x.t), leagueMeans });
    res[j] = { halves, leagueMeans, ...rule, fullMean: groupMean(C.groups.full, dv) };
    if (full) res[j].fullStat = groupStat(C.groups.full, dv, seedBase + 10 * j + 7);
  }
  return res;
}
export function sampleFrom(C, m, rnd) {
  const out = new Uint8Array(C.n);
  for (let i = 0; i < C.n; i++) {
    const u = rnd();
    const a = C.P[m][3 * i], b = a + C.P[m][3 * i + 1];
    out[i] = u < a ? 0 : u < b ? 1 : 2;
  }
  return out;
}

// ---------------------------------------------------------------- network -----------------------------------
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const csvPath = (season, div) => `${CACHE}devig-csv-${season}-${div}.csv`;
const FETCH_LOG = `${CACHE}devig-fetch-log.json`;
const NOTES = `${CACHE}devig-notes.txt`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function readFetchLog() {
  try { return JSON.parse(readFileSync(FETCH_LOG, "utf8")); } catch { return { refused: null, missing: {}, errors: [], requests: 0 }; }
}
async function fetchAll(log) {
  const fl = readFetchLog();
  if (fl.refused) { log(`  Host stopped for good earlier: ${JSON.stringify(fl.refused)}. No request is made.`); return fl; }
  const todo = [{ url: `${HOST}/notes.txt`, file: NOTES, key: "notes" }];
  for (const s of SEASONS) for (const d of DIVS) todo.push({ url: `${HOST}/mmz4281/${s}/${d}.csv`, file: csvPath(s, d), key: `${s}/${d}`, csv: true });
  const need = todo.filter((t) => !existsSync(t.file) && !fl.missing[t.key]);
  log(`  ${todo.length - need.length} of ${todo.length} already cached or known missing; ${need.length} to request (about ${Math.round((need.length * GAP_MS) / 60000)} min).`);
  let last = 0;
  for (const t of need) {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    let res;
    try {
      res = await fetch(t.url, { headers: { "User-Agent": UA }, redirect: "manual" });
    } catch (e) {
      fl.errors.push({ key: t.key, error: String(e?.message ?? e), at: new Date().toISOString() });
      writeFileSync(FETCH_LOG, JSON.stringify(fl, null, 1));
      log(`  network error on ${t.key}; stopping this run (re-run to resume): ${e?.message ?? e}`);
      return fl;
    }
    fl.requests++;
    const buf = Buffer.from(await res.arrayBuffer());
    const head = buf.subarray(0, 400).toString("latin1").replace(/^\uFEFF|^ï»¿/, "");
    if (res.status === 429 || res.status === 403 || (res.status >= 300 && res.status < 400) || (res.status === 200 && t.csv && !/^Div,/i.test(head)) || /<html|captcha|challenge/i.test(res.status === 200 && t.csv ? head : "")) {
      fl.refused = { host: "football-data.co.uk", key: t.key, status: res.status, location: res.headers.get("location"), start: head.slice(0, 80), at: new Date().toISOString() };
      writeFileSync(FETCH_LOG, JSON.stringify(fl, null, 1));
      log(`  STOP: ${t.key} answered ${res.status}${res.headers.get("location") ? ` -> ${res.headers.get("location")}` : ""}; the host is not asked again.`);
      return fl;
    }
    if (res.status === 404) { fl.missing[t.key] = 404; writeFileSync(FETCH_LOG, JSON.stringify(fl, null, 1)); log(`  ${t.key}: 404 (no such file)`); continue; }
    if (res.status !== 200) {
      fl.errors.push({ key: t.key, status: res.status, at: new Date().toISOString() });
      writeFileSync(FETCH_LOG, JSON.stringify(fl, null, 1));
      log(`  ${t.key}: status ${res.status}; stopping this run (re-run to resume).`);
      return fl;
    }
    writeFileSync(t.file, buf);
    writeFileSync(FETCH_LOG, JSON.stringify(fl, null, 1));
    if (fl.requests % 20 === 0) log(`  ${fl.requests} requests so far (last ${t.key}, ${buf.length} bytes)`);
  }
  log(`  fetch complete: ${fl.requests} requests in all runs, ${Object.keys(fl.missing).length} files missing (404).`);
  return fl;
}

// ---------------------------------------------------------------- file reading ------------------------------
function readLines(file) {
  let buf = readFileSync(file);
  let text = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3).toString("utf8") : buf.toString("latin1");
  return text.split(/\r?\n|\r/);
}
const TRIPLES = { deciding: null, B365: "B365", BFE: "BFE", AvgC: "AvgC" };

// ---------------------------------------------------------------- main --------------------------------------
async function main() {
  const log = (...a) => console.log(...a);
  const args = new Set(process.argv.slice(2));
  log(`${REGISTER_ID}: is Shin's method or the power method better than the proportional rule for soccer odds?`);

  log("\nStep 1. Season files from football-data.co.uk (one reader, one request every 2 s or slower).");
  const fl = args.has("--no-fetch") ? readFetchLog() : await fetchAll(log);
  if (args.has("--fetch-only")) return;
  const files = [];
  const absent = [];
  for (const s of SEASONS) for (const d of DIVS) {
    const f = csvPath(s, d);
    if (existsSync(f)) files.push({ season: s, div: d, file: f, sha256: sha256(readFileSync(f)) });
    else absent.push({ season: s, div: d, reason: fl.missing[`${s}/${d}`] ? "404 at football-data.co.uk" : fl.refused ? "not fetched: host stopped" : "not fetched" });
  }
  const notesText = existsSync(NOTES) ? readFileSync(NOTES, "latin1") : "";
  const notesCheck = { fetched: !!notesText, mentionsBbAvH: /BbAvH/.test(notesText), mentionsAvgH: /AvgH/.test(notesText), mentionsAvgCH: /AvgCH/.test(notesText), mentionsBFEH: /BFEH/.test(notesText) };
  log(`  ${files.length} of ${SEASONS.length * DIVS.length} files on disk; ${absent.length} absent. notes.txt: ${JSON.stringify(notesCheck)}`);
  const hostRefused = fl.refused ? [`football-data.co.uk: ${fl.refused.status} on ${fl.refused.key} at ${fl.refused.at}`] : [];

  // ---- Step 2: header mapping, before any result column is read ----
  log("\nStep 2. Header mapping (header line only; no result column read).");
  const mapping = [];
  for (const f of files) {
    const lines = readLines(f.file);
    const head = csvCells(lines[0]).map((h) => h.replace(/^\uFEFF/, ""));
    const has = (p) => ["H", "D", "A"].every((x) => head.includes(`${p}${x}`));
    const dp = decidingPrefix(f.season);
    const row = {
      season: f.season, div: f.div, decidingColumns: `${dp}H/${dp}D/${dp}A`, decidingPresent: has(dp),
      dateColumn: head.includes("Date"), timeColumn: head.includes("Time"), resultColumn: head.includes("FTR"),
      B365: has("B365"), BFE: has("BFE"), AvgC: has("AvgC"), otherAverage: dp === "Avg" ? has("BbAv") : has("Avg"),
    };
    mapping.push(row);
    f.head = head;
  }
  for (const s of SEASONS) {
    const rows = mapping.filter((r) => r.season === s);
    const lack = rows.filter((r) => !r.decidingPresent).map((r) => r.div);
    log(`  ${s}: deciding ${decidingPrefix(s)}H/D/A in ${rows.length - lack.length} of ${rows.length} files${lack.length ? ` (absent in ${lack.join(",")})` : ""}; B365 ${rows.filter((r) => r.B365).length}, BFE ${rows.filter((r) => r.BFE).length}, AvgC ${rows.filter((r) => r.AvgC).length}; Time ${rows.filter((r) => r.timeColumn).length}`);
  }

  // ---- Step 3: odds-only universe ----
  log("\nStep 3. Odds-only universe (no result read).");
  const universe = [];
  const drops = {}; // key season/div -> counts
  const bump = (s, d, k) => { const key = `${s}/${d}`; drops[key] ??= { season: s, div: d, rows: 0, kept: 0, noDate: 0, missingDecidingOdds: 0, liveRuleRejects: 0, missingResult: 0 }; drops[key][k]++; };
  let shinNotConverged = 0, maxShinIter = 0;
  for (const f of files) {
    const lines = readLines(f.file);
    const at = (n) => f.head.indexOf(n);
    const iDate = at("Date"), iHome = at("HomeTeam"), iAway = at("AwayTeam");
    const iHT = at("HT"), iAT = at("AT"); // a few early files name the teams HT/AT
    const ih = iHome >= 0 ? iHome : iHT, ia = iAway >= 0 ? iAway : iAT;
    const tripleAt = (p) => [`${p}H`, `${p}D`, `${p}A`].map(at);
    const cols = { deciding: tripleAt(decidingPrefix(f.season)), B365: tripleAt("B365"), BFE: tripleAt("BFE"), AvgC: tripleAt("AvgC") };
    for (let li = 1; li < lines.length; li++) {
      const line = lines[li];
      if (!line.replace(/,/g, "").trim()) continue; // blank row
      const c = csvCells(line);
      if (!c[ih] && !c[ia]) continue;
      bump(f.season, f.div, "rows");
      const day = dayNumber(c[iDate]);
      if (day == null) { bump(f.season, f.div, "noDate"); continue; }
      const read = (ix) => (ix.every((i) => i >= 0) ? ix.map((i) => decOdd(c[i])) : [null, null, null]);
      const o = read(cols.deciding);
      if (o.some((x) => x == null)) { bump(f.season, f.div, "missingDecidingOdds"); continue; }
      if (!liveAccepts(o)) { bump(f.season, f.div, "liveRuleRejects"); continue; }
      const pw = powerMethod(o), sh = shinMethod(o);
      if (!sh.converged) shinNotConverged++;
      if (sh.iterations > maxShinIter) maxShinIter = sh.iterations;
      const other = {};
      for (const k of ["B365", "BFE", "AvgC"]) { const t = read(cols[k]); other[k] = t.every((x) => x != null) ? t : null; }
      universe.push({ season: f.season, div: f.div, file: f.file, line: li, day, home: c[ih], away: c[ia], odds: o, over: 1 / o[0] + 1 / o[1] + 1 / o[2] - 1, p: [proportional(o), pw.p, sh.p], k: pw.k, z: sh.z, other });
      bump(f.season, f.div, "kept");
    }
  }
  const perHalf = [0, 1].map((h) => universe.filter((g) => FIRST_HALF.has(g.season) === (h === 0)).length);
  log(`  ${universe.length} games with a full deciding triple the live rule accepts (first half ${perHalf[0]}, second half ${perHalf[1]}). Shin not converged: ${shinNotConverged}; most Shin steps ${maxShinIter}.`);
  const dropTotals = Object.values(drops).reduce((a, r) => { for (const k of ["rows", "noDate", "missingDecidingOdds", "liveRuleRejects"]) a[k] = (a[k] ?? 0) + r[k]; return a; }, {});
  log(`  rows ${dropTotals.rows}; dropped: no readable date ${dropTotals.noDate}, missing a deciding odd ${dropTotals.missingDecidingOdds}, rejected by the live rule (margin outside 0.99-1.2) ${dropTotals.liveRuleRejects}.`);

  // ---- Step 4: power from odds alone ----
  log("\nStep 4. Power, from odds alone (200 worlds with outcomes drawn from the power-method chances, 200 from the proportional ones).");
  const C0 = compile(universe);
  const powerRun = (m, seed0) => {
    let fires = 0, p1 = 0, p2 = 0;
    for (let w = 0; w < WORLDS; w++) {
      const out = sampleFrom(C0, m, mulberry32(seed0 + w));
      const r = evaluate(C0, out, seed0 * 7 + w * 101);
      if (r[1].pass) p1++;
      if (r[2].pass) p2++;
      if (r[1].pass || r[2].pass) fires++;
    }
    return { worlds: WORLDS, fires, share: fires / WORLDS, powerPasses: p1, shinPasses: p2 };
  };
  const powerP1 = powerRun(1, 911000);
  const powerP0 = powerRun(0, 922000);
  const tooFew = powerP1.share < 0.5;
  const powerStatement = `From the odds alone, before any result was read: in ${powerP1.fires} of ${WORLDS} simulated worlds where the power method's chances were the truth, the pass rule fired (share ${powerP1.share.toFixed(3)}; power passed ${powerP1.powerPasses}, Shin ${powerP1.shinPasses}). In ${powerP0.fires} of ${WORLDS} worlds where the proportional rule was the truth it fired by mistake.${tooFew ? " Under 0.5: pre-labelled 'likely too few to tell'." : " At or above 0.5: not pre-labelled."}`;
  log(`  ${powerStatement}`);

  // ---- Step 5: write and hash the pre-result record ----
  const dateLists = [0, 1].map((h) => [...new Set(universe.filter((g) => FIRST_HALF.has(g.season) === (h === 0)).map((g) => g.day))].sort((a, b) => a - b).map((d) => new Date(d * 86400000).toISOString().slice(0, 10)));
  const gameKeys = universe.map((g) => `${g.season}|${g.div}|${g.day}|${g.home}|${g.away}`).join("\n");
  const pre = {
    registerId: REGISTER_ID, note: "Written before any result column (FTR) was read. Holds no clock time, so a re-run over the same cached files gives the same sha256; the first-written time is kept in devig-preresult-first.json.",
    files: files.map((f) => ({ season: f.season, div: f.div, sha256: f.sha256 })), absent, notesCheck, mapping,
    universe: { games: universe.length, perHalf, gameKeysSha256: sha256(gameKeys), drops: Object.values(drops).map(({ missingResult, ...r }) => r) },
    dateLists: { firstHalf: dateLists[0], secondHalf: dateLists[1] },
    power: { fromP1: powerP1, fromP0: powerP0, preLabelTooFew: tooFew, statement: powerStatement },
  };
  const preText = JSON.stringify(pre);
  const PRE = `${CACHE}devig-preresult.json`;
  const preSha = sha256(preText);
  // The first record ever written is kept: a re-run (after results were read once) must reproduce it, not replace it.
  const PRE_FIRST = `${CACHE}devig-preresult-first.json`;
  let firstPre = null;
  try { firstPre = JSON.parse(readFileSync(PRE_FIRST, "utf8")); } catch { /* ignored */ }
  if (!firstPre) { firstPre = { sha256: preSha, writtenAt: new Date().toISOString() }; writeFileSync(PRE_FIRST, JSON.stringify(firstPre, null, 1)); }
  const preMatchesFirst = firstPre.sha256 === preSha;
  writeFileSync(PRE, preText);
  log(`\nStep 5. Pre-result record written: data/cache/devig-preresult.json sha256 ${preSha} (first written ${firstPre.writtenAt}, sha256 ${firstPre.sha256}: ${preMatchesFirst ? "same" : "DIFFERENT"}).`);

  // ---- Step 6: only now read the result column ----
  log("\nStep 6. Reading FTR (the full-time result) for the universe, and scoring.");
  const byFile = new Map();
  for (const g of universe) { if (!byFile.has(g.file)) byFile.set(g.file, []); byFile.get(g.file).push(g); }
  const games = [];
  for (const [file, gs] of byFile) {
    const lines = readLines(file);
    const head = csvCells(lines[0]).map((h) => h.replace(/^\uFEFF/, ""));
    const iR = head.indexOf("FTR") >= 0 ? head.indexOf("FTR") : head.indexOf("Res");
    for (const g of gs) {
      const r = iR >= 0 ? csvCells(lines[g.line])[iR] : "";
      const o = r === "H" ? 0 : r === "D" ? 1 : r === "A" ? 2 : -1;
      if (o < 0) { bump(g.season, g.div, "missingResult"); drops[`${g.season}/${g.div}`].kept--; continue; }
      g.outcome = o;
      games.push(g);
    }
  }
  const missingResult = universe.length - games.length;
  log(`  ${games.length} games scored; ${missingResult} dropped for a missing result.`);
  const C = compile(games);
  const truth = Uint8Array.from(games.map((g) => g.outcome));
  const main = evaluate(C, truth, 20261202, true);
  const meanLL = (m, grp) => { let t = 0; for (const i of grp.idx) t += logLoss(games[i].p[m], truth[i]); return grp.n ? t / grp.n : null; };
  const sdOf = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)); };
  const llSd = sdOf(games.map((g, i) => logLoss(g.p[0], truth[i])));
  const methods = [1, 2].map((j) => {
    const r = main[j];
    log(`  ${METHOD_NAMES[j]}: half 1 mean d ${sig(r.halves[0].mean, 4)} t ${sig(r.halves[0].t, 3)} (date SE ${sig(r.halves[0].seDate, 3)}, block SE ${sig(r.halves[0].seBlock, 3)}); half 2 mean d ${sig(r.halves[1].mean, 4)} t ${sig(r.halves[1].t, 3)}; leagues E0/SP1/D1/I1 ${r.leagueMeans.map((x) => sig(x, 3)).join(" / ")} (${r.leaguesPositive} positive); PASS ${r.pass}`);
    const dv = dvals(C, truth, j);
    return {
      method: ["", "power", "shin"][j], name: METHOD_NAMES[j],
      halves: r.halves.map((x, h) => ({ half: h === 0 ? "0506-1415" : "1516-2425", ...x })),
      full: r.fullStat,
      leagues: LEAGUES.map((l, i) => ({ div: l, meanD: r.leagueMeans[i] })),
      leaguesPositive: r.leaguesPositive, bothHalvesAtT: r.bothHalves, pass: r.pass,
      pairedSd: sdOf([...dv]),
    };
  });
  const passing = methods.filter((m) => m.pass);
  const adopted = passing.length ? passing.sort((a, b) => b.full.mean - a.full.mean)[0].method : null;

  // ---- Step 7: placebos ----
  log("\nStep 7. Placebos.");
  const p1 = { power: 0, shin: 0, powerFullRule: 0, shinFullRule: 0 };
  for (let s = 0; s < PLACEBO_SEEDS; s++) {
    const out = sampleFrom(C, 0, mulberry32(5_000_000 + s));
    const r = evaluate(C, out, 6_000_000 + s * 13);
    if (r[1].bothHalves) p1.power++;
    if (r[2].bothHalves) p1.shin++;
    if (r[1].pass) p1.powerFullRule++;
    if (r[2].pass) p1.shinFullRule++;
  }
  const p1Void = p1.power > PLACEBO_MAX || p1.shin > PLACEBO_MAX;
  log(`  (1) simulated null, ${PLACEBO_SEEDS} seeds: t >= 2.24 in both halves: power ${p1.power}, Shin ${p1.shin} (VOID above ${PLACEBO_MAX}); full rule: power ${p1.powerFullRule}, Shin ${p1.shinFullRule}. ${p1Void ? "VOID" : "holds"}`);
  const groupsDB = new Map();
  for (let i = 0; i < C.n; i++) { const k = C.day[i] * 4 + C.band[i]; if (!groupsDB.has(k)) groupsDB.set(k, []); groupsDB.get(k).push(i); }
  const p2 = { power: 0, shin: 0, powerFullRule: 0, shinFullRule: 0, groups: groupsDB.size, singletonGroups: [...groupsDB.values()].filter((v) => v.length === 1).length };
  for (let s = 0; s < PLACEBO_SEEDS; s++) {
    const rnd = mulberry32(7_000_000 + s);
    const out = new Uint8Array(truth);
    for (const ids of groupsDB.values()) {
      for (let a = ids.length - 1; a > 0; a--) {
        const b = Math.floor(rnd() * (a + 1));
        const t = out[ids[a]]; out[ids[a]] = out[ids[b]]; out[ids[b]] = t;
      }
    }
    const r = evaluate(C, out, 8_000_000 + s * 13);
    if (r[1].bothHalves) p2.power++;
    if (r[2].bothHalves) p2.shin++;
    if (r[1].pass) p2.powerFullRule++;
    if (r[2].pass) p2.shinFullRule++;
  }
  // Harder reading (departure): a placebo "pass" is counted at the looser t-in-both-halves criterion, which voids more often.
  const p2Void = p2.power > PLACEBO_MAX || p2.shin > PLACEBO_MAX;
  log(`  (2) shuffle within date and favourite band, ${PLACEBO_SEEDS} shuffles: t >= 2.24 in both halves: power ${p2.power}, Shin ${p2.shin}; full rule: power ${p2.powerFullRule}, Shin ${p2.shinFullRule}. ${p2Void ? "VOID" : "holds"}`);

  // ---- Reports ----
  log("\nStep 8. Report-only tables.");
  const idxWhere = (pred) => Int32Array.from([...Array(C.n).keys()].filter(pred));
  const statTable = (keyOf, keys) => keys.map((k) => {
    const g = makeGroup(idxWhere((i) => keyOf(i) === k), C.day);
    const row = { key: k, games: g.n };
    for (const j of [1, 2]) row[["", "power", "shin"][j]] = g.n ? groupStat(g, dvals(C, truth, j), 30000 + j) : null;
    row.meanLogLoss = { proportional: meanLL(0, g), power: meanLL(1, g), shin: meanLL(2, g) };
    return row;
  });
  const byDivision = statTable((i) => games[i].div, DIVS);
  const bySeason = statTable((i) => games[i].season, SEASONS);
  const calibration = [0, 1, 2].map((m) => ({
    method: ["proportional", "power", "shin"][m],
    outcomes: ["home", "draw", "away"].map((name, o) => {
      const bands = Array.from({ length: 10 }, (_, b) => ({ from: b / 10, to: (b + 1) / 10, games: 0, meanChance: 0, cameTrue: 0 }));
      for (let i = 0; i < C.n; i++) {
        const p = C.P[m][3 * i + o];
        const b = bands[Math.min(9, Math.floor(p * 10))];
        b.games++; b.meanChance += p; b.cameTrue += truth[i] === o ? 1 : 0;
      }
      return { outcome: name, bands: bands.filter((b) => b.games).map((b) => ({ from: b.from, to: b.to, games: b.games, meanChance: b.meanChance / b.games, shareCameTrue: b.cameTrue / b.games, gap: b.cameTrue / b.games - b.meanChance / b.games })) };
    }),
  }));
  const marginBySeason = SEASONS.map((s) => {
    const gs = games.filter((g) => g.season === s);
    const avgOver = (k) => { const xs = gs.map((g) => g.other[k]).filter(Boolean).map((o) => 1 / o[0] + 1 / o[1] + 1 / o[2] - 1); return xs.length ? { games: xs.length, mean: xs.reduce((a, b) => a + b, 0) / xs.length } : null; };
    return { season: s, games: gs.length, decidingMargin: gs.length ? gs.reduce((a, g) => a + g.over, 0) / gs.length : null, B365: avgOver("B365"), BFE: avgOver("BFE"), AvgC: avgOver("AvgC") };
  });
  // Same comparison on other odds (report only).
  const arm = (k) => {
    const sub = games.filter((g) => g.other[k] && liveAccepts(g.other[k]));
    const droppedOutOfRange = games.filter((g) => g.other[k] && !liveAccepts(g.other[k])).length;
    const arr = sub.map((g) => { const o = g.other[k]; return { ...g, p: [proportional(o), powerMethod(o).p, shinMethod(o).p] }; });
    if (!arr.length) return { odds: k, games: 0 };
    const Ck = compile(arr);
    const tk = Uint8Array.from(arr.map((g) => g.outcome));
    const r = evaluate(Ck, tk, 40000 + k.length, true);
    return {
      odds: k, games: arr.length, droppedMarginOutsideLiveRange: droppedOutOfRange,
      meanMargin: arr.reduce((a, g) => a + (1 / g.other[k][0] + 1 / g.other[k][1] + 1 / g.other[k][2] - 1), 0) / arr.length,
      meanLogLoss: null,
      methods: [1, 2].map((j) => ({ method: ["", "power", "shin"][j], halves: r[j].halves.map((x, h) => ({ half: h === 0 ? "0506-1415" : "1516-2425", ...x })), full: r[j].fullStat, leagueMeans: LEAGUES.map((l, i) => ({ div: l, meanD: r[j].leagueMeans[i] })), wouldMeetRule: r[j].pass })),
      _C: Ck, _t: tk, _arr: arr,
    };
  };
  const arms = ["B365", "BFE", "AvgC"].map(arm);
  for (const a of arms) {
    if (a._C) {
      const ll = (m) => { let t = 0; for (let i = 0; i < a._C.n; i++) t += logLoss(a._arr[i].p[m], a._t[i]); return t / a._C.n; };
      a.meanLogLoss = { proportional: ll(0), power: ll(1), shin: ll(2) };
      delete a._C; delete a._t; delete a._arr;
    }
    log(`  ${a.odds}: ${a.games} games${a.methods ? a.methods.map((m) => `; ${m.method} full mean d ${sig(m.full.mean, 3)} t ${sig(m.full.t, 3)}`).join("") : ""}`);
  }
  // Pre-closing against closing (the cost of the reader's Friday/Tuesday timing), on games with both average triples.
  const both = games.map((g, i) => ({ g, i })).filter(({ g }) => g.other.AvgC && liveAccepts(g.other.AvgC));
  let preVsClose = null;
  if (both.length) {
    const dPre = new Float64Array(C.n);
    const pick = [];
    const perMethod = {};
    for (const m of [0, 1, 2]) {
      let sPre = 0, sClose = 0;
      for (const { g, i } of both) {
        const pc = [proportional, (o) => powerMethod(o).p, (o) => shinMethod(o).p][m](g.other.AvgC);
        const a = logLoss(g.p[m], truth[i]), b = logLoss(pc, truth[i]);
        sPre += a; sClose += b;
        if (m === 0) dPre[i] = a - b;
      }
      perMethod[["proportional", "power", "shin"][m]] = { preClosing: sPre / both.length, closing: sClose / both.length };
    }
    for (const { i } of both) pick.push(i);
    const g = makeGroup(Int32Array.from(pick), C.day);
    preVsClose = { games: both.length, meanLogLoss: perMethod, closingGainProportional: groupStat(g, dPre, 50001), note: "closingGain = log loss with pre-closing odds minus log loss with closing odds, under the proportional rule (positive = closing odds were sharper)." };
    log(`  pre-closing vs closing (proportional): ${both.length} games, gain ${sig(preVsClose.closingGainProportional.mean, 4)} (t ${sig(preVsClose.closingGainProportional.t, 3)})`);
  }

  // ---- Verdict ----
  const voided = p1Void || p2Void;
  const anyPass = !voided && passing.length > 0;
  const hostStopped = !!fl.refused;
  const partly = hostStopped || absent.some((a) => a.reason !== "404 at football-data.co.uk");
  const N = games.length;
  const fmt = (x) => x.toLocaleString("en-US");
  let verdict;
  if (voided) verdict = `VOID: a registered placebo failed (simulated null: power ${p1.power}, Shin ${p1.shin} of ${PLACEBO_SEEDS}; shuffle: power ${p2.power}, Shin ${p2.shin} of ${PLACEBO_SEEDS}; the limit is ${PLACEBO_MAX}).`;
  else if (anyPass) verdict = `PASS: ${adopted === "power" ? "the power method" : "Shin's method"} is adopted. ${methods.map((m) => `${m.name}: t ${m.halves.map((h) => sig(h.t, 3)).join(" and ")} in the two halves, ${m.leaguesPositive} of 4 big leagues better`).join("; ")}.`;
  else verdict = `FAIL: no method passes. ${methods.map((m) => `${m.name}: t ${m.halves.map((h) => sig(h.t, 3)).join(" and ")} in the two halves (needs 2.24 in both), ${m.leaguesPositive} of 4 big leagues better`).join("; ")}.`;
  if (partly) verdict = `PARTLY RUN (${absent.length} files not read). ${verdict}`;
  if (tooFew) verdict += " Pre-labelled before any result was read: likely too few to tell.";
  const fairTripleChange = anyPass
    ? adopted === "power"
      ? "Replace the proportional scaling in fairTriple with the power method: find k so that (1/home)^k + (1/draw)^k + (1/away)^k = 1, and give each chance as (1/odds)^k. The margin (overround) it reports is unchanged."
      : "Replace the proportional scaling in fairTriple with Shin's method: solve z by the fixed-point iteration z = (sum of sqrt(z^2 + 4(1-z) q_i^2 / S) - 2) / (3 - 2), q_i = 1/odds_i, S = their sum, at most 1,000 steps to 1e-12, and give each chance as (sqrt(z^2 + 4(1-z) q_i^2 / S) - z) / (2(1-z)). The margin it reports is unchanged."
    : `No change to fairTriple: it keeps the proportional rule, with the line 'tested on ${fmt(N)} games: other margin-removal methods were no better'.`;
  const headlineCore = voided
    ? `This test of how to take the bookmaker's cut out of soccer odds is void: a check built to catch a rigged pipeline went off.`
    : anyPass
      ? `On ${fmt(N)} past matches, ${adopted === "power" ? "the power method" : "Shin's method"} of taking the bookmaker's cut out of the odds gave very slightly better chances on average than the simple scaling the site uses (a gain of ${sig(100 * methods.find((m) => m.method === adopted).full.mean / meanLL(0, C.groups.full), 2)}% in the score${(() => { const neg = methods.find((m) => m.method === adopted).leagues.filter((l) => !(l.meanD > 0)).map((l) => ({ E0: "English", SP1: "Spanish", D1: "German", I1: "Italian" })[l.div]); return neg.length ? `, and not in every league: ${neg.join(" and ")} top-flight games went the other way` : ""; })()}), so the site should switch to it.`
      : `On ${fmt(N)} past matches, other ways of taking the bookmaker's cut out of soccer odds were not reliably better than the simple scaling the site already uses, so it stays.`;
  const headline = `${partly ? "Only part of the data could be read, so this is not a full answer. " : ""}${headlineCore}${tooFew ? " There may be too few games to tell either way." : ""}`;
  log(`\nVerdict: ${verdict}\n${headline}\nfairTriple: ${fairTripleChange}`);

  const departures = [
    "A game is kept only when the live fairTriple would accept its deciding odds (sum of 1/odds between 0.99 and 1.2); the entry did not say, and a chance the live rule refuses to show cannot be scored for it. Such games are dropped and counted (liveRuleRejects).",
    "Clustered standard errors carry the small-sample factor G/(G-1) (G = number of match dates), which makes them slightly larger.",
    "The 4-week block bootstrap resamples circular blocks of 4 consecutive calendar weeks (Monday start, empty summer weeks included) within each half; the mean is total gain over total games in the draw.",
    "Placebos: a challenger counts as passing a placebo run when it reaches t >= 2.24 in both halves (the league condition is not required), the looser reading, which voids the entry more easily. Full-rule counts are reported too.",
    "Calibration bands are tenths of the chance (0-0.1 ... 0.9-1.0); the entry did not fix the band edges.",
    "Report-only arms (B365, BFE, AvgC) keep a game only when that triple is complete and the live rule would accept it; BFE triples with a sum of 1/odds below 0.99 are therefore left out and counted.",
    "The report-only arms (B365, BFE, AvgC) and the pre-closing against closing comparison use only games already in the deciding universe (full average pre-closing triple accepted by the live rule, result present); the entry did not say.",
    "If a file has no FTR column the script would fall back to a column named Res; every file read here has FTR (see gates.mapping in the pre-result record).",
    `The entry expected Betfair Exchange (BFE) pre-closing odds from season 1920 on; the files carry BFE columns only in season(s) ${[...new Set(mapping.filter((r) => r.BFE).map((r) => r.season))].join(", ") || "none"}, so the BFE report arm covers only those. It is report-only and does not touch the verdict.`,
    `Shin fits that do not settle within 1,000 steps (${shinNotConverged} here) are kept with the chances at step 1,000 and counted in gates.shinNotConverged; the entry did not say whether to drop them.`,
    "One extra request was made on 2026-12-02 to test the host (0506/E0.csv, response not kept) before the paced reader ran.",
  ];
  const data = {
    generatedAt: new Date().toISOString(), registerId: REGISTER_ID, registered: REGISTERED,
    verdict, pass: anyPass, adopted, void: voided, partlyRun: partly, headline, fairTripleChange,
    passRule: "A method passes if d > 0 at t >= 2.24 (Bonferroni over 2 challengers) in BOTH halves (0506-1415, 1516-2425), AND d > 0 in at least 3 of E0, SP1, D1 and I1 over the full period. If both pass, the larger full-period mean d is adopted. Otherwise fairTriple stays proportional. d = log loss of the proportional chances minus log loss of the challenger's (positive = the challenger was better); SE = the larger of date-clustered and 4-week block bootstrap.",
    games: N, perHalf: C.groups.halves.map((g) => g.n),
    methods,
    meanLogLoss: { proportional: meanLL(0, C.groups.full), power: meanLL(1, C.groups.full), shin: meanLL(2, C.groups.full), perGameSdProportional: llSd },
    gates: {
      preResultFile: "data/cache/devig-preresult.json", preResultSha256: preSha, preResultFirstWritten: firstPre.writtenAt, preResultFirstSha256: firstPre.sha256, preResultMatchesFirst: preMatchesFirst,
      headerMappingLoggedBeforeResults: true,
      filesRead: files.length, filesExpected: SEASONS.length * DIVS.length, absent,
      notesCheck,
      shinNotConverged, maxShinSteps: maxShinIter,
      powerPreLabelTooFew: tooFew,
    },
    power: { statement: powerStatement, fromP1: powerP1, fromP0: powerP0 },
    placebos: {
      simulatedNull: { seeds: PLACEBO_SEEDS, limit: PLACEBO_MAX, ...p1, void: p1Void, rule: "Results replaced by draws from the proportional chances; VOID if a challenger reaches t >= 2.24 in both halves in more than 5% of seeds." },
      shuffle: { shuffles: PLACEBO_SEEDS, limit: PLACEBO_MAX, ...p2, void: p2Void, rule: "FTR shuffled among games on the same date in the same favourite band (top proportional chance 0.33-0.45 / 0.45-0.6 / 0.6-0.75 / 0.75+); no method may pass in more than 5% of shuffles." },
    },
    dropped: { ...dropTotals, missingResult, byDivisionSeason: Object.values(drops).filter((r) => r.noDate || r.missingDecidingOdds || r.liveRuleRejects || r.missingResult) },
    mustAlsoReport: { byDivision, bySeason, calibration, marginBySeason, otherOdds: arms, preClosingVsClosing: preVsClose },
    hostsRefused: hostRefused,
    departures,
    glossary: {
      "log loss": "a score for chances: minus the log of the chance given to what actually happened; lower is better.",
      "margin": "how much the bookmaker's three chances add up to over 100%: its built-in cut.",
      "t": "the average gain divided by its standard error; 2.24 or more is the registered bar.",
      "power method": "raises each 1/odds to the same power so the three add up to 100%; it trims long shots more than favourites.",
      "Shin's method": "assumes part of the betting comes from people with inside information and removes the margin accordingly; it also trims long shots more.",
    },
  };
  const bytes = writeTs(OUT, "backtest-devig.mjs", "Devig", "devig", roundTree(data, 5), "Results of register entry 2026-12-02-devig-method. d = log loss of the proportional chances minus log loss of the challenger's (positive = challenger better); SE = the larger of date-clustered and 4-week block bootstrap.");
  log(`\nWrote src/lib/devig-results.ts (${(bytes / 1024).toFixed(0)} KB).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
