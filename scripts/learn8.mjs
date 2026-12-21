// learn8: the best-buy formula with tied names level (register 2026-12-21-learn8-formula-fair-ties), base rates beside
// every rating with a history (2026-12-21-learn8-rating-base-rates) and the six-idea edge scan
// (2026-12-21-learn8-edge-scan). All three were registered and pushed before this script existed. GitHub Actions only
// (.github/workflows/learn8-run.yml); no market-data host is asked. The deployed stores are read once per run by
// scripts/learn-wl-challenger.mjs fetch (store reads only); raw rows stay in the runner and are deleted, and only
// aggregate results leave it.
//
//   node ... scripts/learn8.mjs counts <out>    the edge scan's events and periods; reads no return
//   node ... scripts/learn8.mjs ratings <out>   the fair-tie study and the base rates
//   node ... scripts/learn8.mjs edges <out>     the edge scan's one test; stops unless its counts equal the committed file
//   LEARN_SMOKE=1 ... on made-up random walks (mechanics only; marked smoke)
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import * as Q from "../src/lib/learn/learn2.ts";
import * as E from "../src/lib/learn/events.ts";
import * as N from "../src/lib/learn/learn8.ts";
import { factsOf, indicatorRule, strongBuy } from "../src/lib/signals/asset-signal.ts";
import { F, holm, placeboOf, topOf } from "../src/lib/learn/learn5.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { buildRows as buildRows2 } from "./learn2-wl.mjs";
import { assemble } from "./learn3.mjs";
import { chanceMap } from "./learn5.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const COUNTS = here("../research/learn8/edge-counts.json");
const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const L = W.WL;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const lagOf = (h) => Math.max(1, Math.ceil(h / L.step) - 1);
const nwOf = (xs, h, lag = lagOf(h)) => { const r = W.neweyWest(xs, lag); return { mean: r6(r.mean), t: r4(r.t) }; };
const dayNo = (d) => Math.round(Date.parse(d) / 86_400_000);

function entryHash(id) {
  if (SMOKE) return "smoke";
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

/** The clean panel on the export as served now (body version 4: the price screen already applied). */
function cleanPanel() {
  const pre = SMOKE ? null : X.readParts(process.env.LEARN_PARTS ?? "learn8-parts");
  return assemble(true, pre, { versions: [4] });
}

// ------------------------------------------------------------------ the ratings half: fair ties and base rates
/** Excess over SPY of series s bought at its index t and held h of its sessions; NaN without a close near the horizon. */
function exAt(s, t, h) {
  const u = t + h;
  return t >= 0 && u < s.c.length && s.mi[u] >= 0 && s.mi[t] >= 0 && s.mi[u] - s.mi[t] <= h + 3 && s.spy[u] > 0 && s.spy[t] > 0 ? s.c[u] / s.c[t] - s.spy[u] / s.spy[t] : NaN;
}

/** The formula's dates, exactly as scripts/learn5.mjs formula builds them, with every eligible stock's reading kept. */
function formulaDates(panel, Dc, model, lag, stores) {
  const { master, spy } = panel;
  const ins = new Map();
  for (const x of stores.c5) {
    const ms = (x.ev ?? []).filter(([, type]) => type === "insider-buy").map(([dn]) => X.onOrAfter(master, X.dayOfNo(dn)));
    if (ms.length) ins.set(X.norm(x.s), ms.sort((a, b) => a - b));
  }
  const key = (id, day) => `${X.norm(id)}|${day}`;
  const byDate = new Map();
  for (let i = 0; i < Dc.rows.k.length; i++) {
    const { m, day } = Dc.dates[Dc.rows.k[i]], s = panel.series[Dc.rows.s[i]];
    if (!byDate.has(m)) byDate.set(m, { m, day, all: [] });
    byDate.get(m).all.push({ s, t: s.at[m], sym: X.norm(s.id), lag: lag.get(key(s.id, day)) ?? null, chance: model.get(key(s.id, day)) ?? null });
  }
  const dates = [...byDate.values()].filter((d) => d.all.some((x) => x.lag != null && x.chance != null)).sort((a, b) => a.m - b.m);
  const spyBars = master.map((d, i) => ({ day: d, close: spy.c[i] }));
  for (const d of dates) {
    const sorted = d.all.map((x) => x.lag).filter((x) => x != null).sort((a, b) => a - b);
    const cut = sorted[Math.floor(sorted.length * F.vetoShare)] ?? -Infinity;
    const bench = spyBars.slice(Math.max(0, d.m - F.barsForRule + 1), d.m + 1);
    d.pool = []; d.next = [];
    for (const c of d.all) {
      const { s, t } = c;
      const bars = [];
      for (let i = Math.max(0, t - F.barsForRule + 1); i <= t; i++) bars.push({ day: s.d[i], close: s.c[i], volume: s.v[i] });
      const f = factsOf(bars, "equity", bench);
      const r = f ? indicatorRule(f, bars.length) : null;
      c.reading = r?.reading ?? null;
      c.strong = c.reading === "buy" && strongBuy(f);
      c.laggard = c.lag != null && c.lag < cut;
      c.cost = W.costOf(s.c[t]);
      if (c.reading !== "buy" || c.lag == null || c.chance == null || c.laggard) continue;
      const n = (ins.get(c.sym) ?? []).filter((q) => q > d.m - F.insiderWindow && q <= d.m).length;
      const base = { sym: c.sym, chance: c.chance, strong: c.strong ? 1 : 0, insiders: n >= F.insiderMin ? 1 : 0 };
      const at = (t1) => Object.fromEntries(F.horizons.map((h) => { const e = t1 < s.c.length ? exAt(s, t1, h) : NaN; return [h, e - (t1 < s.c.length ? W.costOf(s.c[t1]) : 0)]; }));
      d.pool.push({ ...base, ex: at(t) });
      d.next.push({ ...base, ex: at(t + 1) });
    }
  }
  return dates;
}

function tieStudy(dates) {
  const half = Math.floor(dates.length / 2);
  const selection = dates.slice(0, half).filter((d) => d.pool.length >= F.minPool);
  const report = dates.slice(half + F.purgeDates).filter((d) => d.pool.length >= F.minPool);
  const wS = 1, wI = 0; // the scored run's weights (register)
  const fair = (d, h, a = wS, b = wI) => N.fairMean(N.fairTop(d.pool, a, b), h);
  const plain = (names, h) => mean(names.map((x) => x.ex[h]).filter(Number.isFinite));
  const ties = report.map((d) => N.tieStats(d.pool, N.fairTop(d.pool, wS, wI)));
  const shuf = N.shuffleTies(report, wS, wI, F.horizons);
  log("ties: shuffles done");
  const rand = N.randomTops(report, F.horizons);
  const cells = F.horizons.map((h) => {
    const xs = N.overDates(report, (d) => fair(d, h));
    const list = N.overDates(report, (d) => plain(topOf(d.pool, wS, wI), h));
    const pool = N.overDates(report, (d) => plain(d.pool, h));
    const fnv = N.overDates(report, (d) => plain(placeboOf(d.pool, d.day), h));
    const f = nwOf(xs, h), l = nwOf(list, h), p = mean(pool), pl = nwOf(fnv, h);
    const spread = (a) => ({ paths: a.length, mean: r6(mean(a)), p5: r6(N.quantile(a, 0.05)), p50: r6(N.quantile(a, 0.5)), p95: r6(N.quantile(a, 0.95)) });
    const arm = (pick) => { const a = N.overDates(report, pick); return { dates: a.length, ...nwOf(a, h) }; };
    return {
      h, dates: xs.length, mean: f.mean, t: f.t, p: r6(f.t == null ? 1 : C.pUpperNormal(f.t)),
      listOrder: { dates: list.length, ...l }, poolMean: r6(p), placebo: pl,
      survives: { ofMean: l.mean ? r4(f.mean / l.mean) : null, overPool: l.mean != null && l.mean - p !== 0 ? r4((f.mean - p) / (l.mean - p)) : null },
      shuffles: { ...spread(shuf[h]), atOrAboveListOrder: r4(N.shareAtOrAbove(shuf[h], l.mean)) },
      randomTen: { ...spread(rand[h]), atOrAboveFair: r4(N.shareAtOrAbove(rand[h], f.mean)) },
      described: {
        liveOrder: arm((d) => plain(topOf(d.pool, wS, wI, F.top, true), h)),
        reverseSymbol: arm((d) => { const key = new Map([...d.pool].sort((a, b) => (a.sym < b.sym ? 1 : -1)).map((x, i) => [x.sym, String(i).padStart(6, "0")])); return plain(topOf(d.pool.map((x) => ({ ...x, sym: key.get(x.sym) })), wS, wI, F.top, true), h); }),
        strongOnly: arm((d) => N.fairMean(N.fairTop(d.pool.map((x) => ({ ...x, chance: 0.5 })), 1, 0), h)),
        chanceOnly: arm((d) => fair(d, h, 0, 0)),
        nextClose: arm((d) => N.fairMean(N.fairTop(d.next, wS, wI), h)),
        everyFourth: [0, 1, 2, 3].map((o) => { const a = N.overDates(report.filter((_, i) => i % 4 === o), (d) => fair(d, h)); return { offset: o, dates: a.length, ...nwOf(a, h, 1) }; }),
      },
    };
  });
  const keep = holm(cells.map((c) => c.p ?? 1));
  cells.forEach((c, i) => { c.holm = keep[i]; c.verdict = N.tieVerdict({ dates: c.dates, mean: c.mean, t: c.t, holm: keep[i], placeboT: c.placebo.t }); });
  let best = null;
  for (const a of F.grid) for (const b of F.grid) { const m = mean(N.overDates(selection, (d) => fair(d, 20, a, b))); if (m != null && (best == null || m > best.mean + 1e-12)) best = { wS: a, wI: b, mean: m }; }
  return {
    registerId: N.IDS8.ties, entrySha256: entryHash(N.IDS8.ties), weights: { wS, wI }, dates: dates.length,
    report: { dates: report.length, from: report[0]?.day ?? null, to: report.at(-1)?.day ?? null }, meanPool: r4(mean(report.map((d) => d.pool.length))),
    ties: { atCommonestChance: r4(mean(ties.map((x) => x.atCommonest))), placesShared: r4(mean(ties.map((x) => x.placesShared))) },
    horizons: cells, leanedOnOrder: cells[0].shuffles.atOrAboveListOrder != null && cells[0].shuffles.atOrAboveListOrder < N.TIES.leanShare,
    selectionWouldChoose: best ? { wS: best.wS, wI: best.wI, mean: r6(best.mean) } : null,
  };
}

const lean = (c) => ({ ...c, hit: r4(c.hit), base: r4(c.base), gap: r4(c.gap), gapT: r4(c.gapT) });

function baseRates(Dh, champ, dates, Dc, panel) {
  const out = [];
  const add = (rating, side, h, rows) => { const c = N.baseCell(rows, side, lagOf(h)); out.push({ rating, side, h, ...lean(c) }); };
  // (1) the stock model on its own held-out dates
  for (const h of L.horizons) {
    const res = champ[h], by = new Map();
    for (const x of res._report) { if (!by.has(x.k)) by.set(x.k, []); by.get(x.k).push(x); }
    const ks = [...by.keys()].sort((a, b) => a - b);
    const cuts = res.cuts;
    const rowsFor = (is) => ks.map((k) => ({ day: Dh.dates[k].day, rows: by.get(k).map((x) => ({ ex: Dh.rows.ex[h][x.i], cost: T.costAt(Dh.rows, x.i), in: is(W.ratingOf(x[res._key], cuts)) })) }));
    for (const r of W.RATINGS) if (r !== "HOLD") add(`model ${r}`, W.isSellSide(r) ? "sell" : "buy", h, rowsFor((q) => q === r));
    add("model any buy call", "buy", h, rowsFor((q) => q === "BUY" || q === "STRONG BUY"));
    add("model any sell call", "sell", h, rowsFor((q) => W.isSellSide(q)));
  }
  // (2) the Signal card's rule and (3) the likely laggards, on the formula's dates
  const onDates = (h, read, is) => dates.map((d) => ({ day: d.day, rows: d.all.filter(read).map((c) => ({ ex: exAt(c.s, c.t, h), cost: c.cost, in: is(c) })) }));
  for (const h of [5, 20, 60]) {
    const read = (c) => c.reading != null;
    add("Signal card BUY", "buy", h, onDates(h, read, (c) => c.reading === "buy"));
    add("Signal card STRONG BUY", "buy", h, onDates(h, read, (c) => c.strong));
    add("Signal card SELL", "sell", h, onDates(h, read, (c) => c.reading === "sell"));
  }
  for (const h of [20, 60, 120]) add("likely laggard", "sell", h, onDates(h, (c) => c.lag != null, (c) => c.laggard));
  // (4) every eligible stock, by year
  const years = new Map();
  for (let i = 0; i < Dc.rows.k.length; i++) {
    const d = Dc.dates[Dc.rows.k[i]], s = panel.series[Dc.rows.s[i]], t = s.at[d.m], cost = W.costOf(s.c[t]);
    for (const h of [5, 20, 60, 120]) {
      const ex = exAt(s, t, h);
      if (!Number.isFinite(ex)) continue;
      for (const y of [d.day.slice(0, 4), "all"]) {
        const k = `${y}|${h}`, c = years.get(k) ?? [0, 0, 0];
        c[0]++; if (N.wentItsWay({ ex, cost }, "buy")) c[1]++; if (N.wentItsWay({ ex, cost }, "sell")) c[2]++;
        years.set(k, c);
      }
    }
  }
  const all = [...years].map(([k, c]) => { const [year, h] = k.split("|"); return { year, h: Number(h), n: c[0], beat: r4(c[1] / c[0]), trailed: r4(c[2] / c[0]) }; }).sort((a, b) => a.h - b.h || (a.year < b.year ? -1 : 1));
  return { registerId: N.IDS8.bases, entrySha256: entryHash(N.IDS8.bases), computedOn: new Date().toISOString().slice(0, 10), ratings: out, all, none: ["Undervalued", "Opportunities", "Best buys (its own order)"] };
}

function ratings(outDir) {
  Object.values(N.IDS8).forEach(entryHash);
  const base = T.loadPanel();
  const byKOf = (D) => { D.byK = D.dates.map(() => []); D.rows.k.forEach((k, i) => D.byK[k].push(i)); return D; };
  const Dh = byKOf(T.buildRows(base));
  const champ = {};
  for (const h of L.horizons) { log(`champion h=${h}`); champ[h] = T.horizon(Dh, h); }
  const { panel, stores, rep } = cleanPanel();
  const Dc = T.buildRows(panel);
  const caches = X.loadCaches(panel);
  const { extra } = X.makeExtra(panel, caches, stores, []);
  extra.market = null;
  if (SMOKE) extra.minNames = 30;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK];
  const kept = new Set(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (kept.has(f) ? a : -1)), ...Q.INPUTS.filter((n) => !W.FEATURES.includes(n)).map((n) => { const a = names.indexOf(n); if (a < 0) throw new Error(`input ${n} not found`); return a; })];
  const Dl = byKOf(buildRows2(panel, extra, cols));
  log("laggard h=120");
  const lagMap = chanceMap(Dl, panel, T.horizon(Dl, 120));
  const dates = formulaDates(panel, Dc, chanceMap(Dh, base, champ[20]), lagMap, stores);
  log(`formula dates ${dates.length}`);
  const res = {
    generatedAt: new Date().toISOString(), smoke: SMOKE,
    data: { exportVersions: rep.exportVersions, stocks: panel.series.length, rows: Dc.rows.k.length, from: Dc.dates[0]?.day ?? null, to: Dc.dates.at(-1)?.day ?? null, championStocks: base.series.length },
    ties: tieStudy(dates), bases: baseRates(Dh, champ, dates, Dc, panel),
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/learn8-ratings.json`, JSON.stringify(res));
  log(JSON.stringify(res.ties));
}

// ------------------------------------------------------------------ the edge scan
/** Every stock event's entry sessions, per idea: [series index, master session] at least the holding period apart. */
function stockEntries(panel, stores, caches) {
  const { series, master } = panel;
  const n = master.length;
  const mOf = (dn) => X.onOrAfter(master, X.dayOfNo(dn));
  const days = Int32Array.from(master, dayNo);
  const fires = (dn) => { const m = mOf(dn); return m < n ? days[m] : Infinity; };
  const bySym = new Map();
  for (const x of stores.c5) if (!x.foreign) { const k = X.norm(x.s); if (!bySym.has(k) || x.src === "ms") bySym.set(k, x); }
  const out = { SPLIT: [], LATE: [], OFFERING: [], ACTIVIST: [] };
  series.forEach((s, q) => {
    const k = X.norm(s.id), x = bySym.get(k), ev = x?.ev ?? [];
    const put = (id, h, ms) => { for (const m of N.spaced(ms.filter((m) => m < n), h)) out[id].push([q, m]); };
    if (x?.sf) put("SPLIT", 60, x.d.filter((_, i) => Number(x.sf[i]) >= N.EDGE.splitMin).map(mOf));
    const reps = [...ev.filter(([, t]) => t === "earnings").map(([dn]) => mOf(dn)), ...(caches.earn.get(k) ?? [])].filter((m) => m > 0 && m < n).sort((a, b) => a - b);
    const merged = [];
    for (const m of reps) if (!merged.length || m - merged[merged.length - 1] >= 5) merged.push(m);
    put("LATE", 20, N.lateDays(merged.map((m) => days[m]), fires).map(mOf));
    const of = (t) => ev.filter(([, y]) => y === t).map(([dn]) => dn);
    put("OFFERING", 60, N.firstInDays(of("offering"), N.EDGE.offerGap, dayNo("2019-04-01")).map(mOf));
    put("ACTIVIST", 60, N.firstInDays(of("activist"), N.EDGE.activistGap, dayNo("2020-01-01")).map(mOf));
  });
  return out;
}

const spanName = (rule, month) => (N.inSpan(month, rule.train) ? "train" : N.inSpan(month, rule.holdout) ? "holdout" : null);

/** Events with a price at entry and a close at the horizon. `returns` false: counts only, no return is formed. */
function stockObs(panel, rule, list, returns, move = null) {
  const { series, spy, master } = panel;
  const n = master.length;
  const out = { train: [], holdout: [], left: { ineligible: 0, noLaterClose: 0 } };
  for (const [q, m0] of list) {
    const s = series[q], m = move ? move(q, m0) : m0;
    if (m < 0) continue;
    const part = spanName(rule, master[m].slice(0, 7));
    if (!part) continue;
    const el = E.eligible(s, m);
    if (!el.ok) { out.left.ineligible++; continue; }
    if (m + rule.h >= n || s.at[m + rule.h] < 0) { out.left.noLaterClose++; continue; }
    let net = 0, gross = 0;
    if (returns) {
      const r = E.netOf(s, spy.c, m, rule.h, 0, n);
      if (!r) { out.left.noLaterClose++; continue; }
      gross = r.gross;
      net = N.edgeNet(gross, E.costRT(el.close, el.dv), rule.side, rule.h);
    }
    out[part].push({ month: N.unitOf(master[m], rule.unit), net, gross });
  }
  return out;
}

/** A made-up fund for the smoke run, which must never read a real chart (the first one did: see the early-look entry). */
const fakeFund = (seed) => { const R = W.rng(seed), d = [], c = []; let x = 100; for (let t = dayNo("2002-07-26"); t < dayNo("2026-12-02"); t++) { const day = X.dayOfNo(t), wd = new Date(day).getUTCDay(); if (wd === 0 || wd === 6) continue; x *= 1 + (R() - 0.5) * 0.02; d.push(day); c.push(x); } return { d, c }; };
const fundDays = (names) => {
  const xs = names.map((nm) => { const b = SMOKE ? fakeFund(nm.charCodeAt(0) * 31 + nm.charCodeAt(1)) : T.yahooBars(`${CACHE}below-line-swing-yahoo-${nm}.json`, true); if (!b) throw new Error(`${nm} is not in the cache: no result`); return new Map(b.d.map((d, i) => [d, b.c[i]])); });
  const d = [...xs[0].keys()].filter((k) => xs.every((x) => x.has(k))).sort();
  return { d, c: xs.map((x) => d.map((k) => x.get(k))) };
};
const FUNDS = { "BOND-END": ["TLT", "BIL"], REBALANCE: ["SPY", "IEF"] };

const statOf = (xs, lag) => { const s = E.monthStats(xs, lag); return { n: xs.length, mean: s.mean, t: Number.isFinite(s.t) ? s.t : null, p: s.p, firstHalf: s.firstHalf, secondHalf: s.secondHalf }; };
const tidy = (s) => ({ n: s.n, mean: r6(s.mean), t: r4(s.t), p: r6(s.p), firstHalf: r6(s.firstHalf), secondHalf: r6(s.secondHalf) });

function countsOf(panel, stores, caches) {
  const ent = stockEntries(panel, stores, caches);
  const cells = N.EDGES.map((rule) => {
    if (FUNDS[rule.id]) {
      const w = N.monthWindows(fundDays(FUNDS[rule.id]).d);
      const c = (sp) => { const a = w.filter((x) => N.inSpan(x.month, sp)); return { events: a.length, periods: a.length, from: a[0]?.month ?? null, to: a.at(-1)?.month ?? null }; };
      return { id: rule.id, train: c(rule.train), holdout: c(rule.holdout) };
    }
    const o = stockObs(panel, rule, ent[rule.id], false);
    const c = (a) => { const g = E.byMonth(a); return { events: a.length, periods: g.months.length, thin: g.thin, from: g.months[0] ?? null, to: g.months.at(-1) ?? null }; };
    return { id: rule.id, train: c(o.train), holdout: c(o.holdout), left: o.left };
  });
  return { ent, cells };
}

function counts(outDir) {
  const { panel, stores, rep } = cleanPanel();
  const { cells } = countsOf(panel, stores, X.loadCaches(panel));
  const res = { registerId: N.IDS8.edges, entrySha256: entryHash(N.IDS8.edges), countedAt: new Date().toISOString(), smoke: SMOKE, exportVersions: rep.exportVersions, stocks: panel.series.length, to: panel.master.at(-1), readsReturns: false, cells: cells.map((c) => ({ ...c, needed: N.EDGES.find((r) => r.id === c.id).minHoldout })) };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/edge-counts.json`, `${JSON.stringify(res, null, 1)}\n`);
  log(JSON.stringify(res));
}

function edges(outDir) {
  const { panel, stores, rep } = cleanPanel();
  const caches = X.loadCaches(panel);
  const { ent, cells: now } = countsOf(panel, stores, caches);
  const said = SMOKE ? null : JSON.parse(readFileSync(COUNTS, "utf8"));
  if (said) for (const c of now) { const k = said.cells.find((x) => x.id === c.id); for (const p of ["train", "holdout"]) if (k?.[p].events !== c[p].events || k?.[p].periods !== c[p].periods) throw new Error(`${c.id} ${p}: ${c[p].events} events in ${c[p].periods} periods now, ${k?.[p].events} in ${k?.[p].periods} stated: the run stops with no result`); }
  const { master, series } = panel;
  const years = series.map((s) => { const by = new Map(); for (const m of s.mi) if (m >= 0) { const y = master[m].slice(0, 4); if (!by.has(y)) by.set(y, []); by.get(y).push(m); } return by; });
  const cells = N.EDGES.map((rule, ri) => {
    const R = W.rng(N.EDGE.placeboSeed + ri * 7919);
    let train, hold, gross, events, reach = 0, placeboMeans = [];
    if (FUNDS[rule.id]) {
      const { d, c } = fundDays(FUNDS[rule.id]);
      const w = N.monthWindows(d);
      const ret = (x, a, b) => x[b] / x[a] - 1;
      const bond = rule.id === "BOND-END";
      const g = (x, a = x.entry, b = x.last) => ret(c[0], a, b) - ret(c[1], a, b);
      const sign = (x) => (bond ? 1 : ret(c[0], x.prev, x.entry) > ret(c[1], x.prev, x.entry) ? -1 : 1);
      const cost = bond ? N.EDGE.bondCost : N.EDGE.pairCost;
      const tr = w.filter((x) => N.inSpan(x.month, rule.train)), ho = w.filter((x) => N.inSpan(x.month, rule.holdout));
      train = statOf(tr.map((x) => sign(x) * g(x) - cost), rule.lag);
      hold = statOf(ho.map((x) => sign(x) * g(x) - cost), rule.lag);
      gross = mean(ho.map((x) => sign(x) * g(x)));
      events = { train: tr.length, holdout: ho.length };
      for (let p = 0; p < N.EDGE.placeboPaths; p++) {
        let xs;
        if (bond) xs = ho.map((x) => { const room = x.entry - N.EDGE.monthEnd - x.prev; const a = x.prev + Math.floor(R() * (room + 1)); return room < 0 ? null : g(x, a, a + N.EDGE.monthEnd) - cost; }).filter((v) => v != null);
        else { const sg = N.shuffled(ho.map(sign), R); xs = ho.map((x, i) => sg[i] * g(x) - cost); }
        const s = statOf(xs, rule.lag); placeboMeans.push(s.mean); if (s.t != null && hold.t != null && s.t >= hold.t) reach++;
      }
    } else {
      const o = stockObs(panel, rule, ent[rule.id], true);
      train = statOf(E.byMonth(o.train).means, rule.lag);
      hold = statOf(E.byMonth(o.holdout).means, rule.lag);
      gross = mean(o.holdout.map((x) => (rule.side === "sell" ? -x.gross : x.gross)));
      events = { train: o.train.length, holdout: o.holdout.length, netPerEvent: r6(mean(o.holdout.map((x) => x.net))) };
      const only = ent[rule.id].filter(([, m]) => N.inSpan(master[m].slice(0, 7), rule.holdout));
      for (let p = 0; p < N.EDGE.placeboPaths; p++) {
        const P = stockObs(panel, rule, only, true, (q, m) => { const a = years[q].get(master[m].slice(0, 4)); return a?.length ? a[Math.floor(R() * a.length)] : -1; });
        const s = statOf(E.byMonth(P.holdout).means, rule.lag); placeboMeans.push(s.mean); if (s.t != null && hold.t != null && s.t >= hold.t) reach++;
      }
    }
    log(`${rule.id}: train ${JSON.stringify(tidy(train))} holdout ${JSON.stringify(tidy(hold))}`);
    return { rule, train, hold, gross, events, placebo: hold.t == null ? null : reach / N.EDGE.placeboPaths, placeboMean: mean(placeboMeans.filter((x) => x != null)) };
  });
  const keep = holm(cells.map((c) => (c.hold.n >= c.rule.minHoldout ? c.hold.p ?? 1 : 1)));
  const res = {
    registerId: N.IDS8.edges, entrySha256: entryHash(N.IDS8.edges), generatedAt: new Date().toISOString(), smoke: SMOKE, countsFile: "research/learn8/edge-counts.json",
    data: { exportVersions: rep.exportVersions, stocks: series.length, from: master[0], to: master.at(-1) }, family: N.EDGES.length,
    cells: cells.map((c, i) => ({ id: c.rule.id, side: c.rule.side, h: c.rule.h, unit: c.rule.unit, events: c.events, train: tidy(c.train), holdout: { ...tidy(c.hold), grossPerEvent: r6(c.gross) }, holm: keep[i], placeboShare: r4(c.placebo), placeboMean: r6(c.placeboMean), ...N.edgeVerdict(c.train, c.hold, keep[i], c.placebo, c.rule.minHoldout) })),
  };
  res.survived = res.cells.filter((c) => c.verdict === "survives").map((c) => c.id);
  res.verdict = res.survived.length ? "passed in part" : "did not pass";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/learn8-edges.json`, JSON.stringify(res));
  log(JSON.stringify(res));
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "counts") counts(a ?? "learn8-out");
else if (mode === "ratings") ratings(a ?? "learn8-out");
else if (mode === "edges") edges(a ?? "learn8-out");
else throw new Error("mode is counts, ratings or edges");
