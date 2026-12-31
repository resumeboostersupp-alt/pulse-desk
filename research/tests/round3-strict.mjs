// tests3, register 2026-12-31-tests3-strict-buy-history-on-traded-prices: the past test of the stock BUY we show, run
// again as published and with every price level read on the price as it traded that day. The site's own functions, put in
// steps that fit a small machine; scripts/buys1.mjs is the published run (it needs 14 GB). Reads files already held; asks
// nobody for anything. Only totals leave it.
//
//   node --max-old-space-size=1500 --experimental-strip-types research/tests/round3-strict.mjs <step> [n] with
//   TESTS3_PARTS=<export parts> TESTS3_CACHE=<chart cache> TESTS3_WORK=<scratch>
//   TESTS3_SPLITS=store  the second reading (register 2026-12-31-tests3-older-buy-and-swing-on-traded-prices, parts 1 and 2):
//                        a series read from a chart takes the store's dated splits, and every eligible stock is read
//   steps: series <0..8> | screen | rows <0..8> | rank <published|traded> | chance <published|traded> <from refit> <to refit> | score <out.json> | older <mode>, then older both <out.json>
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as W from "../../src/lib/learn/wl-model.ts";
import * as C from "../../src/lib/learn/wl-challengers.ts";
import * as Q from "../../src/lib/learn/learn2.ts";
import * as R from "../../src/lib/learn/learn3.ts";
import * as SR from "../../src/lib/learn/split-repair.ts";
import * as S6 from "../../src/lib/ratings6/study.ts";
import * as B from "../../src/lib/buys1/study.ts";
import { factsOf, indicatorRule, strongBuy } from "../../src/lib/signals/asset-signal.ts";
import { F } from "../../src/lib/learn/learn5.ts";
import { WORLD_SUFFIX } from "../../src/lib/marketstack.ts";
import { yahooBars, sample } from "../../scripts/learn-wl-train.mjs";
import { norm, dayOfNo, onOrAfter } from "../../scripts/learn-wl-challenger.mjs";

const PARTS = process.env.TESTS3_PARTS, CACHE = `${process.env.TESTS3_CACHE}/`, WORK = process.env.TESTS3_WORK;
const STORE = process.env.TESTS3_SPLITS === "store", BATCHES = 8, L = W.WL, t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const noOf = (d) => Math.round(Date.parse(d) / 86_400_000);
const J = (f) => JSON.parse(readFileSync(`${WORK}/${f}`, "utf8")), put = (f, x) => writeFileSync(`${WORK}/${f}`, typeof x === "string" ? x : JSON.stringify(x));
const buf = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const arr = (T, f) => { const b = readFileSync(`${WORK}/${f}`); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const foreign = (s) => { const m = /\.([A-Z]{2,5})$/.exec(String(s).toUpperCase()); return m != null && m[1] in WORLD_SUFFIX; };
const spyOf = () => { const b = yahooBars(`${CACHE}below-line-swing-yahoo-SPY.json`, true); return { d: b.d, c: b.c }; };
const charts = () => readdirSync(CACHE).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f)).map((f) => f.slice(19, -5)).filter((s) => s !== "SPY" && !foreign(s));

/** A chart's own dated splits (events.splits), as scripts/learn3.mjs reads them. */
function chartSplits(id) {
  const out = new Map();
  try {
    const res = JSON.parse(readFileSync(`${CACHE}cheap-stocks-yahoo-${id}.json`, "utf8"))?.chart?.result?.[0], off = Number(res?.meta?.gmtoffset ?? 0);
    for (const x of Object.values(res?.events?.splits ?? {})) { const f = Number(x.numerator) / Number(x.denominator), d = new Date((Number(x.date) + off) * 1000).toISOString().slice(0, 10); if (f > 0 && Number.isFinite(f)) out.set(d, [...(out.get(d) ?? []), f]); }
  } catch { /* no chart */ }
  return out;
}
/** Traded over stored: the product of the factors dated after each day, up to the series' last day. */
export function tradedFactor(d, splits) {
  const sp = [...splits].flatMap(([day, fs]) => fs.filter((f) => f > 0 && f !== 1).map((f) => [day, f])).filter(([day]) => day <= d[d.length - 1]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const out = new Float64Array(d.length);
  for (let i = d.length - 1, k = sp.length - 1, f = 1; i >= 0; i--) { while (k >= 0 && sp[k][0] > d[i]) f *= sp[k--][1]; out[i] = f; }
  return out;
}

/** The price series of scripts/learn3.mjs assemble(true), one symbol at a time: the chosen source, the repair, the jumps. */
function series(b) {
  const ys = charts(), at = new Map(ys.map((s, i) => [norm(s), i]));
  const files = readdirSync(PARTS).filter((f) => /^c5-\d+\.json\.gz$/.test(f)).sort();
  const idx = [], days = [], cs = [], vs = [], fs = [];
  let n = 0;
  const emit = (order, u, o, splits, own) => {
    const { kept } = R.s2(u.c);
    const jumps = R.classifyJumps(u.d, u.c, kept, o ? new Map(o.d.map((d, i) => [d, o.c[i]])) : null, splits);
    const f = tradedFactor(u.d, own);
    idx.push({ order, id: u.id, src: u.src, at: n, len: u.d.length, jumps, splits: own.size });
    days.push(Int32Array.from(u.d, noOf)); cs.push(Float64Array.from(u.c)); vs.push(Float64Array.from(u.v)); fs.push(f); n += u.d.length;
  };
  const seen = [];
  if (b < BATCHES) files.forEach((file, p) => {
    if (Math.floor((p * BATCHES) / files.length) !== b) return;
    const body = JSON.parse(gunzipSync(readFileSync(`${PARTS}/${file}`)).toString("utf8"));
    if (body.v !== 4) throw new Error(`${file} is version ${body.v}`);
    body.symbols.forEach((x, q) => {
      if (x.foreign || foreign(x.s) || x.src !== "ms" || !x.d?.length) return;
      const k = norm(x.s), yi = at.get(k), y = yi == null ? null : yahooBars(`${CACHE}cheap-stocks-yahoo-${ys[yi]}.json`);
      const d = x.d.map(dayOfNo), sp = new Map();
      d.forEach((day, i) => { const f = Number(x.sf?.[i]); if (x.sf && f !== 1 && f > 0) sp.set(day, [...(sp.get(day) ?? []), f]); });
      let v = Float64Array.from(x.v ?? [], (z) => (z > 0 ? z : 0));
      if (v.length !== d.length) v = new Float64Array(d.length);
      const before = x.rp?.length ? SR.undoRepairs(d, x.c.map(Number), x.rp) : x.c.map(Number);
      const c = SR.repairSplits(d, before, sp, "", y ? new Map(y.d.map((q2, i) => [q2, y.c[i]])) : null).c;
      if (c.some((z, i) => z !== x.c[i])) v = v.map((z, i) => (z * x.c[i]) / c[i]);
      const s = { id: x.s, d, c: Float64Array.from(c), v, src: "store" };
      seen.push(k);
      if (!y) { emit(4000 + p * 1000 + q, s, null, sp, sp); return; }
      const ysp = chartSplits(ys[yi]), both = new Map(ysp);
      for (const [day, f] of sp) both.set(day, [...(both.get(day) ?? []), ...f]);
      const u = { id: ys[yi], ...y, src: "chart" };
      if (d.length > y.d.length && Q.crossSourceAgree(s, y).agree) emit(yi, s, u, both, sp);
      else emit(yi, u, s, both, STORE && !ysp.size ? sp : ysp);
    });
  });
  else { // the charts no part held
    const held = new Set(Array.from({ length: BATCHES }, (_, i) => J(`seen-${i}.json`)).flat());
    ys.forEach((s, i) => { if (held.has(norm(s))) return; const y = yahooBars(`${CACHE}cheap-stocks-yahoo-${s}.json`); if (y) { const sp = chartSplits(s); emit(i, { id: s, ...y, src: "chart" }, null, sp, sp); } });
  }
  put(`seen-${b}.json`, seen); put(`idx-${b}.json`, idx);
  for (const [name, a] of [["d", days], ["c", cs], ["v", vs], ["f", fs]]) writeFileSync(`${WORK}/${name}-${b}.bin`, Buffer.concat(a.map(buf)));
  log(`batch ${b}: ${idx.length} series, ${n} days`);
}

function screen() {
  const idx = Array.from({ length: BATCHES + 1 }, (_, b) => J(`idx-${b}.json`)).flat(), twice = idx.length - new Set(idx.map((x) => norm(x.id))).size;
  const un = R.uncoveredDecision(idx.flatMap((x) => x.jumps));
  put("screen.json", { ...un, series: idx.length, twice });
  log(JSON.stringify({ ...un, series: idx.length, twice, fromStore: idx.filter((x) => x.src === "store").length, withSplits: idx.filter((x) => x.splits).length }));
}

// a row: order, date, close, traded close, median dollars a day, 16 inputs, own 63-session gain, 120-session lead, then
// what the BUY reads: read, buy, strong, distance from the high, a year's swing, and the 20-session lead before costs
const FROM_FEATURES = Q.INPUTS.filter((n) => W.FEATURES.includes(n)), W0 = 5 + 13 + 2 + 1 + 1 + 5 + 1;
function rows(b) {
  const spy = spyOf(), master = spy.d, mIdx = new Map(master.map((d, i) => [noOf(d), i])), { keep } = J("screen.json");
  const spyBars = master.map((d, i) => ({ day: d, close: spy.c[i] })), firstM = onOrAfter(master, "2010-06-01");
  const earn = new Map(), cd = `${CACHE}earnings-swing-nasdaq/`;
  for (const f of readdirSync(cd).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x))) {
    let j; try { j = JSON.parse(readFileSync(cd + f, "utf8")); } catch { continue; }
    const m = master.indexOf(f.slice(0, 10)); if (m < 0) continue;
    for (const r of j.rows ?? []) { const s = norm(r.symbol ?? ""); if (s) { if (!earn.has(s)) earn.set(s, []); earn.get(s).push(m); } }
  }
  for (const a of earn.values()) a.sort((x, y) => x - y);
  const out = [], ids = {}, D = arr(Int32Array, `d-${b}.bin`), CC = arr(Float64Array, `c-${b}.bin`), V = arr(Float64Array, `v-${b}.bin`), FF = arr(Float64Array, `f-${b}.bin`);
  const which = W.FEATURES.map((n, a) => [n, a]).filter(([n]) => FROM_FEATURES.includes(n)).map(([, a]) => a);
  for (const x of J(`idx-${b}.json`)) {
    const c0 = CC.subarray(x.at, x.at + x.len), { kept, badPrints } = R.s2(c0), sc = R.screen3(kept, badPrints, x.jumps, keep);
    if (sc.keep.length < W.WINDOW + 5) continue;
    ids[x.order] = x.id;
    const n = sc.keep.length, d = Int32Array.from(sc.keep, (i) => D[x.at + i]), c = Float64Array.from(sc.keep, (i) => c0[i]), v = Float64Array.from(sc.keep, (i) => V[x.at + i]), f = Float64Array.from(sc.keep, (i) => FF[x.at + i]);
    const mi = Int32Array.from(d, (q) => mIdx.get(q) ?? -1), at = new Map(); mi.forEach((m, i) => { if (m >= 0) at.set(m, i); });
    const sp = Float64Array.from(mi, (m) => (m >= 0 ? spy.c[m] : NaN)), jump = new Int32Array(n).fill(2 ** 30), ds = Array.from(d, dayOfNo);
    for (let i = n - 2; i >= 0; i--) { const r = c[i + 1] / c[i]; jump[i] = r > S6.R6.jump || r < 1 / S6.R6.jump ? i + 1 : jump[i + 1]; }
    const ea = earn.get(norm(x.id));
    const lead = (t, m, h) => { const u = t + h; return u < n && mi[u] >= 0 && mi[u] - m <= h + 3 && sp[u] > 0 && sp[t] > 0 ? c[u] / c[t] - sp[u] / sp[t] : NaN; };
    for (let m = W.WINDOW - 1; m < master.length; m += L.step) {
      if (m < firstM) continue;
      const t = at.get(m);
      if (t == null || t < W.WINDOW - 1 || Math.max(c[t], c[t] * f[t]) < L.minPrice || mi[t - (W.WINDOW - 1)] < m - (W.WINDOW - 1) - 10) continue;
      const dv = []; for (let i = t - 19; i <= t; i++) dv.push(c[i] * v[i]); dv.sort((p, q) => p - q);
      const med = (dv[9] + dv[10]) / 2;
      if (!(med >= L.minDollarVol)) continue;
      const g = W.featureRow(c.subarray(t - (W.WINDOW - 1), t + 1), sp.subarray(t - (W.WINDOW - 1), t + 1));
      if (!g) continue;
      const r = new Float64Array(W0).fill(NaN);
      r[0] = x.order; r[1] = m; r[2] = c[t]; r[3] = c[t] * f[t]; r[4] = med;
      which.forEach((a, k) => { r[5 + k] = g[a]; });
      if (ea) { const k = C.lastAtOrBelow(ea, m - 1), e = k >= 0 ? ea[k] : -1; if (e >= 1 && m - e <= C.SETTINGS.earnWindow) { const i0 = at.get(e - 1), i1 = at.get(e + 1); if (i0 != null && i1 != null && i1 <= t) { r[18] = c[i1] / c[i0] - sp[i1] / sp[i0]; r[19] = m - e; } } }
      r[20] = c[t] / c[t - 63] - 1; r[21] = lead(t, m, 120);
      const step = c[t] / c[t - 1]; r[22] = step > S6.R6.jump || step < 1 / S6.R6.jump ? 0 : 1;
      if (STORE || (med >= B.B1.liquid.dv && Math.max(r[2], r[3]) >= B.B1.liquid.close)) {
        const bars = []; for (let j = Math.max(0, t - F.barsForRule + 1); j <= t; j++) bars.push({ day: ds[j], close: c[j], volume: v[j] });
        const fx = factsOf(bars, "equity", spyBars.slice(Math.max(0, m - F.barsForRule + 1), m + 1)), rule = fx ? indicatorRule(fx, bars.length) : null;
        r[22] = rule ? 1 : 0;
        if (rule) {
          r[23] = rule.reading === "buy" ? 1 : 0; r[24] = r[23] && strongBuy(fx) ? 1 : 0;
          let hi = 0; for (let j = t - 251; j <= t; j++) if (c[j] > hi) hi = c[j];
          r[25] = c[t] / hi - 1;
          let a = 0, q = 0; for (let j = t - 62; j <= t; j++) { const z = Math.log(c[j] / c[j - 1]); a += z; q += z * z; }
          r[26] = Math.sqrt(Math.max(0, q / 63 - (a / 63) ** 2) * 252);
          r[27] = jump[t] <= t + 20 ? NaN : lead(t, m, 20);
        }
      }
      out.push(r);
    }
  }
  writeFileSync(`${WORK}/rows-${b}.bin`, Buffer.concat(out.map(buf))); put(`ids-${b}.json`, ids);
  log(`batch ${b}: ${out.length} rows`);
}

const MODE = { published: 2, traded: 3 };
function loadRows() {
  const all = Array.from({ length: BATCHES + 1 }, (_, b) => arr(Float64Array, `rows-${b}.bin`)), n = all.reduce((a, x) => a + x.length, 0) / W0, X = new Float64Array(n * W0);
  let o = 0; for (const x of all) { X.set(x, o); o += x.length; }
  return { X, n };
}
/** Each date's rows in the panel's order, the ranks of the 16 inputs and the industry's part, for one reading of the close. */
function rank(mode) {
  const px = MODE[mode], ind = new Map();
  for (const f of readdirSync(PARTS).filter((q) => /^c5-\d+\.json\.gz$/.test(q))) for (const x of JSON.parse(gunzipSync(readFileSync(`${PARTS}/${f}`)).toString("utf8")).symbols) ind.set(norm(x.s), x.ind ?? null);
  const ids = Object.assign({}, ...Array.from({ length: BATCHES + 1 }, (_, b) => J(`ids-${b}.json`)));
  const { X, n } = loadRows(), byM = new Map();
  for (let i = 0; i < n; i++) if (X[i * W0 + px] >= L.minPrice) { const m = X[i * W0 + 1]; if (!byM.has(m)) byM.set(m, []); byM.get(m).push(i); }
  const dates = [...byM.keys()].sort((a, b) => a - b).filter((m) => byM.get(m).length >= 30), order = [], first = [], big = [];
  for (const m of dates) { const a = byM.get(m).sort((p, q) => X[p * W0] - X[q * W0]); first.push(order.length); big.push(a.length >= C.SETTINGS.minNamesA2); for (const i of a) order.push(i); }
  first.push(order.length);
  const RK = new Float32Array(order.length * 16);
  for (let k = 0; k < dates.length; k++) {
    const a = order.slice(first[k], first[k + 1]), rel = new Float64Array(a.length).fill(NaN), groups = new Map();
    a.forEach((i, q) => { const g = ind.get(norm(ids[X[i * W0]])), own = X[i * W0 + 20]; if (g && Number.isFinite(own)) groups.set(g, [...(groups.get(g) ?? []), q]); });
    for (const g of groups.values()) { if (g.length < C.SETTINGS.peersMin + 1) continue; const tot = g.reduce((s, q) => s + X[a[q] * W0 + 20], 0); for (const q of g) { const own = X[a[q] * W0 + 20]; rel[q] = own - (tot - own) / (g.length - 1); } }
    for (let c = 0; c < 16; c++) { const r = W.rankScale(c < 13 ? a.map((i) => X[i * W0 + 5 + c]) : c === 13 ? a.map((i) => X[i * W0 + 18]) : c === 14 ? rel : a.map((i) => X[i * W0 + 19])); for (let q = 0; q < a.length; q++) RK[(first[k] + q) * 16 + c] = r[q]; }
  }
  put(`dates-${mode}.json`, { m: dates, first, big });
  writeFileSync(`${WORK}/rank-${mode}.bin`, buf(RK)); writeFileSync(`${WORK}/order-${mode}.bin`, buf(Int32Array.from(order)));
  log(`${mode}: ${dates.length} dates, ${order.length} rows`);
}

/** The 120-session chance, walked forward as scripts/learn-wl-train.mjs walk(): refits [from, to), each fitted from scratch. */
function chance(mode, from, to) {
  const { X } = loadRows(), D = J(`dates-${mode}.json`), order = arr(Int32Array, `order-${mode}.bin`), RK = arr(Float32Array, `rank-${mode}.bin`), px = MODE[mode], h = 120;
  const ks = D.m.map((_, k) => k).filter((k) => D.big[k]), M = ks.map((k) => D.m[k]), nD = ks.length;
  // the 24-wide row the published models were fitted on: dropped inputs stay as zeros
  const cols = [...W.FEATURES.map((f, a) => [f, a]).filter(([f]) => FROM_FEATURES.includes(f)).map(([, a]) => a), 21, 22, 23];
  const row = (p) => { const r = new Float32Array(24); for (let c = 0; c < 16; c++) r[cols[c]] = RK[p * 16 + c]; return r; };
  const val = (p) => X[order[p] * W0 + 21], win = (p) => (val(p) - Q.costRT(X[order[p] * W0 + px], X[order[p] * W0 + 4]) > 0 ? 1 : 0);
  const list = (a) => { const o = []; for (const k of a) for (let p = D.first[ks[k]]; p < D.first[ks[k] + 1]; p++) if (Number.isFinite(val(p))) o.push(p); return o; };
  const plan = []; let lastG = -Infinity;
  for (let k = L.firstTrainDates + Math.ceil((2 * h) / L.step) + 2; k < nD; k += L.refitEvery) {
    const tr = M.map((_, q) => q).filter((q) => M[q] + 2 * h <= M[k]), nCal = Math.max(1, Math.round(tr.length * L.calibShare)), fit = tr.slice(0, tr.length - nCal), cal = tr.slice(tr.length - nCal).filter((q) => M[q] > M[fit.at(-1)] + h);
    if (fit.length < 20 || cal.length < 3) continue;
    if (k - lastG >= L.gbtRefitEvery) lastG = k;
    plan.push({ k, fit, cal, g: lastG });
  }
  const gbtAt = (p) => {
    const file = `gbt-${mode}-${p.g}.json`; if (existsSync(`${WORK}/${file}`)) return J(file);
    const own = plan.find((q) => q.k === p.g), gr = sample(list(own.fit), L.gbt.maxRows, L.seed + own.k + 1), g = W.fitGbt(gr.map(row), gr.map(win), L.gbt);
    put(file, g); return g;
  };
  const out = [];
  for (const p of plan.slice(from, to)) {
    const fitRows = list(p.fit), calRows = list(p.cal), lr = sample(fitRows, L.logit.maxRows, L.seed + p.k), gbt = gbtAt(p);
    const logit = W.fitLogit(lr.map((q) => W.logitDesign(row(q))), lr.map(win));
    // the rank model, summed without holding every row (W.fitRank's own sum, in its order)
    let ybar = 0; for (const q of fitRows) ybar += win(q); ybar /= fitRows.length;
    const w = new Array(24).fill(0); for (const q of fitRows) { const r = row(q), e = win(q) - ybar; for (let a = 0; a < 24; a++) w[a] += r[a] * e; }
    const tot = w.reduce((s, z) => s + Math.abs(z), 0) || 1, rk = { kind: "rank", w: w.map((z) => Math.round((z / tot) * 1e6) / 1e6) };
    const y = calRows.map(win), models = [logit, gbt, rk], iso = models.map((md) => W.fitIsotonic(calRows.map((q) => W.scoreOf(md, row(q))), y));
    for (let q = p.k; q < Math.min(nD, p.k + L.refitEvery); q++) for (let z = D.first[ks[q]]; z < D.first[ks[q] + 1]; z++) if (Number.isFinite(val(z))) out.push(z, ...models.map((md, a) => W.applyIsotonic(iso[a], W.scoreOf(md, row(z)))));
    log(`${mode} refit ${M[p.k]}: ${fitRows.length} to fit, ${calRows.length} to set the chance`);
  }
  writeFileSync(`${WORK}/chance-${mode}-${String(from).padStart(2, "0")}.bin`, buf(Float64Array.from(out)));
  log(`${plan.length} refits in all`);
}

/** One mode's dates in the shape src/lib/buys1/study.ts reads, tradable rows only. */
function datesOf(mode, X, spy) {
  const px = MODE[mode], D = J(`dates-${mode}.json`), order = arr(Int32Array, `order-${mode}.bin`), ch = new Map(), loss = [0, 0, 0, 0];
  const files = readdirSync(WORK).filter((f) => f.startsWith(`chance-${mode}-`)).sort();
  let seen = 0; const got = files.map((f) => arr(Float64Array, f)), toM = onOrAfter(spy.d, "2020-01-01");
  for (const a of got) for (let i = 0; i < a.length; i += 4) {
    const o = order[a[i]] * W0; if (X[o + 1] >= toM) continue;
    const y = X[o + 21] - Q.costRT(X[o + px], X[o + 4]) > 0; seen++;
    [a[i + 1], a[i + 2], a[i + 3], (a[i + 1] + a[i + 2] + a[i + 3]) / 3].forEach((p, k) => { const c = Math.min(1 - 1e-6, Math.max(1e-6, p)); loss[k] -= Math.log(y ? c : 1 - c); });
  }
  const best = loss.indexOf(Math.min(...loss.slice(0, 3))), fam = loss[3] < loss[best] ? 3 : best;
  for (const a of got) for (let i = 0; i < a.length; i += 4) ch.set(a[i], fam === 3 ? (a[i + 1] + a[i + 2] + a[i + 3]) / 3 : a[i + 1 + fam]);
  const dates = D.m.map((m, k) => {
    let s = 0; for (let i = m - 199; i <= m; i++) s += spy.c[i];
    const all = []; for (let p = D.first[k]; p < D.first[k + 1]; p++) if (X[order[p] * W0 + 22] === 1) all.push(p);
    const l = all.map((p) => ch.get(p)).filter((x) => x != null).sort((a, b) => a - b), lo = l.length >= 100 ? l[Math.floor(l.length * F.vetoShare)] : null;
    const rs = [];
    for (const p of all) {
      const o = order[p] * W0; if (!(X[o + 4] >= B.B1.liquid.dv) || !(X[o + px] >= B.B1.liquid.close)) continue;
      const c = ch.get(p), lag = c == null || lo == null ? null : c < lo ? 0 : 1;
      rs.push({ q: X[o], close: X[o + px], dv: X[o + 4], vol: X[o + 26], buy: X[o + 23] === 1, strong: X[o + 24] === 1, fromHigh: X[o + 25], lag, net: { 20: X[o + 27] - W.costOf(X[o + px]) } });
    }
    return { day: spy.d[m], m, market: { above200: spy.c[m] > s / 200 }, rows: rs };
  });
  return { dates, family: ["logit", "gbt", "rank", "ensemble"][fam], rows: order.length, chances: ch.size };
}
const P = { D: { from: "1900-01-01", to: B.B1.discoveryTo }, C: { from: B.B1.confirmFrom, to: "2026-12-01" }, C1: { from: B.B1.confirmFrom, to: B.B1.c1To }, C2: { from: "2024-02-01", to: "2026-12-01" } };
const SHOWN = B.CANDIDATES.find((c) => c.id === "STRONG+MARKET+HIGH");
function score(outFile) {
  const spy = spyOf(), { X } = loadRows(), res = { registerId: "2026-12-31-tests3-strict-buy-history-on-traded-prices", ranAt: new Date().toISOString() }, names = {}, ids = Object.assign({}, ...Array.from({ length: BATCHES + 1 }, (_, b) => J(`ids-${b}.json`)));
  for (const mode of ["published", "traded"]) {
    const { dates, ...about } = datesOf(mode, X, spy), is = (r, m) => B.meets(r, m, SHOWN.on), st = (per) => B.strictStat(dates, is, 20, per);
    const tried = B.CANDIDATES.map((c) => ({ c, s: B.strictStat(dates, (r, m) => B.meets(r, m, c.on), 20, P.D) }));
    const c = st(P.C), c1 = st(P.C1), c2 = st(P.C2), placebo = B.strictPlacebo(dates, is, 20, P.C);
    const v = B.strictVerdict(c, c1, c2, Math.max(c.spy.p, c.any.p), placebo);
    // the figures that owe nothing to the fitted chance, for the second program
    const free = dates.map((d) => ({ ...d, rows: d.rows.map((r) => ({ ...r, lag: 1 })) }));
    res[mode] = { ...about, chosenToday: B.chooseStrict(tried)?.id ?? null, discovery: tried.map(({ c: q, s }) => ({ id: q.id, dates: s.dates, names: s.names, spy: s.spy, any: s.any })), confirmation: c, c1, c2, placebo, barsWithoutTheRegisterCorrection: v, noLaggardCheck: B.strictStat(free, is, 20, P.C) };
    names[mode] = new Map(dates.filter((d) => d.day >= P.C.from).flatMap((d) => d.rows.filter((r) => is(r, d.market) && Number.isFinite(r.net[20])).map((r) => [`${ids[r.q]}|${d.day}`, r])));
    put(`lag-${mode}.txt`, dates.flatMap((d) => d.rows.map((r) => `${norm(ids[r.q])}|${d.day}|${r.lag ?? ""}`)).join("\n"));
    log(mode, JSON.stringify({ chosen: res[mode].chosenToday, c, placebo, v }));
  }
  const why = { leave: { under5: 0, laggardListMoved: 0 }, join: { fiveOrMore: 0, laggardListMoved: 0 } }, sum = { leave: 0, join: 0 };
  for (const [k, r] of names.published) if (!names.traded.has(k)) { why.leave[names.published.get(k).close && !tradedHas(k) ? "under5" : "laggardListMoved"]++; sum.leave += r.net[20]; }
  for (const [k, r] of names.traded) if (!names.published.has(k)) { why.join[storedUnder(k) ? "fiveOrMore" : "laggardListMoved"]++; sum.join += r.net[20]; }
  function priceOf(k, px) { const [s, d] = k.split("|"); if (!priceOf.m) { priceOf.m = new Map(); const n = X.length / W0; for (let i = 0; i < n; i++) if (X[i * W0 + 23] === 1) priceOf.m.set(`${ids[X[i * W0]]}|${spy.d[X[i * W0 + 1]]}`, i); } const i = priceOf.m.get(`${s}|${d}`); return X[i * W0 + px]; }
  function tradedHas(k) { return priceOf(k, 3) >= B.B1.liquid.close; }
  function storedUnder(k) { return priceOf(k, 2) < B.B1.liquid.close; }
  const nl = why.leave.under5 + why.leave.laggardListMoved, nj = why.join.fiveOrMore + why.join.laggardListMoved;
  res.moved = { ...why, before: names.published.size, after: names.traded.size, leaveAverage: nl ? sum.leave / nl : null, joinAverage: nj ? sum.join / nj : null };
  writeFileSync(outFile, JSON.stringify(res, null, 1));
  log(JSON.stringify(res.moved));
}

/** Part 2: the older BUY against any eligible stock, src/lib/buys1/study.ts's own cells. */
function older(which, outFile) {
  const { X } = loadRows(), res = { registerId: "2026-12-31-tests3-older-buy-and-swing-on-traded-prices", ranAt: new Date().toISOString() }, seen = {};
  const stored = { from: "2024-02-15", to: "2026-06-10" }, spy = spyOf(), per = { discovery: P.D, confirmation: P.C, c1: P.C1, c2: P.C2, stored };
  if (which === "both") {
    for (const mode of ["published", "traded"]) { const q = J(`older-${mode}.json`); res[mode] = q.cells; seen[mode] = new Set(q.buys); }
  } else for (const mode of [which]) { // one at a time: the rows of both would not fit in memory
    const px = MODE[mode], D = J(`dates-${mode}.json`), order = arr(Int32Array, `order-${mode}.bin`), set = (seen[mode] = new Set());
    const dates = D.m.map((m, k) => {
      const rs = [];
      for (let p = D.first[k]; p < D.first[k + 1]; p++) { const o = order[p] * W0; if (X[o + 22] !== 1) continue; rs.push({ buy: X[o + 23] === 1, strong: X[o + 24] === 1, net: { 20: X[o + 27] - W.costOf(X[o + px]) } }); if (X[o + 23] === 1 && Number.isFinite(X[o + 27])) set.add(order[p]); }
      return { day: spy.d[m], m, market: {}, rows: rs };
    });
    res[mode] = Object.fromEntries(B.cellsOf([]).filter((c) => ["all", "strong", "weak"].includes(c.id)).map((c) => [c.id, Object.fromEntries(Object.entries(per).map(([n, q]) => [n, B.cellStat(dates, c, 20, q)]))]));
    log(mode, JSON.stringify(res[mode].all.confirmation));
    return writeFileSync(`${WORK}/older-${mode}.json`, JSON.stringify({ cells: res[mode], buys: [...set] }));
  }
  res.moved = { leave: [...seen.published].filter((x) => !seen.traded.has(x)).length, join: [...seen.traded].filter((x) => !seen.published.has(x)).length, before: seen.published.size, after: seen.traded.size };
  writeFileSync(outFile, JSON.stringify(res, null, 1)); log(JSON.stringify(res.moved));
}

const [step, a, b, c] = process.argv.slice(2);
if (WORK && process.argv[1]?.endsWith("round3-strict.mjs")) {
  mkdirSync(WORK, { recursive: true });
  if (step === "series") series(Number(a)); else if (step === "screen") screen(); else if (step === "rows") rows(Number(a));
  else if (step === "rank") rank(a); else if (step === "chance") chance(a, Number(b), Number(c)); else if (step === "score") score(a); else if (step === "older") older(a, b);
}
