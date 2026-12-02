// Register id: 2026-12-02-xasset-flip-recal-v2 (research/register.json), registered 2026-12-02
// before any foreign outcome was read. It replaces 2026-12-02-xasset-flip-recal, which was VOID at
// its placebo. Redesign, faults and build plan: research/void-tests-redesign-2026-12-02.md.
//
//   node scripts/backtest-flip-recal-v2.mjs
//
// While the ten-month rule holds a stock index, the next month-end check turns it out if that
// month's last close is at or below L (the average of the last nine finished month-end closes).
// The chance stated on each session of a held month is
//
//   p = NormalCDF( ln(L / P) / (s60 x sqrt(left)) ),   no floor, no shrink factor (k = 1)
//
// where s60 is the swing of the last 60 daily returns and left is the expected number of the
// index's own sessions still to come in the month, from its own day-of-week session rates over the
// 364 days before the month (known at the start of the month; no outcome is used).
//
// STAGE 1 (seen US data only): a frozen record (k* at four clips, the J curve, the band table T)
// and a code-drift check: VOID if k* moves more than 0.01 from the design value 0.99.
// STAGE 2 (23 fresh foreign indexes): placebo first (400 replicates, fresh seed 6601, a shock shared
// across markets each date, sessions chosen by the SIMULATED price), its gates printed; only if they
// hold are the real check closes read. Calibration is scored on sessions stated at 0.5 in 100 or
// more (set C); the sessions under that (set U) must flip under 1 in 100.
//
// PASS needs (a) both halves: |z| < 2.2, |z_L| < 2.2 and R +/- 2 SE inside 0.67-1.5 on C; (b) a gain
// of 2 SE over an expanding foreign band table in both halves; (c) the placebo gates; (d) the stage-1
// drift check; (e) R +/- 2 SE inside 0.67-1.5 on the strictly unseen arm; (f) rate_U + 2 SE < 0.01.
// Reads only cached files (no network). Writes src/lib/flip-recal-v2-results.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as X from "./xasset-hints-lib.mjs";
import * as V2 from "./xasset-hints-v2-lib.mjs";

const { DECIDING, DEVELOPED, EMERGING, ETF_SEEN, SPLIT_M, ETF_M, monthNum, monthStr, mean, sdOf, f, pc, normCdf, clusterStat, seeded } = X;
const at = (p) => new URL(p, import.meta.url).href;
const { PORTFOLIO_ASSETS, dailySwing, nextExitLevel, monthEndCheck } = await import(at("../src/lib/portfolio.ts"));
const REGISTER_ID = "2026-12-02-xasset-flip-recal-v2";
const registerFile = `${X.ROOT}research/register.json`;
const register = JSON.parse(readFileSync(registerFile, "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!register) throw new Error("The registered entry is missing from research/register.json. Stop.");
const log = console.log;
const t0 = Date.now();
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;

const CLIP = 0.001;
const clipTo = (c) => (p) => Math.min(1 - c, Math.max(c, p));
const clip = clipTo(CLIP);
const logLoss = (y, q) => -(y ? Math.log(q) : Math.log(1 - q));
const TAU = 0.005; // calibration set C: stated chance >= 0.005
const LIMIT = 2.2;
const SWING_DAYS = 60;
const K_DESIGN = 0.99;
const DIST_BANDS = ["0-1% above L", "1-2% above L", "2-4% above L", "4-8% above L", "8%+ above L"];
const LEFT_BANDS = ["1-7 sessions left", "8-14 sessions left", "15+ sessions left"];
const distBand = (d) => (d <= 0 ? 5 : d < 0.01 ? 0 : d < 0.02 ? 1 : d < 0.04 ? 2 : d < 0.08 ? 3 : 4);
const leftBand = (left) => {
  const n = Math.round(left);
  return n <= 7 ? 0 : n <= 14 ? 1 : 2;
};
const K_GRID = Array.from({ length: 141 }, (_, i) => Number((0.5 + 0.005 * i).toFixed(3)));
const MU_GRID = Array.from({ length: 101 }, (_, i) => Number((0.00001 * i).toFixed(5)));
const RELI_EDGES = [0, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9];
const RELI_LABELS = ["under 0.5", "0.5-1", "1-2", "2-5", "5-10", "10-20", "20-30", "30-50", "50-70", "70-90", "90-100"];
const reliBin = (p) => {
  let b = 0;
  for (let i = 0; i < RELI_EDGES.length; i++) if (p >= RELI_EDGES[i] - 1e-12) b = i;
  return b;
};
const wdCache = new Map();
const weekdaysLeft = (day) => {
  let v = wdCache.get(day);
  if (v === undefined) wdCache.set(day, (v = X.weekdaysLeft(day, monthEndCheck)));
  return v;
};
log(`Register ${REGISTER_ID} (registered ${register.registered}). No network; cached files only.`);
const unitChecks = { sessionsLeft: V2.checkSessionsLeft(weekdaysLeft) };
log(`UNIT CHECKS: weekday fallback matches the hand counts (${unitChecks.sessionsLeft.handCounts.map((h) => `${h.day} ${h.got}`).join(", ")}); the day-of-week rule equals the weekday count on a synthetic Mon-Fri calendar (${unitChecks.sessionsLeft.monFriSessionsCompared} sessions, worst difference ${unitChecks.sessionsLeft.monFriWorstDifference}).`);

// ================================================================ STAGE 1: seen data only, frozen before any foreign file loads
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
/** sessions() of backtest-flip-chance.mjs with left = the day-of-week rule on the series' own dates; P > L kept. */
function sessionsSeen(seriesList) {
  const rec = { month: [], band: [], lb: [], y: [], lnLP: [], s60: [], left: [] };
  let skipped = 0;
  let heldMonths = 0;
  let fallbacks = 0;
  seriesList.forEach((s) => {
    const c = s.closes;
    const leftOf = V2.sessionsLeftDow(s.dates, new Set(), weekdaysLeft);
    const ends = monthEnds(s.dates);
    for (let j = 9; j + 1 < ends.length; j++) {
      const mThis = monthNum(s.dates[ends[j]]);
      const mNext = monthNum(s.dates[ends[j + 1]]);
      if (mNext !== mThis + 1) continue;
      const tenEnds = ends.slice(j - 9, j + 1).map((e) => c[e]);
      if (!(c[ends[j]] > mean(tenEnds))) continue;
      const L = nextExitLevel(tenEnds);
      const y = c[ends[j + 1]] <= L ? 1 : 0;
      heldMonths++;
      for (let t = ends[j] + 1; t < ends[j + 1]; t++) {
        const left = leftOf(s.dates[t]);
        const s60 = dailySwing(c, t, SWING_DAYS);
        if (s60 == null || !(s60 > 0) || !(left > 0)) {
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
    fallbacks += leftOf.fallbacks();
  });
  return { rec, skipped, heldMonths, fallbacks };
}
const seen = [
  { id: "S1", label: "49 US industries (seen)", ...sessionsSeen(S1), range: scorableRange(S1) },
  { id: "S2", label: "21 funds (seen)", ...sessionsSeen(S2), range: scorableRange(S2) },
];
for (const s of seen) log(`  ${s.label}: ${s.rec.y.length} sessions above L in ${s.heldMonths} held series-months (${s.skipped} skipped: no 60-day swing or nothing left; ${s.fallbacks} sessions used the weekday fallback); halves split at ${monthStr(s.range.split)}.`);
const zOf = (rec, i) => rec.lnLP[i] / (rec.s60[i] * Math.sqrt(rec.left[i]));
const J = (pf) => {
  let acc = 0;
  for (const s of seen) {
    let sum = 0;
    for (let i = 0; i < s.rec.y.length; i++) sum += logLoss(s.rec.y[i], pf(s.rec, i));
    acc += 0.5 * (sum / s.rec.y.length);
  }
  return acc;
};
function fitK(c) {
  const cl = clipTo(c);
  const curve = K_GRID.map((k) => ({ k, J: J((rec, i) => cl(normCdf(zOf(rec, i) / k))) }));
  let best = null;
  let bj = Infinity;
  for (const p of curve) if (p.J <= bj) ((bj = p.J), (best = p.k)); // tie: the larger k
  return { clip: c, kStar: best, J: bj, J1: curve.find((p) => p.k === 1).J, curve };
}
const fits = [0.01, 0.003, 0.001, 0.0001].map(fitK);
const main = fits.find((x) => x.clip === CLIP);
const kStar = main.kStar;
const kAtEdge = kStar === K_GRID[0] || kStar === K_GRID.at(-1);
const driftOk = Math.abs(kStar - K_DESIGN) <= 0.01 + 1e-12;

const Tcells = Array.from({ length: 15 }, (_, c) => ({ band: DIST_BANDS[Math.floor(c / 3)], left: LEFT_BANDS[c % 3], sessions: 0, flips: 0, rate: 0 }));
for (const s of seen)
  for (let i = 0; i < s.rec.y.length; i++) {
    const c = Tcells[s.rec.band[i] * 3 + s.rec.lb[i]];
    c.sessions++;
    c.flips += s.rec.y[i];
  }
for (const c of Tcells) c.rate = clip(c.sessions ? c.flips / c.sessions : 0.5);
// Variants (reported only), refitted on S1/S2 under the new left and clip: D (drift) and P (logistic of logit(F)).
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
    for (const d of data)
      for (let i = 0; i < d.y.length; i++) {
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
const perSample = seen.map((s) => ({
  sample: s.id,
  label: s.label,
  split: monthStr(s.range.split),
  sessions: s.rec.y.length,
  heldSeriesMonths: s.heldMonths,
  halves: [0, 1].map((h) => {
    const idx = s.rec.y.map((_, i) => i).filter((i) => (s.rec.month[i] < s.range.split ? 0 : 1) === h);
    return { half: h === 0 ? "first" : "second", sessions: idx.length, observedRate: mean(idx.map((i) => s.rec.y[i])), meanPUnclippedK1: mean(idx.map((i) => normCdf(zOf(s.rec, i)))) };
  }),
}));
const frozenText = JSON.stringify({
  registerId: REGISTER_ID,
  leftRule: "day-of-week session rate of the series' own dates over the 364 days before the month; weekday count below 182 days",
  clip: CLIP,
  kStar,
  kAtEdge,
  kDesign: K_DESIGN,
  driftCheckHeld: driftOk,
  kStarByClip: fits.map((x) => ({ clip: x.clip, kStar: x.kStar, J: x.J, J1: x.J1 })),
  grid: { from: K_GRID[0], to: K_GRID.at(-1), step: 0.005, points: K_GRID.length },
  jCurve: main.curve,
  T: Tcells,
  perSample,
  variants: { D: { muStar, J: bestMu, grid: "0 to 0.0010 step 0.00001" }, P: { a: pFit.a, b: pFit.b, J: pJ } },
  inputs: stage1Inputs,
});
const frozenSha = X.sha256Text(frozenText);
const frozen = JSON.parse(frozenText); // Stage 2 reads T, mu* and (a, b) only from this frozen record.
log(`\nSTAGE 1 RECORD (frozen before any foreign file loads): sha256 ${frozenSha}`);
for (const x of fits) log(`  k* at clip ${x.clip}: ${x.kStar.toFixed(3)} (J ${x.J.toFixed(6)}; J at k = 1 ${x.J1.toFixed(6)})`);
log(`  Code-drift check (registered clip 0.001): k* = ${kStar.toFixed(3)} against the design value 0.99, limit 0.01 -> ${driftOk ? "HOLDS" : "FAILS (VOID)"}. The forecast uses k = 1 whatever k* is.`);
for (const s of perSample) for (const h of s.halves) log(`  ${s.label} ${h.half} half: ${h.sessions} sessions; mean unclipped p at k = 1 ${pc(h.meanPUnclippedK1, 2)}, observed ${pc(h.observedRate, 2)}.`);
log(`  Frozen band table T (S1+S2, clipped to 0.001-0.999): ${frozen.T.map((c) => `${c.band}/${c.left.split(" ")[0]} ${pc(c.rate, 2)} of ${c.sessions}`).join("; ")}.`);
log(`  Variant D drift mu* = ${muStar} per session (J ${bestMu.toFixed(6)}); variant P a = ${pFit.a.toFixed(4)}, b = ${pFit.b.toFixed(4)} (J ${pJ.toFixed(6)}).`);

const target = fileURLToPath(new URL("../src/lib/flip-recal-v2-results.ts", import.meta.url));
const NULLABLE = new Set(["z", "zL", "R", "seR", "lo", "hi", "observedRate", "meanF", "meanT", "meanE", "mean", "se", "t", "rate", "rateU", "seU", "indexMonthRate", "meanForecastOnMisses", "meanEOnMisses", "meanStated", "observed", "smallestDetectable", "upper", "meanZ", "sdZ", "meanZL", "sdZL", "meanR", "sdR", "seOfR", "meanGainE", "detectableGainE", "zLo", "zHi", "zLLo", "zLHi", "meanRateU", "overstatement"]);
function writeResults(out) {
  const type = X.tsType(out, NULLABLE);
  const text = `// Generated by \`node scripts/backtest-flip-recal-v2.mjs\`. Do not edit by hand.\n/** Results of register entry ${REGISTER_ID}. Chances are fractions (0.05 = 5 in 100); gains are log-loss nats per session (positive = the formula did better); SEs are calendar-month clustered; C = sessions stated at 0.005 or more, U = the rest. */\nexport type FlipRecalV2 = ${type};\n\nexport const flipRecalV2: FlipRecalV2 = ${JSON.stringify(out, null, 1)};\n`;
  writeFileSync(target, text);
  return text.length;
}
const stage1Out = { frozenRecordSha256: frozenSha, kStar, kAtEdge, kDesign: K_DESIGN, driftCheckHeld: driftOk, kStarByClip: frozen.kStarByClip, jCurve: frozen.jCurve, T: frozen.T, perSample: frozen.perSample, variants: frozen.variants, inputs: stage1Inputs, note: "The frozen record is embedded here rather than written to its own cache file (this build may write only its named files); the sha256 is of the exact JSON text stage 2 read T, mu* and (a, b) from. k* is reported only: the forecast uses k = 1." };
const STATEMENTS = [
  "Indexes are mostly price-only (GDAXI, BVSP and NZ50 are total-return), but L and P come from the same index, so the check is self-consistent.",
  "On a pass the chance is shown on stock funds only (SPY, IWM, EFA, EEM, VNQ), never TLT, IEF, GLD or DBC, as 'about N in 100' (N = round(100 x p)) or 'under 1 in 100' when p < 0.005, with left counted by the same day-of-week rule from the fund's own past sessions.",
  "World sell-offs are shared, so calendar months are the unit, not sessions; counts are shown in index-months and calendar months.",
  "Dropping a check month for being stale or a reset break uses future data availability; this is data hygiene and is stated.",
  "The 2.2 limit was set from simulated calibrated data to hold the clustered tests' size near 5%; it makes non-rejection easier. The R interval carries the calibration claim. A 10% over-statement would still pass about a third of the time; a pass rules out an over-statement of roughly 15% or more.",
  "The over-statement behind hint 4 was measured with the old 1% floor, so it may be partly the floor.",
];
const DEVIATIONS = [
  "The stage-1 record is embedded in the results file, not written to a separate cache file; its sha256 is of the exact JSON text stage 2 read from.",
  "Placebo common shocks: one normal per calendar date on which any held month of the 23 indexes has a session (the dates the simulation steps through), ascending, as in the design code.",
  "Placebo gate (f) (share of replicates failing (f) at most 5%) is judged on the whole period, because (f) is a whole-period rule; the other placebo gates are judged in each half.",
  "Placebo E: the expanding table is built from simulated outcomes on the simulated cells, with the frozen T for cells with fewer than 30 earlier sessions, exactly as in the test; G_E uses every scored session (C and U).",
  "Robustness runs (reported, not gated): seed 6602 at common-shock share 0.8 and seed 6603 with student-t shocks (4 degrees of freedom, scaled to unit variance), 400 replicates each; the old weekday count, the old 1% floor (VOID rule, all sessions, clipped 0.01-0.99) and the oracle sessions-left count are scored on the same simulated paths as the deciding seed 6601 (scoring draws no random numbers).",
  "The reliability table adds a 0.5-1 in 100 bin and extends the top bin to 90-100, because F is no longer floored or capped.",
  "Variants scored on the real data (D, P, F at k*, realised left, weekday count, swing-shuffled) are calibrated on the same set C as F (sessions where F >= 0.005); the old 1% floor (VOID rule) is calibrated on all scored sessions, as it was registered.",
  "Calm/stressed: a held month's swing is s60 at its first scored session; the split is the median of that index's earlier held months (strictly earlier check months); months with no earlier month are left out of both.",
  "The swing-shuffled formula takes one other held month per held month; a session whose position is missing in that month takes the nearest position that has a swing.",
];
const baseOut = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: register.registered,
  replaces: "2026-12-02-xasset-flip-recal (VOID at its placebo before any foreign outcome was read)",
  claim: register.claim,
  passRule: register.passRule,
  formula: "p = NormalCDF( ln(L/P) / (s60 x sqrt(left)) ), no floor, k = 1; left = sum over the calendar days after the session to the month's last day of the index's own day-of-week session rate over the 364 days before the month (weekday count when fewer than 182 days are available)",
  powerStatedInAdvance: register.power,
  unitChecks,
  stage1: stage1Out,
};
if (!driftOk) {
  const n = writeResults({ ...baseOut, inputs: { register: { file: "research/register.json", sha256: X.sha256Of(registerFile) }, stage1: stage1Inputs }, verdict: "VOID", void: true, pass: false, voidReason: `Stage-1 code-drift check failed: k* = ${kStar} differs from 0.99 by more than 0.01. No foreign file was loaded.`, verdicts: { H1: "VOID", H2: "VOID", unseen: "VOID", overall: "VOID" }, siteSentence: null, killText: register.kill, deviations: DEVIATIONS });
  log(`\nVERDICT: VOID (stage-1 code-drift check). No foreign file was loaded. Wrote ${target} (${n} bytes).`);
  process.exit(0);
}

// ================================================================ STAGE 2: build the foreign sessions (outcomes kept aside)
const idxManifestSha = X.sha256Of(`${X.CACHE}xasset-idx-manifest.json`);
const records = DECIDING.map((s) => X.loadIndex(s));
log(`\nSTAGE 2. All 23 index files match their sha256 in xasset-idx-manifest.json (manifest sha256 ${idxManifestSha}).`);

/**
 * Held months of a set of records. Each keeps every session strictly between the two month-end sessions that has a
 * 60-day swing (the candidates the placebo scores on simulated prices) and, separately, the real scored sessions
 * (real P above L, left > 0). The check close is kept aside, not compared.
 */
function buildHeld(recs, { minSwing = 0 } = {}) {
  const months = [];
  const sk = { noSwing: 0, noLeft: 0, belowL: 0, stale: 0 };
  let fallbacks = 0;
  recs.forEach((rec, ri) => {
    const leftOf = V2.sessionsLeftDow(rec.segments.flatMap((s) => s.dates), new Set(rec.breakMonths), weekdaysLeft);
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
        const hm = { ri, mCheck: mNext, L, lnL: Math.log(L), logEj: Math.log(seg.closes[ends[j]]), seg, tStart: ends[j] + 1, tEnd: ends[j + 1], checkClose: seg.closes[ends[j + 1]], cand: [], sessions: [], sigma: null };
        for (let t = ends[j] + 1; t < ends[j + 1]; t++) {
          const s60 = dailySwing(seg.closes, t, SWING_DAYS);
          if (s60 == null || !(s60 > 0) || s60 < minSwing) {
            sk.noSwing++;
            continue;
          }
          const date = seg.dates[t];
          const left = leftOf(date);
          const P = seg.closes[t];
          const c = { t, pos: t - ends[j], date, s60, left, leftW: weekdaysLeft(date), leftReal: ends[j + 1] - t, lnLP: Math.log(L / P), realAbove: P / L - 1 > 0 };
          hm.cand.push(c);
          if (!c.realAbove) {
            sk.belowL++;
            continue;
          }
          if (!(left > 0)) {
            sk.noLeft++;
            continue;
          }
          const band = distBand(P / L - 1);
          hm.sessions.push({ ...c, band, lb: leftBand(left), cell: band * 3 + leftBand(left) });
        }
        if (hm.cand.length) {
          hm.sigma = hm.cand[0].s60;
          months.push(hm);
        }
      }
    });
    fallbacks += leftOf.fallbacks();
  });
  return { months, skipped: sk, fallbacks };
}
const held = buildHeld(records);
const HM = held.months;
const S = [];
HM.forEach((hm, hid) => hm.sessions.forEach((s) => S.push({ ...s, hid, ri: hm.ri, m: hm.mCheck, half: hm.mCheck < SPLIT_M ? 0 : 1 })));
const N = S.length;
const F = new Float64Array(N);
const TT = new Float64Array(N);
for (let i = 0; i < N; i++) {
  F[i] = normCdf(S[i].lnLP / (S[i].s60 * Math.sqrt(S[i].left)));
  TT[i] = frozen.T[S[i].cell].rate;
}
const allIdx = S.map((_, i) => i);
const isUnseen = (i) => !(ETF_SEEN.includes(DECIDING[S[i].ri]) && S[i].m >= ETF_M);
const halfIdx = [0, 1].map((h) => allIdx.filter((i) => S[i].half === h));
const inC = (i) => F[i] >= TAU;
const shapeOf = (idx) => ({ sessions: idx.length, indexMonths: new Set(idx.map((i) => S[i].hid)).size, calendarMonths: new Set(idx.map((i) => S[i].m)).size });
const shapes = {
  heldIndexMonths: HM.length,
  H1: { all: shapeOf(halfIdx[0]), C: shapeOf(halfIdx[0].filter(inC)), U: shapeOf(halfIdx[0].filter((i) => !inC(i))) },
  H2: { all: shapeOf(halfIdx[1]), C: shapeOf(halfIdx[1].filter(inC)), U: shapeOf(halfIdx[1].filter((i) => !inC(i))) },
  whole: { all: shapeOf(allIdx), C: shapeOf(allIdx.filter(inC)), U: shapeOf(allIdx.filter((i) => !inC(i))) },
  unseen: shapeOf(allIdx.filter(isUnseen)),
  preEtf: shapeOf(allIdx.filter((i) => S[i].m < ETF_M)),
  skipped: held.skipped,
  weekdayFallbackSessions: held.fallbacks,
  meanLeftOverWeekdays: mean(S.map((s) => s.left)) / mean(S.map((s) => s.leftW)),
  perIndex: DECIDING.map((name, ri) => ({ index: name, heldIndexMonths: HM.filter((h) => h.ri === ri).length, sessions: S.filter((s) => s.ri === ri).length })),
};
log("SHAPE (no outcome read): scored sessions (held months, price above L, a 60-day swing, something left), split into C (stated >= 0.005) and U.");
for (const k of ["H1", "H2", "whole"]) log(`  ${k.padEnd(5)} all ${shapes[k].all.sessions} sessions in ${shapes[k].all.indexMonths} index-months, ${shapes[k].all.calendarMonths} calendar months; C ${shapes[k].C.sessions} sessions in ${shapes[k].C.calendarMonths} months; U ${shapes[k].U.sessions}.`);
log(`  Strictly unseen ${shapes.unseen.sessions} sessions in ${shapes.unseen.calendarMonths} months; pre-ETF ${shapes.preEtf.sessions}. Held index-months ${HM.length}. Skipped ${JSON.stringify(held.skipped)}; weekday fallback used on ${held.fallbacks} candidate sessions; mean left / mean weekdays left ${f(shapes.meanLeftOverWeekdays, 3)}.`);
log(`\nPOWER (registered in advance): ${register.power}`);

// ================================================================ placebo (before any real outcome)
const months = [...new Set(HM.map((h) => h.mCheck))].sort((a, b) => a - b);
const mIndex = new Map(months.map((m, k) => [m, k]));
const NMON = months.length;
const monthHalf = Uint8Array.from(months.map((m) => (m < SPLIT_M ? 0 : 1)));
const simDates = [...new Set(HM.flatMap((h) => h.seg.dates.slice(h.tStart, h.tEnd + 1)))].sort();
const simDateIdx = new Map(simDates.map((d, k) => [d, k]));
// Flattened candidates.
const cand = [];
HM.forEach((hm, hid) => hm.cand.forEach((c) => cand.push({ hid, mi: mIndex.get(hm.mCheck), half: hm.mCheck < SPLIT_M ? 0 : 1, unseen: !(ETF_SEEN.includes(DECIDING[hm.ri]) && hm.mCheck >= ETF_M), off: c.t - hm.tStart, left: c.left, leftW: c.leftW, leftO: c.leftReal })));
const NC = cand.length;
const cHid = Int32Array.from(cand.map((c) => c.hid));
const cMi = Int32Array.from(cand.map((c) => c.mi));
const cHalf = Uint8Array.from(cand.map((c) => c.half));
const cUnseen = Uint8Array.from(cand.map((c) => (c.unseen ? 1 : 0)));
const cOff = Int32Array.from(cand.map((c) => c.off));
const cLeft = Float64Array.from(cand.map((c) => c.left));
const cLeftW = Float64Array.from(cand.map((c) => c.leftW));
const cLeftO = Float64Array.from(cand.map((c) => c.leftO));
const cOrder = Int32Array.from([...cand.keys()].sort((a, b) => cMi[a] - cMi[b] || a - b));
const hmDateIdx = HM.map((hm) => Int32Array.from(hm.seg.dates.slice(hm.tStart, hm.tEnd + 1).map((d) => simDateIdx.get(d))));
const hmCandStart = [];
{
  let k = 0;
  HM.forEach((hm) => {
    hmCandStart.push(k);
    k += hm.cand.length;
  });
}
const gauss0 = V2.gaussOf;
const tGauss = (df) => (r) => {
  const z = gauss0(r);
  let c = 0;
  for (let k = 0; k < df; k++) c += gauss0(r) ** 2;
  return (z / Math.sqrt(c / df)) * Math.sqrt((df - 2) / df);
};
/** Dense month-clustered calibration: z, zL, R and its SE over sessions where use[k] is set; p and y per candidate. */
function calibDense(use, p, y, sel) {
  const a = new Float64Array(NMON);
  const b = new Float64Array(NMON);
  const Ys = new Float64Array(NMON);
  const Ps = new Float64Array(NMON);
  const n = new Int32Array(NMON);
  for (let k = 0; k < NC; k++) {
    if (!use[k] || !sel(k)) continue;
    const m = cMi[k];
    const e = y[k] - p[k];
    a[m] += e * (1 - 2 * p[k]);
    b[m] += e;
    Ys[m] += y[k];
    Ps[m] += p[k];
    n[m]++;
  }
  const av = [];
  const bv = [];
  const yv = [];
  const pv = [];
  for (let m = 0; m < NMON; m++) if (n[m]) (av.push(a[m]), bv.push(b[m]), yv.push(Ys[m]), pv.push(Ps[m]));
  const M = av.length;
  if (M < 2) return { z: null, zL: null, R: null, seR: null, within: false };
  const z = av.reduce((s, x) => s + x, 0) / (Math.sqrt(M) * sdOf(av));
  const zL = bv.reduce((s, x) => s + x, 0) / (Math.sqrt(M) * sdOf(bv));
  const sY = yv.reduce((s, x) => s + x, 0);
  const sP = pv.reduce((s, x) => s + x, 0);
  const R = sY / sP;
  let v = 0;
  for (let k = 0; k < M; k++) v += (yv[k] - R * pv[k]) ** 2;
  const seR = Math.sqrt((M / (M - 1)) * v) / sP;
  return { z, zL, R, seR, within: R - 2 * seR >= 0.67 && R + 2 * seR <= 1.5 };
}
function clusterDense(sums, counts) {
  const map = new Map();
  for (let m = 0; m < NMON; m++) if (counts[m]) map.set(m, { s: sums[m], n: counts[m] });
  return clusterStat(map);
}
/** One placebo run: simulated paths with a shared shock per date; the registered scoring on the simulated price. */
function simulate({ seed, reps, rho = 0.5, tdf = 0, withVariants = false, name }) {
  const rnd = seeded(seed);
  const gauss = tdf ? tGauss(tdf) : gauss0;
  const sqC = Math.sqrt(rho);
  const sqI = Math.sqrt(1 - rho);
  const lpC = new Float64Array(NC);
  const yHM = new Uint8Array(HM.length);
  const p = new Float64Array(NC);
  const y = new Float64Array(NC);
  const scored = new Uint8Array(NC);
  const inCset = new Uint8Array(NC);
  const cell = new Int32Array(NC);
  const E = new Float64Array(NC);
  const pW = new Float64Array(NC);
  const useW = new Uint8Array(NC);
  const pFl = new Float64Array(NC);
  const useFl = new Uint8Array(NC);
  const pO = new Float64Array(NC);
  const useO = new Uint8Array(NC);
  const g = new Float64Array(simDates.length);
  const out = { halves: [[], []], whole: [], variants: { weekday: [[], []], floor: [[], []], oracle: [[], []] } };
  for (let rep = 0; rep < reps; rep++) {
    for (let d = 0; d < g.length; d++) g[d] = gauss(rnd);
    HM.forEach((hm, hid) => {
      const di = hmDateIdx[hid];
      const s = hm.sigma;
      let logP = hm.logEj;
      const base = hmCandStart[hid];
      let q = 0;
      const nc = hm.cand.length;
      for (let k = 0; k < di.length; k++) {
        logP += s * (sqC * g[di[k]] + sqI * gauss(rnd));
        while (q < nc && cOff[base + q] === k) lpC[base + q++] = logP;
      }
      yHM[hid] = logP <= hm.lnL ? 1 : 0;
    });
    for (let k = 0; k < NC; k++) {
      const hm = HM[cHid[k]];
      const lp = lpC[k];
      y[k] = yHM[cHid[k]];
      const above = lp > hm.lnL;
      const sd = hm.sigma;
      scored[k] = above && cLeft[k] > 0 ? 1 : 0;
      if (scored[k]) {
        p[k] = normCdf((hm.lnL - lp) / (sd * Math.sqrt(cLeft[k])));
        inCset[k] = p[k] >= TAU ? 1 : 0;
        const band = distBand(Math.exp(lp - hm.lnL) - 1);
        cell[k] = band * 3 + leftBand(cLeft[k]);
      } else inCset[k] = 0;
      if (withVariants) {
        useW[k] = above && cLeftW[k] > 0 ? 1 : 0;
        if (useW[k]) {
          pW[k] = normCdf((hm.lnL - lp) / (sd * Math.sqrt(cLeftW[k])));
          pFl[k] = Math.min(0.99, Math.max(0.01, pW[k]));
          useFl[k] = 1;
          if (pW[k] < TAU) useW[k] = 0;
        } else useFl[k] = 0;
        useO[k] = above && cLeftO[k] > 0 ? 1 : 0;
        if (useO[k]) {
          pO[k] = normCdf((hm.lnL - lp) / (sd * Math.sqrt(cLeftO[k])));
          if (pO[k] < TAU) useO[k] = 0;
        }
      }
    }
    // Expanding table E on simulated cells and outcomes (strictly earlier check months; T below 30 earlier sessions).
    const cn = new Float64Array(15);
    const cf = new Float64Array(15);
    for (let g0 = 0; g0 < NC; ) {
      let g1 = g0;
      while (g1 < NC && cMi[cOrder[g1]] === cMi[cOrder[g0]]) g1++;
      for (let j = g0; j < g1; j++) {
        const k = cOrder[j];
        if (!scored[k]) continue;
        E[k] = cn[cell[k]] >= 30 ? clip(cf[cell[k]] / cn[cell[k]]) : frozen.T[cell[k]].rate;
      }
      for (let j = g0; j < g1; j++) {
        const k = cOrder[j];
        if (!scored[k]) continue;
        cn[cell[k]]++;
        cf[cell[k]] += y[k];
      }
      g0 = g1;
    }
    const gs = [new Float64Array(NMON), new Float64Array(NMON)];
    const gn = [new Int32Array(NMON), new Int32Array(NMON)];
    const uS = new Float64Array(NMON);
    const uN = new Int32Array(NMON);
    for (let k = 0; k < NC; k++) {
      if (!scored[k]) continue;
      const h = cHalf[k];
      gs[h][cMi[k]] += logLoss(y[k], clip(E[k])) - logLoss(y[k], clip(p[k]));
      gn[h][cMi[k]]++;
      if (!inCset[k]) {
        uS[cMi[k]] += y[k];
        uN[cMi[k]]++;
      }
    }
    for (const h of [0, 1]) {
      const c = calibDense(inCset, p, y, (k) => cHalf[k] === h);
      const ge = clusterDense(gs[h], gn[h]);
      out.halves[h].push({ ...c, gE: ge.mean, gEse: ge.se });
      if (withVariants) {
        out.variants.weekday[h].push(calibDense(useW, pW, y, (k) => cHalf[k] === h));
        out.variants.floor[h].push(calibDense(useFl, pFl, y, (k) => cHalf[k] === h));
        out.variants.oracle[h].push(calibDense(useO, pO, y, (k) => cHalf[k] === h));
      }
    }
    const un = calibDense(inCset, p, y, (k) => cUnseen[k] === 1);
    const tail = clusterDense(uS, uN);
    out.whole.push({ unseenWithin: un.within, unseenR: un.R, unseenSeR: un.seR, rateU: tail.mean, seU: tail.se, failF: !(tail.mean + 2 * tail.se < 0.01) });
    if ((rep + 1) % 100 === 0) log(`    ${name}: ${rep + 1} replicates (${secs()})`);
  }
  return out;
}
const pctl = (arr, q) => {
  const s = arr.filter((v) => v != null).sort((a, b) => a - b);
  return s.length ? s[q < 0.5 ? Math.ceil(q * (s.length - 1)) : Math.floor(q * (s.length - 1))] : null;
};
function summarise(run, withGates) {
  const halves = [0, 1].map((h) => {
    const r = run.halves[h];
    const share = (fn) => r.filter(fn).length / r.length;
    const res = {
      half: h === 0 ? "H1" : "H2",
      replicates: r.length,
      shareAbsZOver22: share((x) => x.z != null && Math.abs(x.z) >= LIMIT),
      shareAbsZLOver22: share((x) => x.zL != null && Math.abs(x.zL) >= LIMIT),
      shareAbsZOver2: share((x) => x.z != null && Math.abs(x.z) >= 2),
      shareAbsZLOver2: share((x) => x.zL != null && Math.abs(x.zL) >= 2),
      shareROutside: share((x) => !x.within),
      meanZ: mean(r.map((x) => x.z)),
      sdZ: sdOf(r.map((x) => x.z)),
      zLo: pctl(r.map((x) => x.z), 0.025),
      zHi: pctl(r.map((x) => x.z), 0.975),
      meanZL: mean(r.map((x) => x.zL)),
      sdZL: sdOf(r.map((x) => x.zL)),
      zLLo: pctl(r.map((x) => x.zL), 0.025),
      zLHi: pctl(r.map((x) => x.zL), 0.975),
      meanR: mean(r.map((x) => x.R)),
      sdR: sdOf(r.map((x) => x.R)),
      seOfR: mean(r.map((x) => x.seR)),
      meanGainE: mean(r.map((x) => x.gE)),
      detectableGainE: 2 * mean(r.map((x) => x.gEse)),
      shareClearsB: share((x) => x.gE >= 2 * x.gEse),
    };
    if (withGates) {
      res.sizeGateHeld = res.shareAbsZOver22 <= 0.08 && res.shareAbsZLOver22 <= 0.08 && res.shareROutside <= 0.3;
      res.meanRGateHeld = res.meanR >= 0.97 && res.meanR <= 1.03;
    }
    return res;
  });
  const w = run.whole;
  const whole = { shareFailF: w.filter((x) => x.failF).length / w.length, meanRateU: mean(w.map((x) => x.rateU)), shareUnseenWithin: w.filter((x) => x.unseenWithin).length / w.length, meanUnseenR: mean(w.map((x) => x.unseenR)), meanUnseenSeR: mean(w.map((x) => x.unseenSeR)) };
  if (withGates) whole.tailGateHeld = whole.shareFailF <= 0.05;
  const joint = w.map((x, k) => {
    const okA = [0, 1].every((h) => {
      const c = run.halves[h][k];
      return c.z != null && Math.abs(c.z) < LIMIT && Math.abs(c.zL) < LIMIT && c.within;
    });
    const okB = [0, 1].every((h) => run.halves[h][k].gE >= 2 * run.halves[h][k].gEse);
    return okA && okB && x.unseenWithin && !x.failF;
  });
  whole.shareFullPass = joint.filter(Boolean).length / joint.length;
  return { halves, whole };
}
const fmtHalf = (r) => `|z| >= 2.2 in ${pc(r.shareAbsZOver22)} (at 2.0: ${pc(r.shareAbsZOver2)}; mean z ${f(r.meanZ, 2)}, SD ${f(r.sdZ, 2)}, 2.5/97.5 pct ${f(r.zLo, 2)}/${f(r.zHi, 2)}); |zL| >= 2.2 in ${pc(r.shareAbsZLOver22)} (at 2.0: ${pc(r.shareAbsZLOver2)}; pct ${f(r.zLLo, 2)}/${f(r.zLHi, 2)}); R interval outside 0.67-1.5 in ${pc(r.shareROutside)}; mean R ${f(r.meanR, 3)} (SD ${f(r.sdR, 3)}, mean SE ${f(r.seOfR, 3)}); gain over E ${f(r.meanGainE, 4)}, 2 SE ${f(r.detectableGainE, 4)}`;
const REPS = Number(process.env.PLACEBO_REPS ?? 400); // registered: 400
const MAIN_SEED = Number(process.env.CHECK_SEED ?? 6601); // registered: 6601. Any other seed is a code check that reads no outcome.
const DRY = REPS !== 400 || MAIN_SEED !== 6601;
if (DRY) log(`WARNING: placebo ${REPS} replicates on seed ${MAIN_SEED}, not the registered 400 on seed 6601. This run is a code dry run and cannot decide anything.`);
log(`\nGATE: PLACEBO (size of the clustered calibration tests; ${REPS} replicates, mulberry32 seed ${MAIN_SEED}${MAIN_SEED === 6601 ? " (never run before)" : ""}, one stream; ${simDates.length} dates each with one shared normal (weight sqrt(0.5)) plus a fresh normal per session; sessions scored where the SIMULATED price is above L). Gates in each half: |z| >= 2.2 at most 8%, |zL| >= 2.2 at most 8%, R interval outside at most 30%, mean R in 0.97-1.03; whole period: replicates failing (f) at most 5%.`);
const mainRun = simulate({ seed: MAIN_SEED, reps: REPS, rho: 0.5, withVariants: true, name: `seed ${MAIN_SEED}` });
const placebo = summarise(mainRun, true);
for (const r of placebo.halves) log(`  ${r.half}: ${fmtHalf(r)} -> size gate ${r.sizeGateHeld ? "HOLDS" : "FAILS"}, mean-R gate ${r.meanRGateHeld ? "HOLDS" : "FAILS"}.`);
log(`  Whole: (f) fails in ${pc(placebo.whole.shareFailF)} of replicates (mean rate_U ${pc(placebo.whole.meanRateU, 3)}) -> ${placebo.whole.tailGateHeld ? "HOLDS" : "FAILS"}. Unseen arm R interval inside in ${pc(placebo.whole.shareUnseenWithin)} (mean R ${f(placebo.whole.meanUnseenR, 3)}, mean SE ${f(placebo.whole.meanUnseenSeR, 3)}). A calibrated formula passes (a)+(b)+(e)+(f) in ${pc(placebo.whole.shareFullPass)} of replicates (expected about 91%).`);
const variantSummary = (key, label) =>
  [0, 1].map((h) => {
    const r = mainRun.variants[key][h];
    return { half: h === 0 ? "H1" : "H2", label, meanR: mean(r.map((x) => x.R)), meanZ: mean(r.map((x) => x.z)), shareAbsZOver22: r.filter((x) => x.z != null && Math.abs(x.z) >= LIMIT).length / r.length, shareAbsZLOver22: r.filter((x) => x.zL != null && Math.abs(x.zL) >= LIMIT).length / r.length, shareROutside: r.filter((x) => !x.within).length / r.length };
  });
const placeboVariants = { weekdayCount: variantSummary("weekday", "old weekday count, C only"), oldFloorVoidRule: variantSummary("floor", "VOID rule: weekday count with the 1% floor, all sessions"), oracleLeft: variantSummary("oracle", "oracle: the exact number of sessions left (unit check)") };
for (const [k, v] of Object.entries(placeboVariants)) log(`  Same paths, ${v[0].label}: ${v.map((x) => `${x.half} mean R ${f(x.meanR, 3)}, mean z ${f(x.meanZ, 2)}, |z| >= 2.2 in ${pc(x.shareAbsZOver22)}`).join("; ")}.`);
const oracleOk = placeboVariants.oracleLeft.every((x) => Math.abs(x.meanR - 1) <= 0.01);
unitChecks.oracleLeft = { meanR: placeboVariants.oracleLeft.map((x) => x.meanR), within001: oracleOk };
log(`  UNIT CHECK: oracle-left mean R within 1.00 +/- 0.01 in both halves: ${oracleOk ? "passes" : "DOES NOT PASS (reported; not a registered gate)"}.`);
log(`  SMALLEST DETECTABLE (from the deciding placebo): SE of R ${placebo.halves.map((r) => `${r.half} ${f(r.seOfR, 3)}`).join(", ")}; gain over E (2 SE) ${placebo.halves.map((r) => `${r.half} ${f(r.detectableGainE, 4)}`).join(", ")} nats per session.`);
const robust = {};
for (const [key, opts, label] of [
  ["commonShare08", { seed: 6602, rho: 0.8 }, "ROBUSTNESS (reported, not gated): common-shock share 0.8, seed 6602"],
  ["studentT4", { seed: 6603, rho: 0.5, tdf: 4 }, "ROBUSTNESS (reported, not gated): student-t shocks, 4 degrees of freedom, seed 6603"],
]) {
  log(`\n${label}; ${REPS} replicates.`);
  const s = summarise(simulate({ ...opts, reps: REPS, name: key }), false);
  for (const r of s.halves) log(`  ${r.half}: ${fmtHalf(r)}.`);
  log(`  Whole: (f) fails in ${pc(s.whole.shareFailF)} (mean rate_U ${pc(s.whole.meanRateU, 3)}); unseen R inside in ${pc(s.whole.shareUnseenWithin)}; full pass ${pc(s.whole.shareFullPass)}.`);
  robust[key] = { seed: opts.seed, rho: opts.rho, tdf: opts.tdf ?? null, replicates: REPS, ...s };
}
const gateList = [
  { gate: "stage-1 code-drift check", held: driftOk },
  ...placebo.halves.flatMap((r) => [
    { gate: `placebo size ${r.half}`, held: r.sizeGateHeld },
    { gate: `placebo mean R ${r.half}`, held: r.meanRGateHeld },
  ]),
  { gate: "placebo tail (f) whole period", held: placebo.whole.tailGateHeld },
];
const gatesHeld = gateList.every((g) => g.held) && !DRY;
log(`\nGATES: ${gateList.map((g) => `${g.gate} ${g.held ? "holds" : "FAILS"}`).join("; ")}.`);
log(`All gates hold: ${gatesHeld}. (${secs()})`);
const inputs = { register: { file: "research/register.json", sha256: X.sha256Of(registerFile) }, indexManifest: { file: "xasset-idx-manifest.json", sha256: idxManifestSha }, indexes: records.map((r) => ({ file: r.hash.file, sha256: r.hash.sha256, checkedAgainst: r.hash.manifest })), stage1: stage1Inputs };
const placeboOut = { seed: MAIN_SEED, replicates: REPS, commonShare: 0.5, ...placebo, sameReplicateVariants: placeboVariants, robustness: robust, design: "Seeds 5201-5205 (design) and 6611-6615 (review) are spent and not used here." };
const base2 = { ...baseOut, inputs, shapes, placebo: placeboOut, gates: { list: gateList, allHeld: gatesHeld } };
if (!gatesHeld) {
  const why = DRY ? `dry run with ${REPS} placebo replicates on seed ${MAIN_SEED} (not the registered 400 on seed 6601)` : `gate(s) failed: ${gateList.filter((g) => !g.held).map((g) => g.gate).join(", ")}`;
  const n = writeResults({ ...base2, verdict: "VOID", void: true, pass: false, voidReason: `VOID: ${why}. Nothing is decided and no foreign outcome was read.`, verdicts: { H1: "VOID", H2: "VOID", unseen: "VOID", tail: "VOID", overall: "VOID" }, hint4: { holds: null, sentence: null }, siteSentence: null, siteSentenceNote: "VOID: the tracker shows nothing new. A second VOID closes hint 4 on these indexes.", killText: register.kill, mustAlsoReport: { foreignScores: "Not computed: the run is VOID.", statements: STATEMENTS }, deviations: DEVIATIONS });
  log(`\nVERDICT: VOID (${why}). No foreign outcome was read. Wrote ${target} (${n} bytes).`);
  process.exit(0);
}

// ================================================================ real outcomes (read only now)
log("\nREAL SCORING (outcomes read only now).");
const Y = new Float64Array(N);
for (let i = 0; i < N; i++) Y[i] = HM[S[i].hid].checkClose <= HM[S[i].hid].L ? 1 : 0;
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
      cn[S[order[k]].cell]++;
      cf[S[order[k]].cell] += y[order[k]];
    }
    g = h;
  }
  return { E, fallbacks };
}
const { E, fallbacks: eFallbacks } = expandE(Y);
function byMonthSum(idx, val) {
  const map = new Map();
  for (const i of idx) {
    const x = map.get(S[i].m);
    const v = val(i);
    if (x) ((x.s += v), x.n++);
    else map.set(S[i].m, { s: v, n: 1 });
  }
  return map;
}
function calib(idx, p, y) {
  if (idx.length < 2) return { sessions: idx.length, months: 0, meanStated: null, observed: null, z: null, zL: null, R: null, seR: null, lo: null, hi: null, within: false, passAt22: false, passAt20: false };
  const a = new Map();
  const b = new Map();
  const Ys = new Map();
  const Ps = new Map();
  for (const i of idx) {
    const m = S[i].m;
    a.set(m, (a.get(m) ?? 0) + (y[i] - p[i]) * (1 - 2 * p[i]));
    b.set(m, (b.get(m) ?? 0) + (y[i] - p[i]));
    Ys.set(m, (Ys.get(m) ?? 0) + y[i]);
    Ps.set(m, (Ps.get(m) ?? 0) + p[i]);
  }
  const M = a.size;
  const av = [...a.values()];
  const bv = [...b.values()];
  const z = M > 1 && sdOf(av) > 0 ? av.reduce((s, x) => s + x, 0) / (Math.sqrt(M) * sdOf(av)) : null;
  const zL = M > 1 && sdOf(bv) > 0 ? bv.reduce((s, x) => s + x, 0) / (Math.sqrt(M) * sdOf(bv)) : null;
  const sY = [...Ys.values()].reduce((s, x) => s + x, 0);
  const sP = [...Ps.values()].reduce((s, x) => s + x, 0);
  const R = sP > 0 ? sY / sP : null;
  let v = 0;
  if (R != null) for (const m of Ys.keys()) v += (Ys.get(m) - R * Ps.get(m)) ** 2;
  const seR = M > 1 && R != null ? Math.sqrt((M / (M - 1)) * v) / sP : null;
  const lo = seR == null ? null : R - 2 * seR;
  const hi = seR == null ? null : R + 2 * seR;
  const within = lo != null && lo >= 0.67 && hi <= 1.5;
  return { sessions: idx.length, months: M, meanStated: sP / idx.length, observed: sY / idx.length, z, zL, R, seR, lo, hi, within, passAt22: z != null && zL != null && Math.abs(z) < LIMIT && Math.abs(zL) < LIMIT && within, passAt20: z != null && zL != null && Math.abs(z) < 2 && Math.abs(zL) < 2 && within };
}
const gainStat = (idx, q, p, y) => {
  const s = clusterStat(byMonthSum(idx, (i) => logLoss(y[i], clip(q[i])) - logLoss(y[i], clip(p[i]))));
  return { mean: s.mean, se: s.se, t: s.t, sessions: s.count, months: s.months, smallestDetectable: s.smallestDetectable };
};
function tailBlock(idx) {
  const U = idx.filter((i) => !inC(i));
  const ts = clusterStat(byMonthSum(U, (i) => Y[i]));
  const flipHM = new Map();
  for (const i of U) if (Y[i]) {
    const key = `${DECIDING[S[i].ri]} ${monthStr(S[i].m)}`;
    flipHM.set(key, (flipHM.get(key) ?? 0) + 1);
  }
  return {
    ...shapeOf(U),
    sumStated: U.reduce((a, i) => a + F[i], 0),
    flipSessions: U.reduce((a, i) => a + Y[i], 0),
    flipIndexMonths: flipHM.size,
    rateU: U.length ? ts.mean : null,
    seU: U.length ? ts.se : null,
    upper: U.length ? ts.mean + 2 * ts.se : null,
    flipMonths: [...flipHM.entries()].map(([k, n]) => ({ index: k.split(" ")[0], month: k.split(" ")[1], sessions: n })),
  };
}
function fullBlock(idx) {
  const C = idx.filter(inC);
  const h4 = clusterStat(byMonthSum(C, (i) => F[i] - Y[i]));
  return {
    all: shapeOf(idx),
    C: shapeOf(C),
    observedRate: idx.length ? mean(idx.map((i) => Y[i])) : null,
    observedRateC: C.length ? mean(C.map((i) => Y[i])) : null,
    meanF: idx.length ? mean(idx.map((i) => F[i])) : null,
    meanT: idx.length ? mean(idx.map((i) => TT[i])) : null,
    meanE: idx.length ? mean(idx.map((i) => E[i])) : null,
    calibrationC: { F: calib(C, F, Y), T: calib(C, TT, Y), E: calib(C, E, Y) },
    calibrationAllSessionsF: calib(idx, F, Y),
    gainE: gainStat(idx, E, F, Y),
    gainT: gainStat(idx, TT, F, Y),
    tail: tailBlock(idx),
    hint4: { overstatement: C.length ? h4.mean : null, se: C.length ? h4.se : null, t: C.length ? h4.t : null },
  };
}
const H = [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", ...fullBlock(halfIdx[h]) }));
const W = { half: "whole", ...fullBlock(allIdx) };
const prt = (b) => {
  const c = b.calibrationC.F;
  log(`  ${b.half}: ${b.all.sessions} sessions (${b.all.indexMonths} index-months, ${b.all.calendarMonths} calendar months); C ${b.C.sessions}. Observed flip rate ${pc(b.observedRate, 2)} (C ${pc(b.observedRateC, 2)}); mean stated F ${pc(b.meanF, 2)}, T ${pc(b.meanT, 2)}, E ${pc(b.meanE, 2)}.`);
  for (const [k, x] of Object.entries(b.calibrationC)) log(`      ${k} on C: z ${f(x.z, 2)}, zL ${f(x.zL, 2)}, R ${f(x.R, 3)} (2 SE ${f(x.lo, 3)}..${f(x.hi, 3)}${x.within ? ", inside 0.67-1.5" : ", NOT inside 0.67-1.5"}); passes at 2.2 ${x.passAt22}, at 2.0 ${x.passAt20}`);
  const a = b.calibrationAllSessionsF;
  log(`      F on C+U: z ${f(a.z, 2)}, zL ${f(a.zL, 2)}, R ${f(a.R, 3)} (${f(a.lo, 3)}..${f(a.hi, 3)})`);
  log(`      G_E (vs expanding foreign table) ${f(b.gainE.mean, 5)} nats, SE ${f(b.gainE.se, 5)}, t ${f(b.gainE.t, 2)}; G_T (vs frozen US table) ${f(b.gainT.mean, 5)}, t ${f(b.gainT.t, 2)}`);
  log(`      Tail U: ${b.tail.sessions} sessions, ${b.tail.indexMonths} index-months, ${b.tail.calendarMonths} months; stated sum ${f(b.tail.sumStated, 1)}, flip sessions ${b.tail.flipSessions} in ${b.tail.flipIndexMonths} index-months; rate_U ${pc(b.tail.rateU, 3)} + 2 SE = ${pc(b.tail.upper, 3)}`);
  log(`      hint-4 (on C): mean(F) - observed ${pc(b.hint4.overstatement, 2)}, SE ${pc(b.hint4.se, 2)}, t ${f(b.hint4.t, 2)}`);
};
H.forEach(prt);
prt(W);
log(`  Expanding table used the frozen T for ${eFallbacks} sessions (cells with fewer than 30 earlier sessions).`);

const arm = (filter) => {
  const idx = allIdx.filter(filter);
  const blk = (ix) => ({ ...shapeOf(ix), F: calib(ix.filter(inC), F, Y), gainE: gainStat(ix, E, F, Y) });
  return { halves: [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", ...blk(idx.filter((i) => S[i].half === h)) })), whole: blk(idx) };
};
const unseen = arm(isUnseen);
const preEtf = arm((i) => S[i].m < ETF_M);
const developed = arm((i) => DEVELOPED.includes(DECIDING[S[i].ri]));
const emerging = arm((i) => EMERGING.includes(DECIDING[S[i].ri]));
for (const [name, a] of [["Strictly unseen arm", unseen], ["Pre-ETF arm (before 1996-04)", preEtf], ["Developed", developed], ["Emerging", emerging]]) log(`  ${name}: whole F on C R ${f(a.whole.F.R, 3)} (${f(a.whole.F.lo, 3)}..${f(a.whole.F.hi, 3)}), z ${f(a.whole.F.z, 2)}, zL ${f(a.whole.F.zL, 2)}; G_E t ${f(a.whole.gainE.t, 2)}; ${a.whole.sessions} sessions, ${a.whole.indexMonths} index-months, ${a.whole.calendarMonths} calendar months.`);

// Reliability table for F.
const regime = HM.map((hm, hid) => {
  if (!hm.sessions.length) return null;
  const earlier = HM.filter((o) => o.ri === hm.ri && o.mCheck < hm.mCheck && o.sessions.length).map((o) => o.sessions[0].s60);
  if (!earlier.length) return null;
  return hm.sessions[0].s60 > X.median(earlier) ? "stressed" : "calm";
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
const reliabilityTable = { all: reliability(allIdx), H1: reliability(halfIdx[0]), H2: reliability(halfIdx[1]), calm: reliability(allIdx.filter((i) => regime[S[i].hid] === "calm")), stressed: reliability(allIdx.filter((i) => regime[S[i].hid] === "stressed")), unclassifiedSessions: allIdx.filter((i) => regime[S[i].hid] == null).length };
log("  Reliability of F (whole period, chances in 100): " + reliabilityTable.all.map((b) => `${b.bin}: ${pc(b.meanStated, 2)} stated vs ${pc(b.observedRate, 2)} seen (${b.indexMonths} index-months, ${b.calendarMonths} months)`).join("; "));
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
const marSep = (want) => allIdx.filter((i) => S[i].ri === n225 && [2, 8].includes(S[i].m % 12) === want && inC(i));
const n225Checks = { marchSeptember: calib(marSep(true), F, Y), otherMonths: calib(marSep(false), F, Y) };

// Variants (reported only).
const FK = new Float64Array(N);
const FD = new Float64Array(N);
const FP = new Float64Array(N);
const FR = new Float64Array(N);
const FW = new Float64Array(N);
const FFL = new Float64Array(N);
for (let i = 0; i < N; i++) {
  const s = S[i];
  FK[i] = normCdf(s.lnLP / (kStar * s.s60 * Math.sqrt(s.left)));
  FD[i] = normCdf((s.lnLP - frozen.variants.D.muStar * s.left) / (s.s60 * Math.sqrt(s.left)));
  FP[i] = 1 / (1 + Math.exp(-(frozen.variants.P.a + frozen.variants.P.b * logit(clip(F[i])))));
  FR[i] = normCdf(s.lnLP / (s.s60 * Math.sqrt(s.leftReal)));
  FW[i] = normCdf(s.lnLP / (s.s60 * Math.sqrt(s.leftW)));
  FFL[i] = Math.min(0.99, Math.max(0.01, FW[i]));
}
const rnd2 = seeded(5202);
const Fshuf = new Float64Array(N);
{
  const groups = new Map();
  const scoredHM = HM.map((hm, hid) => hid).filter((hid) => HM[hid].sessions.length);
  for (const hid of scoredHM) {
    const key = `${HM[hid].ri}:${HM[hid].mCheck < SPLIT_M ? 0 : 1}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(hid);
  }
  let k = 0;
  const start = new Map();
  for (let hid = 0; hid < HM.length; hid++) ((start.set(hid, k)), (k += HM[hid].sessions.length));
  for (const hid of scoredHM) {
    const hm = HM[hid];
    const grp = groups.get(`${hm.ri}:${hm.mCheck < SPLIT_M ? 0 : 1}`);
    let other = hid;
    if (grp.length > 1) {
      const r = Math.floor(rnd2() * (grp.length - 1));
      other = grp.filter((x) => x !== hid)[r];
    }
    const os = HM[other].sessions;
    hm.sessions.forEach((s, q) => {
      let best = os[0];
      for (const o of os) if (Math.abs(o.pos - s.pos) < Math.abs(best.pos - s.pos)) best = o;
      Fshuf[start.get(hid) + q] = normCdf(s.lnLP / (best.s60 * Math.sqrt(s.left)));
    });
  }
}
const variantBlock = (p, label, cOnly = true) => ({ label, halves: [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", F: calib(cOnly ? halfIdx[h].filter(inC) : halfIdx[h], p, Y), gainE: gainStat(halfIdx[h], E, p, Y) })), whole: { F: calib(cOnly ? allIdx.filter(inC) : allIdx, p, Y), gainE: gainStat(allIdx, E, p, Y) } });
const variants = {
  kStar: variantBlock(FK, `F with k = k* = ${kStar} (not the registered forecast)`),
  drift: variantBlock(FD, `variant D: drift mu* = ${frozen.variants.D.muStar} per session, fitted on seen data`),
  logistic: variantBlock(FP, `variant P: logistic recalibration a = ${frozen.variants.P.a.toFixed(4)}, b = ${frozen.variants.P.b.toFixed(4)}, fitted on seen data`),
  realisedLeft: variantBlock(FR, "realised sessions left (uses the future calendar; reported only)"),
  weekdayCount: variantBlock(FW, "old weekday count, no floor"),
  oldFloorVoidRule: variantBlock(FFL, "VOID rule: old weekday count with the 1% floor (all scored sessions)", false),
  swingShuffled: variantBlock(Fshuf, "swing-shuffled formula (seed 5202)"),
};
const shufClears = variants.swingShuffled.halves.every((v) => v.gainE.t >= 2);
for (const v of Object.values(variants)) log(`  Variant (reported): ${v.label}: ${v.halves.map((x) => `${x.half} R ${f(x.F.R, 3)} z ${f(x.F.z, 2)} zL ${f(x.F.zL, 2)} G_E t ${f(x.gainE.t, 2)}`).join("; ")}`);
log(`  Top-band misses: ${topBandMisses.map((m) => `${m.month}: ${m.missedSessions} of ${m.topBandSessions} sessions (${m.indexesFlipped.join(", ") || "none"})`).join("; ")}.`);
log(`  N225 March/September checks (C): R ${f(n225Checks.marchSeptember.R, 3)} (${n225Checks.marchSeptember.sessions} sessions); other months R ${f(n225Checks.otherMonths.R, 3)}.`);

// Reported arms: FX, OIL, GOLD (partly seen).
const fx = X.loadFx();
const oil = X.loadOil();
const gold = X.loadGold();
function armScore(label, recs, opts, note) {
  const hms = buildHeld(recs, opts).months;
  const rows = [];
  hms.forEach((m) => m.sessions.forEach((s) => rows.push({ m: m.mCheck, y: m.checkClose <= m.L ? 1 : 0, F: normCdf(s.lnLP / (s.s60 * Math.sqrt(s.left))), T: frozen.T[s.cell].rate, hid: m })));
  const block = (rs) => {
    const cal = (list) => {
      const a = new Map(), b = new Map(), Yy = new Map(), P = new Map();
      for (const r of list) {
        a.set(r.m, (a.get(r.m) ?? 0) + (r.y - r.F) * (1 - 2 * r.F));
        b.set(r.m, (b.get(r.m) ?? 0) + (r.y - r.F));
        Yy.set(r.m, (Yy.get(r.m) ?? 0) + r.y);
        P.set(r.m, (P.get(r.m) ?? 0) + r.F);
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
    const map = new Map();
    for (const r of rs) {
      const x = map.get(r.m) ?? { s: 0, n: 0 };
      x.s += logLoss(r.y, clip(r.T)) - logLoss(r.y, clip(r.F));
      x.n++;
      map.set(r.m, x);
    }
    const gT = clusterStat(map);
    const C = rs.filter((r) => r.F >= TAU);
    return { sessions: rs.length, sessionsC: C.length, indexMonths: new Set(rs.map((r) => r.hid)).size, calendarMonths: new Set(rs.map((r) => r.m)).size, observedRate: rs.length ? mean(rs.map((r) => r.y)) : null, meanF: rs.length ? mean(rs.map((r) => r.F)) : null, F: cal(C), gainT: { mean: gT.mean, se: gT.se, t: gT.t } };
  };
  const res = { arm: label, label: note, halves: [0, 1].map((h) => ({ half: h === 0 ? "H1" : "H2", ...block(rows.filter((r) => (r.m < SPLIT_M ? 0 : 1) === h)) })), whole: block(rows) };
  log(`  ${label}: whole ${res.whole.sessions} sessions, observed ${pc(res.whole.observedRate, 2)}, stated F ${pc(res.whole.meanF, 2)}; F on C R ${f(res.whole.F.R, 3)}, z ${f(res.whole.F.z, 2)}; G_T t ${f(res.whole.gainT.t, 2)}. ${note.split(":")[0]}.`);
  return res;
}
log("\nREPORTED ARMS (not deciding):");
const arms = [
  armScore("FX", fx.records, { minSwing: 0.001 }, "PARTLY SEEN: the seven majors 2016+ were read for range calibration. Stated prediction: no drift and no asymmetry. Sessions with s60 < 0.001 (pegs) skipped."),
  armScore("OIL", oil.records, {}, "PARTLY SEEN: USO (2006-04+) read for both hints; CL=F 2016+ for range calibration."),
  armScore("GOLD", gold.records, {}, "PARTLY SEEN: GLD (2004-11+) read for both hints; GC=F front month, not roll-adjusted."),
];

// ================================================================ verdict
const condA = H.map((b) => b.calibrationC.F.passAt22);
const condB = H.map((b) => b.gainE.t != null && b.gainE.t >= 2);
const condC = gatesHeld;
const condD = driftOk;
const condE = unseen.whole.F.within;
const condF = W.tail.upper != null && W.tail.upper < 0.01;
const pass = condA.every(Boolean) && condB.every(Boolean) && condC && condD && condE && condF;
const hint4 = H.every((b) => b.hint4.t != null && b.hint4.overstatement > 0 && b.hint4.t >= 2);
const verdict = pass ? "PASS" : "no chance is shown";
const halfVerdict = (k) => `(a) calibration on C ${condA[k] ? "holds" : "fails"}; (b) gain over the expanding table ${condB[k] ? "holds" : "fails"}`;
const verdicts = { H1: halfVerdict(0), H2: halfVerdict(1), unseen: `(e) R interval on the strictly unseen arm ${condE ? "inside 0.67-1.5" : "not inside 0.67-1.5"}`, tail: `(f) rate_U + 2 SE ${condF ? "under" : "not under"} 1 in 100`, overall: verdict };
const siteSentence = pass ? "Chance this month's check turns it out: about N in 100 (N = round(100 x p); 'under 1 in 100' when p < 0.005). Stock funds only (SPY, IWM, EFA, EEM, VNQ)." : "The tracker keeps the level, the distance and the band's raw past flip rate with its count in months, and shows no forecast chance.";
const hint4Sentence = hint4 ? `The plain formula states chances that are too high (fresh markets, sessions stated at 0.5 in 100 or more: ${(100 * W.calibrationC.F.meanStated).toFixed(1)} in 100 stated against ${(100 * W.calibrationC.F.observed).toFixed(1)} seen).` : null;
log(`\nChecks: (a) H1 ${condA[0]}, H2 ${condA[1]}; (b) H1 ${condB[0]}, H2 ${condB[1]}; (c) placebo gates ${condC}; (d) stage-1 drift ${condD}; (e) unseen arm ${condE}; (f) tail ${condF}.`);
log(`Hint-4 line (over-statement repeats on fresh markets, both halves): ${hint4}.${hint4Sentence ? ` ${hint4Sentence}` : ""}`);
log(`Swing-shuffled formula also clears (b): ${shufClears}${shufClears ? " -> the site may not say 'scaled by recent swing'." : "."}`);
log(`VERDICT: ${verdict}`);
log(`Site sentence: ${siteSentence}`);

const out = {
  ...base2,
  verdict,
  void: false,
  pass,
  verdicts,
  checks: { calibrationH1: condA[0], calibrationH2: condA[1], gainOverEH1: condB[0], gainOverEH2: condB[1], placeboGates: condC, stage1Drift: condD, unseenArmWithin: condE, tailUnder1In100: condF },
  hint4: { holds: hint4, sentence: hint4Sentence },
  siteSentence,
  killText: register.kill,
  smallestDetectable: H.map((b, k) => ({ half: b.half, gainEFromRealData: b.gainE.smallestDetectable, gainEFromPlacebo: placebo.halves[k].detectableGainE, seOfRFromPlacebo: placebo.halves[k].seOfR, seOfRFromRealData: b.calibrationC.F.seR })),
  halves: H,
  whole: W,
  expandingTableFallbacks: eFallbacks,
  mustAlsoReport: { reliability: reliabilityTable, bandRates, unseenArm: unseen, preEtfArm: preEtf, developed, emerging, variants, swingShuffledClearsB: shufClears, topBandMisses, n225Checks, arms, statements: STATEMENTS },
  deviations: DEVIATIONS,
};
const bytes = writeResults(out);
log(`Wrote ${target} (${bytes} bytes). ${secs()}.`);
