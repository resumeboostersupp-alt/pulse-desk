// Scores the steadiest tenth of US stocks on return for the risk taken, not on
// raw return. Registered test: research/register.json, id "2026-12-01-lowvar-alpha".
//
//   node scripts/backtest-lowvar.mjs
//
// backtest-french.mjs scores the lowest-variance tenth on its raw return against
// the average of all ten tenths. The published claim is different: the same
// return with less risk. This script asks that question, exactly as registered
// before any data was read:
//
//   1. Extra return beyond market exposure ("alpha"). Each month, the tenth's
//      return above T-bills is lined up against the market's return above
//      T-bills. A straight line through those points leaves an intercept: the
//      return the market's pull does not explain. Its standard error allows
//      for neighbouring months moving together (Newey-West).
//   2. Return per unit of risk (Sharpe ratio) against the size-weighted market,
//      with the Ledoit-Wolf (2008) standard error for the difference of two
//      Sharpe ratios.
//
// PASS only if both measures are above zero by two standard errors in BOTH
// halves: 1963-07 to 1994-06 and 1994-07 to 2025-12. Stocks are weighted by
// company size. Also reported, as the entry requires: 2001-2025 alone, the
// RESVAR and BETA lowest tenths for reference, and the gain each half could
// have detected. A placebo is run too: the MOST volatile tenth, and the middle
// (fifth) tenth, which the claim says nothing good about, through the same test.
//
// Data: Kenneth French's data library (CRSP, every listed stock including those
// later delisted), downloaded once and kept under data/cache/lowvar-*.zip.
// Writes src/lib/lowvar-results.ts.
import { inflateRawSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-01-lowvar-alpha";
const BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const HALVES = [
  { id: "first", label: "First half", from: "1963-07", to: "1994-06" },
  { id: "second", label: "Second half", from: "1994-07", to: "2025-12" },
];
const RECENT = { id: "recent", label: "2001 to 2025 alone", from: "2001-01", to: "2025-12" };
const SORTS = [
  { id: "var", file: "Portfolios_Formed_on_VAR", label: "Smallest swings (total variance)" },
  { id: "resvar", file: "Portfolios_Formed_on_RESVAR", label: "Smallest swings once the market's pull is taken out (residual variance)" },
  { id: "beta", file: "Portfolios_Formed_on_BETA", label: "Least tied to the market (beta)" },
];
const MIN_MONTHS = 120;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One of the library's zipped tables as lines, downloaded once and cached. Same zip reading as backtest-french.mjs. */
async function fetchLines(file) {
  const cached = `${CACHE}lowvar-${file}_CSV.zip`;
  let zip;
  if (existsSync(cached)) {
    zip = readFileSync(cached);
  } else {
    const res = await fetch(`${BASE}${file}_CSV.zip`, { signal: AbortSignal.timeout(60000) });
    if (res.status === 429 || res.status === 403) throw new Error(`The data library refused the request (${res.status}). Stopping; not retrying.`);
    if (!res.ok) throw new Error(`The data library answered ${res.status} for ${file}.`);
    zip = Buffer.from(await res.arrayBuffer());
    if (!existsSync(CACHE)) mkdirSync(CACHE, { recursive: true });
    writeFileSync(cached, zip);
    await sleep(400);
  }
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${file} is not a zip file.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  return (method === 8 ? inflateRawSync(body) : body).toString("latin1").split(/\r?\n/);
}

/** The monthly value-weighted table as month -> ten returns (fractions), lowest tenth first. As in backtest-french.mjs. */
function tenths(lines) {
  const start = lines.findIndex((line) => /Value Weight(ed)? Returns -- Monthly/i.test(line));
  if (start < 0) throw new Error("Value-weighted monthly table not found.");
  const head = lines[start + 1].split(",").map((cell) => cell.trim());
  if (!/^Lo/.test(head.at(-10)) || !/^Hi/.test(head.at(-1))) throw new Error(`Unexpected columns: ${head.join("|")}`);
  const rows = new Map();
  for (let i = start + 2; i < lines.length; i++) {
    const cells = lines[i].split(",").map((cell) => cell.trim());
    if (!/^\d{6}$/.test(cells[0])) break;
    const values = cells.slice(-10).map(Number);
    // Missing months are marked with -99.99 or -999.
    if (cells.length !== head.length || values.some((v) => !Number.isFinite(v) || v <= -99)) continue;
    rows.set(`${cells[0].slice(0, 4)}-${cells[0].slice(4)}`, values.map((v) => v / 100));
  }
  return rows;
}

/** The monthly Fama-French factors: month -> { mkt (Mkt-RF), rf }. The annual section that follows starts with a text line, which ends the read. */
function factors(lines) {
  const start = lines.findIndex((line) => /^\s*,\s*Mkt-RF\s*,/.test(line));
  if (start < 0) throw new Error("Factor table not found.");
  const head = lines[start].split(",").map((cell) => cell.trim());
  const iM = head.indexOf("Mkt-RF");
  const iR = head.indexOf("RF");
  const rows = new Map();
  for (let i = start + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((cell) => cell.trim());
    if (!/^\d{6}$/.test(cells[0])) break;
    const mkt = Number(cells[iM]);
    const rf = Number(cells[iR]);
    if (!Number.isFinite(mkt) || !Number.isFinite(rf) || mkt <= -99 || rf <= -99) continue;
    rows.set(`${cells[0].slice(0, 4)}-${cells[0].slice(4)}`, { mkt: mkt / 100, rf: rf / 100 });
  }
  return rows;
}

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

/** Intercept of excess ~ a + b * market, with a Newey-West standard error. */
function alphaTest(ex, mkt, L) {
  const T = ex.length;
  const mx = mean(mkt);
  const my = mean(ex);
  let sxy = 0;
  let sxx = 0;
  for (let t = 0; t < T; t++) {
    sxy += (mkt[t] - mx) * (ex[t] - my);
    sxx += (mkt[t] - mx) ** 2;
  }
  const beta = sxy / sxx;
  const alpha = my - beta * mx;
  const e = ex.map((y, t) => y - alpha - beta * mkt[t]);
  // V = (X'X/T)^-1 S (X'X/T)^-1 / T, with X = [1, market].
  const S = hac(e.map((u, t) => [u, u * mkt[t]]), L);
  const q = [[1, mx], [mx, mean(mkt.map((m) => m * m))]];
  const det = q[0][0] * q[1][1] - q[0][1] * q[1][0];
  const inv = [[q[1][1] / det, -q[0][1] / det], [-q[1][0] / det, q[0][0] / det]];
  const row = inv[0];
  const varA = (row[0] * (S[0][0] * row[0] + S[0][1] * row[1]) + row[1] * (S[1][0] * row[0] + S[1][1] * row[1])) / T;
  const se = Math.sqrt(varA);
  return { alpha, se, t: alpha / se, beta, needed: 2 * se };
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

/** Both measures for one tenth over one stretch of months. */
function score(sortRows, tenth, fac, period) {
  const months = [...sortRows.keys()].filter((m) => m >= period.from && m <= period.to && fac.has(m)).sort();
  if (months.length < MIN_MONTHS) return { period: period.id, label: period.label, from: period.from, to: period.to, months: months.length, tooFew: true };
  const ex = months.map((m) => sortRows.get(m)[tenth] - fac.get(m).rf);
  const mkt = months.map((m) => fac.get(m).mkt);
  const L = lagFor(months.length);
  const a = alphaTest(ex, mkt, L);
  const s = sharpeTest(ex, mkt, L);
  const sd = (list) => Math.sqrt(list.reduce((acc, x) => acc + (x - mean(list)) ** 2, 0) / (list.length - 1));
  return {
    period: period.id,
    label: period.label,
    from: months[0],
    to: months.at(-1),
    months: months.length,
    lag: L,
    // Monthly figures; the yearly ones are x12 (returns) and x sqrt(12) (Sharpe ratios).
    excessReturn: mean(ex),
    marketExcessReturn: mean(mkt),
    swing: sd(ex),
    marketSwing: sd(mkt),
    alpha: { mean: a.alpha, se: a.se, t: a.t, beta: a.beta, needed: a.needed, yearly: 12 * a.alpha, neededYearly: 12 * a.needed },
    sharpe: { mean: s.diff, se: s.se, t: s.t, tenth: s.sharpe, market: s.marketSharpe, needed: s.needed, yearlyDiff: Math.sqrt(12) * s.diff, neededYearly: Math.sqrt(12) * s.needed },
    tooFew: false,
  };
}

const bothPass = (r) => !r.tooFew && r.alpha.t >= 2 && r.sharpe.t >= 2;
const verdictOf = (halves) => (halves.some((h) => h.tooFew) ? "too few" : halves.every(bothPass) ? "PASS" : "no pass");

// --- Run ---
const fac = factors(await fetchLines("F-F_Research_Data_Factors"));
const results = [];
let note = "";
for (const sort of SORTS) {
  const lines = await fetchLines(sort.file);
  if (!note) note = lines[0].trim();
  const rows = tenths(lines);
  const run = (tenth) => ({ halves: HALVES.map((p) => score(rows, tenth, fac, p)), recent: score(rows, tenth, fac, RECENT) });
  const low = run(0);
  results.push({ id: sort.id, label: sort.label, file: sort.file, tenth: "lowest", ...low, verdict: verdictOf(low.halves) });
  if (sort.id === "var") {
    for (const [tenth, name] of [[9, "highest"], [4, "middle (fifth)"]]) {
      const p = run(tenth);
      results.push({ id: `var-placebo-${tenth + 1}`, label: `Placebo: the ${name} tenth by total variance`, file: sort.file, tenth: name, ...p, verdict: verdictOf(p.halves) });
    }
  }
}
const main = results.find((r) => r.id === "var");
const verdict = main.verdict;
const pass = verdict === "PASS";
const dataTo = [...fac.keys()].sort().at(-1);

const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: "2026-12-01",
  source: BASE,
  note,
  factorsTo: dataTo,
  method: {
    alpha: "Monthly return above T-bills regressed on the market's return above T-bills; the intercept, with a Newey-West standard error (Bartlett weights, lag floor(4(T/100)^(2/9))).",
    sharpe: "Sharpe ratio of the tenth minus the size-weighted market's, monthly, with the Ledoit-Wolf (2008) delta-method standard error using the same Bartlett-kernel long-run covariance (no prewhitening).",
    needed: "Twice the standard error: the smallest gain that half could have shown at two standard errors.",
    passRule: "PASS: both measures 2 SE in both halves.",
  },
  verdict,
  pass,
  label: `no extra return; risk ${pass ? "passed" : "not shown"}`,
  main,
  recent2001: main.recent,
  reference: results.filter((r) => r.id === "resvar" || r.id === "beta"),
  placebos: results.filter((r) => r.id.startsWith("var-placebo")),
};

const header = `// Generated by \`node scripts/backtest-lowvar.mjs\` (register id ${REGISTER_ID}). Do not edit by hand.
export type LowvarMeasure = { mean: number; se: number; t: number; needed: number; neededYearly: number };
export type LowvarPeriod = { period: string; label: string; from: string; to: string; months: number; tooFew: boolean; lag?: number; excessReturn?: number; marketExcessReturn?: number; swing?: number; marketSwing?: number; alpha?: LowvarMeasure & { beta: number; yearly: number }; sharpe?: LowvarMeasure & { tenth: number; market: number; yearlyDiff: number } };
export type LowvarSort = { id: string; label: string; file: string; tenth: string; halves: LowvarPeriod[]; recent: LowvarPeriod; verdict: "PASS" | "no pass" | "too few" };
export type LowvarResults = { generatedAt: string; registerId: string; registered: string; source: string; note: string; factorsTo: string; method: Record<string, string>; verdict: "PASS" | "no pass" | "too few"; pass: boolean; label: string; main: LowvarSort; recent2001: LowvarPeriod; reference: LowvarSort[]; placebos: LowvarSort[] };

export const lowvar: LowvarResults = `;
const target = fileURLToPath(new URL("../src/lib/lowvar-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);

const pc = (x, d = 2) => `${x >= 0 ? "+" : "-"}${Math.abs(100 * x).toFixed(d)}%`;
const line = (p) =>
  p.tooFew
    ? `    ${p.label.padEnd(20)} ${p.months} months: too few`
    : `    ${p.label.padEnd(20)} ${p.from}..${p.to} (${p.months} mo, lag ${p.lag})  alpha ${pc(p.alpha.yearly)}/yr t ${p.alpha.t.toFixed(2)} (beta ${p.alpha.beta.toFixed(2)}, needed ${pc(p.alpha.neededYearly)}/yr)  Sharpe ${(Math.sqrt(12) * p.sharpe.tenth).toFixed(2)} vs mkt ${(Math.sqrt(12) * p.sharpe.market).toFixed(2)}: diff ${p.sharpe.yearlyDiff.toFixed(3)}/yr t ${p.sharpe.t.toFixed(2)} (needed ${p.sharpe.neededYearly.toFixed(3)})`;
console.log(note);
console.log(`Register ${REGISTER_ID}. Factors through ${dataTo}. Value-weighted. Yearly figures: alpha x12, Sharpe x sqrt(12).`);
for (const r of results) {
  console.log(`\n${r.label} (${r.tenth} tenth): ${r.verdict}`);
  for (const h of r.halves) console.log(line(h));
  console.log(line(r.recent));
}
console.log(`\nVerdict for the registered test: ${verdict}. Label: "${out.label}".`);
console.log(`Wrote ${target}`);
