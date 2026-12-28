// buys10 (accurate BUY ratings, round 10): are the figures the quality and value test will read right, and what will the
// loaded history cover? GitHub Actions only (.github/workflows/buys10-run.yml); store reads only, no market-data or SEC
// host. Reads NO return: no price after a decision date enters any figure here.
//
//   ... scripts/buys10.mjs inputs <out>   checks on every loaded company, and the study's own coverage among them
//   LEARN_SMOKE=1 ... scripts/buys10.mjs proof <out>   the registered run on made-up companies: finds a planted gain, rejects
//                                         chance, refuses a partial history, and is blind to a gain before the filed day
//   ... scripts/buys10.mjs lean <out>     how the stricter BUY's names of one session lean (LEAN_DAY, else the newest):
//                                         sector, size, the past year's return, day-to-day swing; nothing after that close
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as X from "./learn-wl-challenger.mjs";
import * as B from "../src/lib/learn/buys2.ts";
import * as I from "../src/lib/buys10/inputs.ts";
import { HISTORY_KEYS } from "../src/lib/filings/history.ts";
import { universe as listed } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { factsOf, indicatorRule, strongBuy } from "../src/lib/signals/asset-signal.ts";
import { F as F5 } from "../src/lib/learn/learn5.ts";
import { S1, marketUp, nearHigh } from "../src/lib/buys1/strict.ts";
import { medDv } from "../src/lib/ratings6/study.ts";
import * as W from "../src/lib/learn/wl-model.ts";
import { isSession } from "../src/lib/nyse-calendar.ts";
import { load, qualityOn, scores, universe } from "./buys2.mjs";

const PARTS = process.env.LEARN_PARTS ?? "buys10-parts";
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const q = (xs, p) => { const a = [...xs].sort((x, y) => x - y); return a.length ? r4(a[Math.floor(p * (a.length - 1))]) : null; };
const quart = (xs) => ({ n: xs.length, p10: q(xs, 0.1), median: q(xs, 0.5), p90: q(xs, 0.9) });
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const at = (k) => HISTORY_KEYS.indexOf(k);

function historyLines() {
  const out = [];
  for (const f of readdirSync(PARTS).filter((x) => /^fh-\d+\.jsonl\.gz$/.test(x)).sort())
    for (const line of gunzipSync(readFileSync(`${PARTS}/${f}`)).toString("utf8").split("\n")) if (line) out.push(JSON.parse(line));
  return out;
}

function inputs(outDir) {
  const H = historyLines();
  const D = load(), U = universe(D);
  const LIST = new Map();
  for (const m of [...cheapUniverse.markets, ...listed.markets]) LIST.set(X.norm(m.s), m);
  const res = { generatedAt: new Date().toISOString(), returnsRead: false, companiesLoaded: H.length, noSymbol: H.filter((c) => !c.symbol).length, companyDays: H.reduce((a, c) => a + c.rows.length, 0), dry: JSON.parse(readFileSync(`${PARTS}/fh-dry.json`, "utf8")) };
  // 1. every row on its own
  let F = { ...I.NO_FLAGS };
  const worst = {};
  for (const c of H) {
    const f = I.rowFlags(c.rows, D.splits.get(X.norm(c.symbol ?? "")) ?? []);
    F = I.addFlags(F, f);
    for (const k of ["endAfterFiled", "oldPeriod", "oldShares", "unitJump", "shareJump", "splitInShareChange", "salesTooSmall", "noShares"]) if (f[k]) (worst[k] ??= []).push([c.symbol, f[k]]);
  }
  res.rows = F;
  res.companiesWith = Object.fromEntries(Object.entries(worst).map(([k, a]) => [k, { companies: a.length, most: a.sort((x, y) => y[1] - x[1]).slice(0, 12) }]));
  res.lag = quart(H.flatMap((c) => c.rows.map((r) => I.daysBetween(r[1], r[0]))));
  // 2. which inputs are there: by where the period ends in its month, and by sector
  const share = (rows) => ({ rows: rows.length, ...Object.fromEntries(HISTORY_KEYS.map((k, i) => [k, r4(rows.filter((r) => r[3][i] != null).length / Math.max(1, rows.length))])) });
  const from13 = H.flatMap((c) => c.rows.filter((r) => r[0] >= "2013-07-01"));
  res.byMonthEnd = { endsInFirst25Days: share(from13.filter((r) => I.earlyMonthEnd(r[1]))), endsLater: share(from13.filter((r) => !I.earlyMonthEnd(r[1]))) };
  const bySec = new Map();
  for (const c of H) { const s = LIST.get(X.norm(c.symbol ?? "")), k = s ? (/real estate investment/i.test(s.ind) ? "REIT" : s.sec || "none") : "not on the lists"; bySec.set(k, [...(bySec.get(k) ?? []), ...c.rows.filter((r) => r[0] >= "2013-07-01")]); }
  res.bySector = Object.fromEntries([...bySec].sort((a, b) => b[1].length - a[1].length).map(([k, r]) => [k, share(r)]));
  const small = (rows) => { const x = rows.filter((r) => r[3][at("ttm_rev")] != null); return { rows: x.length, salesTooSmall: r4(x.filter((r) => I.salesTooSmall(r[3][at("ttm_rev")], r[3][at("ttm_cfo")], r[3][at("ttm_ni")])).length / Math.max(1, x.length)) }; };
  res.salesTooSmall = { bySector: Object.fromEntries([...bySec].map(([k, r]) => [k, small(r)])), byYear: Object.fromEntries(Array.from({ length: 18 }, (_, i) => String(2009 + i)).map((y) => [y, small(H.flatMap((c) => c.rows.filter((r) => r[0].startsWith(y))))])) };
  // 3. against the site's earlier read of the same filings (2018 on), and against the SEC's separate quarterly data sets
  const fl = new Map();
  for (const r of D.stores.fl) if (r.cik && r.filed && r.f && r.kind === "periodic") fl.set(`${Number(r.cik)}|${r.filed}`, r);
  const same = {};
  for (const c of H) for (const r of c.rows) {
    const o = fl.get(`${Number(c.cik)}|${r[0]}`);
    if (!o) continue;
    for (const k of ["share_chg_12m", "accruals", "gross_prof", "asset_growth", "fscore"]) {
      const a = r[3][at(k)], b = o.f[k], s = (same[k] ??= { both: 0, equal: 0, onlyHistory: 0, onlyEarlier: 0 });
      if (a != null && typeof b === "number") { s.both++; if (Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(b))) s.equal++; } else if (a != null) s.onlyHistory++; else if (typeof b === "number") s.onlyEarlier++;
    }
  }
  res.againstEarlierRead = same;
  const acc = { filings: 0, sameDay: 0, nextFewDays: 0, earlier: 0, none: 0 }, growth = [];
  for (const c of H) {
    const g = D.rev.get(String(Number(c.cik)));
    if (!g || !c.rows.length) continue;
    const days = c.rows.map((r) => r[0]), first = days[0];
    for (const x of g.rows) {
      const d = x.t.slice(0, 10);
      if (d < first || d > days.at(-1)) continue;
      acc.filings++;
      if (days.includes(d)) acc.sameDay++;
      else if (days.some((y) => y > d && I.daysBetween(d, y) <= 4)) acc.nextFewDays++;
      else if (days.some((y) => y < d && I.daysBetween(y, d) <= 2)) acc.earlier++;
      else acc.none++;
    }
    const okRows = g.rows.filter((x) => x.cls === "ok" && x.grow != null);
    for (let i = 3; i < okRows.length; i++) {
      const w = okRows.slice(i - 3, i + 1), d = w[3].t.slice(0, 10);
      if (I.daysBetween(w[0].t.slice(0, 10), d) > 300) continue;
      const j = c.rows.findIndex((r) => r[0] >= d && I.daysBetween(d, r[0]) <= 4);
      if (j < 0) continue;
      const old = c.rows.findLast((r) => Math.abs(I.daysBetween(r[1], c.rows[j][1]) - 365) <= 12);
      const a = c.rows[j][3][at("ttm_rev")], b = old?.[3][at("ttm_rev")];
      if (a > 0 && b > 0) growth.push(a / b - 1 - w.reduce((s, x) => s + x.grow, 0) / 4);
    }
  }
  res.againstQuarterlySets = { filedDay: acc, yearGrowth: { n: growth.length, within2pts: r4(growth.filter((x) => Math.abs(x) <= 0.02).length / growth.length), within5pts: r4(growth.filter((x) => Math.abs(x) <= 0.05).length / growth.length), median: q(growth, 0.5) } };
  // 4. company value as the study works it out on its newest date, against the listing's own value (2026-11-29)
  const last = U.dates.at(-1), lastOf = new Map(last.names.map((n) => [n.id, n])), ratio = [], off = [];
  const newest = (id) => D.figs.get(id)?.at(-1);
  for (const [id, m] of LIST) {
    const f = newest(id)?.[1], s = lastOf.get(id);
    if (!f?.shares_out || !f.shares_at || !s || !(m.cap > 0)) continue;
    const k = (D.splits.get(id) ?? []).reduce((a, [d, x]) => (d > f.shares_at ? a * x : a), 1);
    const x = (s.s.c[s.t] * f.shares_out * k) / (m.cap * 1e6);
    ratio.push(x); if (x < 0.67 || x > 1.5) off.push([id, r4(x), f.shares_at]);
  }
  res.companyValue = { compared: ratio.length, ...quart(ratio), within20pct: r4(ratio.filter((x) => x > 0.8 && x < 1.25).length / ratio.length), farOff: off.length, farOffNames: off.sort((a, b) => Math.abs(Math.log(b[1])) - Math.abs(Math.log(a[1]))).slice(0, 60) };
  // 5. the study's own coverage, over every tradable company and among the loaded ones alone
  const have = new Set(H.map((c) => X.norm(c.symbol ?? ""))), years = new Map();
  for (const d of U.dates) {
    const s = scores(D, d), y = d.day.slice(0, 4), c = years.get(y) ?? { n: 0, loaded: 0, quality: 0, value: 0, qFew: 0, oldCap: 0, splitChg: 0, chg: 0 };
    d.names.forEach((n, i) => {
      c.n++;
      if (!have.has(n.id)) return;
      c.loaded++; if (s.quality[i] != null) c.quality++; if (s.value[i] != null) c.value++;
      const rows = D.figs.get(n.id) ?? [];
      let k = rows.length - 1; while (k >= 0 && rows[k][0] > d.m) k--;
      const f = rows[k]?.[1];
      if (f?.shares_at && s.value[i] != null && I.daysBetween(f.shares_at, d.day) > 400) c.oldCap++;
      if (f?.shares_at && f.share_chg_12m != null) { c.chg++; if (Math.abs(I.splitFreeShareChange(f.share_chg_12m, f.shares_at, D.splits.get(n.id) ?? []) - f.share_chg_12m) > 0.05) c.splitChg++; }
    });
    years.set(y, c);
  }
  const cov = [...years].map(([year, c]) => ({ year, tradable: c.n, loaded: r4(c.loaded / c.n), quality: r4(c.quality / c.n), value: r4(c.value / c.n), qualityOfLoaded: r4(c.quality / c.loaded), valueOfLoaded: r4(c.value / c.loaded), oldShareCount: r4(c.oldCap / Math.max(1, c.value)), splitInShareChange: r4(c.splitChg / Math.max(1, c.chg)) }));
  res.coverage = cov;
  res.registeredTriggerNow = B.qualityTrigger(cov.map((x) => ({ year: x.year, quality: x.quality ?? 0, value: x.value ?? 0 })));
  // 6. thirty of the largest loaded companies, newest figures and the ones a year before, for a check by hand
  const big = H.filter((c) => c.symbol && LIST.get(X.norm(c.symbol))?.cap).sort((a, b) => LIST.get(X.norm(b.symbol)).cap - LIST.get(X.norm(a.symbol)).cap).slice(0, 40);
  const pack = (r) => r && { filed: r[0], end: r[1], sharesAt: r[2], ...Object.fromEntries(["shares_out", "ttm_rev", "ttm_ni", "ttm_cfo", "equity", "fscore", "share_chg_12m"].map((k) => [k, r[3][at(k)]])) };
  res.thirty = big.map((c) => ({ symbol: c.symbol, listCapM: LIST.get(X.norm(c.symbol)).cap, newest: pack(c.rows.at(-1)), yearEnd2019: pack(c.rows.filter((r) => r[0] <= "2020-04-15").at(-1)), first: c.rows[0]?.[0] }));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/buys10-inputs.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res));
}

/**
 * The cached SPY file ends 2026-12-01; the site's own closes go further. The market's later sessions are taken from the
 * site's series of SPY, or of another fund on the same index, joined at the last shared close. Returns the fund used.
 */
function longerMarket({ panel, stores }) {
  const { master, spy } = panel, end = master.at(-1);
  for (const name of ["SPY", "VOO", "IVV", "SPLG", "SPYM"]) {
    const s = panel.series.find((x) => X.norm(x.id) === name) ?? (() => { const x = stores.c5.find((y) => y.s === name && y.d?.length); return x && { d: x.d.map(X.dayOfNo), c: x.c }; })();
    const j = s?.d.indexOf(end) ?? -1;
    if (j < 0 || j === s.d.length - 1) continue;
    const k = spy.c.at(-1) / s.c[j], more = s.d.slice(j + 1);
    panel.master = [...master, ...more];
    panel.spy = { ...spy, d: panel.master, c: Float64Array.from([...spy.c, ...Array.from(s.c.slice(j + 1), (x) => x * k)]) };
    const at0 = new Map(panel.master.map((d, i) => [d, i]));
    for (const x of panel.series) { x.mi = Int32Array.from(x.d, (d) => at0.get(d) ?? -1); x.at = new Int32Array(panel.master.length).fill(-1); x.mi.forEach((q0, i) => { if (q0 >= 0) x.at[q0] = i; }); }
    return name;
  }
  return "none: the cached SPY file's last session is used";
}

/** The stricter BUY (src/lib/buys1/strict.ts) worked out again from the learn export's closes for one session, and what kind of stocks it holds beside every stock that is as easy to trade. */
function lean(outDir) {
  const D = load(), fund = longerMarket(D);
  const days = (process.env.LEAN_DAY ?? D.panel.master.at(-1)).split(",").map((d) => leanOn(D, fund, d));
  // the usual list: every asked session's shares, averaged (one session, one vote)
  const usual = (key) => { const xs = days.map((d) => d[key]).filter((x) => x.n >= 5), secs = [...new Set(xs.flatMap((x) => Object.keys(x.sectors)))]; const avg = (f) => r4(mean(xs.map(f))); return { sessions: xs.length, names: avg((x) => x.n), sectors: Object.fromEntries(secs.map((k) => [k, avg((x) => (x.sectors[k] ?? 0) / x.n)]).sort((a, b) => b[1] - a[1])), size: Object.fromEntries(["over200B", "10Bto200B", "2Bto10B", "under2B", "unknown"].map((k) => [k, avg((x) => x.size[k])])), medianYear: avg((x) => x.year.median), upOver50pct: avg((x) => x.upOver50pct), upOver100pct: avg((x) => x.upOver100pct), downOnYear: avg((x) => x.downOnYear), medianSwing: avg((x) => x.swing.median) }; };
  const res = { generatedAt: new Date().toISOString(), marketFrom: fund, capsAsOf: listed.builtAt, usual: { strict: usual("strict"), everyBuyAsEasyToTrade: usual("everyBuyAsEasyToTrade"), asEasyToTrade: usual("asEasyToTrade") }, days };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/buys10-lean.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res));
}
function leanOn({ panel, cikOf }, fund, asked) {
  const { master, spy } = panel;
  const m = master.findLastIndex((d) => d <= asked), day = master[m];
  const LIST = new Map();
  for (const x of [...cheapUniverse.markets, ...listed.markets]) LIST.set(X.norm(x.s), x);
  const bench = master.slice(0, m + 1).map((d, i) => ({ day: d, close: spy.c[i] })).slice(-F5.barsForRule);
  const up = marketUp(Array.from(spy.c.slice(0, m + 1)));
  const easy = [];
  const why = { notCompany: 0, noClose: 0, shortHistory: 0, cheap: 0, thin: 0 };
  for (const s of panel.series) {
    const id = X.norm(s.id), l = LIST.get(id);
    if (!cikOf.has(id) && !l) { why.notCompany++; continue; }
    const t = s.at[m];
    if (!(t >= 0)) { why.noClose++; continue; }
    if (t < S1.bars) { why.shortHistory++; continue; }
    if (s.c[t] < S1.close) { why.cheap++; continue; }
    if (!(medDv(s.c, s.v, t) >= S1.dv)) { why.thin++; continue; }
    const bars = [];
    for (let j = Math.max(0, t - F5.barsForRule + 1); j <= t; j++) bars.push({ day: s.d[j], close: s.c[j], volume: s.v[j] });
    const f = factsOf(bars, "equity", bench), r = f ? indicatorRule(f, bars.length) : null;
    if (!r) continue;
    const buy = r.reading === "buy", strong = buy && strongBuy(f), high = nearHigh(Array.from(s.c.slice(0, t + 1))) === true;
    const x = []; for (let j = t - 62; j <= t; j++) x.push(Math.log(s.c[j] / s.c[j - 1]));
    const mu = x.reduce((p, q0) => p + q0, 0) / x.length;
    easy.push({ id, sec: l ? (/real estate investment/i.test(l.ind) ? "Real estate trusts" : l.sec || "not given") : "not on the site's lists", ind: l?.ind ?? null, cap: l?.cap ?? null, year: s.c[t] / s.c[t - 252] - 1, half: s.c[t] / s.c[t - 126] - 1, vol: Math.sqrt(x.reduce((p, q0) => p + (q0 - mu) ** 2, 0) / 62) * Math.sqrt(252), buy, strong, high });
  }
  const groupsOf = (xs, key) => Object.fromEntries([...xs.reduce((p, x) => p.set(x[key], (p.get(x[key]) ?? 0) + 1), new Map())].sort((p, q0) => q0[1] - p[1]).map(([k, n]) => [k, n]));
  const read = (xs) => {
    const caps = xs.filter((x) => x.cap).map((x) => x.cap), part = (is) => r4(xs.filter(is).length / Math.max(1, xs.length));
    return { n: xs.length, sectors: groupsOf(xs, "sec"), capM: quart(caps), size: { over200B: part((x) => x.cap >= 2e5), "10Bto200B": part((x) => x.cap >= 1e4 && x.cap < 2e5), "2Bto10B": part((x) => x.cap >= 2e3 && x.cap < 1e4), under2B: part((x) => x.cap && x.cap < 2e3), unknown: part((x) => !x.cap) }, year: quart(xs.map((x) => x.year)), upOver50pct: part((x) => x.year > 0.5), upOver100pct: part((x) => x.year > 1), downOnYear: part((x) => x.year < 0), half: quart(xs.map((x) => x.half)), swing: quart(xs.map((x) => x.vol)) };
  };
  const strict = up ? easy.filter((x) => x.strong && x.high) : [];
  const top = (xs) => Object.entries(groupsOf(xs, "ind")).slice(0, 12);
  return { asked, day, spyAbove200: up, leftOut: why, strict: { ...read(strict), industries: top(strict) }, everyBuyAsEasyToTrade: read(easy.filter((x) => x.buy)), asEasyToTrade: read(easy), spyYear: r4(spy.c[m] / spy.c[m - 252] - 1) };
}

// ------------------------------------------------------------------ proof on made-up companies
/**
 * Made-up companies with known answers, in the shape scripts/buys2.mjs load() hands on. `plant`:
 *   "gain"   the top fifth on true quality earns `perYear` more a year than the rest from the day its figures are filed
 *   "none"   figures say nothing about prices
 *   "early"  the gain comes only between the period's end and the filed day: a run that used figures before they were filed
 *            would find it, a right one must not
 */
export function madeUp(plant, seed, { companies = 300, perYear = 0.3, withFigures = 1 } = {}) {
  const R = W.rng(seed), norm = () => Math.sqrt(-2 * Math.log(R() + 1e-300)) * Math.cos(2 * Math.PI * R());
  const master = [];
  for (let t = Date.parse("2011-06-01"); t <= Date.parse("2026-12-24"); t += 86_400_000) { const d = new Date(t).toISOString().slice(0, 10); if (isSession(d)) master.push(d); }
  const n = master.length, mkt = Float64Array.from({ length: n }, () => 0.0004 + 0.01 * norm()), spyC = new Float64Array(n);
  let p = 0; for (let i = 0; i < n; i++) { p += mkt[i]; spyC[i] = 200 * Math.exp(p); }
  // quarters: [end, filed] as session indexes; every company files 25 sessions after its period's end
  const ends = []; for (let i = 20; i + 25 < n; i += 63) ends.push(i);
  const z = Array.from({ length: companies }, () => new Float64Array(ends.length));
  for (const a of z) a.forEach((_, k) => (a[k] = plant === "early" || !k ? norm() : 0.95 * a[k - 1] + Math.sqrt(1 - 0.95 ** 2) * norm()));
  const top = ends.map((_, k) => { const s = z.map((a) => a[k]).sort((x, y) => y - x)[Math.floor(companies / 5)]; return z.map((a) => a[k] > s); });
  const series = [], figs = new Map(), at0 = Int32Array.from({ length: n }, (_, i) => i);
  for (let c = 0; c < companies; c++) {
    const id = `MADE${c}`, x = new Float64Array(n);
    let q0 = Math.log(60), k = -1, e = -1;
    for (let i = 0; i < n; i++) {
      while (k + 1 < ends.length && ends[k + 1] + 25 <= i) k++;
      while (e + 1 < ends.length && ends[e + 1] <= i) e++;
      const on = plant === "gain" ? k >= 0 && top[k][c] : plant === "early" ? e >= 0 && i < ends[e] + 25 && top[e][c] : false;
      q0 += mkt[i] + 0.016 * norm() - 0.016 ** 2 / 2 + (on ? perYear / 252 : 0);
      x[i] = Math.exp(q0);
    }
    series.push({ id, d: master, c: x, v: new Float64Array(n).fill(2e7), at: at0, mi: at0 });
    if (c >= companies * withFigures) continue;
    figs.set(id, ends.map((m, j) => {
      const g = () => z[c][j] + 0.5 * norm(), cap = x[m] * 1e8;
      return [m + 26, { gross_prof: g(), accruals: -g(), asset_growth: -g(), share_chg_12m: -g(), fscore: g(), shares_out: 1e8, shares_at: master[m], ttm_ni: cap * 0.05 * Math.exp(0.3 * norm()), ttm_cfo: cap * 0.07 * Math.exp(0.3 * norm()), ttm_rev: cap * Math.exp(0.5 * norm()), equity: cap * 0.4 * Math.exp(0.4 * norm()) }, master[m + 25] ?? master.at(-1)];
    }));
  }
  return { S: { rep: { exportVersions: null } }, panel: { series, master, spy: { c: spyC } }, stores: {}, cikOf: new Map(series.map((s, i) => [s.id, String(i + 1)])), splits: new Map(), rev: new Map(), revRows: 0, figs, figCompanies: figs.size, figSource: "filing_history", spyRaw: null };
}

async function proof(outDir) {
  if (process.env.LEARN_SMOKE !== "1") throw new Error("the proof runs on made-up data only: set LEARN_SMOKE=1");
  const full = (D) => ({ requestsLeft: 0, companiesHeld: D.figCompanies, companiesWithNone: 0, bytes: 1, capBytes: 2 });
  const runs = [];
  const go = async (name, D, dry) => {
    const dir = `${outDir}/proof-${name}`;
    const stopped = await qualityOn(D, dir, dry, { described: name === "gain" }), r = existsSync(`${dir}/quality.json`) ? JSON.parse(readFileSync(`${dir}/quality.json`, "utf8")) : null;
    runs.push({ name, stopped, verdict: r?.verdict ?? null, cells: r?.cells.map((c) => ({ arm: c.arm, h: c.h, verdict: c.verdict, d: c.confirmation.d.mean, tD: c.confirmation.d.t, g: c.confirmation.g.mean, tG: c.confirmation.g.t, blocks: c.confirmation.d.blocks })) ?? null });
  };
  let D = madeUp("gain", 1);
  await go("gain", D, full(D));
  // the same planted gain, read before the history is all in: the registered trigger alone would let it score
  D = madeUp("gain", 1, { withFigures: 0.6 });
  await go("partial", D, { ...full(D), requestsLeft: 120 });
  await go("cut-short", { ...D, figCompanies: 100 }, full(D));
  D = madeUp("early", 2);
  await go("early", D, full(D));
  for (let k = 0; k < Number(process.env.PROOF_NULLS ?? 20); k++) { D = madeUp("none", 100 + k); await go(`none-${k}`, D, full(D)); }
  const cell = (r, arm, h) => r.cells.find((c) => c.arm === arm && c.h === h), nulls = runs.filter((r) => r.name.startsWith("none")), of = (name) => runs.find((r) => r.name === name);
  const res = {
    generatedAt: new Date().toISOString(), madeUp: true,
    planted: of("gain").cells, partial: of("partial").stopped, cutShort: of("cut-short").stopped, early: of("early").cells,
    nulls: { runs: nulls.length, cells: nulls.length * 9, passed: nulls.reduce((a, r) => a + r.cells.filter((c) => c.verdict === "passed").length, 0) },
    holds: {
      findsPlantedGain: [60, 120].every((h) => cell(of("gain"), "quality", h).verdict === "passed"),
      valueArmStaysOut: of("gain").cells.filter((c) => c.arm === "value").every((c) => c.verdict !== "passed"),
      partialRefused: !!of("partial").stopped && !of("partial").cells, cutShortRefused: !!of("cut-short").stopped && !of("cut-short").cells,
      nothingBeforeFiling: of("early").cells.every((c) => c.verdict !== "passed" && Math.abs(c.tG ?? 0) < 4),
      nullsRejected: nulls.every((r) => r.cells.every((c) => c.verdict !== "passed")),
    },
  };
  writeFileSync(`${outDir}/buys10-proof.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res));
  if (!Object.values(res.holds).every(Boolean)) throw new Error("the proof does not hold");
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "inputs") inputs(a ?? "buys10-out");
else if (mode === "lean") lean(a ?? "buys10-out");
else if (mode === "proof") await proof(a ?? "buys10-out");
else throw new Error("mode is one of inputs, lean, proof");
