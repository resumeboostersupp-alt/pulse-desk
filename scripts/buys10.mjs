// buys10 (accurate BUY ratings, round 10): are the figures the quality and value test will read right, and what will the
// loaded history cover? GitHub Actions only (.github/workflows/buys10-run.yml); store reads only, no market-data or SEC
// host. Reads NO return: no price after a decision date enters any figure here.
//
//   ... scripts/buys10.mjs inputs <out>   checks on every loaded company, and the study's own coverage among them
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as X from "./learn-wl-challenger.mjs";
import * as B from "../src/lib/learn/buys2.ts";
import * as I from "../src/lib/buys10/inputs.ts";
import { HISTORY_KEYS } from "../src/lib/filings/history.ts";
import { universe as listed } from "../src/lib/universe-data.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { load, scores, universe } from "./buys2.mjs";

const PARTS = process.env.LEARN_PARTS ?? "buys10-parts";
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const q = (xs, p) => { const a = [...xs].sort((x, y) => x - y); return a.length ? r4(a[Math.floor(p * (a.length - 1))]) : null; };
const quart = (xs) => ({ n: xs.length, p10: q(xs, 0.1), median: q(xs, 0.5), p90: q(xs, 0.9) });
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
    for (const k of ["endAfterFiled", "oldPeriod", "oldShares", "unitJump", "shareJump", "splitInShareChange"]) if (f[k]) (worst[k] ??= []).push([c.symbol, f[k]]);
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

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "inputs") inputs(a ?? "buys10-out");
else throw new Error("mode is inputs");
