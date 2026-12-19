// learn1 stage 2: the winners and losers model's challengers A1 and A2 against the champion on the same rows, and the
// promotion rule. Register 2026-12-19-learn1-wl-challenger-a1-history, -a2-history and -promotion-rule (written before
// this script first ran on the data). GitHub Actions only (.github/workflows/learn1-challenger.yml); no market-data
// host is asked. A2 reads the deployed stores once through the site's job routes (store reads only); those raw rows
// stay in the runner and are deleted, and only aggregate results leave it.
//
//   LEARN_CHALLENGER=a1 node --max-old-space-size=12288 --experimental-strip-types scripts/learn-wl-challenger.mjs run <out>
//   LEARN_CHALLENGER=a2 SITE=... CRON_SECRET=... ... scripts/learn-wl-challenger.mjs fetch <parts-dir>
//   LEARN_CHALLENGER=a2 LEARN_PARTS=<parts-dir> ... scripts/learn-wl-challenger.mjs run <out>
//   ... scripts/learn-wl-challenger.mjs combine <out> <a1.json> <a2.json>   (writes wl-challenger-results.ts)
//   LEARN_SMOKE=1 [LEARN_SMOKE_PLANT=2] ... run on made-up random walks (LEARN_SMOKE_PLANT=2 plants an edge in dtc).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as C from "../src/lib/learn/wl-challengers.ts";
import * as T from "./learn-wl-train.mjs";
import { WORLD_SUFFIX } from "../src/lib/marketstack.ts";
import { argv } from "node:process";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const SMOKE = process.env.LEARN_SMOKE === "1";
const PLANT = process.env.LEARN_SMOKE_PLANT === "2";
const CH = process.env.LEARN_CHALLENGER ?? "a1";
// learn2 (register 2026-12-19-learn2-a2-rerun-fixed-export): A2 unchanged on the fixed export, foreign listings left out.
const RERUN = process.env.LEARN2_RERUN === "1";
const A2_RERUN_ID = "2026-12-19-learn2-a2-rerun-fixed-export";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const L = W.WL, S = C.SETTINGS;
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
export const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
export const dayOfNo = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);

function entryHash(id) {
  const reg = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

// ------------------------------------------------------------------ fetch (A2): the deployed stores, once
async function fetchParts(dir) {
  const site = process.env.SITE, secret = process.env.CRON_SECRET;
  if (!site || !secret) throw new Error("SITE and CRON_SECRET are needed");
  mkdirSync(dir, { recursive: true });
  const get = async (q, endOn404 = false) => {
    for (let tryNo = 1; tryNo <= 3; tryNo++) {
      const res = await fetch(`${site}/api/jobs?${q}`, { headers: { Authorization: `Bearer ${secret}` } });
      if (res.ok) return res;
      if (res.status === 404 && endOn404) return null;
      log(`${q}: ${res.status} (try ${tryNo})`);
      // A refusal is never retried with another client: the run stops (register: a partial store changes the inputs).
      if ([401, 403, 418, 429, 451].includes(res.status)) break;
      await new Promise((r) => setTimeout(r, 5000 * tryNo));
    }
    throw new Error(`${q} failed: the run stops with no result`);
  };
  const status = await (await get("catalysts5=status")).json();
  writeFileSync(`${dir}/c5-status.json`, JSON.stringify(status));
  log(`catalysts5 export: ${status.symbols} symbols in ${status.parts} parts ${JSON.stringify(status.bySource)}; stores ${JSON.stringify(status.stores)}`);
  for (let p = 0; p < status.parts; p++) {
    const buf = Buffer.from(await (await get(`catalysts5=part&part=${p}`)).arrayBuffer());
    writeFileSync(`${dir}/c5-${String(p).padStart(4, "0")}.json.gz`, buf);
    log(`catalysts5 part ${p + 1}/${status.parts}: ${(buf.length / 1e6).toFixed(2)} MB`);
  }
  for (let p = 0; ; p++) {
    const res = await get(`filings=export&part=${p}`, true);
    if (!res) { log(`filings export: ${p} parts`); break; }
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(`${dir}/fl-${String(p).padStart(4, "0")}.jsonl.gz`, buf);
    log(`filings part ${p + 1}: ${(buf.length / 1e6).toFixed(2)} MB`);
  }
}

// ------------------------------------------------------------------ the panel
export function finishPanel(series, spy) {
  const master = spy.d;
  const mIdx = new Map(master.map((d, i) => [d, i]));
  for (const s of series) {
    s.mi = Int32Array.from(s.d, (d) => mIdx.get(d) ?? -1);
    s.at = new Int32Array(master.length).fill(-1);
    s.mi.forEach((m, i) => { if (m >= 0) s.at[m] = i; });
    s.spy = Float64Array.from(s.mi, (m) => (m >= 0 ? spy.c[m] : NaN));
  }
  return { series, spy, master };
}

/** Master index of the first session on or after an ISO day (master.length when past the end). */
export function onOrAfter(master, day) {
  let lo = 0, hi = master.length;
  while (lo < hi) { const md = (lo + hi) >> 1; if (master[md] < day) lo = md + 1; else hi = md; }
  return lo;
}

export function readParts(dir) {
  const c5 = [], fl = [], versions = new Set();
  let status = null;
  for (const f of readdirSync(dir).sort()) {
    if (f === "c5-status.json") status = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
    else if (/^c5-\d+\.json\.gz$/.test(f)) { const b = JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")); versions.add(b.v ?? null); c5.push(...b.symbols); }
    else if (/^fl-\d+\.jsonl\.gz$/.test(f)) for (const line of gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8").split("\n")) if (line.trim()) fl.push(JSON.parse(line));
  }
  if (!status || !c5.length) throw new Error(`no catalysts5 export in ${dir}: the run stops with no result`);
  return { status, c5, fl, versions: [...versions] };
}

export function fakeStores(series) {
  const R = W.rng(99);
  const c5 = series.map((s) => ({ s: s.id, src: "cd", ind: `I${Math.floor(R() * 6)}`, d: [], c: [], v: null, ev: Array.from({ length: 6 }, () => [Math.round(Date.parse(s.d[Math.floor(R() * s.d.length)]) / 86_400_000), ["insider-buy", "earnings", "deal-financing", "halt"][Math.floor(R() * 4)]]), f4: [] }));
  const fl = series.flatMap((s) => [0.3, 0.6, 0.9].map((q) => ({ symbol: s.id, entry_session: s.d[Math.floor(q * s.d.length)], f: { fakeA: R(), fakeB: R() > 0.5 ? R() : null } })));
  return { status: { smoke: true }, c5, fl };
}

// ------------------------------------------------------------------ inputs
export function loadCaches(panel) {
  const { master } = panel;
  const finra = new Map(), sv = new Map(), earn = new Map();
  if (SMOKE) return { finra, sv, earn, files: { finra: 0, sv: 0, cal: 0 } };
  const fd = `${CACHE}explosive/finra/`, sd = `${CACHE}squeeze-shortvol/`, cd = `${CACHE}earnings-swing-nasdaq/`;
  const files = { finra: 0, sv: 0, cal: 0 };
  if (!existsSync(fd) || !existsSync(sd) || !existsSync(cd)) throw new Error("the FINRA, short-volume or earnings cache is missing: the run stops");
  for (const f of readdirSync(fd).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
    const j = JSON.parse(readFileSync(fd + f, "utf8"));
    const u = onOrAfter(master, j.date) + S.finraLag;
    files.finra++;
    for (const [k, r] of Object.entries(j.rows ?? {})) {
      const dtc = r?.[3];
      if (dtc == null || !(dtc >= 0) || dtc >= 999.99) continue;
      const chg = r[1] > 0 ? r[0] / r[1] - 1 : NaN;
      const s = norm(k);
      if (!finra.has(s)) finra.set(s, []);
      finra.get(s).push([u, dtc, chg]);
    }
  }
  for (const f of readdirSync(sd).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x))) {
    const j = JSON.parse(readFileSync(sd + f, "utf8"));
    if (!j.rows) continue;
    const m = master.indexOf(j.day);
    if (m < 0) continue;
    files.sv++;
    for (const [k, r] of Object.entries(j.rows)) {
      if (!(r?.[1] > 0)) continue;
      const s = norm(k);
      if (!sv.has(s)) sv.set(s, new Map());
      sv.get(s).set(m, r[0] / r[1]);
    }
  }
  for (const f of readdirSync(cd).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x))) {
    let j;
    try { j = JSON.parse(readFileSync(cd + f, "utf8")); } catch { continue; }
    const m = master.indexOf(f.slice(0, 10));
    if (m < 0) continue;
    files.cal++;
    for (const r of j.rows ?? []) {
      const s = norm(r.symbol ?? "");
      if (!s) continue;
      if (!earn.has(s)) earn.set(s, []);
      earn.get(s).push(m);
    }
  }
  for (const a of finra.values()) a.sort((x, y) => x[0] - y[0]);
  for (const a of earn.values()) a.sort((x, y) => x - y);
  return { finra, sv, earn, files };
}

function marketSeries(panel) {
  const { master, spy } = panel;
  const fund = (name) => {
    if (SMOKE) return new Float64Array(master.length).fill(NaN);
    const b = T.yahooBars(`${CACHE}below-line-swing-yahoo-${name}.json`, true);
    const out = new Float64Array(master.length).fill(NaN);
    if (!b) return out;
    const mIdx = new Map(master.map((d, i) => [d, i]));
    b.d.forEach((d, i) => { const m = mIdx.get(d); if (m != null) out[m] = b.c[i]; });
    return out;
  };
  const hyg = fund("HYG"), ief = fund("IEF"), tlt = fund("TLT");
  const n = master.length;
  const q = [new Float64Array(n).fill(NaN), new Float64Array(n).fill(NaN), new Float64Array(n).fill(NaN), new Float64Array(n).fill(NaN)];
  for (let m = 63; m < n; m++) {
    q[0][m] = spy.c[m] / spy.c[m - 63] - 1;
    let s1 = 0, s2 = 0;
    for (let i = m - 19; i <= m; i++) { const x = Math.log(spy.c[i] / spy.c[i - 1]); s1 += x; s2 += x * x; }
    q[1][m] = Math.sqrt(Math.max(0, s2 / 20 - (s1 / 20) ** 2) * 252);
    q[2][m] = Math.log(hyg[m] / ief[m]) - Math.log(hyg[m - 63] / ief[m - 63]);
    q[3][m] = tlt[m] / tlt[m - 63] - 1;
  }
  const used = { HYG: hyg.some(Number.isFinite), IEF: ief.some(Number.isFinite), TLT: tlt.some(Number.isFinite) };
  return { at: (m) => Float64Array.from(q, (s) => C.pastPercentile(s, m)), used };
}

export function makeExtra(panel, caches, stores, fundNames) {
  const { master } = panel;
  const mk = marketSeries(panel);
  const a2 = CH === "a2";
  const ev = new Map(), ind = new Map(), fund = new Map();
  if (a2) {
    for (const x of stores.c5) {
      const s = norm(x.s);
      ind.set(s, x.ind ?? null);
      const g = { ins: [], f4: [], fil: [], fin: [], str: [], halt: [] };
      for (const [dn, type] of x.ev ?? []) {
        const m = onOrAfter(master, dayOfNo(dn));
        if (type === "insider-buy") g.ins.push(m);
        else if (type === "deal-financing") g.fin.push(m);
        else if (type === "deal-strategic") g.str.push(m);
        else if (type === "halt") g.halt.push(m);
        else if (type !== "congress-buy") g.fil.push(m);
      }
      for (const dn of x.f4 ?? []) g.f4.push(onOrAfter(master, dayOfNo(dn)));
      for (const a of Object.values(g)) a.sort((p, q) => p - q);
      ev.set(s, g);
    }
    for (const r of stores.fl) {
      if (!r.symbol || !r.entry_session) continue;
      const s = norm(r.symbol);
      if (!fund.has(s)) fund.set(s, []);
      fund.get(s).push([onOrAfter(master, r.entry_session), r.f ?? {}]);
    }
    for (const a of fund.values()) a.sort((p, q) => p[0] - q[0]);
  }
  const nA1 = C.A1_STOCK.length, nA2 = a2 ? C.A2_STOCK.length + fundNames.length : 0;
  const coverage = new Map(); // decision master index -> [rows, finite count per fundamentals column]
  const stock = (s, t, m) => {
    const out = new Float64Array(nA1 + nA2).fill(NaN);
    const id = norm(s.id);
    // dvol20, volSurge, volTrend
    const dv = [];
    for (let i = t - 19; i <= t; i++) dv.push(s.c[i] * s.v[i]);
    dv.sort((a, b) => a - b);
    const med = (dv[9] + dv[10]) / 2;
    if (med > 0) out[0] = Math.log(med);
    const mv = (n) => { let x = 0; for (let i = t - n + 1; i <= t; i++) x += s.v[i]; return x / n; };
    const v5 = mv(5), v20 = mv(20), v60 = mv(60), v120 = t >= 119 ? mv(120) : NaN;
    if (v5 > 0 && v60 > 0) out[1] = Math.log(v5 / v60);
    if (v20 > 0 && v120 > 0) out[2] = Math.log(v20 / v120);
    // dtc, siChange
    const fr = caches.finra.get(id);
    if (fr) {
      let lo = 0, hi = fr.length;
      while (lo < hi) { const md = (lo + hi) >> 1; if (fr[md][0] <= m) lo = md + 1; else hi = md; }
      const r = fr[lo - 1];
      if (r && m - r[0] <= S.finraMaxAge) { out[3] = r[1]; out[4] = r[2]; }
    }
    if (SMOKE && PLANT) {
      const u = Math.min(s.c.length - 1, t + 20);
      out[3] = s.c[u] / s.c[t] - s.spy[u] / s.spy[t] + 0.02 * W.rng(t * 7919 + s.c.length)();
    }
    // svShare20, svShareChg (the day-late file: sessions m-20..m-1 only)
    const sv = caches.sv.get(id);
    if (sv) {
      let a = 0, na = 0, b = 0, nb = 0;
      for (let k = 1; k <= 20; k++) { const x = sv.get(m - k); if (x == null) continue; a += x; na++; if (k <= 5) { b += x; nb++; } }
      if (na >= 10) { out[5] = a / na; if (nb >= 3) out[6] = b / nb - a / na; }
    }
    // earnDrift, earnAge: the latest past report e with e+1 at or before m
    const ea = caches.earn.get(id);
    if (ea) {
      const k = C.lastAtOrBelow(ea, m - 1);
      const e = k >= 0 ? ea[k] : -1;
      if (e >= 1 && m - e <= S.earnWindow) {
        const i0 = s.at[e - 1], i1 = s.at[e + 1];
        if (i0 >= 0 && i1 >= 0 && i1 <= t) { out[7] = s.c[i1] / s.c[i0] - s.spy[i1] / s.spy[i0]; out[8] = m - e; }
      }
    }
    if (!a2) return out;
    const o = nA1;
    const g = ev.get(id);
    if (g) {
      out[o] = C.countIn(g.ins, m - 63, m);
      out[o + 1] = C.countIn(g.f4, m - 63, m);
      out[o + 2] = C.countIn(g.fil, m - 21, m);
      out[o + 3] = C.countIn(g.fin, m - 120, m) > 0 ? 1 : 0;
      out[o + 4] = C.countIn(g.str, m - 120, m) > 0 ? 1 : 0;
      out[o + 5] = C.countIn(g.halt, m - 63, m);
    }
    // indMom63 and indRel63 are filled by the date hook (o + 6, o + 7)
    const fu = fund.get(id);
    if (fu && fundNames.length) {
      let lo = 0, hi = fu.length;
      while (lo < hi) { const md = (lo + hi) >> 1; if (fu[md][0] <= m) lo = md + 1; else hi = md; }
      const r = fu[lo - 1];
      if (r && m - r[0] <= S.fundMaxAge) fundNames.forEach((name, q) => { const v = Number(r[1][name]); if (r[1][name] != null && Number.isFinite(v)) out[o + 8 + q] = v; });
    }
    return out;
  };
  const P0 = W.P;
  const date = a2 ? (m, ss, raw) => {
    const o = P0 + nA1;
    const own = ss.map((s) => { const t = s.at[m]; return t >= 63 ? s.c[t] / s.c[t - 63] - 1 : NaN; });
    const groups = new Map();
    ss.forEach((s, i) => { const g = ind.get(norm(s.id)); if (!g || !Number.isFinite(own[i])) return; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); });
    for (const idx of groups.values()) {
      if (idx.length < S.peersMin + 1) continue;
      const tot = idx.reduce((a, i) => a + own[i], 0);
      for (const i of idx) { const peer = (tot - own[i]) / (idx.length - 1); raw[i][o + 6] = peer; raw[i][o + 7] = own[i] - peer; }
    }
    if (fundNames.length) {
      const cnt = new Array(fundNames.length).fill(0);
      for (const r of raw) fundNames.forEach((_, q) => { if (Number.isFinite(r[o + 8 + q])) cnt[q]++; });
      coverage.set(m, [raw.length, cnt]);
    }
  } : null;
  return { extra: { stock, date, market: mk.at, minNames: a2 && !SMOKE ? S.minNamesA2 : 30 }, coverage, marketUsed: mk.used };
}

// ------------------------------------------------------------------ comparison pieces
function perDateLoss(D, h, part, key) {
  const { rows } = D;
  const by = new Map();
  for (const x of part) {
    const y = rows.ex[h][x.i] - W.costOf(rows.close[x.i]) > 0 ? 1 : 0;
    const q = Math.min(1 - 1e-6, Math.max(1e-6, x[key]));
    const l = y ? -Math.log(q) : -Math.log(1 - q);
    const c = by.get(x.k) ?? [0, 0];
    c[0] += l; c[1]++;
    by.set(x.k, c);
  }
  return new Map([...by].map(([k, [s, n]]) => [k, s / n]));
}

function chanceWith(fams, key, r) {
  const one = (f) => W.applyIsotonic(f.iso, W.scoreOf(f.model, r));
  if (key === "pL") return one(fams.logit);
  if (key === "pG") return one(fams.gbt);
  if (key === "pR") return one(fams.rank);
  return (one(fams.logit) + one(fams.gbt) + one(fams.rank)) / 3;
}

/** Permutation importance on the selection period: shuffle one input within each date, rescore, rise in log loss. */
function importance(D, h, res, names) {
  const { rows } = D;
  const sel = T.sample(res._selection.map((_, j) => j), S.importanceRows, S.importanceSeed).map((j) => res._selection[j]);
  const y = sel.map((x) => (rows.ex[h][x.i] - W.costOf(rows.close[x.i]) > 0 ? 1 : 0));
  const key = res._key, models = res._models;
  const base = W.logLoss(sel.map((x) => chanceWith(models[x.f], key, rows.ranks[x.i])), y);
  const byK = new Map();
  sel.forEach((x, j) => { if (!byK.has(x.k)) byK.set(x.k, []); byK.get(x.k).push(j); });
  const R = W.rng(S.importanceSeed + h);
  const out = [];
  for (let a = 0; a < names.length; a++) {
    const p = new Float64Array(sel.length);
    for (const js of byK.values()) {
      const perm = [...js];
      for (let i = perm.length - 1; i > 0; i--) { const k = Math.floor(R() * (i + 1)); [perm[i], perm[k]] = [perm[k], perm[i]]; }
      js.forEach((j, q) => {
        const r = Float64Array.from(rows.ranks[sel[j].i]);
        r[a] = rows.ranks[sel[perm[q]].i][a];
        p[j] = chanceWith(models[sel[j].f], key, r);
      });
    }
    out.push({ input: names[a], rise: r6(W.logLoss(p, y) - base) });
  }
  return { rows: sel.length, baseLogLoss: r6(base), inputs: out.sort((x, z) => (z.rise ?? 0) - (x.rise ?? 0)) };
}

const modelPasses = (rep) => Boolean(rep.spreadAboveCosts && rep.auc > 0.5 && rep.brier < rep.brierBase);

function compare(Dc, Dh, h, names) {
  log(`h=${h}: challenger walk`);
  const ch = T.horizon(Dc, h);
  log(`h=${h}: champion on the same rows`);
  const cp = T.horizon(Dh, h);
  const lc = perDateLoss(Dc, h, ch._report, ch._key), lh = perDateLoss(Dh, h, cp._report, cp._key);
  const ks = [...lc.keys()].filter((k) => lh.has(k)).sort((a, b) => a - b);
  const nw = W.neweyWest(ks.map((k) => lh.get(k) - lc.get(k)), Math.max(1, Math.ceil(h / L.step) - 1));
  const imp = importance(Dc, h, ch, names);
  log(`h=${h}: challenger ${ch.chosen} AUC ${ch.report.auc} net ${JSON.stringify(ch.report.spreadAfterCosts)}; champion ${cp.chosen} AUC ${cp.report.auc}; gain ${r6(nw.mean)} t ${r4(nw.t)}`);
  const { final: _f, ...cpLean } = cp;
  return {
    h,
    challenger: ch,
    championSameRows: { chosen: cpLean.chosen, selection: cpLean.selection, cuts: cpLean.cuts, report: { ...cpLean.report, families: undefined, curve: undefined } },
    passes: modelPasses(ch.report),
    gain: { mean: r6(nw.mean), t: r4(nw.t), dates: ks.length },
    importance: imp,
  };
}

async function run(outDir) {
  const id = CH === "a2" ? (RERUN ? A2_RERUN_ID : C.A2_ID) : C.A1_ID;
  const hash = SMOKE ? "smoke" : entryHash(id);
  if (!SMOKE) entryHash(C.PROMOTION_ID);
  const base = T.loadPanel();
  let stores = null, fundNames = [];
  const depth = { replaced: 0, added: 0, ...(RERUN ? { foreignLeftOut: 0 } : {}) };
  let series = base.series;
  if (CH === "a2") {
    stores = SMOKE ? fakeStores(series) : readParts(process.env.LEARN_PARTS ?? "learn1-parts");
    const byId = new Map(series.map((s, j) => [norm(s.id), j]));
    if (RERUN && !SMOKE) {
      const old = stores.c5.filter((x) => !x.foreign && /\.([A-Z]{2,5})$/.test(String(x.s).toUpperCase()) && String(x.s).toUpperCase().split(".").pop() in WORLD_SUFFIX);
      if (old.length) throw new Error(`the export is the old one (${old.length} foreign listings not marked): the run stops with no result`);
    }
    for (const x of stores.c5) {
      if (x.src !== "ms" || !x.d?.length) continue;
      if (RERUN && x.foreign) { depth.foreignLeftOut++; continue; }
      const s = { id: x.s, d: x.d.map(dayOfNo), c: Float64Array.from(x.c), v: Float64Array.from(x.v ?? [], (q) => (q > 0 ? q : 0)) };
      if (s.v.length !== s.d.length) s.v = new Float64Array(s.d.length);
      const j = byId.get(norm(x.s));
      if (j == null) { series.push(s); depth.added++; }
      else if (s.d.length > series[j].d.length) { series[j] = s; depth.replaced++; }
    }
    const names = new Set();
    for (const r of stores.fl) for (const [k, v] of Object.entries(r.f ?? {})) if (typeof v === "number" && Number.isFinite(v)) names.add(k);
    fundNames = [...names].sort();
    log(`A2: Marketstack series replaced ${depth.replaced}, added ${depth.added}; filings rows ${stores.fl.length}; numeric fundamentals ${fundNames.length}`);
  }
  const panel = finishPanel(series, base.spy);
  const caches = loadCaches(panel);
  log(`caches: ${JSON.stringify(caches.files)}; FINRA names ${caches.finra.size}; short-volume names ${caches.sv.size}; earnings names ${caches.earn.size}`);
  const { extra, coverage, marketUsed } = makeExtra(panel, caches, stores, fundNames);
  const D = T.buildRows(panel, extra);
  if (D.dates.length < 100) throw new Error(`only ${D.dates.length} decision dates: the run stops with no result`);
  D.byK = D.dates.map(() => []);
  D.rows.k.forEach((k, i) => D.byK[k].push(i));
  let names = [...W.FEATURES, ...C.A1_STOCK, ...(CH === "a2" ? [...C.A2_STOCK, ...fundNames.map((f) => `fund:${f}`)] : []), ...C.A1_MARKET];
  // Fundamentals kept only where present on at least 30% of the selection period's rows (h=20's period; decided before any scoring).
  let fundKept = [], fundDropped = [];
  if (fundNames.length) {
    const first = L.firstTrainDates + Math.ceil((2 * 20) / L.step) + 2;
    const held = D.dates.slice(first);
    const sel = held.slice(0, Math.floor(held.length / 2));
    let rowsN = 0;
    const cnt = new Array(fundNames.length).fill(0);
    for (const d of sel) { const c = coverage.get(d.m); if (!c) continue; rowsN += c[0]; c[1].forEach((x, q) => { cnt[q] += x; }); }
    const keep = fundNames.map((_, q) => rowsN > 0 && cnt[q] / rowsN >= S.fundCoverage);
    fundKept = fundNames.filter((_, q) => keep[q]).map((f, q) => ({ name: f, coverage: r4(cnt[fundNames.indexOf(f)] / rowsN) }));
    fundDropped = fundNames.filter((_, q) => !keep[q]).map((f) => ({ name: f, coverage: rowsN ? r4(cnt[fundNames.indexOf(f)] / rowsN) : 0 }));
    const off = W.P + C.A1_STOCK.length + C.A2_STOCK.length;
    const drop = new Set(fundNames.map((_, q) => (keep[q] ? -1 : off + q)).filter((x) => x >= 0));
    if (drop.size) {
      D.rows.ranks = D.rows.ranks.map((r) => Float32Array.from([...r].filter((_, a) => !drop.has(a))));
      names = names.filter((_, a) => !drop.has(a));
    }
    log(`fundamentals kept ${fundKept.length}, dropped ${fundDropped.length}`);
  }
  D.rows.ranks = D.rows.ranks.map((r) => (r instanceof Float32Array ? r : Float32Array.from(r)));
  const Dh = { ...D, rows: { ...D.rows, ranks: D.rows.ranks.map((r) => r.subarray(0, W.P)) } };
  const horizons = L.horizons.map((h) => compare(D, Dh, h, names));
  const res = {
    registerId: id,
    entrySha256: hash,
    challenger: CH,
    smoke: SMOKE,
    generatedAt: new Date().toISOString(),
    inputs: names,
    data: {
      stocks: panel.series.length,
      from: D.dates[0]?.day ?? null,
      to: D.dates.at(-1)?.day ?? null,
      decisionDates: D.dates.length,
      rows: D.rows.k.length,
      caches: caches.files,
      marketSeries: marketUsed,
      survivorsOnly: true,
      ...(CH === "a2" ? { stores: stores.status, exportVersions: stores.versions ?? null, marketstack: depth, filingsRows: stores.fl.length, fundamentalsKept: fundKept, fundamentalsDropped: fundDropped } : {}),
    },
    horizons,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/${CH}${RERUN ? "-rerun" : ""}.json`, JSON.stringify(res, T.hidden));
  log("done");
}

function combine(outDir, files) {
  const runs = files.map((f) => JSON.parse(readFileSync(f, "utf8")));
  const arms = runs.flatMap((r) => r.horizons.map((x) => ({ challenger: r.challenger, h: x.h, passes: x.passes, gain: x.gain, reportLogLoss: x.challenger.report.logLoss })));
  const cells = C.promotion(arms);
  const out = {
    promotionId: C.PROMOTION_ID,
    promotionSha256: runs.some((r) => r.smoke) ? "smoke" : entryHash(C.PROMOTION_ID),
    smoke: runs.some((r) => r.smoke),
    generatedAt: new Date().toISOString(),
    runs: Object.fromEntries(runs.map((r) => [r.challenger, r])),
    promotion: cells,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    `${outDir}/wl-challenger-results.ts`,
    `// Generated by scripts/learn-wl-challenger.mjs combine (registers ${C.A1_ID}, ${C.A2_ID}, ${C.PROMOTION_ID}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const wlChallengers: Record<string, any> | null = ${JSON.stringify(out)};\n`,
  );
  for (const c of cells) log(`h=${c.h}: promoted ${c.promoted ?? "none"}: ${c.why}`);
}

const [mode, a, ...rest] = process.argv.slice(2);
if (!(argv[1] && fileURLToPath(import.meta.url) === argv[1])) { /* imported (learn2): no command */ }
else if (mode === "fetch") await fetchParts(a ?? "learn1-parts");
else if (mode === "run") await run(a ?? "learn1-out");
else if (mode === "combine") combine(a ?? "learn1-out", rest);
else throw new Error("mode is one of fetch, run, combine");
