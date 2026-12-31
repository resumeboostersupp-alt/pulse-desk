// tests3-c, register 2026-12-31-tests3c-win-rate-and-base-rates-on-traded-prices, parts 2 and 3: how often the Signal card's
// BUY, STRONG BUY and SELL and the likely laggards went their way beside any stock, and the best-buy formula, as scripts/
// learn8.mjs works them out, on the panel and the 120-session chance round 3 made (research/tests/round3-strict.mjs with
// TESTS3_SPLITS=store). Steps for a small machine. Asks nobody; only totals leave it.
//   node --max-old-space-size=2000 --experimental-strip-types research/tests/round3c-base.mjs reads <0..8> | figures <published|traded>
//   TESTS3_WORK (round 3's second reading), TESTS3C_WORK (part 1's chances and this program's own files), TESTS3_PARTS, TESTS3_CACHE
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as W from "../../src/lib/learn/wl-model.ts";
import * as C from "../../src/lib/learn/wl-challengers.ts";
import * as R from "../../src/lib/learn/learn3.ts";
import * as N from "../../src/lib/learn/learn8.ts";
import { factsOf, indicatorRule, strongBuy } from "../../src/lib/signals/asset-signal.ts";
import { F, holm, placeboOf, topOf } from "../../src/lib/learn/learn5.ts";
import { yahooBars } from "../../scripts/learn-wl-train.mjs";
import { norm, dayOfNo, onOrAfter } from "../../scripts/learn-wl-challenger.mjs";

const OLD = process.env.TESTS3_WORK, WORK = process.env.TESTS3C_WORK, L = W.WL, FROM = "2024-02-15", TO = "2026-06-10", HS = [5, 20, 60, 120], WIDE = 11;
const J = (f) => JSON.parse(readFileSync(f, "utf8"));
const arr = (T, f) => { const b = readFileSync(f); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const spy = yahooBars(`${process.env.TESTS3_CACHE}/below-line-swing-yahoo-SPY.json`, true), master = spy?.d;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null), lagOf = (h) => Math.max(1, Math.ceil(h / L.step) - 1);

/** A row: order, date, close, traded close, reading (1 buy, 2 strong, -1 sell, 0 none of them, NaN not read), leads at 5, 20, 60, 120, and the lead at 20 and 60 from the next close (unused). */
function reads(b) {
  const mIdx = new Map(master.map((d, i) => [Math.round(Date.parse(d) / 864e5), i])), { keep } = J(`${OLD}/screen.json`), spyBars = master.map((d, i) => ({ day: d, close: spy.c[i] }));
  const D = arr(Int32Array, `${OLD}/d-${b}.bin`), CC = arr(Float64Array, `${OLD}/c-${b}.bin`), V = arr(Float64Array, `${OLD}/v-${b}.bin`), FF = arr(Float64Array, `${OLD}/f-${b}.bin`), out = [];
  for (const x of J(`${OLD}/idx-${b}.json`)) {
    const c0 = CC.subarray(x.at, x.at + x.len), { kept, badPrints } = R.s2(c0), sc = R.screen3(kept, badPrints, x.jumps, keep);
    if (sc.keep.length < W.WINDOW + 5) continue;
    const n = sc.keep.length, pick = (A) => Float64Array.from(sc.keep, (i) => A[x.at + i]), c = pick(CC), v = pick(V), f = pick(FF), day = Int32Array.from(sc.keep, (i) => D[x.at + i]);
    const mi = Int32Array.from(day, (q) => mIdx.get(q) ?? -1), at = new Map(); mi.forEach((m, i) => { if (m >= 0) at.set(m, i); });
    for (let m = W.WINDOW - 1; m < master.length; m += L.step) {
      if (master[m] < FROM || master[m] > TO) continue;
      const t = at.get(m);
      if (t == null || t < W.WINDOW - 1 || Math.max(c[t], c[t] * f[t]) < L.minPrice || mi[t - (W.WINDOW - 1)] < m - (W.WINDOW - 1) - 10) continue;
      const dv = []; for (let i = t - 19; i <= t; i++) dv.push(c[i] * v[i]); dv.sort((p, q) => p - q);
      if (!((dv[9] + dv[10]) / 2 >= L.minDollarVol)) continue;
      const w = Float64Array.from({ length: W.WINDOW }, (_, i) => { const q = mi[t - (W.WINDOW - 1) + i]; return q >= 0 ? spy.c[q] : NaN; });
      if (!W.featureRow(c.subarray(t - (W.WINDOW - 1), t + 1), w)) continue;
      const bars = []; for (let j = Math.max(0, t - F.barsForRule + 1); j <= t; j++) bars.push({ day: dayOfNo(day[j]), close: c[j], volume: v[j] });
      const fx = factsOf(bars, "equity", spyBars.slice(Math.max(0, m - F.barsForRule + 1), m + 1)), rule = fx ? indicatorRule(fx, bars.length) : null;
      const lead = (h) => { const u = t + h; return u < n && mi[u] >= 0 && mi[u] - m <= h + 3 ? c[u] / c[t] - spy.c[mi[u]] / spy.c[m] : NaN; };
      out.push(x.order, m, c[t], c[t] * f[t], !rule ? NaN : rule.reading === "buy" ? (strongBuy(fx) ? 2 : 1) : rule.reading === "sell" ? -1 : 0, ...HS.map(lead), 0, 0);
    }
  }
  const a = Float64Array.from(out); writeFileSync(`${WORK}/reads-${b}.bin`, Buffer.from(a.buffer));
  console.log(`batch ${b}: ${out.length / WIDE} rows`);
}

/** The 120-session chance of each stock and date. The older run's family (the ensemble, learn5-results.ts laggard.chosen) is
 *  kept, as registered; the family its rule would choose today (lowest log loss on the first half of the held-out dates) is named. */
function laggardChance(mode) {
  const rows = Array.from({ length: 9 }, (_, b) => arr(Float64Array, `${OLD}/rows-${b}.bin`)), W0 = 28, first = []; let n = 0; for (const x of rows) { first.push(n); n += x.length / W0; }
  const rowOf = (i) => { let b = 8; while (first[b] > i) b--; return [rows[b], (i - first[b]) * W0]; };
  const order = arr(Int32Array, `${OLD}/order-${mode}.bin`), px = mode === "traded" ? 3 : 2, got = readdirSync(OLD).filter((f) => f.startsWith(`chance-${mode}-`)).sort().map((f) => arr(Float64Array, `${OLD}/${f}`));
  const costRT = (close, dv) => Math.max(0.005, close < 5 ? 0.01 : 0, !(dv >= 5e6) ? 0.01 : dv < 2e7 ? 0.0075 : 0), held = new Set();
  for (const a of got) for (let i = 0; i < a.length; i += 4) { const [X, o] = rowOf(order[a[i]]); held.add(X[o + 1]); }
  const ks = [...held].sort((a, b) => a - b), half = ks[Math.floor(ks.length / 2)], loss = [0, 0, 0, 0];
  for (const a of got) for (let i = 0; i < a.length; i += 4) {
    const [X, o] = rowOf(order[a[i]]); if (X[o + 1] >= half) continue;
    const y = X[o + 21] - costRT(X[o + px], X[o + 4]) > 0;
    [a[i + 1], a[i + 2], a[i + 3], (a[i + 1] + a[i + 2] + a[i + 3]) / 3].forEach((p, k) => { const c = Math.min(1 - 1e-6, Math.max(1e-6, p)); loss[k] -= Math.log(y ? c : 1 - c); });
  }
  const best = loss.indexOf(Math.min(...loss.slice(0, 3))), would = loss[3] < loss[best] ? 3 : best, fam = process.env.TESTS3C_FAMILY === "rule" ? would : 3, out = new Map(), lo = onOrAfter(master, FROM);
  for (const a of got) for (let i = 0; i < a.length; i += 4) { const [X, o] = rowOf(order[a[i]]); if (X[o + 1] >= lo) out.set(X[o] * 1e5 + X[o + 1], fam === 3 ? (a[i + 1] + a[i + 2] + a[i + 3]) / 3 : a[i + 1 + fam]); }
  return { lag: out, family: ["logit", "gbt", "rank", "ensemble"][fam], would: ["logit", "gbt", "rank", "ensemble"][would] };
}

function insiderDays() {
  const ins = new Map();
  for (const f of readdirSync(process.env.TESTS3_PARTS).filter((q) => /^c5-\d+\.json\.gz$/.test(q))) for (const x of J2(f)) { const ms = (x.ev ?? []).filter(([, t]) => t === "insider-buy").map(([dn]) => onOrAfter(master, dayOfNo(dn))); if (ms.length) ins.set(norm(x.s), ms); }
  return ins;
}
const J2 = (f) => JSON.parse(gunzipSync(readFileSync(`${process.env.TESTS3_PARTS}/${f}`)).toString("utf8")).symbols;

function figures(mode) {
  const px = mode === "traded" ? 3 : 2, { lag, family, would } = laggardChance(mode), ids = Object.assign({}, ...Array.from({ length: 9 }, (_, b) => J(`${OLD}/ids-${b}.json`)));
  const held = J(`${WORK}/held-${mode === "traded" ? "traded" : "plain"}-20.json`), chance = new Map([...held.selection, ...held.report].map(([id, day, p]) => [`${norm(id)}|${day}`, p])), ins = insiderDays();
  const rows = [];
  for (let b = 0; b < 9; b++) { const a = arr(Float64Array, `${WORK}/reads-${b}.bin`); for (let i = 0; i < a.length; i += WIDE) if (a[i + px] >= L.minPrice) rows.push(a.subarray(i, i + WIDE)); }
  rows.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const by = new Map();
  for (const r of rows) {
    const id = norm(ids[r[0]]), day = master[r[1]];
    if (!by.has(r[1])) by.set(r[1], { m: r[1], day, all: [] });
    by.get(r[1]).all.push({ sym: id, close: r[px], cost: W.costOf(r[px]), read: r[4], ex: Object.fromEntries(HS.map((h, k) => [h, r[5 + k]])), lag: lag.get(r[0] * 1e5 + r[1]) ?? null, chance: chance.get(`${id}|${day}`) ?? null });
  }
  const dates = [...by.values()].filter((d) => d.all.some((x) => x.lag != null && x.chance != null));
  let listed = [];
  for (const d of dates) {
    const s = d.all.map((x) => x.lag).filter((x) => x != null).sort((a, b) => a - b), cut = s[Math.floor(s.length * F.vetoShare)] ?? -Infinity;
    d.pool = [];
    for (const c of d.all) {
      c.laggard = c.lag != null && c.lag < cut;
      if (!(c.read >= 1) || c.lag == null || c.chance == null || c.laggard) continue;
      const n = (ins.get(c.sym) ?? []).filter((q) => q > d.m - F.insiderWindow && q <= d.m).length;
      d.pool.push({ sym: c.sym, chance: c.chance, strong: c.read === 2 ? 1 : 0, insiders: n >= F.insiderMin ? 1 : 0, ex: Object.fromEntries(F.horizons.map((h) => [h, c.ex[h] - c.cost])) });
    }
  }
  const cell = (side, h, read, is) => { const x = N.baseCell(dates.map((d) => ({ day: d.day, rows: d.all.filter(read).map((c) => ({ ex: c.ex[h], cost: c.cost, in: is(c) })) })), side, lagOf(h)); return { side, h, ...x }; };
  const bases = [];
  for (const h of [5, 20, 60]) { const r = (c) => !Number.isNaN(c.read); bases.push({ rating: "Signal card BUY", ...cell("buy", h, r, (c) => c.read >= 1) }, { rating: "Signal card STRONG BUY", ...cell("buy", h, r, (c) => c.read === 2) }, { rating: "Signal card SELL", ...cell("sell", h, r, (c) => c.read === -1) }); }
  for (const h of [20, 60, 120]) bases.push({ rating: "likely laggard", ...cell("sell", h, (c) => c.lag != null, (c) => c.laggard) });
  const half = Math.floor(dates.length / 2), selection = dates.slice(0, half).filter((d) => d.pool.length >= F.minPool), report = dates.slice(half + F.purgeDates).filter((d) => d.pool.length >= F.minPool);
  const fair = (d, h, a = 1, b = 0) => N.fairMean(N.fairTop(d.pool, a, b), h), plain = (xs, h) => mean(xs.map((x) => x.ex[h]).filter(Number.isFinite)), nw = (xs, h) => { const r = W.neweyWest(xs, lagOf(h)); return { mean: r.mean, t: r.t }; };
  const cells = F.horizons.map((h) => { const f = N.overDates(report, (d) => fair(d, h)); return { h, dates: f.length, ...nw(f, h), listOrder: nw(N.overDates(report, (d) => plain(topOf(d.pool, 1, 0), h)), h), pool: mean(N.overDates(report, (d) => plain(d.pool, h))), placebo: nw(N.overDates(report, (d) => plain(placeboOf(d.pool, d.day), h)), h) }; });
  const p = cells.map((c) => C.pUpperNormal(c.t ?? -9)), keep = holm(p), pl = cells.map((c) => C.pUpperNormal(c.listOrder.t ?? -9)), keepL = holm(pl);
  cells.forEach((c, i) => { c.holm = keep[i]; c.verdictByOlderBar = N.tieVerdict({ dates: c.dates, mean: c.mean, t: c.t, holm: keep[i], placeboT: c.placebo.t }); c.listOrder.clearsOlderBar = c.listOrder.mean > 0 && c.listOrder.t >= 2 && keepL[i]; });
  const choose = (score) => { let best = null; for (const a of F.grid) for (const b of F.grid) { const m = mean(N.overDates(selection, (d) => score(d, a, b))); if (m != null && (best == null || m > best.mean + 1e-12)) best = { wS: a, wI: b, mean: m }; } return best; };
  for (const d of report) for (const x of N.fairTop(d.pool, 1, 0)) listed.push([x.sym, d.day, x.w, x.ex[20]]);
  const out = { mode, laggardFamily: family, laggardFamilyWouldChoose: would, rows: rows.length, dates: dates.length, from: dates[0].day, to: dates.at(-1).day, bases, formula: { report: { dates: report.length, from: report[0].day, to: report.at(-1).day }, meanPool: mean(report.map((d) => d.pool.length)), horizons: cells, wouldChoose: { listOrder: choose((d, a, b) => plain(topOf(d.pool, a, b), 20)), tiesLevel: choose((d, a, b) => fair(d, 20, a, b)) } } };
  const tag = process.env.TESTS3C_FAMILY === "rule" ? "-rule" : "";
  writeFileSync(`${WORK}/base-${mode}${tag}.json`, JSON.stringify(out, null, 1)); writeFileSync(`${WORK}/top-${mode}.json`, JSON.stringify(listed));
  // for the second program: the two fitted chances and nothing else
  writeFileSync(`${WORK}/chances-${mode}${tag}.txt`, dates.flatMap((d) => d.all.filter((c) => c.lag != null).map((c) => `${c.sym}|${d.day}|${c.lag}`)).join("\n"));
  for (const c of bases) console.log(mode, c.rating, c.h, c.n, c.hit?.toFixed(4), c.base?.toFixed(4), c.gapT?.toFixed(2));
  console.log(JSON.stringify(out.formula, null, 1), family, would);
}
const [step, a] = process.argv.slice(2);
if (OLD && WORK && step === "reads") reads(Number(a)); else if (OLD && WORK && step === "figures") figures(a);
