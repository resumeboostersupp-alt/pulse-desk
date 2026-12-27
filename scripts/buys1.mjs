// buys1: the round's three history studies, registered and pushed before this script existed (registers
// 2026-12-27-buys1-signal-buy-why, -formula-attack and -strict-buy-history). GitHub Actions only
// (.github/workflows/buys1-run.yml); no market-data host is asked. The deployed stores are read once per run by
// scripts/learn-wl-challenger.mjs fetch (store reads only); raw rows stay in the runner and are deleted, and only
// aggregate results leave it.
//
//   node ... scripts/buys1.mjs run <out>
//   LEARN_SMOKE=1 LEARN_SMOKE_DAYS=2200 ... on made-up random walks (mechanics only; marked smoke)
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import * as Q from "../src/lib/learn/learn2.ts";
import * as N from "../src/lib/learn/learn8.ts";
import * as S6 from "../src/lib/ratings6/study.ts";
import * as B from "../src/lib/buys1/study.ts";
import { factsOf, indicatorRule, strongBuy, RULE } from "../src/lib/signals/asset-signal.ts";
import { F } from "../src/lib/learn/learn5.ts";
import { universe } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { buildRows as buildRows2 } from "./learn2-wl.mjs";
import { assemble } from "./learn3.mjs";
import { chanceMap } from "./learn5.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const HS = [5, 20, 60, 120];
const A = B.B1.attack;

function entryHash(id) {
  if (SMOKE) return "smoke";
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

const SECTOR = (() => {
  const m = new Map();
  for (const x of [...universe.markets, ...cheapUniverse.markets]) { const k = X.norm(x.s); if (!m.has(k) && x.sec) m.set(k, x.sec); }
  return m;
})();
const keyOf = (id, day) => `${X.norm(id)}|${day}`;
export const byKOf = (D) => { D.byK = D.dates.map(() => []); D.rows.k.forEach((k, i) => D.byK[k].push(i)); return D; };

/** The first own index after i whose close is more than 3x, or under a third of, the close before it. */
function nextJumps(c) {
  const out = new Int32Array(c.length).fill(2 ** 30);
  for (let i = c.length - 2; i >= 0; i--) { const r = c[i + 1] / c[i]; out[i] = r > S6.R6.jump || r < 1 / S6.R6.jump ? i + 1 : out[i + 1]; }
  return out;
}

/** Every eligible stock on every decision date: the rule's facts at that close and its net results after it. */
export function readDates(panel, Dc, lagMap) {
  const { master, spy } = panel;
  const spyBars = master.map((d, i) => ({ day: d, close: spy.c[i] }));
  const jumps = panel.series.map((s) => nextJumps(s.c));
  const left = { jump: 0, noLaterClose: 0, notRead: 0 };
  let differ = 0;
  const dates = Dc.dates.map(({ m, day }, k) => {
    const bench = spyBars.slice(Math.max(0, m - F.barsForRule + 1), m + 1);
    let s200 = 0;
    for (let i = m - 199; i <= m; i++) s200 += spy.c[i];
    let a = 0, b = 0;
    for (let i = m - 19; i <= m; i++) { const x = Math.log(spy.c[i] / spy.c[i - 1]); a += x; b += x * x; }
    const market = { above200: spy.c[m] > s200 / 200, up63: spy.c[m] > spy.c[m - 63], vol20: Math.sqrt(Math.max(0, b / 20 - (a / 20) ** 2) * 252) >= 0.2 };
    const rows = [];
    for (const i of Dc.byK[k]) {
      const q = Dc.rows.s[i], s = panel.series[q], t = s.at[m];
      const bars = [];
      for (let j = Math.max(0, t - F.barsForRule + 1); j <= t; j++) bars.push({ day: s.d[j], close: s.c[j], volume: s.v[j] });
      const f = factsOf(bars, "equity", bench);
      const r = f ? indicatorRule(f, bars.length) : null;
      if (!r) { left.notRead++; continue; }
      const c = [f.close > f.sma50, f.sma50 > f.sma200, f.macdUp === true, f.rsi >= RULE.rsiBuy[0] && f.rsi <= RULE.rsiBuy[1], f.rel3m > 0];
      const buy = r.reading === "buy";
      if (buy !== c.every(Boolean)) differ++;
      let x1 = 0, x2 = 0;
      for (let j = t - 62; j <= t; j++) { const x = Math.log(s.c[j] / s.c[j - 1]); x1 += x; x2 += x * x; }
      const net = {}, cost = W.costOf(s.c[t]);
      for (const h of HS) {
        const u = t + h;
        const ok = u < s.c.length && s.mi[u] >= 0 && s.mi[u] - m <= h + 3 && s.spy[u] > 0 && s.spy[t] > 0;
        const jump = ok && jumps[q][t] <= u;
        if (h === B.B1.h) { if (!ok) left.noLaterClose++; else if (jump) left.jump++; }
        net[h] = ok && !jump ? s.c[u] / s.c[t] - s.spy[u] / s.spy[t] - cost : NaN;
      }
      rows.push({ q, sym: X.norm(s.id), close: s.c[t], dv: S6.medDv(s.c, s.v, t), vol: Math.sqrt(Math.max(0, x2 / 63 - (x1 / 63) ** 2) * 252), volBand: 1, c, buy, strong: buy && strongBuy(f), fromHigh: f.fromHigh, chance120: lagMap.get(keyOf(s.id, day)) ?? null, lag: null, sector: SECTOR.get(X.norm(s.id)) ?? null, net });
    }
    const v = rows.map((r) => r.vol).sort((p, q) => p - q);
    const v1 = v[Math.floor(v.length / 3)], v2 = v[Math.floor((2 * v.length) / 3)];
    for (const r of rows) r.volBand = r.vol < v1 ? 0 : r.vol < v2 ? 1 : 2;
    const l = rows.map((r) => r.chance120).filter((x) => x != null).sort((p, q) => p - q);
    if (l.length >= 100 || (SMOKE && l.length)) {
      const lo = l[Math.floor(l.length * F.vetoShare)], hi = l[Math.floor(l.length * 0.8)];
      for (const r of rows) if (r.chance120 != null) r.lag = r.chance120 < lo ? 0 : r.chance120 >= hi ? 2 : 1;
    }
    if (k % 100 === 0) log(`read ${day}: ${rows.length} stocks, ${rows.filter((r) => r.buy).length} BUYs`);
    return { day, m, market, rows };
  });
  return { dates, left, differ };
}

// ------------------------------------------------------------------ the whole-register family (as ratings6)
export async function otherPs() {
  if (SMOKE) return Array.from({ length: 600 }, () => 1);
  const entries = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.filter((e) => e && typeof e.id === "string");
  const { verdictFor } = await import("../src/lib/test-ledger.ts");
  const el = await import("./edge-ledger.mjs");
  const edgeCells = await el.family();
  const inEdge = new Set(edgeCells.map((c) => c.registerId));
  const NOT_TRIED = new Set(["withdrawn", "void", "descriptive record"]);
  const SIX = new Set(["2026-12-21-learn8-edge-scan", "2026-12-20-learn3-event-family", "2026-12-22-ratings5-edge-family"]);
  const ps = edgeCells.map((c) => (Number.isFinite(c.p) ? c.p : 1));
  for (const e of entries) {
    if (inEdge.has(e.id) || e.id === "2026-12-14-m6-register-wide-fdr" || e.id.startsWith("2026-12-27-buys1-")) continue;
    let v = "see results file";
    try { v = (await verdictFor(e.id, entries)).verdict; } catch { /* counted as tried */ }
    if (NOT_TRIED.has(v)) continue;
    for (let k = 0; k < (SIX.has(e.id) ? 6 : 1); k++) ps.push(1);
  }
  // ratings5's one later p that counted (its results file), in place of one of its six ones
  const r5 = (await import("../src/lib/ratings5/edge-results.ts")).ratings5EdgeRun;
  const { CELLS5 } = await import("../src/lib/ratings5/edge.ts");
  for (const c of CELLS5) {
    const got = r5?.cells?.find((x) => x.id === c.id);
    if (got && got.later.n >= c.minLater && (got.later.mean ?? 0) > 0 && Number.isFinite(got.later.p)) ps[ps.lastIndexOf(1)] = got.later.p;
  }
  for (let k = 0; k < 10; k++) ps.push(1); // the attack's ten checks claim nothing
  return ps;
}

// ------------------------------------------------------------------ study 1: why the BUY has no skill
export function whyStats(dates, P) {
  const stored = dates.filter((d) => d.day >= P.stored.from && d.day <= P.stored.to);
  const cut = stored[Math.floor(stored.length / 2)]?.day ?? P.stored.to;
  const half1 = { from: P.stored.from, to: stored[Math.floor(stored.length / 2) - 1]?.day ?? P.stored.from }, half2 = { from: cut, to: P.stored.to };
  return B.cellsOf().map((cell) => {
    const at = (h, per) => B.cellStat(dates, cell, h, per);
    return {
      id: cell.id, group: cell.group, label: cell.label,
      discovery: at(20, P.D), confirmation: at(20, P.C), c1: at(20, P.C1), c2: at(20, P.C2),
      stored: { all: at(20, P.stored), firstHalf: at(20, half1), secondHalf: at(20, half2) },
      described: { 5: { discovery: at(5, P.D), confirmation: at(5, P.C) }, 60: { discovery: at(60, P.D), confirmation: at(60, P.C) } },
    };
  });
}

// ------------------------------------------------------------------ study 2: the attack
/** The formula's dates from this script's own rows: the pool, the tied-fair top ten's inputs, both chances needed. */
export function formulaDates(dates, chance, panel, lagMap) {
  const out = [];
  for (const d of dates) {
    const lags = d.rows.map((r) => lagMap.get(keyOf(panel.series[r.q].id, d.day)) ?? null);
    const sorted = lags.filter((x) => x != null).sort((a, b) => a - b);
    const cut = sorted[Math.floor(sorted.length * F.vetoShare)] ?? -Infinity;
    let both = false;
    const pool = [];
    d.rows.forEach((r, i) => {
      const p = chance.get(keyOf(panel.series[r.q].id, d.day)) ?? null;
      if (p == null || lags[i] == null) return;
      both = true;
      if (!r.buy || lags[i] < cut) return;
      pool.push({ sym: r.sym, chance: p, strong: r.strong ? 1 : 0, insiders: 0, ex: r.net, row: r });
    });
    if (both) out.push({ day: d.day, m: d.m, market: d.market, pool, all: d.rows });
  }
  return out;
}

const topFair = (pool) => N.fairTop(pool, 1, 0);
const nwOf = (xs, h = 20) => { const r = S6.nw6(xs, B.lagFor(h)); return { n: xs.length, mean: r6(r.mean), t: r6(r.t) }; };
const series = (ds, pick, h = 20) => ds.map((d) => ({ d, v: N.fairMean(pick(d), h) })).filter((x) => x.v != null && Number.isFinite(x.v));
const vals = (xs) => xs.map((x) => x.v);

export function attack(fd, pre) {
  const half = Math.floor(fd.length / 2);
  const report = fd.slice(half + F.purgeDates).filter((d) => d.pool.length >= F.minPool);
  const base = series(report, (d) => topFair(d.pool));
  const xs = vals(base), S = nwOf(xs);
  const checks = [];
  const add = (id, value, st, broke, note, h60 = null) => checks.push({ id, value: r6(value), mean: r6(st?.mean), t: r6(st?.t), broke, note, sixty: h60 });
  const at60 = (ds, pick) => nwOf(vals(series(ds, pick, 60)), 60);

  const drops = base.map((x, i) => ({ day: x.d.day, ...nwOf(xs.filter((_, j) => j !== i)) }));
  const w1 = drops.reduce((a, b) => ((b.t ?? -9) < (a.t ?? -9) ? b : a), drops[0]);
  add("B1", w1?.t, w1, B.weakStat(w1 ?? {}), `worst date to lose: ${w1?.day}; best date's own mean ${r6(Math.max(...xs))}`);

  const tops = base.map((x) => ({ d: x.d, top: topFair(x.d.pool) }));
  const add1 = new Map();
  for (const { top } of tops) { const f = top.filter((x) => Number.isFinite(x.ex[20])); const w = f.reduce((a, x) => a + x.w, 0); for (const x of f) add1.set(x.sym, (add1.get(x.sym) ?? 0) + (x.w * x.ex[20]) / w / tops.length); }
  const without = (syms) => (d) => topFair(d.pool.filter((x) => !syms.has(x.sym)));
  let w2 = null;
  for (const sym of add1.keys()) { const st = nwOf(vals(series(base.map((x) => x.d), without(new Set([sym]))))); if (!w2 || (st.t ?? -9) < (w2.t ?? -9)) w2 = st; }
  add("B2", w2?.t, w2, B.weakStat(w2 ?? {}), `${add1.size} different stocks ever in the top places`);
  const best3 = new Set([...add1].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]));
  const s3 = nwOf(vals(series(base.map((x) => x.d), without(best3))));
  add("B3", s3.t, s3, B.weakStat(s3), `the three together add ${r6([...best3].reduce((a, k) => a + add1.get(k), 0))} to the mean`, at60(report, without(best3)));

  const liquid = report.map((d) => ({ ...d, pool: d.pool.filter((x) => B.tradableRow(x.row)) })).filter((d) => d.pool.length >= F.minPool);
  const s4 = nwOf(vals(series(liquid, (d) => topFair(d.pool))));
  add("B4", s4.t, s4, B.weakStat(s4), `${s4.n} dates with 20 or more tradable BUYs, mean pool ${r6(mean(liquid.map((d) => d.pool.length)))}`, at60(liquid, (d) => topFair(d.pool)));

  // B5: random names of the same volatility fifth from the same pool
  const R = S6.mulberry(A.drawSeed);
  const sets = tops.map(({ d, top }) => {
    const pool = d.pool.filter((x) => Number.isFinite(x.ex[20])).sort((a, b) => a.row.vol - b.row.vol);
    const fifth = new Map(pool.map((x, i) => [x.sym, Math.min(4, Math.floor((5 * i) / pool.length))]));
    const by = [[], [], [], [], []];
    pool.forEach((x) => by[fifth.get(x.sym)].push(x.ex[20]));
    const entries = top.filter((x) => fifth.has(x.sym)).map((x) => [fifth.get(x.sym), x.w]);
    return { by, sure: entries.filter((e) => e[1] >= 1).map((e) => e[0]), shared: entries.filter((e) => e[1] < 1).map((e) => e[0]), places: Math.round(entries.filter((e) => e[1] < 1).reduce((a, e) => a + e[1], 0)) };
  });
  let reach = 0;
  const drawn = [];
  for (let p = 0; p < (SMOKE ? 100 : A.draws); p++) {
    const m = mean(sets.map((s) => {
      const bands = [...s.sure, ...Array.from({ length: s.places }, () => s.shared[Math.floor(R() * s.shared.length)])];
      return mean(bands.map((b) => s.by[b][Math.floor(R() * s.by[b].length)])) ?? 0;
    }));
    drawn.push(m);
    if (m >= S.mean) reach++;
  }
  const share5 = reach / drawn.length;
  add("B5", share5, { mean: mean(drawn), t: null }, share5 > A.drawBar, `mean of the matched draws ${r6(mean(drawn))}; the top's names by volatility fifth of the pool, calm to wild: ${[0, 1, 2, 3, 4].map((b) => r6(sets.reduce((a, s) => a + s.sure.filter((x) => x === b).length + (s.shared.length ? (s.places * s.shared.filter((x) => x === b).length) / s.shared.length : 0), 0) / sets.length)).join(", ")}`);

  const poolMean = (rows) => mean(rows.map((x) => x).filter(Number.isFinite));
  const vsPool = nwOf(base.map((x) => x.v - poolMean(x.d.pool.map((p) => p.ex[20]))));
  const vsAny = nwOf(base.map((x) => x.v - poolMean(x.d.all.map((p) => p.net[20]))));
  add("B6a", vsPool.t, vsPool, B.weakStat(vsPool), "against its own pool's mean");
  add("B6b", vsAny.t, vsAny, B.weakStat(vsAny), "against any eligible stock's mean");

  const boot = S6.blockBootShare(xs, A.bootBlock, SMOKE ? 500 : A.boot, S6.mulberry(A.bootSeed));
  add("B7", boot, null, !(boot != null && boot <= A.bootBar), `share of resampled means at or below 0; ${r6((xs.length * 5) / 20)} separate 20-session windows in the period`);

  const p8 = pre.filter((d) => d.pool.length >= F.minPool);
  const s8 = nwOf(vals(series(p8, (d) => topFair(d.pool))));
  const years = {};
  for (const x of series(p8, (d) => topFair(d.pool))) (years[x.d.day.slice(0, 4)] ??= []).push(x.v);
  const strongOnly = nwOf(vals(series(p8, (d) => N.fairTop(d.pool.map((x) => ({ ...x, chance: 0.5 })), 1, 0))));
  const chanceOnly = nwOf(vals(series(p8, (d) => N.fairTop(d.pool, 0, 0))));
  const pool8 = nwOf(p8.map((d) => poolMean(d.pool.map((x) => x.ex[20]))).filter((v) => v != null));
  const gap8 = nwOf(series(p8, (d) => topFair(d.pool)).map((x) => x.v - poolMean(x.d.pool.map((p) => p.ex[20]))));
  const liq8 = nwOf(vals(series(p8.map((d) => ({ ...d, pool: d.pool.filter((x) => B.tradableRow(x.row)) })).filter((d) => d.pool.length >= F.minPool), (d) => topFair(d.pool))));
  add("B8", s8.t, s8, B.weakStat(s8), `${s8.n} dates ${p8[0]?.day ?? "-"} to ${p8.at(-1)?.day ?? "-"}`, at60(p8, (d) => topFair(d.pool)));

  const h2 = Math.floor(base.length / 2);
  const parts = [["first half", base.slice(0, h2)], ["second half", base.slice(h2)], ["SPY up over 63 sessions", base.filter((x) => x.d.market.up63)], ["SPY down over 63 sessions", base.filter((x) => !x.d.market.up63)]]
    .map(([name, a], i) => ({ name, judged: i < 2 || a.length >= A.regimeMin, ...nwOf(vals(a)) }));
  add("B9", Math.min(...parts.filter((p) => p.judged).map((p) => p.mean ?? 0)), null, parts.some((p) => p.judged && !((p.mean ?? 0) > 0)), parts.map((p) => `${p.name} ${p.mean} (n ${p.n}${p.judged ? "" : ", printed only"})`).join("; "));

  const clip = (v) => Math.max(-A.clip, Math.min(A.clip, v));
  const s10 = nwOf(base.map((x) => N.fairMean(topFair(x.d.pool).map((y) => ({ w: y.w, ex: { 20: Number.isFinite(y.ex[20]) ? clip(y.ex[20]) : NaN } })), 20)));
  add("B10", s10.t, s10, B.weakStat(s10), "each name clipped to -50% and +50%");

  const places = tops.flatMap((x) => x.top.map((y) => [y.w, y.row]));
  const shareOf = (is) => r6(places.filter(([, r]) => is(r)).reduce((a, [w]) => a + w, 0) / places.reduce((a, [w]) => a + w, 0));
  const broke = checks.filter((c) => c.broke).map((c) => c.id);
  return {
    verdict: broke.length ? "fragile" : "holds under attack", broke, checks,
    base: { ...S, from: report[0]?.day ?? null, to: report.at(-1)?.day ?? null, sixty: at60(report, (d) => topFair(d.pool)), median: r6(S6.quantile6(xs, 0.5)), pool: r6(mean(report.map((d) => d.pool.length))) },
    dates: fd.length, places: { under5M: shareOf((r) => r.dv < 5e6), under20M: shareOf((r) => r.dv < 2e7), under5Dollars: shareOf((r) => r.close < 5), strong: shareOf((r) => r.strong) },
    failedShareToZero: r6(B.breakEvenShare(S.mean)),
    otherYears: { formula: s8, againstPool: gap8, pool: pool8, strongOnly, chanceOnly, liquidOnly: liq8, byYear: Object.entries(years).map(([year, a]) => ({ year, dates: a.length, mean: r6(mean(a)) })) },
    oneDateLeftOut: { lowestT: w1?.t ?? null, lowestMean: r6(Math.min(...drops.map((d) => d.mean))) },
  };
}

// ------------------------------------------------------------------ study 3: one stricter BUY
function strictStudy(dates, P) {
  const rule = (c) => (r, m) => B.meets(r, m, c.on);
  const tried = B.CANDIDATES.map((c) => ({ c, s: B.strictStat(dates, rule(c), 20, P.D) }));
  const chosen = B.chooseStrict(tried, SMOKE ? 10 : undefined);
  const plain = (r) => r.buy && B.tradableRow(r) && r.lag != null;
  const out = { tried: tried.map(({ c, s }) => ({ id: c.id, ...s })), chosen: chosen?.id ?? null, on: chosen?.on ?? null };
  if (!chosen) return out;
  const is = rule(chosen);
  const conf = B.strictStat(dates, is, 20, P.C), c1 = B.strictStat(dates, is, 20, P.C1), c2 = B.strictStat(dates, is, 20, P.C2);
  const years = [];
  for (const y of [...new Set(dates.map((d) => d.day.slice(0, 4)))]) { const s = B.strictStat(dates, is, 20, { from: `${y}-01-01`, to: `${y}-12-31` }); if (s.dates) years.push({ year: y, dates: s.dates, names: s.names, spy: s.spy.mean, any: s.any.mean, hit: s.hit, baseHit: s.baseHit }); }
  return {
    ...out, confirmation: conf, c1, c2, placebo: B.strictPlacebo(dates, is, 20, P.C, SMOKE ? 50 : undefined), years,
    described: Object.fromEntries([60, 120].map((h) => [h, { discovery: B.strictStat(dates, is, h, P.D), confirmation: B.strictStat(dates, is, h, P.C) }])),
    plainBuy: { discovery: B.strictStat(dates, plain, 20, P.D), confirmation: B.strictStat(dates, plain, 20, P.C) },
  };
}

// ------------------------------------------------------------------ the run
async function run(outDir) {
  const hashes = Object.fromEntries(Object.values(B.IDS_B1).map((id) => [id, entryHash(id)]));
  const others = await otherPs();
  log(`the register's other cells: ${others.length}`);
  const base = T.loadPanel();
  const Dh = byKOf(T.buildRows(base));
  log("champion h=20");
  const champ = T.horizon(Dh, 20);
  const champMap = chanceMap(Dh, base, champ);
  const pre = SMOKE ? null : X.readParts(process.env.LEARN_PARTS ?? "buys1-parts");
  const { panel, stores, rep } = assemble(true, pre, { versions: [4] });
  const Dc = byKOf(T.buildRows(panel));
  const D0 = Dc.dates[0].day, D9 = Dc.dates.at(-1).day;
  const mid = Dc.dates[Math.floor(Dc.dates.length * (SMOKE ? 0.6 : 0.5))].day, q3 = Dc.dates[Math.floor(Dc.dates.length * 0.8)].day;
  const P = SMOKE
    ? { D: { from: D0, to: mid }, C: { from: mid, to: D9 }, C1: { from: mid, to: q3 }, C2: { from: q3, to: D9 }, stored: { from: q3, to: D9 } }
    : { D: { from: D0, to: B.B1.discoveryTo }, C: { from: B.B1.confirmFrom, to: D9 }, C1: { from: B.B1.confirmFrom, to: B.B1.c1To }, C2: { from: "2024-02-01", to: D9 }, stored: { from: "2024-02-15", to: "2026-06-10" } };
  const caches = X.loadCaches(panel);
  const { extra } = X.makeExtra(panel, caches, stores, []);
  extra.market = null;
  if (SMOKE) extra.minNames = 30;
  const names = [...W.FEATURES, ...C.A1_STOCK, ...C.A2_STOCK];
  const kept = new Set(Q.INPUTS);
  const cols = [...W.FEATURES.map((f, a) => (kept.has(f) ? a : -1)), ...Q.INPUTS.filter((n) => !W.FEATURES.includes(n)).map((n) => { const a = names.indexOf(n); if (a < 0) throw new Error(`input ${n} not found`); return a; })];
  const Dl = byKOf(buildRows2(panel, extra, cols));
  log("laggard h=120, no gap between its halves (its family picked on dates to the end of discovery)");
  const all = (split) => ({ selection: { from: "1900-01-01", to: split }, report: { from: `${split}x`, to: "9999" } });
  const lg = T.horizon(Dl, 120, all(P.D.to));
  const lagMap = chanceMap(Dl, panel, lg);
  log("laggard h=120, as learn5 and learn8 walked it (the attack's BASE)");
  const lagMap8 = chanceMap(Dl, panel, T.horizon(Dl, 120));
  const { dates, left, differ } = readDates(panel, Dc, lagMap);
  if (differ) throw new Error(`the five conditions and the rule disagree on ${differ} rows: the run stops with no result`);
  const withLag = dates.filter((d) => d.rows.some((r) => r.lag != null));
  log(`read ${dates.length} dates ${dates[0].day} to ${dates.at(-1).day}; the 120-session chance on ${withLag.length} from ${withLag[0]?.day}; left out ${JSON.stringify(left)}`);

  // the attack: BASE on the stored dates, then the same recipe on dates before them
  log("refit h=20 on the clean panel (B8's chance)");
  const re = T.horizon(Dc, 20, all(P.D.to));
  re._key = champ._key; // the family the champion chose
  const reMap = chanceMap(Dc, panel, re);
  const beforeDay = SMOKE ? q3 : A.beforeDay;
  const mBefore = panel.master.findIndex((d) => d >= beforeDay);
  const fd = formulaDates(dates, champMap, panel, lagMap8);
  const preDates = formulaDates(dates.filter((d) => d.m + 20 < mBefore), reMap, panel, lagMap);
  const att = attack(fd, preDates);
  log(`attack: ${att.verdict} (${att.broke.join(", ")}); base ${JSON.stringify(att.base)}`);

  const cells = whyStats(dates, P);
  const strict = strictStudy(dates, P);
  const strictP = strict.confirmation ? Math.max(strict.confirmation.spy.p ?? 1, strict.confirmation.any.p ?? 1) : 1;
  const fam = B.adjusted(others, [...cells.map((c) => c.confirmation.p), strictP]);
  cells.forEach((c, i) => { c.bhAdjusted = r6(fam.adj[i]); c.verdict = B.cellVerdict(c.group, c.discovery, c.confirmation, c.c1, c.c2, fam.adj[i], SMOKE ? 10 : undefined); });
  if (strict.confirmation) { strict.bhAdjusted = r6(fam.adj.at(-1)); Object.assign(strict, B.strictVerdict(strict.confirmation, strict.c1, strict.c2, fam.adj.at(-1), strict.placebo, SMOKE ? 10 : undefined)); }
  else Object.assign(strict, { verdict: "too few to tell", why: "no candidate had enough discovery dates" });
  const allCell = B.cellsOf()[0];
  const res = {
    entries: hashes, generatedAt: new Date().toISOString(), smoke: SMOKE, periods: P, family: { m: fam.m },
    data: { exportVersions: rep.exportVersions, stocks: panel.series.length, dates: dates.length, from: dates[0].day, to: dates.at(-1).day, rows: dates.reduce((a, d) => a + d.rows.length, 0), buys: dates.reduce((a, d) => a + d.rows.filter((r) => r.buy).length, 0), leftOut: left, chance120From: withLag[0]?.day ?? null, chance120To: withLag.at(-1)?.day ?? null, champion: champ.chosen, laggard: lg.chosen },
    why: {
      registerId: B.IDS_B1.why, cells, helps: cells.filter((c) => c.verdict === "helps").map((c) => c.id), hurts: cells.filter((c) => c.verdict === "hurts").map((c) => c.id),
      byYear: [...new Set(dates.map((d) => d.day.slice(0, 4)))].map((y) => ({ year: y, ...B.cellStat(dates, allCell, 20, { from: `${y}-01-01`, to: `${y}-12-31` }) })),
    },
    attack: { registerId: B.IDS_B1.attack, ...att },
    strict: { registerId: B.IDS_B1.strict, ...strict },
  };
  mkdirSync(outDir, { recursive: true });
  const text = JSON.stringify(res);
  writeFileSync(`${outDir}/buys1-results.json`, text);
  writeFileSync(`${outDir}/results.ts`, `// Generated by scripts/buys1.mjs run (registers ${Object.values(B.IDS_B1).join(", ")}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const buys1Results: Record<string, any> | null = ${text};\n`);
  log(`done: helps ${res.why.helps.join(",") || "none"}; hurts ${res.why.hurts.join(",") || "none"}; attack ${att.verdict}; strict ${strict.chosen} ${strict.verdict}: ${strict.why}`);
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "run") await run(a ?? "buys1-out");
else throw new Error("mode is run");
