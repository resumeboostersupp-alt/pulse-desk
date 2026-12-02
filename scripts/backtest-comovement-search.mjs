// Register id: 2026-12-02-xasset-comovement-discover-confirm (research/register.json),
// written down before any result was computed.
//
//   node scripts/backtest-comovement-search.mjs
//
// Ten fixed candidates for PREDICTABLE co-movement or swing across asset
// classes (K1-K10). Each is scored on the EARLIER half of its data first
// (DISCOVER). Only the ones that show there are carried, in a short list that
// is written to data/cache/xasset-comovement-shortlist.json and hashed BEFORE
// any later-half number is computed. Then the later half (CONFIRM) is scored
// for the carried ones, with a Holm correction over the carried candidates.
//
// Stages, in this order: shape counts and smallest detectable effects ->
// synthetic checks -> placebo P1 (discover half only) -> DISCOVER (write and
// hash the short list) -> placebo P2 (whole pipeline, rates only) -> CONFIRM
// (refused if the short list's hash does not match) -> reference figures.
//
// No network. Every input is read from data/cache/ and checked against the
// sha256 written in the register; the script stops on any mismatch.
// Writes data/cache/xasset-comovement-shortlist.json and
// src/lib/comovement-search-results.ts.
import { writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import * as X from "./xasset-comovement-lib.mjs";

const REGISTER_ID = "2026-12-02-xasset-comovement-discover-confirm";
const entry = X.registerEntry(REGISTER_ID);
const REGISTERED = entry.registered;
const SHORTLIST = `${X.CACHE}xasset-comovement-shortlist.json`;
const TARGET = `${X.ROOT}src/lib/comovement-search-results.ts`;
const ALPHA = 0.05;
const DECIDE_MIN_CONFIRM = 60;
const log = (...a) => console.log(...a);

// ---------- data ----------
const IND_HASH = "e9278f00793c8b6d59f2ef6fd813af97d02ec601bfe8a835b111c6b65c1b24c6";
const IRX_HASH = "089b3ec96efccc80864733b6fbb21760df7c8f8726b6f21674c1252db7aa7ffa";
const data = X.loadAll({ "history-us-french-30_Industry_Portfolios_daily.zip": IND_HASH, "history-us-yahoo-IRX.json": IRX_HASH });
const { F, L, gspc } = data;
const indBlock = X.frenchFirstBlock(X.unzipText(data.pin("history-us-french-30_Industry_Portfolios_daily.zip")));
const irx = X.loadYahoo(data.pin("history-us-yahoo-IRX.json"), "^IRX", { mode: "close" });
const stress = X.stressState(gspc);
const stateOn = X.stateOnOrBefore(stress);
const lastInMonth = new Map(); // month -> last GSPC date
for (const d of stress.dates) lastInMonth.set(X.monthKey(d), d);
const lastInQuarter = new Map();
for (const d of stress.dates) lastInQuarter.set(X.quarterIndex(X.quarterKey(d)), d);

log(`Register id ${REGISTER_ID} (registered ${REGISTERED}). All ${Object.keys(data.hashes).length} pinned files match their sha256.`);

// ---------- K1 / K2: quarterly z per pair ----------
const K1_ASSETS = ["USL", "USS", "DEV", "EM", "LTSY", "ITSY", "RE", "GOLD", "COM", "OIL", "USD"];
const Q_FROM = X.quarterIndex("1988Q3");
const Q_MID = X.quarterIndex("2007Q3"); // first CONFIRM quarter
const Q_TO = X.quarterIndex("2026Q3");
function quarterZ(a, b, minDays = 40) {
  const p = X.dailyPair(X.common(a, b));
  const byQ = new Map();
  for (let k = 0; k < p.dates.length; k++) {
    const q = X.quarterIndex(X.quarterKey(p.dates[k]));
    if (!byQ.has(q)) byQ.set(q, { x: [], y: [] });
    byQ.get(q).x.push(p.x[k]);
    byQ.get(q).y.push(p.y[k]);
  }
  const z = new Map();
  const days = new Map();
  for (const [q, v] of byQ) {
    days.set(q, v.x.length);
    if (v.x.length >= minDays) z.set(q, X.atanh(X.pearson(v.x, v.y)));
  }
  return { z, days, byQ };
}
const pairs = [];
for (let i = 0; i < K1_ASSETS.length; i++) for (let j = i + 1; j < K1_ASSETS.length; j++) {
  const a = K1_ASSETS[i], b = K1_ASSETS[j];
  pairs.push({ key: `${a}-${b}`, a, b, ...quarterZ(L[a], L[b]) });
}
/** Per pair-quarter terms for quarters in [from, to]. */
function k1Terms(pz, from, to) {
  const out = [];
  const qs = [...pz.z.keys()].sort((u, v) => u - v);
  for (let q = from; q <= to; q++) {
    if (!pz.z.has(q) || !pz.z.has(q - 1)) continue;
    const earlier = qs.filter((u) => u < q);
    if (earlier.length < 8) continue;
    const B = X.mean(earlier.map((u) => pz.z.get(u)));
    const z = pz.z.get(q);
    const zl = pz.z.get(q - 1);
    const A = 0.5 * zl + 0.5 * B;
    const zo = pz.z.get(q - 9);
    out.push({
      q, term: (z - B) ** 2 - (z - A) ** 2,
      lastAlone: (z - B) ** 2 - (z - zl) ** 2,
      oldQuarter: zo == null ? null : (z - B) ** 2 - (z - (0.5 * zo + 0.5 * B)) ** 2,
    });
  }
  return out;
}
/** d_q = the mean over the pairs scored in q. */
function k1Series(pzList, from, to, field = "term") {
  const byQ = new Map();
  for (const pz of pzList) for (const t of k1Terms(pz, from, to)) {
    if (t[field] == null) continue;
    if (!byQ.has(t.q)) byQ.set(t.q, []);
    byQ.get(t.q).push(t[field]);
  }
  const qs = [...byQ.keys()].sort((u, v) => u - v);
  return { q: qs, d: qs.map((q) => X.mean(byQ.get(q))), pairsPerQuarter: qs.map((q) => byQ.get(q).length) };
}
const k2pair = pairs.find((p) => p.key === "USL-LTSY");

// ---------- K7: 60/40 mix swing forecast ----------
function k7Build() {
  const p = X.dailyPair(X.common(L.USL, L.LTSY));
  const byQ = new Map();
  for (let k = 0; k < p.dates.length; k++) {
    const q = X.quarterIndex(X.quarterKey(p.dates[k]));
    if (!byQ.has(q)) byQ.set(q, { s1: [], s2: [], l1: [], l2: [] });
    const o = byQ.get(q);
    o.s1.push(Math.exp(p.x[k]) - 1);
    o.s2.push(Math.exp(p.y[k]) - 1);
    o.l1.push(p.x[k]);
    o.l2.push(p.y[k]);
  }
  const z = new Map();
  for (const [q, o] of byQ) if (o.l1.length >= 40) z.set(q, X.atanh(X.pearson(o.l1, o.l2)));
  const units = [];
  for (let q = Q_FROM; q <= Q_TO; q++) {
    const cur = byQ.get(q);
    const prev = byQ.get(q - 1);
    if (!cur || !prev || !z.has(q - 1)) continue;
    const earlier = [...z.keys()].filter((u) => u < q);
    if (earlier.length < 8) continue;
    const ms = (arr) => X.mean(arr.map((v) => v * v));
    const s1 = Math.sqrt(ms(prev.s1));
    const s2 = Math.sqrt(ms(prev.s2));
    const rhoA = X.pearson(prev.s1, prev.s2);
    const rhoB = Math.tanh(X.mean(earlier.map((u) => z.get(u))));
    const old = byQ.get(q - 9);
    const rhoOld = old && old.s1.length >= 40 ? X.pearson(old.s1, old.s2) : null;
    const N = cur.s1.length;
    const RV = cur.s1.reduce((s, v, k) => s + (0.6 * v + 0.4 * cur.s2[k]) ** 2, 0);
    const Ff = (rho) => N * (0.36 * s1 * s1 + 0.16 * s2 * s2 + 0.48 * rho * s1 * s2);
    const ql = (f) => RV / f - Math.log(RV / f) - 1;
    units.push({ q, d: ql(Ff(rhoB)) - ql(Ff(rhoA)), dOld: rhoOld == null ? null : ql(Ff(rhoB)) - ql(Ff(rhoOld)) });
  }
  return units;
}
const k7units = k7Build();

// ---------- monthly helpers ----------
function monthlyCorr(a, b, minDays = 15) {
  const p = X.dailyPair(X.common(a, b));
  const byM = new Map();
  for (let k = 0; k < p.dates.length; k++) {
    const m = X.monthIndex(X.monthKey(p.dates[k]));
    if (!byM.has(m)) byM.set(m, { x: [], y: [] });
    byM.get(m).x.push(p.x[k]);
    byM.get(m).y.push(p.y[k]);
  }
  const Z = new Map();
  for (const [m, v] of byM) if (v.x.length >= minDays) Z.set(m, X.atanh(X.pearson(v.x, v.y)));
  return Z;
}
const vixLast = new Map(); // month index -> ln VIX on the month's last Cboe date
for (let k = 0; k < F.VIX.dates.length; k++) vixLast.set(X.monthIndex(X.monthKey(F.VIX.dates[k])), F.VIX.lv[k]);
const stressMonth = (m) => {
  const d = lastInMonth.get(X.monthFromIndex(m));
  return d ? stateOn(d) : null;
};
const LAST_COMPLETE_MONTH = X.monthIndex("2026-10"); // the cutoff 2026-11-27 leaves November incomplete

// ---------- K3 ----------
function k3Build() {
  const cols = indBlock.cols;
  if (cols.length !== 30) throw new Error(`expected 30 industries, got ${cols.length}`);
  let missing = 0;
  const byM = new Map();
  for (const r of indBlock.rows) {
    if (r.vals.some((v) => !Number.isFinite(v) || v <= -99)) { missing++; continue; }
    const m = X.monthIndex(X.monthKey(r.d));
    if (!byM.has(m)) byM.set(m, []);
    byM.get(m).push(r.vals.map((v) => v / 100));
  }
  const acorr = new Map();
  for (const [m, rows] of byM) {
    if (rows.length < 15) continue;
    let s = 0, c = 0;
    for (let i = 0; i < 30; i++) for (let j = i + 1; j < 30; j++) {
      s += X.pearson(rows.map((r) => r[i]), rows.map((r) => r[j]));
      c++;
    }
    acorr.set(m, s / c);
  }
  const units = [];
  for (const m of [...acorr.keys()].sort((a, b) => a - b)) {
    if (!acorr.has(m + 1) || !vixLast.has(m) || !vixLast.has(m - 1)) continue;
    units.push({ m, y: acorr.get(m + 1), ctl: [acorr.get(m), vixLast.get(m - 1)], pred: vixLast.get(m) - vixLast.get(m - 1) });
  }
  return { units, missing, pairsPerMonth: 435 };
}
// ---------- K4 / K5 ----------
function k45Build(other, staleSeries = null, fromMonth = null) {
  const Z = monthlyCorr(L.USL, other);
  const stale = new Map();
  if (staleSeries) {
    for (let k = 1; k < staleSeries.dates.length; k++) {
      if (staleSeries.closes[k] === staleSeries.closes[k - 1]) {
        const m = X.monthIndex(X.monthKey(staleSeries.dates[k]));
        stale.set(m, (stale.get(m) || 0) + 1);
      }
    }
  }
  const ok = (m) => Z.has(m) && (stale.get(m) || 0) < 3 && (fromMonth == null || m >= fromMonth);
  const staleMonths = [...stale.entries()].filter(([, c]) => c >= 3).length;
  const units = [];
  for (const m of [...Z.keys()].sort((a, b) => a - b)) {
    if (!ok(m) || !ok(m + 1)) continue;
    const s = stressMonth(m);
    if (s == null) continue;
    units.push({ m, y: Z.get(m + 1), ctl: [Z.get(m)], pred: s });
  }
  return { units, staleMonths };
}
// ---------- K6 ----------
function k6Build(series, corrected = false, fromMonth = null) {
  const own = X.ownReturns(series);
  const byM = new Map();
  for (let k = 0; k < own.dates.length; k++) {
    const m = X.monthIndex(X.monthKey(own.dates[k]));
    if (!byM.has(m)) byM.set(m, []);
    byM.get(m).push(own.r[k]);
  }
  const rv = new Map();
  for (const [m, r] of byM) {
    if (r.length < 15 || m > LAST_COMPLETE_MONTH) continue;
    let v = r.reduce((s, x) => s + x * x, 0);
    if (corrected) for (let k = 1; k < r.length; k++) v += 2 * r[k] * r[k - 1];
    if (v > 0) rv.set(m, Math.sqrt(v));
  }
  const units = [];
  for (const m of [...rv.keys()].sort((a, b) => a - b)) {
    if (fromMonth != null && m < fromMonth) continue;
    if (!rv.has(m + 1) || !vixLast.has(m) || !byM.has(m - 1) || !byM.has(m - 2)) continue;
    const three = [...byM.get(m - 2), ...byM.get(m - 1), ...byM.get(m)];
    const rvq = Math.sqrt(X.mean(three.map((x) => x * x))) * Math.sqrt(byM.get(m).length);
    units.push({ m, y: Math.log(rv.get(m + 1)), ctl: [Math.log(rv.get(m)), Math.log(rvq)], pred: vixLast.get(m) });
  }
  return { units };
}
// ---------- K8-K10 weekly ----------
function weeklyLead(xs, ys, { coinbaseY = false, from = null } = {}) {
  const c = X.common(xs, ys);
  const w = X.weeklyPair(c);
  const wd = w.weekDates;
  // level lookups at weekly dates
  const lvA = new Map(c.dates.map((d, k) => [d, c.la[k]]));
  const lvB = new Map(c.dates.map((d, k) => [d, c.lb[k]]));
  const units = [];
  for (let t = 1; t + 1 < wd.length; t++) {
    if (from && wd[t] < from) continue;
    const x = lvA.get(wd[t]) - lvA.get(wd[t - 1]);
    const y = lvB.get(wd[t + 1]) - lvB.get(wd[t]);
    units.push({ F: wd[t], Fnext: wd[t + 1], x, y });
  }
  return { units, skipped: w.skipped, coinbaseY };
}
const k8 = weeklyLead(F.TECH, F.BTC, { coinbaseY: true, from: "2015-07-24" });
const k9 = weeklyLead(F.OIL, F.EM);
const k10 = weeklyLead(F.USD, F.EM);

// ---------- candidate table ----------
const fmtQ = X.quarterFromIndex;
const fmtM = X.monthFromIndex;
function halve(units) {
  const n = units.length;
  const cut = Math.floor(n / 2); // odd unit goes to CONFIRM
  return { disc: units.slice(0, cut), conf: units.slice(cut), cutIndex: cut };
}
const k3 = k3Build();
const k4 = k45Build(L.LTSY);
const k5 = k45Build(L.GOLD, L.GOLD);
const k6 = k6Build(L.EM);
const C = {
  K1: { kind: "dm", label: "correlation persistence, all 55 long-series pairs", published: 1, deciding: true },
  K2: { kind: "dm", label: "stock-bond correlation persistence (USL French, LTSY VUSTX)", published: 1, deciding: true },
  K7: { kind: "dm", label: "recent correlation in a 60/40 swing forecast", published: 1, deciding: true },
  K3: { kind: "reg", label: "VIX jump to next month's industry co-movement", published: 1, lag: 6, units: k3.units, unit: "month", fmt: fmtM },
  K4: { kind: "reg", label: "stress to next month's stock-bond correlation", published: -1, lag: 6, units: k4.units, unit: "month", fmt: fmtM },
  K5: { kind: "reg", label: "stress to next month's stock-gold correlation (GC=F)", published: -1, lag: 6, units: k5.units, unit: "month", fmt: fmtM },
  K6: { kind: "reg", label: "VIX to next month's emerging-market swing (VEIEX)", published: 1, lag: 6, units: k6.units, unit: "month", fmt: fmtM },
  K8: { kind: "lead", label: "Bitcoin's week after the Nasdaq's week (QQQ -> Coinbase)", published: 0, lag: 4, units: k8.units, unit: "week" },
  K9: { kind: "lead", label: "oil's week to emerging stocks' next week (USO -> EEM)", published: -1, lag: 4, units: k9.units, unit: "week" },
  K10: { kind: "lead", label: "the dollar's week to emerging stocks' next week (UUP -> EEM)", published: -1, lag: 4, units: k10.units, unit: "week" },
};
const ORDER = ["K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8", "K9", "K10"];
const EXPECTED_CUT = { K3: "2008-06", K4: "2006-08", K5: "2013-08", K6: "2010-09", K8: "2021-03-26", K9: "2016-08-05", K10: "2017-01-13" };
// halves
const k1Disc = k1Series(pairs, Q_FROM, Q_MID - 1);
const k1Conf = () => k1Series(pairs, Q_MID, Q_TO);
const k2Disc = k1Series([k2pair], Q_FROM, Q_MID - 1);
const k2Conf = () => k1Series([k2pair], Q_MID, Q_TO);
const k7Disc = k7units.filter((u) => u.q < Q_MID);
const k7ConfUnits = () => k7units.filter((u) => u.q >= Q_MID);
C.K1.discCount = k1Disc.d.length; C.K1.confCount = k1Series(pairs, Q_MID, Q_TO).q.length; // count only
C.K2.discCount = k2Disc.d.length; C.K2.confCount = k1Series([k2pair], Q_MID, Q_TO).q.length;
C.K7.discCount = k7Disc.length; C.K7.confCount = k7units.length - k7Disc.length;
for (const id of ["K1", "K2", "K7"]) { C[id].cut = "2007Q3"; C[id].expectedCut = "2007Q3"; }
for (const id of ["K3", "K4", "K5", "K6", "K8", "K9", "K10"]) {
  const c = C[id];
  const h = halve(c.units);
  c.halves = h;
  c.discCount = h.disc.length;
  c.confCount = h.conf.length;
  const first = h.conf[0];
  c.cut = c.kind === "lead" ? first.F : fmtM(first.m);
  c.expectedCut = EXPECTED_CUT[id];
}

// ---------- shape counts and smallest detectable effects (BEFORE any score) ----------
const zBar = (m) => X.normInv(1 - ALPHA / m);
const mde = (n) => ({ m1: X.r3((zBar(1) + 0.84) / Math.sqrt(n)), m3: X.r3((zBar(3) + 0.84) / Math.sqrt(n)), m10: X.r3((zBar(10) + 0.84) / Math.sqrt(n)) });
log("\n=== SHAPE COUNTS (no statistic computed yet) ===");
for (const [k, s] of Object.entries({ ...Object.fromEntries(K1_ASSETS.map((a) => [`L ${a}`, L[a]])), "F QQQ": F.TECH, "F EEM": F.EM, "F USO": F.OIL, "F UUP": F.USD, "Coinbase BTC": F.BTC, "Cboe VIX": F.VIX, "GSPC from 1927": gspc, IRX: irx })) {
  log(`  ${k.padEnd(16)} ${s.name.padEnd(42)} ${s.dates[0]}..${s.dates.at(-1)} rows ${s.dates.length} dropped ${JSON.stringify(s.drops)}`);
}
log(`  VUSTX distributions handled by the bond-fund rule: ${L.LTSY.bondInfo.distributions} (${L.LTSY.bondInfo.atLeast1pct} at or above 1% -> adjclose ratio). VFITX: ${L.ITSY.bondInfo.distributions} (${L.ITSY.bondInfo.atLeast1pct}).`);
log(`  CL=F non-positive close dropped: ${JSON.stringify(L.OIL.nonPositiveDates)}; returns bridging it are dropped.`);
log(`  30 industries: ${indBlock.rows.length} days, ${k3.missing} days with a missing value. K5 stale GC=F months (>= 3 repeated closes): ${k5.staleMonths}.`);
const firstClass = stress.dates[stress.state.findIndex((s) => s != null)];
log(`  Stress state: first classified day ${firstClass}; stressed days ${stress.state.filter((s) => s === 1).length} of ${stress.state.filter((s) => s != null).length} classified.`);
log(`  Weekly skipped weeks: K8 ${k8.skipped}, K9 ${k9.skipped}, K10 ${k10.skipped}.`);
log("\n  Candidate   unit     discover  confirm  cut (mechanical)  expected   smallest detectable effect at 80% power, m = 1 / 3 / 10");
const power = {};
for (const id of ORDER) {
  const c = C[id];
  const md = mde(c.confCount);
  power[id] = md;
  const unit = c.kind === "dm" ? "quarter" : c.unit;
  log(`  ${id.padEnd(10)} ${unit.padEnd(8)} ${String(c.discCount).padStart(8)} ${String(c.confCount).padStart(8)}  ${String(c.cut).padEnd(16)}  ${String(c.expectedCut).padEnd(10)} ${md.m1} / ${md.m3} / ${md.m10} ${c.kind === "dm" ? "(mean/SD of d)" : "(partial correlation)"}${String(c.cut).slice(0, 7) !== String(c.expectedCut).slice(0, 7) ? "  <- differs from the expected cut; the mechanical cut governs" : ""}`);
}
log(`  K1 pairs scored per quarter (discover): min ${Math.min(...k1Disc.pairsPerQuarter)}, max ${Math.max(...k1Disc.pairsPerQuarter)}.`);
log(`  Luck: expected carries under no effect about 3 x 0.023 + 7 x 0.046 = 0.39.`);

// ---------- statistics per candidate ----------
const pOne = (t, df, dir) => X.tUpper(dir * t, df);
function regStat(units, lag) {
  const y = units.map((u) => u.y);
  const cols = [...units[0].ctl.map((_, j) => units.map((u) => u.ctl[j])), units.map((u) => u.pred)];
  const o = X.olsHac(y, cols, lag);
  const k = o.beta.length - 1; // deciding coefficient is last
  return { est: o.beta[k], se: o.se[k], t: o.t[k], n: o.n, df: o.df, partial: o.t[k] / Math.sqrt(o.t[k] ** 2 + o.df), all: o };
}
function leadStat(units, lag) {
  const o = X.olsHac(units.map((u) => u.y), [units.map((u) => u.x)], lag);
  return { est: o.beta[1], se: o.se[1], t: o.t[1], n: o.n, df: o.df, partial: o.t[1] / Math.sqrt(o.t[1] ** 2 + o.df), all: o };
}
function dmStat(d) {
  const s = X.dmTest(d, 4);
  return { est: s.mean, se: s.se, t: s.t, n: s.n, df: s.df, effect: s.sdOfD ? s.mean / s.sdOfD : null, hln: s.hln };
}
function discUnits(id) {
  if (id === "K1") return k1Disc.d;
  if (id === "K2") return k2Disc.d;
  if (id === "K7") return k7Disc.map((u) => u.d);
  return C[id].halves.disc;
}
function confUnits(id) {
  if (id === "K1") return k1Conf().d;
  if (id === "K2") return k2Conf().d;
  if (id === "K7") return k7ConfUnits().map((u) => u.d);
  return C[id].halves.conf;
}
function statOf(id, units) {
  const c = C[id];
  if (c.kind === "dm") return dmStat(units);
  if (c.kind === "reg") return regStat(units, c.lag);
  return leadStat(units, c.lag);
}
// nulls
function nullUnits(id, units, random) {
  const c = C[id];
  if (c.kind === "dm") {
    const m = X.mean(units);
    const dm = units.map((v) => v - m);
    return X.blockIndices(dm.length, 8, random).map((i) => dm[i]);
  }
  const T = units.length;
  const lo = c.kind === "reg" ? 24 : 52;
  const k = lo + Math.floor(random() * (T - 2 * lo + 1));
  if (c.kind === "reg") return units.map((u, i) => ({ ...u, pred: units[(i + k) % T].pred }));
  return units.map((u, i) => ({ ...u, x: units[(i + k) % T].x }));
}

// ---------- synthetic checks ----------
function gauss(random) {
  let u = 0;
  while (u === 0) u = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}
function synthK1(nAssets, nQuarters, daysPerQ, random, corrGen = null) {
  // returns quarterly z per pair from independent (or DCC) daily returns
  const vols = Array.from({ length: nAssets }, (_, i) => 0.005 + 0.001 * i); // fixed round swings
  const rets = Array.from({ length: nAssets }, () => []);
  const T = nQuarters * daysPerQ;
  if (corrGen) corrGen(rets, T, random);
  else for (let t = 0; t < T; t++) for (let i = 0; i < nAssets; i++) rets[i].push(vols[i] * gauss(random));
  const out = [];
  for (let i = 0; i < nAssets; i++) for (let j = i + 1; j < nAssets; j++) {
    const z = new Map();
    for (let q = 0; q < nQuarters; q++) {
      const a = rets[i].slice(q * daysPerQ, (q + 1) * daysPerQ);
      const b = rets[j].slice(q * daysPerQ, (q + 1) * daysPerQ);
      z.set(q, X.atanh(X.pearson(a, b)));
    }
    out.push({ z });
  }
  return out;
}
function dccGen(a, b, rbar) {
  return (rets, T, random) => {
    const n = rets.length;
    const Qbar = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : rbar)));
    let Q = Qbar.map((r) => [...r]);
    let e = new Array(n).fill(0);
    for (let t = 0; t < T; t++) {
      if (t > 0) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) Q[i][j] = (1 - a - b) * Qbar[i][j] + a * e[i] * e[j] + b * Q[i][j];
      const d = Q.map((r, i) => Math.sqrt(r[i]));
      const R = Q.map((r, i) => r.map((v, j) => v / (d[i] * d[j])));
      // Cholesky
      const Lc = Array.from({ length: n }, () => new Array(n).fill(0));
      for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
        let s = R[i][j];
        for (let k = 0; k < j; k++) s -= Lc[i][k] * Lc[j][k];
        Lc[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / Lc[j][j];
      }
      const zz = Array.from({ length: n }, () => gauss(random));
      e = Lc.map((row) => row.reduce((s, v, k) => s + v * zz[k], 0));
      for (let i = 0; i < n; i++) rets[i].push(0.01 * e[i]);
    }
  };
}
function synthK7(nQuarters, daysPerQ, random) {
  const s1 = [], s2 = [];
  for (let t = 0; t < nQuarters * daysPerQ; t++) { s1.push(0.01 * gauss(random)); s2.push(0.006 * gauss(random)); }
  const z = new Map();
  for (let q = 0; q < nQuarters; q++) z.set(q, X.atanh(X.pearson(s1.slice(q * daysPerQ, (q + 1) * daysPerQ), s2.slice(q * daysPerQ, (q + 1) * daysPerQ))));
  const d = [];
  for (let q = 9; q < nQuarters; q++) {
    const sl = (arr, k) => arr.slice(k * daysPerQ, (k + 1) * daysPerQ);
    const p1 = sl(s1, q - 1), p2 = sl(s2, q - 1);
    const ms = (arr) => X.mean(arr.map((v) => v * v));
    const a = Math.sqrt(ms(p1)), b = Math.sqrt(ms(p2));
    const rhoA = X.pearson(p1, p2);
    const rhoB = Math.tanh(X.mean([...Array(q).keys()].map((k) => z.get(k))));
    const c1 = sl(s1, q), c2 = sl(s2, q);
    const RV = c1.reduce((s, v, k) => s + (0.6 * v + 0.4 * c2[k]) ** 2, 0);
    const Ff = (rho) => daysPerQ * (0.36 * a * a + 0.16 * b * b + 0.48 * rho * a * b);
    const ql = (f) => RV / f - Math.log(RV / f) - 1;
    d.push(ql(Ff(rhoB)) - ql(Ff(rhoA)));
  }
  return d;
}
function runSynth() {
  log("\n=== SYNTHETIC CHECKS (made-up data with known answers) ===");
  const res = {};
  const R = 500;
  const nHalfQ = 76;
  // (a) K1, K2, K7 under independence
  for (const id of ["K1", "K2", "K7"]) {
    const random = X.mulberry32(20261202 + 1 + ["K1", "K2", "K7"].indexOf(id));
    let hits = 0;
    const ts = [];
    for (let r = 0; r < R; r++) {
      let d;
      if (id === "K7") d = synthK7(nHalfQ + 9, 63, random);
      else {
        const pz = synthK1(id === "K1" ? 11 : 2, nHalfQ + 9, 63, random);
        d = k1Series(pz, 9, nHalfQ + 8).d;
      }
      const t = X.dmTest(d, 4).t;
      ts.push(t);
      if (t >= 2) hits++;
    }
    res[`a_${id}`] = { runs: R, rateTge2: X.r3(hits / R), meanT: X.r3(X.mean(ts)), bar: 0.08, pass: hits / R <= 0.08 };
    log(`  (a) ${id}: independent series, t >= 2 in ${(100 * hits / R).toFixed(1)}% of ${R} runs (bar 8%); mean t ${X.mean(ts).toFixed(2)} (expected negative: the half-recent forecast adds noise when nothing persists).`);
  }
  for (const id of ["K3", "K4", "K5", "K6", "K8", "K9", "K10"]) {
    const random = X.mulberry32(20261202 + 10 + ORDER.indexOf(id));
    const n = C[id].discCount;
    let hits = 0;
    for (let r = 0; r < R; r++) {
      const units = [];
      let yPrev = 0, ctl2 = 0, pr = 0, state = 0;
      for (let t = 0; t < n; t++) {
        if (C[id].kind === "lead") units.push({ x: gauss(random), y: gauss(random) });
        else {
          const y = 0.6 * yPrev + gauss(random);
          ctl2 = 0.9 * ctl2 + gauss(random);
          if (id === "K4" || id === "K5") { if (random() < 0.15) state = 1 - state; pr = state; }
          else if (id === "K6") pr = 0.85 * pr + gauss(random);
          else pr = gauss(random);
          units.push({ y, ctl: id === "K4" || id === "K5" ? [yPrev] : [yPrev, ctl2], pred: pr });
          yPrev = y;
        }
      }
      const s = statOf(id, units);
      if (Math.abs(s.t) >= 2) hits++;
    }
    res[`a_${id}`] = { runs: R, rateAbsTge2: X.r3(hits / R), bar: 0.08, pass: hits / R <= 0.08 };
    log(`  (a) ${id}: independent predictor and outcome (n ${n}), |t| >= 2 in ${(100 * hits / R).toFixed(1)}% of ${R} runs (bar 8%).`);
  }
  // (b) DCC
  {
    const random = X.mulberry32(20261202 + 30);
    const runs = 200;
    let pos = 0;
    for (let r = 0; r < runs; r++) {
      const pz = synthK1(11, nHalfQ + 9, 63, random, dccGen(0.03, 0.95, 0.3));
      if (X.dmTest(k1Series(pz, 9, nHalfQ + 8).d, 4).t > 0) pos++;
    }
    res.b_K1_dcc = { runs, sharePositive: X.r3(pos / runs), bar: 0.8, pass: pos / runs > 0.8 };
    log(`  (b) K1 on a DCC process (a 0.03, b 0.95, all correlations 0.3): t positive in ${(100 * pos / runs).toFixed(1)}% of ${runs} runs (must exceed 80%).`);
  }
  // (c) planted lag 0.15 for K9
  {
    const random = X.mulberry32(20261202 + 40);
    const n = C.K9.confCount;
    let hits = 0;
    const bar = X.normInv(0.95);
    for (let r = 0; r < R; r++) {
      const units = [];
      for (let t = 0; t < n; t++) { const x = gauss(random); units.push({ x, y: 0.15 * x + Math.sqrt(1 - 0.0225) * gauss(random) }); }
      const s = leadStat(units, 4);
      if (X.tUpper(s.t, s.df) <= 0.05) hits++;
    }
    const stated = X.normCdf(0.15 * Math.sqrt(n) - bar);
    res.c_K9_power = { runs: R, n, detectionRate: X.r3(hits / R), statedPower: X.r3(stated), pass: Math.abs(hits / R - stated) <= 0.1 };
    log(`  (c) K9 with a planted lag of 0.15 (n ${n}): detected in ${(100 * hits / R).toFixed(1)}% of runs; stated power ${(100 * stated).toFixed(1)}% (must be within 10 points).`);
  }
  // (d) planted same-close trade
  {
    const fx = sameCloseFixture();
    res.d_sameClose = fx;
    log(`  (d) planted same-close fixture: same-close schedule refused by the guard: ${fx.guardRefused}; delayed-trade gain ${fx.delayedGain} vs same-close gain ${fx.sameCloseGain} -> ${fx.pass ? "pass" : "FAIL"}.`);
  }
  return res;
}

// ---------- trade versions ----------
const irxOn = (() => {
  // nulls already dropped by the loader = carried forward from the last valid value
  const ds = irx.dates;
  return (d) => {
    let lo = 0, hi = ds.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ds[mid] <= d) lo = mid + 1; else hi = mid; }
    return lo > 0 ? Math.exp(irx.lv[lo - 1]) : null;
  };
})();
/** The first session strictly after `d` in `dates`; refuses a same-close entry. */
function nextSession(dates, d) {
  let lo = 0, hi = dates.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (dates[mid] <= d) lo = mid + 1; else hi = mid; }
  if (lo >= dates.length) return null;
  if (!(dates[lo] > d)) throw new Error("refused: same-close trade");
  return lo;
}
function assertDelayed(signalDate, entryDate) {
  if (!(entryDate > signalDate)) throw new Error(`refused: entry ${entryDate} is not after the signal close ${signalDate}`);
}
/**
 * Trade version: hold if bSign x x_t > 0, else cash. K8 switches at C(F_t);
 * K9/K10 switch at the close of the first session after F_t and hold to the first session after F_t+1.
 */
function tradeVersion(id, units, bSign, { target = F.EM, cost = 0.001 } = {}) {
  const strat = [], bench = [], stratGross = [];
  let pos = 0, switches = 0, cashWeeks = 0;
  let days = 0;
  for (const u of units) {
    let ret, from, to;
    if (id === "K8") {
      ret = Math.exp(u.y) - 1;
      from = u.F; to = u.Fnext;
    } else {
      const i0 = nextSession(target.dates, u.F);
      const i1 = nextSession(target.dates, u.Fnext);
      if (i0 == null || i1 == null) continue;
      assertDelayed(u.F, target.dates[i0]);
      from = target.dates[i0]; to = target.dates[i1];
      ret = Math.exp(target.lv[i1] - target.lv[i0]) - 1;
    }
    const y = irxOn(u.F);
    const nd = X.dayNum(to) - X.dayNum(from);
    days += nd;
    const cash = y == null ? 0 : (y / 100) * nd / 360;
    const want = bSign * u.x > 0 ? 1 : 0;
    let c = 0;
    if (want !== pos) { switches++; c = cost; pos = want; }
    if (!want) cashWeeks++;
    const g = want ? ret : cash;
    stratGross.push(g - cash);
    strat.push(g - c - cash);
    bench.push(ret - cash);
  }
  const net = X.sharpeTest(strat, bench, 4);
  const gross = X.sharpeTest(stratGross, bench, 4);
  const years = days / 365.25;
  return { n: strat.length, net: { diff: net.diff, se: net.se, t: net.t, sharpe: net.sharpe, holdSharpe: net.marketSharpe }, gross: { diff: gross.diff, se: gross.se, t: gross.t }, switchesPerYear: switches / years, timeInCash: cashWeeks / strat.length, p: X.normCdf(-net.t) };
}
function sameCloseFixture() {
  // Weekly signal x_t; the target's FIRST session after F_t moves +2% if x_t > 0 else -2%; flat otherwise.
  const random = X.mulberry32(20261202 + 50);
  const dates = [];
  const lv = [];
  const units = [];
  let level = 0;
  let day = X.dayNum("2010-01-04");
  const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  let pendingSign = 0;
  for (let w = 0; w < 120; w++) {
    let Fdate = null;
    for (let k = 0; k < 5; k++) {
      const d = iso(day + k);
      if (k === 0 && pendingSign) level += Math.log(1 + 0.02 * pendingSign);
      dates.push(d); lv.push(level);
      Fdate = d;
    }
    const x = gauss(random);
    pendingSign = x > 0 ? 1 : -1;
    units.push({ F: Fdate, x, y: 0 });
    day += 7;
  }
  for (let t = 0; t + 1 < units.length; t++) units[t].Fnext = units[t + 1].F;
  units.pop();
  const target = { dates, lv };
  const delayed = tradeVersion("K9", units, 1, { target, cost: 0 });
  // A same-close version (enter at F_t, exit at F_t+1) for contrast, computed directly here.
  const idx = new Map(dates.map((d, i) => [d, i]));
  const sc = [], bh = [];
  for (const u of units) {
    const r = Math.exp(lv[idx.get(u.Fnext)] - lv[idx.get(u.F)]) - 1;
    sc.push(u.x > 0 ? r : 0); bh.push(r);
  }
  const same = X.sharpeTest(sc, bh, 4);
  let guardRefused = false;
  try { assertDelayed(units[0].F, units[0].F); } catch { guardRefused = true; }
  return { guardRefused, delayedGain: X.r3(delayed.gross.diff), sameCloseGain: X.r3(same.diff), pass: guardRefused && Math.abs(delayed.gross.t) < 2 && same.t > 2 };
}

// ---------- run: synthetic ----------
const synth = runSynth();
const synthPass = Object.values(synth).every((s) => s.pass);
log(`  Synthetic checks ${synthPass ? "all pass" : "DO NOT all pass"}.`);

// ---------- P1 (discover half only) ----------
log("\n=== PLACEBO P1 (discover half only, 1,000 seeds) ===");
const P1 = {};
for (const id of ORDER) {
  const units = discUnits(id);
  let hits = 0;
  for (let i = 0; i < 1000; i++) {
    const random = X.mulberry32(20261202 + i);
    const t = statOf(id, nullUnits(id, units, random)).t;
    if (C[id].kind === "dm" ? t >= 2 : Math.abs(t) >= 2) hits++;
  }
  P1[id] = { rate: hits / 1000, bar: 0.08, decidesNothing: hits / 1000 > 0.08 };
  log(`  ${id}: false-carry rate ${(100 * hits / 1000).toFixed(1)}% (bar 8%)${P1[id].decidesNothing ? " -> decides nothing" : ""}`);
}

// COMOVEMENT_STAGE=pre stops here (a dry run of counts, synthetic checks and P1 only).
if (process.env.COMOVEMENT_STAGE === "pre") process.exit(0);

// ---------- DISCOVER ----------
log("\n=== DISCOVER (earlier half) ===");
const discover = {};
for (const id of ORDER) {
  const c = C[id];
  const s = statOf(id, discUnits(id));
  let carry = false, dir = 0, against = false;
  if (c.kind === "dm") { carry = s.t >= 2; dir = carry ? 1 : 0; }
  else if (Math.abs(s.t) >= 2) { carry = true; dir = Math.sign(s.t); against = c.published !== 0 && dir !== c.published; }
  discover[id] = { est: s.est, se: s.se, t: s.t, n: s.n, df: s.df, effect: c.kind === "dm" ? s.effect : s.partial, carry, direction: dir, carriedAgainstLiterature: against };
  log(`  ${id.padEnd(4)} ${c.label}: estimate ${s.est.toPrecision(4)}, SE ${s.se.toPrecision(3)}, t ${s.t.toFixed(2)}, n ${s.n} -> ${carry ? `CARRIED (${dir > 0 ? "+" : "-"})${against ? " against the literature" : ""}` : "not carried"}`);
}
const carriedIds = ORDER.filter((id) => discover[id].carry);
log(`  Carried: ${carriedIds.length ? carriedIds.join(", ") : "nothing worth carrying"}.`);
const shortlist = {
  registerId: REGISTER_ID,
  stage: "DISCOVER",
  discoverHalves: Object.fromEntries(ORDER.map((id) => [id, { units: C[id].discCount, confirmUnits: C[id].confCount, cut: C[id].cut }])),
  placeboP1: P1,
  candidates: Object.fromEntries(ORDER.map((id) => [id, { label: C[id].label, ...discover[id] }])),
  carried: carriedIds,
};
const shortText = JSON.stringify(shortlist, null, 1) + "\n";
if (existsSync(SHORTLIST)) {
  const old = readFileSync(SHORTLIST, "utf8");
  if (old !== shortText) throw new Error("STOP: an existing short list differs from this run's DISCOVER output. The registered short list may not change; investigate before re-running.");
  log(`  The short list already exists and is identical; it was not rewritten.`);
} else {
  writeFileSync(SHORTLIST, shortText);
}
const SHORT_HASH = X.sha256(readFileSync(SHORTLIST));
log(`  Short list written to data/cache/xasset-comovement-shortlist.json, sha256 ${SHORT_HASH}.`);

// ---------- K6 decides? ----------
// The order rule is about which CONFIRM ran FIRST. This entry's first CONFIRM time is
// kept across re-runs (firstConfirmAt in the results file; the first run wrote only
// generatedAt, which it set seconds after its CONFIRM). A competing results file counts
// only if it was generated before that time; one with no readable time counts (conservative).
let firstConfirmAt = null;
if (existsSync(TARGET)) {
  const prev = readFileSync(TARGET, "utf8");
  const mm = prev.match(/"firstConfirmAt":\s*"([^"]+)"/) || prev.match(/"generatedAt":\s*"([^"]+)"/);
  if (mm) firstConfirmAt = mm[1];
}
firstConfirmAt = firstConfirmAt || new Date().toISOString();
const competitor = [];
const competitorLater = [];
for (const f of readdirSync(`${X.ROOT}src/lib`)) {
  if (!f.endsWith(".ts") || f === "comovement-search-results.ts" || f === "comovement-record-results.ts") continue;
  const txt = readFileSync(`${X.ROOT}src/lib/${f}`, "utf8");
  if (!(txt.includes("2026-12-02-options-implied-swing") || /VXEEM/.test(txt))) continue;
  const g = txt.match(/"generatedAt":\s*"([^"]+)"/);
  if (g && Date.parse(g[1]) > Date.parse(firstConfirmAt)) competitorLater.push({ file: f, generatedAt: g[1] });
  else competitor.push(f);
}
if (competitorLater.length) log(`  Results files scoring VIX/VXEEM emerging-market swing written AFTER this entry's first CONFIRM (${firstConfirmAt}), so they do not take K6's place: ${competitorLater.map((c) => `${c.file} (${c.generatedAt})`).join(", ")}.`);
const k6Decides = competitor.length === 0;
C.K6.deciding = k6Decides;
for (const id of ORDER) if (C[id].deciding === undefined) C[id].deciding = true;
log(`\n  K6 status: ${k6Decides ? "decides (no results file of another entry scoring a VIX- or VXEEM-based emerging-market swing forecast existed before this entry's first CONFIRM)" : `report-only (found ${competitor.join(", ")})`}.`);

// ---------- Holm ----------
function holm(ps) {
  // ps: [{id, p}] ; returns map id -> {bar, cleared}
  const sorted = [...ps].sort((a, b) => a.p - b.p);
  const m = sorted.length;
  const out = {};
  let stop = false;
  sorted.forEach((x, i) => {
    const bar = ALPHA / (m - i);
    const cleared = !stop && x.p <= bar;
    if (!cleared) stop = true;
    out[x.id] = { bar, cleared, bonferroniBar: ALPHA / m, bonferroniCleared: x.p <= ALPHA / m };
  });
  return out;
}

// ---------- P2 (after the short list hash; rates only) ----------
log("\n=== PLACEBO P2 (whole pipeline under no effect, 1,000 seeds; rates only) ===");
let p2Any = 0, p2Usable = 0, p2Carries = 0;
for (let i = 0; i < 1000; i++) {
  const random = X.mulberry32(20261202 + i);
  const carried = [];
  const confStats = {};
  for (const id of ORDER) {
    const c = C[id];
    const sd = statOf(id, nullUnits(id, discUnits(id), random));
    let dir = 0;
    if (c.kind === "dm") dir = sd.t >= 2 ? 1 : 0;
    else if (Math.abs(sd.t) >= 2) dir = Math.sign(sd.t);
    const cu = nullUnits(id, confUnits(id), random);
    if (!dir) continue;
    p2Carries++;
    if (!c.deciding || P1[id].decidesNothing) continue;
    const sc = statOf(id, cu);
    confStats[id] = { p: pOne(sc.t, sc.df, dir), dir, units: cu };
    carried.push({ id, p: confStats[id].p });
  }
  if (!carried.length) continue;
  const h = holm(carried);
  let any = false, usable = false;
  for (const { id } of carried) {
    const n = C[id].confCount;
    if (h[id].cleared && n >= DECIDE_MIN_CONFIRM) {
      any = true;
      if (C[id].kind === "lead") {
        const tv = tradeVersion(id, confStats[id].units, confStats[id].dir, id === "K8" ? { target: F.BTC, cost: 0.005 } : {});
        if (tv.p <= h[id].bar) usable = true;
      }
    }
  }
  if (any) p2Any++;
  if (usable) p2Usable++;
}
const P2 = { seeds: 1000, rateAnyConfirmed: p2Any / 1000, rateAnyUsable: p2Usable / 1000, meanCarriesPerSeed: p2Carries / 1000, bar: 0.05, entryVoid: p2Any / 1000 > 0.05 };
log(`  Seeds confirming any candidate: ${(100 * P2.rateAnyConfirmed).toFixed(1)}% (void above 5%); any usable: ${(100 * P2.rateAnyUsable).toFixed(1)}%; mean carries per seed ${P2.meanCarriesPerSeed.toFixed(2)}.`);

// ---------- CONFIRM ----------
log("\n=== CONFIRM (later half) ===");
const reread = readFileSync(SHORTLIST);
if (X.sha256(reread) !== SHORT_HASH) throw new Error("STOP: the short list's hash does not match; CONFIRM refused.");
const sl = JSON.parse(reread.toString("utf8"));
const confirm = {};
const deciders = [];
for (const id of ORDER) {
  const s = statOf(id, confUnits(id));
  const dir = sl.candidates[id].direction;
  const p = dir ? pOne(s.t, s.df, dir) : null;
  confirm[id] = { est: s.est, se: s.se, t: s.t, n: s.n, df: s.df, effect: C[id].kind === "dm" ? s.effect : s.partial, pOneSided: p };
  if (sl.candidates[id].carry && C[id].deciding && !P1[id].decidesNothing) deciders.push({ id, p });
}
const H = holm(deciders);
const trades = {};
for (const id of ["K8", "K9", "K10"]) {
  const dirTrade = Math.sign(discover[id].est) || 1;
  trades[id] = tradeVersion(id, C[id].halves.conf, dirTrade, id === "K8" ? { target: F.BTC, cost: 0.005 } : {});
}
const verdicts = {};
for (const id of ORDER) {
  const c = C[id];
  const d = sl.candidates[id];
  const h = H[id];
  let v;
  if (!d.carry) v = `not seen on early data (smallest detectable effect at m = 1: ${power[id].m1} ${c.kind === "dm" ? "mean/SD of d" : "partial correlation"})`;
  else if (!c.deciding) v = "carried, report-only (another entry scored a VIX- or VXEEM-based emerging-market swing forecast first)";
  else if (P1[id].decidesNothing) v = "carried, but its placebo marked it 'decides nothing'";
  else if (h.cleared && c.confCount >= DECIDE_MIN_CONFIRM) {
    v = "CONFIRMED";
    if (c.kind === "lead") v = trades[id].p <= h.bar ? "CONFIRMED and USABLE" : "CONFIRMED: a statistical lean that did not pay after costs";
  } else v = "found on early data, not repeated";
  verdicts[id] = v;
  log(`  ${id.padEnd(4)} confirm estimate ${confirm[id].est.toPrecision(4)}, SE ${confirm[id].se.toPrecision(3)}, t ${confirm[id].t.toFixed(2)}, n ${confirm[id].n}${confirm[id].pOneSided != null ? `, one-sided p ${confirm[id].pOneSided.toPrecision(3)}` : ""}${h ? `, Holm bar ${h.bar.toFixed(4)}` : ""} -> ${v}`);
}
const confirmedIds = ORDER.filter((id) => verdicts[id].startsWith("CONFIRMED"));
const pass = confirmedIds.length > 0 && !P2.entryVoid;

// ---------- reference figures (not deciding) ----------
log("\n=== REFERENCE FIGURES (reference, not deciding) ===");
const both = (fn) => ({ discover: fn(Q_FROM, Q_MID - 1), confirm: fn(Q_MID, Q_TO) });
const dmShort = (d) => (d.length >= 3 ? (({ est, se, t, n }) => ({ mean: est, se, t: X.r3(t), n }))(dmStat(d)) : { mean: null, se: null, t: null, n: d.length });
const k1ByPair = pairs.map((p) => {
  const r = both((a, b) => dmShort(k1Terms(p, a, b).map((t) => t.term)));
  return { pair: p.key, discover: r.discover, confirm: r.confirm };
});
// Site input for the registered siteStatement (K1/K2 confirmed): each long-series pair's mean
// quarterly z over every quarter through 2026Q3 (at least 40 common days each). The site
// continues this mean with the funds' own quarters after 2026Q3 and blends it 50/50 with the
// funds' last full quarter. Descriptive input, not a test figure.
const k1PairLongRunZ = pairs.map((p) => {
  const qs = [...p.z.keys()].filter((q) => q <= Q_TO).sort((u, v) => u - v);
  const zs = qs.map((q) => p.z.get(q));
  return { pair: p.key, quarters: qs.length, from: fmtQ(qs[0]), to: fmtQ(qs.at(-1)), meanZ: X.mean(zs), longRunCorr: Math.tanh(X.mean(zs)) };
});
const allPairT = k1ByPair.flatMap((p) => [p.discover.t, p.confirm.t]).filter((t) => t != null);
const luckPairs = { tValues: allPairT.length, aboveAbs2: allPairT.filter((t) => Math.abs(t) >= 2).length, expectedByLuck: X.r2(allPairT.length * 0.0455) };
log(`  K1 by pair: ${luckPairs.aboveAbs2} of ${luckPairs.tValues} pair-half t's have |t| >= 2; about ${luckPairs.expectedByLuck} expected by luck.`);
const noDevEm = pairs.filter((p) => !["DEV", "EM"].includes(p.a) && !["DEV", "EM"].includes(p.b));
const k1NoDevEm = both((a, b) => dmShort(k1Series(noDevEm, a, b).d));
const k1Old = both((a, b) => dmShort(k1Series(pairs, a, b, "oldQuarter").d));
const k1Last = both((a, b) => dmShort(k1Series(pairs, a, b, "lastAlone").d));
const k7Old = { discover: dmShort(k7units.filter((u) => u.q < Q_MID && u.dOld != null).map((u) => u.dOld)), confirm: dmShort(k7units.filter((u) => u.q >= Q_MID && u.dOld != null).map((u) => u.dOld)) };
log(`  K1 without DEV and EM: discover t ${k1NoDevEm.discover.t}, confirm t ${k1NoDevEm.confirm.t}. Old-quarter vs long-run: ${k1Old.discover.t} / ${k1Old.confirm.t}; last quarter alone vs long-run: ${k1Last.discover.t} / ${k1Last.confirm.t}. K7 old quarter vs long-run: ${k7Old.discover.t} / ${k7Old.confirm.t}.`);
const qState = (q) => { const d = lastInQuarter.get(q - 1); return d ? stateOn(d) : null; };
function splitState(qs, d) {
  const s = { stressed: [], calm: [] };
  qs.forEach((q, i) => { const st = qState(q); if (st === 1) s.stressed.push(d[i]); else if (st === 0) s.calm.push(d[i]); });
  return { stressed: dmShort(s.stressed), calm: dmShort(s.calm) };
}
const k1All = k1Series(pairs, Q_FROM, Q_TO);
const k2All = k1Series([k2pair], Q_FROM, Q_TO);
const stateSplit = { K1: splitState(k1All.q, k1All.d), K2: splitState(k2All.q, k2All.d), K7: splitState(k7units.map((u) => u.q), k7units.map((u) => u.d)) };
const eraSplit = (qs, d) => {
  const e = [["before 2000-01", (q) => q < X.quarterIndex("2000Q1")], ["2000-01 to 2021-06", (q) => q >= X.quarterIndex("2000Q1") && q < X.quarterIndex("2021Q3")], ["from 2021-07", (q) => q >= X.quarterIndex("2021Q3")]];
  return e.map(([label, f]) => ({ era: label, ...dmShort(d.filter((_, i) => f(qs[i]))) }));
};
const k2Eras = eraSplit(k2All.q, k2All.d);
const regShort = (units, lag) => {
  if (units.length < 12) return { est: null, se: null, t: null, n: units.length };
  try {
    const s = regStat(units, lag);
    return { est: s.est, se: s.se, t: X.r3(s.t), n: s.n };
  } catch {
    return { est: null, se: null, t: null, n: units.length };
  }
};
const monthEras = (units) => [["before 2000-01", (m) => m < X.monthIndex("2000-01")], ["2000-01 to 2021-06", (m) => m >= X.monthIndex("2000-01") && m < X.monthIndex("2021-07")], ["from 2021-07", (m) => m >= X.monthIndex("2021-07")]].map(([era, f]) => ({ era, ...regShort(units.filter((u) => f(u.m)), 6) }));
const k4Eras = monthEras(k4.units);
const signSplit = (units) => ({ zPositive: regShort(units.filter((u) => u.ctl[0] > 0), 6), zNegative: regShort(units.filter((u) => u.ctl[0] < 0), 6) });
const k4Sign = signSplit(k4.units);
const k5Sign = signSplit(k5.units);
const k3All = regStat(k3.units, 6).all;
const k3Level = { vixLevelCoef: k3All.beta[2], se: k3All.se[2], t: X.r3(k3All.t[2]), n: k3All.n };
function biasCheck(units) {
  // predictor AR(1) and the correlation of its surprises with the regression residuals
  const pr = units.map((u) => u.pred);
  const ar = X.olsHac(pr.slice(1), [pr.slice(0, -1)], 0);
  const innov = ar.resid;
  const res = regStat(units, 6).all.resid.slice(1);
  return { ar1: ar.beta[1], innovationResidualCorr: X.pearson(innov, res), n: innov.length };
}
const k4Bias = biasCheck(k4.units);
const k6Bias = biasCheck(k6.units);
const k5Gld = k45Build(F.GOLD, null, X.monthIndex("2004-12"));
const k5GldRef = { ...regShort(k5Gld.units, 6), from: "2004-12" };
const k6Eem = { ...regShort(k6Build(F.EM, false, X.monthIndex("2003-04")).units, 6), from: "2003" };
const k6Corr = regShort(k6Build(L.EM, true).units, 6);
log(`  K3 VIX-level coefficient t ${k3Level.t}. K4 AR(1) ${k4Bias.ar1.toFixed(3)}, surprise-residual corr ${k4Bias.innovationResidualCorr.toFixed(3)}; K6 AR(1) ${k6Bias.ar1.toFixed(3)}, corr ${k6Bias.innovationResidualCorr.toFixed(3)}.`);
log(`  K5 with GLD from 2004-12: t ${k5GldRef.t} (n ${k5GldRef.n}). K6 with EEM from 2003: t ${k6Eem.t}; VEIEX carry-over-corrected swing: t ${k6Corr.t}.`);
for (const id of ["K8", "K9", "K10"]) log(`  ${id} trade version (confirm half): Sharpe gain net ${trades[id].net.diff.toFixed(3)} (t ${trades[id].net.t.toFixed(2)}), gross ${trades[id].gross.diff.toFixed(3)}; ${trades[id].switchesPerYear.toFixed(1)} switches a year; ${(100 * trades[id].timeInCash).toFixed(0)}% of weeks in cash.`);
const programmeLuck = (() => {
  const others = ["2026-12-02-swing-size-forecast", "2026-12-02-range-calibration", "2026-12-02-options-implied-swing", "2026-12-02-portfolio-comovement", "2026-12-02-xasset-swing-within", "2026-12-02-xasset-flip-recal"];
  const found = [];
  for (const f of readdirSync(`${X.ROOT}src/lib`)) {
    if (!f.endsWith(".ts")) continue;
    const txt = readFileSync(`${X.ROOT}src/lib/${f}`, "utf8").slice(0, 4000);
    for (const id of others) if (txt.includes(id)) found.push({ id, file: f });
  }
  return {
    thisEntry: "about 0.39 carries and at most about 0.05 family-wise false confirmations expected by luck; P2 measured " + (100 * P2.rateAnyConfirmed).toFixed(1) + "% of null seeds confirming anything",
    referenceTValues: `${luckPairs.tValues} K1 pair-half t's (about ${luckPairs.expectedByLuck} above |2| by luck) plus about 40 other reference t's`,
    concurrentEntries: others,
    concurrentResultsFound: found,
    note: found.length ? "The concurrent magnitude entries listed as found have results files; their own luck counts are in those files." : "No results file of the concurrent magnitude entries (ranges, idx, portfolio) existed when this ran, so their luck counts could not be added here; each family's expected false passes add.",
  };
})();

// ---------- results file ----------
const num = (x) => (x == null || !Number.isFinite(x) ? null : Number(x.toPrecision(6)));
const candOut = ORDER.map((id) => {
  const c = C[id];
  const dsc = discover[id], cf = confirm[id];
  const h = H[id];
  return {
    id, label: c.label, unit: c.kind === "dm" ? "quarter" : c.unit, oneSided: c.kind === "dm", publishedDirection: c.published,
    deciding: c.deciding, cut: String(c.cut), expectedCut: String(c.expectedCut),
    discover: { estimate: num(dsc.est), se: num(dsc.se), t: num(dsc.t), n: dsc.n, effect: num(dsc.effect), carried: dsc.carry, direction: dsc.direction, carriedAgainstLiterature: dsc.carriedAgainstLiterature },
    confirm: { estimate: num(cf.est), se: num(cf.se), t: num(cf.t), n: cf.n, effect: num(cf.effect), pOneSided: num(cf.pOneSided) },
    holmBar: h ? num(h.bar) : null, holmCleared: h ? h.cleared : null, bonferroniBar: h ? num(h.bonferroniBar) : null, bonferroniCleared: h ? h.bonferroniCleared : null,
    smallestDetectable: power[id], smallestDetectableUnits: c.kind === "dm" ? "mean over SD of d" : "partial correlation",
    placeboP1: { rate: P1[id].rate, decidesNothing: P1[id].decidesNothing },
    trade: c.kind === "lead" ? { n: trades[id].n, netSharpeGain: num(trades[id].net.diff), netSe: num(trades[id].net.se), netT: num(trades[id].net.t), grossSharpeGain: num(trades[id].gross.diff), grossT: num(trades[id].gross.t), pOneSided: num(trades[id].p), switchesPerYear: num(trades[id].switchesPerYear), timeInCash: num(trades[id].timeInCash) } : null,
    verdict: verdicts[id],
  };
});
const fix = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === "number" ? num(v) : v)));
const out = fix({
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  pass,
  passMeaning: "true when at least one candidate is CONFIRMED (Holm, one-sided family alpha 0.05, at least 60 confirm units, placebo not 'decides nothing') and placebo P2 did not void the entry",
  headline: pass ? `Confirmed: ${confirmedIds.join(", ")}` : P2.entryVoid ? "Entry void: the whole-pipeline placebo confirmed something in more than 5% of null runs" : carriedIds.length ? "Nothing carried was confirmed" : "nothing worth carrying",
  inputHashes: data.hashes,
  shortlist: { file: "data/cache/xasset-comovement-shortlist.json", sha256: SHORT_HASH, carried: carriedIds },
  firstConfirmAt,
  k6Status: { decides: k6Decides, competingResultsFound: competitor, competingResultsWrittenLater: competitorLater },
  synthetic: Object.entries(synth).map(([check, v]) => ({ check, pass: v.pass, detail: JSON.stringify(v) })),
  syntheticAllPass: synthPass,
  placeboP2: P2,
  candidates: candOut,
  siteInputs: {
    note: "For the registered site statement when K1 or K2 is CONFIRMED: estimate for this quarter = tanh(0.5 x z of the funds' last full quarter + 0.5 x the pair's mean quarterly z on the long series, continued by the funds after the long file ends). Only the 55 pairs among USL, USS, DEV, EM, LTSY, ITSY, RE, GOLD, COM, OIL, USD were tested; no estimate for BTC, TECH or VIX pairs. No range and no 'how often it held'.",
    testedLabel: "tested on long index series 2007Q3-2026Q3: closer to the realised figure than the long-run figure alone",
    k1PairLongRunZ,
  },
  reference: {
    label: "reference, not deciding",
    k1ByPair, k1ByPairLuck: luckPairs,
    k1PairsPerQuarter: { discoverMin: Math.min(...k1Disc.pairsPerQuarter), discoverMax: Math.max(...k1Disc.pairsPerQuarter), confirmMin: Math.min(...k1Series(pairs, Q_MID, Q_TO).pairsPerQuarter), confirmMax: Math.max(...k1Series(pairs, Q_MID, Q_TO).pairsPerQuarter) },
    k1WithoutDevEm: k1NoDevEm, k1OldQuarterVsLongRun: k1Old, k1LastQuarterAloneVsLongRun: k1Last, k7OldQuarterVsLongRun: k7Old,
    stressedVsCalmQuarters: stateSplit,
    k2Eras, k4Eras, k4BySignOfZ: k4Sign, k5BySignOfZ: k5Sign, k3VixLevel: k3Level,
    k4PredictorBias: k4Bias, k6PredictorBias: k6Bias, k5WithGld: k5GldRef, k6WithEem: k6Eem, k6VeiexCarryOverCorrected: k6Corr,
  },
  counts: {
    vustxDistributions: L.LTSY.bondInfo.distributions, vustxDistributionsAtLeast1pct: L.LTSY.bondInfo.atLeast1pct,
    vfitxDistributions: L.ITSY.bondInfo.distributions, vfitxDistributionsAtLeast1pct: L.ITSY.bondInfo.atLeast1pct,
    k5StaleMonths: k5.staleMonths, industryMissingDays: k3.missing, weeklySkipped: { K8: k8.skipped, K9: k9.skipped, K10: k10.skipped },
    stressFirstClassified: firstClass,
  },
  programmeLuck,
  disclosures: [
    "K1, K2, K4 and K5 replicate published findings, and the stock-bond sign history (the 2022 flip) was already written into src/lib/price-drivers.ts, so K2 and K4's later half was not unknown to the designer. A confirmation is a replication, not a discovery.",
    "K9 and K10 are cousins of the 195 macro pairings (different target, horizon and signal). K8-K10 decide on fund-layer series (QQQ, EEM, USO, UUP) read before for other questions; USO changed its holdings in April 2020.",
    "Spent status: the French US series and the 30 industries were read for direction and swing; French DEV for swing; GC=F, CL=F, BTC, QQQ, USO, EEM and GLD for swing or timing; the nine funds' 2007-2026 covariance for a portfolio-swing forecast; VIX for direction states. None was used for correlation or lead-lag before.",
    "The circular-shift placebo keeps a predictor's persistence but breaks the link between its surprises and the outcome's, so it cannot detect small-sample bias from persistent predictors; see k4PredictorBias and k6PredictorBias.",
    "Published weekly cross-asset leans (0.02-0.08) are far below K8-K10's smallest detectable effects: a fail reads 'no lean larger than X', never 'zero'.",
  ],
});
const typeName = "ComovementSearchResults";
const ts = `// Generated by \`node scripts/backtest-comovement-search.mjs\`. Do not edit by hand.
// Register id ${REGISTER_ID}.
export type ${typeName} = ${X.tsType([out])};

export const comovementSearch: ${typeName} = ${JSON.stringify(out, null, 1)};
`;
writeFileSync(TARGET, ts);
log(`\nWrote src/lib/comovement-search-results.ts (${(Buffer.byteLength(ts) / 1024).toFixed(1)} KB). pass = ${pass}. ${out.headline}.`);
