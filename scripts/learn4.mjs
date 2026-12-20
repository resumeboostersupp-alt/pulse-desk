// learn3 stage C (learn4-brief.md): the indicator workbench and the tests that read it.
//   node --experimental-strip-types scripts/learn4.mjs workbench <outDir>
// Reads the learn export (LEARN_PARTS, fetched on Actions by learn-wl-challenger.mjs fetch) and the research caches,
// builds the point-in-time feature table (src/lib/learn/workbench.ts) on the clean closes (learn3's second-source split
// check with the split repair applied, src/lib/learn/split-repair.ts), and writes the coverage report per feature. It
// reads no outcome: no forward return is computed in this mode. LEARN_SMOKE=1 runs the mechanics on made-up data.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as B from "../src/lib/learn/workbench.ts";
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

function workbench(outDir) {
  const { panel, stores, rep } = assemble(true);
  const caches = X.loadCaches(panel);
  const { st, join } = buildWorkbench(panel, stores, caches);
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

const [mode, a] = process.argv.slice(2);
if (!(process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) { /* imported */ }
else if (mode === "workbench") workbench(a ?? "learn4-out");
else throw new Error("mode is workbench");
