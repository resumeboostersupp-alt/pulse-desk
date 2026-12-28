// buys3 (accurate BUY ratings, round 3, 2026-12-27): the comparison without funds, what a round trip costs, how much the
// missing companies could move, and longer holds on liquid names. Registers 2026-12-27-buys3-company-base-recheck,
// -round-trip-cost-record, -failed-companies-bound and -long-hold-liquid, all written before this script. GitHub Actions
// only (.github/workflows/buys3-run.yml); no market-data or SEC host is asked; raw rows stay in the runner and are deleted.
//
//   ... scripts/buys3.mjs cost <out>     the round-trip record (stored daily prices only)
//   ... scripts/buys3.mjs failed <out>   the missing-companies counts
//   ... scripts/buys3.mjs base <out>     buys1's studies again on companies only
//   ... scripts/buys3.mjs hold <out>     the long-hold test's one scoring; stops unless research/buys3/cost.json is in
//   ... scripts/buys3.mjs apply | results   from the committed files only: the bound beside each result, then results.ts
//   LEARN_SMOKE=1 ... on made-up random walks (mechanics only; marked smoke)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import * as Q from "../src/lib/learn/learn2.ts";
import * as S6 from "../src/lib/ratings6/study.ts";
import * as B1 from "../src/lib/buys1/study.ts";
import * as B2 from "../src/lib/learn/buys2.ts";
import * as B from "../src/lib/buys3/study.ts";
import { factsOf, indicatorRule, strongBuy } from "../src/lib/signals/asset-signal.ts";
import { F } from "../src/lib/learn/learn5.ts";
import { wholeRegisterFamily } from "../src/lib/ratings5/edge.ts";
import { universe as listed } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { buildRows as buildRows2 } from "./learn2-wl.mjs";
import { assemble } from "./learn3.mjs";
import { chanceMap } from "./learn5.mjs";
import * as S1 from "./buys1.mjs";
import * as S2 from "./buys2.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const COST = here("../research/buys3/cost.json");
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const K = B.B3;

function entryHash(id) {
  if (SMOKE) return "smoke";
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}
function save(outDir, name, id, body) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/${name}.json`, JSON.stringify({ registerId: id, entrySha256: entryHash(id), smoke: SMOKE, generatedAt: new Date().toISOString(), ...body }));
}

// ------------------------------------------------------------------ the round trip
function chartBars(file) {
  const res = JSON.parse(readFileSync(file, "utf8"))?.chart?.result?.[0];
  const q = res?.indicators?.quote?.[0], ts = res?.timestamp;
  if (!q || !ts) return null;
  const off = Number(res.meta?.gmtoffset ?? 0);
  const day = (t) => new Date((t + off) * 1000).toISOString().slice(0, 10);
  const splits = Object.values(res.events?.splits ?? {}).map((x) => [day(Number(x.date)), Number(x.numerator) / Number(x.denominator)]).filter(([, f]) => f > 0 && Number.isFinite(f)).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  const out = [];
  let last = "";
  ts.forEach((t, i) => { const d = day(t); if (d <= last) return; last = d; out.push({ d, o: q.open?.[i] ?? NaN, h: q.high?.[i] ?? NaN, l: q.low?.[i] ?? NaN, c: q.close?.[i] ?? NaN, v: q.volume?.[i] ?? 0, later: 1 }); });
  let k = 0, f = 1;
  for (let i = out.length - 1; i >= 0; i--) { while (k < splits.length && splits[k][0] > out[i].d) f *= splits[k++][1]; out[i].later = f; }
  return out;
}
function smokeCharts() {
  const R = W.rng(3);
  return Array.from({ length: 40 }, (_, j) => {
    let t = Date.parse("2025-01-01T00:00:00Z");
    return B.madeUpBars(R, 260, j % 2 ? 0.01 : 0.002, 0.02, 60).map((b) => { while ([0, 6].includes(new Date(t).getUTCDay())) t += 86_400_000; const d = new Date(t).toISOString().slice(0, 10); t += 86_400_000; return { ...b, d, v: j % 2 ? 1e5 : 4e6, later: 1 }; });
  });
}

function cost(outDir) {
  const files = SMOKE ? [] : readdirSync(CACHE).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f) && f !== "cheap-stocks-yahoo-SPY.json");
  const charts = SMOKE ? smokeCharts() : files;
  const months = []; // one per stock and month
  const tally = { stocks: 0, days: 0, impossible: 0, bigMove: 0, stockMonths: 0, shortMonths: 0, noDollarVolume: 0 };
  let from = "9", to = "";
  charts.forEach((f, id) => {
    let b;
    try { b = SMOKE ? f : chartBars(CACHE + f); } catch { b = null; }
    if (!b?.length) return;
    tally.stocks++;
    const by = new Map();
    b.forEach((x, i) => {
      tally.days++;
      let ok = B.usable(x) && x.v > 0;
      if (!ok) tally.impossible++;
      else if (i && b[i - 1].c > 0 && Math.abs(x.c / b[i - 1].c - 1) > K.cost.maxMove) { ok = false; tally.bigMove++; }
      x.ok = ok;
      if (!ok) return;
      if (x.d < from) from = x.d;
      if (x.d > to) to = x.d;
      const m = x.d.slice(0, 7), a = by.get(m) ?? [];
      a.push(i); by.set(m, a);
    });
    for (const [m, a] of by) {
      if (a.length < K.cost.minDays) { tally.shortMonths++; continue; }
      const dv = median(a.map((i) => b[i].c * b[i].v)), px = median(a.map((i) => b[i].c * b[i].later));
      if (!(dv >= 1e6)) { tally.noDollarVolume++; continue; }
      const pairs = a.filter((i) => i && b[i - 1].ok && b[i - 1].d.slice(0, 7) === m).map((i) => [b[i - 1], b[i]]);
      const ar = B.arSquared(pairs), ed = B.edgeSquared(pairs);
      if (ar == null || ed == null) continue;
      tally.stockMonths++;
      months.push({ id, m, dv, px, ar, ed, cent: 0.01 / px });
    }
  });
  const cell = (is) => {
    const rows = months.filter(is), by = new Map();
    for (const r of rows) { const a = by.get(r.m) ?? []; a.push(r); by.set(r.m, a); }
    const ms = [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, a]) => a);
    const g = (k) => { const x = B.gapOf(ms.map((a) => mean(a.map((r) => r[k])))); return { months: x.months, gap: r6(x.gap), high: r6(x.high), meanSquared: x.mean2 }; };
    return { stockMonths: rows.length, stocks: new Set(rows.map((r) => r.id)).size, ar: g("ar"), edge: g("ed"), cent: r6(median(rows.map((r) => r.cent))) };
  };
  const cells = B.DV_BANDS.map(([label, lo, hi]) => ({ label, all: cell((r) => r.dv >= lo && r.dv < hi), byPrice: B.PX_BANDS.map(([p, a, z]) => ({ price: p, ...cell((r) => r.dv >= lo && r.dv < hi && r.px >= a && r.px < z) })) }));
  const bands = {};
  for (const band of ["mid", "large"]) {
    const c = cell((r) => r.dv >= K.minDollarVol && r.px >= K.minClose && B.holdBand(r.dv) === band);
    bands[band] = { ...c, roundTrip: c.ar.high == null || c.edge.high == null ? K.costInUse : B.costRule(c.ar.high, c.edge.high, c.cent) };
  }
  const R = S6.mulberry(20261227), check = [];
  for (const gap of [0, 0.0005, 0.001, 0.003, 0.01]) {
    const ar = [], ed = [];
    for (let k = 0; k < (SMOKE ? 20 : 400); k++) { const b = B.madeUpBars(R, 21, gap, 0.02); const p = b.slice(1).map((x, i) => [b[i], x]); ar.push(B.arSquared(p)); ed.push(B.edgeSquared(p)); }
    check.push({ gap, ar: r6(B.gapOf(ar).gap), arHigh: r6(B.gapOf(ar).high), edge: r6(B.gapOf(ed).gap), edgeHigh: r6(B.gapOf(ed).high) });
  }
  const years = [...new Set(months.map((r) => r.m.slice(0, 4)))].sort().map((y) => ({ year: y, ...Object.fromEntries(["mid", "large"].map((b) => { const c = cell((r) => r.m.startsWith(y) && r.dv >= K.minDollarVol && r.px >= K.minClose && B.holdBand(r.dv) === b); return [b, { ar: c.ar.gap, edge: c.edge.gap }]; })) }));
  save(outDir, "cost", B.IDS3.cost, { data: { ...tally, from, to }, cells, bands, inUse: K.costInUse, madeUpCheck: check, byYear: years });
  log(JSON.stringify({ tally, bands, check }));
}

// ------------------------------------------------------------------ companies with no price series
function failed(outDir) {
  const D = S2.load(), { master, spy } = D.panel, P = K.failed;
  const inPanel = new Set(D.panel.series.map((s) => X.norm(s.id)));
  const priced = new Set([...D.cikOf].filter(([id]) => inPanel.has(id)).map(([, c]) => c));
  let end = "";
  for (const c of D.rev.values()) for (const r of c.rows) if (r.t > end) end = r.t;
  end = end.slice(0, 10);
  const lastDay = new Date(Date.parse(`${end}T00:00:00Z`) - (SMOKE ? 0 : P.stoppedDays) * 86_400_000).toISOString().slice(0, 10);
  const firms = [...D.rev].map(([cik, c]) => ({ priced: SMOKE ? Number(cik) % 3 > 0 : priced.has(cik), at: c.at, gone: c.stopped && c.at.length ? c.at.at(-1).m + P.goneAfter : Infinity }));
  // SPY's average return over the same windows, price only
  const raw = SMOKE ? spy.c : B.priceOnly(master, spy.c, JSON.parse(readFileSync(here("../research/buys3/spy-dividends.json"), "utf8")).steps);
  const groups = { all: () => true, notSmall: (r) => r.small === false, revenueBuy: (r) => B2.isAcceleration(r), okRow: (r) => r.cls === "ok" };
  const out = {};
  for (const h of P.horizons) {
    const t = Object.fromEntries(Object.keys(groups).map((g) => [g, { n: 0, missing: 0, gone: 0, later: 0, pricedGone: 0 }]));
    let dates = 0, first = null, last = null;
    const spyRet = [];
    for (let m = 0; m + h + P.tail < master.length; m += K.step) {
      if (master[m] < (SMOKE ? master[0] : P.from) || master[m + h + P.tail] > lastDay) continue;
      dates++; first ??= master[m]; last = master[m];
      spyRet.push(raw[m + h] / raw[m] - 1);
      for (const c of firms) {
        if (c.gone <= m) continue;
        const e = B2.newestAt(c.at, m, P.rowAge);
        if (!e) continue;
        for (const [g, is] of Object.entries(groups)) {
          if (!is(e.row)) continue;
          const a = t[g];
          a.n++;
          if (c.priced) { if (c.gone <= m + h) a.pricedGone++; continue; }
          a.missing++;
          if (c.gone <= m + h) a.gone++;
          if (c.gone <= m + h + P.tail) a.later++;
        }
      }
    }
    out[h] = { dates, from: first, to: last, spy: r6(mean(spyRet)), groups: Object.fromEntries(Object.entries(t).map(([g, a]) => [g, { companyDates: a.n, missing: r6(a.missing / a.n), gone: r6(a.gone / a.n), goneOrNext250: r6(a.later / a.n), pricedGone: r6(a.pricedGone / a.n) }])) };
    log(`h=${h}: ${JSON.stringify(out[h])}`);
  }
  // tradable companies whose stored closes end inside a window
  const U = S2.universe(D), ended = {};
  for (const h of P.horizons) {
    const names = new Map(), rets = [];
    let n = 0, gaps = 0;
    for (const d of U.dates) {
      if (d.m + h >= master.length) continue;
      for (const { s, t, id } of d.names) {
        n++;
        const u = t + h;
        if (u < s.c.length && s.mi[u] >= 0 && s.mi[u] - d.m <= h + 3) continue;
        const e = s.c.length - 1;
        if (!(s.mi[e] >= 0) || s.mi[e] > d.m + h || s.mi[e] >= master.length - 10) { gaps++; continue; }
        const r = s.c[e] / s.c[t] - raw[s.mi[e]] / raw[d.m];
        rets.push(r);
        const a = names.get(id) ?? []; a.push(r); names.set(id, a);
      }
    }
    const per = [...names.values()].map(mean);
    ended[h] = { companyDates: n, ended: rets.length, share: r6(rets.length / n), companies: names.size, brokenSeries: gaps, meanAgainstSpy: r6(mean(rets)), byCompany: { mean: r6(mean(per)), median: r6(median(per)), lostHalf: per.filter((x) => x <= -0.5).length } };
  }
  save(outDir, "failed", B.IDS3.failed, { filers: firms.length, filersPriced: firms.filter((c) => c.priced).length, stopped: firms.filter((c) => c.gone < Infinity).length, stoppedPriced: firms.filter((c) => c.priced && c.gone < Infinity).length, storeEnd: end, windowsEndBy: lastDay, horizons: out, ended });
  log(JSON.stringify(ended));
}

// ------------------------------------------------------------------ the laggard chance, as buys1's run walked it
function laggards(panel, stores, splitDay) {
  const { extra } = X.makeExtra(panel, X.loadCaches(panel), stores, []);
  extra.market = null;
  if (SMOKE) extra.minNames = 30;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK], kept = new Set(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (kept.has(f) ? a : -1)), ...Q.INPUTS.filter((n) => !W.FEATURES.includes(n)).map((n) => { const a = names.indexOf(n); if (a < 0) throw new Error(`input ${n} not found`); return a; })];
  const Dl = S1.byKOf(buildRows2(panel, extra, cols));
  return { Dl, map: chanceMap(Dl, panel, T.horizon(Dl, 120, everySplit(splitDay))) };
}
const everySplit = (split) => ({ selection: { from: "1900-01-01", to: split }, report: { from: `${split}x`, to: "9999" } });
const companySet = (stores, panel) => new Set(SMOKE ? panel.series.filter((_, i) => i % 2).map((s) => X.norm(s.id)) : stores.fl.filter((r) => r.symbol && r.cik).map((r) => X.norm(r.symbol)));

// ------------------------------------------------------------------ buys1's studies on companies only
async function base(outDir) {
  const others = await S1.otherPs();
  const panel0 = T.loadPanel();
  const Dh = S1.byKOf(T.buildRows(panel0));
  const champ = T.horizon(Dh, 20), champMap = chanceMap(Dh, panel0, champ);
  const pre = SMOKE ? null : X.readParts(process.env.LEARN_PARTS ?? "buys2-parts");
  const { panel, stores, rep } = assemble(true, pre, { versions: [4] });
  const Dc = S1.byKOf(T.buildRows(panel));
  const D0 = Dc.dates[0].day, D9 = Dc.dates.at(-1).day;
  const at = (q) => Dc.dates[Math.floor(Dc.dates.length * q)].day;
  const P = SMOKE
    ? { D: { from: D0, to: at(0.6) }, C: { from: at(0.6), to: D9 }, C1: { from: at(0.6), to: at(0.8) }, C2: { from: at(0.8), to: D9 }, stored: { from: at(0.8), to: D9 } }
    : { D: { from: D0, to: B1.B1.discoveryTo }, C: { from: B1.B1.confirmFrom, to: D9 }, C1: { from: B1.B1.confirmFrom, to: B1.B1.c1To }, C2: { from: "2024-02-01", to: D9 }, stored: { from: "2024-02-15", to: "2026-06-10" } };
  const { Dl, map: lagMap } = laggards(panel, stores, P.D.to);
  const lagMap8 = chanceMap(Dl, panel, T.horizon(Dl, 120));
  const { dates, differ } = S1.readDates(panel, Dc, lagMap);
  if (differ) throw new Error(`the five conditions and the rule disagree on ${differ} rows: the run stops with no result`);
  const re = T.horizon(Dc, 20, everySplit(P.D.to));
  re._key = champ._key;
  const reMap = chanceMap(Dc, panel, re);
  const mBefore = panel.master.findIndex((d) => d >= (SMOKE ? at(0.8) : B1.B1.attack.beforeDay));
  const fd = S1.formulaDates(dates, champMap, panel, lagMap8), preDates = S1.formulaDates(dates.filter((d) => d.m + 20 < mBefore), reMap, panel, lagMap);

  const co = companySet(stores, panel), known = new Set([...listed.markets, ...cheapUniverse.markets].map((x) => X.norm(x.s)));
  const isCo = (r) => co.has(r.sym);
  const cut = (ds) => ds.map((d) => ({ ...d, rows: d.rows.filter(isCo) }));
  const cutF = (ds) => ds.map((d) => ({ ...d, pool: d.pool.filter(isCo), all: d.all.filter(isCo) }));
  const min = SMOKE ? 10 : undefined;
  const strictCand = B1.CANDIDATES.find((c) => c.id === "STRONG+MARKET+HIGH");
  const read = (ds, f, g, baseOnly = false) => {
    const cells = baseOnly
      ? B1.cellsOf().map((c) => { const c2 = { ...c, b: (r) => c.b(r) && isCo(r) }, s = (per) => B1.cellStat(ds, c2, 20, per); return { id: c.id, group: c.group, label: c.label, discovery: s(P.D), confirmation: s(P.C), c1: s(P.C1), c2: s(P.C2), stored: { all: s(P.stored) } }; })
      : S1.whyStats(ds, P).map(({ described: _d, ...c }) => c);
    const is = (r, m) => B1.meets(r, m, strictCand.on);
    const strict = baseOnly ? null : { confirmation: B1.strictStat(ds, is, 20, P.C), c1: B1.strictStat(ds, is, 20, P.C1), c2: B1.strictStat(ds, is, 20, P.C2), sessions120: B1.strictStat(ds, is, 120, P.C) };
    const fam = B1.adjusted(others, [...cells.map((c) => c.confirmation.p), strict ? Math.max(strict.confirmation.spy.p ?? 1, strict.confirmation.any.p ?? 1) : 1]);
    cells.forEach((c, i) => { c.verdict = B1.cellVerdict(c.group, c.discovery, c.confirmation, c.c1, c.c2, fam.adj[i], min); });
    if (strict) Object.assign(strict, B1.strictVerdict(strict.confirmation, strict.c1, strict.c2, fam.adj.at(-1), B1.strictPlacebo(ds, is, 20, P.C, SMOKE ? 50 : undefined), min));
    let formula = null;
    if (f) { const a = S1.attack(f, g); formula = { verdict: a.verdict, broke: a.broke, base: a.base, otherYears: { formula: a.otherYears.formula, againstPool: a.otherYears.againstPool }, checks: a.checks.filter((c) => ["B6a", "B6b", "B8"].includes(c.id)).map(({ id, mean, t, broke }) => ({ id, mean, t, broke })) }; }
    return { m: fam.m, cells, strict, formula };
  };
  log("STORED"); const stored = read(dates, fd, preDates);
  log("COMPANIES"); const companies = read(cut(dates), cutF(fd), cutF(preDates));
  log("BASE ONLY"); const baseOnly = read(dates, null, null, true);
  const was = SMOKE ? null : (await import("../src/lib/buys1/results.ts")).buys1Results.why.cells.find((c) => c.id === "all").confirmation;
  const now = stored.cells.find((c) => c.id === "all").confirmation;
  const gate = was ? { was: { gap: was.gap, names: was.names }, now: { gap: now.gap, names: now.names }, same: Math.abs(was.gap - now.gap) <= 0.0005 && Math.abs(now.names / was.names - 1) <= 0.005 } : { same: true };
  let rows = 0, notCo = 0, buys = 0, buysNotCo = 0, topNot = 0, top = 0;
  for (const d of dates) for (const r of d.rows) { rows++; if (!isCo(r)) notCo++; if (r.buy) { buys++; if (!isCo(r)) buysNotCo++; } }
  for (const d of fd.slice(Math.floor(fd.length / 2) + F.purgeDates)) for (const r of d.pool) { top++; if (!isCo(r)) topNot++; }
  const out = panel.series.filter((s) => !co.has(X.norm(s.id)));
  const differs = [
    ...companies.cells.filter((c, i) => c.verdict !== stored.cells[i].verdict).map((c) => `split ${c.id}: ${stored.cells.find((x) => x.id === c.id).verdict} to ${c.verdict}`),
    ...(companies.strict.verdict !== stored.strict.verdict ? [`stricter BUY: ${stored.strict.verdict} to ${companies.strict.verdict}`] : []),
    ...(companies.formula.verdict !== stored.formula.verdict ? [`formula: ${stored.formula.verdict} to ${companies.formula.verdict}`] : []),
    ...["all", "strong"].filter((id) => { const a = (x) => { const s = x.cells.find((c) => c.id === id), y = id === "all" ? s.confirmation : s.stored.all; return y.gap > 0 && y.t >= 2; }; return a(stored) !== a(companies); }).map((id) => `ahead of its base: ${id}`),
  ];
  save(outDir, "base", B.IDS3.base, {
    data: { exportVersions: rep.exportVersions, dates: dates.length, from: D0, to: D9, periods: P }, gate, differs,
    membership: { series: panel.series.length, companies: panel.series.length - out.length, notCompanies: out.length, onOurStockLists: out.filter((s) => known.has(X.norm(s.id))).length, rows, rowsNotCompanies: notCo, buys, buysNotCompanies: buysNotCo, formulaPool: top, formulaPoolNotCompanies: topNot },
    stored, companies, baseOnly,
  });
  log(`gate ${JSON.stringify(gate)}; differs: ${differs.join("; ") || "nothing"}`);
  const line = (k, x) => { const a = x.cells.find((c) => c.id === "all").confirmation; log(`${k}: gap ${a.gap} t ${a.t} net ${a.net} hit ${a.hit} base ${a.baseHit}; strict ${JSON.stringify(x.strict?.confirmation?.any ?? null)}; formula ${JSON.stringify(x.formula?.base ?? null)}`); };
  line("stored", stored); line("companies", companies); line("base only", baseOnly);
}

// ------------------------------------------------------------------ longer holds on liquid companies
async function hold(outDir) {
  if (!SMOKE && !existsSync(COST)) throw new Error("research/buys3/cost.json is missing: the cost record comes before this test");
  const bands = SMOKE ? { mid: 0.0025, large: 0.0015 } : Object.fromEntries(Object.entries(JSON.parse(readFileSync(COST, "utf8")).bands).map(([k, x]) => [k, x.roundTrip]));
  if (![bands.mid, bands.large].every((x) => x >= K.cost.min && x <= K.cost.max)) throw new Error(`round trips ${JSON.stringify(bands)} are outside the registered ends`);
  const D = S2.load(), { panel, stores } = D, { master, spy } = panel;
  const U = S2.universe(D, "2012-12-01");
  const raw = SMOKE ? spy.c : B.priceOnly(master, spy.c, JSON.parse(readFileSync(here("../research/buys3/spy-dividends.json"), "utf8")).steps);
  // the stricter BUY needs the laggard mark, made over every eligible stock as in buys1
  const Dc = S1.byKOf(T.buildRows(panel));
  const { map: lagMap } = laggards(panel, stores, SMOKE ? master[Math.floor(master.length * 0.6)] : B1.B1.discoveryTo);
  const lagOf = new Map();
  Dc.dates.forEach(({ m, day }, k) => {
    const xs = Dc.byK[k].map((i) => { const id = X.norm(panel.series[Dc.rows.s[i]].id); return [id, lagMap.get(`${id}|${day}`)]; }).filter((x) => x[1] != null);
    if (xs.length < (SMOKE ? 1 : 100)) return;
    const lo = xs.map((x) => x[1]).sort((a, b) => a - b)[Math.floor(xs.length * F.vetoShare)];
    lagOf.set(m, new Map(xs.map(([id, p]) => [id, p >= lo])));
  });
  const HS = [20, 60, ...K.horizons];
  const tally = Object.fromEntries(HS.map((h) => [h, { ok: 0, jump: 0, ended: 0, open: 0 }]));
  const spyBars = master.map((day, i) => ({ day, close: spy.c[i] }));
  let notRead = 0;
  const dates = U.dates.map((d, k) => {
    const bench = spyBars.slice(Math.max(0, d.m - F.barsForRule + 1), d.m + 1);
    let s200 = 0;
    for (let i = d.m - 199; i <= d.m; i++) s200 += spy.c[i];
    const above200 = spy.c[d.m] > s200 / 200, notLag = lagOf.get(d.m);
    const rows = d.names.map(({ s, t, id }) => {
      const bars = [];
      for (let j = Math.max(0, t - F.barsForRule + 1); j <= t; j++) bars.push({ day: s.d[j], close: s.c[j], volume: s.v[j] });
      const f = factsOf(bars, "equity", bench), r = f ? indicatorRule(f, bars.length) : null;
      if (!r) notRead++;
      const buy = r?.reading === "buy", strong = buy && strongBuy(f), dv = T.medianDollarVol(s, t);
      const gross = {}, div = {};
      for (const h of HS) {
        const u = t + h, c = tally[h];
        if (d.m + h >= master.length) { c.open++; continue; }
        if (u >= s.c.length || s.mi[u] < 0 || s.mi[u] - d.m > h + 3) { c.ended++; continue; }
        let jump = false;
        for (let i = t + 1; i <= u; i++) { const x = s.c[i] / s.c[i - 1]; if (x > K.jump || x < 1 / K.jump) { jump = true; break; } }
        if (jump) { c.jump++; continue; }
        c.ok++;
        const ret = s.c[u] / s.c[t], e = s.mi[u];
        gross[h] = ret - raw[e] / raw[d.m]; div[h] = ret - spy.c[e] / spy.c[d.m];
      }
      return { read: Boolean(r), buy, strong, strict: strong && above200 && f.fromHigh != null && f.fromHigh >= -B1.B1.nearHigh && notLag?.get(id) === true, band: B.holdBand(dv), gross, div };
    }).filter((r) => r.read);
    if (k % 100 === 0) log(`${d.day}: ${rows.length} companies, ${rows.filter((r) => r.buy).length} BUY, ${rows.filter((r) => r.strong).length} STRONG`);
    return { m: d.m, day: d.day, rows };
  });
  const own = (r) => bands[r.band], half = () => K.costInUse, none = () => 0;
  /** Per date: the BUYs' mean net and its gap to the comparison (weighted by the BUYs' bands when `match`). */
  const arm = (is, h, { cost = own, key = "gross", keep = () => true, match = false } = {}) => {
    const out = [];
    for (const d of dates) {
      const by = { mid: [0, 0, 0, 0, 0, 0], large: [0, 0, 0, 0, 0, 0] }; // buys: n, sum, hits; comparison: n, sum, hits
      for (const r of d.rows) {
        if (r[key][h] == null || !keep(r)) continue;
        const v = r[key][h] - cost(r), a = by[r.band];
        a[3]++; a[4] += v; if (v > 0) a[5]++;
        if (is(r)) { a[0]++; a[1] += v; if (v > 0) a[2]++; }
      }
      const t = by.mid.map((x, i) => x + by.large[i]);
      if (t[0] < K.minBuys || t[3] < K.minBase) continue;
      const cmp = match ? ["mid", "large"].reduce((a, b) => a + (by[b][0] ? (by[b][0] / t[0]) * (by[b][4] / by[b][3]) : 0), 0) : t[4] / t[3];
      out.push({ m: d.m, day: d.day, n: t[0], nb: t[3], d: t[1] / t[0], g: t[1] / t[0] - cmp, hits: t[2], baseHits: t[5] });
    }
    return out;
  };
  const tidy = (s) => ({ blocks: s.blocks, mean: r6(s.mean), t: r4(s.t), p: r6(s.p), firstHalf: r6(s.firstHalf), secondHalf: r6(s.secondHalf) });
  const firstConf = dates.find((d) => d.day >= K.confirmFrom)?.m ?? 0;
  const period = (ds, h, which, from = null) => {
    const xs = ds.filter((d) => B.inPeriod(d, h, which, master) && (!from || d.day >= from)), n = xs.reduce((a, d) => a + d.n, 0), nb = xs.reduce((a, d) => a + d.nb, 0);
    const first = from ? dates.find((d) => d.day >= from)?.m ?? 0 : which === "disc" ? dates[0].m : firstConf;
    return { dates: xs.length, buys: n, from: xs[0]?.day ?? null, to: xs.at(-1)?.day ?? null, hit: r4(n ? xs.reduce((a, d) => a + d.hits, 0) / n : null), baseHit: r4(nb ? xs.reduce((a, d) => a + d.baseHits, 0) / nb : null), d: B.statOf(xs, "d", h, first), g: B.statOf(xs, "g", h, first) };
  };
  const show = (p) => ({ ...p, d: tidy(p.d), g: tidy(p.g) });
  const both = (is, h, o) => { const ds = arm(is, h, o); return { discovery: show(period(ds, h, "disc")), confirmation: show(period(ds, h, "conf")) }; };
  const ARMS = [["BUY", (r) => r.buy], ["STRONG BUY", (r) => r.strong]];
  const cells = [];
  for (const [name, is] of ARMS) for (const h of K.horizons) {
    const ds = arm(is, h), disc = period(ds, h, "disc"), conf = period(ds, h, "conf");
    cells.push({ arm: name, h, disc, conf, cell: { discG: disc.g, confD: conf.d, confG: conf.g } });
  }
  const fam = wholeRegisterFamily(await S2.m6Cells([B.IDS3.hold]), cells.map((c) => ({ label: `${c.arm} ${c.h}`, p: B.holdP(c.cell) })));
  const judged = cells.map((c, i) => ({ arm: c.arm, h: c.h, ...B.holdVerdict(c.cell, c.h, fam.adjusted[i]), bhAdjusted: r6(fam.adjusted[i]), discovery: show(c.disc), confirmation: show(c.conf) }));
  const described = {};
  for (const [name, is] of ARMS) {
    const o = (described[name] = { byYear: {} });
    for (const h of HS) {
      o[h] = { ...(h < 120 ? { measuredCost: both(is, h) } : {}), costInUse: both(is, h, { cost: half }), noCost: both(is, h, { cost: none }), spyWithDividends: both(is, h, { key: "div" }), matchedByBand: both(is, h, { match: true }), largeOnly: both(is, h, { keep: (r) => r.band === "large" }) };
      const y = new Map();
      for (const d of arm(is, h)) { const a = y.get(d.day.slice(0, 4)) ?? []; a.push(d); y.set(d.day.slice(0, 4), a); }
      o.byYear[h] = [...y].map(([year, a]) => ({ year, dates: a.length, d: r6(mean(a.map((x) => x.d))), g: r6(mean(a.map((x) => x.g))) }));
    }
  }
  const strictFrom = SMOKE ? dates[Math.floor(dates.length * 0.6)].day : B1.B1.confirmFrom;
  described.strict = Object.fromEntries(K.horizons.map((h) => [h, show(period(arm((r) => r.strict, h), h, "conf", SMOKE ? null : strictFrom))]));
  const verdict = judged.some((c) => c.verdict === "passed") ? (judged.every((c) => c.verdict === "passed") ? "passed" : "passed in part") : judged.every((c) => c.verdict === "too few to tell") ? "too few to tell" : "did not pass";
  save(outDir, "hold", B.IDS3.hold, {
    verdict, roundTrip: bands, data: { exportVersions: D.S.rep.exportVersions, companies: U.companies, decisionDates: dates.length, from: dates[0]?.day, to: dates.at(-1)?.day, lastClose: master.at(-1), companyDates: dates.reduce((a, d) => a + d.rows.length, 0), notRead },
    cells: judged, family: { m: fam.m, bar: fam.bar }, described, windows: tally,
  });
  log(verdict);
  for (const c of judged) log(`${c.arm} ${c.h}: ${c.verdict}: ${c.why}; d ${JSON.stringify(c.confirmation.d)} g ${JSON.stringify(c.confirmation.g)}`);
}

// ------------------------------------------------------------------ committed files only: the bound applied, and results.ts
const stored = (n) => { const f = here(`../research/buys3/${n}.json`); return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; };

/** The registered bound beside each stored result. No price is read. */
async function apply() {
  const f = stored("failed"), h = stored("hold"), { buys1Results: b1 } = await import("../src/lib/buys1/results.ts");
  const rev = JSON.parse(readFileSync(here("../research/buys2/revenue.json"), "utf8"));
  const all = b1.why.cells.find((c) => c.id === "all").confirmation, st = b1.strict;
  const rows = [
    ["Signal card BUY", 20, all.net, all.gap, K.costInUse, null], ["Stricter BUY", 20, st.confirmation.spy.mean, st.confirmation.any.mean, K.costInUse, null],
    ["Stricter BUY", 120, st.described[120].confirmation.spy.mean, st.described[120].confirmation.any.mean, K.costInUse, null],
    ...rev.cells.map((c) => ["Revenue growth speeding up", c.h, c.confirmation.d.mean, c.confirmation.g.mean, K.costInUse, "revenueBuy"]),
    ...(h?.cells ?? []).map((c) => [`${c.arm}, liquid companies`, c.h, c.confirmation.d.mean, c.confirmation.g.mean, h.roundTrip.mid, null]),
  ];
  const out = rows.map(([name, hh, net, gap, c, group]) => {
    const H = f.horizons[hh], g = H.groups.all, own = group ? H.groups[group] : null, base = gap == null ? null : net - gap;
    const level = (loss) => B.levelBound({ net, spy: H.spy, cost: c, h: hh, gone: (own ?? g).gone, goneLater: (own ?? g).goneOrNext250 }, loss);
    const A = level(1);
    return {
      name, h: hh, net: r6(net), gap: r6(gap), gone: g.gone, buyGone: own?.gone ?? null, worstA: r6(A.a), worstB: r6(A.b), lost55: r6(level(0.55).a), lost30: r6(level(0.3).a), bought25: r6(level(-0.25).a),
      gapWorst: r6(B.gapBound(gap, own ? own.gone : 2 * g.gone, g.gone, base, H.spy, c)), gapBest: r6(B.gapBound(gap, own ? own.gone : 0, g.gone, base, H.spy, c)), breakEvenMultiple: r4(B.breakEvenMultiple(gap, g.gone, base, H.spy, c)),
    };
  });
  writeFileSync(here("../research/buys3/bound.json"), JSON.stringify({ registerId: B.IDS3.failed, rows: out }, null, 1));
  console.table(out);
}

function results() {
  const [c, f, b, h] = ["cost", "failed", "base", "hold"].map(stored), bound = stored("bound");
  const pick = (x) => { const a = x.cells.find((y) => y.id === "all"), s = x.cells.find((y) => y.id === "strong"); return { all: a.confirmation, strong: s.stored.all, helps: x.cells.filter((y) => y.verdict === "helps").map((y) => y.id), hurts: x.cells.filter((y) => y.verdict === "hurts").map((y) => y.id), strict: x.strict && { verdict: x.strict.verdict, spy: x.strict.confirmation.spy, any: x.strict.confirmation.any }, formula: x.formula && { verdict: x.formula.verdict, broke: x.formula.broke, base: x.formula.base } }; };
  const small = b && { registerId: b.registerId, entrySha256: b.entrySha256, generatedAt: b.generatedAt, gate: b.gate, differs: b.differs, membership: b.membership, stored: pick(b.stored), companies: pick(b.companies), baseOnly: pick(b.baseOnly) };
  const line = (n, x) => `export const ${n}: Record<string, any> | null = ${JSON.stringify(x)};\n`;
  writeFileSync(here("../src/lib/buys3/results.ts"), `// Generated by scripts/buys3.mjs results from research/buys3/*.json (the Actions artifacts, unchanged). Do not edit by hand.\n/* eslint-disable */\n${line("buys3Cost", c)}${line("buys3Failed", f && { ...f, bound: bound?.rows ?? null })}${line("buys3Base", small)}${line("buys3Hold", h && (({ described: _d, ...x }) => x)(h))}`);
}

const [mode, a] = process.argv.slice(2);
const steps = { cost, failed, base, hold, apply, results };
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (steps[mode]) await steps[mode](a ?? "buys3-out");
else throw new Error("mode is one of cost, failed, base, hold, apply, results");
