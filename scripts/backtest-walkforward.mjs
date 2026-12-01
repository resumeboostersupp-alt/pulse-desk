// Can choosing each year among 34 simple buy/sell rules, by their record on
// US stocks alone, beat holding commodities or long Treasuries at the same swing?
//
//   node scripts/backtest-walkforward.mjs                 (select, then exam)
//   node scripts/backtest-walkforward.mjs --stage select  (picks only, no exam return is read)
//
// Register id: 2026-12-01-walkforward-family (research/register.json),
// written down and committed before any of this was computed. Shared rules and
// build plan: research/long-history-2026-12-01.md (entry 3).
//
// What it does, in plain words:
// - 34 fixed one-sentence rules (R00-R33) each say, at every month end, what
//   share of the money to hold in an asset next month (the rest earns T-bills).
// - Each January from 1938 to 1999 the three rules with the best record on US
//   stocks (Kenneth French's US market, 1927-07 to the previous December, after
//   a 0.1% cost on every change in share) are picked. Nothing about
//   commodities or Treasuries is used to pick them.
// - That year, the commodity basket (E2) and long Treasuries (E3) are held at
//   the average of the three picked rules' shares, each rule read on the
//   asset's own price history.
// - The score is dSR: the Sharpe ratio (return over T-bills per unit of swing,
//   yearly) of that chained strategy minus the Sharpe ratio of holding the asset
//   all the time. Holding less of an asset does not change its Sharpe ratio, so
//   dSR is exactly "did better than holding a smaller amount at the same swing".
// - PASS for a class needs dSR at least 2.24 standard errors above zero in BOTH
//   halves, and the checks (averaging check and placebo) clear.
//
// Inputs (no network; each is checked against its manifest first):
//   data/cache/history-us-french-F-F_Research_Data_Factors.zip       (US market + T-bill rate RF)
//   data/cache/history-world-aqr-Commodities-for-the-Long-Run-Index-Level-Data-Monthly.xlsx (E2)
//   data/cache/history-pred-goyal-welch-2024-monthly.csv              (E3, column ltr)
// Output: src/lib/walkforward-results.ts. Nothing else is written.
import { inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-01-walkforward-family";
const REGISTERED = "2026-12-01";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CACHE = `${ROOT}data/cache/`;
const OUT = `${ROOT}src/lib/walkforward-results.ts`;
const STAGE = (() => {
  const i = process.argv.indexOf("--stage");
  return i >= 0 ? process.argv[i + 1] : "all";
})();
if (!["select", "exam", "all"].includes(STAGE)) throw new Error(`Unknown --stage ${STAGE}; use select or exam.`);

const COST = 0.001; // 0.1% of the change in share, every month
const COST_HIGH = 0.0025; // the result at 0.25% is always printed beside it
const BAR = 2.24; // shared-exam bar for E2 and E3 (two looks at the same data)
const BLOCK = 12; // circular block bootstrap, months per block
const DRAWS = 10000; // bootstrap draws for the standard error
const PLACEBO_PATHS = 1000;
const PLACEBO_SEED = 777;
const PLACEBO_BLOCK = 12; // mean block of the stationary bootstrap
const PLACEBO_DRAWS = DRAWS; // the full SE rule inside every placebo path
const DIAG_DRAWS = 2000; // SPA / Reality Check draws (US pool, diagnostics only)
const DIAG_SEED = 20261201 + 4;
const SEED_BASE = 20261201;

// Months are indexed from 1926-07 (index 0).
const START_Y = 1926;
const START_M = 7;
const idxOf = (y, m) => (y - START_Y) * 12 + (m - START_M);
const labelOf = (i) => {
  const t = START_M - 1 + i;
  const y = START_Y + Math.floor(t / 12);
  const m = (t % 12) + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
};
const yearOf = (i) => START_Y + Math.floor((START_M - 1 + i) / 12);
const LAST = idxOf(1999, 12); // nothing after 1999-12 is read for E2 or E3
const N = LAST + 1;
const SELECT_FROM = idxOf(1927, 7);

const CLASSES = [
  {
    id: "E2",
    num: 2,
    label: "Equal-weight commodity futures basket (AQR), 1938-01 to 1999-12",
    from: idxOf(1938, 1),
    to: idxOf(1999, 12),
    excluded: { from: idxOf(1942, 1), to: idxOf(1946, 12), why: "wartime price controls" },
    halves: [
      { label: "1938-01 to 1968-12", from: idxOf(1938, 1), to: idxOf(1968, 12) },
      { label: "1969-01 to 1999-12", from: idxOf(1969, 1), to: idxOf(1999, 12) },
    ],
  },
  {
    id: "E3",
    num: 3,
    label: "Long US Treasuries (Goyal-Welch ltr), 1951-04 to 1999-12",
    from: idxOf(1951, 4),
    to: idxOf(1999, 12),
    excluded: null,
    halves: [
      { label: "1951-04 to 1975-07", from: idxOf(1951, 4), to: idxOf(1975, 7) },
      { label: "1975-08 to 1999-12", from: idxOf(1975, 8), to: idxOf(1999, 12) },
    ],
  },
];

const log = (...a) => console.log(...a);
const f = (x, d = 3) => (x == null || !Number.isFinite(x) ? "n/a" : x.toFixed(d));

// ======================================================================
// Integrity: every input against its manifest
// ======================================================================
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const usManifest = JSON.parse(readFileSync(`${CACHE}history-us-manifest.json`, "utf8"));
const worldManifest = JSON.parse(readFileSync(`${CACHE}history-world-manifest.json`, "utf8"));
const predManifest = JSON.parse(readFileSync(`${CACHE}history-pred-manifest.json`, "utf8"));

function findWorld(name) {
  const walk = (o) => {
    if (o && typeof o === "object") {
      if (typeof o.file === "string" && o.file.endsWith(name) && o.sha256) return o;
      for (const v of Object.values(o)) {
        const r = walk(v);
        if (r) return r;
      }
    }
    return null;
  };
  return walk(worldManifest);
}
function findPred(name) {
  for (const s of predManifest.series ?? []) if (s.files && s.files[name]) return s.files[name];
  return null;
}

const integrity = [];
function loadInput(name, pin) {
  const path = `${CACHE}${name}`;
  if (!existsSync(path)) throw new Error(`STOP: input missing: ${name}`);
  const buf = readFileSync(path);
  const got = sha256(buf);
  if (pin.sha256) {
    if (got !== pin.sha256) throw new Error(`STOP: sha256 mismatch for ${name}: manifest ${pin.sha256}, file ${got}`);
  } else if (pin.bytes != null) {
    if (buf.length !== pin.bytes) throw new Error(`STOP: byte count mismatch for ${name}: manifest ${pin.bytes}, file ${buf.length}`);
  } else throw new Error(`STOP: ${name} has no pin in its manifest`);
  integrity.push({
    file: name,
    manifest: pin.manifest,
    pinnedBy: pin.sha256 ? "sha256" : "bytes",
    pinned: pin.sha256 ?? String(pin.bytes),
    sha256: got,
    bytes: buf.length,
    ok: true,
  });
  return buf;
}

const FF_NAME = "history-us-french-F-F_Research_Data_Factors.zip";
const AQR_NAME = "history-world-aqr-Commodities-for-the-Long-Run-Index-Level-Data-Monthly.xlsx";
const GW_NAME = "history-pred-goyal-welch-2024-monthly.csv";

const ffPin = usManifest.files.find((x) => x.path.endsWith(`/${FF_NAME}`));
if (!ffPin) throw new Error(`STOP: ${FF_NAME} is not in history-us-manifest.json`);
const aqrPin = findWorld(AQR_NAME);
if (!aqrPin) throw new Error(`STOP: ${AQR_NAME} is not in history-world-manifest.json`);
const gwPin = findPred(GW_NAME);
if (!gwPin) throw new Error(`STOP: ${GW_NAME} is not in history-pred-manifest.json`);

const ffBuf = loadInput(FF_NAME, { sha256: ffPin.sha256 ?? null, bytes: ffPin.bytes, manifest: "history-us-manifest.json" });
const aqrBuf = loadInput(AQR_NAME, { sha256: aqrPin.sha256, manifest: "history-world-manifest.json" });
const gwBuf = loadInput(GW_NAME, { sha256: gwPin.sha256, manifest: "history-pred-manifest.json" });

log("=== Inputs checked against their manifests ===");
for (const r of integrity) log(`  ${r.file}: pinned by ${r.pinnedBy} (${r.manifest}) OK; sha256 ${r.sha256}`);
if (integrity.some((r) => r.pinnedBy !== "sha256"))
  log("  CAUTION: history-us-manifest.json carries no sha256 for the French factors zip, only its byte count, which matches. Its sha256 is printed above for the record.");

// ======================================================================
// Readers (zip reader copied from backtest-matched-risk.mjs, extended to every entry)
// ======================================================================
function unzipAll(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("not a zip file");
  const count = zip.readUInt16LE(end + 10);
  let central = zip.readUInt32LE(end + 16);
  const out = {};
  for (let k = 0; k < count; k++) {
    const method = zip.readUInt16LE(central + 10);
    const packed = zip.readUInt32LE(central + 20);
    const nameLen = zip.readUInt16LE(central + 28);
    const extraLen = zip.readUInt16LE(central + 30);
    const commentLen = zip.readUInt16LE(central + 32);
    const local = zip.readUInt32LE(central + 42);
    const name = zip.subarray(central + 46, central + 46 + nameLen).toString("utf8");
    const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(dataAt, dataAt + packed);
    out[name] = method === 8 ? inflateRawSync(body) : body;
    central += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// French monthly factors: [yyyymm, Mkt-RF, RF] in percent.
const ff = (() => {
  const files = unzipAll(ffBuf);
  const names = Object.keys(files);
  if (names.length !== 1) throw new Error(`French zip holds ${names.length} files`);
  const lines = files[names[0]].toString("latin1").split(/\r?\n/);
  const head = lines.findIndex((l) => /Mkt-RF/.test(l));
  const cols = lines[head].split(",").map((c) => c.trim());
  const iM = cols.indexOf("Mkt-RF");
  const iR = cols.indexOf("RF");
  const map = new Map();
  for (let i = head + 1; i < lines.length; i++) {
    const c = lines[i].split(",").map((x) => x.trim());
    if (!/^\d{6}$/.test(c[0])) break;
    const m = Number(c[iM]);
    const r = Number(c[iR]);
    if (!Number.isFinite(m) || !Number.isFinite(r) || m <= -99 || r <= -99) continue;
    map.set(`${c[0].slice(0, 4)}-${c[0].slice(4)}`, { mktrf: m / 100, rf: r / 100 });
  }
  return { map, note: (lines[0].trim() || lines[1].trim()) };
})();

// AQR xlsx: sheet "Commodities for the Long Run", column "Excess return of equal-weight commodities portfolio".
const aqr = (() => {
  const files = unzipAll(aqrBuf);
  const txt = (n) => files[n].toString("utf8");
  const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const shared = [...txt("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unesc([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
  const wb = txt("xl/workbook.xml");
  const rels = txt("xl/_rels/workbook.xml.rels");
  const sheet = [...wb.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)].find((m) => m[1] === "Commodities for the Long Run");
  if (!sheet) throw new Error("AQR sheet not found");
  const target = rels.match(new RegExp(`Id="${sheet[2]}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${sheet[2]}"`))?.[1];
  const xml = txt("xl/" + target.replace(/^\/?xl\//, ""));
  const colIdx = (ref) => {
    let n = 0;
    for (const ch of ref) n = n * 26 + ch.charCodeAt(0) - 64;
    return n - 1;
  };
  const rows = [];
  for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const t = (c[2].match(/t="(\w+)"/) ?? [])[1];
      const v = (c[3] ?? "").match(/<v>([\s\S]*?)<\/v>/)?.[1];
      row[colIdx(c[1])] = t === "s" ? { s: shared[Number(v)] } : v != null ? { n: Number(v) } : null;
    }
    rows.push(row);
  }
  const hi = rows.findIndex((r) => r.some((c) => c?.s === "Excess return of equal-weight commodities portfolio"));
  if (hi < 0) throw new Error("AQR column not found");
  const col = rows[hi].findIndex((c) => c?.s === "Excess return of equal-weight commodities portfolio");
  const toMonth = (cell) => {
    if (!cell) return null;
    if (cell.n != null) {
      const d = new Date(Date.UTC(1899, 11, 30) + cell.n * 86400000);
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    }
    const m = cell.s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return `${m[3]}-${m[1].padStart(2, "0")}`;
    const m2 = cell.s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m2) return `${m2[1]}-${m2[2]}`;
    return null;
  };
  const map = new Map();
  let unreadable = 0;
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i];
    const mo = toMonth(r?.[0]);
    const v = r?.[col]?.n;
    if (mo == null || v == null || !Number.isFinite(v)) {
      if (r && r.some((c) => c)) unreadable++;
      continue;
    }
    map.set(mo, v);
  }
  return { map, unreadable, header: rows[hi][col].s };
})();

// Goyal-Welch monthly: ltr (long-term government bond total return).
const gw = (() => {
  const lines = gwBuf.toString("utf8").split(/\r?\n/).filter(Boolean);
  const cols = lines[0].split(",");
  const iL = cols.indexOf("ltr");
  if (iL < 0) throw new Error("GW column ltr not found");
  const map = new Map();
  for (const l of lines.slice(1)) {
    const c = l.split(",");
    const v = Number(c[iL]);
    if (c[iL] === "NaN" || !Number.isFinite(v)) continue;
    map.set(`${c[0].slice(0, 4)}-${c[0].slice(4, 6)}`, v);
  }
  return { map };
})();

// Build the three series 1926-07 to 1999-12; stop on any gap.
function series(get, name) {
  const ret = new Float64Array(N);
  const rf = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const key = labelOf(i);
    const fr = ff.map.get(key);
    const r = get(key, fr);
    if (!fr || r == null || !Number.isFinite(r)) throw new Error(`STOP: ${name} has no value for ${key}`);
    ret[i] = r;
    rf[i] = fr.rf;
  }
  return { name, ret, rf };
}
const US = series((k, fr) => (fr ? fr.mktrf + fr.rf : null), "US market (French Mkt-RF + RF)");
const E2s = series((k, fr) => (fr && aqr.map.has(k) ? aqr.map.get(k) + fr.rf : null), "Commodity basket (AQR excess + French RF)");
const E3s = series((k) => gw.map.get(k) ?? null, "Long Treasuries (GW ltr)");
const ASSET = { E2: E2s, E3: E3s };

// ======================================================================
// Statistics: mean, lagFor, hac, sharpeTest copied unchanged from scripts/backtest-lowvar.mjs
// ======================================================================
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
/** Newey-West's usual lag for T months: floor(4 (T/100)^(2/9)). */
const lagFor = (T) => Math.floor(4 * (T / 100) ** (2 / 9));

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

// Seeded random numbers (mulberry32).
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SQ12 = Math.sqrt(12);
/** Monthly Sharpe difference with population variance, as in sharpeTest. */
function srDiff(a, b) {
  const T = a.length;
  let sa = 0, saa = 0, sb = 0, sbb = 0;
  for (let t = 0; t < T; t++) {
    sa += a[t]; saa += a[t] * a[t]; sb += b[t]; sbb += b[t] * b[t];
  }
  const ma = sa / T, mb = sb / T;
  return ma / Math.sqrt(saa / T - ma * ma) - mb / Math.sqrt(sbb / T - mb * mb);
}
/** Circular block bootstrap (12-month blocks) SE of the monthly Sharpe difference. */
function bootSE(a, b, draws, rand) {
  const T = a.length;
  const vals = new Float64Array(draws);
  for (let d = 0; d < draws; d++) {
    let sa = 0, saa = 0, sb = 0, sbb = 0, n = 0;
    while (n < T) {
      const s = Math.floor(rand() * T);
      for (let j = 0; j < BLOCK && n < T; j++, n++) {
        const k = (s + j) % T;
        const x = a[k], y = b[k];
        sa += x; saa += x * x; sb += y; sbb += y * y;
      }
    }
    const ma = sa / T, mb = sb / T;
    vals[d] = ma / Math.sqrt(saa / T - ma * ma) - mb / Math.sqrt(sbb / T - mb * mb);
  }
  let m = 0;
  for (const v of vals) m += v;
  m /= draws;
  let s = 0;
  for (const v of vals) s += (v - m) ** 2;
  return Math.sqrt(s / (draws - 1));
}
/** The shared standard error: the larger of Ledoit-Wolf HAC and the block bootstrap. Returns yearly figures. */
function scorePair(a, b, draws, rand) {
  const L = lagFor(a.length);
  const lw = sharpeTest(a, b, L);
  const bs = bootSE(a, b, draws, rand);
  const se = Math.max(lw.se, bs);
  return { dSR: lw.diff * SQ12, srStrategy: lw.sharpe * SQ12, srHold: lw.marketSharpe * SQ12, seHac: lw.se * SQ12, seBoot: bs * SQ12, se: se * SQ12, t: lw.diff / se, lag: L };
}
const sdPop = (a) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
};
function lag1(a) {
  const m = mean(a);
  let num = 0, den = 0;
  for (let t = 0; t < a.length; t++) {
    den += (a[t] - m) ** 2;
    if (t > 0) num += (a[t] - m) * (a[t - 1] - m);
  }
  return num / den;
}

// ======================================================================
// The 34 rules. share[i] = share held in month i, decided at the end of month i-1.
// null until the rule has enough history.
// ======================================================================
const RULES = [
  { id: "R00", text: "Always hold." },
  ...[3, 4, 5, 6, 8, 10, 12].map((n, k) => ({ id: `R0${k + 1}`, text: `Hold while the month-end level is above the average of the last ${n} month-end levels (current one included)${n === 10 ? " (the site's ten-month rule)" : ""}.` })),
  ...[1, 3, 6, 9, 12].map((k, j) => ({ id: `R${String(8 + j).padStart(2, "0")}`, text: `Hold while the last ${k} month${k > 1 ? "s'" : "'s"} return beat T-bills over the same months.` })),
  ...[[2, 10], [3, 10], [3, 12], [6, 12]].map(([s, l], j) => ({ id: `R${13 + j}`, text: `Hold while the ${s}-month average level is above the ${l}-month average level.` })),
  ...[1, 2, 3, 5].map((b, j) => ({ id: `R${17 + j}`, text: `Ten-month line with a ${b}% band: get in above the line by ${b}%, get out below it by ${b}%, otherwise keep the last state.` })),
  ...[10, 15, 20].map((d, j) => ({ id: `R${21 + j}`, text: `Ten-month rule, plus get out after a ${d}% fall (month-end levels) from the high since getting in; get back in at the next month end the ten-month rule reads in.` })),
  ...[6, 12].map((n, j) => ({ id: `R${24 + j}`, text: `Hold a share min(1, target / swing), swing = the last ${n} months' standard deviation of monthly excess return, target = the median of every such swing since 1926-07.` })),
  { id: "R26", text: "The ten-month rule's reading (1 or 0) times the 6-month volatility share (R24)." },
  { id: "R27", text: "The ten-month rule's reading (1 or 0) times the 12-month volatility share (R25)." },
  { id: "R28", text: "Hold only while BOTH the ten-month rule and the 12-month T-bill test (R12) read in." },
  { id: "R29", text: "Hold while EITHER the ten-month rule or the 12-month T-bill test (R12) reads in." },
  { id: "R30", text: "Hold the share of the seven moving-average rules (R01-R07) that read in." },
  { id: "R31", text: "Hold the share of the five T-bill-test rules (R08-R12) that read in." },
  { id: "R32", text: "The ten-month rule, changing its reading only after two month ends in a row agree." },
  { id: "R33", text: "The 12-month T-bill test (R12), changing its reading only after two month ends in a row agree." },
];
if (RULES.length !== 34) throw new Error(`rule family has ${RULES.length} rules`);

class SortedList {
  constructor() { this.a = []; }
  add(x) {
    let lo = 0, hi = this.a.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.a[m] < x) lo = m + 1; else hi = m; }
    this.a.splice(lo, 0, x);
  }
  median() { const n = this.a.length, k = n >> 1; return n % 2 ? this.a[k] : (this.a[k - 1] + this.a[k]) / 2; }
}

/** All 34 share series for one asset, from its total returns and RF. Optionally on the excess index. */
function ruleShares(ret, rf, { excessLevel = false } = {}) {
  const T = ret.length;
  const lev = new Float64Array(T);
  let l = 1;
  for (let i = 0; i < T; i++) lev[i] = l *= excessLevel ? (1 + ret[i]) / (1 + rf[i]) : 1 + ret[i];
  const x = new Float64Array(T);
  for (let i = 0; i < T; i++) x[i] = ret[i] - rf[i];
  // prefix sums of level and log growth of asset and cash
  const cs = new Float64Array(T + 1);
  const lg = new Float64Array(T + 1);
  const lc = new Float64Array(T + 1);
  for (let i = 0; i < T; i++) { cs[i + 1] = cs[i] + lev[i]; lg[i + 1] = lg[i] + Math.log1p(ret[i]); lc[i + 1] = lc[i] + Math.log1p(rf[i]); }
  const sma = (i, n) => (i >= n - 1 ? (cs[i + 1] - cs[i + 1 - n]) / n : null);
  const S = RULES.map(() => new Array(T).fill(null));
  const set = (k, i, v) => { if (i + 1 < T) S[k][i + 1] = v; };
  const sig = { r06: new Array(T).fill(null), r12: new Array(T).fill(null) };
  // signal at the end of month i (i = index of the month just ended)
  const smaN = [3, 4, 5, 6, 8, 10, 12];
  const tsK = [1, 3, 6, 9, 12];
  const cross = [[2, 10], [3, 10], [3, 12], [6, 12]];
  const bands = [0.01, 0.02, 0.03, 0.05];
  const dds = [0.1, 0.15, 0.2];
  const bandState = bands.map(() => null);
  const ddState = dds.map(() => ({ inn: null, peak: 0 }));
  const vols = [6, 12].map((n) => ({ n, sorted: new SortedList() }));
  const volVal = [new Array(T).fill(null), new Array(T).fill(null)];
  let conf06 = null, conf12 = null, prev06 = null, prev12 = null;
  for (let i = 0; i < T; i++) {
    set(0, i, 1);
    const smaIn = smaN.map((n) => { const a = sma(i, n); return a == null ? null : lev[i] > a ? 1 : 0; });
    smaIn.forEach((v, k) => set(1 + k, i, v));
    const tsIn = tsK.map((k) => (i >= k - 1 ? (lg[i + 1] - lg[i + 1 - k] > lc[i + 1] - lc[i + 1 - k] ? 1 : 0) : null));
    tsIn.forEach((v, k) => set(8 + k, i, v));
    cross.forEach(([s, lo], k) => { const a = sma(i, s), b = sma(i, lo); set(13 + k, i, a == null || b == null ? null : a > b ? 1 : 0); });
    const r06 = smaIn[5];
    const r12 = tsIn[4];
    const line = sma(i, 10);
    bands.forEach((b, k) => {
      if (line == null) return;
      if (bandState[k] == null) bandState[k] = r06;
      else if (lev[i] > line * (1 + b)) bandState[k] = 1;
      else if (lev[i] < line * (1 - b)) bandState[k] = 0;
      set(17 + k, i, bandState[k]);
    });
    dds.forEach((d, k) => {
      if (r06 == null) return;
      const st = ddState[k];
      if (st.inn == null) { st.inn = r06; st.peak = lev[i]; }
      else if (st.inn === 1) {
        st.peak = Math.max(st.peak, lev[i]);
        if (r06 === 0 || lev[i] <= st.peak * (1 - d)) st.inn = 0;
      } else if (r06 === 1) { st.inn = 1; st.peak = lev[i]; }
      set(21 + k, i, st.inn);
    });
    vols.forEach((v, k) => {
      if (i < v.n - 1) return;
      let m = 0;
      for (let j = i - v.n + 1; j <= i; j++) m += x[j];
      m /= v.n;
      let s = 0;
      for (let j = i - v.n + 1; j <= i; j++) s += (x[j] - m) ** 2;
      const sd = Math.sqrt(s / (v.n - 1));
      v.sorted.add(sd);
      const val = sd > 0 ? Math.min(1, v.sorted.median() / sd) : 1;
      volVal[k][i] = val;
      set(24 + k, i, val);
    });
    set(26, i, r06 == null || volVal[0][i] == null ? null : r06 * volVal[0][i]);
    set(27, i, r06 == null || volVal[1][i] == null ? null : r06 * volVal[1][i]);
    set(28, i, r06 == null || r12 == null ? null : r06 && r12 ? 1 : 0);
    set(29, i, r06 == null || r12 == null ? null : r06 || r12 ? 1 : 0);
    set(30, i, smaIn.some((v) => v == null) ? null : mean(smaIn));
    set(31, i, tsIn.some((v) => v == null) ? null : mean(tsIn));
    if (r06 != null) {
      if (conf06 == null) conf06 = r06;
      else if (r06 !== conf06 && prev06 === r06) conf06 = r06;
      prev06 = r06;
      set(32, i, conf06);
    }
    if (r12 != null) {
      if (conf12 == null) conf12 = r12;
      else if (r12 !== conf12 && prev12 === r12) conf12 = r12;
      prev12 = r12;
      set(33, i, conf12);
    }
  }
  return S;
}

/** Excess return of holding `share` each month, after cost on every change in share (no cost on the first month). */
function stratExcess(share, x, idx, cost) {
  return idx.map((i) => {
    const w = share[i];
    const p = share[i - 1] ?? w;
    return w * x[i] - cost * Math.abs(w - p);
  });
}

// ======================================================================
// Shapes (printed before anything is scored)
// ======================================================================
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
function scoredMonths(cls, from, to) {
  return range(from, to).filter((i) => !(cls.excluded && i >= cls.excluded.from && i <= cls.excluded.to));
}
log("\n=== Shapes ===");
log(`  French factors note: ${ff.note}`);
log(`  Months read for every series: ${labelOf(0)} to ${labelOf(LAST)} = ${N}; nothing after 1999-12 is read for E2 or E3.`);
log(`  AQR column: "${aqr.header}"; ${aqr.map.size} dated months in the sheet (${aqr.unreadable} non-empty rows without a date and value).`);
log(`  GW ltr: ${gw.map.size} months with a value in the file.`);
log(`  Selection pool: US market, rule histories from ${labelOf(SELECT_FROM)}; picks for 1938 to 1999 = 62 years; 34 rules.`);
const shapes = {};
for (const cls of CLASSES) {
  const hs = cls.halves.map((h) => ({ label: h.label, months: scoredMonths(cls, h.from, h.to).length }));
  const excl = cls.excluded ? cls.excluded.to - cls.excluded.from + 1 : 0;
  shapes[cls.id] = { halves: hs, excluded: excl, signalFrom: labelOf(0) };
  log(`  ${cls.id}: ${cls.label}. Signal index from ${labelOf(0)}. Scored months: ${hs.map((h) => `${h.label} = ${h.months} (${(h.months / 12).toFixed(1)} years)`).join("; ")}. Excluded: ${excl}${cls.excluded ? ` (${labelOf(cls.excluded.from)} to ${labelOf(cls.excluded.to)}, ${cls.excluded.why})` : ""}.`);
}
log("  E1 (foreign stocks): reported only by design and not computed here (its input is not in this entry's build plan).");

// ======================================================================
// Selection (seen US data only)
// ======================================================================
const usShares = ruleShares(US.ret, US.rf);
const usX = Float64Array.from(US.ret, (r, i) => r - US.rf[i]);
for (let k = 0; k < 34; k++) for (let i = SELECT_FROM; i < N; i++) if (usShares[k][i] == null) throw new Error(`rule ${RULES[k].id} has no US share in ${labelOf(i)}`);
// cumulative sums of each rule's US excess return after 0.1% cost, from 1927-07
const usEx = usShares.map((s) => stratExcess(s, usX, range(SELECT_FROM, LAST), COST));
function srUpTo(k, endIdx) {
  const n = endIdx - SELECT_FROM + 1;
  const a = usEx[k].slice(0, n);
  const m = mean(a);
  return (m / Math.sqrt(mean(a.map((v) => v * v)) - m * m)) * SQ12;
}
function selectBy(srFn) {
  const picks = {};
  for (let Y = 1938; Y <= 1999; Y++) {
    const end = idxOf(Y - 1, 12);
    const ranked = RULES.map((r, k) => ({ k, sr: srFn(k, end) })).filter((r) => Number.isFinite(r.sr)).sort((p, q) => q.sr - p.sr || p.k - q.k);
    picks[Y] = ranked.slice(0, 3).map((r) => r.k);
  }
  return picks;
}
const picks = selectBy(srUpTo);
const picksJson = JSON.stringify(Object.fromEntries(Object.entries(picks).map(([y, ks]) => [y, ks.map((k) => RULES[k].id)])));
const picksSha = sha256(Buffer.from(picksJson));
let changes = 0;
for (let Y = 1939; Y <= 1999; Y++) if ([...picks[Y]].sort().join() !== [...picks[Y - 1]].sort().join()) changes++;
const freq = RULES.map((r, k) => ({ id: r.id, years: Object.values(picks).filter((ks) => ks.includes(k)).length })).filter((r) => r.years > 0).sort((a, b) => b.years - a.years);

log("\n=== Selection (before any exam return is read) ===");
for (let Y = 1938; Y <= 1999; Y++) log(`  ${Y}: ${picks[Y].map((k) => RULES[k].id).join(" ")}`);
log(`  Years in which the picked set changed: ${changes} of 61.`);
log(`  How often each rule was picked (years): ${freq.map((r) => `${r.id} ${r.years}`).join(", ")}.`);
log(`  Picks sha256: ${picksSha}`);

// Guard for re-runs: the exam refuses to run if a results file already holds different picks.
if (existsSync(OUT)) {
  const prev = readFileSync(OUT, "utf8").match(/"picksSha256": "([0-9a-f]{64})"/)?.[1];
  if (prev && prev !== picksSha) throw new Error(`STOP: picks sha256 ${picksSha} differs from the one in ${OUT} (${prev}). The exam refuses to run.`);
}
if (STAGE === "select") {
  log("\n--stage select: stopping before the exam. No exam return was read.");
  process.exit(0);
}

// ======================================================================
// Synthetic check (zero-drift random walks): dSR must come out near zero
// ======================================================================
function gauss(rand) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}
function chainShare(shares, pk) {
  const out = new Array(N).fill(null);
  for (let i = idxOf(1938, 1); i <= LAST; i++) {
    const ks = pk[yearOf(i)];
    const vals = ks.map((k) => shares[k][i]).filter((v) => v != null);
    out[i] = vals.length ? mean(vals) : 1;
  }
  return out;
}
{
  const rand = rng(SEED_BASE + 99);
  const ds = [];
  let big = 0;
  for (let p = 0; p < 200; p++) {
    const synth = () => {
      const rf = new Float64Array(N).fill(0.003);
      const ret = Float64Array.from(rf, (r) => r + 0.04 * gauss(rand));
      return { ret, rf };
    };
    const su = synth();
    const suS = ruleShares(su.ret, su.rf);
    const suX = Float64Array.from(su.ret, (r, i) => r - su.rf[i]);
    const suEx = suS.map((s) => stratExcess(s, suX, range(SELECT_FROM, LAST), COST));
    const pk = selectBy((k, end) => {
      const a = suEx[k].slice(0, end - SELECT_FROM + 1);
      const m = mean(a);
      return m / Math.sqrt(mean(a.map((v) => v * v)) - m * m);
    });
    const sa = synth();
    const saS = ruleShares(sa.ret, sa.rf);
    const saX = Float64Array.from(sa.ret, (r, i) => r - sa.rf[i]);
    const ch = chainShare(saS, pk);
    const idx = range(idxOf(1938, 1), LAST);
    const a = stratExcess(ch, saX, idx, COST);
    const b = idx.map((i) => saX[i]);
    const lw = sharpeTest(a, b, lagFor(a.length));
    ds.push(lw.diff * SQ12);
    if (Math.abs(lw.t) > 2) big++;
  }
  const m = mean(ds);
  const se = Math.sqrt(mean(ds.map((v) => (v - m) ** 2)) / ds.length);
  log("\n=== Synthetic check: 200 zero-drift random walks (selection and exam both synthetic) ===");
  log(`  mean dSR ${f(m)} (SE of that mean ${f(se)}); share of paths with |t| > 2: ${f((big / 200) * 100, 1)}%`);
  if (Math.abs(m) > 0.05 && Math.abs(m) > 3 * se) throw new Error("STOP: the synthetic check did not come out near zero.");
  log("  Near zero: the real exam may run.");
  var synthetic = { paths: 200, meanDSR: m, seOfMean: se, shareAbsTOver2: big / 200 };
}

// ======================================================================
// Exam pipeline
// ======================================================================
function examClass(cls, ret, rf, opts = {}) {
  const { draws = DRAWS, seed = SEED_BASE + cls.num, pk = picks, costs = [COST], rotation = false, extras = false, sharesOverride = null } = opts;
  const shares = ruleShares(ret, rf);
  const x = Float64Array.from(ret, (r, i) => r - rf[i]);
  const ch = sharesOverride ? sharesOverride(shares) : chainShare(shares, pk);
  const rand = rng(seed);
  const out = {};
  for (const cost of costs) {
    out[cost] = cls.halves.map((h) => {
      const idx = scoredMonths(cls, h.from, h.to);
      const a = stratExcess(ch, x, idx, cost);
      const b = idx.map((i) => x[i]);
      const s = scorePair(a, b, draws, rand);
      const swing = sdPop(b) * SQ12;
      const r = { ...h, months: idx.length, years: idx.length / 12, ...s, holdSwing: swing, lag1: lag1(b) };
      if (extras) {
        const sh = idx.map((i) => ch[i]);
        const dsh = idx.map((i) => Math.abs(ch[i] - (ch[i - 1] ?? ch[i])));
        r.timeInCash = 1 - mean(sh);
        r.switchesPerYear = (dsh.filter((d) => d > 1e-12).length / idx.length) * 12;
        r.turnoverPerYear = (dsh.reduce((p, q) => p + q, 0) / idx.length) * 12;
        r.costPaidPerYear = cost * r.turnoverPerYear;
      }
      if (rotation) {
        const T = idx.length;
        const sh = idx.map((i) => ch[i]);
        const vals = [];
        for (let o = 13; o <= T - 13; o++) {
          const rs = sh.map((_, t) => sh[(t + o) % T]);
          const ra = rs.map((w, t) => w * b[t] - cost * Math.abs(w - rs[(t - 1 + T) % T]));
          vals.push(srDiff(ra, b) * SQ12);
        }
        vals.sort((p, q) => p - q);
        const p975 = vals[Math.min(vals.length - 1, Math.ceil(0.975 * vals.length) - 1)];
        r.rotation = { offsets: vals.length, p975, beats: s.dSR > p975 };
      }
      return r;
    });
  }
  return { byCost: out, ch, shares, x };
}
function wholeWindow(cls, ch, x, cost, seed) {
  const idx = scoredMonths(cls, cls.from, cls.to);
  const a = stratExcess(ch, x, idx, cost);
  const b = idx.map((i) => x[i]);
  const s = scorePair(a, b, DRAWS, rng(seed));
  return { months: idx.length, years: idx.length / 12, ...s, holdSwing: sdPop(b) * SQ12 };
}

// Placebo: 1,000 drift-removed stationary-bootstrap paths per class, real picks kept.
function placebo(cls, asset) {
  const rand = rng(PLACEBO_SEED);
  const x = Float64Array.from(asset.ret, (r, i) => r - asset.rf[i]);
  const mx = mean(Array.from(x));
  let over = [0, 0], anyOver = 0, passBoth = 0;
  const ts = [[], []];
  for (let p = 0; p < PLACEBO_PATHS; p++) {
    const ret = new Float64Array(N), rf = new Float64Array(N);
    let j = Math.floor(rand() * N);
    for (let i = 0; i < N; i++) {
      if (i > 0) j = rand() < 1 / PLACEBO_BLOCK ? Math.floor(rand() * N) : (j + 1) % N;
      rf[i] = asset.rf[j];
      ret[i] = asset.rf[j] + (x[j] - mx);
    }
    const r = examClass(cls, ret, rf, { draws: PLACEBO_DRAWS, seed: SEED_BASE + cls.num }).byCost[COST];
    const t = r.map((h) => h.t);
    t.forEach((v, k) => { ts[k].push(v); if (Math.abs(v) > 2) over[k]++; });
    if (t.some((v) => Math.abs(v) > 2)) anyOver++;
    if (t.every((v) => v >= BAR)) passBoth++;
  }
  const rateHalf = over.map((c) => c / PLACEBO_PATHS);
  const void_ = rateHalf.some((v) => v > 0.07) || passBoth / PLACEBO_PATHS > 0.01;
  return {
    paths: PLACEBO_PATHS,
    shareAbsTOver2ByHalf: rateHalf,
    shareAbsTOver2AnyHalf: anyOver / PLACEBO_PATHS,
    sharePassBothHalves: passBoth / PLACEBO_PATHS,
    meanTByHalf: ts.map((a) => mean(a)),
    sdTByHalf: ts.map((a) => sdPop(a)),
    void: void_,
  };
}

const results = {};
for (const cls of CLASSES) {
  const asset = ASSET[cls.id];
  const main = examClass(cls, asset.ret, asset.rf, { costs: [COST, COST_HIGH, 0], rotation: true, extras: true });
  results[cls.id] = { main };
}

// Smallest detectable effects first.
log("\n=== Smallest detectable dSR (2.8 x SE: caught 80% of the time), before any score ===");
for (const cls of CLASSES) {
  for (const h of results[cls.id].main.byCost[COST]) {
    log(`  ${cls.id} ${h.label}: ${h.months} months; SE ${f(h.se)} (HAC ${f(h.seHac)}, bootstrap ${f(h.seBoot)}); smallest detectable dSR ${f(2.8 * h.se)} = ${f(2.8 * h.se * h.holdSwing * 100, 2)}% a year at matched swing; bar to pass ${f(BAR * h.se)}.`);
  }
}

log("\n=== Placebo (1,000 drift-removed paths, real picks kept) ===");
const t0 = Date.now();
for (const cls of CLASSES) {
  results[cls.id].placebo = placebo(cls, ASSET[cls.id]);
  const p = results[cls.id].placebo;
  log(`  ${cls.id}: |t| > 2 in half 1 ${f(p.shareAbsTOver2ByHalf[0] * 100, 1)}%, half 2 ${f(p.shareAbsTOver2ByHalf[1] * 100, 1)}% (in either ${f(p.shareAbsTOver2AnyHalf * 100, 1)}%); passed both halves ${f(p.sharePassBothHalves * 100, 1)}%; placebo t mean ${p.meanTByHalf.map((v) => f(v, 2)).join(" / ")}, spread ${p.sdTByHalf.map((v) => f(v, 2)).join(" / ")}. ${p.void ? "VOID" : "clears"}.`);
}
log(`  (placebo took ${((Date.now() - t0) / 1000).toFixed(0)} s)`);

// Averaging check
log("\n=== Averaging check (lag-1 autocorrelation of the held asset's monthly excess return; above 0.25 decides nothing) ===");
for (const cls of CLASSES) {
  const hs = results[cls.id].main.byCost[COST];
  results[cls.id].averagingClears = hs.every((h) => h.lag1 <= 0.25);
  log(`  ${cls.id}: ${hs.map((h) => `${h.label} ${f(h.lag1)}`).join("; ")} -> ${results[cls.id].averagingClears ? "clears" : "FAILS"}`);
}

// ======================================================================
// Scores
// ======================================================================
log("\n=== Scores (chained top-3 strategy against holding the asset; yearly Sharpe figures) ===");
for (const cls of CLASSES) {
  const R = results[cls.id];
  const asset = ASSET[cls.id];
  const hs = R.main.byCost[COST];
  R.whole = wholeWindow(cls, R.main.ch, R.main.x, COST, SEED_BASE + cls.num + 100);
  for (const h of hs) {
    log(`  ${cls.id} ${h.label}: dSR ${f(h.dSR)} (rule SR ${f(h.srStrategy)}, holding SR ${f(h.srHold)}), SE ${f(h.se)}, t ${f(h.t, 2)}; gap ${f(h.dSR * h.holdSwing * 100, 2)}% a year at matched swing; rotation 97.5th pct ${f(h.rotation.p975)} (${h.rotation.beats ? "beaten" : "not beaten"}); time in cash ${f(h.timeInCash * 100, 1)}%, changes ${f(h.switchesPerYear, 1)}/yr, turnover ${f(h.turnoverPerYear, 2)}/yr, cost ${f(h.costPaidPerYear * 100, 3)}%/yr.`);
  }
  log(`  ${cls.id} whole window: dSR ${f(R.whole.dSR)}, SE ${f(R.whole.se)}, t ${f(R.whole.t, 2)}.`);
  for (const c of [0, COST_HIGH]) log(`  ${cls.id} at ${c * 100}% cost: ${R.main.byCost[c].map((h) => `${h.label} dSR ${f(h.dSR)} t ${f(h.t, 2)}`).join("; ")}`);

  // verdict
  const ts = hs.map((h) => h.t);
  const passT = ts.every((t) => t >= BAR);
  const worseT = ts.every((t) => t <= -BAR);
  let verdict, reason = null, costSensitive = null;
  if (!R.averagingClears) { verdict = "decided nothing"; reason = "averaging check: lag-1 autocorrelation above 0.25 in a half"; }
  else if (R.placebo.void) {
    // Say what the placebo actually showed: a shifted t (the paths keep the asset's own month-to-month
    // pattern, so the rules still find something on them) reads differently from a t that is too wide.
    const P = R.placebo;
    const shifted = P.meanTByHalf.some((m) => Math.abs(m) > 0.25);
    const wide = P.sdTByHalf.some((s) => s > 1.15);
    verdict = "decided nothing";
    reason = `placebo: on ${P.paths} drift-removed paths, ${P.shareAbsTOver2ByHalf.map((v) => `${f(v * 100, 1)}%`).join(" and ")} reached |t| > 2 in the two halves, above the registered 7% limit` +
      ` (placebo t: mean ${P.meanTByHalf.map((v) => f(v, 2)).join(" and ")}, spread ${P.sdTByHalf.map((v) => f(v, 2)).join(" and ")})` +
      (shifted && !wide ? "; the spread is about 1, so the standard error is not too narrow: the t is shifted, because the paths keep the asset's own month-to-month momentum and the rules still profit from it when the drift is removed" : wide ? "; the standard error is too narrow on these paths" : "");
  }
  else if (passT) {
    costSensitive = R.main.byCost[COST_HIGH].some((h) => h.t < 1.5);
    verdict = costSensitive ? "PASS (cost-sensitive)" : "PASS";
  } else if (worseT) verdict = "WORSE";
  else verdict = "not shown to beat holding at the same swing";
  R.verdict = verdict;
  R.reason = reason;
  R.costSensitive = costSensitive;
  log(`  ${cls.id} VERDICT: ${verdict}${reason ? ` (${reason})` : ""}`);
}

// ======================================================================
// Reported only
// ======================================================================
log("\n=== Reported only (decides nothing) ===");
const bestUS = picks[1999][0];
const top1 = Object.fromEntries(Object.entries(picks).map(([y, ks]) => [y, [ks[0]]]));
function ownClassPicks(shares, x) {
  const ex = shares.map((s) => stratExcess(s, x, range(SELECT_FROM, LAST), COST));
  return selectBy((k, end) => {
    const a = ex[k].slice(0, end - SELECT_FROM + 1);
    const m = mean(a);
    return m / Math.sqrt(mean(a.map((v) => v * v)) - m * m);
  });
}
const armSummary = (hs) => hs.map((h) => ({ label: h.label, months: h.months, dSR: h.dSR, seHac: h.seHac, seBoot: h.seBoot, se: h.se, t: h.t, gapPctYear: h.dSR * h.holdSwing * 100 }));
for (const cls of CLASSES) {
  const asset = ASSET[cls.id];
  const R = results[cls.id];
  const shares = R.main.shares;
  const ownPk = ownClassPicks(shares, R.main.x);
  const arms = {
    r06Alone: examClass(cls, asset.ret, asset.rf, { sharesOverride: (s) => s[6] }).byCost[COST],
    singleBestUS: examClass(cls, asset.ret, asset.rf, { sharesOverride: (s) => s[bestUS] }).byCost[COST],
    topOneWalkForward: examClass(cls, asset.ret, asset.rf, { pk: top1 }).byCost[COST],
    ownClassSelector: examClass(cls, asset.ret, asset.rf, { pk: ownPk }).byCost[COST],
    r06OnExcessIndex: examClass(cls, asset.ret, asset.rf, { sharesOverride: () => ruleShares(asset.ret, asset.rf, { excessLevel: true })[6] }).byCost[COST],
  };
  R.reported = Object.fromEntries(Object.entries(arms).map(([k, v]) => [k, armSummary(v)]));
  R.ownClassPicks = Object.fromEntries(Object.entries(ownPk).map(([y, ks]) => [y, ks.map((k) => RULES[k].id)]));
  for (const [k, v] of Object.entries(R.reported)) log(`  ${cls.id} ${k}: ${v.map((h) => `${h.label} dSR ${f(h.dSR)} t ${f(h.t, 2)}`).join("; ")}`);
}
log(`  Single best rule on US 1927-07 to 1998-12: ${RULES[bestUS].id}.`);

// Holm across the two classes, on the both-halves p-value (the larger one-sided p of the two halves).
const normCdf = (z) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp(-z * z / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
};
function normInv(p) {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
{
  const ps = CLASSES.map((cls) => ({ id: cls.id, p: Math.max(...results[cls.id].main.byCost[COST].map((h) => 1 - normCdf(h.t))) }));
  const order = [...ps].sort((a, b) => a.p - b.p);
  let run = 0;
  order.forEach((o, k) => { run = Math.max(run, Math.min(1, o.p * (order.length - k))); o.holm = run; });
  for (const o of ps) { results[o.id].holm = { pBothHalves: o.p, holmAdjusted: o.holm }; log(`  ${o.id}: one-sided p (worse half) ${f(o.p, 4)}, Holm-adjusted over 2 classes ${f(o.holm, 4)}`); }
}

// US pool diagnostics: White's Reality Check, Hansen's SPA, Deflated Sharpe Ratio (N = 34).
const diag = (() => {
  const idx = range(SELECT_FROM, idxOf(1998, 12));
  const T = idx.length;
  const ex = usShares.map((s) => stratExcess(s, usX, idx, COST));
  const bh = ex[0];
  const K = 34;
  const d = [];
  for (let k = 1; k < K; k++) d.push(srDiff(ex[k], bh));
  const rand = rng(DIAG_SEED);
  const boot = Array.from({ length: K - 1 }, () => new Float64Array(DIAG_DRAWS));
  for (let b = 0; b < DIAG_DRAWS; b++) {
    const ix = new Int32Array(T);
    let j = Math.floor(rand() * T);
    for (let t = 0; t < T; t++) { if (t > 0) j = rand() < 1 / PLACEBO_BLOCK ? Math.floor(rand() * T) : (j + 1) % T; ix[t] = j; }
    const bhS = Array.from(ix, (q) => bh[q]);
    for (let k = 1; k < K; k++) boot[k - 1][b] = srDiff(Array.from(ix, (q) => ex[k][q]), bhS);
  }
  const rt = Math.sqrt(T);
  const V = Math.max(...d.map((v) => rt * v));
  let rcCount = 0;
  const omega = boot.map((arr) => { const m = mean(Array.from(arr)); return rt * Math.sqrt(mean(Array.from(arr, (v) => (v - m) ** 2))); });
  const tSPA = Math.max(0, ...d.map((v, k) => (rt * v) / omega[k]));
  const thr = Math.sqrt(2 * Math.log(Math.log(T)));
  const g = d.map((v, k) => ((rt * v) / omega[k] >= -thr ? v : 0));
  let spaCount = 0;
  for (let b = 0; b < DIAG_DRAWS; b++) {
    let vs = -Infinity, ts = 0;
    for (let k = 0; k < K - 1; k++) {
      vs = Math.max(vs, rt * (boot[k][b] - d[k]));
      ts = Math.max(ts, (rt * (boot[k][b] - g[k])) / omega[k]);
    }
    if (vs >= V) rcCount++;
    if (ts >= tSPA) spaCount++;
  }
  // Deflated Sharpe Ratio (Bailey and Lopez de Prado 2014) for the best rule's own Sharpe ratio, N = 34.
  const srs = ex.map((a) => { const m = mean(a); return m / Math.sqrt(mean(a.map((v) => v * v)) - m * m); });
  const best = srs.reduce((bi, v, k) => (v > srs[bi] ? k : bi), 0);
  const msr = mean(srs);
  const varSR = srs.reduce((p, v) => p + (v - msr) ** 2, 0) / (K - 1);
  const gamma = 0.5772156649;
  const sr0 = Math.sqrt(varSR) * ((1 - gamma) * normInv(1 - 1 / K) + gamma * normInv(1 - 1 / (K * Math.E)));
  const a = ex[best];
  const m = mean(a);
  const sd = Math.sqrt(mean(a.map((v) => (v - m) ** 2)));
  const skew = mean(a.map((v) => ((v - m) / sd) ** 3));
  const kurt = mean(a.map((v) => ((v - m) / sd) ** 4));
  const sr = srs[best];
  const dsr = normCdf(((sr - sr0) * Math.sqrt(T - 1)) / Math.sqrt(1 - skew * sr + ((kurt - 1) / 4) * sr * sr));
  const bestD = d.reduce((bi, v, k) => (v > d[bi] ? k : bi), 0);
  return {
    window: `${labelOf(idx[0])} to ${labelOf(idx.at(-1))}`,
    months: T,
    draws: DIAG_DRAWS,
    seed: DIAG_SEED,
    bestRuleByDSR: RULES[bestD + 1].id,
    bestDSR: d[bestD] * SQ12,
    realityCheckP: rcCount / DIAG_DRAWS,
    spaP: spaCount / DIAG_DRAWS,
    deflatedSharpe: { bestRule: RULES[best].id, sharpe: sr * SQ12, sr0: sr0 * SQ12, probability: dsr, n: K },
  };
})();
log(`  US pool ${diag.window} (${diag.months} months): best rule against buy-and-hold ${diag.bestRuleByDSR} dSR ${f(diag.bestDSR)}; White's Reality Check p ${f(diag.realityCheckP)}; Hansen SPA p ${f(diag.spaP)}; Deflated Sharpe (best ${diag.deflatedSharpe.bestRule}, SR ${f(diag.deflatedSharpe.sharpe)}, SR0 ${f(diag.deflatedSharpe.sr0)}) probability ${f(diag.deflatedSharpe.probability)}.`);

// ======================================================================
// Results file
// ======================================================================
const STATEMENTS = [
  "The rule family and the two asset classes were chosen knowing the published trend results of Hurst-Ooi-Pedersen (2017) and Levine et al. (2018), who built the commodity file used here.",
  "A pass covers an equal-weight commodity basket like DBC and long Treasuries like TLT, not IEF, stocks or gold. DBC is energy-heavy; the basket here is equal-weight.",
  "Early AQR decades hold few contracts. The Goyal-Welch ltr series before 1977 is built from yields.",
  "Every figure is what one tested rule did in the past. It is not advice and no trade is placed.",
];
const PROVENANCE = "Inputs are the files pinned by sha256 in data/cache/history-*-manifest.json, gathered on 2026-12-01 before any result was computed. Two carry a caution that the results must print: the Jorda-Schularick-Taylor file (CC BY-NC-SA 4.0, personal use, cited) arrived through a redirect to its site's own file host; the Goyal-Welch file is a third-party mirror that could not be checked against the author's original.";
const PROVENANCE_RUN = "In this run: the French factors zip is pinned in history-us-manifest.json by byte count only (no sha256 is recorded there); its byte count matched and its sha256 is recorded below. The JST file is not used by this entry. The Goyal-Welch file (E3) is the third-party mirror named above.";

const half = (h) => ({
  label: h.label,
  months: h.months,
  years: h.years,
  dSR: h.dSR,
  srStrategy: h.srStrategy,
  srHold: h.srHold,
  seHac: h.seHac,
  seBoot: h.seBoot,
  se: h.se,
  t: h.t,
  hacLag: h.lag,
  holdSwingPctYear: h.holdSwing * 100,
  gapPctYear: h.dSR * h.holdSwing * 100,
  smallestDetectableDSR: 2.8 * h.se,
  smallestDetectableGapPctYear: 2.8 * h.se * h.holdSwing * 100,
  lag1Autocorr: h.lag1,
});
const costHalf = (h) => ({ label: h.label, dSR: h.dSR, se: h.se, t: h.t, gapPctYear: h.dSR * h.holdSwing * 100 });

const classesOut = CLASSES.map((cls) => {
  const R = results[cls.id];
  const hs = R.main.byCost[COST];
  return {
    id: cls.id,
    label: cls.label,
    verdict: R.verdict,
    verdictReason: R.reason,
    pass: R.verdict.startsWith("PASS"),
    costSensitive: R.costSensitive,
    excluded: cls.excluded ? `${labelOf(cls.excluded.from)} to ${labelOf(cls.excluded.to)} (${cls.excluded.why})` : null,
    halves: hs.map(half),
    whole: { months: R.whole.months, years: R.whole.years, dSR: R.whole.dSR, seHac: R.whole.seHac, seBoot: R.whole.seBoot, se: R.whole.se, t: R.whole.t, gapPctYear: R.whole.dSR * R.whole.holdSwing * 100, smallestDetectableDSR: 2.8 * R.whole.se },
    costs: { gross: R.main.byCost[0].map(costHalf), at010: hs.map(costHalf), at025: R.main.byCost[COST_HIGH].map(costHalf) },
    rotation: hs.map((h) => ({ label: h.label, offsets: h.rotation.offsets, p975: h.rotation.p975, beaten: h.rotation.beats })),
    averagingCheck: { limit: 0.25, lag1: hs.map((h) => h.lag1), clears: R.averagingClears },
    placebo: { ...R.placebo, seedPaths: PLACEBO_SEED, meanBlock: PLACEBO_BLOCK, bootstrapDrawsPerPath: PLACEBO_DRAWS },
    holding: hs.map((h) => ({ label: h.label, timeInCashPct: h.timeInCash * 100, changesPerYear: h.switchesPerYear, turnoverPerYear: h.turnoverPerYear, costPaidPctYear: h.costPaidPerYear * 100 })),
    reported: R.reported,
    ownClassPicks: R.ownClassPicks,
    holm: R.holm,
  };
});
const anyPass = classesOut.some((c) => c.pass);

const data = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  claim: "Choosing each year, on US stock history alone, the top three of 34 fixed one-sentence buy/sell rules, and holding the average of their shares, beats holding the same asset at the same swing after 0.1% costs, by 2.24 SE in both halves, on (E2) the commodity basket 1938-01 to 1999-12 and (E3) long Treasuries 1951-04 to 1999-12.",
  passRule: "PASS per class: dSR >= 2.24 SE in both halves, the checks clear, and 'cost-sensitive' if t < 1.5 at 0.25% cost. WORSE: 2.24 SE below zero in both halves. Otherwise: 'not shown to beat holding at the same swing', with the smallest detectable dSR.",
  bar: BAR,
  cost: COST,
  costHigh: COST_HIGH,
  seRule: "The larger of the Ledoit-Wolf HAC SE (sharpeTest/hac from backtest-lowvar.mjs, lag floor(4 (T/100)^(2/9))) and a circular block bootstrap (12-month blocks, 10,000 draws, seed 20261201 + class number). Sharpe figures are yearly (monthly x sqrt 12).",
  rules: RULES.map((r) => ({ id: r.id, text: r.text })),
  selection: {
    pool: "French US market (Mkt-RF + RF), 1927-07 to December of the year before",
    picks: JSON.parse(picksJson),
    picksSha256: picksSha,
    yearsPickedSetChanged: changes,
    timesPicked: freq,
    singleBestUS: RULES[bestUS].id,
  },
  synthetic,
  shapes,
  classes: classesOut,
  e1: { computed: false, note: "E1 (20 developed foreign stock markets) is reported only by the register: too few months. Its input is not in this entry's build plan, so it was not run; the design's stated smallest detectable dSR is about 0.55.", designSmallestDetectableDSR: 0.55 },
  usDiagnostics: diag,
  statements: STATEMENTS,
  provenance: PROVENANCE,
  provenanceThisRun: PROVENANCE_RUN,
  inputs: integrity.map((r) => ({ file: r.file, manifest: r.manifest, pinnedBy: r.pinnedBy, sha256: r.sha256, bytes: r.bytes })),
  siteSentence: anyPass ? null : "Choosing each year among 34 simple buy/sell rules by their US record was tested on commodities 1938-1999 and long Treasuries 1951-1999 and did not beat holding the same asset at the same swing.",
  pass: anyPass,
};

const TYPE = `export type WalkforwardHalf = { label: string; months: number; years: number; dSR: number; srStrategy: number; srHold: number; seHac: number; seBoot: number; se: number; t: number; hacLag: number; holdSwingPctYear: number; gapPctYear: number; smallestDetectableDSR: number; smallestDetectableGapPctYear: number; lag1Autocorr: number };
export type WalkforwardCostHalf = { label: string; dSR: number; se: number; t: number; gapPctYear: number };
export type WalkforwardArmHalf = { label: string; months: number; dSR: number; seHac: number; seBoot: number; se: number; t: number; gapPctYear: number };
export type WalkforwardClass = {
  id: "E2" | "E3";
  label: string;
  verdict: string;
  verdictReason: string | null;
  pass: boolean;
  costSensitive: boolean | null;
  excluded: string | null;
  halves: WalkforwardHalf[];
  whole: { months: number; years: number; dSR: number; seHac: number; seBoot: number; se: number; t: number; gapPctYear: number; smallestDetectableDSR: number };
  costs: { gross: WalkforwardCostHalf[]; at010: WalkforwardCostHalf[]; at025: WalkforwardCostHalf[] };
  rotation: { label: string; offsets: number; p975: number; beaten: boolean }[];
  averagingCheck: { limit: number; lag1: number[]; clears: boolean };
  placebo: { paths: number; shareAbsTOver2ByHalf: number[]; shareAbsTOver2AnyHalf: number; sharePassBothHalves: number; meanTByHalf: number[]; sdTByHalf: number[]; void: boolean; seedPaths: number; meanBlock: number; bootstrapDrawsPerPath: number };
  holding: { label: string; timeInCashPct: number; changesPerYear: number; turnoverPerYear: number; costPaidPctYear: number }[];
  reported: { r06Alone: WalkforwardArmHalf[]; singleBestUS: WalkforwardArmHalf[]; topOneWalkForward: WalkforwardArmHalf[]; ownClassSelector: WalkforwardArmHalf[]; r06OnExcessIndex: WalkforwardArmHalf[] };
  ownClassPicks: Record<string, string[]>;
  holm: { pBothHalves: number; holmAdjusted: number };
};
export type Walkforward = {
  generatedAt: string;
  registerId: string;
  registered: string;
  claim: string;
  passRule: string;
  bar: number;
  cost: number;
  costHigh: number;
  seRule: string;
  rules: { id: string; text: string }[];
  selection: { pool: string; picks: Record<string, string[]>; picksSha256: string; yearsPickedSetChanged: number; timesPicked: { id: string; years: number }[]; singleBestUS: string };
  synthetic: { paths: number; meanDSR: number; seOfMean: number; shareAbsTOver2: number };
  shapes: Record<string, { halves: { label: string; months: number }[]; excluded: number; signalFrom: string }>;
  classes: WalkforwardClass[];
  e1: { computed: boolean; note: string; designSmallestDetectableDSR: number };
  usDiagnostics: { window: string; months: number; draws: number; seed: number; bestRuleByDSR: string; bestDSR: number; realityCheckP: number; spaP: number; deflatedSharpe: { bestRule: string; sharpe: number; sr0: number; probability: number; n: number } };
  statements: string[];
  provenance: string;
  provenanceThisRun: string;
  inputs: { file: string; manifest: string; pinnedBy: string; sha256: string; bytes: number }[];
  siteSentence: string | null;
  pass: boolean;
};`;

const text = `// Generated by \`node scripts/backtest-walkforward.mjs\`. Do not edit by hand.
// Register id: ${REGISTER_ID}
${TYPE}

export const walkforward: Walkforward = ${JSON.stringify(data, null, 1)};
`;
writeFileSync(OUT, text);
log(`\nWrote ${OUT}`);
log(`Overall pass: ${anyPass}`);
