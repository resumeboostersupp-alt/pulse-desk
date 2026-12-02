// Register id: 2026-12-02-xasset-flip-recal (research/register.json), registered 2026-12-02
// before any result was computed. Design, faults fixed and build plan:
// research/cross-asset-2026-12-02.md, section HINTS.
//
//   node scripts/backtest-flip-recal.mjs
//
// While the ten-month rule holds a stock index, the next month-end check turns it out if
// that month's last close is at or below L (the average of the last nine finished
// month-end closes). The chance stated on each session of a held month is
//
//   p_k = NormalCDF( ln(L / P) / (k x s60 x sqrt(left)) ),  held between 1% and 99%
//
// where s60 is the swing of the last 60 daily returns and left is the number of weekdays
// to the month-end check, counted from the calendar (no knowledge of future holidays).
//
// STAGE 1 (seen data only): one factor k is fitted on the 49 US industries and 21 funds
// already read in 2026-12-01-check-flip-chance, together with a frozen band table T. The
// fitted record is printed with its sha256 BEFORE any foreign session is built.
// STAGE 2 (fresh data): the frozen k is scored on 23 foreign stock indexes. First a
// placebo with a shock shared across markets checks the size of the calibration tests
// and prints the smallest detectable effects; only then are real outcomes read.
//
// PASS needs, in both halves (check month before / from 2009-07): calibration not
// rejected AND the observed-to-stated ratio shown to lie within 0.67-1.5; a gain of 2 SE
// over an expanding foreign band table; plus a gain over k = 1, the placebo gate, k not at
// a grid edge, and the ratio within 0.67-1.5 on the strictly unseen arm.
// Reads only cached files (no network). Writes src/lib/flip-recal-results.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as X from "./xasset-hints-lib.mjs";

const { DECIDING, DEVELOPED, EMERGING, ETF_SEEN, SPLIT_M, ETF_M, monthNum, monthStr, mean, sdOf, f, pc, normCdf, clusterStat, seeded } = X;
const at = (p) => new URL(p, import.meta.url).href;
const { PORTFOLIO_ASSETS, dailySwing, nextExitLevel, monthEndCheck } = await import(at("../src/lib/portfolio.ts"));
const REGISTER_ID = "2026-12-02-xasset-flip-recal";
const register = JSON.parse(readFileSync(`${X.ROOT}research/register.json`, "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!register) throw new Error("The registered entry is missing from research/register.json. Stop.");
const log = console.log;
const t0 = Date.now();

const LO = 0.01;
const HI = 0.99;
const clip = (p) => Math.min(HI, Math.max(LO, p));
const logLoss = (y, q) => -(y ? Math.log(q) : Math.log(1 - q));
const SWING_DAYS = 60;
const DIST_BANDS = ["0-1% above L", "1-2% above L", "2-4% above L", "4-8% above L", "8%+ above L"];
const LEFT_BANDS = ["1-7 weekdays left", "8-14 weekdays left", "15+ weekdays left"];
const distBand = (d) => (d <= 0 ? 5 : d < 0.01 ? 0 : d < 0.02 ? 1 : d < 0.04 ? 2 : d < 0.08 ? 3 : 4);
const leftBand = (n) => (n <= 7 ? 0 : n <= 14 ? 1 : 2);
const K_GRID = Array.from({ length: 141 }, (_, i) => Number((0.5 + 0.005 * i).toFixed(3)));
const MU_GRID = Array.from({ length: 101 }, (_, i) => Number((0.00001 * i).toFixed(5)));
const RELI_BINS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9];
const RELI_LABELS = ["1-2", "2-5", "5-10", "10-20", "20-30", "30-50", "50-70", "70-90", "90-99"];
const reliBin = (p) => {
  let b = 0;
  for (let i = 0; i < RELI_BINS.length; i++) if (p >= RELI_BINS[i] - 1e-12) b = i;
  return b;
};
const leftCache = new Map();
const weekdaysLeft = (day) => {
  let v = leftCache.get(day);
  if (v === undefined) leftCache.set(day, (v = X.weekdaysLeft(day, monthEndCheck)));
  return v;
};
log(`Register ${REGISTER_ID} (registered ${register.registered}). No network; cached files only.`);
// Hand-checked weekday counts, including dates before 1970 (the industries start in 1926).
for (const [day, want] of [["1960-01-04", 19], ["1969-12-01", 22], ["2007-01-04", 19], ["2026-11-27", 1]]) {
  if (weekdaysLeft(day) !== want) throw new Error(`weekdays left from ${day} is ${weekdaysLeft(day)}, not ${want}. Stop.`);
}

// ================================================================ STAGE 1: seen data only
// S1: the 49 industries exactly as industryTable() in backtest-flip-chance.mjs; S2: the 21 funds' adjusted closes.
const s1File = "flip-chance-49_Industry_Portfolios_daily.zip";
const stage1Inputs = [X.checkedHash(s1File, false)];
function industryTable(lines) {
  const title = lines.findIndex((l) => /Average Value Weighted Returns/i.test(l));
  if (title < 0) throw new Error("Value-weighted table not found.");
  const headAt = lines.findIndex((l, i) => i > title && /^\s*,/.test(l));
  const names = lines[headAt].split(",").slice(1).map((c) => c.trim());
  const dates = [];
  const rows = [];
  for (let i = headAt + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) break;
    if (cells[0] > "20251231") break; // the registered sample ends 2025-12
    dates.push(`${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`);
    rows.push(cells.slice(1).map(Number));
  }
  return { names, dates, rows };
}
const table = industryTable(X.zipText(`${X.CACHE}${s1File}`).split(/\r?\n/));
const S1 = table.names.map((name, i) => {
  const r = table.rows.map((row) => row[i]);
  let start = 0;
  r.forEach((x, t) => {
    if (!Number.isFinite(x) || x <= -99) start = t + 1;
  });
  const closes = [];
  let lv = 1;
  for (let t = start; t < r.length; t++) closes.push((lv *= 1 + (Number.isFinite(r[t]) && r[t] > -99 ? r[t] / 100 : 0)));
  return { name, dates: table.dates.slice(start), closes };
});
const NINE = PORTFOLIO_ASSETS.map(([s]) => s);
const R2 = "QQQ DIA MDY EWJ EWG EWU EWC EWA LQD HYG SLV USO".split(" ");
const S2 = [...NINE, ...R2].map((symbol) => {
  const file = `flip-chance-yahoo-${symbol}.json`;
  stage1Inputs.push(X.checkedHash(file, false));
  const rows = JSON.parse(readFileSync(`${X.CACHE}${file}`, "utf8")).filter(([d]) => d <= X.LAST_DAY);
  return { name: symbol, dates: rows.map((r) => r[0]), closes: rows.map((r) => r[1]) };
});
log(`\nSTAGE 1 inputs (seen): ${S1.length} industries ${table.dates[0]}..${table.dates.at(-1)}; ${S2.length} funds to ${S2[0].dates.at(-1)}.`);

/** Indexes of the last session of each finished month (copied from backtest-flip-chance.mjs). */
function monthEnds(dates) {
  const ends = [];
  for (let i = 0; i + 1 < dates.length; i++) if (dates[i + 1].slice(0, 7) !== dates[i].slice(0, 7)) ends.push(i);
  return ends;
}
function scorableRange(seriesList) {
  let first = Infinity;
  let last = -Infinity;
  for (const s of seriesList) {
    const ends = monthEnds(s.dates);
    if (ends.length < 11) continue;
    first = Math.min(first, monthNum(s.dates[ends[10]]));
    last = Math.max(last, monthNum(s.dates[ends.at(-1)]));
  }
  return { first, last, split: first + Math.floor((last - first + 1) / 2) };
}
/** Copy of sessions() from backtest-flip-chance.mjs, changed only in that left = weekdays to monthEndCheck; P > L kept. */
function sessionsSeen(seriesList) {
  const rec = { month: [], band: [], lb: [], y: [], lnLP: [], s60: [], left: [] };
  let skipped = 0;
  let heldMonths = 0;
  seriesList.forEach((s) => {
    const c = s.closes;
    const ends = monthEnds(s.dates);
    for (let j = 9; j + 1 < ends.length; j++) {
      const mThis = monthNum(s.dates[ends[j]]);
      const mNext = monthNum(s.dates[ends[j + 1]]);
      if (mNext !== mThis + 1) continue;
      const tenEnds = ends.slice(j - 9, j + 1).map((e) => c[e]);
      const line = mean(tenEnds);
      if (!(c[ends[j]] > line)) continue;
      const L = nextExitLevel(tenEnds);
      const y = c[ends[j + 1]] <= L ? 1 : 0;
      heldMonths++;
      for (let t = ends[j] + 1; t < ends[j + 1]; t++) {
        const left = weekdaysLeft(s.dates[t]);
        const s60 = dailySwing(c, t, SWING_DAYS);
        if (s60 == null || !(s60 > 0) || left <= 0) {
          skipped++;
          continue;
        }
        const band = distBand(c[t] / L - 1);
        if (band === 5) continue;
        rec.month.push(mNext);
        rec.band.push(band);
        rec.lb.push(leftBand(left));
        rec.y.push(y);
        rec.lnLP.push(Math.log(L / c[t]));
        rec.s60.push(s60);
        rec.left.push(left);
      }
    }
  });
  return { rec, skipped, heldMonths };
}
const seen = [
  { id: "S1", label: "49 US industries (seen)", ...sessionsSeen(S1), range: scorableRange(S1) },
  { id: "S2", label: "21 funds (seen)", ...sessionsSeen(S2), range: scorableRange(S2) },
];
for (const s of seen) log(`  ${s.label}: ${s.rec.y.length} sessions above L in ${s.heldMonths} held series-months (${s.skipped} skipped: no 60-day swing or no weekday left); halves split at ${monthStr(s.range.split)}.`);

const zOf = (rec, i) => rec.lnLP[i] / (rec.s60[i] * Math.sqrt(rec.left[i]));
function meanLL(rec, pf) {
  let s = 0;
  for (let i = 0; i < rec.y.length; i++) s += logLoss(rec.y[i], pf(i));
  return s / rec.y.length;
}
const J = (pf) => 0.5 * meanLL(seen[0].rec, (i) => pf(seen[0].rec, i)) + 0.5 * meanLL(seen[1].rec, (i) => pf(seen[1].rec, i));
const jCurve = K_GRID.map((k) => ({ k, J: J((rec, i) => clip(normCdf(zOf(rec, i) / k))) }));
let kStar = null;
let bestJ = Infinity;
for (const p of jCurve) if (p.J <= bestJ) ((bestJ = p.J), (kStar = p.k)); // tie: the larger k
const kAtEdge = kStar === K_GRID[0] || kStar === K_GRID.at(-1);

// Frozen band table T over S1 and S2 together.
const Tcells = Array.from({ length: 15 }, (_, c) => ({ band: DIST_BANDS[Math.floor(c / 3)], left: LEFT_BANDS[c % 3], sessions: 0, flips: 0, rate: 0 }));
for (const s of seen) for (let i = 0; i < s.rec.y.length; i++) {
  const c = Tcells[s.rec.band[i] * 3 + s.rec.lb[i]];
  c.sessions++;
  c.flips += s.rec.y[i];
}
for (const c of Tcells) c.rate = clip(c.sessions ? c.flips / c.sessions : 0.5);

// Variant D (drift) and variant P (two-parameter logistic recalibration of logit(F1)), fitted on S1/S2 by the same J.
const muCurve = MU_GRID.map((mu) => ({ mu, J: J((rec, i) => clip(normCdf((rec.lnLP[i] - mu * rec.left[i]) / (rec.s60[i] * Math.sqrt(rec.left[i]))))) }));
let muStar = null;
let bestMu = Infinity;
for (const p of muCurve) if (p.J <= bestMu) ((bestMu = p.J), (muStar = p.mu));
const logit = (p) => Math.log(p / (1 - p));
function fitLogistic() {
  let a = 0;
  let b = 1;
  const data = seen.map((s) => ({ w: 0.5 / s.rec.y.length, x: s.rec.y.map((_, i) => logit(clip(normCdf(zOf(s.rec, i))))), y: s.rec.y }));
  for (let it = 0; it < 50; it++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    for (const d of data) for (let i = 0; i < d.y.length; i++) {
      const q = 1 / (1 + Math.exp(-(a + b * d.x[i])));
      const r = (q - d.y[i]) * d.w;
      const v = q * (1 - q) * d.w;
      g0 += r;
      g1 += r * d.x[i];
      h00 += v;
      h01 += v * d.x[i];
      h11 += v * d.x[i] * d.x[i];
    }
    const det = h00 * h11 - h01 * h01;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return { a, b };
}
const pFit = fitLogistic();
const pJ = J((rec, i) => clip(1 / (1 + Math.exp(-(pFit.a + pFit.b * logit(clip(normCdf(zOf(rec, i)))))))));

const perSample = seen.map((s) => {
  const halves = [0, 1].map((h) => {
    const idx = s.rec.y.map((_, i) => i).filter((i) => (s.rec.month[i] < s.range.split ? 0 : 1) === h);
    return {
      half: h === 0 ? "first" : "second",
      sessions: idx.length,
      observedRate: mean(idx.map((i) => s.rec.y[i])),
      meanPAtKStar: mean(idx.map((i) => clip(normCdf(zOf(s.rec, i) / kStar)))),
      meanPAtK1: mean(idx.map((i) => clip(normCdf(zOf(s.rec, i))))),
    };
  });
  return { sample: s.id, label: s.label, split: monthStr(s.range.split), sessions: s.rec.y.length, heldSeriesMonths: s.heldMonths, halves };
});

const frozenText = JSON.stringify({
  registerId: REGISTER_ID,
  kStar,
  kAtEdge,
  grid: { from: K_GRID[0], to: K_GRID.at(-1), step: 0.005, points: K_GRID.length },
  jCurve,
  T: Tcells,
  perSample,
  variants: { D: { muStar, J: bestMu, grid: "0 to 0.0010 step 0.00001" }, P: { a: pFit.a, b: pFit.b, J: pJ } },
  inputs: stage1Inputs,
});
const frozenSha = X.sha256Text(frozenText);
const frozen = JSON.parse(frozenText); // Stage 2 reads k* and T only from this frozen record.
log(`\nSTAGE 1 RESULT (frozen before any foreign session is built):`);
log(`  k* = ${frozen.kStar.toFixed(3)} (grid 0.500..1.200; ${kAtEdge ? "AT A GRID EDGE -> VOID" : "not at a grid edge"}); J(k*) = ${bestJ.toFixed(6)}, J(1) = ${jCurve.find((p) => p.k === 1).J.toFixed(6)}.`);
log(`  sha256 of the frozen record: ${frozenSha}`);
for (const s of perSample) for (const h of s.halves) log(`  ${s.label} ${h.half} half: ${h.sessions} sessions; mean stated at k* ${pc(h.meanPAtKStar, 2)}, at k=1 ${pc(h.meanPAtK1, 2)}, observed ${pc(h.observedRate, 2)}.`);
log(`  Frozen band table T (flip rate per cell, S1+S2): ${frozen.T.map((c) => `${c.band}/${c.left.split(" ")[0]} ${pc(c.rate, 2)} of ${c.sessions}`).join("; ")}.`);
log(`  Variant D drift mu* = ${muStar} per weekday (J ${bestMu.toFixed(6)}); variant P a = ${pFit.a.toFixed(4)}, b = ${pFit.b.toFixed(4)} (J ${pJ.toFixed(6)}).`);

const target = fileURLToPath(new URL("../src/lib/flip-recal-results.ts", import.meta.url));
const NULLABLE = new Set(["z", "zL", "R", "seR", "lo", "hi", "observedRate", "meanF", "meanF1", "meanT", "meanE", "mean", "se", "t", "rate", "indexMonthRate", "meanForecastOnMisses", "meanEOnMisses", "meanStated", "observed", "smallestDetectable", "medianSigma"]);
function writeResults(out) {
  const type = X.tsType(out, NULLABLE);
  const text = `// Generated by \`node scripts/backtest-flip-recal.mjs\`. Do not edit by hand.\n/** Results of register entry ${REGISTER_ID}. Chances are fractions (0.05 = 5 in 100); gains are log-loss nats per session (positive = the frozen formula did better); SEs are calendar-month clustered. */\nexport type FlipRecal = ${type};\n\nexport const flipRecal: FlipRecal = ${JSON.stringify(out, null, 1)};\n`;
  writeFileSync(target, text);
  return text.length;
}
const stage1Out = { kStar: frozen.kStar, kAtEdge, frozenRecordSha256: frozenSha, jCurve: frozen.jCurve, T: frozen.T, perSample: frozen.perSample, variants: frozen.variants, inputs: stage1Inputs, note: "Stage 1 is written into this results file rather than data/cache/xasset-flip-k.json (this build may write only its named files); the sha256 is of the exact JSON text Stage 2 parsed k* and T from." };
if (kAtEdge) {
  const n = writeResults({ generatedAt: new Date().toISOString(), registerId: REGISTER_ID, registered: register.registered, verdict: "VOID", pass: false, voidReason: "k* is at a grid edge.", stage1: stage1Out });
  log(`VERDICT: VOID (k* at a grid edge). No foreign session was built. Wrote ${target} (${n} bytes).`);
  process.exit(0);
}

// ================================================================ STAGE 2: build the foreign sessions (outcomes not read yet)
const idxManifestSha = X.sha256Of(`${X.CACHE}xasset-idx-manifest.json`);
const records = DECIDING.map((s) => X.loadIndex(s));
log(`\nSTAGE 2. All 23 index files match their sha256 in xasset-idx-manifest.json (manifest sha256 ${idxManifestSha}).`);

/** Held months and their scored sessions for a set of records; the check close is kept aside, not compared yet. */
function buildHeld(recs, { minSwing = 0 } = {}) {
  const months = [];
  const sk = { noSwing: 0, noLeft: 0, belowL: 0, stale: 0 };
  recs.forEach((rec, ri) => {
    rec.segments.forEach((seg) => {
      const ends = [];
      for (let t = 0; t < seg.dates.length; t++) if (t + 1 === seg.dates.length || seg.dates[t + 1].slice(0, 7) !== seg.dates[t].slice(0, 7)) ends.push(t);
      for (let j = 9; j + 1 < ends.length; j++) {
        const mThis = monthNum(seg.dates[ends[j]]);
        const mNext = monthNum(seg.dates[ends[j + 1]]);
        if (mNext !== mThis + 1) continue;
        const tenEnds = ends.slice(j - 9, j + 1).map((e) => seg.closes[e]);
        if (!(seg.closes[ends[j]] > mean(tenEnds))) continue;
        if (rec.staleMonths.has(mNext)) {
          sk.stale++;
          continue;
        }
        const L = nextExitLevel(tenEnds);
        const hm = { ri, mCheck: mNext, L, logEj: Math.log(seg.closes[ends[j]]), seg, tStart: ends[j] + 1, tEnd: ends[j + 1], checkClose: seg.closes[ends[j + 1]], sessions: [] };
        for (let t = ends[j] + 1; t < ends[j + 1]; t++) {
          const s60 = dailySwing(seg.closes, t, SWING_DAYS);
          if (s60 == null || !(s60 > 0) || s60 < minSwing) {
            sk.noSwing++;
            continue;
          }
          const P = seg.closes[t];
          if (!(P / L - 1 > 0)) {
            sk.belowL++;
            continue;
          }
          const left = weekdaysLeft(seg.dates[t]);
          if (left <= 0) {
            sk.noLeft++;
            continue;
          }
          const band = distBand(P / L - 1);
          hm.sessions.push({ t, pos: t - ends[j], date: seg.dates[t], lnLP: Math.log(L / P), s60, left, leftReal: ends[j + 1] - t, band, lb: leftBand(left), cell: band * 3 + leftBand(left) });
        }
        if (hm.sessions.length) months.push(hm);
      }
    });
  });
  return { months, skipped: sk };
}
const held = buildHeld(records);
const HM = held.months;
// Flatten sessions.
const S = [];
HM.forEach((hm, hid) => hm.sessions.forEach((s) => S.push({ ...s, hid, ri: hm.ri, m: hm.mCheck, half: hm.mCheck < SPLIT_M ? 0 : 1 })));
const N = S.length;
const F = new Float64Array(N);
const F1 = new Float64Array(N);
const TT = new Float64Array(N);
for (let i = 0; i < N; i++) {
  const s = S[i];
  F[i] = clip(normCdf(s.lnLP / (frozen.kStar * s.s60 * Math.sqrt(s.left))));
  F1[i] = clip(normCdf(s.lnLP / (s.s60 * Math.sqrt(s.left))));
  TT[i] = frozen.T[s.cell].rate;
}
const halfIdx = [0, 1].map((h) => S.map((_, i) => i).filter((i) => S[i].half === h));
const allIdx = S.map((_, i) => i);
const shapeHalf = (idx) => ({ sessions: idx.length, indexMonths: new Set(idx.map((i) => S[i].hid)).size, calendarMonths: new Set(idx.map((i) => S[i].m)).size });
const shapes = { H1: shapeHalf(halfIdx[0]), H2: shapeHalf(halfIdx[1]), whole: shapeHalf(allIdx), unseen: shapeHalf(allIdx.filter((i) => !(ETF_SEEN.includes(DECIDING[S[i].ri]) && S[i].m >= ETF_M))), preEtf: shapeHalf(allIdx.filter((i) => S[i].m < ETF_M)), skipped: held.skipped, perIndex: DECIDING.map((name, ri) => ({ index: name, indexMonths: HM.filter((h) => h.ri === ri).length, sessions: S.filter((s) => s.ri === ri).length })) };
log("SHAPE (no outcome read): scored sessions (held months, price above L, a 60-day swing, at least one weekday left).");
for (const k of ["H1", "H2", "whole", "unseen", "preEtf"]) log(`  ${k.padEnd(6)} ${shapes[k].sessions} sessions in ${shapes[k].indexMonths} index-months across ${shapes[k].calendarMonths} calendar months.`);
log(`  Skipped: ${JSON.stringify(held.skipped)}. Per index: ${shapes.perIndex.map((p) => `${p.index} ${p.indexMonths}`).join(", ")}.`);

// ---------------------------------------------------------------- scoring helpers
function byMonthSum(idx, val) {
  const map = new Map();
  for (const i of idx) {
    const x = map.get(S[i].m);
    const v = val(i);
    if (x) {
      x.s += v;
      x.n++;
    } else map.set(S[i].m, { s: v, n: 1 });
  }
  return map;
}
/** Calibration of forecast array p against outcomes y over session list idx: Spiegelhalter z, in-the-large zL, R with month-clustered SE. */
function calib(idx, p, y) {
  if (!idx.length) return { sessions: 0, months: 0, meanStated: null, observed: null, z: null, zL: null, R: null, seR: null, lo: null, hi: null, within: false };
  const a = new Map();
  const b = new Map();
  const Y = new Map();
  const P = new Map();
  for (const i of idx) {
    const m = S[i].m;
    a.set(m, (a.get(m) ?? 0) + (y[i] - p[i]) * (1 - 2 * p[i]));
    b.set(m, (b.get(m) ?? 0) + (y[i] - p[i]));
    Y.set(m, (Y.get(m) ?? 0) + y[i]);
    P.set(m, (P.get(m) ?? 0) + p[i]);
  }
  const M = a.size;
  const av = [...a.values()];
  const bv = [...b.values()];
  const z = Math.sqrt(M) * sdOf(av) > 0 ? av.reduce((s, x) => s + x, 0) / (Math.sqrt(M) * sdOf(av)) : null;
  const zL = Math.sqrt(M) * sdOf(bv) > 0 ? bv.reduce((s, x) => s + x, 0) / (Math.sqrt(M) * sdOf(bv)) : null;
  const sY = [...Y.values()].reduce((s, x) => s + x, 0);
  const sP = [...P.values()].reduce((s, x) => s + x, 0);
  const R = sY / sP;
  let v = 0;
  for (const m of Y.keys()) v += (Y.get(m) - R * P.get(m)) ** 2;
  const seR = M > 1 ? Math.sqrt((M / (M - 1)) * v) / sP : null;
  const lo = seR == null ? null : R - 2 * seR;
  const hi = seR == null ? null : R + 2 * seR;
  return { sessions: idx.length, months: M, meanStated: sP / idx.length, observed: sY / idx.length, z, zL, R, seR, lo, hi, within: lo != null && lo >= 0.67 && hi <= 1.5 };
}
const gainStat = (idx, q, p, y) => clusterStat(byMonthSum(idx, (i) => logLoss(y[i], q[i]) - logLoss(y[i], p[i])));
/** Expanding foreign table: cell rate from sessions in strictly earlier check months (pooled), T below 30 earlier sessions. */
function expandE(y) {
  const E = new Float64Array(N);
  const order = allIdx.slice().sort((a, b) => S[a].m - S[b].m || a - b);
  const cn = new Array(15).fill(0);
  const cf = new Array(15).fill(0);
  let fallbacks = 0;
  for (let g = 0; g < N; ) {
    let h = g;
    while (h < N && S[order[h]].m === S[order[g]].m) h++;
    for (let k = g; k < h; k++) {
      const i = order[k];
      const c = S[i].cell;
      if (cn[c] >= 30) E[i] = clip(cf[c] / cn[c]);
      else {
        E[i] = frozen.T[c].rate;
        fallbacks++;
      }
    }
    for (let k = g; k < h; k++) {
      const i = order[k];
      cn[S[i].cell]++;
      cf[S[i].cell] += y[i];
    }
    g = h;
  }
  return { E, fallbacks };
}

// ================================================================ placebo: correlated-shock size check (before real outcomes)
const REPS = 200;
const allDates = [...new Set(records.flatMap((r) => r.segments.flatMap((s) => s.dates)))].sort();
const dateIdx = new Map(allDates.map((d, i) => [d, i]));
const gauss = (random) => Math.sqrt(-2 * Math.log(Math.max(random(), 1e-300))) * Math.cos(2 * Math.PI * random());
log(`\nPLACEBO (size check of the clustered calibration tests): ${REPS} replicates, mulberry32 seed 5201, one stream; a common normal shock per calendar date (${allDates.length} dates) with weight sqrt(0.5), plus a fresh normal per session.`);
const rnd = seeded(5201);
const pSim = new Float64Array(N);
const ySim = new Float64Array(N);
const repStats = [[], []];
const sessStart = [];
{
  let k = 0;
  HM.forEach((hm) => {
    sessStart.push(k);
    k += hm.sessions.length;
  });
}
const kS = frozen.kStar;
for (let rep = 0; rep < REPS; rep++) {
  const g = new Float64Array(allDates.length);
  for (let d = 0; d < allDates.length; d++) g[d] = gauss(rnd);
  HM.forEach((hm, hid) => {
    const sigma = hm.sessions[0].s60;
    const lnL = Math.log(hm.L);
    let logP = hm.logEj;
    let q = 0;
    const base = sessStart[hid];
    for (let t = hm.tStart; t <= hm.tEnd; t++) {
      const e = gauss(rnd);
      logP += kS * sigma * (Math.SQRT1_2 * g[dateIdx.get(hm.seg.dates[t])] + Math.SQRT1_2 * e);
      if (q < hm.sessions.length && hm.sessions[q].t === t) {
        pSim[base + q] = clip(normCdf((lnL - logP) / (kS * sigma * Math.sqrt(hm.sessions[q].left))));
        q++;
      }
    }
    const yy = logP <= lnL ? 1 : 0;
    for (let q2 = 0; q2 < hm.sessions.length; q2++) ySim[base + q2] = yy;
  });
  const { E } = expandE(ySim);
  for (const h of [0, 1]) {
    const c = calib(halfIdx[h], pSim, ySim);
    const gE = gainStat(halfIdx[h], E, pSim, ySim);
    repStats[h].push({ z: c.z, zL: c.zL, R: c.R, seR: c.seR, outside: !c.within, gE: gE.mean, gEse: gE.se });
  }
}
const placebo = [0, 1].map((h) => {
  const r = repStats[h];
  const share = (fn) => r.filter(fn).length / r.length;
  const res = {
    half: h === 0 ? "H1" : "H2",
    replicates: r.length,
    shareAbsZOver2: share((x) => x.z != null && Math.abs(x.z) >= 2),
    shareAbsZLOver2: share((x) => x.zL != null && Math.abs(x.zL) >= 2),
    shareROutside: share((x) => x.outside),
    meanZ: mean(r.map((x) => x.z)),
    sdZ: sdOf(r.map((x) => x.z)),
    meanZL: mean(r.map((x) => x.zL)),
    sdZL: sdOf(r.map((x) => x.zL)),
    meanR: mean(r.map((x) => x.R)),
    sdR: sdOf(r.map((x) => x.R)),
    seOfR: mean(r.map((x) => x.seR)),
    meanGainE: mean(r.map((x) => x.gE)),
    detectableGainE: 2 * mean(r.map((x) => x.gEse)),
  };
  res.gatePass = res.shareAbsZOver2 <= 0.08 && res.shareAbsZLOver2 <= 0.08 && res.shareROutside <= 0.3;
  res.meanRInRange = res.meanR >= 0.97 && res.meanR <= 1.03;
  log(`  ${res.half}: |z| >= 2 in ${pc(res.shareAbsZOver2)} (mean z ${f(res.meanZ, 2)}, SD ${f(res.sdZ, 2)}); |zL| >= 2 in ${pc(res.shareAbsZLOver2)} (mean ${f(res.meanZL, 2)}, SD ${f(res.sdZL, 2)}); R interval outside 0.67-1.5 in ${pc(res.shareROutside)}; mean R ${f(res.meanR, 3)} (SD ${f(res.sdR, 3)}) -> gate ${res.gatePass ? "PASSES" : "FAILS"}, mean R ${res.meanRInRange ? "inside" : "OUTSIDE"} 0.97-1.03.`);
  log(`      SMALLEST DETECTABLE: SE of R about ${f(res.seOfR, 3)} (so R must sit within about ${f(0.67 + 2 * res.seOfR, 2)}..${f(1.5 - 2 * res.seOfR, 2)} to pass the equivalence bar); detectable gain over E about ${f(res.detectableGainE, 4)} nats per session.`);
  return res;
});
const placeboPass = placebo.every((p) => p.gatePass && p.meanRInRange);
log(`  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);

const STATEMENTS = [
  "Indexes are mostly price-only (GDAXI, BVSP and NZ50 are total-return), but L and P come from the same index, so the check is self-consistent.",
  "The tracker would apply k* to stock funds' adjusted closes only (SPY, IWM, EFA, EEM, VNQ), never TLT, IEF, GLD or DBC, with left counted by the same weekday rule.",
  "World sell-offs are shared, so calendar months are the unit, not sessions; counts are shown in index-months and calendar months.",
  "Dropping a check month for being stale uses future data availability; this is data hygiene and is stated.",
];
const DEVIATIONS = [
  "Stage 1 is not written to data/cache/xasset-flip-k.json, because this build may write only its named files; the same record (k*, J curve, T with counts, per-sample means, variants) is embedded in the results file, and its sha256 is the hash of the exact JSON text Stage 2 parsed k* and T from.",
  "In the placebo, the scored sessions are the real ones (real price above L); each is scored with the simulated price, whether or not the simulated price is above L.",
  "The placebo's 'detectable G_E' uses the real distance and weekday cells with an expanding table built from simulated outcomes.",
  "The swing-shuffled formula takes one other held month per held month; a session whose position is missing in that month takes the nearest position that has a swing.",
  "Calm/stressed: a held month's swing is s60 at its first scored session; the split is the median of that index's earlier held months (strictly earlier check months); months with no earlier month are left out of both.",
  "The last finished month of each segment (2026-11 for live records) counts as a month end, since the records are cut at 2026-11-30.",
  "Reviewer fix (2026-12-02): the builder's first run counted Saturdays as weekdays for every date before 1970, so 'left' was too large on the US industries' 1926-1969 sessions and stage 1 fitted k* = 0.905. With the weekday count corrected (a rule-following fix, not a rule change), stage 1 was re-fitted and frozen before any foreign session was built; the figures here are from that corrected run.",
];
const baseOut = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: register.registered,
  claim: register.claim,
  passRule: register.passRule,
  formula: "p_k = NormalCDF( ln(L/P) / (k x s60 x sqrt(left)) ), held between 0.01 and 0.99; left = weekdays after the session's date up to and including the month's last weekday",
  inputs: { indexManifest: { file: "xasset-idx-manifest.json", sha256: idxManifestSha }, indexes: records.map((r) => ({ file: r.hash.file, sha256: r.hash.sha256, checkedAgainst: r.hash.manifest })), stage1: stage1Inputs },
  stage1: stage1Out,
  shapes,
  placebo: { replicates: REPS, seed: 5201, halves: placebo, pass: placeboPass },
};
if (!placeboPass) {
  const why = placebo.flatMap((p) => [...(p.gatePass ? [] : [`${p.half} size gate failed (|z| >= 2 in ${pc(p.shareAbsZOver2)}, |zL| >= 2 in ${pc(p.shareAbsZLOver2)}, R outside in ${pc(p.shareROutside)})`]), ...(p.meanRInRange ? [] : [`${p.half} mean placebo R ${p.meanR.toFixed(3)} outside 0.97-1.03`])]);
  const notRead = "Not computed: the run is VOID, and the entry says to fix and register again before any foreign outcome is read.";
  const n = writeResults({
    ...baseOut,
    verdict: "VOID",
    pass: false,
    voidReason: `${why.join("; ")}. Nothing is decided and no foreign outcome was read.`,
    checks: { calibrationBothHalves: null, gainOverEBothHalves: null, gainOverK1Whole: null, placeboGate: false, kNotAtEdge: !kAtEdge, unseenArmWithin: null },
    hint4: { holds: null, sentence: null },
    siteSentence: null,
    killText: register.kill,
    smallestDetectable: placebo.map((p) => ({ half: p.half, gainEFromPlacebo: p.detectableGainE, seOfRFromPlacebo: p.seOfR })),
    mustAlsoReport: {
      stage1: "k*, the J curve, and per-sample mean p at k* and k = 1 against the observed rate (seen data) are in stage1.",
      perHalfShapes: "Sessions, index-months and calendar months per half, the unseen arm and the pre-ETF arm are in shapes.",
      foreignScores: notRead,
      reliability: notRead,
      bandRates: notRead,
      unseenAndPreEtfArms: notRead,
      developedVsEmerging: notRead,
      variants: `${notRead} Variants D (mu* ${frozen.variants.D.muStar}) and P (a ${frozen.variants.P.a.toFixed(4)}, b ${frozen.variants.P.b.toFixed(4)}) were fitted on seen data in stage 1.`,
      topBandMisses: notRead,
      n225Checks: notRead,
      arms: `${notRead} FX, OIL and GOLD are labelled PARTLY SEEN.`,
      statements: STATEMENTS,
    },
    deviations: DEVIATIONS,
  });
  log(`\nVERDICT: VOID (placebo). No foreign outcome was read. Wrote ${target} (${n} bytes).`);
  process.exit(0);
}

// ================================================================ real outcomes
log("\nREAL SCORING (outcomes read only now).");
const Y = new Float64Array(N);
for (let i = 0; i < N; i++) Y[i] = HM[S[i].hid].checkClose <= HM[S[i].hid].L ? 1 : 0;
const { E, fallbacks: eFallbacks } = expandE(Y);
const Freal = new Float64Array(N);
const FD = new Float64Array(N);
const FP = new Float64Array(N);
for (let i = 0; i < N; i++) {
  const s = S[i];
  Freal[i] = clip(normCdf(s.lnLP / (kS * s.s60 * Math.sqrt(s.leftReal))));
  FD[i] = clip(normCdf((s.lnLP - frozen.variants.D.muStar * s.left) / (s.s60 * Math.sqrt(s.left))));
  FP[i] = clip(1 / (1 + Math.exp(-(frozen.variants.P.a + frozen.variants.P.b * logit(F1[i])))));
}
// Swing-shuffled formula (seed 5202).
const rnd2 = seeded(5202);
const Fshuf = new Float64Array(N);
{
  const groups = new Map();
  HM.forEach((hm, hid) => {
    const key = `${hm.ri}:${hm.mCheck < SPLIT_M ? 0 : 1}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(hid);
  });
  HM.forEach((hm, hid) => {
    const grp = groups.get(`${hm.ri}:${hm.mCheck < SPLIT_M ? 0 : 1}`);
    let other = hid;
    if (grp.length > 1) {
      const r = Math.floor(rnd2() * (grp.length - 1));
      const cand = grp.filter((x) => x !== hid);
      other = cand[r];
    }
    const os = HM[other].sessions;
    hm.sessions.forEach((s, q) => {
      let best = os[0];
      for (const o of os) if (Math.abs(o.pos - s.pos) < Math.abs(best.pos - s.pos)) best = o;
      Fshuf[sessStart[hid] + q] = clip(normCdf(s.lnLP / (kS * best.s60 * Math.sqrt(s.left))));
    });
  });
}

const forecastSet = { F, F1, T: TT, E };
function fullBlock(idx) {
  const cal = Object.fromEntries(Object.entries(forecastSet).map(([k, p]) => [k, calib(idx, p, Y)]));
  const g = (q) => {
    const s = gainStat(idx, q, F, Y);
    return { mean: s.mean, se: s.se, t: s.t, sessions: s.count, months: s.months, smallestDetectable: s.smallestDetectable };
  };
  const sh = shapeHalf(idx);
  const hint4 = clusterStat(byMonthSum(idx, (i) => F1[i] - Y[i]));
  return {
    ...sh,
    observedRate: mean(idx.map((i) => Y[i])),
    meanF: mean(idx.map((i) => F[i])),
    meanF1: mean(idx.map((i) => F1[i])),
    meanT: mean(idx.map((i) => TT[i])),
    meanE: mean(idx.map((i) => E[i])),
    calibration: cal,
    gainE: g(E),
    gainT: g(TT),
    gain1: g(F1),
    hint4: { overstatement: hint4.mean, se: hint4.se, t: hint4.t },
  };
}
const H = [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", ...fullBlock(halfIdx[h]) }));
const W = { half: "whole", ...fullBlock(allIdx) };
const prt = (b) => {
  log(`  ${b.half}: ${b.sessions} sessions, ${b.indexMonths} index-months, ${b.calendarMonths} calendar months; observed flip rate ${pc(b.observedRate, 2)}; mean stated F ${pc(b.meanF, 2)}, F1 ${pc(b.meanF1, 2)}, T ${pc(b.meanT, 2)}, E ${pc(b.meanE, 2)}.`);
  for (const [k, c] of Object.entries(b.calibration)) log(`      ${k.padEnd(2)} z ${f(c.z, 2)}, zL ${f(c.zL, 2)}, R ${f(c.R, 3)} (2 SE interval ${f(c.lo, 3)}..${f(c.hi, 3)}${c.within ? ", inside 0.67-1.5" : ", NOT inside 0.67-1.5"})`);
  for (const [k, g] of [["G_E (vs expanding foreign table)", b.gainE], ["G_T (vs frozen US table)", b.gainT], ["G_1 (vs k = 1)", b.gain1]]) log(`      ${k}: ${f(g.mean, 5)} nats/session, SE ${f(g.se, 5)}, t ${f(g.t, 2)}, smallest detectable ${f(g.smallestDetectable, 5)}`);
  log(`      hint-4: mean(F1) - observed ${pc(b.hint4.overstatement, 2)}, SE ${pc(b.hint4.se, 2)}, t ${f(b.hint4.t, 2)}`);
};
H.forEach(prt);
prt(W);
log(`  Expanding table fell back to T for ${eFallbacks} sessions (cell with fewer than 30 earlier sessions).`);

const arm = (filter) => {
  const idx = allIdx.filter(filter);
  return { halves: [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", ...shapeHalf(idx.filter((i) => S[i].half === h)), F: calib(idx.filter((i) => S[i].half === h), F, Y), gainE: gainStat(idx.filter((i) => S[i].half === h), E, F, Y) })), whole: { ...shapeHalf(idx), F: calib(idx, F, Y), gainE: gainStat(idx, E, F, Y) } };
};
const unseen = arm((i) => !(ETF_SEEN.includes(DECIDING[S[i].ri]) && S[i].m >= ETF_M));
const preEtf = arm((i) => S[i].m < ETF_M);
const developed = arm((i) => DEVELOPED.includes(DECIDING[S[i].ri]));
const emerging = arm((i) => EMERGING.includes(DECIDING[S[i].ri]));
for (const [name, a] of [["Strictly unseen arm", unseen], ["Pre-ETF arm (before 1996-04)", preEtf], ["Developed", developed], ["Emerging", emerging]]) log(`  ${name}: whole R ${f(a.whole.F.R, 3)} (${f(a.whole.F.lo, 3)}..${f(a.whole.F.hi, 3)}), z ${f(a.whole.F.z, 2)}, zL ${f(a.whole.F.zL, 2)}, G_E t ${f(a.whole.gainE.t, 2)}; ${a.whole.sessions} sessions, ${a.whole.indexMonths} index-months, ${a.whole.calendarMonths} calendar months.`);

// Reliability table for F.
const sigmaOf = HM.map((hm) => hm.sessions[0].s60);
const regime = HM.map((hm, hid) => {
  const earlier = HM.filter((o) => o.ri === hm.ri && o.mCheck < hm.mCheck).map((o, k) => o.sessions[0].s60);
  if (!earlier.length) return null;
  return sigmaOf[hid] > X.median(earlier) ? "stressed" : "calm";
});
function reliability(idx) {
  const bins = RELI_LABELS.map((label) => ({ bin: label, sessions: 0, flips: 0, sumF: 0, hm: new Set(), cm: new Set() }));
  for (const i of idx) {
    const b = bins[reliBin(F[i])];
    b.sessions++;
    b.flips += Y[i];
    b.sumF += F[i];
    b.hm.add(S[i].hid);
    b.cm.add(S[i].m);
  }
  return bins.map((b) => ({ bin: b.bin, sessions: b.sessions, indexMonths: b.hm.size, calendarMonths: b.cm.size, meanStated: b.sessions ? b.sumF / b.sessions : null, observedRate: b.sessions ? b.flips / b.sessions : null }));
}
const reliabilityTable = {
  all: reliability(allIdx),
  H1: reliability(halfIdx[0]),
  H2: reliability(halfIdx[1]),
  calm: reliability(allIdx.filter((i) => regime[S[i].hid] === "calm")),
  stressed: reliability(allIdx.filter((i) => regime[S[i].hid] === "stressed")),
  unclassifiedSessions: allIdx.filter((i) => regime[S[i].hid] == null).length,
};
log("  Reliability of F (whole period): " + reliabilityTable.all.map((b) => `${b.bin}: ${pc(b.meanStated, 1)} stated vs ${pc(b.observedRate, 1)} seen (${b.indexMonths} index-months, ${b.calendarMonths} cal. months)`).join("; "));
log("  Calm months: " + reliabilityTable.calm.map((b) => `${b.bin} ${pc(b.observedRate, 1)}/${b.indexMonths}`).join(", ") + ` | Stressed months: ` + reliabilityTable.stressed.map((b) => `${b.bin} ${pc(b.observedRate, 1)}/${b.indexMonths}`).join(", "));

const bandRates = [0, 1].map((h) => ({
  half: h === 0 ? "H1" : "H2",
  bands: DIST_BANDS.map((band, b) => {
    const idx = halfIdx[h].filter((i) => S[i].band === b);
    const hm = new Map();
    for (const i of idx) hm.set(S[i].hid, Y[i]);
    const hmFlips = [...hm.values()].reduce((a, x) => a + x, 0);
    return { band, sessions: idx.length, rate: idx.length ? mean(idx.map((i) => Y[i])) : null, indexMonths: hm.size, indexMonthRate: hm.size ? hmFlips / hm.size : null };
  }),
}));
const topBandMisses = ["1987-10", "2008-10", "2020-03"].map((ms) => {
  const mn = monthNum(`${ms}-01`);
  const idx = allIdx.filter((i) => S[i].m === mn && S[i].band === 4);
  const miss = idx.filter((i) => Y[i]);
  return { month: ms, topBandSessions: idx.length, indexesInTopBand: [...new Set(idx.map((i) => DECIDING[S[i].ri]))], missedSessions: miss.length, indexesFlipped: [...new Set(miss.map((i) => DECIDING[S[i].ri]))], meanForecastOnMisses: miss.length ? mean(miss.map((i) => F[i])) : null, meanEOnMisses: miss.length ? mean(miss.map((i) => E[i])) : null };
});
const n225 = DECIDING.indexOf("N225");
const marSep = (want) => allIdx.filter((i) => S[i].ri === n225 && [2, 8].includes(S[i].m % 12) === want);
const n225Checks = { marchSeptember: calib(marSep(true), F, Y), otherMonths: calib(marSep(false), F, Y) };
const variants = {
  realisedLeft: [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", F: calib(halfIdx[h], Freal, Y), gainE: gainStat(halfIdx[h], E, Freal, Y) })),
  drift: [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", muStar: frozen.variants.D.muStar, F: calib(halfIdx[h], FD, Y), gainE: gainStat(halfIdx[h], E, FD, Y) })),
  logistic: [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", a: frozen.variants.P.a, b: frozen.variants.P.b, F: calib(halfIdx[h], FP, Y), gainE: gainStat(halfIdx[h], E, FP, Y) })),
  swingShuffled: [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", F: calib(halfIdx[h], Fshuf, Y), gainE: gainStat(halfIdx[h], E, Fshuf, Y) })),
};
const shufClears = variants.swingShuffled.every((v) => v.gainE.t >= 2);
for (const [k, v] of Object.entries(variants)) log(`  Variant ${k} (reported): ${v.map((x) => `${x.half} R ${f(x.F.R, 3)} z ${f(x.F.z, 2)} G_E t ${f(x.gainE.t, 2)}`).join("; ")}`);
log(`  Top-band misses: ${topBandMisses.map((m) => `${m.month}: ${m.missedSessions} of ${m.topBandSessions} sessions (${m.indexesFlipped.join(", ") || "none"})`).join("; ")}.`);
log(`  N225 March/September checks: R ${f(n225Checks.marchSeptember.R, 3)} (${n225Checks.marchSeptember.sessions} sessions); other months R ${f(n225Checks.otherMonths.R, 3)}.`);

// Reported arms: FX, OIL, GOLD (partly seen).
const fx = X.loadFx();
const oil = X.loadOil();
const gold = X.loadGold();
function armScore(label, recs, opts, note) {
  const hm = buildHeld(recs, opts).months;
  const rows = [];
  hm.forEach((m) => m.sessions.forEach((s) => rows.push({ m: m.mCheck, y: m.checkClose <= m.L ? 1 : 0, F: clip(normCdf(s.lnLP / (kS * s.s60 * Math.sqrt(s.left)))), F1: clip(normCdf(s.lnLP / (s.s60 * Math.sqrt(s.left)))), T: frozen.T[s.cell].rate, hid: m })));
  const block = (rs) => {
    const cal = (key) => {
      const a = new Map(), b = new Map(), Yy = new Map(), P = new Map();
      for (const r of rs) {
        a.set(r.m, (a.get(r.m) ?? 0) + (r.y - r[key]) * (1 - 2 * r[key]));
        b.set(r.m, (b.get(r.m) ?? 0) + (r.y - r[key]));
        Yy.set(r.m, (Yy.get(r.m) ?? 0) + r.y);
        P.set(r.m, (P.get(r.m) ?? 0) + r[key]);
      }
      const M = a.size;
      if (M < 2) return { z: null, zL: null, R: null, seR: null };
      const av = [...a.values()], bv = [...b.values()];
      const sY = [...Yy.values()].reduce((s, x) => s + x, 0), sP = [...P.values()].reduce((s, x) => s + x, 0);
      const R = sY / sP;
      let v = 0;
      for (const m of Yy.keys()) v += (Yy.get(m) - R * P.get(m)) ** 2;
      return { z: av.reduce((s, x) => s + x, 0) / (Math.sqrt(M) * sdOf(av)), zL: bv.reduce((s, x) => s + x, 0) / (Math.sqrt(M) * sdOf(bv)), R, seR: Math.sqrt((M / (M - 1)) * v) / sP };
    };
    const gain = (key) => {
      const map = new Map();
      for (const r of rs) {
        const x = map.get(r.m) ?? { s: 0, n: 0 };
        x.s += logLoss(r.y, r[key]) - logLoss(r.y, r.F);
        x.n++;
        map.set(r.m, x);
      }
      const c = clusterStat(map);
      return { mean: c.mean, se: c.se, t: c.t };
    };
    return { sessions: rs.length, indexMonths: new Set(rs.map((r) => r.hid)).size, calendarMonths: new Set(rs.map((r) => r.m)).size, observedRate: rs.length ? mean(rs.map((r) => r.y)) : null, meanF: rs.length ? mean(rs.map((r) => r.F)) : null, meanF1: rs.length ? mean(rs.map((r) => r.F1)) : null, F: cal("F"), F1: cal("F1"), gainT: gain("T"), gain1: gain("F1") };
  };
  const res = { arm: label, label: note, halves: [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", ...block(rows.filter((r) => (r.m < SPLIT_M ? 0 : 1) === h)) })), whole: block(rows) };
  log(`  ${label} (${note.split(":")[0]}): whole ${res.whole.sessions} sessions, observed ${pc(res.whole.observedRate, 2)}, stated F ${pc(res.whole.meanF, 2)} (R ${f(res.whole.F.R, 3)}, z ${f(res.whole.F.z, 2)}), F1 ${pc(res.whole.meanF1, 2)}; G_T t ${f(res.whole.gainT.t, 2)}, G_1 t ${f(res.whole.gain1.t, 2)}.`);
  return res;
}
log("\nREPORTED ARMS (not deciding):");
const arms = [
  armScore("FX", fx.records, { minSwing: 0.001 }, "PARTLY SEEN: the seven majors 2016+ were read for range calibration. Stated prediction: no drift and no asymmetry, so a k* below 1 should under-state here. Sessions with s60 < 0.001 (pegs) skipped."),
  armScore("OIL", oil.records, {}, "PARTLY SEEN: USO (2006-04+) read for both hints; CL=F 2016+ for range calibration."),
  armScore("GOLD", gold.records, {}, "PARTLY SEEN: GLD (2004-11+) read for both hints; GC=F front month, not roll-adjusted."),
];

// ================================================================ verdict
const condA = H.every((b) => b.calibration.F.z != null && Math.abs(b.calibration.F.z) < 2 && b.calibration.F.zL != null && Math.abs(b.calibration.F.zL) < 2 && b.calibration.F.within);
const condB = H.every((b) => b.gainE.t >= 2);
const condC = W.gain1.mean > 0;
const condD = placeboPass;
const condE = !kAtEdge;
const condF = unseen.whole.F.within;
const pass = condA && condB && condC && condD && condE && condF;
const hint4 = H.every((b) => b.hint4.t != null && b.hint4.t >= 2);
const verdict = pass ? "PASS" : "no chance is shown";
const siteSentence = pass
  ? "Chance this month's check turns it out: about {N} in 100. (N = round(100 x p_k*) from the fund's adjusted closes, left = weekdays to monthEndCheck, held between 1 and 99; stock funds SPY, IWM, EFA, EEM, VNQ only.)"
  : "The tracker keeps the level, the distance and the band's raw past flip rate with its count (in months), and shows no forecast chance.";
const hint4Sentence = hint4 ? `The plain formula states flip chances that are too high (fresh markets: ${(100 * W.meanF1).toFixed(1)}% stated against ${(100 * W.observedRate).toFixed(1)}% seen).` : null;
log(`\nChecks: (a) calibration of F in both halves ${condA}; (b) G_E >= 2 SE in both halves ${condB}; (c) G_1 > 0 whole ${condC}; (d) placebo ${condD}; (e) k* not at edge ${condE}; (f) unseen-arm R interval inside 0.67-1.5 ${condF}.`);
log(`Hint-4 line (over-statement repeats on fresh markets, both halves): ${hint4}.${hint4Sentence ? ` ${hint4Sentence}` : ""}`);
log(`Swing-shuffled formula also clears (b): ${shufClears}${shufClears ? " -> the site may not say 'scaled by recent swing'." : "."}`);
log(`VERDICT: ${verdict}`);

const out = {
  ...baseOut,
  verdict,
  pass,
  checks: { calibrationBothHalves: condA, gainOverEBothHalves: condB, gainOverK1Whole: condC, placeboGate: condD, kNotAtEdge: condE, unseenArmWithin: condF },
  hint4: { holds: hint4, sentence: hint4Sentence },
  siteSentence,
  killText: pass ? null : register.kill,
  smallestDetectable: H.map((b, k) => ({ half: b.half, gainEFromRealData: b.gainE.smallestDetectable, gainEFromPlacebo: placebo[k].detectableGainE, seOfRFromPlacebo: placebo[k].seOfR, seOfRFromRealData: b.calibration.F.seR })),
  halves: H,
  whole: W,
  expandingTableFallbacks: eFallbacks,
  mustAlsoReport: {
    reliability: reliabilityTable,
    bandRates,
    unseenArm: unseen,
    preEtfArm: preEtf,
    developed,
    emerging,
    variants,
    swingShuffledClearsB: shufClears,
    topBandMisses,
    n225Checks,
    arms,
    statements: STATEMENTS,
  },
  deviations: DEVIATIONS,
};
const bytes = writeResults(out);
log(`Wrote ${target} (${bytes} bytes). ${((Date.now() - t0) / 1000).toFixed(0)}s.`);
