// Register id: 2026-12-01-ten-month-fresh-markets (research/register.json).
// Shared rules and build plan: research/long-history-2026-12-01.md, entry 1.
//
//   node scripts/backtest-fresh-markets.mjs
//
// The question in plain words: the site shows one sell rule on every fund card,
// the ten-month rule (hold while the month-end level is above the average of
// the last ten month-end levels, current one included; otherwise sit in
// T-bills). On US stocks it could not be told apart from simply holding less.
// Here the same rule, unchanged, is run on three markets this site has never
// timed:
//   E1  20 developed foreign stock markets, scored 1976-01 to 1990-06
//   E2  an equal-weight commodity futures basket, scored 1938-01 to 1999-12
//       (1942-01 to 1946-12 not scored: wartime price controls)
//   E3  long US Treasuries, scored 1951-04 to 1999-12
// The score is dSR: the rule's Sharpe ratio (return over T-bills per unit of
// swing) minus that of holding the same market all the time. Because holding a
// smaller amount has the same Sharpe ratio, a positive dSR means "beat holding
// less at the same swing". Each class gets its own verdict.
//
// Every input is read from data/cache/ and checked against the sha256 pinned in
// the history-*-manifest.json files. Nothing is downloaded.
// Writes src/lib/fresh-markets-results.ts.
import { inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-01-ten-month-fresh-markets";
const REGISTERED = "2026-12-01";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CACHE = `${ROOT}data/cache/`;
const COST = 0.001; // 0.1% of the change in share, every month
const COSTS = [0, 0.001, 0.0025]; // gross, main, high
const BLOCK = 12; // months per bootstrap block
const DRAWS = 10000; // bootstrap draws
const BASE_SEED = 20261201; // + class number
const PLACEBO_PATHS = 1000;
const PLACEBO_SEED = 777;
const PLACEBO_MEAN_BLOCK = 12;
const DETECT = 2.8; // smallest detectable = 2.8 x SE (caught 80% of the time at 2 SE)

const say = (...a) => console.log(...a);
function stop(msg) {
  console.error(`STOPPED: ${msg}`);
  process.exit(1);
}

// The registered entry is read (never written) so the results carry its date and provenance word for word.
const registerEntry = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!registerEntry) stop(`register entry ${REGISTER_ID} not found in research/register.json`);
if (registerEntry.registered !== REGISTERED) stop(`register entry date is ${registerEntry.registered}, expected ${REGISTERED}`);

// ---------------------------------------------------------------- integrity
const INPUTS = [
  { key: "intl", file: "history-world-french-F-F_International_Countries.zip", manifest: "history-world-manifest.json" },
  { key: "commod", file: "history-world-aqr-Commodities-for-the-Long-Run-Index-Level-Data-Monthly.xlsx", manifest: "history-world-manifest.json" },
  { key: "gw", file: "history-pred-goyal-welch-2024-monthly.csv", manifest: "history-pred-manifest.json" },
  { key: "ff", file: "history-us-french-F-F_Research_Data_Factors.zip", manifest: "history-us-manifest.json" },
  { key: "em", file: "history-world-french-Emerging_5_Factors_CSV.zip", manifest: "history-world-manifest.json" },
];

/** Every object in a manifest that describes `file`: either it names the file in file/path, or it sits under the file's name as a key. */
function manifestRecords(node, file, out = [], keyName = "") {
  if (Array.isArray(node)) {
    for (const v of node) manifestRecords(v, file, out);
  } else if (node && typeof node === "object") {
    const named = [node.file, node.path].some((p) => typeof p === "string" && p.split("/").at(-1) === file);
    if (named || keyName === file) out.push(node);
    for (const [k, v] of Object.entries(node)) manifestRecords(v, file, out, k);
  }
  return out;
}

const raw = {};
const integrity = [];
for (const input of INPUTS) {
  let buf;
  try {
    buf = readFileSync(CACHE + input.file);
  } catch {
    stop(`input missing: data/cache/${input.file}`);
  }
  const sha = createHash("sha256").update(buf).digest("hex");
  const manifest = JSON.parse(readFileSync(CACHE + input.manifest, "utf8"));
  const recs = manifestRecords(manifest, input.file);
  const pinned = recs.map((r) => r.sha256).find((s) => typeof s === "string");
  const bytes = recs.map((r) => r.bytes).find((b) => typeof b === "number");
  let check;
  if (pinned) {
    if (pinned !== sha) stop(`sha256 mismatch for ${input.file}: manifest ${pinned}, file ${sha}`);
    check = "sha256 matches the manifest";
  } else if (typeof bytes === "number") {
    // history-us-manifest.json lists byte counts but no sha256 for its files.
    if (bytes !== buf.length) stop(`byte count mismatch for ${input.file}: manifest ${bytes}, file ${buf.length}`);
    check = "the manifest pins no sha256 for this file; its byte count matches and its sha256 is recorded here";
  } else {
    stop(`${input.file} is not described in ${input.manifest}`);
  }
  raw[input.key] = buf;
  integrity.push({ file: `data/cache/${input.file}`, manifest: `data/cache/${input.manifest}`, sha256: sha, pinnedSha256: pinned ?? null, bytes: buf.length, check });
}

// ---------------------------------------------------------------- readers
/** Every entry of a zip file. Same central-directory reading as backtest-matched-risk.mjs, walked over all entries. */
function unzip(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) stop("not a zip file");
  const count = zip.readUInt16LE(end + 10);
  let p = zip.readUInt32LE(end + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(p + 10);
    const packed = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(dataAt, dataAt + packed);
    out.set(name, method === 8 ? inflateRawSync(body) : Buffer.from(body));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
const ym = (yyyymm) => `${yyyymm.slice(0, 4)}-${yyyymm.slice(4, 6)}`;
function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

// French US factors (Mkt-RF, RF), monthly, as in backtest-matched-risk.mjs parse().
const ffLines = [...unzip(raw.ff).values()][0].toString("latin1").split(/\r?\n/);
const ffNote = ffLines.find((l) => l.trim())?.trim() ?? "";
const ff = new Map();
{
  const head = ffLines.findIndex((line) => /Mkt-RF/.test(line));
  const cols = ffLines[head].split(",").map((c) => c.trim());
  const iM = cols.indexOf("Mkt-RF");
  const iR = cols.indexOf("RF");
  if (head < 0 || iM < 0 || iR < 0) stop("French factor columns not found");
  for (let i = head + 1; i < ffLines.length; i++) {
    const cells = ffLines[i].split(",").map((c) => c.trim());
    if (!/^\d{6}$/.test(cells[0])) break;
    const m = Number(cells[iM]);
    const r = Number(cells[iR]);
    if (!Number.isFinite(m) || !Number.isFinite(r) || m <= -99 || r <= -99) continue;
    ff.set(ym(cells[0]), { excess: m / 100, rf: r / 100 });
  }
}
const rfOf = (month) => {
  const row = ff.get(month);
  if (!row) stop(`no French RF for ${month}`);
  return row.rf;
};

// E1: French international country files, first block, column Mkt.
const COUNTRIES = [
  ["AU", "Austrlia.Dat", "Australia"], ["AT", "Austria.Dat", "Austria"], ["BE", "Belgium.Dat", "Belgium"], ["CA", "Canada.Dat", "Canada"],
  ["DK", "Denmark.Dat", "Denmark"], ["FI", "Finland.Dat", "Finland"], ["FR", "France.Dat", "France"], ["DE", "Germany.Dat", "Germany"],
  ["HK", "HongKong.Dat", "Hong Kong"], ["IE", "Ireland.Dat", "Ireland"], ["IT", "Italy.Dat", "Italy"], ["JP", "Japan.Dat", "Japan"],
  ["NL", "Nethrlnd.Dat", "Netherlands"], ["NZ", "NewZland.Dat", "New Zealand"], ["NO", "Norway.Dat", "Norway"], ["SG", "Singapor.Dat", "Singapore"],
  ["ES", "Spain.Dat", "Spain"], ["SE", "Sweden.Dat", "Sweden"], ["CH", "Swtzrlnd.Dat", "Switzerland"], ["UK", "UK.Dat", "United Kingdom"],
];
const intlZip = unzip(raw.intl);
const intlFiles = [...intlZip.keys()];
const countryData = COUNTRIES.map(([code, file, name]) => {
  const buf = intlZip.get(file);
  if (!buf) stop(`${file} not in the international zip (has ${intlFiles.join(", ")})`);
  const lines = buf.toString("latin1").split(/\r?\n/);
  const title = lines.findIndex((l) => /Value-Weight\s+Dollar\s+Returns\s+All 4 Data Items Not Reqd/.test(l));
  const firstTitle = lines.findIndex((l) => /Value-Weight/.test(l));
  if (title < 0 || title !== firstTitle) stop(`${file}: the first block is not 'Value-Weight Dollar Returns, All 4 Data Items Not Reqd'`);
  const header = lines[title + 2].trim().split(/\s+/);
  if (header[0] !== "Mkt") stop(`${file}: first column is ${header[0]}, not Mkt`);
  const ret = new Map();
  let missing = 0;
  for (let i = title + 3; i < lines.length; i++) {
    const cells = lines[i].trim().split(/\s+/);
    if (!/^\d{6}$/.test(cells[0])) break;
    const v = Number(cells[1]);
    if (!Number.isFinite(v) || v <= -99) {
      ret.set(ym(cells[0]), null);
      missing++;
    } else ret.set(ym(cells[0]), v / 100);
  }
  const keys = [...ret.keys()];
  return { code, file, name, ret, first: keys[0], last: keys.at(-1), rows: keys.length, missingCells: missing };
});

// Minimal xlsx reading: shared strings plus one sheet's cells.
const xmlText = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
function readSheet(xlsxBuf, sheetName) {
  const files = unzip(xlsxBuf);
  const shared = [];
  const sst = files.get("xl/sharedStrings.xml")?.toString("utf8") ?? "";
  for (const si of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(xmlText([...si[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
  const wb = files.get("xl/workbook.xml").toString("utf8");
  const sheet = [...wb.matchAll(/<sheet\s[^>]*?name="([^"]*)"[^>]*?r:id="([^"]*)"/g)].find((m) => xmlText(m[1]) === sheetName);
  if (!sheet) stop(`sheet '${sheetName}' not found`);
  const rels = files.get("xl/_rels/workbook.xml.rels").toString("utf8");
  const rel = [...rels.matchAll(/<Relationship\s[^>]*?Id="([^"]*)"[^>]*?Target="([^"]*)"/g)].find((m) => m[1] === sheet[2]);
  const target = rel[2].startsWith("/") ? rel[2].slice(1) : `xl/${rel[2]}`;
  const xml = files.get(target).toString("utf8");
  const rows = new Map();
  for (const row of xml.matchAll(/<row\s[^>]*?r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = new Map();
    for (const c of row[2].matchAll(/<c\s+r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = c[3]?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      if (v == null) continue;
      cells.set(c[1], /t="s"/.test(c[2]) ? shared[Number(v)] : /t="str"/.test(c[2]) ? xmlText(v) : Number(v));
    }
    rows.set(Number(row[1]), cells);
  }
  return rows;
}
const excelDate = (serial) => new Date(Date.UTC(1899, 11, 30) + serial * 86400000).toISOString().slice(0, 7);

// E2: AQR excess return of the equal-weight commodity portfolio, plus French RF.
const COMMOD_COL_NAME = "Excess return of equal-weight commodities portfolio";
const commodRows = readSheet(raw.commod, "Commodities for the Long Run");
const commodEx = new Map();
{
  let headRow = null;
  let col = null;
  for (const [r, cells] of commodRows) {
    for (const [c, v] of cells) if (v === COMMOD_COL_NAME) [headRow, col] = [r, c];
    if (headRow != null) break;
  }
  if (headRow == null) stop(`column '${COMMOD_COL_NAME}' not found`);
  for (const [r, cells] of commodRows) {
    if (r <= headRow) continue;
    const d = cells.get("A");
    const v = cells.get(col);
    if (d == null || typeof v !== "number") continue;
    const month = typeof d === "number" ? excelDate(d) : /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : null;
    if (month) commodEx.set(month, v);
  }
}

// E3: Goyal-Welch ltr (long-term government bond return), decimal monthly.
const gwLines = raw.gw.toString("utf8").split(/\r?\n/);
const gwHead = gwLines[0].split(",");
const iLtr = gwHead.indexOf("ltr");
if (iLtr < 0) stop("ltr column not found in the Goyal-Welch file");
const ltr = new Map();
for (const line of gwLines.slice(1)) {
  const cells = line.split(",");
  if (!/^\d{6}$/.test(cells[0])) continue;
  const v = Number(cells[iLtr]);
  ltr.set(ym(cells[0]), Number.isFinite(v) && cells[iLtr] !== "NaN" ? v : null);
}

// Emerging markets (reported only): Mkt-RF from the French Emerging file.
const emLines = [...unzip(raw.em).values()][0].toString("latin1").split(/\r?\n/);
const emEx = new Map();
{
  const head = emLines.findIndex((l) => /^\s*,\s*Mkt-RF\s*,/.test(l));
  if (head < 0) stop("Emerging Mkt-RF column not found");
  for (let i = head + 1; i < emLines.length; i++) {
    const cells = emLines[i].split(",").map((c) => c.trim());
    if (!/^\d{6}$/.test(cells[0])) break;
    const v = Number(cells[1]);
    emEx.set(ym(cells[0]), Number.isFinite(v) && v > -99 ? v / 100 : null);
  }
}

// ---------------------------------------------------------------- statistics (copied unchanged from backtest-lowvar.mjs)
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
// ---------------------------------------------------------------- end of copied block

const sd = (list) => {
  const m = mean(list);
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, list.length - 1));
};
const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};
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
function autocorr1(x) {
  const m = mean(x);
  let num = 0;
  let den = 0;
  for (let t = 0; t < x.length; t++) {
    den += (x[t] - m) ** 2;
    if (t > 0) num += (x[t] - m) * (x[t - 1] - m);
  }
  return num / den;
}
const normCdf = (z) => {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
};

/** Circular block bootstrap starts (12-month blocks), drawn once per (seed, T) and reused. */
const startCache = new Map();
function bootStarts(T, seed) {
  const key = `${seed}:${T}`;
  if (!startCache.has(key)) {
    const rnd = seeded(seed);
    const nb = Math.ceil(T / BLOCK);
    const starts = new Int32Array(DRAWS * nb);
    for (let i = 0; i < starts.length; i++) starts[i] = Math.floor(rnd() * T);
    startCache.set(key, { nb, starts });
  }
  return startCache.get(key);
}
/** Standard deviation of the monthly dSR over circular block-bootstrap draws (whole months resampled, both series together). */
function bootSE(a, b, seed) {
  const T = a.length;
  const { nb, starts } = bootStarts(T, seed);
  const P = [new Float64Array(2 * T + 1), new Float64Array(2 * T + 1), new Float64Array(2 * T + 1), new Float64Array(2 * T + 1)];
  for (let i = 0; i < 2 * T; i++) {
    const x = a[i % T];
    const y = b[i % T];
    P[0][i + 1] = P[0][i] + x;
    P[1][i + 1] = P[1][i] + y;
    P[2][i + 1] = P[2][i] + x * x;
    P[3][i + 1] = P[3][i] + y * y;
  }
  const lastLen = T - BLOCK * (nb - 1);
  let n = 0;
  let s = 0;
  let s2 = 0;
  for (let d = 0; d < DRAWS; d++) {
    let sa = 0, sb = 0, saa = 0, sbb = 0;
    const off = d * nb;
    for (let k = 0; k < nb; k++) {
      const st = starts[off + k];
      const len = k === nb - 1 ? lastLen : BLOCK;
      sa += P[0][st + len] - P[0][st];
      sb += P[1][st + len] - P[1][st];
      saa += P[2][st + len] - P[2][st];
      sbb += P[3][st + len] - P[3][st];
    }
    const m1 = sa / T, m2 = sb / T;
    const v1 = saa / T - m1 * m1, v2 = sbb / T - m2 * m2;
    const diff = m1 / Math.sqrt(v1) - m2 / Math.sqrt(v2);
    if (!Number.isFinite(diff)) continue;
    n++;
    s += diff;
    s2 += diff * diff;
  }
  return Math.sqrt((s2 - (s * s) / n) / (n - 1));
}

/** dSR (yearly) of a over b with both SEs; `swing` = the rule's yearly swing, for the gap at matched swing. */
function dsrStat(a, b, seed) {
  const L = lagFor(a.length);
  const st = sharpeTest(a, b, L);
  const seHac = st.se * Math.sqrt(12);
  const seBoot = bootSE(a, b, seed) * Math.sqrt(12);
  const se = Math.max(seHac, seBoot);
  const dSR = st.diff * Math.sqrt(12);
  const ruleSwing = sd(a) * Math.sqrt(12);
  return {
    dSR, seHac, seBoot, se, t: dSR / se, hacLag: L, months: a.length,
    ruleSharpe: st.sharpe * Math.sqrt(12), holdSharpe: st.marketSharpe * Math.sqrt(12), ruleSwing,
    gapPctYear: 100 * dSR * ruleSwing,
    smallestDetectable: DETECT * se, smallestDetectableGapPctYear: 100 * DETECT * se * ruleSwing,
  };
}
/** Cheap version for rotations and placebo paths: point dSR only. */
function dsrPoint(a, b) {
  const T = a.length;
  let sa = 0, sb = 0, saa = 0, sbb = 0;
  for (let t = 0; t < T; t++) {
    sa += a[t];
    sb += b[t];
    saa += a[t] * a[t];
    sbb += b[t] * b[t];
  }
  const m1 = sa / T, m2 = sb / T;
  return Math.sqrt(12) * (m1 / Math.sqrt(saa / T - m1 * m1) - m2 / Math.sqrt(sbb / T - m2 * m2));
}

// ---------------------------------------------------------------- the rule
/** R06, exactly as portfolio.ts aboveTenMonth: in (1) if the latest level is strictly above the mean of the last ten levels; null with fewer than ten. */
const r06 = () => (levels) => {
  if (levels.length < 10) return null;
  let s = 0;
  for (let k = levels.length - 10; k < levels.length; k++) s += levels[k];
  return levels[levels.length - 1] > s / 10 ? 1 : 0;
};
/** Reported only: volatility share min(1, median of all past 12-month sigmas / latest 12-month sigma). */
const volShareRule = () => {
  const sigmas = [];
  return (levels, exHist) => {
    if (exHist.length < 12) return null;
    const sig = sd(exHist.slice(-12));
    sigmas.push(sig);
    return Math.min(1, median(sigmas) / sig);
  };
};

/**
 * Runs a share rule on each series of a panel. ret[c][t] is the total return
 * (null = missing). The share decided at the end of month t is used in month
 * t+1. A series starts at its first valid month; a later missing month ends
 * its run for good.
 */
function runPanel(panel, rf, ruleFactory, levelMode = "level") {
  const T = rf.length;
  return panel.map((s) => {
    const share = new Array(T).fill(null);
    const signal = ruleFactory();
    const levels = [];
    const exHist = [];
    let lv = 1;
    let pending = null;
    let started = false;
    let endedAt = null;
    for (let t = 0; t < T; t++) {
      const r = s.ret[t];
      if (endedAt != null) continue;
      if (r == null) {
        if (started) endedAt = t;
        pending = null;
        continue;
      }
      started = true;
      if (pending != null) share[t] = pending;
      lv *= levelMode === "excess" ? 1 + r - rf[t] : 1 + r;
      levels.push(lv);
      exHist.push(r - rf[t]);
      pending = signal(levels, exHist);
    }
    return { code: s.code, ret: s.ret, share, endedAt };
  });
}

/** Equal-weight strategy and buy-and-hold over the series holding a share in each scored month. */
function combine(run, rf, idx, cost) {
  const a = [], b = [], strat = [], hold = [], rfs = [], n = [], cash = [], sw = [], paid = [];
  for (const t of idx) {
    let ss = 0, sh = 0, k = 0, c = 0, w = 0, p = 0;
    for (const s of run) {
      const sh_t = s.share[t];
      if (sh_t == null) continue;
      const r = s.ret[t];
      const prev = s.share[t - 1] ?? sh_t;
      const charge = cost * Math.abs(sh_t - prev);
      ss += sh_t * r + (1 - sh_t) * rf[t] - charge;
      sh += r;
      c += 1 - sh_t;
      w += Math.abs(sh_t - prev);
      p += charge;
      k++;
    }
    if (k === 0) continue;
    strat.push(ss / k);
    hold.push(sh / k);
    rfs.push(rf[t]);
    a.push(ss / k - rf[t]);
    b.push(sh / k - rf[t]);
    n.push(k);
    cash.push(c / k);
    sw.push(w / k);
    paid.push(p / k);
  }
  return { a, b, strat, hold, rf: rfs, n, cash, sw, paid };
}

/** The same with the share series rotated by `k` months, circular within the scored months, same offset for every series. */
function combineRotated(run, rf, idx, k, cost) {
  const T = idx.length;
  const a = [], b = [];
  for (let j = 0; j < T; j++) {
    const t = idx[j];
    const src = idx[(j + k) % T];
    const srcPrev = idx[(j + k - 1 + T) % T];
    let ss = 0, sh = 0, n = 0;
    for (const s of run) {
      if (s.share[t] == null) continue;
      const w = s.share[src];
      if (w == null) continue;
      const prev = s.share[srcPrev] ?? w;
      const r = s.ret[t];
      ss += w * r + (1 - w) * rf[t] - cost * Math.abs(w - prev);
      sh += r;
      n++;
    }
    if (n === 0) continue;
    a.push(ss / n - rf[t]);
    b.push(sh / n - rf[t]);
  }
  return dsrPoint(a, b);
}

// ---------------------------------------------------------------- matched swing (copied from backtest-matched-risk.mjs)
function fall(returns) {
  let wealth = 1;
  let peak = 1;
  let worst = 0;
  let sq = 0;
  for (const r of returns) {
    wealth *= 1 + r;
    peak = Math.max(peak, wealth);
    const dd = wealth / peak - 1;
    worst = Math.min(worst, dd);
    sq += (100 * dd) ** 2;
  }
  return { worstFall: -worst, ulcer: Math.sqrt(sq / returns.length) };
}
const worst5 = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return mean(s.slice(0, Math.max(1, Math.ceil(0.05 * s.length))));
};
const sharpeOf = (returns, rf) => {
  const ex = returns.map((r, k) => r - rf[k]);
  const s = sd(ex);
  return s > 0 ? (mean(ex) / s) * Math.sqrt(12) : 0;
};
function matchScale(target, stock, rf) {
  const ex = stock.map((s, k) => s - rf[k]);
  const me = mean(ex);
  const mr = mean(rf);
  const n1 = Math.max(1, ex.length - 1);
  const vx = ex.reduce((a, b) => a + (b - me) ** 2, 0) / n1;
  const vr = rf.reduce((a, b) => a + (b - mr) ** 2, 0) / n1;
  const cv = ex.reduce((a, b, k) => a + (b - me) * (rf[k] - mr), 0) / n1;
  const disc = cv * cv - vx * (vr - target * target);
  return (-cv + Math.sqrt(Math.max(0, disc))) / vx;
}
/** Falls of 20% or more from a high; one ends when a new high is reached. Returns the index each began at (the month it crossed -20%). */
function bigFalls(returns) {
  let wealth = 1;
  let peak = 1;
  let inBear = false;
  const at = [];
  returns.forEach((r, k) => {
    wealth *= 1 + r;
    if (wealth >= peak) {
      peak = wealth;
      inBear = false;
    } else if (!inBear && wealth / peak - 1 <= -0.2) {
      inBear = true;
      at.push(k);
    }
  });
  return at;
}

// ---------------------------------------------------------------- reproduction check
// Before any score: the ten-month rule on the French US market must reproduce
// src/lib/matched-risk-results.ts (1927-06 to 2025-12) within 0.001.
const reproduction = (() => {
  const text = readFileSync(`${ROOT}src/lib/matched-risk-results.ts`, "utf8");
  const json = text.slice(text.indexOf("export const matchedRisk: MatchedRisk = ") + "export const matchedRisk: MatchedRisk = ".length).trim().replace(/;\s*$/, "");
  const saved = JSON.parse(json);
  const months = [...ff.keys()].sort();
  const monthly = months.map((m) => ({ month: m, stock: ff.get(m).excess + ff.get(m).rf, rf: ff.get(m).rf }));
  const level = [];
  let lv = 1;
  for (const m of monthly) level.push((lv *= 1 + m.stock));
  const share = new Array(monthly.length).fill(null);
  for (let i = 9; i + 1 < monthly.length; i++) share[i + 1] = level[i] > mean(level.slice(i - 9, i + 1)) ? 1 : 0;
  const checks = [];
  let worstDiff = 0;
  for (const h of saved.halves) {
    const idx = monthly.map((_, i) => i).filter((i) => monthly[i].month >= h.from && monthly[i].month <= h.to);
    const stock = idx.map((i) => monthly[i].stock);
    const rf = idx.map((i) => monthly[i].rf);
    const rule = idx.map((i) => {
      const w = share[i];
      const prev = share[i - 1] ?? w;
      return w * monthly[i].stock + (1 - w) * monthly[i].rf - 0.001 * Math.abs(w - prev);
    });
    const c = matchScale(sd(rule), stock, rf);
    const yard = stock.map((s, k) => c * s + (1 - c) * rf[k]);
    const fr = fall(rule);
    const fy = fall(yard);
    const fb = fall(stock);
    const mine = {
      months: idx.length,
      invested: mean(idx.map((i) => share[i])),
      switchesPerYear: (idx.reduce((a, i) => a + Math.abs(share[i] - (share[i - 1] ?? share[i])), 0) / idx.length) * 12,
      scale: c,
      "rule.worstFall": fr.worstFall, "rule.ulcer": fr.ulcer, "rule.worst5": worst5(rule), "rule.sharpe": sharpeOf(rule, rf), "rule.swing": sd(rule) * Math.sqrt(12),
      "yardstick.worstFall": fy.worstFall, "yardstick.ulcer": fy.ulcer, "yardstick.sharpe": sharpeOf(yard, rf),
      "fallGain.mean": fy.worstFall - fr.worstFall, "sharpeGain.mean": sharpeOf(rule, rf) - sharpeOf(yard, rf),
      "buyAndHold.worstFall": fb.worstFall, "buyAndHold.sharpe": sharpeOf(stock, rf),
    };
    const trend = h.rules.find((r) => r.id === "trend");
    const theirs = {
      months: h.months, invested: trend.invested, switchesPerYear: trend.switchesPerYear, scale: trend.scale,
      "rule.worstFall": trend.rule.worstFall, "rule.ulcer": trend.rule.ulcer, "rule.worst5": trend.rule.worst5, "rule.sharpe": trend.rule.sharpe, "rule.swing": trend.rule.swing,
      "yardstick.worstFall": trend.yardstick.worstFall, "yardstick.ulcer": trend.yardstick.ulcer, "yardstick.sharpe": trend.yardstick.sharpe,
      "fallGain.mean": trend.fallGain.mean, "sharpeGain.mean": trend.sharpeGain.mean,
      "buyAndHold.worstFall": h.buyAndHold.worstFall, "buyAndHold.sharpe": h.buyAndHold.sharpe,
    };
    for (const key of Object.keys(theirs)) {
      const d = Math.abs(mine[key] - theirs[key]);
      worstDiff = Math.max(worstDiff, d);
      checks.push({ half: h.label, figure: key, mine: mine[key], saved: theirs[key], diff: d });
    }
  }
  return { from: saved.halves[0].from, to: saved.halves.at(-1).to, figures: checks.length, worstDiff, tolerance: 0.001, passed: worstDiff <= 0.001, checks };
})();
say(`Register ${REGISTER_ID}. ${ffNote}`);
say("\nInput integrity:");
for (const i of integrity) say(`  ${i.file}: ${i.check} (sha256 ${i.sha256.slice(0, 16)}..., ${i.bytes} bytes)`);
say(`\nReproduction check: the ten-month rule on the French US market ${reproduction.from} to ${reproduction.to}, ${reproduction.figures} figures against src/lib/matched-risk-results.ts. Largest difference ${reproduction.worstDiff.toExponential(2)} (allowed 0.001).`);
if (!reproduction.passed) {
  for (const c of reproduction.checks.filter((c) => c.diff > 0.001)) say(`  ${c.half} ${c.figure}: mine ${c.mine}, saved ${c.saved}`);
  stop("the reproduction check failed, so no score is computed.");
}
say("  Reproduced.");

// ---------------------------------------------------------------- synthetic check
// Memoryless made-up prices with zero drift over T-bills: no timing rule can
// help, so dSR must come out near zero on average.
const synthetic = (() => {
  const rnd = seeded(BASE_SEED);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const PATHS = 300, T = 600;
  const rf = new Array(T).fill(0.003);
  const idx = Array.from({ length: T }, (_, t) => t).filter((t) => t >= 11);
  const vals = [];
  let over2 = 0;
  for (let p = 0; p < PATHS; p++) {
    const ret = rf.map((r) => r + 0.045 * gauss());
    const run = runPanel([{ code: "S", ret }], rf, r06);
    const c = combine(run, rf, idx, 0);
    const L = lagFor(c.a.length);
    const st = sharpeTest(c.a, c.b, L);
    vals.push(st.diff * Math.sqrt(12));
    if (Math.abs(st.t) > 2) over2++;
  }
  const m = mean(vals);
  const se = sd(vals) / Math.sqrt(PATHS);
  return { paths: PATHS, months: T, meanDSR: m, seOfMean: se, shareAbsTOver2: over2 / PATHS, passed: Math.abs(m) <= 3 * se };
})();
say(`\nSynthetic check (${synthetic.paths} memoryless paths of ${synthetic.months} months, zero drift, no cost): mean dSR ${synthetic.meanDSR.toFixed(4)} (SE of that mean ${synthetic.seOfMean.toFixed(4)}); |t| > 2 on ${(100 * synthetic.shareAbsTOver2).toFixed(1)}% of paths (HAC only).`);
if (!synthetic.passed) stop("on memoryless data the mean dSR is not near zero, so the pipeline is faulty.");
say("  Near zero, as it must be.");

// ---------------------------------------------------------------- classes
function seriesOn(months, map) {
  return months.map((m) => (map.has(m) ? map.get(m) : null));
}
const E1_AXIS = monthsBetween("1975-01", "1990-06");
const E1_SEEN_AXIS = monthsBetween("1975-01", "2025-12");
const LONG_AXIS = monthsBetween("1926-07", "1999-12");
const commodTotal = new Map([...commodEx].filter(([m]) => m >= "1926-07").map(([m, v]) => [m, v + rfOf(m)]));
const ltrTotal = new Map([...ltr].filter(([m, v]) => m >= "1926-07" && v != null));

const CLASSES = [
  {
    id: "E1", n: 1, label: "20 developed foreign stock markets (French country files, dollar returns with dividends)", bar: 2,
    axis: E1_AXIS,
    panel: countryData.map((c) => ({ code: c.code, ret: seriesOn(E1_AXIS, c.ret) })),
    halves: [{ id: "first", from: "1976-01", to: "1983-03" }, { id: "second", from: "1983-04", to: "1990-06" }],
    excluded: [],
  },
  {
    id: "E2", n: 2, label: "Equal-weight commodity futures basket (AQR, excess return plus French T-bill)", bar: 2.24,
    axis: LONG_AXIS,
    panel: [{ code: "COMMOD", ret: seriesOn(LONG_AXIS, commodTotal) }],
    halves: [{ id: "first", from: "1938-01", to: "1968-12" }, { id: "second", from: "1969-01", to: "1999-12" }],
    excluded: [{ from: "1942-01", to: "1946-12", why: "wartime price controls" }],
  },
  {
    id: "E3", n: 3, label: "Long US Treasuries (Goyal-Welch ltr)", bar: 2.24,
    axis: LONG_AXIS,
    panel: [{ code: "LTR", ret: seriesOn(LONG_AXIS, ltrTotal) }],
    halves: [{ id: "first", from: "1951-04", to: "1975-07" }, { id: "second", from: "1975-08", to: "1999-12" }],
    excluded: [],
  },
];

const isExcluded = (cls, m) => cls.excluded.some((e) => m >= e.from && m <= e.to);
const halfIdx = (cls, h) => cls.axis.map((m, t) => [m, t]).filter(([m]) => m >= h.from && m <= h.to && !isExcluded(cls, m)).map(([, t]) => t);

/** Everything the pass rule needs, for one panel. Used on the real data and on every placebo path. */
function scoreHalves(cls, panel, rf, seed, cost = COST) {
  const run = runPanel(panel, rf, r06);
  return cls.halves.map((h) => {
    const c = combine(run, rf, halfIdx(cls, h), cost);
    const L = lagFor(c.a.length);
    const st = sharpeTest(c.a, c.b, L);
    const seHac = st.se * Math.sqrt(12);
    const seBoot = bootSE(c.a, c.b, seed) * Math.sqrt(12);
    return (st.diff * Math.sqrt(12)) / Math.max(seHac, seBoot);
  });
}

/** Drift-removed stationary bootstrap paths: whole calendar months drawn together for every series and RF. */
function placebo(cls, rf) {
  const N = cls.axis.length;
  const rnd = seeded(PLACEBO_SEED);
  const series = cls.panel.map((s) => {
    const ex = s.ret.map((r, t) => (r == null ? null : r - rf[t]));
    const valid = ex.map((v, t) => (v == null ? -1 : t)).filter((t) => t >= 0);
    return { code: s.code, ret: s.ret, ex, valid, drift: mean(valid.map((t) => ex[t])) };
  });
  const overHalf = cls.halves.map(() => 0);
  const allT = cls.halves.map(() => []);
  let bothPass = 0;
  let either = 0;
  for (let p = 0; p < PLACEBO_PATHS; p++) {
    const src = new Array(N);
    src[0] = Math.floor(rnd() * N);
    for (let t = 1; t < N; t++) src[t] = rnd() < 1 / PLACEBO_MEAN_BLOCK ? Math.floor(rnd() * N) : (src[t - 1] + 1) % N;
    const rfP = src.map((s) => rf[s]);
    const panel = series.map((s) => ({
      code: s.code,
      // Each series keeps its own calendar of valid months (so warm-up and country counts are as in the real data).
      // If it has no value at the drawn month, the value at the same position within its own record is used.
      ret: s.ret.map((r, t) => {
        if (r == null) return null;
        const from = s.ex[src[t]] != null ? src[t] : s.valid[src[t] % s.valid.length];
        return s.ex[from] - s.drift + rfP[t];
      }),
    }));
    const ts = scoreHalves(cls, panel, rfP, BASE_SEED + cls.n);
    ts.forEach((t, k) => {
      if (Math.abs(t) > 2) overHalf[k]++;
      allT[k].push(t);
    });
    if (ts.some((t) => Math.abs(t) > 2)) either++;
    if (ts.every((t) => t >= cls.bar)) bothPass++;
  }
  const rateHalf = overHalf.map((n) => n / PLACEBO_PATHS);
  const bothRate = bothPass / PLACEBO_PATHS;
  return {
    paths: PLACEBO_PATHS, seed: PLACEBO_SEED, meanBlock: PLACEBO_MEAN_BLOCK,
    absTOver2First: rateHalf[0], absTOver2Second: rateHalf[1], absTOver2EitherHalf: either / PLACEBO_PATHS,
    passBothHalves: bothRate,
    // Descriptive only: where the placebo t values sat. A mean well above zero means the resampled blocks kept
    // some of the real series' month-to-month trend, which pushes |t| > 2 up without the SE being wrong.
    meanTFirst: mean(allT[0]), meanTSecond: mean(allT[1]), sdTFirst: sd(allT[0]), sdTSecond: sd(allT[1]),
    clears: rateHalf.every((r) => r <= 0.07) && bothRate <= 0.01,
  };
}

const t0 = Date.now();
const results = CLASSES.map((cls) => {
  const rf = cls.axis.map(rfOf);
  const seed = BASE_SEED + cls.n;
  const run = runPanel(cls.panel, rf, r06);
  const runExcess = runPanel(cls.panel, rf, r06, "excess");
  const allIdx = cls.halves.flatMap((h) => halfIdx(cls, h));
  const halves = cls.halves.map((h) => {
    const idx = halfIdx(cls, h);
    const c = combine(run, rf, idx, COST);
    const stat = dsrStat(c.a, c.b, seed);
    const T = idx.length;
    const rot = [];
    for (let k = 13; k <= T - 13; k++) rot.push(combineRotated(run, rf, idx, k, COST));
    rot.sort((x, y) => x - y);
    const p975 = rot[Math.ceil(0.975 * rot.length) - 1];
    const scale = matchScale(sd(c.strat), c.hold, c.rf);
    const yard = c.hold.map((x, k) => scale * x + (1 - scale) * c.rf[k]);
    const fr = fall(c.strat), fy = fall(yard), fh = fall(c.hold);
    const holdFalls = bigFalls(c.hold);
    const fallStartYears = [...new Set(holdFalls.map((k) => cls.axis[idx[k]].slice(0, 4)))];
    const ce = combine(runExcess, rf, idx, COST);
    const byCost = COSTS.map((cost) => {
      const cc = combine(run, rf, idx, cost);
      return { cost, ...dsrStat(cc.a, cc.b, seed) };
    });
    return {
      id: h.id, from: cls.axis[idx[0]], to: cls.axis[idx.at(-1)], months: T,
      excludedMonths: cls.axis.filter((m) => m >= h.from && m <= h.to && isExcluded(cls, m)).length,
      stat,
      byCost,
      rotation: { offsets: rot.length, p975, realAbove: stat.dSR > p975 },
      autocorrLag1: autocorr1(c.b),
      cashShare: mean(c.cash),
      switchesPerYear: 12 * mean(c.sw),
      costPaidPctYear: 100 * 12 * mean(c.paid),
      minCountries: cls.id === "E1" ? Math.min(...c.n) : null,
      maxCountries: cls.id === "E1" ? Math.max(...c.n) : null,
      matchedSwing: {
        holdScale: scale,
        ruleWorstFall: fr.worstFall, yardstickWorstFall: fy.worstFall, holdWorstFall: fh.worstFall,
        ruleUlcer: fr.ulcer, yardstickUlcer: fy.ulcer, holdUlcer: fh.ulcer,
        falls20Hold: holdFalls.length, falls20Rule: bigFalls(c.strat).length, falls20Yardstick: bigFalls(yard).length,
        fallStartYears: fallStartYears.length,
        depthScore: cls.id === "E1" ? "too few by construction (fewer than 20 start years per half)" : null,
      },
      excessLevel: dsrStat(ce.a, ce.b, seed),
    };
  });
  const cw = combine(run, rf, allIdx, COST);
  const whole = dsrStat(cw.a, cw.b, seed);
  const wholeByCost = COSTS.map((cost) => {
    const cc = combine(run, rf, allIdx, cost);
    return { cost, ...dsrStat(cc.a, cc.b, seed) };
  });
  const pl = placebo(cls, rf);
  // Shapes.
  const firstScoredMonth = cls.axis[halfIdx(cls, cls.halves[0])[0]];
  const countriesPerMonth = cls.id === "E1"
    ? cls.axis.map((m, t) => ({ month: m, withData: cls.panel.filter((s) => s.ret[t] != null).length, inRule: run.filter((s) => s.share[t] != null).length }))
    : null;
  const runEnds = run.filter((s) => s.endedAt != null).map((s) => ({ code: s.code, month: cls.axis[s.endedAt] }));
  return { cls, rf, run, halves, whole, wholeByCost, placebo: pl, firstScoredMonth, countriesPerMonth, runEnds };
});
const elapsed = (Date.now() - t0) / 1000;

// ---------------------------------------------------------------- verdicts
const verdicts = results.map((r) => {
  const { cls, halves } = r;
  const reasons = [];
  const auto = halves.filter((h) => h.autocorrLag1 > 0.25);
  if (auto.length) reasons.push(`the held series' lag-1 autocorrelation is above 0.25 (${auto.map((h) => `${h.id} half ${h.autocorrLag1.toFixed(2)}`).join(", ")}), a sign of averaged prices`);
  if (!r.placebo.clears) reasons.push(`the placebo did not clear (|t| > 2 on ${(100 * r.placebo.absTOver2First).toFixed(1)}% and ${(100 * r.placebo.absTOver2Second).toFixed(1)}% of paths in the two halves, allowed 7%; both-halves pass on ${(100 * r.placebo.passBothHalves).toFixed(1)}%, allowed 1%)`);
  if (cls.id === "E1") {
    const few = halves.filter((h) => h.minCountries < 10);
    if (few.length) reasons.push(`fewer than 10 countries in some month (minimum ${Math.min(...few.map((h) => h.minCountries))})`);
  }
  const pass = halves.every((h) => h.stat.t >= cls.bar && h.rotation.realAbove);
  const high = halves.map((h) => h.byCost.find((c) => c.cost === 0.0025).t);
  const costSensitive = pass && high.some((t) => t < 1.5);
  const below = r.whole.t <= -2;
  let kind, text;
  const detect = `smallest detectable dSR ${halves.map((h) => h.stat.smallestDetectable.toFixed(2)).join(" and ")} in the two halves (${halves.map((h) => `${h.stat.smallestDetectableGapPctYear.toFixed(1)}%`).join(" and ")} a year at matched swing)`;
  if (reasons.length) {
    kind = "decided nothing";
    text = `decided nothing: ${reasons.join("; ")}`;
  } else if (pass) {
    kind = costSensitive ? "PASS, cost-sensitive" : "PASS";
    text = costSensitive ? "PASS, cost-sensitive: beat holding less at 0.1% cost, but t fell below 1.5 at 0.25%" : "PASS: beat holding less at the same swing in both halves";
  } else if (below) {
    kind = "BELOW";
    text = `BELOW: did worse than holding less, by ${(-r.whole.t).toFixed(2)} SE over the whole window`;
  } else {
    kind = "not shown";
    text = `not shown to beat holding less; ${detect}`;
  }
  // One-sided p for "above in both halves" = the larger of the two halves' p.
  const p = Math.max(...halves.map((h) => 1 - normCdf(h.stat.t)));
  return { id: cls.id, kind, text, reason: reasons.length ? reasons.join("; ") : null, costSensitive, pBothHalves: p };
});
{
  const order = verdicts.map((v, i) => [v.pBothHalves, i]).sort((x, y) => x[0] - y[0]);
  let run = 0;
  order.forEach(([p, i], j) => {
    run = Math.max(run, Math.min(1, (order.length - j) * p));
    verdicts[i].holmP = run;
  });
}

// ---------------------------------------------------------------- reported only
function volShareReport(label, axis, panel, from, to, seed, seen) {
  const rf = axis.map(rfOf);
  const run = runPanel(panel, rf, volShareRule);
  const idx = axis.map((m, t) => [m, t]).filter(([m]) => m >= from && m <= to).map(([, t]) => t).filter((t) => run.some((s) => s.share[t] != null));
  const c = combine(run, rf, idx, COST);
  const st = dsrStat(c.a, c.b, seed);
  return { label, from: axis[idx[0]], to: axis[idx.at(-1)], months: idx.length, seen, dSR: st.dSR, seHac: st.seHac, seBoot: st.seBoot, se: st.se, t: st.t, averageShare: 1 - mean(c.cash) };
}
const EM_AXIS = monthsBetween("1989-07", "2003-03");
const volShare = [
  volShareReport("E1 foreign markets, 1976-01 to 1989-12", E1_AXIS, CLASSES[0].panel, "1976-01", "1989-12", BASE_SEED + 1, false),
  volShareReport("Emerging markets (French Emerging Mkt), 1990-01 to 2003-03", EM_AXIS, [{ code: "EM", ret: EM_AXIS.map((m) => (emEx.get(m) == null ? null : emEx.get(m) + rfOf(m))) }], "1990-01", "2003-03", BASE_SEED + 1, false),
  volShareReport("E1 foreign markets after 1990-06 (seen)", E1_SEEN_AXIS, countryData.map((c) => ({ code: c.code, ret: seriesOn(E1_SEEN_AXIS, c.ret) })), "1990-07", "2025-12", BASE_SEED + 1, true),
];

// ---------------------------------------------------------------- print: shapes and detectable sizes first
const f2 = (x) => (x == null ? "n/a" : x.toFixed(2));
const pc = (x, d = 1) => `${(100 * x).toFixed(d)}%`;
say(`\n================ SHAPES (printed before any score) ================`);
for (const r of results) {
  const { cls } = r;
  say(`\n${cls.id}: ${cls.label}. Pass bar ${cls.bar} SE in both halves. Bootstrap seed ${BASE_SEED + cls.n}.`);
  say(`  Signals run from ${cls.axis[0]}; first scored month ${r.firstScoredMonth}.`);
  if (cls.excluded.length) say(`  Not scored: ${cls.excluded.map((e) => `${e.from} to ${e.to} (${e.why})`).join("; ")}.`);
  for (const h of r.halves) say(`  ${h.id} half: ${h.from} to ${h.to}, ${h.months} scored months${h.excludedMonths ? ` (${h.excludedMonths} excluded)` : ""}, HAC lag ${h.stat.hacLag}, rotation offsets ${h.rotation.offsets}${h.minCountries != null ? `, countries per month ${h.minCountries} to ${h.maxCountries}` : ""}.`);
  say(`  Whole window: ${r.whole.months} months.`);
  if (cls.id === "E1") {
    const start = r.countriesPerMonth[0];
    say(`  Countries with data in ${start.month}: ${start.withData}. Country files: ${countryData.map((c) => `${c.code} ${c.first}`).join(", ")}.`);
    say(`  Runs ended by a later missing month (before ${cls.axis.at(-1)}): ${r.runEnds.length}${r.runEnds.length ? ` (${r.runEnds.map((e) => `${e.code} ${e.month}`).join(", ")})` : ""}.`);
  } else {
    say(`  Months with data: ${cls.panel[0].ret.filter((x) => x != null).length} of ${cls.axis.length} (${cls.axis[0]} to ${cls.axis.at(-1)}). Runs ended by a missing month: ${r.runEnds.length}.`);
  }
  for (const h of r.halves) say(`  Smallest detectable dSR, ${h.id} half: ${h.stat.smallestDetectable.toFixed(3)} (2.8 x SE ${h.stat.se.toFixed(3)}), about ${h.stat.smallestDetectableGapPctYear.toFixed(2)}% a year at matched swing.`);
  say(`  Smallest detectable dSR, whole window: ${r.whole.smallestDetectable.toFixed(3)}, about ${r.whole.smallestDetectableGapPctYear.toFixed(2)}% a year.`);
  say(`  20%+ falls in the held market: ${r.halves.map((h) => `${h.matchedSwing.falls20Hold} (${h.matchedSwing.fallStartYears} start years)`).join(" and ")}.${cls.id === "E1" ? " Depth score: too few by construction." : ""}`);
}

say(`\n================ CHECKS ================`);
for (const r of results) {
  const p = r.placebo;
  say(`${r.cls.id}: lag-1 autocorrelation of the held series ${r.halves.map((h) => h.autocorrLag1.toFixed(3)).join(" and ")} (limit 0.25). Placebo (${p.paths} drift-removed paths): |t| > 2 on ${pc(p.absTOver2First)} and ${pc(p.absTOver2Second)} (limit 7% each); both-halves pass on ${pc(p.passBothHalves)} (limit 1%). ${p.clears ? "Clears." : "DOES NOT CLEAR."} Placebo t: mean ${p.meanTFirst.toFixed(2)} and ${p.meanTSecond.toFixed(2)}, spread (sd) ${p.sdTFirst.toFixed(2)} and ${p.sdTSecond.toFixed(2)}.`);
}

say(`\n================ SCORES ================`);
for (const r of results) {
  say(`\n${r.cls.id}: ${r.cls.label}`);
  for (const h of r.halves) {
    const s = h.stat;
    say(`  ${h.id} half ${h.from}..${h.to}: rule Sharpe ${f2(s.ruleSharpe)} vs hold ${f2(s.holdSharpe)}; dSR ${s.dSR.toFixed(3)}; SE HAC ${s.seHac.toFixed(3)}, bootstrap ${s.seBoot.toFixed(3)}; t ${s.t.toFixed(2)}; gap ${s.gapPctYear.toFixed(2)}% a year at matched swing.`);
    say(`    rotations: 97.5th percentile ${h.rotation.p975.toFixed(3)}; real dSR ${h.rotation.realAbove ? "above" : "not above"} it.`);
    say(`    in cash ${pc(h.cashShare)}, switches ${h.switchesPerYear.toFixed(2)} a year, cost paid ${h.costPaidPctYear.toFixed(3)}% a year.`);
    say(`    cost levels: ${h.byCost.map((c) => `${(100 * c.cost).toFixed(2)}%: dSR ${c.dSR.toFixed(3)} t ${c.t.toFixed(2)}`).join("; ")}.`);
    const m = h.matchedSwing;
    say(`    matched swing (hold scaled to ${pc(m.holdScale)}): worst fall rule ${pc(m.ruleWorstFall)} vs ${pc(m.yardstickWorstFall)}; Ulcer ${m.ruleUlcer.toFixed(2)} vs ${m.yardstickUlcer.toFixed(2)}; 20%+ falls rule ${m.falls20Rule}, matched hold ${m.falls20Yardstick}, full hold ${m.falls20Hold}.`);
    say(`    reported only, R06 read on the excess index: dSR ${h.excessLevel.dSR.toFixed(3)}, t ${h.excessLevel.t.toFixed(2)}.`);
  }
  say(`  whole window: dSR ${r.whole.dSR.toFixed(3)}, SE ${r.whole.se.toFixed(3)}, t ${r.whole.t.toFixed(2)}.`);
}
say(`\n================ VERDICTS ================`);
for (const v of verdicts) say(`${v.id}: ${v.text}. Holm-adjusted p (both halves, three classes): ${v.holmP.toFixed(3)}.`);
say(`\nReported only, volatility share min(1, median past sigma / 12-month sigma), 0.1% cost:`);
for (const v of volShare) say(`  ${v.label}: ${v.from}..${v.to}, ${v.months} months, average share ${pc(v.averageShare)}, dSR ${v.dSR.toFixed(3)}, SE ${v.se.toFixed(3)}, t ${v.t.toFixed(2)}${v.seen ? " (seen)" : ""}.`);
say(`\nScoring and placebo took ${elapsed.toFixed(1)} s.`);

// ---------------------------------------------------------------- write results
const round = (x) => (x == null ? null : Number(x.toPrecision(10)));
const statOut = (s) => ({
  dSR: round(s.dSR), seHac: round(s.seHac), seBoot: round(s.seBoot), se: round(s.se), t: round(s.t), months: s.months, hacLag: s.hacLag,
  ruleSharpe: round(s.ruleSharpe), holdSharpe: round(s.holdSharpe), ruleSwing: round(s.ruleSwing), gapPctYear: round(s.gapPctYear),
  smallestDetectable: round(s.smallestDetectable), smallestDetectableGapPctYear: round(s.smallestDetectableGapPctYear),
});
const STATEMENTS = [
  "Returns are in dollars, so currency moves are included.",
  "All markets share the 1973-74 and 1987 crashes.",
  "Early AQR decades hold few contracts.",
  "ltr before 1977 is built from yields.",
  "A pass on E1 covers developed foreign markets, the closest fund being EFA (not EEM).",
  "E2 is an equal-weight basket, while DBC is energy-heavy.",
  "E3 is long bonds (TLT); IEF is shown only by extension, with a label.",
];
// The provenance caution, word for word from the register entry, plus which of its two files this test reads.
const PROVENANCE = [
  registerEntry.provenance,
  "Of the two files named there, only the Goyal-Welch file is an input here (E3, long Treasuries). The Jorda-Schularick-Taylor file is not read by this test.",
];
const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  frenchNote: ffNote,
  cost: COST,
  bootstrap: { blockMonths: BLOCK, draws: DRAWS, baseSeed: BASE_SEED },
  detectMultiplier: DETECT,
  integrity,
  reproduction: { from: reproduction.from, to: reproduction.to, figures: reproduction.figures, worstDiff: round(reproduction.worstDiff), tolerance: 0.001, passed: reproduction.passed },
  synthetic: { paths: synthetic.paths, months: synthetic.months, meanDSR: round(synthetic.meanDSR), seOfMean: round(synthetic.seOfMean), shareAbsTOver2: round(synthetic.shareAbsTOver2), passed: synthetic.passed },
  classes: results.map((r, i) => {
    const v = verdicts[i];
    return {
      id: r.cls.id,
      label: r.cls.label,
      bar: r.cls.bar,
      seed: BASE_SEED + r.cls.n,
      signalsFrom: r.cls.axis[0],
      excluded: r.cls.excluded,
      verdict: v.text,
      verdictKind: v.kind,
      reason: v.reason,
      costSensitive: v.costSensitive,
      holmP: round(v.holmP),
      halves: r.halves.map((h) => ({
        id: h.id, from: h.from, to: h.to, months: h.months, excludedMonths: h.excludedMonths,
        ...statOut(h.stat),
        byCost: h.byCost.map((c) => ({ cost: c.cost, ...statOut(c) })),
        rotation: { offsets: h.rotation.offsets, p975: round(h.rotation.p975), realAbove: h.rotation.realAbove },
        autocorrLag1: round(h.autocorrLag1),
        cashShare: round(h.cashShare), switchesPerYear: round(h.switchesPerYear), costPaidPctYear: round(h.costPaidPctYear),
        minCountries: h.minCountries, maxCountries: h.maxCountries,
        matchedSwing: Object.fromEntries(Object.entries(h.matchedSwing).map(([k, x]) => [k, typeof x === "number" ? round(x) : x])),
        excessLevel: statOut(h.excessLevel),
      })),
      whole: statOut(r.whole),
      wholeByCost: r.wholeByCost.map((c) => ({ cost: c.cost, ...statOut(c) })),
      placebo: Object.fromEntries(Object.entries(r.placebo).map(([k, x]) => [k, typeof x === "number" ? round(x) : x])),
      runEnds: r.runEnds,
      countriesPerMonth: r.countriesPerMonth,
    };
  }),
  volShare: volShare.map((v) => ({ ...v, dSR: round(v.dSR), seHac: round(v.seHac), seBoot: round(v.seBoot), se: round(v.se), t: round(v.t), averageShare: round(v.averageShare) })),
  statements: STATEMENTS,
  provenance: PROVENANCE,
  pass: verdicts.some((v) => v.kind.startsWith("PASS")),
};

const header = `// Generated by \`node scripts/backtest-fresh-markets.mjs\`. Do not edit by hand.
// Register id ${REGISTER_ID} (research/register.json).
/** dSR = the rule's yearly Sharpe ratio minus holding the same market all the time; se = the larger of the HAC and block-bootstrap SEs. */
export type FreshStat = { dSR: number; seHac: number; seBoot: number; se: number; t: number; months: number; hacLag: number; ruleSharpe: number; holdSharpe: number; ruleSwing: number; gapPctYear: number; smallestDetectable: number; smallestDetectableGapPctYear: number };
export type FreshCostStat = FreshStat & { cost: number };
export type FreshMatchedSwing = { holdScale: number; ruleWorstFall: number; yardstickWorstFall: number; holdWorstFall: number; ruleUlcer: number; yardstickUlcer: number; holdUlcer: number; falls20Hold: number; falls20Rule: number; falls20Yardstick: number; fallStartYears: number; depthScore: string | null };
export type FreshHalf = FreshStat & { id: "first" | "second"; from: string; to: string; excludedMonths: number; byCost: FreshCostStat[]; rotation: { offsets: number; p975: number; realAbove: boolean }; autocorrLag1: number; cashShare: number; switchesPerYear: number; costPaidPctYear: number; minCountries: number | null; maxCountries: number | null; matchedSwing: FreshMatchedSwing; excessLevel: FreshStat };
export type FreshPlacebo = { paths: number; seed: number; meanBlock: number; absTOver2First: number; absTOver2Second: number; absTOver2EitherHalf: number; passBothHalves: number; meanTFirst: number; meanTSecond: number; sdTFirst: number; sdTSecond: number; clears: boolean };
export type FreshClass = { id: "E1" | "E2" | "E3"; label: string; bar: number; seed: number; signalsFrom: string; excluded: { from: string; to: string; why: string }[]; verdict: string; verdictKind: "PASS" | "PASS, cost-sensitive" | "BELOW" | "not shown" | "decided nothing"; reason: string | null; costSensitive: boolean; holmP: number; halves: FreshHalf[]; whole: FreshStat; wholeByCost: FreshCostStat[]; placebo: FreshPlacebo; runEnds: { code: string; month: string }[]; countriesPerMonth: { month: string; withData: number; inRule: number }[] | null };
export type FreshVolShare = { label: string; from: string; to: string; months: number; seen: boolean; dSR: number; seHac: number; seBoot: number; se: number; t: number; averageShare: number };
export type FreshMarkets = { generatedAt: string; registerId: string; registered: string; frenchNote: string; cost: number; bootstrap: { blockMonths: number; draws: number; baseSeed: number }; detectMultiplier: number; integrity: { file: string; manifest: string; sha256: string; pinnedSha256: string | null; bytes: number; check: string }[]; reproduction: { from: string; to: string; figures: number; worstDiff: number; tolerance: number; passed: boolean }; synthetic: { paths: number; months: number; meanDSR: number; seOfMean: number; shareAbsTOver2: number; passed: boolean }; classes: FreshClass[]; volShare: FreshVolShare[]; statements: string[]; provenance: string[]; pass: boolean };

export const freshMarkets: FreshMarkets = `;
const target = `${ROOT}src/lib/fresh-markets-results.ts`;
writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);
say(`\nTop-level pass: ${out.pass}. Wrote ${target}`);
