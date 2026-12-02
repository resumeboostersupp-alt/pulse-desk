// The history test of 34 buy and sell rules, exactly as registered in research/register.json entry
// 2026-12-02-rule-sweep, written to src/lib/rule-sweep-results.ts.
//
//   node --experimental-strip-types scripts/backtest-rule-sweep.mjs
//
// No network. Data: data/cache/monthly-full.json (month-end closes with dividends folded in), months from
// 2001-01; the newest month in the file is unfinished and is dropped.
//
// Choices fixed here before the first run (see also the header of rule-sweep-lib.mjs):
//   H1. A stock counts in month t only if it has all 37 closes t-36..t AND the close at t+1 (a return to grade).
//   H2. Turnover for the buy cost: the share of this month's flagged names that were not flagged last month
//       (the first month counts as all new).
//   H3. Halves: the return months in date order, the first half gets floor(n/2). Each rule's own halves use the
//       same date split, less the months it had fewer than 10 flagged stocks.
//   H4. Shuffles: one mulberry32 stream seeded 20261202; within each month the next-month returns are reordered
//       among that month's eligible stocks (Fisher-Yates), flags unchanged. 200 runs.
//   H5. The 3-month gap uses every month with a close 3 months on; it is reported only.
//   H6. Worst fall: of the compounded monthly buy-list return after cost, against the average stock's.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { monthCuts, quantile, readings, RULES, seeded, tStat, WINDOW } from "./rule-sweep-lib.mjs";

const COST = 0.001, MIN_FLAGGED = 10, SHUFFLES = 200, SEED = 20261202, FIRST = "2001-01";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const r4 = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : null);
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);

export async function run(file = at("../data/cache/monthly-full.json"), opts = {}) {
  const shuffles = opts.shuffles ?? SHUFFLES;
  const { universe } = await import(at("../src/lib/universe-data.ts"));
  const sectorOf = new Map(universe.markets.map((m) => [m.s, m.sec && m.sec.trim() ? m.sec : "Other"]));
  const data = JSON.parse(readFileSync(file, "utf8"));
  const monthsSet = new Set();
  for (const e of Object.values(data)) for (const [m] of e) if (m >= FIRST) monthsSet.add(m);
  const calendar = [...monthsSet].sort().slice(0, -1);
  const idx = new Map(calendar.map((m, i) => [m, i]));
  const symbols = Object.keys(data).sort();
  const closes = symbols.map((s) => {
    const row = new Array(calendar.length).fill(null);
    for (const [m, c] of data[s]) { const i = idx.get(m); if (i != null && c > 0) row[i] = c; }
    return row;
  });
  const T = calendar.length;
  // Per month t (36 .. T-2): eligible stocks, their next return, each rule's flagged positions.
  const months = [];
  let live = null;
  for (let t = WINDOW - 1; t <= T - 1; t++) {
    const rows = [], who = [], next = [], next3 = [];
    for (let k = 0; k < symbols.length; k++) {
      const c = closes[k];
      if (t < T - 1 && c[t + 1] == null) continue;
      const rd = readings(c.slice(t - 36, t + 1));
      if (!rd) continue;
      rows.push(rd); who.push(k);
      if (t < T - 1) { next.push(c[t + 1] / c[t] - 1); next3.push(t + 3 <= T - 1 && c[t + 3] != null ? c[t + 3] / c[t] - 1 : null); }
    }
    const bySector = new Map();
    rows.forEach((rd, i) => { const s = sectorOf.get(symbols[who[i]]) ?? "Other"; const a = bySector.get(s) ?? [0, 0]; a[0] += rd.r12; a[1] += 1; bySector.set(s, a); });
    rows.forEach((rd, i) => { const a = bySector.get(sectorOf.get(symbols[who[i]]) ?? "Other"); rd.rel = rd.r12 - a[0] / a[1]; });
    const cuts = monthCuts(rows);
    if (t === T - 1) {
      live = { month: calendar[t], stocks: rows.length, cuts: Object.fromEntries(Object.entries(cuts).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([a, b]) => [a, Math.round(b * 1e5) / 1e5]))])), sectorR12: Object.fromEntries([...bySector].map(([s, a]) => [s, Math.round((a[0] / a[1]) * 1e5) / 1e5])) };
      break;
    }
    const flags = RULES.map((rule) => { const f = []; rows.forEach((rd, i) => { if (rule.test(rd, cuts)) f.push(i); }); return f; });
    months.push({ month: calendar[t + 1], who, next, next3, flags });
  }
  const M = months.length, half = Math.floor(M / 2);
  // Turnover per rule per month.
  const turnover = RULES.map((_, j) => months.map((m, i) => {
    if (!m.flags[j].length) return 0;
    if (i === 0) return 1;
    const prev = new Set(months[i - 1].flags[j].map((p) => months[i - 1].who[p]));
    return m.flags[j].filter((p) => !prev.has(m.who[p])).length / m.flags[j].length;
  }));
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  /** Monthly gaps of every rule for one arrangement of next-month returns. */
  const gapsFor = (nextOf) => RULES.map((rule, j) => months.map((m, i) => {
    const f = m.flags[j];
    if (f.length < MIN_FLAGGED) return null;
    const nx = nextOf(i);
    let all = 0; for (const x of nx) all += x; all /= nx.length;
    let fl = 0; for (const p of f) fl += nx[p]; fl /= f.length;
    return rule.side === "buy" ? fl - COST * turnover[j][i] - all : all - fl;
  }));
  const halfT = (g) => { const a = tStat(g.slice(0, half).filter((x) => x != null)), b = tStat(g.slice(half).filter((x) => x != null)); return { a, b, min: Math.min(a.t, b.t) }; };

  const realGaps = gapsFor((i) => months[i].next);
  const real = realGaps.map(halfT);

  const rand = seeded(SEED);
  const maxMin = [];
  let anyPlain = 0;
  for (let s = 0; s < shuffles; s++) {
    const shuffled = months.map((m) => { const a = m.next.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; });
    const h = gapsFor((i) => shuffled[i]).map(halfT);
    maxMin.push(Math.max(...h.map((x) => x.min)));
    if (h.some((x) => x.a.t >= 2 && x.b.t >= 2)) anyPlain += 1;
  }
  maxMin.sort((a, b) => a - b);
  const bar = quantile(maxMin, 0.95);
  const voided = shuffles > 0 && anyPlain / shuffles > 0.1;

  const fall = (rets) => { let v = 1, peak = 1, worst = 0; for (const r of rets) { v *= 1 + r; peak = Math.max(peak, v); worst = Math.min(worst, v / peak - 1); } return worst; };
  const avgRets = months.map((m) => mean(m.next));
  const rules = RULES.map((rule, j) => {
    const g = realGaps[j], h = real[j];
    const used = g.filter((x) => x != null);
    const last5 = g.slice(-60).filter((x) => x != null);
    let hit = 0, n = 0, g3s = 0, g3n = 0, flaggedSum = 0;
    const listRets = [];
    months.forEach((m, i) => {
      const f = m.flags[j];
      flaggedSum += f.length;
      if (f.length < MIN_FLAGGED) { listRets.push(avgRets[i]); return; }
      const all = avgRets[i];
      for (const p of f) { n += 1; if (rule.side === "buy" ? m.next[p] > all : m.next[p] < all) hit += 1; }
      listRets.push(mean(f.map((p) => m.next[p])) - (rule.side === "buy" ? COST * turnover[j][i] : 0));
      const ok = m.next3.map((x, p) => (x != null ? p : -1)).filter((p) => p >= 0);
      const f3 = f.filter((p) => m.next3[p] != null);
      if (ok.length && f3.length >= MIN_FLAGGED) { const a3 = mean(ok.map((p) => m.next3[p])), l3 = mean(f3.map((p) => m.next3[p])); g3s += rule.side === "buy" ? l3 - a3 : a3 - l3; g3n += 1; }
    });
    const plain = h.a.t >= 2 && h.b.t >= 2;
    const verdict = voided ? "VOID" : plain && h.min > bar ? "PASS" : "NO EDGE";
    return {
      id: rule.id, side: rule.side, label: rule.label, verdict,
      plainPass: plain,
      gap: { first: r4(h.a.mean), second: r4(h.b.mean), whole: r4(mean(used)), last5: r4(last5.length ? mean(last5) : NaN) },
      t: { first: r2(h.a.t), second: r2(h.b.t), min: r2(h.min) },
      months: used.length,
      hitRate: r4(n ? hit / n : NaN),
      monthsAhead: r4(used.length ? used.filter((x) => x > 0).length / used.length : NaN),
      avgFlagged: Math.round(flaggedSum / M),
      shareFlagged: r4(flaggedSum / months.reduce((s, m) => s + m.who.length, 0)),
      worstFall: rule.side === "buy" ? r4(fall(listRets)) : null,
      gap3: r4(g3n ? g3s / g3n : NaN),
      turnover: r4(mean(turnover[j])),
    };
  });
  return {
    registerId: "2026-12-02-rule-sweep",
    ranAt: opts.ranAt ?? new Date().toISOString(),
    from: months[0].month, to: months[M - 1].month, months: M, splitAt: months[half].month,
    stocks: { first: months[0].who.length, last: months[M - 1].who.length },
    averageStock: { monthly: r4(mean(avgRets)), worstFall: r4(fall(avgRets)) },
    shuffles, bar: r2(bar), shuffleAnyPlain: r4(shuffles ? anyPlain / shuffles : 0), voided,
    plainPasses: rules.filter((r) => r.plainPass).length,
    passed: { buy: rules.filter((r) => r.side === "buy" && r.verdict === "PASS").map((r) => r.id), sell: rules.filter((r) => r.side === "sell" && r.verdict === "PASS").map((r) => r.id) },
    rules, live,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const t0 = Date.now();
  const res = await run();
  const body = `// Written by scripts/backtest-rule-sweep.mjs (register 2026-12-02-rule-sweep). Do not edit by hand.\nexport const ruleSweepResults = ${JSON.stringify(res, null, 1)};\nexport type RuleSweepResults = typeof ruleSweepResults;\n`;
  writeFileSync(at("../src/lib/rule-sweep-results.ts"), body);
  console.log(`${res.from} to ${res.to}, ${res.months} months, split at ${res.splitAt}; stocks ${res.stocks.first} to ${res.stocks.last}; bar ${res.bar}; shuffles with any plain pass ${res.shuffleAnyPlain}; ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  for (const r of res.rules) console.log(`${r.id.padEnd(4)} ${r.verdict.padEnd(8)} t ${String(r.t.first).padStart(6)} ${String(r.t.second).padStart(6)}  gap ${(r.gap.first * 100).toFixed(2)}% ${(r.gap.second * 100).toFixed(2)}% last5 ${(r.gap.last5 * 100).toFixed(2)}%  hit ${(r.hitRate * 100).toFixed(0)}% n ${r.avgFlagged}  ${r.label}`);
}
