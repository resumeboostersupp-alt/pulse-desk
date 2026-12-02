// History test for register 2026-12-02-price-target-12m: does a 12-month price range built from a stock's own
// monthly swing hold the later price as often as it says? Reads data/cache/monthly-full.json only; no network.
// Writes src/lib/price-target-results.ts. Run: node scripts/backtest-price-target.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PCTS, SWING_MONTHS, HORIZON, swingOf, quantile, groupOf, tercileCuts, yearScale, pinball } from "./price-target-lib.mjs";

const REGISTER_ID = "2026-12-02-price-target-12m";
const DATA_FROM = "2001-01";
const FIRST_ORIGIN = "2006-01";

/** Insert x into ascending array a (binary search). */
function insert(a, x) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; }
  a.splice(lo, 0, x);
}

export function run(file, opts = {}) {
  const dropLast = opts.dropLast ?? true;
  const all = new Set();
  const by = {};
  for (const [sym, rows] of Object.entries(file)) {
    const m = new Map();
    for (const [month, close] of rows) if (month >= DATA_FROM && close > 0 && Number.isFinite(close)) { m.set(month, close); all.add(month); }
    by[sym] = m;
  }
  let months = [...all].sort();
  // The newest month in the file may be unfinished: leave it out, as the model portfolio's test does.
  if (dropLast) months = months.slice(0, -1);
  const idx = new Map(months.map((m, i) => [m, i]));
  const syms = Object.keys(by);
  const closeAt = (sym, i) => by[sym].get(months[i]);

  // Every scored stock-month: swing, group, and the 12-month outcome when it exists.
  const rowsAt = months.map(() => []);
  let lastCuts = null, lastCutsMonth = null;
  for (let t = SWING_MONTHS; t < months.length; t++) {
    const scored = [];
    for (const sym of syms) {
      const closes = [];
      let ok = true;
      for (let i = t - SWING_MONTHS; i <= t; i++) { const c = closeAt(sym, i); if (!(c > 0)) { ok = false; break; } closes.push(c); }
      if (!ok) continue;
      const s = swingOf(closes);
      if (s == null) continue;
      scored.push({ sym, s, close: closes[closes.length - 1] });
    }
    if (scored.length < 30) continue;
    const cuts = tercileCuts(scored.map((r) => r.s));
    lastCuts = cuts; lastCutsMonth = months[t];
    for (const r of scored) {
      r.g = groupOf(r.s, cuts);
      const later = t + HORIZON < months.length ? closeAt(r.sym, t + HORIZON) : undefined;
      if (later > 0) { r.gain = Math.log(later / r.close); r.z = r.gain / yearScale(r.s); }
      rowsAt[t].push(r);
    }
  }

  const pools = [[], [], []]; // z by swing group
  const plain = []; // plain log gains, all stocks (the one-width comparison)
  let added = SWING_MONTHS - 1; // last origin index already in the pools
  const first = idx.get(FIRST_ORIGIN) ?? SWING_MONTHS + HORIZON;
  const out = []; // one record per tested stock-month
  for (let t = Math.max(first, SWING_MONTHS + HORIZON); t + HORIZON < months.length; t++) {
    // Add every origin whose outcome was known at t.
    for (let o = added + 1; o <= t - HORIZON; o++) for (const r of rowsAt[o]) if (r.z != null) { insert(pools[r.g], r.z); insert(plain, r.gain); }
    added = Math.max(added, t - HORIZON);
    if (pools.some((p) => p.length < 200)) continue;
    const zq = pools.map((p) => PCTS.map((q) => quantile(p, q)));
    const gq = PCTS.map((q) => quantile(plain, q));
    for (const r of rowsAt[t]) {
      if (r.z == null) continue;
      const pred = zq[r.g].map((q) => q * yearScale(r.s)); // log-price edges
      let own = 0, flat = 0;
      PCTS.forEach((p, k) => { own += pinball(r.gain, pred[k], p); flat += pinball(r.gain, gq[k], p); });
      out.push({ t, month: months[t], g: r.g, in50: r.gain >= pred[1] && r.gain <= pred[3], in80: r.gain >= pred[0] && r.gain <= pred[4], below: r.gain < pred[0], above: r.gain > pred[4], miss: Math.abs(Math.exp(r.gain - pred[2]) - 1), own: own / PCTS.length, flat: flat / PCTS.length, lo: Math.exp(pred[0]) - 1, hi: Math.exp(pred[4]) - 1, mid: Math.exp(pred[2]) - 1 });
    }
  }

  const share = (rows, f) => (rows.length ? rows.filter(f).length / rows.length : null);
  const mean = (rows, f) => (rows.length ? rows.reduce((s, r) => s + f(r), 0) / rows.length : null);
  const med = (rows, f, p = 0.5) => quantile(rows.map(f).sort((a, b) => a - b), p);
  const facts = (rows) => ({ n: rows.length, in50: share(rows, (r) => r.in50), in80: share(rows, (r) => r.in80), below: share(rows, (r) => r.below), above: share(rows, (r) => r.above), ownLoss: mean(rows, (r) => r.own), flatLoss: mean(rows, (r) => r.flat) });
  const tested = [...new Set(out.map((r) => r.month))].sort();
  const cut = tested[Math.floor(tested.length / 2)];
  const halves = [out.filter((r) => r.month < cut), out.filter((r) => r.month >= cut)].map(facts);
  const okHalf = (h) => h.in50 >= 0.44 && h.in50 <= 0.56 && h.in80 >= 0.74 && h.in80 <= 0.86;
  const coverageOk = halves.every(okHalf);
  const beatsFlat = halves.every((h) => h.ownLoss < h.flatLoss);
  const verdict = coverageOk && beatsFlat ? "PASS" : "FAIL";
  const years = [...new Set(out.map((r) => r.month.slice(0, 4)))].sort().map((y) => ({ year: y, ...facts(out.filter((r) => r.month.startsWith(y))) }));
  const worst = [...years].sort((a, b) => a.in80 - b.in80)[0];
  // The percentiles the page uses: every outcome known at the end of the file.
  const finalPools = [[], [], []];
  for (let o = 0; o < months.length; o++) for (const r of rowsAt[o]) if (r.z != null) finalPools[r.g].push(r.z);
  finalPools.forEach((p) => p.sort((a, b) => a - b));
  const pc = (x) => `${Math.round(x * 100)}%`;
  const why = verdict === "PASS"
    ? "both ranges held about as often as they say in both halves of history, and beat a one-width range in both"
    : !coverageOk
      ? "the ranges did not hold as often as they say in both halves of history"
      : "the stock's own swing did no better than one width for every stock in both halves";
  return {
    registerId: REGISTER_ID,
    verdict,
    why,
    months: { dataFrom: months[0], firstOrigin: tested[0], lastOrigin: tested[tested.length - 1], split: cut, lastMonth: months[months.length - 1] },
    whole: facts(out),
    halves,
    years,
    worstYear: worst,
    groups: [0, 1, 2].map((g) => facts(out.filter((r) => r.g === g))),
    miss: { median: med(out, (r) => r.miss), p75: med(out, (r) => r.miss, 0.75) },
    typical: { lo: med(out, (r) => r.lo), mid: med(out, (r) => r.mid), hi: med(out, (r) => r.hi) },
    live: { pcts: PCTS, zq: finalPools.map((p) => PCTS.map((q) => quantile(p, q))), poolSizes: finalPools.map((p) => p.length), cuts: lastCuts, cutsMonth: lastCutsMonth },
    headline: `On history, the 12-month ranges ${verdict === "PASS" ? "passed" : "failed"} their registered test. Across ${out.length.toLocaleString("en-US")} stock-months from ${tested[0]} to ${tested[tested.length - 1]}, the 50-in-100 range held the price a year later ${pc(halves[0].in50)} of the time in the earlier half and ${pc(halves[1].in50)} in the later half, and the 80-in-100 range ${pc(halves[0].in80)} and ${pc(halves[1].in80)}. The target (the middle of the range) missed the price a year later by ${pc(med(out, (r) => r.miss))} at the median, and by more than ${pc(med(out, (r) => r.miss, 0.75))} one time in four. Why: ${why}. Companies that failed are missing from this history, so every range leans high.`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = JSON.parse(readFileSync(new URL("../data/cache/monthly-full.json", import.meta.url), "utf8"));
  const res = run(file);
  const body = `// Written by scripts/backtest-price-target.mjs. Do not edit by hand.\n// Register entry ${REGISTER_ID}.\nexport const priceTargetResults = ${JSON.stringify(res, null, 1)} as const;\nexport type PriceTargetResults = typeof priceTargetResults;\n`;
  writeFileSync(new URL("../src/lib/price-target-results.ts", import.meta.url), body);
  console.log(res.verdict, "-", res.why);
  console.log(JSON.stringify({ months: res.months, whole: res.whole, halves: res.halves, groups: res.groups, miss: res.miss, typical: res.typical, worstYear: res.worstYear, live: res.live }, null, 1));
  console.log(res.years.map((y) => `${y.year} n${y.n} 50:${Math.round(y.in50 * 100)} 80:${Math.round(y.in80 * 100)}`).join(" | "));
}
