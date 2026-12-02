// The earnings-beat test, exactly as registered in research/register.json entry 2026-12-02-earnings-beat,
// written to src/lib/earnings-beat-results.ts.
//
//   node --experimental-strip-types scripts/backtest-earnings-beat.mjs
//
// No network: reads data/cache/earnings-surprise.json, made once by scripts/fetch-earnings-surprise.mjs.
// Choices fixed before the first run: a tie (reported equal to forecast) is not a beat; the shuffle is one
// mulberry32 stream seeded 20261202 (Fisher-Yates over the outcomes); "larger than 95%" = above at least 950 of 1,000.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { seeded } from "./rule-sweep-lib.mjs";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const r4 = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : null);

/** One company's four quarters, newest first, as { beat, surprise } or null when any figure is missing. */
export function usable(rows) {
  if (!Array.isArray(rows) || rows.length < 4) return null;
  const out = [];
  for (const r of rows.slice(0, 4)) {
    const eps = Number(r.eps), c = Number(r.consensusForecast);
    if (r.eps === "" || r.eps == null || r.consensusForecast === "" || r.consensusForecast == null || !Number.isFinite(eps) || !Number.isFinite(c)) return null;
    out.push({ beat: eps > c, eps, consensus: c, pct: c !== 0 ? (eps - c) / Math.abs(c) : null });
  }
  return out;
}

function diff(list) {
  const hi = list.filter((x) => x.k === 3), lo = list.filter((x) => x.k <= 1);
  if (!hi.length || !lo.length) return { hiN: hi.length, loN: lo.length, hi: null, lo: null, d: null, se: null, z: null };
  const p1 = hi.filter((x) => x.y).length / hi.length, p0 = lo.filter((x) => x.y).length / lo.length;
  const se = Math.sqrt((p1 * (1 - p1)) / hi.length + (p0 * (1 - p0)) / lo.length);
  return { hiN: hi.length, loN: lo.length, hi: p1, lo: p0, d: p1 - p0, se, z: se > 0 ? (p1 - p0) / se : null };
}

export function run(state, opts = {}) {
  const shuffles = opts.shuffles ?? 1000;
  const read = Object.keys(state.rows).length;
  const list = [];
  for (const s of Object.keys(state.rows).sort()) {
    const u = usable(state.rows[s].rows);
    if (!u) continue;
    list.push({ s, y: u[0].beat, k: u.slice(1).filter((q) => q.beat).length, u });
  }
  const base = { registerId: "2026-12-02-earnings-beat", ranAt: opts.ranAt ?? new Date().toISOString(), read, used: list.length, refusal: state.refusal ?? null };
  const quarters = list.flatMap((x) => x.u);
  const pcts = quarters.map((q) => q.pct).filter((x) => x != null).map(Math.abs).sort((a, b) => a - b);
  const byK = [0, 1, 2, 3].map((k) => { const g = list.filter((x) => x.k === k); return { k, n: g.length, beat: r4(g.length ? g.filter((x) => x.y).length / g.length : NaN) }; });
  const facts = {
    baseRate: r4(quarters.filter((q) => q.beat).length / Math.max(1, quarters.length)),
    newestBeat: r4(list.filter((x) => x.y).length / Math.max(1, list.length)),
    quarters: quarters.length,
    byK,
    typicalSurprise: r4(pcts.length ? pcts[Math.floor(pcts.length / 2)] : NaN),
  };
  if (list.length < 300) return { ...base, verdict: "TOO FEW", pass: false, why: `only ${list.length} companies had four usable quarters; the test needs 300`, ...facts, halves: [], whole: null, shuffle: null };
  const halves = [list.filter((_, i) => i % 2 === 0), list.filter((_, i) => i % 2 === 1)].map(diff);
  const whole = diff(list);
  const rand = seeded(20261202);
  let below = 0;
  const ys = list.map((x) => x.y);
  for (let s = 0; s < shuffles; s++) {
    const a = ys.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    const d = diff(list.map((x, i) => ({ k: x.k, y: a[i] }))).d;
    if (d != null && whole.d != null && whole.d > d) below += 1;
  }
  const halvesOk = halves.every((h) => h.z != null && h.z >= 2);
  const shuffleOk = shuffles > 0 && below / shuffles >= 0.95;
  const pass = halvesOk && shuffleOk;
  const round = (h) => ({ hiN: h.hiN, loN: h.loN, hi: r4(h.hi), lo: r4(h.lo), d: r4(h.d), se: r4(h.se), z: h.z == null ? null : Math.round(h.z * 100) / 100 });
  const why = pass ? "the gap was at least 2 standard errors in both halves and beat the shuffles" : !halvesOk ? "the gap was not at least 2 standard errors above zero in both halves" : "the gap did not beat 95% of shuffled runs";
  return { ...base, verdict: pass ? "PASS" : "NO EDGE", pass, why, ...facts, halves: halves.map(round), whole: round(whole), shuffle: { runs: shuffles, below: r4(shuffles ? below / shuffles : 0) } };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const res = run(JSON.parse(readFileSync(at("../data/cache/earnings-surprise.json"), "utf8")));
  writeFileSync(at("../src/lib/earnings-beat-results.ts"), `// Written by scripts/backtest-earnings-beat.mjs (register 2026-12-02-earnings-beat). Do not edit by hand.\nexport const earningsBeatResults = ${JSON.stringify(res, null, 1)};\nexport type EarningsBeatResults = typeof earningsBeatResults;\n`);
  console.log(JSON.stringify(res, null, 1));
}
