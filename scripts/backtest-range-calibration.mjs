// Register id: 2026-12-02-range-calibration (registered 2026-12-02).
// Are ranges built from a swing forecast (HAR or EWMA) times empirical quantiles of standardised past moves
// calibrated out of sample: do the 50-, 80- and 95-in-100 ranges hold about that often, in both halves,
// per asset class, weekly and monthly, and also when recent swing was calm, middling or wild?
// Plain Node, no dependencies. Run after backtest-swing-size.mjs: node scripts/backtest-range-calibration.mjs
// Uses the shared forecasts cached as data/cache/xasset-forecasts-*.json (built by the shared library).
import { fileURLToPath } from "node:url";
import * as X from "./xasset-ranges-lib.mjs";

const REGISTER_ID = "2026-12-02-range-calibration";
const REGISTERED = "2026-12-02";
const OUT = fileURLToPath(new URL("../src/lib/range-calibration-results.ts", import.meta.url));
const SWING = fileURLToPath(new URL("../src/lib/swing-size-results.ts", import.meta.url));
const MODELS = ["har", "ewma"];
const LEVELS = [0.5, 0.8, 0.95];
const PROBS = [0.025, 0.1, 0.25, 0.75, 0.9, 0.975];
const QIDX = { 0.5: [2, 3], 0.8: [1, 4], 0.95: [0, 5] }; // indices into PROBS for (lower, upper)
const MIN_Z = [1000, 2500];
const T_TAIL = 2.87;
const DELTA80 = [0.04, 0.06];
const DELTA_POINT = { 0.5: [0.05, 0.08], 0.95: [0.025, 0.035] };
const DELTA_TAIL = { 0.5: [0.04, 0.06], 0.8: [0.03, 0.045], 0.95: [0.02, 0.025] };
const TERCILE_BAND = [0.06, 0.1];
const GATE = [0.04, 0.06];
const GAUSS = { 0.5: 0.6744897501960817, 0.8: 1.2815515655446004, 0.95: 1.959963984540054 };
const CRISES = [{ id: "1987-10", from: "1987-10", to: "1987-10" }, { id: "2008-09..2009-03", from: "2008-09", to: "2009-03" }, { id: "2020-02..2020-04", from: "2020-02", to: "2020-04" }];
const TERCILES = ["calm", "middling", "wild"];
const log = (...a) => console.log(...a);
const r4 = (v) => X.sig(v, 4);

log(`${REGISTER_ID}: do the ranges hold as often as they say?`);
const inputHashes = X.verifyHashes(X.SERIES_FILES);
log(`Step 1. ${Object.keys(inputHashes).length} pinned files re-verified against data/cache/xasset-ranges-manifest.json.`);
const classes = X.loadAll();
X.getForecasts(classes, inputHashes, (m) => log(m));
const swing = X.readTsData(SWING);
if (!swing) log("  NOTE: src/lib/swing-size-results.ts not found; the 'width not shown to beat a constant range' label cannot be set. Run backtest-swing-size.mjs first.");

// ---------- per-series daily ingredients ----------
/** Fenwick-tree regime ranks: for each index t, share of earlier trailing mean r^2 values below the current one. */
function regimes(s) {
  const { M } = X.consts(s.crypto, 0);
  const S = X.prefixSq(s.ret);
  const N = s.ret.length;
  const tm = new Float64Array(N).fill(NaN);
  for (let t = M - 1; t < N; t++) tm[t] = (S[t + 1] - S[t - M + 1]) / M;
  const idx = [];
  for (let t = M - 1; t < N; t++) idx.push(t);
  const sorted = [...idx].sort((a, b) => tm[a] - tm[b]);
  const rank = new Int32Array(N);
  sorted.forEach((t, k) => (rank[t] = k + 1));
  const bit = new Int32Array(idx.length + 2);
  const add = (i) => { for (; i < bit.length; i += i & -i) bit[i]++; };
  const sum = (i) => { let r = 0; for (; i > 0; i -= i & -i) r += bit[i]; return r; };
  const out = new Int8Array(N).fill(-1);
  let count = 0;
  for (const t of idx) {
    if (count >= 250) {
      // number of earlier values strictly below tm[t]: find first sorted position with value >= tm[t]
      let lo = 0, hi = sorted.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (tm[sorted[mid]] < tm[t]) lo = mid + 1; else hi = mid; }
      const below = sum(lo) / count;
      out[t] = below < 1 / 3 ? 0 : below < 2 / 3 ? 1 : 2;
    }
    add(rank[t]);
    count++;
  }
  return out;
}
function y2y3Daily(s) {
  const N = s.ret.length;
  const S = X.prefixSq(s.ret);
  const y2 = new Float64Array(N), y3 = new Float64Array(N).fill(NaN);
  let sm = 0, sq = 0;
  for (let t = 0; t < N; t++) {
    y2[t] = S[t + 1] / (t + 1);
    const u = Math.expm1(s.ret[t]);
    sm += u; sq += u * u;
    if (t >= 60) { const o = Math.expm1(s.ret[t - 60]); sm -= o; sq -= o * o; }
    if (t >= 59) y3[t] = Math.max(0, (sq - (sm * sm) / 60) / 59);
  }
  return { y2, y3 };
}
/** z values from daily issued variances v: z_i = sum r(i+1..i+H) / sqrt(H v_i), dated by the end of the window. */
function zValues(s, v, H, from) {
  const C = X.prefixSum(s.ret);
  const out = [];
  for (let i = from; i + H < s.ret.length; i++) {
    if (!(v[i] > 0)) continue;
    out.push({ end: s.dates[i + H], z: (C[i + H + 1] - C[i + 1]) / Math.sqrt(H * v[i]) });
  }
  return out;
}
/** Quantile set per year Y: pooled z whose window ends on or before 31 Dec Y-1. */
function quantTable(zLists, years, minZ) {
  const all = zLists.flat().sort((a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : 0));
  const out = new Map();
  let k = 0;
  const vals = [];
  for (const Y of [...years].sort((a, b) => a - b)) {
    const lim = `${Y - 1}-12-31`;
    while (k < all.length && all[k].end <= lim) vals.push(all[k++].z);
    if (vals.length < minZ) { out.set(Y, { count: vals.length, q: null }); continue; }
    const sorted = Float64Array.from(vals).sort();
    out.set(Y, { count: vals.length, q: PROBS.map((p) => X.quantile7(sorted, p)) });
  }
  return out;
}
const stale = (v, lag) => { const o = new Float64Array(v.length).fill(NaN); for (let i = lag; i < v.length; i++) o[i] = v[i - lag]; return o; };

// ---------- build range records ----------
for (const c of classes) for (const s of c.list) { s.regime = regimes(s); s.yd = y2y3Daily(s); }
const real = {};
function rangeRecs(c, h, getV, kind, opts = {}) {
  // returns per series lists of records with hits, plus no-range counts
  const years = new Set([2026]);
  const base = c.list.map((s) => X.records(s, s.prep, h, s.ret, s.fc[h], {}));
  for (const b of base) for (const r of b.recs) years.add(Number(r.originDate.slice(0, 4)));
  const zl = c.list.map((s) => { const { H, M } = X.consts(s.crypto, h); return zValues(s, getV(s, h), H, M); });
  const table = quantTable(zl, years, MIN_Z[h]);
  const noRange = { tooFewRows: 0, zeroRV: 0, noForecast: 0, tooFewZ: 0 };
  const lists = base.map((b, j) => {
    const s = c.list[j];
    for (const k of Object.keys(b.skipped.exam)) noRange[k] += b.skipped.exam[k];
    const v = getV(s, h);
    const out = [];
    for (const r of b.recs) {
      const Y = Number(r.originDate.slice(0, 4));
      const q = opts.gauss ? null : table.get(Y)?.q;
      if (!opts.gauss && !q) { if (r.cat === "exam") noRange.tooFewZ++; continue; }
      const F = r.n * v[r.t];
      if (!(F > 0)) { if (r.cat === "exam") noRange.noForecast++; continue; }
      const sd = Math.sqrt(F);
      const miss = LEVELS.map((p) => {
        const lo = opts.gauss ? -GAUSS[p] * sd : q[QIDX[p][0]] * sd;
        const hi = opts.gauss ? GAUSS[p] * sd : q[QIDX[p][1]] * sd;
        return [r.R < lo ? 1 : 0, r.R > hi ? 1 : 0, hi - lo, lo, hi];
      });
      const [, , w80, l80, u80] = miss[1];
      const is80 = w80 + (2 / 0.2) * Math.max(0, l80 - r.R) + (2 / 0.2) * Math.max(0, r.R - u80);
      out.push({ key: r.key, cat: r.cat, originDate: r.originDate, firstDate: r.firstDate, R: r.R, regime: s.regime[r.t], miss, w80, is80 });
    }
    return out;
  });
  return { lists, table, noRange, kind };
}
const harV = (s, h) => s.fc[h].har, ewmaV = (s, h) => s.fc[h].ewma;
const getters = { har: harV, ewma: ewmaV };

// ---------- shape counts before any hit ----------
log("\nStep 2. Shape counts, the re-stated power gate and the smallest detectable miss (before any hit is read).");
const shapes = [];
for (const c of classes) for (const h of [0, 1]) for (const m of MODELS) {
  const rr = rangeRecs(c, h, getters[m], m);
  real[`${c.id}|${h}|${m}`] = rr;
  const exam = rr.lists.map((l) => l.filter((r) => r.cat === "exam"));
  const keys = X.splitKeys(exam.flatMap((l) => l.map((r) => r.key)));
  const N = keys.first.length + keys.second.length;
  const seNom = Math.sqrt(0.16 / N);
  const gate = 2 * seNom <= GATE[h];
  const sh = {
    cls: c.id, horizon: X.HORIZONS[h], model: m, periodsWithRange: N, seriesPeriodsWithRange: exam.reduce((a, l) => a + l.length, 0),
    firstHalf: { periods: keys.first.length, from: keys.first[0] ?? null, to: keys.first[keys.first.length - 1] ?? null },
    secondHalf: { periods: keys.second.length, from: keys.second[0] ?? null, to: keys.second[keys.second.length - 1] ?? null },
    originsWithoutRange: Object.entries(rr.noRange).map(([reason, count]) => ({ reason, count })),
    powerGate: { nominalSe80: r4(seNom), twoSe: r4(2 * seNom), limit: GATE[h], holds: gate },
    smallestDetectableTailMiss: LEVELS.map((p) => { const a = (1 - p) / 2; return { level: p, half1: r4(T_TAIL * Math.sqrt((a * (1 - a)) / Math.max(1, keys.first.length))), half2: r4(T_TAIL * Math.sqrt((a * (1 - a)) / Math.max(1, keys.second.length))) }; }),
  };
  shapes.push(sh);
  log(`  ${c.id.padEnd(20)} ${X.HORIZONS[h].padEnd(5)} ${m.padEnd(4)} periods with a range ${String(N).padStart(5)} (series-periods ${sh.seriesPeriodsWithRange}); halves ${sh.firstHalf.periods} ${sh.firstHalf.from}..${sh.firstHalf.to} / ${sh.secondHalf.periods} ${sh.secondHalf.from}..${sh.secondHalf.to}; no range ${JSON.stringify(rr.noRange)}; gate 2 x SE ${(200 * seNom).toFixed(2)} pts vs ${GATE[h] * 100} -> ${gate ? "holds" : "FAILS (too few to tell)"}; smallest detectable 80% tail miss ${sh.smallestDetectableTailMiss[1].half1}/${sh.smallestDetectableTailMiss[1].half2}`);
}

// ---------- stale placebo (before the real hits are read) ----------
log("\nStep 3. Stale-forecast placebo: every forecast replaced by the same model's issued forecast from 756 rows (crypto 1,095) earlier; weekly, all eight classes pooled; it must FAIL check (iv).");
function tercileCheck(lists, h, seed) {
  return TERCILES.map((name, k) => {
    const x = X.pool(lists, (r) => (r.regime === k ? (r.miss[1][0] || r.miss[1][1] ? 0 : 1) - 0.8 : null)).map((e) => e.v);
    const st = X.stat(x, h, seed);
    const within = Math.abs(st.mean) <= TERCILE_BAND[h] && Math.abs(st.t ?? 0) <= T_TAIL;
    return { tercile: name, periods: x.length, coverage80: r4(0.8 + st.mean), seNeweyWest: r4(st.seNeweyWest), seBootstrap: r4(st.seBootstrap), se: r4(st.se), t: X.round(st.t, 3), holds: within };
  });
}
const placeboRows = [];
for (const m of MODELS) {
  const staleLists = [], freshLists = [];
  for (const c of classes) {
    const lag = c.kind === "crypto" ? 1095 : 756;
    const rr = rangeRecs(c, 0, (s, h) => stale(getters[m](s, h), lag), `stale-${m}`);
    staleLists.push(...rr.lists.map((l) => l.filter((r) => r.cat === "exam")));
    freshLists.push(...real[`${c.id}|0|${m}`].lists.map((l) => l.filter((r) => r.cat === "exam")));
  }
  const st = tercileCheck(staleLists, 0, 20261202 + 60000 + 900 + MODELS.indexOf(m));
  const fr = tercileCheck(freshLists, 0, 20261202 + 60000 + 900 + MODELS.indexOf(m));
  const stalePasses = st.every((x) => x.holds);
  placeboRows.push({ model: m, staleSeriesPeriods: staleLists.reduce((a, l) => a + l.length, 0), staleTerciles: st, stalePassesCheckIv: stalePasses, freshTercilesPooledAllClasses: fr });
  log(`  ${m.toUpperCase()}: stale 80% coverage by tercile ${st.map((x) => `${x.tercile} ${(100 * x.coverage80).toFixed(1)} (t ${x.t})`).join(", ")} -> stale ${stalePasses ? "PASSES (iv): VOID" : "fails (iv), as it must"}`);
}
const placeboVoid = placeboRows.some((p) => p.stalePassesCheckIv);

// ---------- scores ----------
log("\nStep 4. Calibration per class, horizon and model.");
const statRow = (st, target) => ({ mean: r4(st.mean), value: r4(target + st.mean), seNeweyWest: r4(st.seNeweyWest), seBootstrap: r4(st.seBootstrap), se: r4(st.se), t: X.round(st.t, 3), count: st.count });
function christoffersen(seq) {
  let n00 = 0, n01 = 0, n10 = 0, n11 = 0;
  for (let k = 1; k < seq.length; k++) { const a = seq[k - 1], b = seq[k]; if (!a && !b) n00++; else if (!a && b) n01++; else if (a && !b) n10++; else n11++; }
  const ll = (n, p) => (n > 0 && p > 0 ? n * Math.log(p) : 0);
  const p01 = n01 / Math.max(1, n00 + n01), p11 = n11 / Math.max(1, n10 + n11), p = (n01 + n11) / Math.max(1, n00 + n01 + n10 + n11);
  const l0 = ll(n00 + n10, 1 - p) + ll(n01 + n11, p);
  const l1 = ll(n00, 1 - p01) + ll(n01, p01) + ll(n10, 1 - p11) + ll(n11, p11);
  const lr = Math.max(0, -2 * (l0 - l1));
  return { lr: r4(lr), p: r4(X.chi1p(lr)), transitions: [n00, n01, n10, n11] };
}
function coverageBlock(lists, h, seedBase, keysFilter) {
  // per level: coverage stat and tail stats, observed and expected counts
  return LEVELS.map((p, li) => {
    const a = (1 - p) / 2;
    const L = keysFilter ? lists.map((l) => l.filter(keysFilter)) : lists;
    const seed = seedBase + li;
    const cov = X.stat(X.pool(L, (r) => (r.miss[li][0] || r.miss[li][1] ? 0 : 1) - p).map((e) => e.v), h, seed);
    const lo = X.stat(X.pool(L, (r) => r.miss[li][0] - a).map((e) => e.v), h, seed);
    const hi = X.stat(X.pool(L, (r) => r.miss[li][1] - a).map((e) => e.v), h, seed);
    const n = L.reduce((s, l) => s + l.length, 0);
    const obsLo = L.reduce((s, l) => s + l.reduce((q, r) => q + r.miss[li][0], 0), 0);
    const obsHi = L.reduce((s, l) => s + l.reduce((q, r) => q + r.miss[li][1], 0), 0);
    return { level: p, seriesPeriods: n, coverage: statRow(cov, p), lowerMiss: { ...statRow(lo, a), observed: obsLo, expected: r4(n * a) }, upperMiss: { ...statRow(hi, a), observed: obsHi, expected: r4(n * a) } };
  });
}
const swingCell = (cls, h) => swing?.cells?.find((x) => x.cls === cls && x.horizon === X.HORIZONS[h]) ?? null;
const cells = [];
for (const c of classes) for (const h of [0, 1]) {
  const sc = swingCell(c.id, h);
  const models = {};
  for (const m of MODELS) {
    const rr = real[`${c.id}|${h}|${m}`];
    const exam = rr.lists.map((l) => l.filter((r) => r.cat === "exam"));
    const recent = rr.lists.map((l) => l.filter((r) => r.cat === "recent"));
    const sh = shapes.find((x) => x.cls === c.id && x.horizon === X.HORIZONS[h] && x.model === m);
    const keys = X.splitKeys(exam.flatMap((l) => l.map((r) => r.key)));
    const split = keys.splitKey;
    const seedBase = 20261202 + 60000 + 100 * c.index + 10 * h;
    const inHalf = (hi) => (r) => (hi === 0 ? r.key < split : r.key >= split);
    const halves = [0, 1].map((hi) => ({ half: hi + 1, from: (hi ? keys.second : keys.first)[0] ?? null, to: (hi ? keys.second : keys.first).slice(-1)[0] ?? null, periods: (hi ? keys.second : keys.first).length, levels: coverageBlock(exam, h, seedBase, inHalf(hi)) }));
    const pooled = coverageBlock(exam, h, seedBase, null);
    const terc = tercileCheck(exam, h, seedBase + 1);
    // checks
    const gate = sh.powerGate.holds;
    const tailOk = halves.every((hf) => hf.levels.every((lv) => Math.abs(lv.lowerMiss.t ?? 0) <= T_TAIL && Math.abs(lv.upperMiss.t ?? 0) <= T_TAIL));
    const p80 = pooled[1];
    const ci80 = [p80.coverage.value - 1.645 * p80.coverage.se, p80.coverage.value + 1.645 * p80.coverage.se];
    const ci80Ok = ci80[0] >= 0.8 - DELTA80[h] && ci80[1] <= 0.8 + DELTA80[h];
    const pointOk = [0, 2].every((li) => Math.abs(pooled[li].coverage.mean) <= DELTA_POINT[LEVELS[li]][h]);
    const tailRateOk = pooled.every((lv) => Math.abs(lv.lowerMiss.mean) <= DELTA_TAIL[lv.level][h] && Math.abs(lv.upperMiss.mean) <= DELTA_TAIL[lv.level][h]);
    const tercOk = terc.every((x) => x.holds);
    const calibrated = gate && tailOk && ci80Ok && pointOk && tailRateOk && tercOk;
    const verdict = !gate ? "too few to tell" : calibrated ? "calibrated" : "not calibrated";
    // must-also-report
    const wildLower95 = (() => { const rs = exam.flat().filter((r) => r.regime === 2); const obs = rs.reduce((a, r) => a + r.miss[2][0], 0); return { seriesPeriods: rs.length, observed: obs, expected: r4(rs.length * 0.025), rate: r4(rs.length ? obs / rs.length : null) }; })();
    const crises = CRISES.map((cr) => { const rs = exam.flat().filter((r) => r.firstDate.slice(0, 7) >= cr.from && r.firstDate.slice(0, 7) <= cr.to); return { window: cr.id, seriesPeriods: rs.length, held80: rs.filter((r) => !r.miss[1][0] && !r.miss[1][1]).length, coverage80: rs.length ? r4(rs.filter((r) => !r.miss[1][0] && !r.miss[1][1]).length / rs.length) : null }; }).filter((x) => x.seriesPeriods > 0);
    const perSeries = c.list.map((s, j) => ({
      series: s.id,
      halves: [0, 1].map((hi) => {
        const rs = exam[j].filter(inHalf(hi));
        return { half: hi + 1, periods: rs.length, levels: LEVELS.map((p, li) => {
          const a = (1 - p) / 2;
          const cov = X.stat(rs.map((r) => (r.miss[li][0] || r.miss[li][1] ? 0 : 1) - p), h, seedBase + li);
          const lo = X.stat(rs.map((r) => r.miss[li][0] - a), h, seedBase + li);
          const up = X.stat(rs.map((r) => r.miss[li][1] - a), h, seedBase + li);
          return { level: p, coverage: r4(p + cov.mean), covSeNW: r4(cov.seNeweyWest), covSeBoot: r4(cov.seBootstrap), lowerMisses: rs.reduce((q, r) => q + r.miss[li][0], 0), lowerSeNW: r4(lo.seNeweyWest), lowerSeBoot: r4(lo.seBootstrap), upperMisses: rs.reduce((q, r) => q + r.miss[li][1], 0), upperSeNW: r4(up.seNeweyWest), upperSeBoot: r4(up.seBootstrap), expectedMissesEachTail: r4(rs.length * a) };
        }) };
      }),
      christoffersen80: christoffersen(exam[j].map((r) => r.miss[1][0] || r.miss[1][1])),
    }));
    const recentBlock = { label: "recent; partly seen by the unregistered 5-day entry-level test", periods: new Set(recent.flat().map((r) => r.key)).size, levels: coverageBlock(recent, h, seedBase, null).map((lv) => [lv.level, lv.coverage.value, lv.coverage.se, lv.lowerMiss.observed, lv.upperMiss.observed, lv.seriesPeriods]) };
    // Only refits that produced a quantile set; years without one are counted in originsWithoutRange (tooFewZ).
    const quantiles = [...rr.table.entries()].sort((a, b) => a[0] - b[0]).filter(([, e]) => e.q).map(([Y, e]) => [Y, e.count, ...e.q.map((v) => X.sig(v, 4))]);
    models[m] = {
      verdict, calibrated,
      checks: { powerGate: gate, tailTests: tailOk, ci80Inside: ci80Ok, ci80: [r4(ci80[0]), r4(ci80[1])], points50and95: pointOk, tailRates: tailRateOk, terciles: tercOk },
      periodsWithRange: sh.periodsWithRange, powerGateHolds: sh.powerGate.holds,
      halves, pooled, terciles: terc, wildLower95, crises, perSeries, recent: recentBlock, quantiles,
    };
  }
  // comparisons on the exam: Gaussian quantiles, Y2 and Y3 ranges, sharpness, interval score
  const extra = {};
  const halvesOf = (lists) => { const k = X.splitKeys(lists.flatMap((l) => l.map((r) => r.key))); return [0, 1].map((hi) => lists.map((l) => l.filter((r) => (hi === 0 ? r.key < k.splitKey : r.key >= k.splitKey)))); };
  const covSummary = (lists) => halvesOf(lists).map((L, hi) => ({ half: hi + 1, coverage: LEVELS.map((p, li) => { const n = L.reduce((a, l) => a + l.length, 0); const held = L.reduce((a, l) => a + l.filter((r) => !r.miss[li][0] && !r.miss[li][1]).length, 0); return r4(n ? held / n : null); }), seriesPeriods: L.reduce((a, l) => a + l.length, 0) }));
  const y2rr = rangeRecs(c, h, (s) => s.yd.y2, "y2"), y3rr = rangeRecs(c, h, (s) => s.yd.y3, "y3");
  const exOnly = (rr) => rr.lists.map((l) => l.filter((r) => r.cat === "exam"));
  extra.y2Ranges = covSummary(exOnly(y2rr));
  extra.y3Ranges = covSummary(exOnly(y3rr));
  for (const m of MODELS) {
    extra[`${m}Gaussian`] = covSummary(exOnly(rangeRecs(c, h, getters[m], `${m}-gauss`, { gauss: true })));
    const mm = exOnly(real[`${c.id}|${h}|${m}`]);
    const meanOf = (lists, f) => { const x = X.pool(lists, f).map((e) => e.v); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; };
    extra[`${m}Sharpness`] = {
      meanWidth80: r4(meanOf(mm, (r) => r.w80)), meanWidth80Y2: r4(meanOf(exOnly(y2rr), (r) => r.w80)),
      widthRelativeToY2: r4(meanOf(mm, (r) => r.w80) / meanOf(exOnly(y2rr), (r) => r.w80)),
      intervalScore80: r4(meanOf(mm, (r) => r.is80)), intervalScore80Y2: r4(meanOf(exOnly(y2rr), (r) => r.is80)), intervalScore80Y3: r4(meanOf(exOnly(y3rr), (r) => r.is80)),
    };
  }
  const choice = models.har.calibrated ? "har" : models.ewma.calibrated ? "ewma" : null;
  const beatsSwing = choice && sc ? (choice === "har" ? sc.harBeats : sc.ewmaBeats) : false;
  const verdictCell = MODELS.some((m) => models[m].calibrated) ? "calibrated" : MODELS.every((m) => models[m].verdict === "too few to tell") ? "too few to tell" : "not calibrated";
  const partlySeen = c.kind === "fund" && h === 1 ? "partly seen (flip-chance)" : null;
  cells.push({ cls: c.id, label: c.label, horizon: X.HORIZONS[h], verdict: verdictCell, siteModel: choice, showRange: !!choice && !placeboVoid, widthLabel: choice && !beatsSwing ? "width not shown to beat a constant range" : null, partlySeenLabel: partlySeen, touchedBy: X.TOUCHED_BY[c.id], models, comparisons: extra });
  log(`  ${c.id.padEnd(20)} ${X.HORIZONS[h].padEnd(5)} -> ${verdictCell}${choice ? ` (site model ${choice.toUpperCase()}${beatsSwing ? "" : ", 'width not shown to beat a constant range'"})` : ""}${partlySeen ? ` [${partlySeen}]` : ""}`);
  for (const m of MODELS) {
    const md = models[m];
    log(`      ${m.toUpperCase().padEnd(4)} ${md.verdict.padEnd(15)} 80% held ${md.halves.map((hf) => (100 * hf.levels[1].coverage.value).toFixed(1)).join(" / ")} (pooled ${(100 * md.pooled[1].coverage.value).toFixed(1)}, 90% CI ${(100 * md.checks.ci80[0]).toFixed(1)}-${(100 * md.checks.ci80[1]).toFixed(1)}); 50% ${(100 * md.pooled[0].coverage.value).toFixed(1)}, 95% ${(100 * md.pooled[2].coverage.value).toFixed(1)}; terciles ${md.terciles.map((x) => (100 * x.coverage80).toFixed(1)).join("/")}; checks ${Object.entries(md.checks).filter(([k, v]) => typeof v === "boolean" && !v).map(([k]) => k).join(",") || "all hold"}`);
  }
}

// ---------- site block ----------
log("\nStep 5. What the site needs to state a range today.");
const weekdays = (from, to) => { let n = 0; for (let d = from; d <= to; d = X.addDays(d, 1)) { const w = X.weekday(d); if (w !== 0 && w !== 6) n++; } return n; };
const site = [];
for (const c of classes) for (const s of c.list) {
  const N = s.ret.length;
  const lastDate = s.lastDate;
  const horizons = [0, 1].map((h) => {
    const cell = cells.find((x) => x.cls === c.id && x.horizon === X.HORIZONS[h]);
    const model = cell.siteModel ?? "har";
    const table = real[`${c.id}|${h}|${model}`].table;
    const q2026 = table.get(2026);
    // issued at the last complete period end: origin = last row before the period that contains lastDate + 1 day
    // the next period starts at the next session after the last cached day (weekends skipped for non-crypto; holidays ignored)
    let nextDay = X.addDays(lastDate, 1);
    while (!s.crypto && (X.weekday(nextDay) === 0 || X.weekday(nextDay) === 6)) nextDay = X.addDays(nextDay, 1);
    const nextKey = X.periodKey(nextDay, h);
    const nextStart = h === 0 ? nextKey : `${nextKey}-01`;
    let t = N - 1;
    while (t >= 0 && s.dates[t] >= nextStart) t--;
    const target = X.calEnd(nextKey, h);
    const nRows = s.crypto ? X.daysBetween(nextStart, target) + 1 : weekdays(nextStart, target);
    const mk = (idx, n) => {
      const v = s.fc[h][model][idx];
      if (!(v > 0) || !q2026?.q) return null;
      const sd = Math.sqrt(n * v);
      const base = s.info.closes ? s.info.closes[idx] : null;
      return {
        originDate: s.dates[idx], rows: n, swingLog: r4(sd), dailySwing: r4(Math.sqrt(v)),
        priceAtOrigin: base == null ? null : X.sig(base, 6),
        ranges: LEVELS.map((p) => { const lo = q2026.q[QIDX[p][0]] * sd, hi = q2026.q[QIDX[p][1]] * sd; return [p, r4(lo), r4(hi), base == null ? null : X.sig(base * Math.exp(lo), 6), base == null ? null : X.sig(base * Math.exp(hi), 6)]; }),
      };
    };
    return {
      horizon: X.HORIZONS[h], model, showRange: cell.showRange, widthLabel: cell.widthLabel,
      issued: t >= 0 ? { ...mk(t, nRows), targetPeriod: nextKey, targetDate: target } : null,
      asOfLastDay: mk(N - 1, X.consts(s.crypto, h).H),
    };
  });
  site.push({ series: s.id, cls: c.id, card: c.kind !== "french", lastDate, lastClose: s.info.lastClose == null ? null : X.sig(s.info.lastClose, 6), valueBasis: c.kind === "fund" ? "value with payouts (total return); a payout inside the period lowers the quoted price by about that amount" : c.kind === "french" ? "evidence only (no daily live source); never a card" : "price", horizons });
  for (const hz of horizons) {
    const w = hz.issued, m80 = w?.ranges?.[1];
    log(`  ${s.id.padEnd(22)} ${hz.horizon.padEnd(5)} issued ${w?.originDate ?? "-"} for ${w?.targetDate ?? "-"}: 80-in-100 ${m80 ? `${m80[3] ?? (100 * m80[1]).toFixed(1) + "%"} to ${m80[4] ?? (100 * m80[2]).toFixed(1) + "%"}` : "-"}; as of ${hz.asOfLastDay?.originDate ?? "-"}: ${hz.asOfLastDay ? `${hz.asOfLastDay.ranges[1][3] ?? (100 * hz.asOfLastDay.ranges[1][1]).toFixed(1) + "%"} to ${hz.asOfLastDay.ranges[1][4] ?? (100 * hz.asOfLastDay.ranges[1][2]).toFixed(1) + "%"}` : "-"} (${hz.model.toUpperCase()}, shown: ${hz.showRange})`);
  }
}
const siteClasses = cells.map((x) => ({
  cls: x.cls, horizon: x.horizon, verdict: x.verdict, model: x.siteModel, showRange: x.showRange, widthLabel: x.widthLabel, partlySeenLabel: x.partlySeenLabel,
  quantiles2026: (() => { const m = x.siteModel ?? "har"; const q = x.models[m].quantiles.find((r) => r[0] === 2026) ?? null; return { model: m, probs: PROBS, zCount: q ? q[1] : null, q: q ? q.slice(2) : [null, null, null, null, null, null] }; })(),
  heldByHalf: (() => { const m = x.siteModel ?? "har"; return x.models[m].halves.map((hf) => ({ half: hf.half, from: hf.from, to: hf.to, held: hf.levels.map((lv) => ({ level: lv.level, held: lv.coverage.value, belowRange: r4(lv.lowerMiss.value), aboveRange: r4(lv.upperMiss.value) })) })); })(),
}));

const decisive = cells.filter((x) => x.verdict !== "too few to tell");
const headline = decisive.length > 0 && decisive.every((x) => x.verdict === "calibrated") && !placeboVoid;
const pass = cells.some((x) => x.verdict === "calibrated") && !placeboVoid;
log(`\nStale placebo: ${placeboVoid ? "VOID - the check cannot tell a stale range from a fresh one" : "passed (stale ranges fail check (iv))"}.`);
log(`Headline 'calibrated across asset classes': ${headline ? "ALLOWED" : "not allowed"}. Top-level pass (any class-horizon calibrated, placebo not void): ${pass}.`);

// Compact form for the results file: stat rows become arrays (see the legend in `columns`).
const sr = (o) => [o.value, o.mean, o.seNeweyWest, o.seBootstrap, o.se, o.t, o.count];
const lv = (l) => ({ level: l.level, seriesPeriods: l.seriesPeriods, coverage: sr(l.coverage), lowerMiss: [...sr(l.lowerMiss), l.lowerMiss.observed, l.lowerMiss.expected], upperMiss: [...sr(l.upperMiss), l.upperMiss.observed, l.upperMiss.expected] });
const compactModel = (md) => ({
  ...md,
  halves: md.halves.map((hf) => ({ ...hf, levels: hf.levels.map(lv) })),
  pooled: md.pooled.map(lv),
  perSeries: md.perSeries.map((ps) => ({ series: ps.series, christoffersen80: ps.christoffersen80, halves: ps.halves.map((hf) => ({ half: hf.half, periods: hf.periods, levels: hf.levels.map((x) => [x.level, x.coverage, X.sig(x.covSeNW, 3), X.sig(x.covSeBoot, 3), x.lowerMisses, X.sig(x.lowerSeNW, 3), X.sig(x.lowerSeBoot, 3), x.upperMisses, X.sig(x.upperSeNW, 3), X.sig(x.upperSeBoot, 3), X.sig(x.expectedMissesEachTail, 4)]) })) })),
});
const compactCells = cells.map((x) => ({ ...x, models: Object.fromEntries(Object.entries(x.models).map(([m, md]) => [m, compactModel(md)])) }));
const columns = {
  stat: ["value (share held, or share missed for a tail)", "mean (value minus the stated level or tail share)", "seNeweyWest", "seBootstrap", "se (deciding: the larger)", "t", "calendar periods"],
  tail: ["...stat columns", "observed misses", "expected misses"],
  perSeriesLevel: ["level", "coverage", "coverage SE Newey-West", "coverage SE bootstrap", "lower misses", "lower SE Newey-West", "lower SE bootstrap", "upper misses", "upper SE Newey-West", "upper SE bootstrap", "expected misses in each tail"],
  quantiles: ["year", "z count", "q2.5", "q10", "q25", "q75", "q90", "q97.5"],
  recentLevel: ["level", "share held", "deciding SE", "ended below the range", "ended above the range", "series-periods"],
  siteRange: ["level", "low (log move from the origin)", "high (log move)", "low price", "high price"],
};
const data = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  inputHashes: Object.entries(inputHashes).map(([file, sha256]) => ({ file, sha256 })),
  forecastCache: X.CLASSES.map((c) => `data/cache/xasset-forecasts-${c.id}.json`),
  passRule: "Calibrated per class-horizon-model when (i) the power gate holds, (ii) no tail test in either half has |t| > 2.87, (iii) the 90% CI of pooled 80% coverage lies inside 80 +/- 4 (weekly) or 6 (monthly) points, 50%/95% point estimates within 5/2.5 (weekly) or 8/3.5 (monthly) points, each tail's miss rate within 4/3/2 (weekly) or 6/4.5/2.5 (monthly) points of its target, and (iv) in calm, middling and wild, 80% coverage within 6 (weekly) or 10 (monthly) points and |t| <= 2.87.",
  pass,
  headlineAllowed: headline,
  placeboVoid,
  probs: PROBS,
  levels: LEVELS,
  columns,
  cells: compactCells,
  site: { classes: siteClasses, markets: site, note: "Quantiles for each class-horizon are in site.classes (year 2026: z values ending on or before 2025-12-31). Origins without a range and the power gate per model are in mustAlsoReport.shapes. A range is shown only where showRange is true: the range issued at the last week-end or month-end, held unchanged to the target date and labelled 'issued <date>', worded '80-in-100 range, held N in 100'. Bounds are log moves from the origin; low/high apply them to the quoted close at the origin." },
  placebo: { rule: "Stale forecast (756 rows, crypto 1,095, earlier); weekly, all eight classes pooled; must FAIL check (iv), else VOID for every class.", rows: placeboRows },
  mustAlsoReport: {
    shapes,
    statements: [
      "Fund ranges are for value WITH payouts (total return); coins and currencies are price.",
      "A range is not a direction call.",
      "Hits cluster in crises, and the SE allows for this only within the Newey-West window or the bootstrap block.",
      "Fund-class monthly verdicts are 'partly seen (flip-chance)'.",
      "Power gate re-stated from the periods that actually have a range, with the nominal SE sqrt(0.8 x 0.2 / periods) (one calendar period counted as one observation).",
    ],
  },
};
const bytes = X.writeTs(OUT, "backtest-range-calibration.mjs", "RangeCalibration", "rangeCalibration", data, "Results of register entry 2026-12-02-range-calibration. coverage.value = share of periods the range held; mean = value minus the stated level; se = the larger of Newey-West and the circular block bootstrap. quantiles rows are [year, zCount, q2.5, q10, q25, q75, q90, q97.5].");
log(`\nWrote src/lib/range-calibration-results.ts (${(bytes / 1024).toFixed(0)} KB).`);
