// ratings6: the round's two history studies, registered and pushed before this script existed
// (research/ratings6/register-entries.json, commit d1f3e85a): the attack on ratings5's nearest miss
// (2026-12-22-ratings6-lag-short-attack) and the dividend family (2026-12-22-ratings6-dividend-family).
// GitHub Actions only (.github/workflows/ratings6-run.yml); no market-data host is asked. The deployed stores are read
// once per run (scripts/learn-wl-challenger.mjs fetch, store reads only); raw rows stay in the runner and are deleted,
// and only aggregate results leave it (research/ratings6/results.json, from the artifact).
//
//   node ... scripts/ratings6.mjs run <out>     the one scoring run of both studies
//   LEARN_SMOKE=1 ... on made-up random walks (mechanics only; marked smoke; reads no cache and no store)
//
// After the laggard model's chances, the attack's code is new (src/lib/ratings6/study.ts and below): nothing of
// scripts/ratings5.mjs, src/lib/ratings5/edge.ts, scripts/learn8.mjs or src/lib/learn/events.ts is used for its
// eligibility, list, outcomes, costs or statistics.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as Q from "../src/lib/learn/learn2.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import * as S6 from "../src/lib/ratings6/study.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { buildRows as buildRows2 } from "./learn2-wl.mjs";
import { assemble } from "./learn3.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const tidy = (s) => ({ n: s.n, mean: r6(s.mean), t: s.t == null ? null : Math.round(s.t * 1e4) / 1e4, p: r6(s.p), firstHalf: r6(s.firstHalf), secondHalf: r6(s.secondHalf), newest: r6(s.newest) });
const H = S6.R6.h;

// ------------------------------------------------------------------ the registrations, pinned
export function entryHash(id) {
  if (SMOKE) return "smoke";
  const pending = JSON.parse(readFileSync(here("../research/ratings6/register-entries.json"), "utf8"));
  const reg = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  const e = reg ?? pending.entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  const h = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  if (h !== pending.sha256[id]) throw new Error(`register entry ${id} changed since it was registered: the run stops with no result`);
  return h;
}

function cleanPanel() {
  const pre = SMOKE ? null : X.readParts(process.env.LEARN_PARTS ?? "ratings6-parts");
  return assemble(true, pre, { versions: [4] });
}

// ------------------------------------------------------------------ the laggard model's chances for every row
function modelRows(panel, stores, caches) {
  const { extra } = X.makeExtra(panel, caches, stores, []);
  extra.market = null;
  if (SMOKE) extra.minNames = 30;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK];
  const kept = new Set(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (kept.has(f) ? a : -1)), ...Q.INPUTS.filter((nm) => !W.FEATURES.includes(nm)).map((nm) => { const a = names.indexOf(nm); if (a < 0) throw new Error(`input ${nm} not found`); return a; })];
  const D = buildRows2(panel, extra, cols);
  D.byK = D.dates.map(() => []);
  D.rows.k.forEach((k, i) => D.byK[k].push(i));
  return { D, cols, names, extra };
}

const scoreWith = (fams, key, r) => {
  const one = (f) => W.applyIsotonic(f.iso, W.scoreOf(f.model, r));
  if (key === "pL") return one(fams.logit);
  if (key === "pG") return one(fams.gbt);
  if (key === "pR") return one(fams.rank);
  return (one(fams.logit) + one(fams.gbt) + one(fams.rank)) / 3;
};

/** Walk-forward chances for EVERY row of each held-out date (rows without a 120-session outcome included). */
function walkChances(D) {
  const res = T.horizon(D, H);
  const fOfK = new Map(), part = new Map();
  for (const x of res._selection) { fOfK.set(x.k, x.f); part.set(x.k, "earlier"); }
  for (const x of res._report) { fOfK.set(x.k, x.f); part.set(x.k, "later"); }
  const dates = [];
  for (const [k, f] of [...fOfK.entries()].sort((a, b) => a[0] - b[0])) {
    const fams = res._models[f];
    const rows = D.byK[k].map((i) => ({ i, q: D.rows.s[i], chance: scoreWith(fams, res._key, D.rows.ranks[i]) }));
    const mask = S6.laggardMask(rows.map((r) => r.chance));
    rows.forEach((r, z) => { r.lag = mask[z]; });
    dates.push({ k, m: D.dates[k].m, day: D.dates[k].day, part: part.get(k), rows });
  }
  return { res, dates };
}

// ------------------------------------------------------------------ BASE: the independent outcome
function shortOutcome(panel, q, m, h, opts = {}) {
  const s = panel.series[q], n = panel.master.length, spy = panel.spy.c;
  const i = s.at[m];
  if (i < 0) return { why: "ineligible" };
  const close = s.c[i], dv = S6.medDv(s.c, s.v, i);
  if (!(close >= S6.R6.borrowable.minClose) || !(dv >= S6.R6.borrowable.minDollarVolume)) return { why: "ineligible" };
  if (m + h >= n) return { why: "noLaterClose" };
  const j = s.at[m + h];
  if (j < 0) return { why: "noLaterClose" };
  if (!S6.jumpOK(s.c, i, j)) return { why: "jump" };
  const gross = s.c[j] / s.c[i] - 1 - (spy[m + h] / spy[m] - 1);
  let cost = S6.cost6(close, dv), borrow = S6.R6.borrowYear;
  if (opts.harsh) {
    const roll = S6.rollSpread(s.c, i);
    cost = Math.max(cost, (roll ?? 0) + S6.R6.impact);
    borrow = S6.borrowHarsh(dv, opts.dtc ? opts.dtc(q, m) : null);
  }
  return { net: S6.shortNet6(gross, cost, borrow, h), dv, close };
}

function baseObs(panel, dates, opts = {}) {
  const left = { ineligible: 0, noLaterClose: 0, jump: 0, thinDates: 0, notListed: 0 };
  const out = { earlier: [], later: [] };
  for (const d of dates) {
    const nets = [];
    for (const r of d.rows) {
      if (!r.lag) continue;
      const o = shortOutcome(panel, r.q, d.m, H, opts);
      if (o.net == null) { left[o.why]++; continue; }
      nets.push({ q: r.q, v: o.net, dv: o.dv, close: o.close });
    }
    if (nets.length < S6.R6.minNames) left.thinDates++;
    (out[d.part] ?? []).push({ day: d.day, m: d.m, nets });
  }
  return { out, left };
}

const statDates = (ds) => S6.stat6(S6.dateMeans(ds).map((x) => x.v), S6.R6.lag, Math.max(1, Math.ceil(S6.dateMeans(ds).length / 4)));

// ------------------------------------------------------------------ the attack
function attack(panel, stores, caches) {
  const rows = [];
  const add = (check, rule, value, broke, note) => rows.push({ check, rule, value: r6(value), broke, ...(note ? { note } : {}) });
  log("attack: walk-forward chances, as registered");
  const M = modelRows(panel, stores, caches);
  const { res, dates } = walkChances(M.D);
  log(`attack: ${dates.length} held-out dates (${dates.filter((d) => d.part === "earlier").length} earlier, ${dates.filter((d) => d.part === "later").length} later); chosen family ${res.chosen}`);

  // A2-alignment: no fit label after its prediction date; on 2,000 sampled rows the inputs from a series cut at the row's date equal the model's
  const purgeOk = M.D.dates.length > 0; // trainable(): d.m + 2h <= m by construction; printed below from the refits
  const R = S6.mulberry(S6.R6.seed + 5);
  let checked = 0, differ = 0;
  const nRows = M.D.rows.k.length;
  for (let z = 0; z < Math.min(S6.R6.checkRows, nRows); z++) {
    const i = Math.floor(R() * nRows);
    const s = panel.series[M.D.rows.s[i]], m = M.D.dates[M.D.rows.k[i]].m, t = s.at[m];
    if (t < W.WINDOW - 1) continue;
    const at = Int32Array.from(s.at, (x, mm) => (mm > m ? -1 : x));
    const cut = { ...s, d: s.d.slice(0, t + 1), c: s.c.subarray(0, t + 1), v: s.v.subarray(0, t + 1), mi: s.mi.subarray(0, t + 1), spy: s.spy.subarray(0, t + 1), at };
    const full = [...(W.featureRow(s.c.subarray(t - (W.WINDOW - 1), t + 1), s.spy.subarray(t - (W.WINDOW - 1), t + 1)) ?? []), ...M.extra.stock(s, t, m)];
    const part = [...(W.featureRow(cut.c.subarray(t - (W.WINDOW - 1), t + 1), cut.spy.subarray(t - (W.WINDOW - 1), t + 1)) ?? []), ...M.extra.stock(cut, t, m)];
    checked++;
    if (full.length !== part.length || full.some((x, q) => !(Object.is(x, part[q]) || x === part[q]))) differ++;
  }
  if (differ) throw new Error(`A2 alignment: ${differ} of ${checked} sampled rows read a close after their date: the run stops with no result`);
  add("A2-alignment", "sampled rows' inputs equal those from a series cut at the row's date (else the run stops)", checked, false, `${checked} rows checked, 0 differ; fit labels end 2 x 120 sessions before each prediction by construction (trainable), ${res.refits} refits`);

  // A1: BASE
  const base = baseObs(panel, dates);
  const sE = statDates(base.out.earlier), sL = statDates(base.out.later);
  const later = S6.dateMeans(base.out.later);
  add("A1", "BASE's later t under 2.0 or its mean 0 or less", sL.t, S6.weak(sL), `later mean ${r6(sL.mean)} over ${sL.n} dates; earlier ${r6(sE.mean)} (t ${r6(sE.t)}); ratings5 reported +0.042687 (t 3.5325)`);

  // A3: block bootstrap
  const xs = later.map((x) => x.v);
  const boot = S6.R6.bootBlocks.map((b) => S6.blockBootShare(xs, b, SMOKE ? 500 : S6.R6.bootReps, S6.mulberry(S6.R6.seed + 6 + b)));
  const chains = Array.from({ length: 24 }, (_, o) => S6.mean6(xs.filter((_, z) => z % 24 === o)));
  add("A3", "block bootstrap (24 dates) share at or below 0 above 0.0228", boot[0], !(boot[0] != null && boot[0] <= S6.R6.bootBar), `blocks of 48: ${r6(boot[1])}; separate 120-session windows in the later period: ${(xs.length * 5 / H).toFixed(1)}; chain means ${chains.map((c) => (c == null ? "-" : (c * 100).toFixed(2))).join(" ")}`);

  // A4: harsher costs and borrow
  const dtc = (q, m) => {
    const fr = caches.finra.get(X.norm(panel.series[q].id));
    if (!fr) return null;
    let lo = 0, hi = fr.length;
    while (lo < hi) { const md = (lo + hi) >> 1; if (fr[md][0] <= m) lo = md + 1; else hi = md; }
    const r = fr[lo - 1];
    return r && m - r[0] <= 45 ? r[1] : null;
  };
  const harsh = baseObs(panel, dates.filter((d) => d.part === "later"), { harsh: true, dtc });
  const sH = statDates(harsh.out.later);
  add("A4", "harsher spread and borrow: later mean 0 or less or t under 2.0", sH.t, S6.weak(sH), `later mean ${r6(sH.mean)}`);

  // A5: one stock, one month, clipped tails
  const ws = S6.worstStock(base.out.later);
  const noStock = base.out.later.map((d) => ({ ...d, nets: d.nets.filter((x) => x.q !== ws.q) }));
  const s5a = statDates(noStock);
  add("A5a", "without its most helpful stock: later t under 2.0", s5a.t, S6.weak(s5a), `removed one stock; later mean ${r6(s5a.mean)}`);
  const wm = S6.worstMonth(later);
  const s5b = statDates(base.out.later.filter((d) => d.day.slice(0, 7) !== wm));
  add("A5b", "without its most helpful month: later t under 2.0", s5b.t, S6.weak(s5b), `removed ${wm}; later mean ${r6(s5b.mean)}`);
  const s5c = statDates(S6.clipDates(base.out.later));
  add("A5c", "names clipped at each date's 1st and 99th percentiles: later t under 2.0", s5c.t, S6.weak(s5c), `later mean ${r6(s5c.mean)}`);

  // A6: the top dollar-volume tercile among each date's borrowable eligible names
  const terc = { top: [], mid: [], low: [], over20: [] };
  for (const d of dates.filter((x) => x.part === "later")) {
    const dvAll = [];
    for (const r of d.rows) { const s = panel.series[r.q], i = s.at[d.m]; if (i < 0) continue; const c = s.c[i], dv = S6.medDv(s.c, s.v, i); if (c >= 5 && dv >= 5e6) dvAll.push(dv); }
    const cut = S6.terciles(dvAll);
    const bd = base.out.later.find((x) => x.day === d.day);
    if (!cut || !bd) continue;
    terc.top.push({ day: d.day, nets: bd.nets.filter((x) => x.dv >= cut[1]) });
    terc.mid.push({ day: d.day, nets: bd.nets.filter((x) => x.dv >= cut[0] && x.dv < cut[1]) });
    terc.low.push({ day: d.day, nets: bd.nets.filter((x) => x.dv < cut[0]) });
    terc.over20.push({ day: d.day, nets: bd.nets.filter((x) => x.close >= 20) });
  }
  const sTop = statDates(terc.top), sMid = statDates(terc.mid), sLow = statDates(terc.low), s20 = statDates(terc.over20);
  add("A6", "top dollar-volume tercile: later mean 0 or less", sTop.mean, !(sTop.mean != null && sTop.mean > 0), `top ${r6(sTop.mean)} (t ${r6(sTop.t)}, ${sTop.n} dates), middle ${r6(sMid.mean)} (t ${r6(sMid.t)}), bottom ${r6(sLow.mean)} (t ${r6(sLow.t)}), closes of $20 or more ${r6(s20.mean)} (t ${r6(s20.t)}); exchanges are not in the export: not tested`);

  // A7: the 100 dates before the first held-out date, scored by one fit on dates at least 2 x 120 sessions after them
  const firstHeld = Math.min(...dates.map((d) => d.k));
  const pre = [];
  for (let k = Math.max(0, firstHeld - S6.R6.preDates); k < firstHeld; k++) pre.push(k);
  let s7 = { n: 0, mean: null, t: null };
  if (pre.length) {
    const mLast = M.D.dates[pre.at(-1)].m;
    const ks = M.D.dates.map((d, k) => [d, k]).filter(([d]) => d.m >= mLast + 2 * H && d.m + H < panel.master.length).map(([, k]) => k);
    const nCal = Math.max(1, Math.round(ks.length * W.WL.calibShare));
    const fit = ks.slice(0, ks.length - nCal);
    const lastFitM = fit.length ? M.D.dates[fit.at(-1)].m : Infinity;
    const cal = ks.slice(ks.length - nCal).filter((k) => M.D.dates[k].m > lastFitM + H);
    if (fit.length >= 20 && cal.length >= 3) {
      const fams = T.fitFamilies(M.D, H, fit, cal, W.WL.seed + 777, null);
      const pd = pre.map((k) => {
        const rr = M.D.byK[k].map((i) => ({ i, q: M.D.rows.s[i], chance: scoreWith(fams, res._key, M.D.rows.ranks[i]) }));
        const mask = S6.laggardMask(rr.map((r) => r.chance));
        rr.forEach((r, z) => { r.lag = mask[z]; });
        return { k, m: M.D.dates[k].m, day: M.D.dates[k].day, part: "later", rows: rr };
      });
      s7 = statDates(baseObs(panel, pd).out.later);
      add("A7", "the dates before the walk-forward (one fit on later dates only): mean 0 or less", s7.mean, !(s7.mean != null && s7.mean > 0), `${pre.length} dates ${M.D.dates[pre[0]].day} to ${M.D.dates[pre.at(-1)].day}; t ${r6(s7.t)}; fit on ${fit.length} dates, calibration ${cal.length}`);
    } else add("A7", "the dates before the walk-forward: mean 0 or less", null, true, `too few fit dates after them (${fit.length} fit, ${cal.length} calibration): cannot be scored, counted as a break`);
  } else add("A7", "the dates before the walk-forward: mean 0 or less", null, true, "no dates before the walk-forward: counted as a break");

  // A2: point-in-time inputs (earnings a session later, the industry-relative input held constant), walk-forward again
  log("attack A2: walk-forward again with point-in-time inputs");
  const earn2 = new Map([...caches.earn].map(([k, a]) => [k, a.map((m) => m + 1)]));
  const M2 = modelRows(panel, stores, { ...caches, earn: earn2 });
  const pInd = M2.cols.findIndex((a) => a >= 0 && M2.names[a] === "indRel63");
  if (pInd >= 0) for (const r of M2.D.rows.ranks) r[pInd] = 0;
  const w2 = walkChances(M2.D);
  const b2 = baseObs(panel, w2.dates);
  const s2 = statDates(b2.out.later);
  add("A2", "point-in-time inputs: later t under 2.0 or mean 0 or less", s2.t, S6.weak(s2), `later mean ${r6(s2.mean)} over ${s2.n} dates; indRel63 ${pInd >= 0 ? "held at 0" : "not an input"}`);

  const order = S6.ATTACK_CHECKS;
  rows.sort((a, b) => order.indexOf(a.check) - order.indexOf(b.check));
  const broke = rows.filter((r) => r.broke).map((r) => r.check);
  return {
    registerId: S6.IDS6.attack,
    verdict: broke.length ? "broken" : "held under attack",
    broke,
    checks: rows,
    base: { earlier: tidy(sE), later: tidy(sL), left: base.left, laggardsPerLaterDate: r6(S6.mean6(base.out.later.map((d) => d.nets.length))), dates: { earlier: base.out.earlier.length, later: base.out.later.length, from: dates[0]?.day ?? null, to: dates.at(-1)?.day ?? null } },
    harsh: tidy(sH), pointInTime: tidy(s2), prePeriod: tidy(s7), terciles: { top: tidy(sTop), mid: tidy(sMid), low: tidy(sLow), over20: tidy(s20) },
    bootstrap: { block24: r6(boot[0]), block48: r6(boot[1]), reps: SMOKE ? 500 : S6.R6.bootReps },
    note: "Neither outcome passes anything; LAG-SHORT-120 stays 'did not survive' (ratings5). The forward reading 2026-12-22-ratings6-lag-short-forward is the only route to an edge.",
  };
}

// ------------------------------------------------------------------ the dividend family
function loadDividends(panel) {
  if (SMOKE) {
    const Rn = W.rng(66), out = {};
    panel.series.forEach((s, q) => {
      if (q % 3 === 2) { out[s.id] = { first: s.d[0], div: [] }; return; }
      const div = [];
      let a = 0.2 + Rn() * 0.3;
      for (let i = 300 + Math.floor(Rn() * 60); i < s.d.length; i += 63) { if (Rn() < 0.15) a *= 1.1 + Rn() * 0.3; div.push([s.d[i], Math.round(a * 1e4) / 1e4]); }
      out[s.id] = { first: s.d[0], div };
    });
    return out;
  }
  const f = process.env.R6_DIVIDENDS;
  if (!f || !existsSync(f)) throw new Error("the dividend file is missing: the run stops with no result");
  const j = JSON.parse(gunzipSync(readFileSync(f)).toString("utf8"));
  if (j.names !== 2488) throw new Error(`the dividend file holds ${j.names} names, 2,488 registered: the run stops`);
  return j.symbols;
}

function dividends(panel, famCells) {
  const { series, master, spy } = panel;
  const n = master.length;
  const divs = loadDividends(panel);
  const byNorm = new Map(Object.entries(divs).map(([s, x]) => [X.norm(s), x]));
  const uni = [];
  series.forEach((s, q) => { if (byNorm.has(X.norm(s.id))) uni.push(q); });
  log(`dividends: ${byNorm.size} names in the file, ${uni.length} matched to the panel`);
  const outcome = (q, m, h) => {
    const s = series[q], i = s.at[m];
    if (i < 0) return { why: "ineligible" };
    const close = s.c[i], dv = S6.medDv(s.c, s.v, i);
    if (!(close >= S6.R6.eligible.minClose) || !(dv >= S6.R6.eligible.minDollarVolume)) return { why: "ineligible" };
    if (m + h >= n) return { why: "noLaterClose" };
    const j = s.at[m + h];
    if (j < 0) return { why: "noLaterClose" };
    if (!S6.jumpOK(s.c, i, j)) return { why: "jump" };
    const gross = s.c[j] / s.c[i] - 1 - (spy.c[m + h] / spy.c[m] - 1);
    const cost = S6.cost6(close, dv);
    return { net: gross - cost, gross, cost, dv, close };
  };
  const baseCache = new Map();
  const baseAt = (m, h) => {
    const key = m * 1000 + h;
    if (baseCache.has(key)) return baseCache.get(key);
    let s = 0, c = 0;
    for (const q of uni) { const o = outcome(q, m, h); if (o.net != null) { s += o.net; c++; } }
    const v = c ? s / c : null;
    baseCache.set(key, v);
    return v;
  };
  const entryM = (s, day) => { let lo = 0, hi = s.d.length; while (lo < hi) { const md = (lo + hi) >> 1; if (s.d[md] < day) lo = md + 1; else hi = md; } return lo < s.d.length ? s.mi[lo] : -1; };
  // events per idea
  const evs = { INIT: [], RAISE: [] };
  for (const q of uni) {
    const s = series[q], x = byNorm.get(X.norm(s.id));
    const div = (x.div ?? []).map((r) => [r[0], Number(r[1])]);
    for (const day of S6.initiations(div, s.d[0], x.first ?? null)) { const m = entryM(s, day); if (m >= 0) evs.INIT.push({ q, m, day }); }
    for (const r of S6.raises(div)) { const m = entryM(s, r.day); if (m >= 0) evs.RAISE.push({ q, m, day: r.day, ratio: r.ratio }); }
  }
  log(`dividend events: ${evs.INIT.length} initiations, ${evs.RAISE.length} raises (before eligibility and spacing)`);
  const years = series.map((s) => { const by = new Map(); for (const m of s.mi) if (m >= 0) { const y = master[m].slice(0, 4); if (!by.has(y)) by.set(y, []); by.get(y).push(m); } return by; });
  const monthNo = (key) => (key.includes("Q") ? Number(key.slice(0, 4)) * 12 + (Number(key.slice(5)) - 1) * 3 + 2 : Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1);
  const cells = [];
  for (const cell of S6.CELLS6) {
    const list = evs[cell.idea].slice().sort((a, b) => a.q - b.q || a.m - b.m);
    const left = { ineligible: 0, noLaterClose: 0, jump: 0, outOfSpan: 0, skippedWhileHeld: 0 };
    const kept = [];
    let lastQ = -1, lastM = -Infinity;
    for (const e of list) {
      if (e.q !== lastQ) { lastQ = e.q; lastM = -Infinity; }
      if (e.m - lastM < cell.h) { left.skippedWhileHeld++; continue; }
      const part = S6.partOf(master[e.m]);
      if (!part) { left.outOfSpan++; continue; }
      const o = outcome(e.q, e.m, cell.h);
      if (o.net == null) { left[o.why]++; continue; }
      lastM = e.m;
      const b = baseAt(e.m, cell.h);
      kept.push({ ...e, part, key: S6.unitOf(master[e.m], cell.unit), net: o.net, gross: o.gross, cost: o.cost, gap: b == null ? NaN : o.net - b, dv: o.dv, close: o.close });
    }
    const grp = (part, f) => S6.periodMeans(kept.filter((x) => x.part === part).map((x) => ({ key: x.key, v: f(x) })), cell.minPer);
    const gE = grp("earlier", (x) => x.net), gL = grp("later", (x) => x.net), gG = grp("later", (x) => x.gap);
    const newestN = cell.unit === "quarter" ? 4 : 12;
    const earlier = S6.stat6(gE.means, cell.lag, newestN), later = S6.stat6(gL.means, cell.lag, newestN), gap = S6.stat6(gG.means, cell.lag, newestN);
    const lastNo = gL.keys.length ? monthNo(gL.keys.at(-1)) : null;
    const newest12 = lastNo == null ? null : S6.mean6(gL.means.filter((_, z) => monthNo(gL.keys[z]) > lastNo - 12));
    // placebo: every later event moved to a random session of the same stock in the same calendar year
    const Rn = S6.mulberry(S6.DIV.placeboSeed + cell.h * 31 + cell.idea.length);
    let reach = 0, paths = 0;
    const laterEv = kept.filter((x) => x.part === "later");
    if (later.t != null) for (let p = 0; p < (SMOKE ? 20 : S6.R6.placeboPaths); p++) {
      const xs = [];
      for (const e of laterEv) {
        const a = years[e.q].get(master[e.m].slice(0, 4));
        if (!a?.length) continue;
        const m = a[Math.floor(Rn() * a.length)];
        const o = outcome(e.q, m, cell.h);
        if (o.net != null) xs.push({ key: S6.unitOf(master[m], cell.unit), v: o.net });
      }
      const g = S6.periodMeans(xs, cell.minPer);
      const st = S6.stat6(g.means, cell.lag, newestN);
      if (st.t == null) continue;
      paths++;
      if (st.t >= later.t) reach++;
    }
    const dvs = laterEv.map((x) => x.dv);
    const byYear = new Map();
    for (const x of kept) { const y = master[x.m].slice(0, 4); const a = byYear.get(y) ?? []; a.push(x.net); byYear.set(y, a); }
    const bands = cell.idea === "RAISE" ? { "10-25%": 0, "25-50%": 0, "50-100%": 0 } : null;
    if (bands) for (const x of kept) bands[x.ratio < 1.25 ? "10-25%" : x.ratio < 1.5 ? "25-50%" : "50-100%"]++;
    cells.push({
      cell, earlier, later, gap, newest12, placebo: paths ? reach / paths : null,
      report: {
        events: { earlier: kept.filter((x) => x.part === "earlier").length, later: laterEv.length },
        periods: { earlier: gE.keys.length, later: gL.keys.length, thinEarlier: gE.thin, thinLater: gL.thin, from: gE.keys[0] ?? gL.keys[0] ?? null, to: gL.keys.at(-1) ?? null },
        left,
        laterGrossPerEvent: r6(S6.mean6(laterEv.map((x) => x.gross))), laterCostPerEvent: r6(S6.mean6(laterEv.map((x) => x.cost))),
        byYear: [...byYear.entries()].sort().map(([year, a]) => ({ year, n: a.length, mean: r6(S6.mean6(a)) })),
        capacity: { medianDollarVolume: r6(S6.quantile6(dvs, 0.5)), p10DollarVolume: r6(S6.quantile6(dvs, 0.1)), shareUnder5M: r6(dvs.length ? dvs.filter((x) => x < 5e6).length / dvs.length : null), shareUnder5Dollars: r6(laterEv.length ? laterEv.filter((x) => x.close < 5).length / laterEv.length : null) },
        ...(bands ? { raiseBands: bands } : {}),
      },
    });
    log(`${cell.id}: earlier ${JSON.stringify(tidy(earlier))} later ${JSON.stringify(tidy(later))} gap ${JSON.stringify(tidy(gap))}`);
  }
  return { universe: { file: byNorm.size, matched: uni.length }, events: { INIT: evs.INIT.length, RAISE: evs.RAISE.length }, cells, famCells };
}

// ------------------------------------------------------------------ the whole-register family
async function m6Cells() {
  if (SMOKE) return Array.from({ length: 600 }, (_, i) => ({ registerId: `smoke-${i}`, p: 1 }));
  const entries = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.filter((e) => e && typeof e.id === "string");
  const { verdictFor } = await import("../src/lib/test-ledger.ts");
  const el = await import("./edge-ledger.mjs");
  const edgeCells = await el.family();
  const inEdge = new Set(edgeCells.map((c) => c.registerId));
  const NOT_TRIED = new Set(["withdrawn", "void", "descriptive record"]);
  const cells = edgeCells.map((c) => ({ registerId: c.registerId, p: c.p }));
  for (const e of entries) {
    let v = "see results file";
    try { v = (await verdictFor(e.id, entries)).verdict; } catch { /* counted as tried */ }
    if (NOT_TRIED.has(v) || inEdge.has(e.id) || e.id === "2026-12-14-m6-register-wide-fdr") continue;
    cells.push({ registerId: e.id, p: 1 });
  }
  return cells;
}

async function wholeFamily(divPs) {
  const SIX = new Set(["2026-12-21-learn8-edge-scan", "2026-12-20-learn3-event-family"]);
  const R5 = "2026-12-22-ratings5-edge-family";
  const ps = [];
  for (const c of await m6Cells()) {
    if (c.registerId.startsWith("2026-12-22-ratings6-") || c.registerId === R5) continue;
    if (SIX.has(c.registerId)) { for (let k = 0; k < 6; k++) ps.push(1); continue; }
    ps.push(Number.isFinite(c.p) ? c.p : 1);
  }
  // ratings5's six scored cells (its results file), by its own rule: the later p when enough later periods and a mean above 0
  const r5 = SMOKE ? null : (await import("../src/lib/ratings5/edge-results.ts")).ratings5EdgeRun;
  const { CELLS5 } = await import("../src/lib/ratings5/edge.ts");
  for (const c of CELLS5) {
    const got = r5?.cells?.find((x) => x.id === c.id);
    ps.push(got && got.later.n >= c.minLater && (got.later.mean ?? 0) > 0 && Number.isFinite(got.later.p) ? got.later.p : 1);
  }
  ps.push(1); // 2026-12-22-ratings6-lag-short-forward (not scored)
  for (let k = 0; k < S6.ATTACK_CHECKS.length; k++) ps.push(1); // the attack's ten checks claim nothing
  const start = ps.length;
  ps.push(...divPs);
  const adj = S6.bh6(ps);
  return { m: ps.length, adjusted: adj.slice(start), bar: S6.R6.alpha / ps.length };
}

// ------------------------------------------------------------------ the run
async function run(outDir) {
  const hashes = Object.fromEntries([S6.IDS6.attack, S6.IDS6.dividends].map((id) => [id, entryHash(id)]));
  const { panel, stores, rep } = cleanPanel();
  log(`panel: ${panel.series.length} stocks, ${panel.master[0]} to ${panel.master.at(-1)}`);
  const caches = X.loadCaches(panel);
  const att = attack(panel, stores, caches);
  log(`attack: ${att.verdict}${att.broke.length ? ` (${att.broke.join(", ")})` : ""}`);
  const dv = dividends(panel);
  const fam = await wholeFamily(dv.cells.map((c) => (c.later.n >= c.cell.minLater && (c.later.mean ?? 0) > 0 && c.later.p != null ? c.later.p : 1)));
  const cells = dv.cells.map((c, i) => ({
    id: c.cell.id, idea: c.cell.idea, h: c.cell.h, unit: c.cell.unit,
    earlier: tidy(c.earlier), later: tidy(c.later), gap: tidy(c.gap), newest12: r6(c.newest12),
    bhAdjusted: r6(fam.adjusted[i]), placeboShare: r6(c.placebo), ...c.report,
    ...S6.divVerdict({ cell: c.cell, earlier: c.earlier, later: c.later, gap: c.gap, newest12: c.newest12, bhAdjusted: fam.adjusted[i], placebo: c.placebo, medianDollarVolume: c.report.capacity.medianDollarVolume }),
  }));
  const res = {
    entrySha256: hashes, generatedAt: new Date().toISOString(), smoke: SMOKE,
    data: { exportVersions: rep.exportVersions, stocks: panel.series.length, from: panel.master[0], to: panel.master.at(-1) },
    family: { m: fam.m, loneSurvivorBar: r6(fam.bar) },
    attack: att,
    dividends: { registerId: S6.IDS6.dividends, universe: dv.universe, eventsFound: dv.events, cells, survived: cells.filter((c) => c.verdict === "survives").map((c) => c.id) },
  };
  res.dividends.verdict = res.dividends.survived.length ? "passed in part" : "did not pass";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/ratings6-results.json`, `${JSON.stringify(res, null, 1)}\n`);
  log(JSON.stringify({ m: fam.m, attack: att.verdict, broke: att.broke, dividends: cells.map((c) => [c.id, c.verdict, c.later.mean, c.later.t]) }));
  return res;
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "run") await run(a ?? "ratings6-out");
else throw new Error("mode is run");
