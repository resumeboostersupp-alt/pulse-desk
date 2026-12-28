// buys5 (accurate BUY ratings, round 5): do companies that file a report 5 or more days earlier, or later, than a year
// before go on to beat, or trail, SPY and equally tradable companies? Register 2026-12-28-buys5-filing-day-shift,
// written and pushed before this script. GitHub Actions only (.github/workflows/buys5-run.yml); no market-data or SEC
// host is asked; raw rows stay in the runner and are deleted.
//
//   ... scripts/buys5.mjs counts <out>   events, coverage and the shift's spread by year; reads no return
//   ... scripts/buys5.mjs score <out>    the one scoring; stops unless research/buys5/counts.json is in and agrees
//   LEARN_SMOKE=1 LEARN_SMOKE_DAYS=2200 ... on made-up random walks (mechanics only; marked smoke)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as W from "../src/lib/learn/wl-model.ts";
import * as S from "../src/lib/buys5/study.ts";
import { adjusted } from "../src/lib/buys1/study.ts";
import { rowsFromJson } from "../src/lib/revgrowth-history.ts";
import * as T from "./learn-wl-train.mjs";
import * as X from "./learn-wl-challenger.mjs";
import { assemble } from "./learn3.mjs";
import { otherPs } from "./buys1.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SMOKE = process.env.LEARN_SMOKE === "1";
const PARTS = process.env.LEARN_PARTS ?? "buys5-parts";
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const COUNTS = here("../research/buys5/counts.json");
const K = S.B5;
/** The periods; made-up data has its own dates. */
const P = SMOKE ? { dFrom: "2022-12-15", dTo: "2025-12-31", cFrom: "2026-01-02" } : { dFrom: K.discoveryFrom, dTo: K.discoveryTo, cFrom: K.confirmFrom };
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const tidy = (x) => (typeof x === "number" ? (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null) : Array.isArray(x) ? x.map(tidy) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, tidy(v)])) : x);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function entryHash() {
  if (SMOKE) return "smoke";
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === S.ID5);
  if (!e) throw new Error(`register entry ${S.ID5} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

// ------------------------------------------------------------------ data
function load() {
  const pre = SMOKE ? null : X.readParts(PARTS);
  const A = SMOKE ? assemble(true) : assemble(true, pre, { versions: [4] });
  const { panel, stores } = A, { master, series } = panel;
  const cikOf = new Map();
  if (SMOKE) series.forEach((s, i) => cikOf.set(X.norm(s.id), String(i + 1)));
  else for (const r of stores.fl) if (r.symbol && r.cik) cikOf.set(X.norm(r.symbol), String(Number(r.cik)));
  // splits dated after a session, to undo them in the stored close (the traded-close addendum), as scripts/buys2.mjs
  const splits = new Map();
  for (const x of stores.c5) {
    if (x.foreign || !x.sf || !x.d?.length) continue;
    const a = [];
    x.d.forEach((dn, i) => { const f = Number(x.sf[i]); if (f > 0 && f !== 1) a.push([X.dayOfNo(dn), f]); });
    splits.set(X.norm(x.s), a);
  }
  // each session's open over its close, from the stored charts that have both (2021-12 on; entry at the open, described only)
  const mAt = new Map(master.map((d, i) => [d, i]));
  const ratios = (res) => {
    const q = res?.indicators?.quote?.[0], ts = res?.timestamp, off = Number(res?.meta?.gmtoffset ?? 0);
    const out = new Float32Array(master.length).fill(NaN);
    if (!q?.open || !q?.close || !Array.isArray(ts)) return out;
    ts.forEach((t, i) => { const m = mAt.get(new Date((t + off) * 1000).toISOString().slice(0, 10)), r = q.close[i] / q.open[i]; if (m != null && r > 1 / 3 && r < 3) out[m] = r; });
    return out;
  };
  let spyRaw = null;
  if (!SMOKE) {
    for (const s of series) {
      try {
        const res = JSON.parse(readFileSync(`${CACHE}cheap-stocks-yahoo-${s.id}.json`, "utf8"))?.chart?.result?.[0], id = X.norm(s.id);
        s.oc = ratios(res);
        if (splits.has(id)) continue;
        const off = Number(res?.meta?.gmtoffset ?? 0), a = [];
        for (const q of Object.values(res?.events?.splits ?? {})) { const f = Number(q.numerator) / Number(q.denominator); if (f > 0 && Number.isFinite(f) && f !== 1) a.push([new Date((Number(q.date) + off) * 1000).toISOString().slice(0, 10), f]); }
        splits.set(id, a);
      } catch { /* no chart file: no open and no stored split */ }
    }
    // SPY without dividends: the learn export's own SPY closes (splits only); null when it holds none (then not reported).
    // The runner's SPY chart has no opens, so entry at the open is read against other companies only, where SPY cancels out.
    const y = stores.c5.find((x) => x.s === "SPY" && !x.foreign);
    if (y) { const at = new Map(y.d.map((dn, i) => [X.dayOfNo(dn), y.c[i]])); spyRaw = Float64Array.from(master, (d) => at.get(d) ?? NaN); }
    log(`SPY without dividends: ${y ? `${y.src}, ${y.d.length} closes` : "none stored"}; charts with opens: ${series.filter((s) => s.oc?.some((x) => x > 0)).length}`);
  }
  else { spyRaw = panel.spy.c; const R = W.rng(12); for (const s of series) s.oc = Float32Array.from(master, () => 0.99 + 0.02 * R()); }
  // the acceptance times of each company's first 10-Q or 10-K for a period
  const filers = new Map();
  if (SMOKE) {
    const R = W.rng(11);
    for (const cik of cikOf.values()) { const t = []; let m = 5 + Math.floor(R() * 60); for (; m < master.length; m += 63) t.push(`${master[Math.min(master.length - 1, m + Math.floor(R() * 12))]}T${R() > 0.5 ? "08" : "17"}:10:00Z`); filers.set(cik, { stopped: R() > 0.8, t }); }
  } else {
    const files = readdirSync(PARTS).filter((f) => /^rg-\d+\.json\.gz$/.test(f)).sort();
    if (files.length !== 32) throw new Error(`${files.length} of 32 revenue groups: the run stops with no result`);
    for (const f of files) for (const c of rowsFromJson(gunzipSync(readFileSync(`${PARTS}/${f}`)).toString("utf8"))) filers.set(String(Number(c.cik)), { stopped: c.stopped, t: c.rows.map((r) => r.t) });
  }
  for (const c of filers.values()) { c.t.sort(); c.shifts = S.shiftsOf(c.t); }
  log(`panel ${series.length} series, ${master[0]} to ${master.at(-1)}; filings companies ${cikOf.size}; filers ${filers.size}, filings ${[...filers.values()].reduce((a, c) => a + c.t.length, 0)}`);

  // tradable companies, every session
  const companies = series.filter((s) => cikOf.has(X.norm(s.id)));
  const byM = master.map(() => []);
  const fromM = master.findIndex((d) => d >= P.dFrom);
  companies.forEach((s, q) => {
    const sp = (splits.get(X.norm(s.id)) ?? []).slice().sort((a, b) => (a[0] < b[0] ? 1 : -1));
    const later = new Float64Array(s.d.length);
    for (let i = s.d.length - 1, k = 0, f = 1; i >= 0; i--) { while (k < sp.length && sp[k][0] > s.d[i]) f *= sp[k++][1]; later[i] = f; }
    s.nj = new Int32Array(s.c.length + 1).fill(s.c.length + 9);
    for (let i = s.c.length - 1; i >= 1; i--) { const x = s.c[i] / s.c[i - 1]; s.nj[i - 1] = x > K.jump || x < 1 / K.jump ? i : s.nj[i]; }
    s.ok = new Map(); // session -> position in that session's list
    for (let t = W.WINDOW - 1; t < s.c.length; t++) {
      const m = s.mi[t];
      if (m < fromM || m < 0 || s.mi[t - (W.WINDOW - 1)] < m - (W.WINDOW - 1) - 10 || s.c[t] * later[t] < K.minClose) continue;
      const dv = T.medianDollarVol(s, t);
      if (!(dv >= (SMOKE ? 0 : K.minDollarVol))) continue;
      s.ok.set(m, byM[m].length); byM[m].push({ q, dv });
    }
  });
  const third = byM.map((a) => S.thirds(a.map((x) => x.dv)));
  log(`tradable companies ${companies.filter((s) => s.ok.size).length}; company-sessions ${byM.reduce((a, x) => a + x.length, 0)}`);
  return { A, panel, companies, cikOf, filers, byM, third, spyRaw, fromM };
}

/** Every event of tradable companies at one cut-off: { m, q, arm, pandemic }. */
function events(D, cut = K.cut, pandemic = false) {
  const out = [];
  D.companies.forEach((s, q) => {
    const c = D.filers.get(D.cikOf.get(X.norm(s.id)));
    if (!c) return;
    const seen = new Set();
    for (const x of c.shifts) {
      const arm = S.armOf(x.shift, cut);
      if (!arm || (x.pandemic && !pandemic)) continue;
      const m = S.entryIndex(D.panel.master, x.t);
      if (!s.ok.has(m) || seen.has(`${arm}${m}`)) continue;
      seen.add(`${arm}${m}`); out.push({ m, q, arm, shift: x.shift });
    }
  });
  return out;
}

// ------------------------------------------------------------------ counts (no return)
function countsOf(D) {
  const { master } = D.panel, years = new Map();
  const Y = (y) => years.get(y) ?? years.set(y, { companies: 0, sessions: 0, checked: 0, filed: 0, compared: 0, EARLY: 0, LATE: 0, other: 0, pandemicLeftOut: 0 }).get(y);
  D.byM.forEach((a, m) => { if (m >= D.fromM && a.length) { const c = Y(master[m].slice(0, 4)); c.companies += a.length; c.sessions++; } });
  const mOf = new Map();
  for (const [cik, c] of D.filers) mOf.set(cik, { all: c.t.map((t) => S.entryIndex(master, t)), cmp: c.shifts.map((x) => S.entryIndex(master, x.t)) });
  for (let m = D.fromM; m < master.length; m += 21) for (const { q } of D.byM[m]) {
    const c = Y(master[m].slice(0, 4)), f = mOf.get(D.cikOf.get(X.norm(D.companies[q].id)));
    const has = (xs) => xs?.some((k) => k <= m && m - k <= 100) ?? false;
    c.checked++; if (has(f?.all)) c.filed++; if (has(f?.cmp)) c.compared++;
  }
  const shifts = [];
  D.companies.forEach((s) => { for (const x of D.filers.get(D.cikOf.get(X.norm(s.id)))?.shifts ?? []) { const m = S.entryIndex(master, x.t); if (!s.ok.has(m)) continue; const c = Y(master[m].slice(0, 4)); if (x.pandemic) { c.pandemicLeftOut++; continue; } shifts.push(x.shift); c[S.armOf(x.shift) ?? "other"]++; } });
  shifts.sort((a, b) => a - b);
  const pc = (p) => shifts[Math.floor(p * (shifts.length - 1))];
  const ev = events(D), blocks = {};
  for (const arm of S.ARMS) for (const h of K.horizons) {
    const mine = perCompany(ev.filter((e) => e.arm === arm), h).map((e) => ({ m: e.m, d: 0, g: 0 }));
    const b = (from, to) => S.eventBlocks(mine.filter((e) => master[e.m] >= from && e.m + h < master.length && master[e.m + h] <= to), "d", h, master.findIndex((d) => d >= from)).length;
    blocks[`${arm} ${h}`] = { discovery: b(P.dFrom, P.dTo), confirmation: b(P.cFrom, "9999") };
  }
  // failed companies, from the filings alone
  const priced = new Set([...D.cikOf].filter(([id]) => D.panel.series.some((s) => X.norm(s.id) === id)).map(([, c]) => c)), sv = {};
  for (const [cik, c] of D.filers) for (const x of c.shifts) {
    if (x.pandemic || x.t < P.dFrom) continue;
    const a = (sv[S.armOf(x.shift) ?? "other"] ??= [0, 0, 0]);
    a[0]++; if (c.stopped) a[1]++; if (!priced.has(cik)) a[2]++;
  }
  return {
    registerId: S.ID5, entrySha256: entryHash(), smoke: SMOKE, generatedAt: new Date().toISOString(), returnsRead: false, from: master[D.fromM], to: master.at(-1),
    events: Object.fromEntries(S.ARMS.map((a) => [a, ev.filter((e) => e.arm === a).length])), eventsTo2025: Object.fromEntries(S.ARMS.map((a) => [a, ev.filter((e) => e.arm === a && master[e.m] <= "2025-12-31").length])),
    shift: { n: shifts.length, p1: pc(0.01), p5: pc(0.05), p25: pc(0.25), p50: pc(0.5), p75: pc(0.75), p95: pc(0.95), p99: pc(0.99) }, blocks,
    byYear: [...years].sort().map(([year, c]) => ({ year, companiesASession: c.companies / c.sessions, filedInLast100Sessions: c.filed / c.checked, comparedWithAYearBefore: c.compared / c.checked, EARLY: c.EARLY, LATE: c.LATE, neither: c.other, pandemicLeftOut: c.pandemicLeftOut })),
    survivorship: Object.fromEntries(Object.entries(sv).map(([k, [n, s, p]]) => [k, { filings: n, laterStoppedFiling: s / n, noPriceSeries: p / n }])),
  };
}

/** Events with one still held left out, company by company. */
function perCompany(ev, h) {
  const by = new Map();
  for (const e of ev) { const a = by.get(e.q); if (a) a.push(e); else by.set(e.q, [e]); }
  return [...by.values()].flatMap((a) => S.spaced(a, h));
}

// ------------------------------------------------------------------ scoring
function outcomes(D) {
  const { spy, master } = D.panel;
  /** Gross return and SPY's over h sessions from the close (or the open) of session m; null when the window is left out. */
  const one = (q, m, h, at, why = null) => {
    const s = D.companies[q], t = s.at[m], u = t + h, miss = (k) => { if (why) why[k]++; return null; };
    if (t < 0 || m + h >= master.length) return miss("open");
    if (u >= s.c.length || s.mi[u] < 0 || s.mi[u] - m > h + 3) return miss("ended");
    if (s.nj[t] <= u) return miss("jump");
    const e = s.mi[u];
    let r = s.c[u] / s.c[t], b = (at === "raw" ? D.spyRaw[e] / D.spyRaw[m] : spy.c[e] / spy.c[m]);
    if (at === "open") { const x = s.oc?.[m]; if (!(x > 0)) return null; r *= x; }
    const net = r - b - K.cost;
    return Number.isFinite(net) ? net : miss("ended");
  };
  const memo = new Map();
  const base = (m, h, at) => {
    const key = `${at}|${h}|${m}`;
    let x = memo.get(key);
    if (!x) {
      const sum = [0, 0, 0], n = [0, 0, 0], hit = [0, 0, 0];
      D.byM[m].forEach(({ q }, i) => { const v = one(q, m, h, at); if (v == null) return; const k = D.third[m][i]; sum[k] += v; n[k]++; if (v > 0) hit[k]++; });
      memo.set(key, (x = sum.map((s, k) => (n[k] >= 10 ? { mean: s / n[k], hit: hit[k] / n[k] } : null))));
    }
    return x;
  };
  return { one, base };
}

function read(D, O, evs, h, at = "close", why = null) {
  const out = [];
  for (const e of evs) {
    const net = O.one(e.q, e.m, h, at, why);
    if (net == null) continue;
    const k = D.third[e.m][D.companies[e.q].ok.get(e.m)], b = O.base(e.m, h, at)[k];
    if (b) out.push({ m: e.m, q: e.q, k, d: net, g: net - b.mean, hit: net > 0 ? 1 : 0, baseHit: b.hit });
  }
  return out;
}

async function score(outDir) {
  if (!SMOKE && !existsSync(COUNTS)) throw new Error("research/buys5/counts.json is missing: counts come before returns");
  const D = load(), { master } = D.panel, now = countsOf(D);
  if (!SMOKE) {
    const kept = JSON.parse(readFileSync(COUNTS, "utf8"));
    if (kept.entrySha256 !== now.entrySha256) throw new Error("the register entry changed since the counts: the run stops with no result");
    for (const a of S.ARMS) if (Math.abs(now.eventsTo2025[a] / kept.eventsTo2025[a] - 1) > 0.01) throw new Error(`${a} events to 2025 are ${now.eventsTo2025[a]}, the committed count is ${kept.eventsTo2025[a]}: the run stops with no result`);
  }
  const minBlocks = SMOKE ? 3 : undefined, minEv = SMOKE ? 3 : undefined;
  const O = outcomes(D);
  const first = { disc: master.findIndex((d) => d >= P.dFrom), conf: master.findIndex((d) => d >= P.cFrom) };
  const inP = (e, h, which) => (which === "disc" ? master[e.m] >= P.dFrom && e.m + h < master.length && master[e.m + h] <= P.dTo : e.m >= first.conf);
  const show = (arm, xs, h, which) => {
    const s = S.sided(arm, xs);
    return { events: xs.length, companies: new Set(xs.map((x) => x.q)).size, dates: new Set(xs.map((x) => x.m)).size, from: xs.length ? master[Math.min(...xs.map((x) => x.m))] : null, to: xs.length ? master[Math.max(...xs.map((x) => x.m))] : null, hit: mean(xs.map((x) => x.hit)), baseHit: mean(xs.map((x) => x.baseHit)), netPerEvent: mean(xs.map((x) => x.d)), gapPerEvent: mean(xs.map((x) => x.g)), d: S.statOf(s, "d", h, first[which], minEv), g: S.statOf(s, "g", h, first[which], minEv) };
  };
  const evs = events(D), cells = [];
  for (const arm of S.ARMS) for (const h of K.horizons) {
    const mine = perCompany(evs.filter((e) => e.arm === arm), h), why = { open: 0, ended: 0, jump: 0 };
    const all = read(D, O, mine, h, "close", why);
    const disc = show(arm, all.filter((e) => inP(e, h, "disc")), h, "disc"), confEv = all.filter((e) => inP(e, h, "conf")), conf = show(arm, confEv, h, "conf");
    // placebo: each event on a random tradable session of the same company and calendar year
    const R = S.rng5(K.seed + h + (arm === "LATE" ? 1000 : 0)), pools = new Map(), paths = SMOKE ? 20 : K.paths;
    const pool = (e) => { const y = master[e.m].slice(0, 4), key = `${e.q}|${y}`; let p = pools.get(key); if (!p) pools.set(key, (p = [...D.companies[e.q].ok.keys()].filter((m) => master[m].slice(0, 4) === y && m + h < master.length && m >= first.conf))); return p; };
    let reached = 0, sum = 0;
    for (let i = 0; i < paths; i++) {
      const moved = confEv.map((e) => { const p = pool(e); return { q: e.q, m: p[Math.floor(R() * p.length)] }; });
      const st = S.statOf(S.sided(arm, read(D, O, moved, h)), "g", h, first.conf, minEv);
      if ((st.t ?? -Infinity) >= (conf.g.t ?? Infinity)) reached++;
      sum += st.mean ?? 0;
    }
    cells.push({ arm, h, discovery: disc, confirmation: conf, placebo: { paths, share: reached / paths, mean: sum / paths }, leftOut: why });
    log(`${arm} ${h}: discovery g ${JSON.stringify(tidy(disc.g))}; confirmation d ${JSON.stringify(tidy(conf.d))} g ${JSON.stringify(tidy(conf.g))}; placebo ${reached}/${paths}`);
  }
  const J = (c) => ({ arm: c.arm, confD: c.confirmation.d, confG: c.confirmation.g, discG: c.discovery.g, placebo: c.placebo.share });
  const others = await otherPs();
  if (!SMOKE) {
    for (let i = 0; i < 2; i++) others.splice(others.lastIndexOf(1), 1); // this entry and buys2's revenue entry, each counted once at 1
    const { buys1Results: b1 } = await import("../src/lib/buys1/results.ts"), { buys2Revenue: b2 } = await import("../src/lib/learn/buys2-results.ts");
    for (const c of b1.why.cells) others.push(c.confirmation.p ?? 1);
    others.push(Math.max(b1.strict.confirmation.spy.p ?? 1, b1.strict.confirmation.any.p ?? 1));
    for (const c of b2.cells) others.push(Math.max(c.confirmation.d.p ?? 1, c.confirmation.g.p ?? 1));
    for (let i = 0; i < 7; i++) others.push(1);
  }
  const fam = adjusted(others, cells.map((c) => S.cellP5(J(c), minBlocks)));
  cells.forEach((c, i) => { c.p = S.cellP5(J(c), minBlocks); c.bhAdjusted = fam.adj[i]; Object.assign(c, S.verdict5(J(c), fam.adj[i], minBlocks)); });
  // described only
  const both = (arm, h, list, at = "close") => { const a = read(D, O, perCompany(list.filter((e) => e.arm === arm), h), h, at); return { discovery: at === "open" ? null : show(arm, a.filter((e) => inP(e, h, "disc")), h, "disc"), confirmation: show(arm, a.filter((e) => inP(e, h, "conf")), h, "conf") }; };
  const cut3 = events(D, 3), cut10 = events(D, 10), pand = events(D, K.cut, true), described = {};
  for (const arm of S.ARMS) for (const h of K.horizons) {
    const xs = read(D, O, perCompany(evs.filter((e) => e.arm === arm), h), h);
    const x = described[`${arm} ${h}`] = { cut3: both(arm, h, cut3), cut10: both(arm, h, cut10), pandemicPutBack: both(arm, h, pand) };
    x.spyWithoutDividends = D.spyRaw ? both(arm, h, evs, "raw") : null;
    // the open and the close over the same companies and dates; only g is a figure here (no SPY open is stored)
    const op = perCompany(evs.filter((e) => e.arm === arm), h).filter((e) => inP(e, h, "conf") && D.companies[e.q].oc?.[e.m] > 0);
    const gap = (at) => { const y = show(arm, read(D, O, op, h, at), h, "conf"); return { events: y.events, from: y.from, gapPerEvent: y.gapPerEvent, g: y.g }; };
    x.atTheOpen = gap("open"); x.atTheCloseSameEvents = gap("close");
    x.byDollarVolumeThird = [0, 1, 2].map((k) => show(arm, xs.filter((e) => e.k === k && inP(e, h, "conf")), h, "conf"));
    x.byYear = [...new Set(xs.map((e) => master[e.m].slice(0, 4)))].sort().map((year) => { const a = xs.filter((e) => master[e.m].slice(0, 4) === year); return { year, events: a.length, netPerEvent: mean(a.map((e) => e.d)), gapPerEvent: mean(a.map((e) => e.g)) }; });
  }
  const vs = cells.map((c) => c.verdict);
  const verdict = vs.every((v) => v === "passed") ? "passed" : vs.includes("passed") ? "passed in part" : vs.every((v) => v === "too few to tell") ? "too few to tell" : "did not pass";
  const res = tidy({ registerId: S.ID5, entrySha256: entryHash(), smoke: SMOKE, generatedAt: new Date().toISOString(), verdict, family: { m: fam.m }, data: { exportVersions: D.A.rep.exportVersions, companies: D.companies.filter((s) => s.ok.size).length, from: now.from, to: now.to }, sides: "d and g of LATE are turned: above zero means the late filers trailed; hit, netPerEvent and gapPerEvent are not turned", cells, described });
  mkdirSync(outDir, { recursive: true });
  const text = JSON.stringify(res);
  writeFileSync(`${outDir}/buys5-results.json`, text);
  writeFileSync(`${outDir}/results.ts`, `// Generated by scripts/buys5.mjs score (register ${S.ID5}). Copied from the Actions artifact unchanged.\n/* eslint-disable */\nexport const buys5Results: Record<string, any> | null = ${text};\n`);
  log(`${S.ID5}: ${verdict} (family ${fam.m})`);
  for (const c of res.cells) log(`  ${c.arm} ${c.h}: ${c.verdict}: ${c.why}`);
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported: no command */ }
else if (mode === "counts") {
  const res = tidy(countsOf(load()));
  mkdirSync(a ?? "buys5-out", { recursive: true });
  writeFileSync(`${a ?? "buys5-out"}/counts.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res));
} else if (mode === "score") await score(a ?? "buys5-out");
else throw new Error("mode is counts or score");
