// learn3 stage C (learn4-brief.md): the indicator workbench and the tests that read it.
//   node --experimental-strip-types scripts/learn4.mjs workbench <outDir>
// Reads the learn export (LEARN_PARTS, fetched on Actions by learn-wl-challenger.mjs fetch) and the research caches,
// builds the point-in-time feature table (src/lib/learn/workbench.ts) on the clean closes (learn3's second-source split
// check with the split repair applied, src/lib/learn/split-repair.ts), and writes the coverage report per feature. It
// reads no outcome: no forward return is computed in that mode.
//   ... learn4.mjs tests <outDir>: scores 2026-12-20-learn3-event-family and 2026-12-20-learn3-combined-score once.
// LEARN_SMOKE=1 runs the mechanics on made-up data.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as B from "../src/lib/learn/workbench.ts";
import * as E from "../src/lib/learn/events.ts";
import * as Q from "../src/lib/learn/learn2.ts";
import * as W from "../src/lib/learn/wl-model.ts";
import * as X from "./learn-wl-challenger.mjs";
import { assemble } from "./learn3.mjs";

const SMOKE = process.env.LEARN_SMOKE === "1";
const t0 = Date.now();
const log = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);

/** The workbench: per panel series, the stamps of each feature, plus what was joined from where. */
export function buildWorkbench(panel, stores, caches) {
  const { series, spy, master } = panel;
  const n = master.length;
  const days = Int32Array.from(master, (d) => Math.round(Date.parse(d) / 86_400_000));
  const mOf = (dn) => X.onOrAfter(master, X.dayOfNo(dn));
  const bySym = new Map();
  for (const x of stores.c5) if (!x.foreign) { const k = X.norm(x.s); if (!bySym.has(k) || x.src === "ms") bySym.set(k, x); }
  const join = { exportMatched: 0, earn8k: 0, earnCalendar: 0, insiderBuys: 0, siExport: 0, siFinra: 0 };
  const st = { earnGap: [], insiderBuys30: [], siChange: [] };
  for (const s of series) {
    const k = X.norm(s.id);
    const x = bySym.get(k);
    if (x) join.exportMatched++;
    const ev = x?.ev ?? [];
    const earn = [];
    for (const [dn, t] of ev) if (t === "earnings") { const m = mOf(dn); if (m < n) { earn.push({ m, timed: true }); join.earn8k++; } }
    for (const m of caches.earn.get(k) ?? []) { earn.push({ m, timed: false }); join.earnCalendar++; }
    const buys = [];
    for (const [dn, t] of ev) if (t === "insider-buy") { const m = mOf(dn); if (m < n) { buys.push(m); join.insiderBuys++; } }
    const rep = new Map();
    for (const [dn, dtc] of x?.si ?? []) { const m = mOf(dn); if (m < n && dtc != null) { rep.set(m, Number(dtc)); join.siExport++; } }
    for (const [u, dtc] of caches.finra.get(k) ?? []) { const m = u - B.WB.finraLag; if (m >= 0 && !rep.has(m)) { rep.set(m, dtc); join.siFinra++; } }
    st.earnGap.push(B.earnGapStamps(s, spy.c, earn, n).sort(B.byKnown));
    st.insiderBuys30.push(B.insiderStamps(buys, days).sort(B.byKnown));
    st.siChange.push(B.siStamps([...rep], days, n).sort(B.byKnown));
  }
  return { st, join, days };
}

export function monthEnds(master) {
  const out = [];
  for (let m = 0; m < master.length; m++) if (m + 1 === master.length || master[m + 1].slice(0, 7) !== master[m].slice(0, 7)) out.push(m);
  return out.slice(0, -1); // the month in progress is not a month-end
}

/** One digest of the whole table, so a later run can say it read the same one. */
export function tableDigest(panel, st) {
  const h = createHash("sha256");
  panel.series.forEach((s, q) => { h.update(s.id); for (const f of B.STAMPED) for (const x of st[f][q]) h.update(`${f}${x.m},${x.k},${x.v.toFixed(8)};`); });
  return h.digest("hex");
}

function workbench(outDir, built = null) {
  const { panel, stores, rep } = built ?? assemble(true);
  const caches = built?.caches ?? X.loadCaches(panel);
  const { st, join } = built?.wb ?? buildWorkbench(panel, stores, caches);
  const { master } = panel;
  const ends = monthEnds(master);
  const has = (q, m) => panel.series[q].at[m] >= 0;
  const cov = B.STAMPED.map((f) => B.coverage(f, st[f], ends, has, master.length));
  const day = (m) => (m == null ? null : master[m]);
  const byYear = Object.fromEntries(B.STAMPED.map((f) => {
    const y = {};
    for (const a of st[f]) for (const x of a) { const k = master[x.k].slice(0, 4); y[k] = (y[k] ?? 0) + 1; }
    return [f, y];
  }));
  const res = {
    generatedAt: new Date().toISOString(), smoke: SMOKE, workbenchVersion: B.WB_VERSION, rules: B.WB,
    data: { series: panel.series.length, from: master[0], to: master[master.length - 1], monthEnds: ends.length, exportVersions: rep.exportVersions, repairSteps: rep.repair.repairs, keptDays: rep.keptDays, cacheFiles: caches.files, join },
    coverage: cov.map((c) => ({ ...c, first: day(c.first), last: day(c.last), freshShare: r4(c.freshShare), perYear: byYear[c.feature] })),
    notPointInTime: B.NOT_POINT_IN_TIME,
    quality: cov.map((c) => B.quality(c, null)),
    tableSha256: tableDigest(panel, st),
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/workbench.json`, JSON.stringify(res, null, 1));
  log(`workbench: ${JSON.stringify(res)}`);
}

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
function entryHash(id) {
  const reg = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

const STAMPS_OF = { EARN: "earnGap", INSIDER: "insiderBuys30", SHORT: "siChange" };

/** Every event of one cell: entry session, month, net; `shift(q, k)` moves an entry (the placebo), identity when null. */
function cellEvents(panel, st, cell, h, shift = null) {
  const { series, spy, master } = panel;
  const n = master.length;
  const out = [];
  let noLater = 0, ineligible = 0;
  series.forEach((s, q) => {
    for (const k0 of E.entries(cell, st[STAMPS_OF[cell]][q], h)) {
      const k = shift ? shift(q, k0) : k0;
      if (k < 0) continue;
      const el = E.eligible(s, k);
      if (!el.ok) { ineligible++; continue; }
      const r = E.netOf(s, spy.c, k, h, E.costRT(el.close, el.dv), n);
      if (!r) { noLater++; continue; }
      out.push({ q, k, month: master[k].slice(0, 7), net: r.net, gross: r.gross, cost: r.gross - r.net });
    }
  });
  return { ev: out, noLater, ineligible };
}

function heldStats(ev, h) {
  const held = ev.filter((e) => e.month >= E.EV.heldFrom);
  const { months, means, thin } = E.byMonth(held);
  const earlier = E.byMonth(ev.filter((e) => e.month < E.EV.heldFrom));
  return { held, months, means, thin, st: E.monthStats(means, E.lagOf(h)), earlier: E.monthStats(earlier.means, E.lagOf(h)), earlierFrom: earlier.months[0] ?? null };
}

function family(panel, st) {
  const { series, master } = panel;
  // the placebo's draw: a session of the same stock in the same calendar year
  const yearSessions = series.map((s) => {
    const by = new Map();
    for (const m of s.mi) if (m >= 0) { const y = master[m].slice(0, 4); if (!by.has(y)) by.set(y, []); by.get(y).push(m); }
    return by;
  });
  const cells = [];
  for (const cell of E.CELLS) for (const h of E.EV.horizons) {
    const { ev, noLater, ineligible } = cellEvents(panel, st, cell, h);
    const H = heldStats(ev, h);
    const years = {};
    for (const e of ev) { const y = master[e.k].slice(0, 4); years[y] = (years[y] ?? 0) + 1; }
    let reach = 0;
    if (H.st.t != null) {
      for (let path = 0; path < E.EV.placeboPaths; path++) {
        const R = W.rng(E.EV.placeboSeed + path * 7919 + h * 31 + cell.length);
        const shift = (q, k) => { const a = yearSessions[q].get(master[k].slice(0, 4)); return a?.length ? a[Math.floor(R() * a.length)] : -1; };
        const P = heldStats(cellEvents(panel, st, cell, h, shift).ev, h);
        if (P.st.t != null && P.st.t >= H.st.t) reach++;
      }
    }
    const mean = (f) => (H.held.length ? H.held.reduce((a, e) => a + f(e), 0) / H.held.length : null);
    cells.push({
      cell, h, events: ev.length, heldEvents: H.held.length, heldFrom: H.months[0] ?? null, heldTo: H.months[H.months.length - 1] ?? null,
      months: H.st.months, meanMonthly: r4(H.st.mean), t: r4(H.st.t), p: r4(H.st.p), firstHalf: r4(H.st.firstHalf), secondHalf: r4(H.st.secondHalf),
      perEvent: { net: r4(mean((e) => e.net)), gross: r4(mean((e) => e.gross)), cost: r4(mean((e) => e.cost)) },
      left: { noLaterClose: noLater, ineligible, thinMonths: H.thin },
      placebo: { paths: E.EV.placeboPaths, share: H.st.t == null ? null : reach / E.EV.placeboPaths },
      earlier: { from: H.earlierFrom, months: H.earlier.months, meanMonthly: r4(H.earlier.mean), t: r4(H.earlier.t) },
      byYear: years,
    });
  }
  const B_ = E.bh(cells.map((c) => c.p), E.EV.bhQ);
  cells.forEach((c, i) => { c.bhPass = B_.pass[i]; c.passes = E.cellPasses({ months: c.months, mean: c.meanMonthly, t: c.t, p: c.p, firstHalf: c.firstHalf, secondHalf: c.secondHalf }, B_.pass[i], c.placebo.share); c.verdict = c.months < E.EV.minMonths ? "too few months" : c.passes ? "passed" : "did not pass"; });
  return { registerId: E.FAMILY_ID, entrySha256: SMOKE ? null : entryHash(E.FAMILY_ID), bhBar: r4(B_.bar), cells, passed: cells.filter((c) => c.passes).map((c) => `${c.cell} ${c.h}`), notTested: { analystUpgradeClusters: B.NOT_POINT_IN_TIME.analystRevisions } };
}

function combined(panel, st) {
  const { series, spy, master } = panel;
  const n = master.length;
  const ends = monthEnds(master);
  const stocks = series.map((s, q) => ({ s, earn: st.earnGap[q], ins: st.insiderBuys30[q], si: st.siChange[q] }));
  const comp = { earn: 0, ins: 0, si: 0, scored: 0 };
  const checks = [];
  for (const m of ends) {
    const el = series.map((s) => E.eligible(s, m));
    const idx = el.map((e, q) => (e.ok ? q : -1)).filter((q) => q >= 0);
    const sc = E.combinedScores(idx.map((q) => stocks[q]), spy.c, m);
    const picks = [];
    idx.forEach((q, i) => { if (Number.isFinite(sc[i])) picks.push({ s: q, score: sc[i], cost: E.costRT(el[q].close, el[q].dv) }); });
    comp.scored += picks.length;
    for (const p of picks) {
      if (B.asOf(stocks[p.s].earn, m, E.EV.combined.fresh.earnGap)) comp.earn++;
      if (B.asOf(stocks[p.s].ins, m, E.EV.combined.fresh.insiderBuys30)) comp.ins++;
      if (B.asOf(stocks[p.s].si, m, E.EV.combined.fresh.siChange)) comp.si++;
    }
    checks.push({ m, picks });
  }
  const ret = (q, m0, m1) => { const s = series[q]; const i = s.at[m0], j = s.at[m1]; return i >= 0 && j >= 0 && s.c[i] > 0 ? s.c[j] / s.c[i] - 1 : Number.NaN; };
  const spyRet = (m0, m1) => spy.c[m1] / spy.c[m0] - 1;
  const heldChecks = (cs) => cs.filter((c) => master[c.m].slice(0, 7) >= E.EV.heldFrom);
  const run = (cs) => Q.simulate(cs, "H", "BUY", ret, spyRet);
  const periods = run(heldChecks(checks));
  const earlierP = run(checks.filter((c) => master[c.m].slice(0, 7) < E.EV.heldFrom));
  const a = Q.armStats(periods, 2, 21);
  const st_ = E.monthStats(periods.map((p) => p.net), 2);
  let reach = 0;
  const C = E.EV.combined;
  for (let path = 0; path < C.placeboPaths; path++) {
    const R = W.rng(C.placeboSeed + path * 104729);
    const sh = heldChecks(checks).map((c) => { const sc = c.picks.map((p) => p.score); for (let i = sc.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [sc[i], sc[j]] = [sc[j], sc[i]]; } return { m: c.m, picks: c.picks.map((p, i) => ({ ...p, score: sc[i] })) }; });
    const t = E.monthStats(run(sh).map((p) => p.net), 2).t;
    if (t != null && st_.t != null && t >= st_.t) reach++;
  }
  const share = st_.t == null ? null : reach / C.placeboPaths;
  const passes = st_.mean != null && st_.mean > 0 && (st_.t ?? -Infinity) >= C.tMin && st_.months >= E.EV.minMonths && (st_.firstHalf ?? 0) > 0 && (st_.secondHalf ?? 0) > 0 && share != null && share < C.placeboMax;
  const e = Q.armStats(earlierP, 2, 21);
  return {
    registerId: E.COMBINED_ID, entrySha256: SMOKE ? null : entryHash(E.COMBINED_ID),
    heldFrom: periods.length ? master[periods[0].m0].slice(0, 7) : null, heldTo: periods.length ? master[periods[periods.length - 1].m1].slice(0, 7) : null,
    months: a.periods, meanMonthly: r4(a.mean), t: r4(a.t), p: r4(st_.p), annualNet: r4(a.annual), gross: r4(a.grossMean), cost: r4(a.costMean), turnoverYear: r4(a.turnoverYear), held: r4(a.held),
    firstHalf: r4(st_.firstHalf), secondHalf: r4(st_.secondHalf), placebo: { paths: C.placeboPaths, share },
    componentShare: comp.scored ? { earnGap: r4(comp.earn / comp.scored), insiderBuys30: r4(comp.ins / comp.scored), siChange: r4(comp.si / comp.scored), rel126: 1 } : null,
    earlier: { months: e.periods, meanMonthly: r4(e.mean), t: r4(e.t) },
    passes, verdict: a.periods < E.EV.minMonths ? "too few months" : passes ? "passed" : "did not pass",
    lastCheck: checks.length ? { day: master[checks[checks.length - 1].m], scored: checks[checks.length - 1].picks.length } : null,
    n,
  };
}

function tests(outDir) {
  const { panel, stores, rep } = assemble(true);
  const caches = X.loadCaches(panel);
  const wb = buildWorkbench(panel, stores, caches);
  const { st } = wb;
  // the coverage report first, from the same table (it reads no outcome)
  workbench(outDir, { panel, stores, rep, caches, wb });
  const res = {
    generatedAt: new Date().toISOString(), smoke: SMOKE, workbenchVersion: B.WB_VERSION, tableSha256: tableDigest(panel, st),
    data: { series: panel.series.length, from: panel.master[0], to: panel.master[panel.master.length - 1], exportVersions: rep.exportVersions, repairSteps: rep.repair.repairs },
    family: family(panel, st),
    combined: combined(panel, st),
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/learn4.json`, JSON.stringify(res, null, 1));
  log(`tests: ${JSON.stringify({ ...res, family: { ...res.family, cells: res.family.cells.map(({ byYear, ...c }) => c) } })}`);
}

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported */ }
else if (mode === "workbench") workbench(a ?? "learn4-out");
else if (mode === "tests") tests(a ?? "learn4-out");
else throw new Error("mode is workbench or tests");
