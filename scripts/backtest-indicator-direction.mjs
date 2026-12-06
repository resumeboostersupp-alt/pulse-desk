// The walk-forward test registered as research/register.json entry 2026-12-06-indicator-direction-baselines:
// does any common chart indicator, alone or all together, tell a large US stock's next-5-session direction better
// than the base rate of up weeks, out of sample? Writes src/lib/indicator-direction-results.ts.
//
//   node scripts/backtest-indicator-direction.mjs            (the registered run, with 200 placebo runs)
//   node scripts/backtest-indicator-direction.mjs --dry      (load and count only; writes nothing)
//
// Reads only data already on this machine: data/cache/entry-oc-yahoo-<SYMBOL>.json, Yahoo daily chart answers cached
// by scripts/backtest-entry-open-close.mjs. No network read at all: a symbol with no cached file is left out and
// counted. Indicators come from src/lib/indicators.ts, the same code the price chart draws with.
//
// Choices the register leaves open, fixed here before any result was read:
//  - A bar dated on or after the day its cache file was written is left out (it may be an unfinished session).
//  - Dates are the UTC calendar date of each bar's timestamp (Yahoo stamps US daily bars at the 9:30 open).
//  - Placebo: a row whose stock has no label on the shuffled-in date is left out of that placebo run.
//  - The long-only spread holds nothing (0, no cost) on a date when no stock's chance is above the base rate's.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { adx, bollinger, highest, lowest, macd, obv, rsi, sma } from "../src/lib/indicators.ts";
import { brier, fitLogistic, logLoss, neweyWestT, passes, permutation, predict, rng } from "./indicator-direction-lib.mjs";

const REGISTER_ID = "2026-12-06-indicator-direction-baselines";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const OUT = fileURLToPath(new URL("../src/lib/indicator-direction-results.ts", import.meta.url));
const PREFIX = "entry-oc-yahoo-";
const H = 5; // sessions ahead, and the sampling step
const START = 259; // the 260th SPY session
const PURGE = 5;
const LAMBDA = 1;
const FIRST_TEST_YEAR = 2012;
const HOLDOUT_FROM = "2024-12-02";
const HALVES = [["2012-01-01", "2018-06-30"], ["2018-07-01", "2024-12-01"]];
const PLACEBOS = 200;
const SEED = 20261206;
const COST = 0.002; // 10 basis points a side
const NW_LAG = 4;
const DRY = process.argv.includes("--dry");
const log = (...a) => console.log(...a);

// Feature columns of the table, in order.
const COLS = ["rsiLow", "rsiHigh", "macdSign", "above200", "pctB", "donchianUp", "donchianDown", "adxTrend", "obvSlope", "mom20"];
const C = Object.fromEntries(COLS.map((c, i) => [c, i]));
const W = COLS.length;
const MODELS = [
  { id: "mom20", kind: "baseline", label: "20-day momentum (baseline)", cols: [C.mom20] },
  { id: "rsi", kind: "candidate", label: "RSI 14 below 30 / above 70", cols: [C.rsiLow, C.rsiHigh] },
  { id: "macd", kind: "candidate", label: "MACD (12, 26, 9) histogram sign", cols: [C.macdSign] },
  { id: "sma200", kind: "candidate", label: "Price above or below its 200-day average", cols: [C.above200] },
  { id: "bollinger", kind: "candidate", label: "Bollinger %b (20, 2)", cols: [C.pctB] },
  { id: "donchian", kind: "candidate", label: "20-day Donchian breakout up / down", cols: [C.donchianUp, C.donchianDown] },
  { id: "adx", kind: "candidate", label: "ADX 14 above 25 times trend direction", cols: [C.adxTrend] },
  { id: "obv", kind: "candidate", label: "On-balance volume 20-day slope", cols: [C.obvSlope] },
  { id: "all", kind: "combined", label: "All seven together (one logistic model)", cols: [C.rsiLow, C.rsiHigh, C.macdSign, C.above200, C.pctB, C.donchianUp, C.donchianDown, C.adxTrend, C.obvSlope] },
];

const dayOf = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);
const localDay = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const sig = (x, n = 4) => (x == null || !Number.isFinite(x) ? null : Number(x.toPrecision(n)));

/** One cached chart answer as adjusted bars by date, or null when the file is missing or empty. */
function readBars(symbol) {
  const file = `${CACHE}${PREFIX}${symbol}.json`;
  if (!existsSync(file)) return null;
  const cutoff = localDay(statSync(file).mtimeMs);
  const json = JSON.parse(readFileSync(file, "utf8"));
  const r = json?.chart?.result?.[0];
  const q = r?.indicators?.quote?.[0];
  const adj = r?.indicators?.adjclose?.[0]?.adjclose;
  if (!r?.timestamp?.length || !q || !adj) return null;
  const out = new Map();
  for (let i = 0; i < r.timestamp.length; i++) {
    const d = dayOf(r.timestamp[i]);
    if (d >= cutoff) continue;
    const c = q.close?.[i];
    const a = adj[i];
    if (!(c > 0) || !(a > 0)) continue;
    const f = a / c;
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], v = q.volume?.[i];
    out.set(d, {
      o: o > 0 ? o * f : null,
      h: h > 0 ? Math.max(h, c) * f : null,
      l: l > 0 ? Math.min(l, c) * f : null,
      c: a,
      v: Number.isFinite(v) && v >= 0 ? v : null,
    });
  }
  return { bars: out, cutoff };
}

async function main() {
  const t0 = Date.now();
  const { universe } = await import(new URL("../src/lib/universe-data.ts", import.meta.url).href);
  const top = universe.markets.slice(0, 200).map((m) => m.s);
  const spy = readBars("SPY");
  if (!spy) throw new Error("SPY's cached file is missing: data/cache/entry-oc-yahoo-SPY.json");
  const cal = [...spy.bars.keys()].sort();
  const T = cal.length;
  const spyC = cal.map((d) => spy.bars.get(d).c);
  const samples = [];
  for (let s = START; s + H < T; s += H) samples.push(s);
  const D = samples.length;
  log(`${REGISTER_ID}: ${T} SPY sessions ${cal[0]}..${cal[T - 1]}, ${D} sample dates from ${cal[samples[0]]}.`);

  const used = [];
  const missing = [];
  // Rows, date-major: [sample index, stock index, label, forward return, features...]
  const rowsByDate = Array.from({ length: D }, () => []);
  for (const sym of top) {
    const got = readBars(sym);
    if (!got || got.bars.size < START) {
      missing.push(sym);
      continue;
    }
    const k = used.length;
    used.push(sym);
    const at = (f) => cal.map((d) => got.bars.get(d)?.[f] ?? null);
    const c = at("c"), h = at("h"), l = at("l"), v = at("v");
    const r = rsi(c, 14);
    const m = macd(c, 12, 26, 9).hist;
    const s200 = sma(c, 200);
    const bb = bollinger(c, 20, 2).pctB;
    const hi20 = highest(h, 20, true);
    const lo20 = lowest(l, 20, true);
    const a = adx(h, l, c, 14);
    const ob = obv(c, v);
    for (let j = 0; j < D; j++) {
      const s = samples[j];
      const cs = c[s], ce = c[s + H];
      if (cs == null || ce == null) continue;
      const feats = [
        r[s] == null ? null : r[s] < 30 ? 1 : 0,
        r[s] == null ? null : r[s] > 70 ? 1 : 0,
        m[s] == null ? null : Math.sign(m[s]),
        s200[s] == null ? null : cs > s200[s] ? 1 : -1,
        bb[s] == null ? null : Math.min(2, Math.max(-1, bb[s])),
        hi20[s] == null ? null : cs > hi20[s] ? 1 : 0,
        lo20[s] == null ? null : cs < lo20[s] ? 1 : 0,
        a.adx[s] == null || a.plusDI[s] == null || a.minusDI[s] == null ? null : (a.adx[s] > 25 ? 1 : 0) * Math.sign(a.plusDI[s] - a.minusDI[s]),
        ob[s] == null || ob[s - 20] == null ? null : Math.sign(ob[s] - ob[s - 20]),
        c[s - 20] == null ? null : Math.sign(cs / c[s - 20] - 1),
      ];
      if (feats.some((x) => x == null || !Number.isFinite(x))) continue;
      rowsByDate[j].push({ k, y: ce > cs ? 1 : 0, fwd: ce / cs - 1, feats });
    }
  }
  const N = rowsByDate.reduce((n, r) => n + r.length, 0);
  log(`${used.length} of ${top.length} stocks read (${missing.length} with no cached file or too short); ${N} samples. ${((Date.now() - t0) / 1000).toFixed(1)}s.`);

  // Flatten, date-major.
  const X = new Float64Array(N * W);
  const Y = new Uint8Array(N);
  const FWD = new Float64Array(N);
  const DATE = new Int32Array(N);
  const STOCK = new Int32Array(N);
  let n = 0;
  for (let j = 0; j < D; j++) {
    for (const row of rowsByDate[j]) {
      X.set(row.feats, n * W);
      Y[n] = row.y;
      FWD[n] = row.fwd;
      DATE[n] = j;
      STOCK[n] = row.k;
      n++;
    }
  }
  const dateStr = samples.map((s) => cal[s]);
  const spyFwd = samples.map((s) => spyC[s + H] / spyC[s] - 1);
  // Row ranges per sample date.
  const firstRow = new Int32Array(D + 1);
  for (let j = 0, i = 0; j <= D; j++) {
    while (i < N && DATE[i] < j) i++;
    firstRow[j] = i;
  }
  // Walk-forward folds: each test year, its sample-date range and the training prefix (purged).
  const years = [];
  const lastYear = Number(dateStr[D - 1].slice(0, 4));
  for (let yr = FIRST_TEST_YEAR; yr <= lastYear; yr++) {
    const j0 = dateStr.findIndex((d) => d >= `${yr}-01-01`);
    if (j0 < 0) break;
    let j1 = dateStr.findIndex((d) => d >= `${yr + 1}-01-01`);
    if (j1 < 0) j1 = D;
    // Training: sample dates at least PURGE sessions before the year's first sample session.
    let jt = 0;
    while (jt < D && samples[jt] <= samples[j0] - PURGE) jt++;
    years.push({ yr, j0, j1, trainEnd: firstRow[jt] });
  }
  if (DRY) {
    log(`Dry run: ${years.length} test years ${years[0]?.yr}..${years.at(-1)?.yr}; nothing written.`);
    return;
  }

  const holdoutJ = dateStr.findIndex((d) => d >= HOLDOUT_FROM);
  const inRange = (j, from, to) => dateStr[j] >= from && dateStr[j] <= to;

  /** The whole walk-forward for one model on labels y (weights w). Returns per-row predictions and the base rate's. */
  function walk(cols, y, w) {
    const pm = new Float64Array(N).fill(NaN);
    const pb = new Float64Array(N).fill(NaN);
    let start = null;
    for (const f of years) {
      let ups = 0, cnt = 0;
      for (let i = 0; i < f.trainEnd; i++) if (!w || w[i]) { ups += y[i]; cnt++; }
      if (!cnt) continue;
      const base = ups / cnt;
      const model = cols.length ? fitLogistic({ X, width: W, cols, y, end: f.trainEnd, weight: w, lambda: LAMBDA, start }) : null;
      if (model) start = model.beta;
      for (let i = firstRow[f.j0]; i < firstRow[f.j1]; i++) {
        if (w && !w[i]) continue;
        pb[i] = base;
        pm[i] = model ? predict(model, X, W, i) : base;
      }
    }
    return { pm, pb };
  }

  /** Scores over sample dates [ja, jb). */
  function score(pm, pb, y, w, ja, jb) {
    let llm = 0, llb = 0, brm = 0, brb = 0, hit = 0, bhit = 0, cnt = 0;
    const perDate = [];
    const spread = [];
    let held = 0;
    for (let j = ja; j < jb; j++) {
      let d = 0, dc = 0, ret = 0, rc = 0;
      for (let i = firstRow[j]; i < firstRow[j + 1]; i++) {
        if ((w && !w[i]) || Number.isNaN(pm[i])) continue;
        const a = logLoss(pm[i], y[i]);
        const b = logLoss(pb[i], y[i]);
        llm += a; llb += b;
        brm += brier(pm[i], y[i]); brb += brier(pb[i], y[i]);
        if ((pm[i] > 0.5 ? 1 : 0) === y[i]) hit++;
        if ((pb[i] > 0.5 ? 1 : 0) === y[i]) bhit++;
        cnt++;
        d += b - a; dc++;
        if (pm[i] > pb[i]) { ret += FWD[i]; rc++; }
      }
      if (dc) perDate.push(d / dc);
      if (dc) {
        if (rc) { spread.push(ret / rc - spyFwd[j] - COST); held++; } else spread.push(0);
      }
    }
    if (!cnt) return { n: 0, dates: 0, skill: null, nwT: null, brierSkill: null, hit: null, baseHit: null, spread: null };
    const sm = spread.length ? spread.reduce((s, x) => s + x, 0) / spread.length : null;
    return {
      n: cnt,
      dates: perDate.length,
      skill: 1 - llm / llb,
      nwT: neweyWestT(perDate, NW_LAG),
      brierSkill: 1 - brm / brb,
      hit: hit / cnt,
      baseHit: bhit / cnt,
      spread: sm == null ? null : { per5: sm, perYear: sm * (252 / H), t: neweyWestT(spread, NW_LAG), heldShare: held / spread.length },
    };
  }

  const jFirst = years[0].j0;
  const halfRange = ([from, to]) => {
    let ja = -1, jb = -1;
    for (let j = 0; j < D; j++) if (inRange(j, from, to)) { if (ja < 0) ja = j; jb = j + 1; }
    return [ja, jb];
  };
  const halfJ = HALVES.map(halfRange);
  function judge(cols, y, w) {
    const { pm, pb } = walk(cols, y, w);
    const holdout = score(pm, pb, y, w, holdoutJ, D);
    const halves = halfJ.map(([ja, jb], k) => ({ from: HALVES[k][0], to: HALVES[k][1], ...score(pm, pb, y, w, ja, jb) }));
    return { pm, pb, holdout, halves, pass: passes(holdout, halves) };
  }

  log(`Walk-forward: ${years.length} test years; holdout from ${dateStr[holdoutJ]} (${D - holdoutJ} dates).`);
  const real = [];
  // Random walk: a constant 0.5 against the base rate.
  {
    const { pb } = walk([], Y, null);
    const half = new Float64Array(N).fill(0.5);
    for (let i = 0; i < N; i++) if (Number.isNaN(pb[i])) half[i] = NaN;
    real.push({ id: "random", kind: "baseline", label: "Random walk (a constant 50%)", cols: [], holdout: score(half, pb, Y, null, holdoutJ, D), halves: halfJ.map(([ja, jb], k) => ({ from: HALVES[k][0], to: HALVES[k][1], ...score(half, pb, Y, null, ja, jb) })), all: score(half, pb, Y, null, jFirst, D) });
  }
  for (const m of MODELS) {
    const r = judge(m.cols, Y, null);
    real.push({ ...m, holdout: r.holdout, halves: r.halves, all: score(r.pm, r.pb, Y, null, jFirst, D), pass: r.pass });
    log(`  ${m.id.padEnd(10)} holdout skill ${sig(r.holdout.skill * 100, 3)}% t ${sig(r.holdout.nwT, 3)} | halves ${r.halves.map((h) => `${sig(h.skill * 100, 3)}%`).join(", ")} | ${r.pass ? "PASS (before placebo)" : "no edge"}`);
  }
  log(`Real run done in ${((Date.now() - t0) / 1000).toFixed(1)}s. Placebo: ${PLACEBOS} date-shuffled label sets.`);

  // Placebo: one date permutation per run, applied to every stock's labels.
  const grid = new Int8Array(used.length * D).fill(-1);
  for (let i = 0; i < N; i++) grid[STOCK[i] * D + DATE[i]] = Y[i];
  const rand = rng(SEED);
  const tested = MODELS.filter((m) => m.kind !== "baseline");
  const placeboPasses = Object.fromEntries(tested.map((m) => [m.id, 0]));
  const yP = new Uint8Array(N);
  const wP = new Uint8Array(N);
  for (let p = 0; p < PLACEBOS; p++) {
    const perm = permutation(D, rand);
    for (let i = 0; i < N; i++) {
      const lab = grid[STOCK[i] * D + perm[DATE[i]]];
      wP[i] = lab >= 0 ? 1 : 0;
      yP[i] = lab > 0 ? 1 : 0;
    }
    for (const m of tested) if (judge(m.cols, yP, wP).pass) placeboPasses[m.id]++;
    if ((p + 1) % 20 === 0) log(`  placebo ${p + 1}/${PLACEBOS} (${((Date.now() - t0) / 1000).toFixed(0)}s): ${tested.map((m) => `${m.id} ${placeboPasses[m.id]}`).join(", ")}`);
  }

  const models = real.map((m) => {
    const share = m.kind === "baseline" ? null : placeboPasses[m.id] / PLACEBOS;
    const verdict = m.kind === "baseline" ? null : share > 0.1 ? "VOID" : m.pass ? "PASS" : "NO EDGE";
    const fmt = (s) => ({ n: s.n, dates: s.dates, skill: sig(s.skill), nwT: sig(s.nwT, 3), brierSkill: sig(s.brierSkill), hit: sig(s.hit), baseHit: sig(s.baseHit), spread: s.spread ? { per5: sig(s.spread.per5), perYear: sig(s.spread.perYear), t: sig(s.spread.t, 3), heldShare: sig(s.spread.heldShare, 3) } : null });
    return {
      id: m.id,
      kind: m.kind,
      label: m.label,
      features: m.cols.map((c) => COLS[c]),
      verdict,
      placeboPassShare: share,
      holdout: fmt(m.holdout),
      halves: m.halves.map((h) => ({ from: h.from, to: h.to, ...fmt(h) })),
      walkForward: fmt(m.all),
    };
  });
  const passed = models.filter((m) => m.verdict === "PASS").map((m) => m.id);
  const voided = models.filter((m) => m.verdict === "VOID").map((m) => m.id);
  const label = (id) => models.find((m) => m.id === id)?.label ?? id;
  const headline = passed.length
    ? `Passed: ${passed.map(label).join("; ")}. Every other indicator showed no edge over the base rate of up weeks${voided.length ? `; void: ${voided.map(label).join("; ")}` : ""}.`
    : `No indicator, alone or all together, told the next five sessions' direction better than the base rate of up weeks on the final two years with both earlier halves agreeing${voided.length ? `; void (its placebo passed too often): ${voided.map(label).join("; ")}` : ""}.`;
  const result = {
    registerId: REGISTER_ID,
    status: "scored",
    generatedAt: new Date().toISOString(),
    data: { file: `data/cache/${PREFIX}<SYMBOL>.json`, from: cal[0], to: cal[T - 1], stocks: used.length, missing, sampleDates: D, samples: N, firstTestYear: FIRST_TEST_YEAR, holdoutFrom: dateStr[holdoutJ], holdoutDates: D - holdoutJ },
    method: { horizon: H, purge: PURGE, lambda: LAMBDA, nwLag: NW_LAG, costPerSide: COST / 2, placebos: PLACEBOS, seed: SEED },
    models,
    passed,
    headline,
    caveats: [
      "Today's 200 largest stocks: companies that failed or shrank are missing, which flatters the long-only spread more than the direction score.",
      "Indicators stay on the chart as descriptions whatever this shows; a chip says what this test found for it.",
    ],
  };
  const body = `// Generated by scripts/backtest-indicator-direction.mjs. Do not edit by hand.
// The test registered as research/register.json entry ${REGISTER_ID}.
// Skill = 1 - model log loss / base-rate log loss (above 0 is better than the base rate). nwT: Newey-West t (lag ${NW_LAG}) of
// the per-date mean log-loss gain. spread: equal-weight hold of stocks the model rated above the base rate, minus SPY,
// minus 20 basis points, per 5 sessions and a year; descriptive only.

export type IndicatorScore = { n: number; dates: number; skill: number | null; nwT: number | null; brierSkill: number | null; hit: number | null; baseHit: number | null; spread: { per5: number | null; perYear: number | null; t: number | null; heldShare: number | null } | null };
export type IndicatorModel = { id: string; kind: "baseline" | "candidate" | "combined"; label: string; features: string[]; verdict: "PASS" | "NO EDGE" | "VOID" | null; placeboPassShare: number | null; holdout: IndicatorScore; halves: Array<IndicatorScore & { from: string; to: string }>; walkForward: IndicatorScore };
export type IndicatorDirection = { registerId: string; status: "scored" | "not yet run"; generatedAt: string | null; data: Record<string, unknown>; method: Record<string, unknown>; models: IndicatorModel[]; passed: string[]; headline: string; caveats: string[] };

export const indicatorDirection: IndicatorDirection = ${JSON.stringify(result, null, 2)};
`;
  writeFileSync(OUT, body);
  log(headline);
  log(`Wrote ${OUT} in ${((Date.now() - t0) / 1000).toFixed(0)}s.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
