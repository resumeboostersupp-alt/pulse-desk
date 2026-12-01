// Did two once-a-year rules for holding stocks beat simply holding less stock,
// across 15 countries from 1872 to 1974?
//
//   node scripts/backtest-century-trend.mjs
//
// Register id: 2026-12-01-century-trend-yearly (research/register.json),
// written down before any result of this test was computed. The shared rules
// and the build plan are in research/long-history-2026-12-01.md (entry 2).
//
// The two rules, each checked once a year:
//   Y1  hold the country's stocks next year only if this year's stock return
//       beat that country's bill rate (the yearly cousin of the ten-month rule);
//   Y2  hold next year only if this year's dividend yield is at or above the
//       middle value (median) of the last 20 years' dividend yields, with at
//       least 15 usable values in that window.
// Out of stocks, the money earns the local bill rate. Every switch costs 0.5%.
//
// The yardstick is the same market held all the time but scaled down (the rest
// in bills) until it swings as much as the rule. A scaled-down holding has the
// same Sharpe ratio as the full one, so the score is simply the rule's Sharpe
// ratio minus the market's (dSR), country by country, averaged with each
// country weighted equally, in each half (1872-1922 and 1923-1974).
//
// A rule PASSES only if its score is at least 2.24 standard errors above zero
// in BOTH halves, for BOTH the main version (this year's data sets next year's
// holding) and the one-year-later version (last year's data sets next year's
// holding), and beats the 97.5th percentile of the same rule's shares slid
// against the returns by 3 years or more.
//
// Data: Jorda-Schularick-Taylor Macrohistory Database, release 6
// (data/cache/history-world-jst-JSTdatasetR6.xlsx), checked against its sha256
// in data/cache/history-world-manifest.json. No network is used. The file is
// read as a zip of XML with Node's zlib. Writes src/lib/century-trend-results.ts.
import { inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-01-century-trend-yearly";
const REGISTERED = "2026-12-01";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const FILE = "data/cache/history-world-jst-JSTdatasetR6.xlsx";
const MANIFEST = "data/cache/history-world-manifest.json";

const COUNTRIES = ["AUS", "BEL", "CHE", "DEU", "DNK", "ESP", "FIN", "FRA", "GBR", "ITA", "JPN", "NLD", "NOR", "PRT", "SWE"];
const REGIONS = [
  { id: "GBR", members: ["GBR"] },
  { id: "FRA BEL NLD CHE", members: ["FRA", "BEL", "NLD", "CHE"] },
  { id: "DEU", members: ["DEU"] },
  { id: "ITA ESP PRT", members: ["ITA", "ESP", "PRT"] },
  { id: "DNK FIN NOR SWE", members: ["DNK", "FIN", "NOR", "SWE"] },
  { id: "JPN", members: ["JPN"] },
  { id: "AUS", members: ["AUS"] },
];
const HALVES = [
  { id: "first", from: 1872, to: 1922 },
  { id: "second", from: 1923, to: 1974 },
];
const WHOLE = { id: "whole", from: 1872, to: 1974 };
const SEEN = { id: "seen", from: 1975, to: 2020 };
const FIRST_YEAR = 1870;
const COST = 0.005; // 0.5% of the amount moved, each time the share changes (deciding)
const COSTS_REPORTED = [0, 0.001, 0.0025, 0.005];
const T_BAR = 2.24;
const HELD_WIDELY_T = 2.0;
const HELD_WIDELY_SHARE = 0.7;
const N_EFF_FLOOR = 5;
const CPI_LIMIT = 0.4;
const BLOCK = 5;
const DRAWS = 10000;
const BOOT_SEED = 4102;
const PLACEBO_PATHS = 1000;
const PLACEBO_SEED = 4103;
const PLACEBO_MEAN_BLOCK = 5;
const PLACEBO_VOID_RATE = 0.07;
const MIN_OFFSET = 3;
const MIN_YEARS = 10; // a country enters a half's score only with at least this many scored years there
const DETECT = 2.8; // smallest detectable dSR = 2.8 x SE (caught 80% of the time at 2 SE)

const PROVENANCE = [
  "Inputs are the files pinned by sha256 in data/cache/history-*-manifest.json, gathered on 2026-12-01 before any result was computed.",
  "The Jorda-Schularick-Taylor file (CC BY-NC-SA 4.0, personal non-commercial use, cited) arrived through a redirect to its site's own file host (sfff5b3ac9317c4be.jimcontent.com), which is not on the allowed list; the research note asked for the owner's sign-off on that copy.",
  "The Goyal-Welch file is a third-party mirror that could not be checked against the author's original (it is not read by this test).",
];
const STATEMENTS = [
  "A once-a-year check misses falls that recover within the year, such as October 1987.",
  "This says nothing about the month-end check or the ten-month window the site shows.",
  "Returns are in each country's own currency, over its own bill rate.",
  "Data: Jorda, Schularick and Taylor (2017), 'Macrofinancial History and the New Business Cycle Facts', NBER Macroeconomics Annual 2016; Jorda, Knoll, Kuvshinov, Schularick and Taylor (2019), 'The Rate of Return on Everything, 1870-2015', Quarterly Journal of Economics. Macrohistory Database release 6, licence CC BY-NC-SA 4.0.",
  "The file came through the JST site's CDN redirect.",
  `Held widely is impossible when the effective number of independent countries (N_eff) is below ${N_EFF_FLOOR}; this was stated before any score.`,
];

// ---------- integrity ----------
const manifest = JSON.parse(readFileSync(ROOT + MANIFEST, "utf8"));
function findPinned(obj) {
  if (!obj || typeof obj !== "object") return null;
  if (typeof obj.file === "string" && obj.file.endsWith("history-world-jst-JSTdatasetR6.xlsx") && obj.sha256) return obj;
  for (const v of Object.values(obj)) {
    const hit = findPinned(v);
    if (hit) return hit;
  }
  return null;
}
const pinned = findPinned(manifest);
if (!pinned) throw new Error(`${FILE} is not listed in ${MANIFEST}. Stopping.`);
const buf = readFileSync(ROOT + FILE);
const sha = createHash("sha256").update(buf).digest("hex");
if (sha !== pinned.sha256) throw new Error(`sha256 mismatch for ${FILE}: file ${sha}, manifest ${pinned.sha256}. Stopping.`);
console.log(`Input ${FILE}: sha256 ${sha} matches ${MANIFEST}.`);

// ---------- xlsx reader (zip via the central directory, as in backtest-matched-risk.mjs) ----------
function unzipAll(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("not a zip file");
  const count = zip.readUInt16LE(end + 10);
  let off = zip.readUInt32LE(end + 16);
  const files = {};
  for (let k = 0; k < count; k++) {
    const method = zip.readUInt16LE(off + 10);
    const packed = zip.readUInt32LE(off + 20);
    const nameLen = zip.readUInt16LE(off + 28);
    const extraLen = zip.readUInt16LE(off + 30);
    const commentLen = zip.readUInt16LE(off + 32);
    const local = zip.readUInt32LE(off + 42);
    const name = zip.subarray(off + 46, off + 46 + nameLen).toString("utf8");
    const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(dataAt, dataAt + packed);
    files[name] = (method === 8 ? inflateRawSync(body) : body).toString("utf8");
    off += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}
const unescapeXml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
function readSheet(zip) {
  const files = unzipAll(zip);
  const shared = [...(files["xl/sharedStrings.xml"] ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unescapeXml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
  const wb = files["xl/workbook.xml"];
  const rels = files["xl/_rels/workbook.xml.rels"];
  const first = wb.match(/<sheet [^>]*r:id="([^"]+)"/);
  const target = rels.match(new RegExp(`Id="${first[1]}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${first[1]}"`))?.[1];
  const xml = files["xl/" + target.replace(/^\/?xl\//, "")];
  const col = (ref) => {
    let n = 0;
    for (const ch of ref) n = n * 26 + ch.charCodeAt(0) - 64;
    return n - 1;
  };
  const rows = [];
  for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const type = (c[2].match(/t="(\w+)"/) ?? [])[1];
      const v = (c[3] ?? "").match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const inline = (c[3] ?? "").match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1];
      row[col(c[1])] = type === "s" ? shared[Number(v)] : type === "inlineStr" ? unescapeXml(inline ?? "") : v != null ? unescapeXml(v) : "";
    }
    rows.push(Array.from(row, (x) => x ?? ""));
  }
  return rows;
}

const rows = readSheet(buf);
const header = rows[0];
const ci = (name) => {
  const j = header.indexOf(name);
  if (j < 0) throw new Error(`column ${name} is missing from the JST file. Stopping.`);
  return j;
};
const COL = Object.fromEntries(["year", "iso", "eq_tr", "bill_rate", "eq_dp", "eq_tr_interp", "eq_dp_interp", "cpi", "bond_tr"].map((n) => [n, ci(n)]));
const num = (s) => (s === undefined || s === "" || s === "NA" ? null : Number.isFinite(Number(s)) ? Number(s) : null);

// ---------- country-year records ----------
// rec[iso][year - FIRST_YEAR] = { ok, x, dp, dpValid, cpiChg, bondOk, xb, reasons }
const LAST_YEAR = 2020;
const NY = LAST_YEAR - FIRST_YEAR + 1;
function loadCountry(iso) {
  const raw = new Array(NY).fill(null);
  let rowsInFile = 0;
  for (const r of rows.slice(1)) {
    if (r[COL.iso] !== iso) continue;
    const y = Number(r[COL.year]);
    if (!(y >= FIRST_YEAR && y <= LAST_YEAR)) continue;
    rowsInFile++;
    raw[y - FIRST_YEAR] = {
      eq: num(r[COL.eq_tr]),
      bill: num(r[COL.bill_rate]),
      dp: num(r[COL.eq_dp]),
      eqI: num(r[COL.eq_tr_interp]) === 1,
      dpI: num(r[COL.eq_dp_interp]) === 1,
      cpi: num(r[COL.cpi]),
      bond: num(r[COL.bond_tr]),
    };
  }
  const out = raw.map((d, i) => {
    if (!d) return { ok: false, x: null, dp: null, dpValid: false, cpiChg: null, bondOk: false, xb: null, reasons: ["no row"] };
    const reasons = [];
    if (d.eq == null) reasons.push("eq_tr blank");
    if (d.bill == null) reasons.push("bill_rate blank");
    if (d.dp == null) reasons.push("eq_dp blank");
    if (d.eqI) reasons.push("eq_tr_interp = 1");
    if (d.dpI) reasons.push("eq_dp_interp = 1");
    const prev = i > 0 ? raw[i - 1] : null;
    const cpiChg = d.cpi != null && d.cpi > 0 && prev && prev.cpi != null && prev.cpi > 0 ? Math.log(d.cpi / prev.cpi) : null;
    const ok = reasons.length === 0;
    return {
      ok,
      x: ok ? (1 + d.eq) / (1 + d.bill) - 1 : null,
      dp: d.dp,
      dpValid: d.dp != null && !d.dpI,
      cpiChg,
      bondOk: d.bond != null && d.bill != null,
      xb: d.bond != null && d.bill != null ? (1 + d.bond) / (1 + d.bill) - 1 : null,
      reasons,
    };
  });
  return { iso, rowsInFile, rec: out };
}
const DATA = Object.fromEntries([...COUNTRIES, "USA"].map((iso) => [iso, loadCountry(iso)]));

// ---------- signals and the rule's returns ----------
function median(list) {
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
/** Share for the year after origin year o, or null if it cannot be read. */
function signal(rec, o, rule) {
  const i = o - FIRST_YEAR;
  if (i < 0 || i >= rec.length) return null;
  const d = rec[i];
  if (rule.id === "Y1") return d.ok ? (d.x > 0 ? 1 : 0) : null;
  if (rule.id === "B1") return d.bondOk ? (d.xb > 0 ? 1 : 0) : null;
  // Y2 and its reported variant: this year's dividend yield against the median of the window ending this year.
  if (!d.ok) return null;
  const vals = [];
  for (let k = Math.max(0, i - rule.window + 1); k <= i; k++) if (rec[k].dpValid) vals.push(rec[k].dp);
  if (vals.length < rule.minValid) return null;
  return d.dp >= median(vals) ? 1 : 0;
}
const assetOk = (d, rule) => (rule.asset === "bond" ? d.bondOk : d.ok);
const assetX = (d, rule) => (rule.asset === "bond" ? d.xb : d.x);

/**
 * For one country, the scored outcome years: map year -> { s, prev, x, origin }.
 * Scored if the outcome year is usable, the share is known, and the origin
 * year's CPI log change is not above 0.4 (unknown CPI change: not dropped).
 */
function panelFor(rec, rule, lag) {
  const shares = new Map();
  for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
    const s = signal(rec, y - lag, rule);
    if (s != null) shares.set(y, s);
  }
  const rowsOut = new Map();
  for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
    const d = rec[y - FIRST_YEAR];
    if (!assetOk(d, rule)) continue;
    if (!shares.has(y)) continue;
    const o = rec[y - lag - FIRST_YEAR];
    if (o && o.cpiChg != null && o.cpiChg > CPI_LIMIT) continue;
    rowsOut.set(y, { s: shares.get(y), prev: shares.has(y - 1) ? shares.get(y - 1) : null, x: assetX(d, rule) });
  }
  return { shares, rows: rowsOut };
}
const ruleReturn = (row, cost) => row.s * row.x - (row.prev == null ? 0 : cost * Math.abs(row.s - row.prev));

// ---------- statistics ----------
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const sdPop = (list) => {
  const m = mean(list);
  return Math.sqrt(mean(list.map((v) => (v - m) ** 2)));
};
const sdSample = (list) => {
  const m = mean(list);
  return Math.sqrt(list.reduce((a, v) => a + (v - m) ** 2, 0) / (list.length - 1));
};
const srOf = (list) => {
  const s = sdPop(list);
  const m = mean(list);
  return s > 1e-9 * Math.sqrt(mean(list.map((v) => v * v))) + 1e-15 ? m / s : 0;
};
/** Newey-West's usual lag for T observations: floor(4 (T/100)^(2/9)). */
const lagFor = (T) => Math.floor(4 * (T / 100) ** (2 / 9));

// hac() and sharpeTest() copied unchanged from scripts/backtest-lowvar.mjs.
/** Long-run covariance of the columns of `y` (already centred), Bartlett weights up to `L`, divided by T. */
function hac(y, L) {
  const T = y.length;
  const k = y[0].length;
  const S = Array.from({ length: k }, () => new Array(k).fill(0));
  for (let lag = 0; lag <= L; lag++) {
    const w = lag === 0 ? 1 : 1 - lag / (L + 1);
    for (let t = lag; t < T; t++) {
      for (let a = 0; a < k; a++) {
        for (let b = 0; b < k; b++) {
          const v = y[t][a] * y[t - lag][b];
          S[a][b] += w * v / T;
          if (lag > 0) S[b][a] += w * v / T;
        }
      }
    }
  }
  return S;
}

/** Sharpe ratio of a minus Sharpe ratio of b (both monthly excess returns), Ledoit-Wolf (2008) delta method with a Bartlett-kernel HAC. */
function sharpeTest(a, b, L) {
  const T = a.length;
  const m1 = mean(a);
  const m2 = mean(b);
  const g1 = mean(a.map((x) => x * x));
  const g2 = mean(b.map((x) => x * x));
  const v1 = g1 - m1 * m1;
  const v2 = g2 - m2 * m2;
  const sr1 = m1 / Math.sqrt(v1);
  const sr2 = m2 / Math.sqrt(v2);
  const grad = [g1 / v1 ** 1.5, -g2 / v2 ** 1.5, -m1 / (2 * v1 ** 1.5), m2 / (2 * v2 ** 1.5)];
  const Psi = hac(a.map((x, t) => [x - m1, b[t] - m2, x * x - g1, b[t] * b[t] - g2]), L);
  let v = 0;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) v += grad[i] * Psi[i][j] * grad[j];
  const se = Math.sqrt(v / T);
  const diff = sr1 - sr2;
  return { sharpe: sr1, marketSharpe: sr2, diff, se, t: diff / se, needed: 2 * se };
}

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickCache = new Map();
/** Circular block bootstrap picks over n calendar years in blocks of BLOCK, all countries together. */
function picksFor(n) {
  if (pickCache.has(n)) return pickCache.get(n);
  const random = seeded(BOOT_SEED);
  const picks = new Int32Array(DRAWS * n);
  for (let b = 0; b < DRAWS; b++) {
    let filled = 0;
    while (filled < n) {
      const start = Math.floor(random() * n);
      for (let k = 0; k < BLOCK && filled < n; k++) picks[b * n + filled++] = (start + k) % n;
    }
  }
  pickCache.set(n, picks);
  return picks;
}
function percentile(list, p) {
  const s = [...list].sort((a, b) => a - b);
  const h = (s.length - 1) * p;
  const lo = Math.floor(h);
  return s[lo] + (h - lo) * ((s[Math.min(lo + 1, s.length - 1)] ?? s[lo]) - s[lo]);
}
const normCdf = (z) => {
  // Abramowitz-Stegun 7.1.26 on erf
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
};

/**
 * Score one window. `panels` maps iso -> Map(year -> {s, prev, x}).
 * Returns the mean across countries of each country's dSR, with the bootstrap
 * and cluster-by-year standard errors, or the point score alone (fast).
 */
function scoreWindow(panels, win, cost, { withSe = true, isoList = null } = {}) {
  const years = [];
  for (let y = win.from; y <= win.to; y++) years.push(y);
  const n = years.length;
  const isos = (isoList ?? Object.keys(panels)).filter((iso) => {
    let c = 0;
    for (const y of years) if (panels[iso].has(y)) c++;
    return c >= MIN_YEARS;
  });
  const M = isos.length;
  if (M === 0) return null;
  // matrix [yearIdx][country]
  const R = new Float64Array(n * M).fill(NaN);
  const X = new Float64Array(n * M).fill(NaN);
  const perCountry = [];
  for (let c = 0; c < M; c++) {
    const p = panels[isos[c]];
    const r = [];
    const x = [];
    for (let i = 0; i < n; i++) {
      const row = p.get(years[i]);
      if (!row) continue;
      R[i * M + c] = ruleReturn(row, cost);
      X[i * M + c] = row.x;
      r.push(R[i * M + c]);
      x.push(row.x);
    }
    const sr = srOf(r);
    const sx = srOf(x);
    perCountry.push({ iso: isos[c], years: r.length, dSR: sr - sx, ruleSwing: sdPop(r), marketSwing: sdPop(x), r, x });
  }
  const point = mean(perCountry.map((p) => p.dSR));
  const meanSwing = mean(perCountry.map((p) => p.ruleSwing));
  const countryYears = perCountry.reduce((a, p) => a + p.years, 0);
  if (!withSe) return { dSR: point, countries: M, countryYears, calendarYears: n, meanSwing, perCountry };

  // (ii) cluster-by-year SE from each country's influence function of SR(rule) - SR(market).
  const phi = new Float64Array(n);
  for (let c = 0; c < M; c++) {
    const { r, x } = perCountry[c];
    const T = r.length;
    const mr = mean(r);
    const sr = sdPop(r);
    const mx = mean(x);
    const sx = sdPop(x);
    for (let i = 0; i < n; i++) {
      const rv = R[i * M + c];
      if (Number.isNaN(rv)) continue;
      const xv = X[i * M + c];
      const ifr = sr > 0 ? (rv - mr) / sr - (mr * ((rv - mr) ** 2 - sr * sr)) / (2 * sr ** 3) : 0;
      const ifx = sx > 0 ? (xv - mx) / sx - (mx * ((xv - mx) ** 2 - sx * sx)) / (2 * sx ** 3) : 0;
      phi[i] += (ifr - ifx) / (M * T);
    }
  }
  const phiMean = mean([...phi]);
  const seCluster = Math.sqrt((n / (n - 1)) * [...phi].reduce((a, v) => a + (v - phiMean) ** 2, 0));

  // (i) circular block bootstrap over calendar years, 5-year blocks, all countries together.
  const picks = picksFor(n);
  const draws = new Float64Array(DRAWS);
  const S = new Float64Array(M * 5);
  for (let b = 0; b < DRAWS; b++) {
    S.fill(0);
    const base = b * n;
    for (let k = 0; k < n; k++) {
      const off = picks[base + k] * M;
      for (let c = 0; c < M; c++) {
        const rv = R[off + c];
        if (rv !== rv) continue;
        const xv = X[off + c];
        const j = c * 5;
        S[j] += 1;
        S[j + 1] += rv;
        S[j + 2] += rv * rv;
        S[j + 3] += xv;
        S[j + 4] += xv * xv;
      }
    }
    let sum = 0;
    let cnt = 0;
    for (let c = 0; c < M; c++) {
      const j = c * 5;
      const N = S[j];
      if (N < 3) continue;
      const mr = S[j + 1] / N;
      const vr = S[j + 2] / N - mr * mr;
      const mx = S[j + 3] / N;
      const vx = S[j + 4] / N - mx * mx;
      // A country whose drawn years are all one and the same year has no swing to score (rounding
      // can leave a variance of 1e-17 instead of 0); it sits that draw out.
      if (!(vx > 1e-9 * Math.max(S[j + 4] / N, 1e-12))) continue;
      // A rule that sat in cash for every drawn year has a constant return; rounding can leave a
      // variance of 1e-17 instead of 0, which must count as no swing (Sharpe 0), not as a huge ratio.
      sum += (vr > 1e-9 * Math.max(S[j + 2] / N, 1e-12) ? mr / Math.sqrt(vr) : 0) - mx / Math.sqrt(vx);
      cnt++;
    }
    draws[b] = cnt ? sum / cnt : 0;
  }
  const seBoot = sdSample([...draws]);
  const se = Math.max(seBoot, seCluster);
  return { dSR: point, seBoot, seCluster, se, t: point / se, countries: M, countryYears, calendarYears: n, meanSwing, perCountry };
}

/** The same share series slid by `k` years, circular within the window, the same slide for every country. */
function rotatedPanels(fullPanels, win, k) {
  const n = win.to - win.from + 1;
  const out = {};
  for (const [iso, { shares, rows: scored }] of Object.entries(fullPanels)) {
    const m = new Map();
    for (let y = win.from; y <= win.to; y++) {
      const row = scored.get(y);
      if (!row) continue;
      const src = win.from + ((((y - win.from + k) % n) + n) % n);
      const srcPrev = win.from + ((((y - 1 - win.from + k) % n) + n) % n);
      if (!shares.has(src)) continue;
      m.set(y, { s: shares.get(src), prev: shares.has(srcPrev) ? shares.get(srcPrev) : null, x: row.x });
    }
    out[iso] = m;
  }
  return out;
}

// ---------- rules ----------
const RULES = [
  { id: "Y1", asset: "eq", name: "Hold next year only if this year's stock return beat the local bill rate" },
  { id: "Y2", asset: "eq", window: 20, minValid: 15, name: "Hold next year only if this year's dividend yield is at or above the median of the last 20 years' (at least 15 values)" },
];
const Y2_TEN = { id: "Y2-10", asset: "eq", window: 10, minValid: 8, name: "Y2 with a 10-year median (at least 8 values), reported only" };
const BONDS_Y1 = { id: "B1", asset: "bond", name: "Y1 on government bonds: hold bonds next year only if this year's bond return beat the bill rate, reported only" };
const VERSIONS = [
  { id: "lag1", lag: 1, label: "this year's data sets next year's share (main)" },
  { id: "lag2", lag: 2, label: "last year's data sets next year's share (co-deciding guard against year-average indices)" },
];

function buildPanels(rule, lag, isoList, dataset = DATA) {
  const full = {};
  for (const iso of isoList) full[iso] = panelFor(dataset[iso].rec, rule, lag);
  return full;
}
const rowsOnly = (full) => Object.fromEntries(Object.entries(full).map(([k, v]) => [k, v.rows]));

// ---------- synthetic check: driftless random walks, dSR must come out near zero ----------
function gauss(random) {
  let u = 0;
  while (u === 0) u = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}
function syntheticDataset(seed) {
  const random = seeded(seed);
  const ds = {};
  for (const iso of COUNTRIES) {
    let logDp = Math.log(0.05);
    const rec = [];
    for (let i = 0; i < NY; i++) {
      logDp += 0.15 * gauss(random);
      const x = 0.2 * gauss(random);
      rec.push({ ok: true, x, dp: Math.exp(logDp), dpValid: true, cpiChg: 0.02, bondOk: true, xb: 0.08 * gauss(random), reasons: [] });
    }
    ds[iso] = { iso, rowsInFile: NY, rec };
  }
  return ds;
}
const SYN_SETS = 40;
const synScores = {};
for (let s = 0; s < SYN_SETS; s++) {
  const ds = syntheticDataset(9000 + s);
  for (const rule of RULES) {
    for (const v of VERSIONS) {
      const panels = rowsOnly(buildPanels(rule, v.lag, COUNTRIES, ds));
      for (const h of HALVES) {
        const key = `${rule.id} ${v.id} ${h.id}`;
        (synScores[key] ??= []).push(scoreWindow(panels, h, 0, { withSe: false }).dSR);
      }
    }
  }
}
const synthetic = Object.entries(synScores).map(([key, list]) => ({ key, sets: list.length, meanDSR: mean(list), sdDSR: sdSample(list) }));
const synOk = synthetic.every((s) => Math.abs(s.meanDSR) < 0.03);
console.log(`\nSynthetic check (${SYN_SETS} driftless random-walk datasets, no cost): mean dSR per rule, version and half must be within 0.03 of zero.`);
for (const s of synthetic) console.log(`  ${s.key.padEnd(18)} mean ${s.meanDSR.toFixed(4)}  (spread across sets ${s.sdDSR.toFixed(3)})`);
if (!synOk) throw new Error("Synthetic check failed: dSR is not near zero on data with no timing information. Stopping before the real exam.");
console.log("  Synthetic check passed.");

// ---------- shape counts (printed before any score) ----------
const shapes = COUNTRIES.map((iso) => {
  const rec = DATA[iso].rec;
  const dropped = [];
  let usable = 0;
  for (let y = 1870; y <= 1974; y++) {
    const d = rec[y - FIRST_YEAR];
    if (d.ok) usable++;
    else dropped.push({ year: y, reason: d.reasons.join(", ") });
  }
  const cpiDropped = [];
  for (let y = 1872; y <= 1974; y++) {
    for (const lag of [1, 2]) {
      const o = rec[y - lag - FIRST_YEAR];
      if (rec[y - FIRST_YEAR].ok && o.cpiChg != null && o.cpiChg > CPI_LIMIT) cpiDropped.push({ year: y, lag, originYear: y - lag, cpiLogChange: o.cpiChg });
    }
  }
  return { iso, rowsInFile: DATA[iso].rowsInFile, usableYears1870to1974: usable, dropped, cpiDropped };
});
console.log("\nShape counts, 1870-1974 (before any score):");
for (const s of shapes) {
  console.log(`  ${s.iso}: ${s.rowsInFile} rows in file, ${s.usableYears1870to1974} usable years of 105, ${s.dropped.length} dropped, ${s.cpiDropped.length} outcome years dropped for origin CPI log change > ${CPI_LIMIT}`);
}
console.log("\nEvery dropped country-year, 1870-1974:");
for (const s of shapes) {
  const groups = new Map();
  for (const d of s.dropped) {
    if (!groups.has(d.reason)) groups.set(d.reason, []);
    groups.get(d.reason).push(d.year);
  }
  for (const [reason, ys] of groups) console.log(`  ${s.iso} [${reason}]: ${ys.join(" ")}`);
  for (const d of s.cpiDropped) console.log(`  ${s.iso} outcome ${d.year} (${d.lag === 1 ? "main" : "lag"} version): origin ${d.originYear} CPI log change ${d.cpiLogChange.toFixed(3)}`);
}

// ---------- compute everything (printed after the shape counts and detectable sizes) ----------
const t0 = Date.now();
function evaluate(rule, v, isoList = COUNTRIES, dataset = DATA) {
  const full = buildPanels(rule, v.lag, isoList, dataset);
  const panels = rowsOnly(full);
  return { full, panels };
}
const results = [];
for (const rule of RULES) {
  const versions = [];
  for (const v of VERSIONS) {
    const { full, panels } = evaluate(rule, v);
    const halves = HALVES.map((h) => ({ win: h, res: scoreWindow(panels, h, COST) }));
    const whole = scoreWindow(panels, WHOLE, COST);
    const byCost = COSTS_REPORTED.map((cost) => ({
      cost,
      halves: HALVES.map((h) => scoreWindow(panels, h, cost)),
      whole: scoreWindow(panels, WHOLE, cost),
    }));
    const rotation = HALVES.map((h) => {
      const n = h.to - h.from + 1;
      const scores = [];
      for (let k = MIN_OFFSET; k <= n - MIN_OFFSET; k++) scores.push(scoreWindow(rotatedPanels(full, h, k), h, COST, { withSe: false }).dSR);
      const p975 = percentile(scores, 0.975);
      const real = halves.find((x) => x.win.id === h.id).res.dSR;
      return { half: h.id, offsets: scores.length, minOffset: MIN_OFFSET, maxOffset: n - MIN_OFFSET, p975, real, above: real > p975 };
    });
    const regionDrops = REGIONS.map((reg) => ({
      region: reg.id,
      halves: HALVES.map((h) => {
        const r = scoreWindow(panels, h, COST, { isoList: COUNTRIES.filter((c) => !reg.members.includes(c)) });
        return { half: h.id, dSR: r.dSR, se: r.se, t: r.t };
      }),
    }));
    // time in cash, switches and cost, over the scored country-years of 1872-1974
    let years = 0, cash = 0, switches = 0, costPaid = 0;
    for (const p of Object.values(panels)) {
      for (const [y, row] of p) {
        if (y < WHOLE.from || y > WHOLE.to) continue;
        years++;
        if (row.s === 0) cash++;
        if (row.prev != null && row.prev !== row.s) {
          switches++;
          costPaid += COST;
        }
      }
    }
    versions.push({ v, full, panels, halves, whole, byCost, rotation, regionDrops, activity: { countryYears: years, timeInCash: cash / years, switchesPerYear: switches / years, costPaidPerYear: costPaid / years } });
  }
  results.push({ rule, versions });
}
console.log(`\n(computed in ${((Date.now() - t0) / 1000).toFixed(1)} s)`);

// N_eff from the average pairwise correlation of countries' yearly excess returns
function nEffFor(win) {
  const cors = [];
  for (let a = 0; a < COUNTRIES.length; a++) {
    for (let b = a + 1; b < COUNTRIES.length; b++) {
      const xa = [], xb = [];
      for (let y = win.from; y <= win.to; y++) {
        const da = DATA[COUNTRIES[a]].rec[y - FIRST_YEAR];
        const db = DATA[COUNTRIES[b]].rec[y - FIRST_YEAR];
        if (da.ok && db.ok) {
          xa.push(da.x);
          xb.push(db.x);
        }
      }
      if (xa.length < 10) continue;
      const ma = mean(xa), mb = mean(xb);
      let sab = 0, saa = 0, sbb = 0;
      for (let i = 0; i < xa.length; i++) {
        sab += (xa[i] - ma) * (xb[i] - mb);
        saa += (xa[i] - ma) ** 2;
        sbb += (xb[i] - mb) ** 2;
      }
      cors.push(sab / Math.sqrt(saa * sbb));
    }
  }
  const rho = mean(cors);
  const M = COUNTRIES.length;
  return { window: win.id, from: win.from, to: win.to, pairs: cors.length, rho, nEff: M / (1 + (M - 1) * rho) };
}
const nEff = [WHOLE, ...HALVES].map(nEffFor);
const nEffWhole = nEff[0].nEff;

// ---------- placebo: drift-removed stationary bootstrap over calendar years ----------
const P_FROM = 1870, P_TO = 1974;
const driftMean = Object.fromEntries(COUNTRIES.map((iso) => {
  const xs = [];
  for (let y = P_FROM; y <= P_TO; y++) {
    const d = DATA[iso].rec[y - FIRST_YEAR];
    if (d.ok) xs.push(d.x);
  }
  return [iso, mean(xs)];
}));
function placeboDataset(random) {
  const n = P_TO - P_FROM + 1;
  const src = [];
  let cur = Math.floor(random() * n);
  for (let i = 0; i < n; i++) {
    if (i > 0) cur = random() < 1 / PLACEBO_MEAN_BLOCK ? Math.floor(random() * n) : (cur + 1) % n;
    src.push(cur);
  }
  const ds = {};
  for (const iso of COUNTRIES) {
    const rec = new Array(NY);
    for (let i = 0; i < NY; i++) rec[i] = { ok: false, x: null, dp: null, dpValid: false, cpiChg: null, bondOk: false, xb: null, reasons: ["outside path"] };
    for (let i = 0; i < n; i++) {
      const d = DATA[iso].rec[P_FROM - FIRST_YEAR + src[i]];
      rec[P_FROM - FIRST_YEAR + i] = { ...d, x: d.ok ? d.x - driftMean[iso] : null };
    }
    ds[iso] = { iso, rowsInFile: n, rec };
  }
  return ds;
}
const tP = Date.now();
const placeboRandom = seeded(PLACEBO_SEED);
const placeboTally = {};
for (const rule of RULES) for (const v of VERSIONS) placeboTally[`${rule.id}|${v.id}`] = { first: 0, second: 0, either: 0, bothHalvesBar: 0, paths: 0, sumT1: 0, sumT2: 0 };
for (let p = 0; p < PLACEBO_PATHS; p++) {
  const ds = placeboDataset(placeboRandom);
  for (const rule of RULES) {
    for (const v of VERSIONS) {
      const panels = rowsOnly(buildPanels(rule, v.lag, COUNTRIES, ds));
      const ts = HALVES.map((h) => scoreWindow(panels, h, COST)?.t ?? 0);
      const tally = placeboTally[`${rule.id}|${v.id}`];
      tally.paths++;
      tally.sumT1 += ts[0];
      tally.sumT2 += ts[1];
      if (Math.abs(ts[0]) > 2) tally.first++;
      if (Math.abs(ts[1]) > 2) tally.second++;
      if (Math.abs(ts[0]) > 2 || Math.abs(ts[1]) > 2) tally.either++;
      if (ts[0] >= T_BAR && ts[1] >= T_BAR) tally.bothHalvesBar++;
    }
  }
  if ((p + 1) % 100 === 0) process.stderr.write(`  placebo ${p + 1}/${PLACEBO_PATHS} (${((Date.now() - tP) / 1000).toFixed(0)} s)\n`);
}
const placebo = Object.fromEntries(RULES.map((rule) => {
  const versions = VERSIONS.map((v) => {
    const t = placeboTally[`${rule.id}|${v.id}`];
    return { version: v.id, paths: t.paths, rateFirstHalf: t.first / t.paths, rateSecondHalf: t.second / t.paths, rateEitherHalf: t.either / t.paths, rateBothHalvesBar: t.bothHalvesBar / t.paths, meanTFirstHalf: t.sumT1 / t.paths, meanTSecondHalf: t.sumT2 / t.paths };
  });
  const voided = versions.some((x) => x.rateFirstHalf > PLACEBO_VOID_RATE || x.rateSecondHalf > PLACEBO_VOID_RATE);
  return [rule.id, { paths: PLACEBO_PATHS, seed: PLACEBO_SEED, meanBlock: PLACEBO_MEAN_BLOCK, voidRate: PLACEBO_VOID_RATE, versions, void: voided }];
}));

// ---------- reported only ----------
function reportedWindowSet(rule, isoList, windows, cost = COST) {
  return VERSIONS.map((v) => {
    const panels = rowsOnly(buildPanels(rule, v.lag, isoList));
    return { version: v.id, windows: windows.map((w) => compactWindow(w, scoreWindow(panels, w, cost))) };
  });
}
function compactWindow(w, r) {
  if (!r) return { window: w.id, from: w.from, to: w.to, countries: 0, countryYears: 0, calendarYears: w.to - w.from + 1, dSR: null, seBoot: null, seCluster: null, se: null, t: null, smallestDetectableDSR: null };
  return { window: w.id, from: w.from, to: w.to, countries: r.countries, countryYears: r.countryYears, calendarYears: r.calendarYears, dSR: r.dSR, seBoot: r.seBoot, seCluster: r.seCluster, se: r.se, t: r.t, smallestDetectableDSR: DETECT * r.se };
}
function usaFor(rule) {
  return VERSIONS.map((v) => {
    const p = panelFor(DATA.USA.rec, rule, v.lag).rows;
    const windows = [...HALVES, WHOLE].map((w) => {
      const r = [], x = [];
      for (let y = w.from; y <= w.to; y++) {
        const row = p.get(y);
        if (!row) continue;
        r.push(ruleReturn(row, COST));
        x.push(row.x);
      }
      const boot = scoreWindow({ USA: p }, w, COST);
      const hacRes = r.length > 5 ? sharpeTest(r, x, lagFor(r.length)) : null;
      return { window: w.id, from: w.from, to: w.to, years: r.length, dSR: boot ? boot.dSR : null, seBoot: boot ? boot.seBoot : null, seHac: hacRes ? hacRes.se : null, t: boot && hacRes ? boot.dSR / Math.max(boot.seBoot, hacRes.se) : null };
    });
    return { version: v.id, windows };
  });
}
const reportedOnly = {
  seen1975to2020: RULES.map((rule) => ({ rule: rule.id, label: "1975-2020, already seen", versions: reportedWindowSet(rule, COUNTRIES, [SEEN]) })),
  usa: RULES.map((rule) => ({ rule: rule.id, label: "JST USA (seen market), 1872-1974", versions: usaFor(rule) })),
  bondsY1: { rule: BONDS_Y1.id, label: BONDS_Y1.name, versions: reportedWindowSet(BONDS_Y1, COUNTRIES, [...HALVES, WHOLE]) },
  y2TenYear: { rule: Y2_TEN.id, label: Y2_TEN.name, versions: reportedWindowSet(Y2_TEN, COUNTRIES, [...HALVES, WHOLE]) },
};

// ---------- verdicts ----------
const halfOut = (h, r) => ({
  half: h.id,
  from: h.from,
  to: h.to,
  calendarYears: r.calendarYears,
  countries: r.countries,
  countryYears: r.countryYears,
  dSR: r.dSR,
  seBoot: r.seBoot,
  seCluster: r.seCluster,
  se: r.se,
  t: r.t,
  smallestDetectableDSR: DETECT * r.se,
  meanRuleSwingPctPerYear: 100 * r.meanSwing,
  gapPctPerYearAtMatchedSwing: 100 * r.dSR * r.meanSwing,
  smallestDetectablePctPerYear: 100 * DETECT * r.se * r.meanSwing,
});
const out = [];
for (const { rule, versions } of results) {
  const vOut = versions.map(({ v, halves, whole, byCost, rotation, regionDrops, activity }) => ({
    version: v.id,
    label: v.label,
    halves: halves.map(({ win, res }) => halfOut(win, res)),
    whole: halfOut(WHOLE, whole),
    byCost: byCost.map((c) => ({ cost: c.cost, deciding: c.cost === COST, halves: c.halves.map((r, i) => ({ half: HALVES[i].id, dSR: r.dSR, se: r.se, t: r.t })), whole: { dSR: c.whole.dSR, se: c.whole.se, t: c.whole.t } })),
    rotation,
    regionDrops,
    countriesPositive: halves.map(({ win, res }) => ({ half: win.id, positive: res.perCountry.filter((p) => p.dSR > 0).length, of: res.perCountry.length, share: res.perCountry.filter((p) => p.dSR > 0).length / res.perCountry.length })),
    activity,
    passesBar: halves.every(({ res }) => res.t >= T_BAR),
    aboveRotation: rotation.every((r) => r.above),
  }));
  const main = versions[0];
  const perCountry = COUNTRIES.map((iso) => {
    const halvesC = main.halves.map(({ win, res }) => {
      const pc = res.perCountry.find((p) => p.iso === iso);
      if (!pc) return { half: win.id, years: 0, dSR: null, seHac: null, included: false };
      const st = pc.years > 5 && pc.ruleSwing > 0 ? sharpeTest(pc.r, pc.x, lagFor(pc.years)) : null;
      return { half: win.id, years: pc.years, dSR: pc.dSR, seHac: st ? st.se : null, included: true };
    });
    const pcW = main.whole.perCountry.find((p) => p.iso === iso);
    const scored = [...main.panels[iso].keys()].filter((y) => y >= WHOLE.from && y <= WHOLE.to).length;
    return { iso, halves: halvesC, wholeDSR: pcW ? pcW.dSR : null, yearsUsed: scored, yearsDropped: WHOLE.to - WHOLE.from + 1 - scored };
  });
  const pl = placebo[rule.id];
  const pass = !pl.void && vOut.every((x) => x.passesBar && x.aboveRotation);
  const heldWidely =
    pass &&
    nEffWhole >= N_EFF_FLOOR &&
    vOut.every((x) => x.countriesPositive.every((c) => c.share >= HELD_WIDELY_SHARE)) &&
    vOut.every((x) => x.regionDrops.every((d) => d.halves.every((h) => h.t >= HELD_WIDELY_T)));
  const wholeMain = vOut[0].whole;
  const below = !pass && wholeMain.t <= -T_BAR;
  const worstHalf = vOut[0].halves.reduce((a, b) => (b.smallestDetectablePctPerYear > a.smallestDetectablePctPerYear ? b : a));
  let verdict;
  const plWorst = Math.max(...pl.versions.flatMap((x) => [x.rateFirstHalf, x.rateSecondHalf]));
  if (pl.void) verdict = `decided nothing: on made-up histories (blocks of real years reshuffled, with each market's average gain removed) the test reached |t| > 2 in up to ${(100 * plWorst).toFixed(1)}% of paths in a half, above the registered limit of ${(100 * PLACEBO_VOID_RATE).toFixed(0)}%, so by the registered check its result cannot be trusted either way`;
  else if (pass) verdict = heldWidely ? "PASS, held widely" : "PASS";
  else if (below) verdict = "BELOW: did worse than holding less stock, by 2.24 SE over 1872-1974";
  else verdict = `not shown to beat holding less: a gain smaller than ${worstHalf.smallestDetectableDSR.toFixed(2)} in Sharpe ratio (about ${worstHalf.smallestDetectablePctPerYear.toFixed(1)}% a year at the same swing) could not have been detected`;
  const pMax = Math.max(...vOut.flatMap((x) => x.halves.map((h) => 1 - normCdf(h.t))));
  const nPos = perCountry.filter((p) => p.wholeDSR != null && p.wholeDSR > 0).length;
  let siteLine;
  if (pl.void) {
    siteLine = `Tried: ${rule.id === "Y1" ? "holding a country's stocks only after a year that beat cash" : "holding stocks only when the dividend yield was at or above its 20-year middle value"}, on 15 countries 1872-1974. The test decided nothing: on made-up histories built from reshuffled blocks of real years, with the market's average gain removed, it reported an edge more often than the registered limit allows, so its result cannot be trusted either way. Register ${REGISTER_ID}.`;
  } else if (rule.id === "Y1") {
    siteLine = pass
      ? `A yearly cousin of this rule (hold a country's stocks only after a year that beat cash) did better than holding less stock in ${nPos} of 15 countries, 1872-1974${heldWidely ? ", and the result held widely" : ""}. It checks once a year, so it says nothing about the month-end check. Register ${REGISTER_ID}.`
      : `Tried: holding a country's stocks only after a year that beat cash, tested on 15 countries 1872-1974. ${below ? "It did worse than holding less stock" : "It could not be told apart from holding less stock"}; a gain smaller than ${worstHalf.smallestDetectablePctPerYear.toFixed(1)}% a year could not have been detected. Register ${REGISTER_ID}.`;
  } else {
    siteLine = pass
      ? `Across 15 countries, 1872-1974, holding only when the dividend yield was at or above its 20-year middle value beat holding less. This is a yearly reading and never a sell signal. Register ${REGISTER_ID}.`
      : `Tried: holding stocks only when the dividend yield was at or above its 20-year middle value. Across 15 countries, 1872-1974, valuation timing did not beat holding less${below ? " (it did worse)" : ""}; a gain smaller than ${worstHalf.smallestDetectablePctPerYear.toFixed(1)}% a year could not have been detected. Register ${REGISTER_ID}.`;
  }
  out.push({ id: rule.id, name: rule.name, verdict, pass, heldWidely, below, pOneSidedMax: pMax, holmP: null, versions: vOut, perCountry, placebo: pl, siteLine });
}
// Holm across the two rules, on each rule's both-halves-both-versions p (the largest one-sided p).
{
  const order = [...out].sort((a, b) => a.pOneSidedMax - b.pOneSidedMax);
  let running = 0;
  order.forEach((r, i) => {
    running = Math.max(running, Math.min(1, (order.length - i) * r.pOneSidedMax));
    r.holmP = running;
  });
}
const anyPass = out.some((r) => r.pass);

// ---------- print: detectable sizes first, then scores ----------
console.log("\nScored shape and smallest detectable dSR (2.8 x SE) per rule, version and half, at 0.5% cost (before any score):");
for (const r of out) {
  for (const v of r.versions) {
    for (const h of [...v.halves, v.whole]) {
      console.log(`  ${r.id} ${v.version.padEnd(4)} ${String(h.from)}-${h.to}: ${h.countries} countries, ${h.countryYears} country-years, ${h.calendarYears} calendar years; smallest detectable dSR ${h.smallestDetectableDSR.toFixed(3)} = ${h.smallestDetectablePctPerYear.toFixed(2)}% a year at matched swing`);
    }
    console.log(`  ${r.id} ${v.version.padEnd(4)} rotation offsets per half: ${v.rotation.map((x) => `${x.offsets} (${x.minOffset} to ${x.maxOffset})`).join(", ")}`);
  }
}
for (const n of nEff) console.log(`  N_eff ${n.from}-${n.to}: average pairwise correlation ${n.rho.toFixed(3)} over ${n.pairs} pairs, N_eff ${n.nEff.toFixed(2)}${n.window === "whole" ? (n.nEff < N_EFF_FLOOR ? "  (below 5: 'held widely' is impossible)" : "") : ""}`);
console.log(`  Bootstrap: ${DRAWS} draws, ${BLOCK}-year circular blocks, seed ${BOOT_SEED}. Placebo: ${PLACEBO_PATHS} paths, mean block ${PLACEBO_MEAN_BLOCK}, seed ${PLACEBO_SEED} (${((Date.now() - tP) / 1000).toFixed(0)} s).`);

console.log("\nPlacebo (drift removed; share of paths with |t| > 2):");
for (const r of out) for (const v of r.placebo.versions) console.log(`  ${r.id} ${v.version}: first half ${(100 * v.rateFirstHalf).toFixed(1)}%, second half ${(100 * v.rateSecondHalf).toFixed(1)}%, either ${(100 * v.rateEitherHalf).toFixed(1)}%, both halves >= 2.24 ${(100 * v.rateBothHalvesBar).toFixed(1)}%, mean t ${v.meanTFirstHalf.toFixed(2)} / ${v.meanTSecondHalf.toFixed(2)}${r.placebo.void ? "  VOID" : ""}`);

console.log("\nScores (rule Sharpe minus market Sharpe, yearly, mean across countries; cost 0.5%):");
for (const r of out) {
  console.log(`\n${r.id}: ${r.name}`);
  for (const v of r.versions) {
    for (const h of [...v.halves, v.whole]) {
      console.log(`  ${v.version} ${h.from}-${h.to}: dSR ${h.dSR >= 0 ? "+" : ""}${h.dSR.toFixed(3)}  SE ${h.se.toFixed(3)} (bootstrap ${h.seBoot.toFixed(3)}, by-year ${h.seCluster.toFixed(3)})  t ${h.t.toFixed(2)}  gap ${h.gapPctPerYearAtMatchedSwing >= 0 ? "+" : ""}${h.gapPctPerYearAtMatchedSwing.toFixed(2)}% a year at matched swing`);
    }
    for (const rot of v.rotation) console.log(`  ${v.version} rotation ${rot.half}: real ${rot.real.toFixed(3)} vs 97.5th percentile ${rot.p975.toFixed(3)} -> ${rot.above ? "above" : "not above"}`);
    console.log(`  ${v.version} by cost: ${v.byCost.map((c) => `${(100 * c.cost).toFixed(2)}%: t ${c.halves.map((h) => h.t.toFixed(2)).join(" / ")}`).join("; ")}`);
    console.log(`  ${v.version} countries with dSR > 0: ${v.countriesPositive.map((c) => `${c.positive}/${c.of}`).join(", ")}; time in cash ${(100 * v.activity.timeInCash).toFixed(0)}%, switches ${v.activity.switchesPerYear.toFixed(2)} per country-year, cost ${(100 * v.activity.costPaidPerYear).toFixed(2)}% a year`);
    console.log(`  ${v.version} dropping each region, t per half: ${v.regionDrops.map((d) => `{${d.region}} ${d.halves.map((h) => h.t.toFixed(2)).join("/")}`).join("; ")}`);
  }
  console.log("  per country (main version): " + r.perCountry.map((p) => `${p.iso} ${p.halves.map((h) => (h.dSR == null ? "n/a" : h.dSR.toFixed(2))).join("/")} (${p.yearsUsed} used, ${p.yearsDropped} dropped)`).join("; "));
  console.log(`  Holm-adjusted p (largest one-sided p over halves and versions): ${r.holmP.toFixed(4)}`);
  console.log(`  VERDICT: ${r.verdict}`);
  console.log(`  Site line: ${r.siteLine}`);
}
console.log("\nReported only (decides nothing):");
for (const s of reportedOnly.seen1975to2020) for (const v of s.versions) for (const w of v.windows) console.log(`  ${s.rule} ${v.version} 1975-2020 (seen): dSR ${w.dSR?.toFixed(3)} SE ${w.se?.toFixed(3)} t ${w.t?.toFixed(2)} (${w.countries} countries)`);
for (const s of reportedOnly.usa) for (const v of s.versions) for (const w of v.windows) console.log(`  ${s.rule} ${v.version} USA ${w.from}-${w.to}: dSR ${w.dSR?.toFixed(3)} t ${w.t?.toFixed(2)} (${w.years} years)`);
for (const s of [reportedOnly.bondsY1, reportedOnly.y2TenYear]) for (const v of s.versions) for (const w of v.windows) console.log(`  ${s.rule} ${v.version} ${w.from}-${w.to}: dSR ${w.dSR?.toFixed(3)} SE ${w.se?.toFixed(3)} t ${w.t?.toFixed(2)}`);
console.log("\nCautions:");
for (const p of PROVENANCE) console.log(`  - ${p}`);
for (const s of STATEMENTS) console.log(`  - ${s}`);
console.log(`\nAny rule passed: ${anyPass}`);

// ---------- results file ----------
const clean = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? Number(v.toPrecision(10)) : null;
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
  return v;
};
const results_ = clean({
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  input: { file: FILE, sha256: sha, manifest: MANIFEST, matched: true },
  settings: {
    cost: COST,
    costsReported: COSTS_REPORTED,
    tBar: T_BAR,
    heldWidelyT: HELD_WIDELY_T,
    heldWidelyShare: HELD_WIDELY_SHARE,
    nEffFloor: N_EFF_FLOOR,
    cpiLogChangeLimit: CPI_LIMIT,
    bootstrapDraws: DRAWS,
    bootstrapBlockYears: BLOCK,
    bootstrapSeed: BOOT_SEED,
    placeboPaths: PLACEBO_PATHS,
    placeboSeed: PLACEBO_SEED,
    placeboMeanBlock: PLACEBO_MEAN_BLOCK,
    placeboVoidRate: PLACEBO_VOID_RATE,
    rotationMinOffset: MIN_OFFSET,
    minYearsPerCountryHalf: MIN_YEARS,
    detectableMultiple: DETECT,
    halves: HALVES.map((h) => ({ id: h.id, from: h.from, to: h.to })),
    countries: COUNTRIES,
  },
  synthetic: { sets: SYN_SETS, passed: synOk, checks: synthetic },
  shapes: shapes.map((s) => ({ iso: s.iso, rowsInFile: s.rowsInFile, usableYears1870to1974: s.usableYears1870to1974, dropped: s.dropped, cpiDropped: s.cpiDropped })),
  nEff,
  heldWidelyPossible: nEffWhole >= N_EFF_FLOOR,
  rules: out.map((r) => ({ ...r, pOneSidedMax: r.pOneSidedMax, holmP: r.holmP })),
  reportedOnly,
  provenance: PROVENANCE,
  statements: STATEMENTS,
  pass: anyPass,
});

const TYPE = `export type CenturyHalf = { half: string; from: number; to: number; calendarYears: number; countries: number; countryYears: number; dSR: number | null; seBoot: number | null; seCluster: number | null; se: number | null; t: number | null; smallestDetectableDSR: number | null; meanRuleSwingPctPerYear: number | null; gapPctPerYearAtMatchedSwing: number | null; smallestDetectablePctPerYear: number | null };
export type CenturyCostHalf = { half: string; dSR: number | null; se: number | null; t: number | null };
export type CenturyVersion = {
  version: string;
  label: string;
  halves: CenturyHalf[];
  whole: CenturyHalf;
  byCost: { cost: number; deciding: boolean; halves: CenturyCostHalf[]; whole: { dSR: number | null; se: number | null; t: number | null } }[];
  rotation: { half: string; offsets: number; minOffset: number; maxOffset: number; p975: number | null; real: number | null; above: boolean }[];
  regionDrops: { region: string; halves: CenturyCostHalf[] }[];
  countriesPositive: { half: string; positive: number; of: number; share: number | null }[];
  activity: { countryYears: number; timeInCash: number | null; switchesPerYear: number | null; costPaidPerYear: number | null };
  passesBar: boolean;
  aboveRotation: boolean;
};
export type CenturyPlacebo = { paths: number; seed: number; meanBlock: number; voidRate: number; versions: { version: string; paths: number; rateFirstHalf: number | null; rateSecondHalf: number | null; rateEitherHalf: number | null; rateBothHalvesBar: number | null; meanTFirstHalf: number | null; meanTSecondHalf: number | null }[]; void: boolean };
export type CenturyRule = {
  id: string;
  name: string;
  verdict: string;
  pass: boolean;
  heldWidely: boolean;
  below: boolean;
  pOneSidedMax: number | null;
  holmP: number | null;
  versions: CenturyVersion[];
  perCountry: { iso: string; halves: { half: string; years: number; dSR: number | null; seHac: number | null; included: boolean }[]; wholeDSR: number | null; yearsUsed: number; yearsDropped: number }[];
  placebo: CenturyPlacebo;
  siteLine: string;
};
export type CenturyWindow = { window: string; from: number; to: number; countries: number; countryYears: number; calendarYears: number; dSR: number | null; seBoot: number | null; seCluster: number | null; se: number | null; t: number | null; smallestDetectableDSR: number | null };
export type CenturyReported = { rule: string; label: string; versions: { version: string; windows: CenturyWindow[] }[] };
export type CenturyUsa = { rule: string; label: string; versions: { version: string; windows: { window: string; from: number; to: number; years: number; dSR: number | null; seBoot: number | null; seHac: number | null; t: number | null }[] }[] };
export type CenturyTrendResults = {
  generatedAt: string;
  registerId: string;
  registered: string;
  input: { file: string; sha256: string; manifest: string; matched: boolean };
  settings: { cost: number; costsReported: number[]; tBar: number; heldWidelyT: number; heldWidelyShare: number; nEffFloor: number; cpiLogChangeLimit: number; bootstrapDraws: number; bootstrapBlockYears: number; bootstrapSeed: number; placeboPaths: number; placeboSeed: number; placeboMeanBlock: number; placeboVoidRate: number; rotationMinOffset: number; minYearsPerCountryHalf: number; detectableMultiple: number; halves: { id: string; from: number; to: number }[]; countries: string[] };
  synthetic: { sets: number; passed: boolean; checks: { key: string; sets: number; meanDSR: number | null; sdDSR: number | null }[] };
  shapes: { iso: string; rowsInFile: number; usableYears1870to1974: number; dropped: { year: number; reason: string }[]; cpiDropped: { year: number; lag: number; originYear: number; cpiLogChange: number | null }[] }[];
  nEff: { window: string; from: number; to: number; pairs: number; rho: number | null; nEff: number | null }[];
  heldWidelyPossible: boolean;
  rules: CenturyRule[];
  reportedOnly: { seen1975to2020: CenturyReported[]; usa: CenturyUsa[]; bondsY1: CenturyReported; y2TenYear: CenturyReported };
  provenance: string[];
  statements: string[];
  pass: boolean;
};`;
const body = `// Generated by \`node scripts/backtest-century-trend.mjs\`. Do not edit by hand.
// Register id ${REGISTER_ID} (research/register.json).
${TYPE}

export const centuryTrend: CenturyTrendResults = ${JSON.stringify(results_, null, 1)};
`;
const target = ROOT + "src/lib/century-trend-results.ts";
writeFileSync(target, body);
console.log(`\nWrote ${target}`);
