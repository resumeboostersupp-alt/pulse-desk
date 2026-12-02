// Register id: 2026-12-02-xasset-swing-within-v2 (research/register.json), registered 2026-12-02
// before any real gap was read. It replaces 2026-12-02-xasset-swing-within, which was VOID at its
// own P2 gate. Redesign, faults and build plan: research/void-tests-redesign-2026-12-02.md.
//
//   node scripts/backtest-swing-within-v2.mjs
//
// Question (unchanged): on 23 foreign stock indexes never used for this question, does each index
// swing more in the month after its own month-end close BELOW its ten-month line than after a close
// ABOVE it? Swing = half the log of the month's daily return variance. Per index, gap = average
// swing after below minus average after above; the gaps are averaged across indexes (Dbar), with the
// registered calendar-month SE (larger of the 12- and 24-month Bartlett windows), t = Dbar / SE.
//
// New decision rule (studentized circular shift): a sample is CLEAR_UP only if t >= 2 AND t is at or
// above the 97.5th percentile of the same t recomputed with every index's below/above labels moved
// round the calendar by 24..M-24 months (Q_hi). PASS needs: gates P1, P2, P3a, P3b all pass; CLEAR_UP
// in H1 (before 2009-07) and H2 (from 2009-07); and CLEAR_UP over the whole period on the strictly
// unseen arm. A failed gate makes the run VOID and no real gap is computed.
//
// ORDER (part of the rule): shapes; registered power; P1 (memoryless, seed 5101); P2 (code check on
// the real label structure); P3a (AR-mixture null, fresh seed 7501) and P3b (fractional d = 0.35 null,
// fresh seed 7502), with the design seed 7301 reported beside them; the gate verdict; only then the
// real SE, Q_lo and Q_hi; only then Dbar and t. Reads only cached files (no network).
// Writes src/lib/swing-within-v2-results.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as X from "./xasset-hints-lib.mjs";
import * as V2 from "./xasset-hints-v2-lib.mjs";

const { DECIDING, DEVELOPED, EMERGING, ETF_SEEN, SPLIT_M, ETF_M, monthNum, monthStr, mean, sdOf, f, withinGap, observations, monthTable, seeded, nw } = X;
const REGISTER_ID = "2026-12-02-xasset-swing-within-v2";
const registerFile = `${X.ROOT}research/register.json`;
const register = JSON.parse(readFileSync(registerFile, "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!register) throw new Error("The registered entry is missing from research/register.json. Stop.");
const at = (p) => new URL(p, import.meta.url).href;
const { PORTFOLIO_ASSETS } = await import(at("../src/lib/portfolio.ts"));

const LO = monthNum("1970-11-01");
const HI = monthNum("2026-11-01");
const THIN_END = monthNum("1991-08-01");
const PATHS = 200;
const P1_SEED = 5101;
const P3_RUNS = Number(process.env.P3_RUNS ?? 400); // registered: 400. Only for a dry run of the code may this be lowered.
const t0 = Date.now();
const log = console.log;
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
log(`Register ${REGISTER_ID} (registered ${register.registered}). No network; cached files only.`);
if (P3_RUNS !== 400) log(`WARNING: P3_RUNS = ${P3_RUNS}, not the registered 400. This run is a code dry run and cannot decide anything.`);

// ================================================================ 1. inputs, hashes, shapes (dates and states only)
const idxManifestSha = X.sha256Of(`${X.CACHE}xasset-idx-manifest.json`);
const records = DECIDING.map((s) => X.loadIndex(s));
const tables = records.map((r) => monthTable(r));
const inputs = records.map((r) => ({ file: r.hash.file, sha256: r.hash.sha256, checkedAgainst: r.hash.manifest }));
log(`\nAll 23 index files match their sha256 in xasset-idx-manifest.json (manifest itself sha256 ${idxManifestSha}).`);

const allObs = observations(tables, LO, HI);
const shapeRows = records.map((r, i) => {
  const o = allObs.filter((x) => x.i === i);
  const ms = r.manifestShape;
  return {
    index: DECIDING[i],
    firstSession: r.first,
    segments: r.segments.length,
    breakMonths: r.breakMonths.map(monthStr),
    staleMonths: [...r.staleMonths].sort((a, b) => a - b).map(monthStr),
    scorableMonths: o.length,
    firstScorable: o.length ? monthStr(Math.min(...o.map((x) => x.m))) : null,
    manifestScorableMonths: ms?.scorableMonths ?? null,
    muhuratDropped: r.dropped.muhurat,
  };
});
log("\nSHAPE (dates and states only, no swing paired with a state). Per index: segments, reset-break months, stale months, scorable months (manifest figure).");
for (const s of shapeRows) log(`  ${s.index.padEnd(10)} from ${s.firstSession}: ${s.segments} segment(s); breaks ${s.breakMonths.join(" ") || "none"}; stale ${s.staleMonths.length}; scorable ${s.scorableMonths} from ${s.firstScorable} (manifest ${s.manifestScorableMonths})${s.muhuratDropped.length ? `; Muhurat rows dropped: ${s.muhuratDropped.join(", ")}` : ""}`);
const manifestDiffs = shapeRows.filter((s) => s.scorableMonths !== s.manifestScorableMonths).map((s) => `${s.index}: ${s.scorableMonths} vs manifest ${s.manifestScorableMonths}`);
log(`  Differences from the manifest's scorable counts: ${manifestDiffs.length ? manifestDiffs.join("; ") : "none"}.`);

const sortedM = allObs.map((o) => o.m).sort((a, b) => a - b);
const medianMonth = sortedM[Math.floor(sortedM.length / 2)];
let bestSplit = null;
let bestGap = Infinity;
for (let s = LO; s <= HI + 1; s++) {
  let before = 0;
  for (const m of sortedM) if (m < s) before++;
  const g = Math.abs(before - (sortedM.length - before));
  if (g < bestGap) ((bestGap = g), (bestSplit = s));
}
log(`  ${sortedM.length} series-months in all; the median series-month is ${monthStr(medianMonth)}; the balancing month boundary is ${monthStr(bestSplit)}.`);
if (bestSplit !== SPLIT_M) throw new Error(`The split recomputed from dates is ${monthStr(bestSplit)}, not 2009-07. Stop.`);

const HALVES = [
  { id: "H1", m0: LO, m1: SPLIT_M - 1, q: 8 },
  { id: "H2", m0: SPLIT_M, m1: HI, q: 6 },
];
const inHalf = (h) => (o) => o.m >= h.m0 && o.m <= h.m1;
const unseenOk = (i, m) => !(ETF_SEEN.includes(DECIDING[i]) && m >= ETF_M);
const unseenFilter = (o) => unseenOk(o.i, o.m);
const unseenLabel = (i, mp) => unseenOk(i, mp + 1); // a shifted label month mp is the state behind observation month mp+1
for (const h of HALVES) {
  const o = allObs.filter(inHalf(h));
  log(`  ${h.id} ${monthStr(h.m0)}..${monthStr(h.m1)}: ${o.length} series-months in ${new Set(o.map((x) => x.m)).size} calendar months (range M = ${h.m1 - h.m0 + 1}); strictly unseen arm ${o.filter(unseenFilter).length}; pre-ETF (before 1996-04) ${o.filter((x) => x.m < ETF_M).length}.`);
}
log(`  Whole 1970-11..2026-11: M = ${HI - LO + 1}; strictly unseen arm ${allObs.filter(unseenFilter).length} series-months.`);
// Count of indexes by year; the thin early years (calendar months with fewer than 10 indexes observed).
const perMonthCount = new Map();
for (const o of allObs) perMonthCount.set(o.m, (perMonthCount.get(o.m) ?? new Set()).add(o.i));
const indexesByYear = [];
for (let y = 1970; y <= 2026; y++) indexesByYear.push({ year: y, indexes: new Set(allObs.filter((o) => Math.floor(o.m / 12) === y).map((o) => o.i)).size });
let lastThin = null;
for (let m = LO; m <= HI; m++) if ((perMonthCount.get(m)?.size ?? 0) < 10) lastThin = m;
log(`  Indexes observed by year: ${indexesByYear.filter((r) => r.year % 5 === 0 || r.year === 1991).map((r) => `${r.year} ${r.indexes}`).join(", ")}.`);
log(`  Last calendar month with fewer than 10 indexes observed: ${monthStr(lastThin)} (registered thin early years 1970-11..1991-08).`);

// ---- reported arms and the seen arm: build and print shapes
const fx = X.loadFx();
const oil = X.loadOil();
const gold = X.loadGold();
const fxTables = fx.records.map((r) => monthTable(r));
const oilTables = oil.records.map((r) => monthTable(r));
const goldTables = gold.records.map((r) => monthTable(r));
const NINE = PORTFOLIO_ASSETS.map(([s]) => s);
const TWELVE = "QQQ DIA MDY EWJ EWG EWU EWC EWA LQD HYG SLV USO".split(" ");
const seenHashes = [];
function seenIndustries() {
  const file = "below-line-swing-49_Industry_Portfolios_daily.csv";
  seenHashes.push(X.checkedHash(file, false));
  const lines = readFileSync(`${X.CACHE}${file}`, "latin1").split(/\r?\n/);
  const title = lines.findIndex((line) => /Average Value Weighted Returns/i.test(line));
  let head = title + 1;
  while (!lines[head].trim().startsWith(",")) head++;
  const names = lines[head].split(",").slice(1).map((c) => c.trim());
  const days = [];
  const rets = names.map(() => []);
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) break;
    days.push(`${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`);
    names.forEach((_, k) => {
      const v = Number(cells[k + 1]);
      rets[k].push(!Number.isFinite(v) || v <= -99 ? NaN : v / 100);
    });
  }
  return names.map((name, k) => {
    const bad = new Set();
    rets[k].forEach((x, t) => Number.isNaN(x) && bad.add(days[t].slice(0, 7)));
    const firstClean = [...new Set(days.map((d) => d.slice(0, 7)))].find((m) => !bad.has(m));
    const rows = [];
    let level = 1;
    rets[k].forEach((x, t) => {
      if (days[t].slice(0, 7) < firstClean || Number.isNaN(x) || days[t] > X.LAST_DAY) return;
      if (!rows.length) {
        rows.push({ date: days[t], close: 1 });
        return;
      }
      level *= 1 + x;
      rows.push({ date: days[t], close: level });
    });
    return X.buildRecord(`IND ${name}`, rows);
  });
}
function seenFunds() {
  return [...NINE, ...TWELVE].map((s) => {
    const file = `below-line-swing-yahoo-${s}.json`;
    seenHashes.push(X.checkedHash(file, false));
    const rows = JSON.parse(readFileSync(`${X.CACHE}${file}`, "utf8")).filter(([d, c]) => d <= X.LAST_DAY && c > 0).map(([date, close]) => ({ date, close }));
    return X.buildRecord(`FUND ${s}`, rows);
  });
}
const indRecs = seenIndustries();
const fundRecs = seenFunds();
const indTables = indRecs.map((r) => monthTable(r));
const fundTables = fundRecs.map((r) => monthTable(r));
const armShape = (label, recs, tbs) => {
  const o = observations(tbs, 0, HI);
  return { arm: label, series: recs.length, seriesMonths: o.length, H1: o.filter((x) => x.m < SPLIT_M).length, H2: o.filter((x) => x.m >= SPLIT_M).length, from: o.length ? monthStr(Math.min(...o.map((x) => x.m))) : null, breaks: recs.reduce((a, r) => a + r.breakMonths.length, 0), stale: recs.reduce((a, r) => a + r.staleMonths.size, 0) };
};
const armShapes = [armShape("FX (partly seen)", fx.records, fxTables), armShape("OIL (partly seen)", oil.records, oilTables), armShape("GOLD (partly seen)", gold.records, goldTables), armShape("SEEN 49 US industries", indRecs, indTables), armShape("SEEN 21 funds", fundRecs, fundTables)];
log("\nSHAPE of the reported arms (series-months with a state the month before and a swing):");
for (const a of armShapes) log(`  ${a.arm.padEnd(24)} ${a.series} series, ${a.seriesMonths} series-months from ${a.from} (H1 ${a.H1}, H2 ${a.H2}); ${a.breaks} break months, ${a.stale} stale months.`);

// ---- the three deciding samples (label structure only; x attached later)
const SAMPLES = [
  { id: "H1", label: "first half, 23 indexes", m0: HALVES[0].m0, m1: HALVES[0].m1, base: allObs.filter(inHalf(HALVES[0])), labelOk: null, q: 8 },
  { id: "H2", label: "second half, 23 indexes", m0: HALVES[1].m0, m1: HALVES[1].m1, base: allObs.filter(inHalf(HALVES[1])), labelOk: null, q: 6 },
  { id: "WU", label: "whole period, strictly unseen arm", m0: LO, m1: HI, base: allObs.filter(unseenFilter), labelOk: unseenLabel, q: 11 },
];
for (const s of SAMPLES) s.engine = V2.makeSample(s.base, tables, s.m0, s.m1, s.labelOk);
const unitChecks = { shiftOffsets: V2.checkShiftOffsets(SAMPLES.map((s) => s.engine.M)) };
log(`\nUNIT CHECK: references use offsets 24..M-24 only (M = ${SAMPLES.map((s) => s.engine.M).join(", ")}): passes.`);

// ================================================================ 2. power, stated in advance (registered)
log(`\nPOWER (registered in advance, from the P3a model with a true gap added to every BELOW observation):\n  ${register.power}`);

// ================================================================ 3. placebo P1 (memoryless, exactly as registered)
function oldMeasure(obs) {
  const by = new Map();
  for (const o of obs) {
    let a = by.get(o.m);
    if (!a) by.set(o.m, (a = [0, 0, 0, 0]));
    a[2 * o.below] += o.x;
    a[2 * o.below + 1]++;
  }
  const gaps = [...by.entries()].sort((a, b) => a[0] - b[0]).filter(([, a]) => a[1] > 0 && a[3] > 0).map(([, a]) => a[2] / a[3] - a[0] / a[1]);
  return nw(gaps, 1);
}
const D0 = Math.min(...records.map((r) => X.dayNum(r.segments[0].dates[0])));
const D1 = Math.max(...records.map((r) => X.dayNum(r.segments.at(-1).dates.at(-1))));
const flat = records.map((r) => {
  const ret = [];
  const where = [];
  const day = [];
  r.segments.forEach((seg, si) => {
    for (let t = 1; t < seg.dates.length; t++) {
      ret.push(seg.closes[t] / seg.closes[t - 1] - 1);
      where.push([si, t]);
      day.push(X.dayNum(seg.dates[t]));
    }
  });
  const lookup = new Int32Array(D1 - D0 + 1).fill(-1);
  day.forEach((d, p) => (lookup[d - D0] = p));
  return { ret: Float64Array.from(ret), where, day, lookup };
});
const splitDay = X.dayNum(`${monthStr(SPLIT_M)}-01`);
const halfOfDay = (d) => (d < splitDay ? 0 : 1);
const unionDays = [0, 1].map((h) => [...new Set(flat.flatMap((fl) => fl.day.filter((d) => halfOfDay(d) === h)))].sort((a, b) => a - b));
const ownDays = flat.map((fl) => [0, 1].map((h) => fl.day.map((d, p) => (halfOfDay(d) === h ? p : -1)).filter((p) => p >= 0)));
function p1Path(h, random) {
  const union = unionDays[h];
  const next = flat.map((fl) => Float64Array.from(fl.ret));
  for (const d of union) {
    const u = union[Math.floor(random() * union.length)];
    for (let i = 0; i < flat.length; i++) {
      const pos = flat[i].lookup[d - D0];
      if (pos < 0) continue;
      const pu = flat[i].lookup[u - D0];
      if (pu >= 0) next[i][pos] = flat[i].ret[pu];
      else {
        const own = ownDays[i][h];
        next[i][pos] = flat[i].ret[own[Math.floor(random() * own.length)]];
      }
    }
  }
  return records.map((r, i) => {
    const rets = r.segments.map((seg) => new Float64Array(seg.dates.length));
    flat[i].where.forEach(([si, t], p) => (rets[si][t] = next[i][p]));
    return monthTable(r, rets);
  });
}
log(`\nGATE P1 (tilt, memoryless: ${PATHS} paths per half, mulberry32 seed ${P1_SEED}, one stream). Gate: |mean of Dbar| <= 0.2 x its SD across paths.`);
const random = seeded(P1_SEED);
const p1 = HALVES.map((h, hi) => {
  const dbars = [];
  const ts = [];
  const olds = [];
  const oldTs = [];
  for (let p = 0; p < PATHS; p++) {
    const tb = p1Path(hi, random);
    const o = observations(tb, h.m0, h.m1);
    const g = withinGap(o, h.m0, h.m1);
    dbars.push(g.Dbar);
    ts.push(g.t);
    const om = oldMeasure(o);
    olds.push(om.mean);
    oldTs.push(om.t);
  }
  const m = mean(dbars);
  const sd = sdOf(dbars);
  const res = { half: h.id, paths: PATHS, seed: P1_SEED, meanDbar: m, sdDbar: sd, gateRatio: sd > 0 ? Math.abs(m) / sd : null, held: Math.abs(m) <= 0.2 * sd, shareTOver2: ts.filter((t) => t != null && t >= 2).length / PATHS, shareTUnderMinus2: ts.filter((t) => t != null && t <= -2).length / PATHS, oldMeasureMeanGap: mean(olds), oldMeasureSd: sdOf(olds), oldMeasureShareTOver2: oldTs.filter((t) => t != null && t >= 2).length / PATHS };
  log(`  ${h.id}: mean Dbar over paths ${f(res.meanDbar, 4)} log, SD ${f(res.sdDbar, 4)}, |mean|/SD ${f(res.gateRatio, 3)} (limit 0.2) -> ${res.held ? "HOLDS" : "FAILS"}. Paths with t >= 2: ${(100 * res.shareTOver2).toFixed(1)}%, t <= -2: ${(100 * res.shareTUnderMinus2).toFixed(1)}%.`);
  log(`      old cross-sectional measure on the same paths (its built-in tilt): mean ${f(res.oldMeasureMeanGap, 4)} log, SD ${f(res.oldMeasureSd, 4)}, paths with t >= 2: ${(100 * res.oldMeasureShareTOver2).toFixed(1)}%.`);
  return res;
});
log(`  (${secs()})`);

// ================================================================ 4. P2: code check of the decision rule on the real label structure
// Real swings with labels shifted by s >= 24 only; the real alignment (s = 0) is not scored here.
const pc1 = (x) => `${(100 * x).toFixed(1)}%`;
log("\nGATE P2 (code check, NOT an independent size check: near-automatic for a rank rule). For each offset s0 = 24..M-24 the labels shifted by s0 are taken as pseudo-real and judged by the full rule against offsets in 24..M-24 at circular distance >= 24 from s0. Gate: CLEAR_UP share <= 8% and CLEAR_DOWN share <= 8%, in each sample.");
const P2_EXPECTED = { H1: [0.046, 0.041], H2: [0.043, 0.043], WU: [0.016, 0.035] };
const realX = SAMPLES.map((s) => Float64Array.from(s.base.map((o) => o.x)));
const shiftedReal = SAMPLES.map((s, k) => s.engine.refStats(realX[k])); // real swings, shifted labels only
const p2 = SAMPLES.map((s, k) => {
  const ref = shiftedReal[k];
  const M = s.engine.M;
  let up = 0;
  let down = 0;
  let oldUp = 0;
  let oldDown = 0;
  let judged = 0;
  for (const r0 of ref) {
    if (r0.t == null) continue;
    const others = ref.filter((r) => r.t != null && Math.min(Math.abs(r.s - r0.s), M - Math.abs(r.s - r0.s)) >= 24).map((r) => r.t);
    const dcs = V2.decide(r0.t, V2.refQuantiles(others));
    judged++;
    up += dcs.clearUp;
    down += dcs.clearDown;
    oldUp += r0.t >= 2;
    oldDown += r0.t <= -2;
  }
  const validT = ref.filter((r) => r.t != null).map((r) => r.t);
  const res = { sample: s.id, offsets: ref.length, judged, shareClearUp: up / judged, shareClearDown: down / judged, held: up / judged <= 0.08 && down / judged <= 0.08, expectedFromDesign: { up: P2_EXPECTED[s.id][0], down: P2_EXPECTED[s.id][1] }, oldRuleShareTOver2: oldUp / judged, oldRuleShareTUnderMinus2: oldDown / judged, meanT: mean(validT), sdT: sdOf(validT), meanSe: mean(ref.filter((r) => r.se != null).map((r) => r.se)) };
  log(`  ${s.id} (${s.label}): ${judged} offsets judged; CLEAR_UP ${pc1(res.shareClearUp)}, CLEAR_DOWN ${pc1(res.shareClearDown)} (design expected ${pc1(P2_EXPECTED[s.id][0])} / ${pc1(P2_EXPECTED[s.id][1])}) -> ${res.held ? "HOLDS" : "FAILS"}. Old rule (t alone): ${pc1(res.oldRuleShareTOver2)} / ${pc1(res.oldRuleShareTUnderMinus2)}; t across offsets mean ${f(res.meanT, 2)}, SD ${f(res.sdT, 2)}.`);
  return res;
});
log(`  (${secs()})`);

// ================================================================ 5. P3a / P3b: independent size checks on synthetic swings with the real labels
const sw = V2.swingStats(tables); // swings on their own: per-index mean and SD, pooled autocorrelation, cross-index rho
const arFit = V2.fitArMix(sw.target);
log(`\nSYNTHETIC NULL MODEL (fitted on swings alone, never paired with states): autocorrelation ${V2.ACF_LAGS.map((l, k) => `${l}:${sw.target[k].toFixed(2)}`).join(" ")}; mean pairwise same-month correlation rho ${sw.rho.toFixed(3)} over ${sw.pairs} index pairs (expected 0.56).`);
log(`  AR mixture: phi ${arFit.phi.map((x) => x.toFixed(3)).join(", ")}; weights ${arFit.w.map((x) => x.toFixed(3)).join(", ")}; white ${arFit.white.toFixed(3)} (expected phi 0.31, 0.92, 0.99; weights 0.361, 0.495, 0.084; white 0.060). Fitted ${V2.ACF_LAGS.map((l, k) => `${l}:${arFit.fitted[k].toFixed(2)}`).join(" ")}.`);
const M0 = LO - 400;
const NM = HI - M0 + 1;
for (const s of SAMPLES) {
  s.compiled = s.engine.compile();
  s.real0 = s.engine.shift(0);
}
function p3Run(name, kind, seed, runs) {
  const gen = V2.longMemoryNull(kind, { fit: arFit, d: 0.35, NM, keepFrom: LO - M0 });
  const rnd = seeded(seed);
  const acc = SAMPLES.map(() => ({ up: 0, down: 0, oldUp: 0, oldDown: 0, n: 0, ratio: [] }));
  const sq = Math.sqrt(sw.rho);
  const sq1 = Math.sqrt(1 - sw.rho);
  for (let run = 0; run < runs; run++) {
    const fC = gen(rnd);
    const e = DECIDING.map(() => gen(rnd));
    SAMPLES.forEach((s, k) => {
      const x = new Float64Array(s.base.length);
      s.base.forEach((o, j) => (x[j] = sw.mu[o.i] + sw.sd[o.i] * (sq * fC[o.m - M0] + sq1 * e[o.i][o.m - M0])));
      const r = s.engine.stat(s.real0, x);
      const ref = s.compiled.map((sh) => s.engine.stat(sh, x));
      const ts = ref.filter((g) => g && g.t != null).map((g) => g.t);
      const dcs = V2.decide(r?.t ?? null, V2.refQuantiles(ts));
      const a = acc[k];
      a.n++;
      a.up += dcs.clearUp;
      a.down += dcs.clearDown;
      a.oldUp += r?.t != null && r.t >= 2;
      a.oldDown += r?.t != null && r.t <= -2;
      const ds = ref.filter((g) => g).map((g) => g.Dbar);
      if (r?.se) a.ratio.push(sdOf(ds) / r.se);
    });
    if ((run + 1) % 100 === 0) log(`    ${name}: ${run + 1} runs (${secs()})`);
  }
  return SAMPLES.map((s, k) => {
    const a = acc[k];
    return { sample: s.id, runs: a.n, shareClearUp: a.up / a.n, shareClearDown: a.down / a.n, held: a.up / a.n <= 0.06 && a.down / a.n <= 0.06, oldRuleShareTOver2: a.oldUp / a.n, oldRuleShareTUnderMinus2: a.oldDown / a.n, meanShiftSdOverSe: mean(a.ratio) };
  });
}
const P3_EXPECTED = {
  P3a: { H1: "0.5-0.8% / 1.3-2.0%", H2: "2.5-3.8% / 3.0-4.3%", WU: "0.5-0.7% / 1.5-2.7%" },
  P3b: { H1: "1.0% / 1.5%", H2: "3.0% / 4.5%", WU: "not run in review" },
  design7301: { H1: "0.8% / 1.3%", H2: "3.8% / 4.3%", WU: "0.5% / 1.5% (200 runs)" },
};
const p3 = {};
for (const [key, kind, seed, gate, label] of [
  ["P3a", "ar3", 7501, true, "GATE P3a (independent size check, the design's AR-mixture null, FRESH seed 7501)"],
  ["P3b", "fd", 7502, true, "GATE P3b (independent size check, a different, slower memory: fractional noise d = 0.35, FRESH seed 7502)"],
  ["design7301", "ar3", 7301, false, "REPORTED ONLY: the design seed 7301 (already spent; cannot certify the rule)"],
]) {
  log(`\n${label}; ${P3_RUNS} runs, mulberry32, one stream, Box-Muller normals; full rule in H1, H2 and the unseen whole period.${gate ? " Gate: CLEAR_UP share <= 6% and CLEAR_DOWN share <= 6% in each." : ""}`);
  const res = p3Run(key, kind, seed, P3_RUNS);
  for (const r of res) log(`  ${r.sample}: CLEAR_UP ${pc1(r.shareClearUp)}, CLEAR_DOWN ${pc1(r.shareClearDown)} (expected ${P3_EXPECTED[key][r.sample]})${gate ? ` -> ${r.held ? "HOLDS" : "FAILS"}` : ""}. Old rule (t >= 2 alone): ${pc1(r.oldRuleShareTOver2)} / ${pc1(r.oldRuleShareTUnderMinus2)}; shift SD of Dbar / registered SE ${f(r.meanShiftSdOverSe, 2)}.`);
  p3[key] = { kind: kind === "ar3" ? "AR mixture (three AR(1) parts plus white noise, 400-month burn-in)" : "fractional noise d = 0.35 (900 moving-average weights, unit variance)", seed, runs: P3_RUNS, isGate: gate, samples: res };
}

// ================================================================ 6. the gate verdict
const gateList = [
  ...p1.map((r) => ({ gate: `P1 ${r.half}`, held: r.held })),
  ...p2.map((r) => ({ gate: `P2 ${r.sample}`, held: r.held })),
  ...p3.P3a.samples.map((r) => ({ gate: `P3a ${r.sample}`, held: r.held })),
  ...p3.P3b.samples.map((r) => ({ gate: `P3b ${r.sample}`, held: r.held })),
];
const gatesHeld = gateList.every((g) => g.held) && P3_RUNS === 400;
log(`\nGATES: ${gateList.map((g) => `${g.gate} ${g.held ? "holds" : "FAILS"}`).join("; ")}.`);
log(`All gates hold: ${gatesHeld}.${P3_RUNS !== 400 ? " (Dry run: not the registered 400 P3 runs, so nothing is read.)" : ""}`);

const target = fileURLToPath(new URL("../src/lib/swing-within-v2-results.ts", import.meta.url));
const NULLABLE = new Set(["Dbar", "ratio", "se", "t", "se12", "se24", "t12", "t24", "D", "mean", "meanGap", "gateRatio", "beta", "betaPrev", "qLo", "qHi", "pRot", "shiftSdDbar", "shiftSdOverSe", "effectiveShifts", "sumRho", "firstScorable", "manifestScorableMonths", "from", "X", "meanT", "sdT", "meanSe", "oldMeasureMeanGap", "oldMeasureSd", "count", "smallestDetectable", "critical", "df", "meanShiftSdOverSe", "tH1", "tH2", "tWholeUnseen", "twoSe", "qHiTimesSe"]);
function writeResults(out) {
  const type = X.tsType(out, NULLABLE);
  const text = `// Generated by \`node scripts/backtest-swing-within-v2.mjs\`. Do not edit by hand.\n/** Results of register entry ${REGISTER_ID}. Swing = 0.5 x ln(variance of the month's daily returns); gaps are in log units; t uses the larger of the 12- and 24-month Bartlett calendar-month SEs; Q_lo and Q_hi are the 2.5th and 97.5th percentiles of t over label shifts of 24..M-24 months. */\nexport type SwingWithinV2 = ${type};\n\nexport const swingWithinV2: SwingWithinV2 = ${JSON.stringify(out, null, 1)};\n`;
  writeFileSync(target, text);
  return text.length;
}
const STATEMENTS = [
  "The 1970s of the first half rest on one index (N225 alone until 1980-05); fewer than 10 indexes are observed in every month up to 1991-08, so the thin early years are reported as their own arm.",
  "The 1987, 1998, 2000-02, 2008, 2020 and 2022 world sell-offs are shared across markets, so count episodes, not months.",
  "EFA (2001+) and EEM (2003+) held these markets inside aggregates whose swing results were read, so after 2003 the sample is fresh in series, not in time.",
  "A pass does not show that 'out' adds anything beyond recent swing; only the conditional regression speaks to that, and it is reported only.",
  "This is a statement about swing (the size of moves), never about direction or protection. On a pass the sentence is for stock funds only; no FX, oil, gold, developed, emerging, thin-early-years or fixed-block sentence may be shown.",
  "H1's reference is conservative: shifted samples are thinner because late-starting indexes lose observations whose shifted label month precedes their start, so false clear results run about 0.5-1% against 2.5% intended, and H1 power is lower.",
  "P2 is a code check of the decision rule against its own reference and is near-automatic for a rank rule; P3a and P3b (fresh seeds 7501 and 7502) are the independent size checks. Seed 7301 was used to choose the method and is reported only.",
];
const DEVIATIONS = [
  "The split is the month boundary that best balances series-months, recomputed from dates; it is 2009-07 as registered (the plain median series-month is printed beside it).",
  "P1 is unchanged from the original entry: it redraws only returns dated inside the half; a half's first months take their state from real month ends just before the half.",
  "The wrapped calendar range for every shift is every month from the sample's first to last month (464, 209 and 673), including months with no observation.",
  "Strictly unseen arm under a shift: a label taken from month m' is dropped when observation month m'+1 of that index is excluded (N225, FTSE, GDAXI, GSPTSE or AORD from 1996-04), as in the design code; the real alignment drops observations from 1996-04 of those five.",
  "P3 synthetic swings: mu_i and sd_i are each index's own mean and SD over all its monthly swings; the pooled autocorrelation and rho use each index's overall mean (as in the design code); every series starts at zero 400 months before 1970-11 (the fractional series uses its 900-weight moving average over draws from before that, and only months from 1970-11 are computed); one synthetic swing set per run is scored in H1, H2 and the unseen whole period.",
  "P3 AR-mixture fit: the phi grid is the registered 0.300..0.995 in exact steps of 0.005 (140 values). The design code built its grid by adding 0.005 repeatedly in floating point, which stopped at 0.990, so the entry's expected fit (phi 0.31, 0.92, 0.99) came from a grid without 0.995; on the registered grid the least-squares fit is phi 0.300, 0.920, 0.995 (weights 0.359, 0.514, 0.071, white 0.057, squared error 0.00170 against 0.00178). The fit uses swings alone, so this was settled before any real gap was read.",
  "Reported arms (developed, emerging, pre-ETF, thin early years, FX, OIL, GOLD, seen) are scored with the same studentized rule over their own calendar range; the seen arm keeps each series' full history with the same 2009-07 split.",
  "When the gates fail, the real SE, Q_lo and Q_hi and every real gap are left uncomputed (the entry orders them after the gates).",
  `GOLD arm: GC=F under the gmtoffset date rule has ${gold.duplicateDates.length} duplicate date(s) (${gold.duplicateDates.join(", ")}); the later row is kept, because the stop rule is written for the 23 indexes and gold is reported only.`,
];
const base = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: register.registered,
  replaces: "2026-12-02-xasset-swing-within (VOID at its own P2 gate before any real gap was read)",
  claim: register.claim,
  passRule: register.passRule,
  inputs: { register: { file: "research/register.json", sha256: X.sha256Of(registerFile) }, indexManifest: { file: "xasset-idx-manifest.json", sha256: idxManifestSha }, indexes: inputs, fx: fx.hash, oil: oil.hashes, gold: gold.hash, seen: seenHashes },
  shape: { perIndex: shapeRows, manifestDifferences: manifestDiffs, seriesMonths: sortedM.length, medianSeriesMonth: monthStr(medianMonth), split: monthStr(bestSplit), indexesByYear, lastThinMonth: monthStr(lastThin), arms: armShapes },
  powerStatedInAdvance: register.power,
  unitChecks,
  nullModel: { acfLags: V2.ACF_LAGS, acf: sw.target, rho: sw.rho, indexPairs: sw.pairs, arPhi: arFit.phi, arWeights: arFit.w, white: arFit.white, fittedAcf: arFit.fitted, fdD: 0.35, fdWeights: 900, burnInMonths: 400 },
  gates: { p1, p2, p3a: p3.P3a, p3b: p3.P3b, list: gateList, allHeld: gatesHeld },
  p3DesignSeed7301: p3.design7301,
};

if (!gatesHeld) {
  const failed = gateList.filter((g) => !g.held).map((g) => g.gate);
  const why = P3_RUNS !== 400 ? `dry run with ${P3_RUNS} P3 runs (not the registered 400)` : `gate(s) failed: ${failed.join(", ")}`;
  const notComputed = "Not computed: the run is VOID, and the entry forbids reading any real gap before the rule is fixed and registered again.";
  const stateCounts = HALVES.map((h) => {
    const obs = allObs.filter(inHalf(h));
    const below = obs.filter((o) => o.below);
    return { half: h.id, seriesMonths: obs.length, belowSeriesMonths: below.length, aboveSeriesMonths: obs.length - below.length, calendarMonthsWithBelow: new Set(below.map((o) => o.m)).size };
  });
  const out = {
    ...base,
    verdict: "VOID",
    void: true,
    pass: false,
    voidReason: `VOID: ${why}. Nothing is decided and no real gap was read.`,
    verdicts: { H1: "VOID", H2: "VOID", WU: "VOID", overall: "VOID" },
    checks: { gatesHeld, clearUpH1: null, clearUpH2: null, clearUpWholeUnseen: null },
    stateCounts,
    siteSentence: null,
    siteSentenceNote: "VOID: the tracker shows nothing new from this test. The entry's kill rule says a second VOID on the same gate closes hint 5 on these indexes.",
    killText: register.kill,
    mustAlsoReport: { realGaps: notComputed, statements: STATEMENTS },
    deviations: DEVIATIONS,
  };
  const n = writeResults(out);
  log(`\nVERDICT: VOID (${why}). No real gap was read; nothing is decided. Wrote ${target} (${n} bytes). ${secs()}.`);
  process.exit(0);
}

// ================================================================ 7. real SE, Q_lo and Q_hi (before any gap)
log("\nREAL SE AND REFERENCE QUANTILES (the SE and the shifted-label t values do not reveal the real gap's sign):");
const seOnly = SAMPLES.map((s, k) => s.engine.stat(s.real0, realX[k], true));
const quant = SAMPLES.map((s, k) => V2.refQuantiles(shiftedReal[k].map((r) => r.t)));
SAMPLES.forEach((s, k) => log(`  ${s.id}: ${seOnly[k].K} indexes enter; SE ${f(seOnly[k].se, 4)} log (V12 ${f(seOnly[k].se12, 4)}, V24 ${f(seOnly[k].se24, 4)}); smallest detectable gap 2 x SE = ${f(2 * seOnly[k].se, 3)} log (${f(Math.exp(2 * seOnly[k].se), 2)}x); Q_lo ${f(quant[k].qLo, 2)}, Q_hi ${f(quant[k].qHi, 2)} over ${quant[k].n} shifts, so CLEAR_UP needs t >= ${f(Math.max(2, quant[k].qHi), 2)}, a gap of at least ${f(Math.max(2, quant[k].qHi) * seOnly[k].se, 3)} log.`));

// ================================================================ 8. the real gaps (read only now)
log("\nREAL GAPS (below minus above, log swing; ratio = exp of the gap).");
/** The full studentized rule on a sample: real t, reference over shifts, decision and the reported extras. */
function fullRule(engine, x, names, q = null) {
  const r = engine.stat(engine.shift(0), x);
  const ref = engine.refStats(x);
  const ts = ref.filter((g) => g.t != null).map((g) => g.t);
  const ds = ref.filter((g) => g.Dbar != null).map((g) => g.Dbar);
  const qq = V2.refQuantiles(ts);
  const dcs = r ? V2.decide(r.t, qq) : { clearUp: false, clearDown: false };
  const eff = V2.effectiveShifts(ref.map((g) => g.Dbar));
  const shiftSd = ds.length > 1 ? sdOf(ds) : null;
  const obsIn = engine.base;
  const wg = withinGap(obsIn.map((o, k) => ({ ...o, x: x[k] })), engine.m0, engine.m1, names);
  const im = q ? V2.imBlocks(obsIn, x, engine.m0, engine.m1, q) : null;
  return {
    from: monthStr(engine.m0),
    to: monthStr(engine.m1),
    calendarMonths: engine.M,
    seriesMonths: obsIn.length,
    K: r?.K ?? 0,
    Dbar: r?.Dbar ?? null,
    ratio: r?.Dbar != null ? Math.exp(r.Dbar) : null,
    se: r?.se ?? null,
    t: r?.t ?? null,
    se12: r?.se12 ?? null,
    se24: r?.se24 ?? null,
    t12: r?.t12 ?? null,
    t24: r?.t24 ?? null,
    qLo: qq.qLo,
    qHi: qq.qHi,
    shifts: qq.n,
    clearUp: dcs.clearUp,
    clearDown: dcs.clearDown,
    verdict: dcs.clearUp ? "CLEAR_UP" : dcs.clearDown ? "CLEAR_DOWN" : "not clear",
    oldRuleTOver2: r?.t != null && r.t >= 2,
    pRot: r?.Dbar != null && ds.length ? (1 + ds.filter((d) => d >= r.Dbar).length) / (1 + ds.length) : null,
    shiftSdDbar: shiftSd,
    shiftSdOverSe: shiftSd != null && r?.se ? shiftSd / r.se : null,
    effectiveShifts: eff.effective,
    sumRho: eff.sumRho,
    fixedBlocks: im,
    perIndex: wg.perIndex,
  };
}
const fmt = (g) => `Dbar ${f(g.Dbar, 4)} (about ${f(g.ratio, 3)}x), SE ${f(g.se, 4)}, t ${f(g.t, 2)} [V12 ${f(g.t12, 2)}, V24 ${f(g.t24, 2)}], Q_lo ${f(g.qLo, 2)}, Q_hi ${f(g.qHi, 2)} -> ${g.verdict}; p_rot ${f(g.pRot, 3)}; shift SD of Dbar ${f(g.shiftSdDbar, 4)} (${f(g.shiftSdOverSe, 2)}x SE); effective shifts ${f(g.effectiveShifts, 1)} of ${g.shifts}; ${g.K} indexes`;
const deciding = SAMPLES.map((s, k) => {
  const g = fullRule(s.engine, realX[k], DECIDING, s.q);
  log(`  ${s.id} ${g.from}..${g.to} (${s.label}): ${fmt(g)}.`);
  if (g.fixedBlocks) log(`      fixed blocks (reported only): ${g.fixedBlocks.blocksWithEstimate} of ${g.fixedBlocks.blocks} blocks, t ${f(g.fixedBlocks.t, 2)} (df ${g.fixedBlocks.df}, critical ${f(g.fixedBlocks.critical, 3)}).`);
  return { sample: s.id, label: s.label, ...g };
});
for (const d of deciding.slice(0, 2)) for (const p of d.perIndex) log(`      ${d.sample} ${p.index.padEnd(10)} D ${f(p.D, 3)}  below ${p.below}, above ${p.above}${p.enters ? "" : " (does not enter: fewer than 12 in a state)"}`);

// Per half: below series-months, distinct calendar months with an index below, sell-off episodes.
const halfCounts = HALVES.map((h) => {
  const obs = allObs.filter(inHalf(h));
  const below = obs.filter((o) => o.below);
  const countBelow = new Map();
  for (const o of below) countBelow.set(o.m, (countBelow.get(o.m) ?? 0) + 1);
  let episodes = 0;
  let inRun = false;
  for (let m = h.m0; m <= h.m1; m++) {
    const hit = (countBelow.get(m) ?? 0) >= 8;
    if (hit && !inRun) episodes++;
    inRun = hit;
  }
  log(`  ${h.id}: below series-months ${below.length} of ${obs.length}; distinct calendar months with at least one index below ${countBelow.size}; sell-off episodes (runs of months with 8+ indexes below) ${episodes}.`);
  return { half: h.id, seriesMonths: obs.length, belowSeriesMonths: below.length, aboveSeriesMonths: obs.length - below.length, calendarMonthsWithBelow: countBelow.size, selloffEpisodes: episodes };
});

// Whole period on all 23 (tracker ratio X).
const wholeEngine = V2.makeSample(allObs, tables, LO, HI);
const whole = fullRule(wholeEngine, Float64Array.from(allObs.map((o) => o.x)), DECIDING, 11);
const Xratio = whole.Dbar != null ? Math.exp(whole.Dbar) : null;
log(`  WHOLE (all 23, reported): ${fmt(whole)}. Tracker ratio X = exp(Dbar_all) = ${f(Xratio, 1)}.`);

// Reported arms on the deciding indexes.
const subArm = (filterObs, m0, m1, labelOk = null, q = null) => {
  const obs = allObs.filter(filterObs).filter((o) => o.m >= m0 && o.m <= m1);
  return fullRule(V2.makeSample(obs, tables, m0, m1, labelOk), Float64Array.from(obs.map((o) => o.x)), DECIDING, q);
};
const unseenHalves = HALVES.map((h) => ({ half: h.id, ...subArm(unseenFilter, h.m0, h.m1, unseenLabel, h.q) }));
log(`  Strictly unseen arm by half (reported): ${unseenHalves.map((g) => `${g.half} t ${f(g.t, 2)} Q_hi ${f(g.qHi, 2)} ${g.verdict}`).join("; ")}.`);
const preEtf = subArm(() => true, LO, ETF_M - 1, null, null);
log(`  Pre-ETF arm (months before 1996-04, fresh in series and time; reported): ${fmt(preEtf)}.`);
const thinEarly = subArm(() => true, LO, THIN_END, null, null);
log(`  Thin early years 1970-11..1991-08 (reported only): ${fmt(thinEarly)}.`);
const groupArm = (names) => {
  const keep = (o) => names.includes(DECIDING[o.i]);
  return { halves: HALVES.map((h) => ({ half: h.id, ...subArm(keep, h.m0, h.m1, null, h.q) })), whole: subArm(keep, LO, HI, null, 11) };
};
const developed = groupArm(DEVELOPED);
const emerging = groupArm(EMERGING);
for (const [nm, a] of [["Developed", developed], ["Emerging", emerging]]) log(`  ${nm} (reported): ${a.halves.map((g) => `${g.half} Dbar ${f(g.Dbar, 3)} t ${f(g.t, 2)} ${g.verdict}`).join("; ")}; whole t ${f(a.whole.t, 2)} ${a.whole.verdict}.`);
const oldReal = HALVES.map((h, k) => {
  const om = oldMeasure(allObs.filter(inHalf(h)));
  log(`  Old cross-sectional measure on the 23 (reported): ${h.id} gap ${f(om.mean, 4)}, t ${f(om.t, 2)} (NW lag 1, ${om.count} months); its P1 tilt ${f(p1[k].oldMeasureMeanGap, 4)}.`);
  return { half: h.id, meanGap: om.mean, se: om.se, t: om.t, months: om.count, p1Tilt: p1[k].oldMeasureMeanGap };
});

// ---- conditional regression (x on last month's x and BELOW, index fixed effects), with the same studentized rule.
function condReg(obs, m0, m1) {
  const by = new Map();
  for (const o of obs) {
    let g = by.get(o.i);
    if (!g) by.set(o.i, (g = []));
    g.push(o);
  }
  const rows = [];
  for (const g of by.values()) {
    const my = mean(g.map((o) => o.x));
    const ma = mean(g.map((o) => o.xPrev));
    const mb = mean(g.map((o) => o.below));
    for (const o of g) rows.push({ m: o.m, y: o.x - my, a: o.xPrev - ma, b: o.below - mb });
  }
  let saa = 0, sab = 0, sbb = 0, say = 0, sby = 0;
  for (const r of rows) {
    saa += r.a * r.a;
    sab += r.a * r.b;
    sbb += r.b * r.b;
    say += r.a * r.y;
    sby += r.b * r.y;
  }
  const det = saa * sbb - sab * sab;
  if (!(det > 0)) return { beta: null, betaPrev: null, se: null, t: null, se12: null, se24: null, n: rows.length };
  const i00 = sbb / det, i01 = -sab / det, i11 = saa / det;
  const betaPrev = i00 * say + i01 * sby;
  const beta = i01 * say + i11 * sby;
  const c = new Float64Array(m1 - m0 + 1);
  for (const r of rows) c[r.m - m0] += (i01 * r.a + i11 * r.b) * (r.y - betaPrev * r.a - beta * r.b);
  const se12 = Math.sqrt(X.hacV(c, 12));
  const se24 = Math.sqrt(X.hacV(c, 24));
  const se = Math.max(se12, se24);
  return { beta, betaPrev, se, t: se > 0 ? beta / se : null, se12, se24, n: rows.length };
}
const condObs = allObs.filter((o) => tables[o.i].x.has(o.m - 1)).map((o) => ({ ...o, xPrev: tables[o.i].x.get(o.m - 1) }));
const conditional = HALVES.map((h) => {
  const obs = condObs.filter(inHalf(h));
  const M = h.m1 - h.m0 + 1;
  const r = condReg(obs, h.m0, h.m1);
  const ts = [];
  for (const s of V2.shiftOffsets(M)) {
    const sh = [];
    for (const o of obs) {
      const mp = h.m0 + ((((o.m - 1 - h.m0 + s) % M) + M) % M);
      const st = tables[o.i].state.get(mp);
      if (st !== undefined) sh.push({ ...o, below: st });
    }
    const g = condReg(sh, h.m0, h.m1);
    if (g.t != null) ts.push(g.t);
  }
  const qq = V2.refQuantiles(ts);
  const dcs = V2.decide(r.t, qq);
  log(`  Conditional (reported): ${h.id} BELOW coefficient ${f(r.beta, 4)} log, SE ${f(r.se, 4)}, t ${f(r.t, 2)}; last month's swing coefficient ${f(r.betaPrev, 3)}; ${r.n} obs; Q_lo ${f(qq.qLo, 2)}, Q_hi ${f(qq.qHi, 2)} -> ${dcs.clearUp ? "CLEAR_UP" : dcs.clearDown ? "CLEAR_DOWN" : "not clear"}.`);
  return { half: h.id, beta: r.beta, betaPrev: r.betaPrev, se: r.se, se12: r.se12, se24: r.se24, t: r.t, observations: r.n, qLo: qq.qLo, qHi: qq.qHi, shifts: qq.n, clearUp: dcs.clearUp, clearDown: dcs.clearDown };
});
const addsToRecent = conditional.every((c) => c.clearUp);

// ---- reported arms: FX, OIL, GOLD (partly seen) and the seen industries and funds
function armReport(label, recs, tbs, note, first = LO) {
  const obs = observations(tbs, first, HI);
  const names = recs.map((r) => r.id);
  const m0 = obs.length ? Math.max(first, Math.min(...obs.map((o) => o.m))) : first;
  const one = (a, b) => {
    const o = obs.filter((x) => x.m >= a && x.m <= b);
    return fullRule(V2.makeSample(o, tbs, a, b), Float64Array.from(o.map((x) => x.x)), names);
  };
  const res = { arm: label, label: note, halves: [{ half: "H1", ...one(m0, SPLIT_M - 1) }, { half: "H2", ...one(SPLIT_M, HI) }], whole: one(m0, HI) };
  for (const h of res.halves) delete h.perIndex;
  log(`  ${label}: H1 ${f(res.halves[0].Dbar, 3)} t ${f(res.halves[0].t, 2)} ${res.halves[0].verdict}; H2 ${f(res.halves[1].Dbar, 3)} t ${f(res.halves[1].t, 2)} ${res.halves[1].verdict}; whole ${f(res.whole.Dbar, 3)} t ${f(res.whole.t, 2)} ${res.whole.verdict}. ${note}`);
  return res;
}
log("\nREPORTED ARMS (not deciding):");
const arms = [
  armReport("FX", fx.records, fxTables, "PARTLY SEEN: the seven majors 2016+ were read for range calibration (compare-vol.mjs, backtest-entry.mjs). Stated prediction: mixed sign (yen and franc strengthen in stress)."),
  armReport("OIL", oil.records, oilTables, "PARTLY SEEN: USO (2006-04+) read for both hints; CL=F 2016+ for range calibration. Stated prediction: > 0."),
  armReport("GOLD", gold.records, goldTables, "PARTLY SEEN: GLD (2004-11+) read for both hints; GC=F is front month, not roll-adjusted. Stated prediction: possibly < 0 (Baur 2012)."),
];
const seen = [
  armReport("49 US industries", indRecs, indTables, "SEEN (already read for this question in 2026-12-01-below-line-swing).", 0),
  armReport("21 funds", fundRecs, fundTables, "SEEN (already read for this question in 2026-12-01-below-line-swing).", 0),
];

// ================================================================ 9. verdict
const [dH1, dH2, dWU] = deciding;
const pass = gatesHeld && dH1.clearUp && dH2.clearUp && dWU.clearUp;
const verdict = pass ? "PASS" : "no clear swing difference on foreign markets";
const siteSentence = pass
  ? `After past outs on 23 foreign stock markets (mostly 1990-2026), the next month's typical daily move was about ${Xratio.toFixed(1)} times that after ins. Out means bigger moves are likely, not that a fall is likely.${addsToRecent ? " This adds to what recent swings already show." : ""}`
  : "After past outs, the following month was not shown to differ in swing on fresh markets.";
log(`\nChecks: gates ${gatesHeld}; H1 ${dH1.verdict} (t ${f(dH1.t, 2)}, Q_hi ${f(dH1.qHi, 2)}); H2 ${dH2.verdict} (t ${f(dH2.t, 2)}, Q_hi ${f(dH2.qHi, 2)}); unseen whole ${dWU.verdict} (t ${f(dWU.t, 2)}, Q_hi ${f(dWU.qHi, 2)}). 'Adds to recent swing' allowed: ${addsToRecent}.`);
log(`VERDICT: ${verdict}`);
log(`Site sentence (stock funds only): ${siteSentence}`);

const out = {
  ...base,
  verdict,
  void: false,
  pass,
  verdicts: { H1: dH1.verdict, H2: dH2.verdict, WU: dWU.verdict, overall: verdict },
  checks: { gatesHeld, clearUpH1: dH1.clearUp, clearUpH2: dH2.clearUp, clearUpWholeUnseen: dWU.clearUp, tH1: dH1.t, tH2: dH2.t, tWholeUnseen: dWU.t },
  smallestDetectable: SAMPLES.map((s, k) => ({ sample: s.id, se: seOnly[k].se, twoSe: 2 * seOnly[k].se, qHiTimesSe: quant[k].qHi != null ? Math.max(2, quant[k].qHi) * seOnly[k].se : null })),
  deciding,
  halfCounts,
  whole: { ...whole, X: Xratio != null ? Number(Xratio.toFixed(1)) : null },
  siteSentence,
  siteSentenceNote: pass ? "Shown on stock funds only (never bond, gold or commodity funds)." : "The out card never shows a swing ratio. Hint 5 is closed for stock indexes; no other swing measure or inference rule may be registered on these 23 indexes for this question.",
  addsToRecentSwing: addsToRecent,
  killText: register.kill,
  mustAlsoReport: {
    unseenArm: { halves: unseenHalves, whole: dWU },
    preEtfArm: preEtf,
    thinEarlyYears: thinEarly,
    developed,
    emerging,
    oldCrossSectional: oldReal,
    conditional,
    arms,
    seen,
    statements: STATEMENTS,
  },
  deviations: DEVIATIONS,
};
const bytes = writeResults(out);
log(`Wrote ${target} (${bytes} bytes). ${secs()}.`);
