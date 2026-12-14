// The edge ledger (edge audit, owner 2026-12-08: "make sure this platform really gives the end user an advantage in the
// market"). For every place the site implies an advantage, it reads the figures from the generated results files (never
// typed in), adds the checks a trader would ask for (realistic costs, the whole register's multiple testing, the obvious
// baseline, decay, capacity) and gives one plain verdict:
//   "real edge after costs" | "edge before costs only" | "no edge" | "not yet testable".
// It changes no registered verdict: those stay as the ledger reads them and are carried beside the edge verdict.
//
//   node --experimental-strip-types scripts/edge-ledger.mjs            (writes src/lib/edge-ledger-results.ts)
//
// No network. Two independent recomputations from raw caches (brief part 2), each skipped with a note when its cache
// is missing: the four monthly buy rules of 2026-12-02-rule-sweep from data/cache/monthly-full.json with code written
// here (not scripts/rule-sweep-lib.mjs), and the session-before-a-holiday effect on SPY's own daily closes
// (data/cache/below-line-swing-yahoo-SPY.json) with the site's NYSE calendar, not the history study's holiday list.
//
// Choices fixed here before any figure below was computed:
//   E1. Realistic round-trip costs (the test's own cost is always reported too): US stocks worth $1 billion or more
//       0.30% per name that changes; stocks $1 to $10 (Under $10) 1.0%; SPY 0.02%; futures 0.10%; coins 0.30%.
//   E2. Effect intervals are mean +/- 1.96 standard errors from the file's own standard error.
//   E3. Multiple testing: one family of every cell with a readable one-sided p across the register's return and
//       direction tests (listed in FAMILY_FILES below), Benjamini-Hochberg at 5% and Holm at 5%. A cell's p is the p of
//       its weakest needed z (intersection-union), as src/lib/multiple-testing.ts does for breakout.
//   E4. Decay: the later half (or the most recent stretch the file gives) against the earlier, as a ratio.
//   E5. A verdict of "real edge after costs" needs: the effect above zero after E1 costs by 2 standard errors in the
//       later half (or held-out stretch), the registered test passed for this part, the cell survives BH at 5% in the
//       family, and a directional (return) measure, not a hit rate of big moves either way.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const ROOT = at("../");
const CACHE = process.env.EDGE_CACHE ?? `${ROOT}data/cache/`;
const r4 = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : null);
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const pctS = (x, d = 1) => (Number.isFinite(x) ? `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%` : "–");
const pctU = (x, d = 0) => (Number.isFinite(x) ? `${(x * 100).toFixed(d)}%` : "–");

const COSTS = { largeStock: 0.003, cheapStock: 0.01, spy: 0.0002, futures: 0.001, coin: 0.003 };

// ------------------------------------------------------------------ stats (written here, not imported)

export function normCdf(z) {
  // Abramowitz-Stegun 7.1.26.
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}
/** One-sided p of the weakest of several needed z values; null when any is missing. */
export const pOfWeakest = (zs) => (zs.length && zs.every((z) => Number.isFinite(z)) ? 1 - normCdf(Math.min(...zs)) : null);

/** Benjamini-Hochberg adjusted p (monotone step-up); a null p counts as tried, at 1. */
export function bh(ps) {
  const m = ps.length;
  const order = ps.map((p, i) => ({ p: p ?? 1, i })).sort((a, b) => a.p - b.p);
  const out = new Array(m).fill(1);
  let min = 1;
  for (let k = m - 1; k >= 0; k--) {
    min = Math.min(min, (order[k].p * m) / (k + 1));
    out[order[k].i] = min;
  }
  return out;
}
/** Holm adjusted p (step-down). */
export function holm(ps) {
  const m = ps.length;
  const order = ps.map((p, i) => ({ p: p ?? 1, i })).sort((a, b) => a.p - b.p);
  const out = new Array(m).fill(1);
  let max = 0;
  order.forEach((o, k) => {
    max = Math.max(max, Math.min(1, o.p * (m - k)));
    out[o.i] = max;
  });
  return out;
}
const meanOf = (a) => a.reduce((s, x) => s + x, 0) / a.length;
function tOf(a) {
  const n = a.length;
  if (n < 2) return { n, mean: n ? a[0] : NaN, se: NaN, t: NaN };
  const m = meanOf(a);
  const sd = Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1));
  return { n, mean: m, se: sd / Math.sqrt(n), t: sd > 0 ? m / (sd / Math.sqrt(n)) : NaN };
}
/** Inverse normal CDF (Acklam), for the deflated Sharpe ratio's expected maximum. */
function normInv(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const q = p < 0.02425 ? Math.sqrt(-2 * Math.log(p)) : p > 1 - 0.02425 ? Math.sqrt(-2 * Math.log(1 - p)) : null;
  if (q != null) {
    const x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    return p < 0.5 ? x : -x;
  }
  const r = p - 0.5, s = r * r;
  return ((((((a[0] * s + a[1]) * s + a[2]) * s + a[3]) * s + a[4]) * s + a[5]) * r) / (((((b[0] * s + b[1]) * s + b[2]) * s + b[3]) * s + b[4]) * s + 1);
}
/**
 * Deflated Sharpe ratio (Bailey and Lopez de Prado 2014) of a monthly series picked as the best of `trials`, with the
 * null variance of a Sharpe estimate taken as 1/T: the chance the true Sharpe is above zero after the selection.
 */
export function deflatedSharpe(series, trials) {
  const T = series.length;
  const m = meanOf(series);
  const sd = Math.sqrt(series.reduce((s, x) => s + (x - m) ** 2, 0) / (T - 1));
  const sr = m / sd;
  const g3 = series.reduce((s, x) => s + ((x - m) / sd) ** 3, 0) / T;
  const g4 = series.reduce((s, x) => s + ((x - m) / sd) ** 4, 0) / T;
  const euler = 0.5772156649;
  const sr0 = Math.sqrt(1 / T) * ((1 - euler) * normInv(1 - 1 / trials) + euler * normInv(1 - 1 / (trials * Math.E)));
  const z = ((sr - sr0) * Math.sqrt(T - 1)) / Math.sqrt(1 - g3 * sr + ((g4 - 1) / 4) * sr * sr);
  return { sr: r4(sr), sr0: r4(sr0), dsr: r4(normCdf(z)) };
}

// ------------------------------------------------------------------ independent recompute 1: the monthly buy rules

/**
 * The four passed buy rules of 2026-12-02-rule-sweep, recomputed here from month-end closes with this file's own code.
 * Returns per rule the monthly gap series at the registered cost (0.10% per changed name) and at E1's 0.30%.
 */
export function recomputeRuleSweep(data, opts = {}) {
  const FIRST = opts.first ?? "2001-01";
  const months = [...new Set(Object.values(data).flatMap((rows) => rows.map(([m]) => m)).filter((m) => m >= FIRST))].sort().slice(0, -1);
  const ix = new Map(months.map((m, i) => [m, i]));
  const syms = Object.keys(data).sort();
  const px = syms.map((s) => {
    const row = new Array(months.length).fill(null);
    for (const [m, c] of data[s]) if (ix.has(m) && c > 0) row[ix.get(m)] = c;
    return row;
  });
  const pctl = (vals, p) => {
    const a = [...vals].sort((x, y) => x - y);
    const pos = p * (a.length - 1);
    const lo = Math.floor(pos);
    return a[lo] + (a[Math.min(lo + 1, a.length - 1)] - a[lo]) * (pos - lo);
  };
  const ids = ["B12", "B14", "B17", "B20"];
  const out = Object.fromEntries(ids.map((id) => [id, { months: [], gap: [], gapReal: [], prev: new Set() }]));
  for (let t = 36; t < months.length - 1; t++) {
    const rows = [];
    for (let k = 0; k < syms.length; k++) {
      const c = px[k];
      if (c[t + 1] == null) continue;
      let ok = true;
      for (let j = t - 36; j <= t; j++) if (c[j] == null) { ok = false; break; }
      if (!ok) continue;
      const rets = [];
      for (let j = t - 11; j <= t; j++) rets.push(c[j] / c[j - 1] - 1);
      const mu = meanOf(rets);
      rows.push({
        k,
        next: c[t + 1] / c[t] - 1,
        r1: c[t] / c[t - 1] - 1,
        r12: c[t] / c[t - 12] - 1,
        lt: c[t - 12] / c[t - 36] - 1,
        hi: c[t] / Math.max(...c.slice(t - 12, t + 1)),
        vol: Math.sqrt(rets.reduce((s, x) => s + (x - mu) ** 2, 0) / 11),
      });
    }
    if (!rows.length) continue;
    const allMean = meanOf(rows.map((r) => r.next));
    const vol90 = pctl(rows.map((r) => r.vol), 0.9);
    const lt10 = pctl(rows.map((r) => r.lt), 0.1);
    const r1290 = pctl(rows.map((r) => r.r12), 0.9);
    const pick = { B12: (r) => r.vol >= vol90, B14: (r) => r.hi <= 0.5, B17: (r) => r.lt <= lt10, B20: (r) => r.r12 >= r1290 && r.r1 < 0 };
    for (const id of ids) {
      const f = rows.filter(pick[id]);
      const o = out[id];
      const first = o.months.length === 0 && o.prev.size === 0;
      if (f.length < 10) { o.prev = new Set(f.map((r) => r.k)); continue; }
      const turnover = first ? 1 : f.filter((r) => !o.prev.has(r.k)).length / f.length;
      const fm = meanOf(f.map((r) => r.next));
      o.months.push(months[t + 1]);
      o.gap.push(fm - 0.001 * turnover - allMean);
      o.gapReal.push(fm - COSTS.largeStock * turnover - allMean);
      o.prev = new Set(f.map((r) => r.k));
    }
  }
  // Halves split by date over every graded month from 2004-02 (the first half takes floor(n/2) months); a rule's own
  // months with fewer than 10 flagged stocks are left out of whichever half they fall in.
  const graded = months.slice(37).filter((m) => m >= "2004-02");
  const splitAt = graded[Math.floor(graded.length / 2)];
  const res = {};
  for (const id of ids) {
    const o = out[id];
    const from = o.months.findIndex((m) => m >= "2004-02");
    const g = o.gap.slice(from), gr = o.gapReal.slice(from), ms = o.months.slice(from);
    const h = ms.findIndex((m) => m >= splitAt);
    const last36 = gr.slice(-36);
    res[id] = {
      months: g.length,
      splitAt,
      from: ms[0],
      to: ms.at(-1),
      registered: { first: tOf(g.slice(0, h)), second: tOf(g.slice(h)) },
      real: { first: tOf(gr.slice(0, h)), second: tOf(gr.slice(h)), last36: tOf(last36) },
      series: gr,
    };
  }
  return res;
}

// ------------------------------------------------------------------ independent recompute 2: the session before a holiday

/** SPY sessions before an NYSE full-day holiday against all other sessions, 2006 on, with the site's calendar. */
export function recomputePreHoliday(bars, isSession, from = "2006-01-01") {
  const pre = [], other = [];
  for (let i = 1; i < bars.length - 1; i++) {
    const [day, c] = bars[i];
    if (day < from) continue;
    const r = c / bars[i - 1][1] - 1;
    // A weekday strictly between this session and the next one that is not a session is a holiday closure.
    let holiday = false;
    const next = bars[i + 1][0];
    for (let d = new Date(`${day}T12:00:00Z`); ; ) {
      d = new Date(d.getTime() + 86400_000);
      const s = d.toISOString().slice(0, 10);
      if (s >= next) break;
      const wd = d.getUTCDay();
      if (wd !== 0 && wd !== 6 && !isSession(s)) holiday = true;
    }
    (holiday ? pre : other).push(r);
  }
  const a = tOf(pre), b = tOf(other);
  const d = a.mean - b.mean;
  const se = Math.sqrt(a.se ** 2 + b.se ** 2);
  return { from, to: bars.at(-1)[0], pre: pre.length, other: other.length, d, se, t: d / se, afterCost: d - COSTS.spy, tAfter: (d - COSTS.spy) / se, perYear: pre.length / ((Date.parse(bars.at(-1)[0]) - Date.parse(from)) / 3.156e10) };
}

// ------------------------------------------------------------------ the multiple-testing family

/** Every readable one-sided p across the register's return and direction tests (E3). */
export async function family() {
  const cells = [];
  const add = (registerId, label, p) => cells.push({ registerId, label, p: Number.isFinite(p) ? p : null });
  const br = (await import(`${ROOT}src/lib/breakout-results.ts`)).breakoutResults;
  for (const [kind, cls] of Object.entries(br.classes)) for (const u of cls?.rules ?? []) add(br.registerId, `${kind}: ${u.id}`, pOfWeakest(u.halves.flatMap((h) => [h.z, h.matchedZ])));
  const rs = (await import(`${ROOT}src/lib/rule-sweep-results.ts`)).ruleSweepResults;
  for (const u of rs.rules) add(rs.registerId, u.id, pOfWeakest([u.t.first, u.t.second]));
  const ol = (await import(`${ROOT}src/lib/options-lean-results.ts`)).optionsLeanResults;
  for (const c of ol.cells) add(ol.registerId, c.label, pOfWeakest([c.arm === "puts" ? -c.first.t : c.first.t, c.arm === "puts" ? -c.second.t : c.second.t]));
  const sg = (await import(`${ROOT}src/lib/sentiment-gauges-results.ts`)).sentimentGaugesResults;
  for (const g of sg.gauges) for (const c of g.cells ?? []) add(sg.registerId, `${g.id} ${c.side} ${c.h}`, c.p);
  const h9 = (await import(`${ROOT}src/lib/h9-maker-taker-results.ts`)).h9MakerTaker;
  for (const c of h9.cells) add(h9.registerId, c.label, pOfWeakest([c.halves.postEarly.t, c.halves.postLate.t]));
  const ch = (await import(`${ROOT}src/lib/cheap-stocks-results.ts`)).cheapStocksResults;
  for (const a of ch.arms) add(ch.registerId, a.id, pOfWeakest([a.first.z, a.second.z]));
  const cd = (await import(`${ROOT}src/lib/crypto-dev-results.ts`)).cryptoDevResults;
  for (const p of cd.parts) add(cd.registerId, `${p.h} days`, p.p);
  const lg = (await import(`${ROOT}src/lib/explosive-direction-results.ts`));
  const logit = lg.explosiveDirectionLogit ?? null;
  for (const c of logit?.judge ?? []) add(logit.registerId, `${c.cls} ${c.h}`, Number.isFinite(c.nwT) ? 1 - normCdf(c.nwT) : null);
  const hr = await import(`${ROOT}src/lib/history-results.ts`);
  for (const key of ["historySeasonality", "historyExtremes", "historyLeadLag", "historyWeekend"]) {
    const f = hr[key];
    for (const c of f?.cells ?? []) add(f.registerId, c.label ?? c.id, c.heldOut && Number.isFinite(c.heldOut.t) ? 1 - normCdf(c.heldOut.t) : null);
  }
  const ea = (await import(`${ROOT}src/lib/explosive-v3-results.ts`)).explosiveAssetsResults;
  for (const c of ea?.tests ?? []) add(ea.registerId, `${c.id} ${c.group} ${c.side}`, c.judge?.p ?? null);
  const q = bh(cells.map((c) => c.p));
  const hq = holm(cells.map((c) => c.p));
  return cells.map((c, i) => ({ ...c, bh: r4(q[i]), holm: r4(hq[i]) }));
}

// ------------------------------------------------------------------ the ledger rows

export async function build() {
  const imp = async (f) => import(`${ROOT}src/lib/${f}`);
  const { LEDGER } = await imp("test-ledger.ts");
  const register = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries.filter((e) => typeof e?.id === "string");
  const verdictOf = async (id) => {
    try {
      return (await LEDGER[id].read(register)).verdict;
    } catch {
      return "see results file";
    }
  };
  const fam = await family();
  const cell = (registerId, label) => fam.find((c) => c.registerId === registerId && c.label === label) ?? null;
  const bhLine = (c) => (c ? `BH ${c.bh <= 0.05 ? "survives" : "does not survive"} (adjusted p ${c.bh}) across ${fam.length} cells` : `not in the ${fam.length}-cell family (no return p)`);
  const notes = [];

  // Independent recomputations.
  let sweep = null;
  if (existsSync(`${CACHE}monthly-full.json`)) sweep = recomputeRuleSweep(JSON.parse(readFileSync(`${CACHE}monthly-full.json`, "utf8")));
  else notes.push("monthly-full.json not found: the rule-sweep recompute was skipped.");
  let holiday = null;
  if (existsSync(`${CACHE}below-line-swing-yahoo-SPY.json`)) {
    const { isSession } = await imp("nyse-calendar.ts");
    holiday = recomputePreHoliday(JSON.parse(readFileSync(`${CACHE}below-line-swing-yahoo-SPY.json`, "utf8")), isSession);
  } else notes.push("SPY cache not found: the holiday recompute was skipped.");

  const rows = [];
  const row = (r) => rows.push({ verdictRegistered: null, ...r });

  // 1. Options: heaviest call buying.
  {
    const r = (await imp("options-lean-results.ts")).optionsLeanResults;
    const c = r.cells.find((x) => x.id === "calls-20");
    const f = cell(r.registerId, c.label);
    row({
      id: "options-calls-top-fifth", boardIds: ["options-calls-top-fifth"], where: "Today's board; Buying windows (context only since tier rule v2); Options",
      name: "Heaviest call buying (top fifth by call share), next 20 sessions", registerIds: [r.registerId, "2026-12-06-sentiment-agreement-forward"], verdictRegistered: await verdictOf(r.registerId),
      effect: { mean: r4(c.whole.mean), lo: r4(c.whole.mean - 1.96 * c.whole.se), hi: r4(c.whole.mean + 1.96 * c.whole.se), unit: "return over 20 sessions against the same-day average stock" },
      events: `${c.sessions} sessions, ${r.from} to ${r.to} (heavily overlapping 20-session windows; about ${Math.round(c.sessions / 20)} independent)`,
      outOfSample: `split ${c.split}: ${pctS(c.first.mean, 2)} then ${pctS(c.second.mean, 2)}`,
      costs: `test's own 0.5% round trip: ${pctS(c.afterCost.first.mean, 2)} (t ${c.afterCost.first.t}) then ${pctS(c.afterCost.second.mean, 2)} (t ${c.afterCost.second.t})`,
      survivesCosts: false, multiple: bhLine(f), survivesMultiple: f ? f.bh <= 0.05 : null,
      baseline: `against the same-day average listed stock; ranked against each stock's own usual call share it was ${pctS(r.checks.againstUsual.find((x) => x.id === "calls-20")?.mean, 2)} (t ${r.checks.againstUsual.find((x) => x.id === "calls-20")?.t})`,
      decay: `later half ${r2(c.second.mean / c.first.mean)} of the earlier`, capacity: "liquid optioned stocks; capacity is not the limit, cost is",
      verdict: "edge before costs only",
      line: `Before costs the top fifth beat the average stock by ${pctS(c.whole.mean, 2)} over 20 sessions; after a 0.5% round trip it was ${pctS(c.afterCost.second.mean, 2)} in the later half, so no edge after costs.`,
    });
  }
  // 2. Kalshi maker at 91-99.
  {
    const r = (await imp("h9-maker-taker-results.ts")).h9MakerTaker;
    const c = r.cells.find((x) => x.label === "Maker buying at 91-99¢");
    const f = cell(r.registerId, c.label);
    const a = c.halves.all, pre = c.halves.pre, post = c.halves.post;
    row({
      id: "kalshi-maker-dear", boardIds: ["kalshi-maker-dear"], where: "Today's board; Bets",
      name: "Kalshi contracts at 91-99¢, bought as the resting (maker) side", registerIds: [r.registerId, "2026-12-06-paper-market-making"], verdictRegistered: await verdictOf(r.registerId),
      effect: { mean: r4(post.mean), lo: r4(post.mean - 1.96 * post.se), hi: r4(post.mean + 1.96 * post.se), unit: "return per dollar after Kalshi's fee, May to November 2025" },
      events: `${post.events} events in ${post.clusters} series-day clusters after May 2025; ${a.events} over the whole archive`,
      outOfSample: `before May 2025 ${pctS(pre.mean, 1)} (t ${pre.t}); after ${pctS(post.mean, 1)} (t ${post.t}); whole archive ${pctS(a.mean, 1)} (t ${a.t})`,
      costs: "Kalshi's maker fee is in the figure; a newcomer's place in the queue (filled later, more often just before the price moves against it) is not",
      survivesCosts: null, multiple: bhLine(f), survivesMultiple: f ? f.bh <= 0.05 : null,
      baseline: "the market's own price (a fill at the price is break-even before fees)",
      decay: "the sign flipped: it lost before May 2025 and earned after", capacity: `$${Math.round(r.cells.find((x) => x.label === c.label).dollars.post / 1e6)}M traded in the cell after May 2025, but a newcomer joins the back of each queue`,
      verdict: "no edge",
      line: `Over the whole archive the maker at 91-99¢ earned ${pctS(a.mean, 1)} per dollar after the fee (t ${a.t}); it earned ${pctS(post.mean, 1)} only after May 2025, and a new resting order fills worse than the ones scored, so no edge is shown.`,
    });
  }
  // 3-4. Breakout rules.
  {
    const r = (await imp("breakout-results.ts")).breakoutResults;
    for (const [boardId, kind, id, name, cost] of [["breakout-htf-stocks", "equity", "highTightFlag", "High tight flag (stocks), next 60 sessions", r.costs.equity], ["breakout-trend-futures", "futures", "trendTemplate", "Trend template (futures), next 60 bars", r.costs.futures]]) {
      const u = r.classes[kind].rules.find((x) => x.id === id);
      const [h1, h2] = u.halves;
      const f = cell(r.registerId, `${kind}: ${id}`);
      const n = h1.n + h2.n;
      const pooled = (h1.meanExcessReturn * h1.n + h2.meanExcessReturn * h2.n) / n;
      const pooledSe = Math.sqrt((h1.returnSe * h1.n) ** 2 + (h2.returnSe * h2.n) ** 2) / n;
      row({
        id: boardId, boardIds: [boardId], where: "Today's board; Buying windows (tier 2, bigger swings); Chart patterns",
        name, registerIds: [r.registerId, "2026-12-05-breakout-rules-forward"], verdictRegistered: await verdictOf(r.registerId),
        effect: { mean: r4(pooled), lo: r4(pooled - 1.96 * pooledSe), hi: r4(pooled + 1.96 * pooledSe), unit: `excess return over 60 bars after the test's ${pctU(cost, 1)} cost` },
        events: `${n} flags on ${u.distinct.join(" and ")} distinct ${kind === "equity" ? "stocks" : "futures"} in the two halves`,
        outOfSample: `halves: ${pctS(h1.meanExcessReturn, 1)} (z ${r2(h1.returnZ)}) then ${pctS(h2.meanExcessReturn, 1)} (z ${r2(h2.returnZ)}); median excess ${pctS(u.medianExcess, 1)}`,
        costs: `the test's own ${pctU(cost, 1)} round trip is in the figure`,
        survivesCosts: false, multiple: `${bhLine(f)} (on its hit-rate measure)`, survivesMultiple: f ? f.bh <= 0.05 : null,
        baseline: `sharp-rise rate ${pctU(h2.rate)} against ${pctU(h2.baseRate)} for its class${h2.collapseRate > 1.5 * h2.baseCollapseRate ? `, but collapses ${pctU(h2.collapseRate)} against ${pctU(h2.baseCollapseRate)}: it marks bigger swings, not a higher return` : `; collapses ${pctU(h2.collapseRate, 2)} against ${pctU(h2.baseCollapseRate, 2)}, no more often than its class`}`,
        decay: `later-half excess ${r2(h2.meanExcessReturn / h1.meanExcessReturn)} of the earlier`, capacity: kind === "equity" ? "mostly small, volatile stocks" : `only ${u.distinct[1]} futures markets`,
        verdict: kind === "equity" ? "no edge" : "not yet testable",
        line: kind === "equity"
          ? `It came before more sharp rises (${pctU(h2.rate)} against ${pctU(h2.baseRate)}) and more collapses; its average excess return after cost was ${pctS(pooled, 1)} and not different from zero, so no edge in price.`
          : `Excess return after cost was ${pctS(h1.meanExcessReturn, 1)} and ${pctS(h2.meanExcessReturn, 1)} in the two halves, each half under 2 standard errors on ${u.distinct[1]} markets (pooled ${pctS(pooled, 1)}, z ${r2(pooled / pooledSe)}, short of the register-wide false-discovery check): not yet shown.`,
      });
    }
  }
  // 5-6. Under $10 arms.
  {
    const r = (await imp("cheap-stocks-results.ts")).cheapStocksResults;
    for (const arm of r.arms) {
      const g1 = arm.first.avg - arm.first.baseAvg, g2 = arm.second.avg - arm.second.baseAvg;
      const c1 = g1 - COSTS.cheapStock, c2 = g2 - COSTS.cheapStock;
      const f = cell(r.registerId, arm.id);
      row({
        id: `cheap-arm-${arm.id.toLowerCase()}`, boardIds: [`cheap-arm-${arm.id.toLowerCase()}`], where: "Today's board; Buying windows (tier 2); Under $10",
        name: `Under $10: ${arm.label.toLowerCase()}, next 20 sessions`, registerIds: [r.registerId], verdictRegistered: await verdictOf(r.registerId),
        effect: { mean: r4(g2), lo: r4(g2 - 1.96 * arm.second.retSe), hi: r4(g2 + 1.96 * arm.second.retSe), unit: "20-session return against any cheap stock, later half, before costs" },
        events: `${arm.first.n + arm.second.n} flags over ${arm.first.months + arm.second.months} months (${arm.summary.flagged.stocks} stocks)`,
        outOfSample: `before costs ${pctS(g1, 1)} (t ${r2(g1 / arm.first.retSe)}) then ${pctS(g2, 1)} (t ${r2(g2 / arm.second.retSe)})`,
        costs: `at a 1.0% round trip (stocks $1 to $10): ${pctS(c1, 1)} (t ${r2(c1 / arm.first.retSe)}) then ${pctS(c2, 1)} (t ${r2(c2 / arm.second.retSe)}); the test charged no cost on returns`,
        survivesCosts: c1 / arm.first.retSe >= 2 && c2 / arm.second.retSe >= 2,
        multiple: `${bhLine(f)} (on its jump-rate measure)`, survivesMultiple: f ? f.bh <= 0.05 : null,
        baseline: `any cheap stock averaged ${pctS(r.base.whole.avg, 1)} per 20 sessions on this list of survivors (about ${pctU((1 + r.base.whole.avg) ** 12.6 - 1)} a year), a sign of how much the missing failed companies flatter it`,
        decay: `later half ${pctS(g2, 1)} against ${pctS(g1, 1)} earlier`, capacity: "stocks from $1 to under $10, often thinly traded: spreads and impact are the binding cost",
        verdict: g1 > 0 && g2 > 0 && g1 / arm.first.retSe >= 2 && g2 / arm.second.retSe >= 2 ? (c1 / arm.first.retSe >= 2 && c2 / arm.second.retSe >= 2 ? "real edge after costs" : "edge before costs only") : "no edge",
        line: g1 > 0 && g2 > 0 && g1 / arm.first.retSe >= 2
          ? `Its flags beat any cheap stock by ${pctS(g1, 1)} and ${pctS(g2, 1)} over 20 sessions before costs; at a 1% round trip that is ${pctS(c1, 1)} and ${pctS(c2, 1)}, under 2 standard errors, on a survivors-only list.`
          : `Its flags jumped 30% more often but also fell 30% more often; their 20-session return against any cheap stock was ${pctS(g1, 1)} then ${pctS(g2, 1)}, so no edge in price.`,
      });
    }
  }
  // 7. Rule sweep: four monthly buy rules.
  {
    const r = (await imp("rule-sweep-results.ts")).ruleSweepResults;
    const passed = r.rules.filter((u) => u.verdict === "PASS");
    const sub = [];
    for (const u of passed) {
      const f = cell(r.registerId, u.id);
      const re = sweep?.[u.id] ?? null;
      const dsr = re ? deflatedSharpe(re.series, r.rules.length) : null;
      const survivorRule = ["B12", "B14", "B17"].includes(u.id);
      const realOk = re ? re.real.second.t >= 2 && re.real.first.t >= 2 : null;
      sub.push({
        id: u.id, label: u.label, gapWhole: u.gap.whole, gapFirst: u.gap.first, gapSecond: u.gap.second, gapLast5: u.gap.last5, tFirst: u.t.first, tSecond: u.t.second, turnover: u.turnover,
        bh: f?.bh ?? null, holm: f?.holm ?? null,
        recompute: re ? { months: re.months, from: re.from, to: re.to, regFirst: r4(re.registered.first.mean), regSecond: r4(re.registered.second.mean), regTFirst: r2(re.registered.first.t), regTSecond: r2(re.registered.second.t), realFirst: r4(re.real.first.mean), realSecond: r4(re.real.second.mean), realTFirst: r2(re.real.first.t), realTSecond: r2(re.real.second.t), last36: r4(re.real.last36.mean), last36T: r2(re.real.last36.t) } : null,
        deflatedSharpe: dsr,
        // Passed at the registered 0.10% cost by definition (it is on the passed list); E5 decides the rest.
        verdict: survivorRule ? "not yet testable" : realOk && f && f.bh <= 0.05 ? "real edge after costs" : "edge before costs only",
        why: survivorRule ? "picks fallen or wild stocks, exactly what a list of today's survivors flatters most; untestable without delisted companies" : null,
      });
    }
    const real = sub.filter((s) => s.verdict === "real edge after costs");
    row({
      id: "rule-sweep-buy", boardIds: ["rule-sweep-buy"], where: "Today's board; Buying windows (tier 1, leans up); stock pages",
      name: "Monthly buy rules that passed the rule sweep (B12, B14, B17, B20)", registerIds: [r.registerId], verdictRegistered: await verdictOf(r.registerId),
      effect: { mean: real[0]?.gapWhole ?? null, lo: null, hi: null, unit: real.length ? `monthly gap over the average $1 billion+ stock after the test's cost (${real[0].id})` : "monthly gap over the average $1 billion+ stock after the test's cost" },
      events: `${r.months} months, ${r.from} to ${r.to}; ${r.stocks.first} to ${r.stocks.last} stocks a month`,
      outOfSample: sub.map((s) => `${s.id} ${pctS(s.gapFirst, 2)} then ${pctS(s.gapSecond, 2)} a month`).join("; "),
      costs: sub.map((s) => `${s.id} at 0.30% per changed name: ${s.recompute ? `${pctS(s.recompute.realFirst, 2)} (t ${s.recompute.realTFirst}) then ${pctS(s.recompute.realSecond, 2)} (t ${s.recompute.realTSecond})` : "not recomputed"}`).join("; "),
      survivesCosts: sub.some((s) => s.recompute && s.recompute.realTFirst >= 2 && s.recompute.realTSecond >= 2),
      multiple: sub.map((s) => `${s.id} BH ${s.bh}, deflated Sharpe ${s.deflatedSharpe?.dsr ?? "–"}`).join("; ") + ` (family of ${fam.length}; the test's own shuffle bar covers its 34 rules)`,
      survivesMultiple: sub.some((s) => s.bh != null && s.bh <= 0.05),
      baseline: `the equal-weight average of the same $1 billion+ survivors (${pctS(r.averageStock.monthly, 2)} a month, itself flattered)`,
      decay: sub.map((s) => `${s.id} last five years ${pctS(s.gapLast5, 2)}${s.recompute ? `, last 36 months ${pctS(s.recompute.last36, 2)} (t ${s.recompute.last36T})` : ""}`).join("; "),
      capacity: "US stocks worth $1 billion or more: liquid",
      verdict: real.length ? "real edge after costs" : sub.some((s) => s.verdict === "not yet testable") ? "not yet testable" : "edge before costs only",
      line: (() => {
        const surv = sub.filter((s) => s.verdict === "not yet testable");
        const before = sub.filter((s) => s.verdict === "edge before costs only");
        const parts = [];
        if (real.length) parts.push(`${real.map((s) => s.id).join(", ")} beat the average large stock after a 0.30% cost in both halves and survive the register-wide check.`);
        if (surv.length) parts.push(`${surv.map((s) => `${s.id} ${pctS(s.recompute?.realSecond, 1)}`).join(", ")} a month over the average large stock after a 0.30% cost (later half), but they pick fallen or wild stocks, which a list of today's survivors flatters most, and none survives the register-wide false-discovery check.`);
        if (before.length) parts.push(`${before.map((s) => s.id).join(", ")} falls under 2 standard errors at a 0.30% cost (it changes most of its list each month).`);
        return parts.join(" ");
      })(),
      parts: sub,
    });
  }
  // 8. Earnings record.
  {
    const r = (await imp("earnings-beat-results.ts")).earningsBeatResults;
    const k3 = r.byK.find((x) => x.k === 3);
    row({
      id: "earnings-record", boardIds: ["earnings-record"], where: "Today's board; stock pages (Catalysts)",
      name: "Beat analysts' forecast in each of the last three reports", registerIds: [r.registerId, "2026-12-07-pead-history"], verdictRegistered: await verdictOf(r.registerId),
      effect: { mean: r.whole.d, lo: r4(r.whole.d - 1.96 * r.whole.se), hi: r4(r.whole.d + 1.96 * r.whole.se), unit: "chance of beating the forecast, three-beat record minus 0-1 beats" },
      events: `${r.used} companies, one quarter of outcomes (one cross-section, not independent over time)`,
      outOfSample: "split by alternating symbol, not by date: there was one quarter of outcomes",
      costs: "not a price test; the price drift after a report (2026-12-07-pead-history) found no edge",
      survivesCosts: null, multiple: "not a return claim", survivesMultiple: null,
      baseline: `every company beat ${pctU(r.baseRate)} of the time; three-beat companies ${pctU(k3.beat)}`,
      decay: "one quarter: cannot be read", capacity: "–",
      verdict: "no edge",
      line: `It forecasts a beat (${pctU(k3.beat)} against ${pctU(r.baseRate)}), not a price move; the price test after reports found no edge, so it gives no advantage in the market.`,
    });
  }
  // 9. Commodity direction after an unusual move.
  {
    const m = await imp("explosive-direction-results.ts");
    const lg = m.explosiveDirectionLogit;
    const c = lg.judge.find((x) => x.cls === "commodity" && x.h === 10);
    const f = cell(lg.registerId, "commodity 10");
    row({
      id: "commodity-direction-10", boardIds: [], where: "Explosive (assets list: commodity rows show Up or Down)",
      name: "Walk-forward direction model, commodities, 10 sessions after an unusual move", registerIds: [lg.registerId, "2026-12-07-explosive-direction-commodity-forward"], verdictRegistered: await verdictOf(lg.registerId),
      effect: { mean: c.monthlyMean, lo: null, hi: null, unit: "monthly mean return of following the call, after the test's 0.10% cost" },
      events: `${c.events} events over ${c.months} months (overlapping 10-session windows; Newey-West t ${c.nwT})`,
      outOfSample: `held-out judge stretch from 2024-07; halves ${pctS(c.halves[0], 2)} then ${pctS(c.halves[1], 2)}`,
      costs: "the test's 0.10% futures round trip is in the figure",
      survivesCosts: c.nwT >= 2, multiple: bhLine(f), survivesMultiple: f ? f.bh <= 0.05 : null,
      baseline: `right ${pctU(c.model.hit)} of the time against ${pctU(c.alwaysUp.hit)} for 'always up' and 50% for a coin flip`,
      decay: `later half ${r2(c.halves[1] / c.halves[0])} of the earlier`, capacity: "liquid front-month futures",
      // Math audit 3: the figure is already after the test's 0.10% cost, so a t of 2 is not "before costs only"; what it
      // lacks is the register-wide false-discovery check, so the forward record decides ("not yet testable").
      verdict: f && f.bh <= 0.05 && c.nwT >= 2 && c.halves[1] > 0 ? "real edge after costs" : c.nwT >= 2 ? "not yet testable" : "no edge",
      line: `Right ${pctU(c.model.hit)} of the time after an unusual move (${pctS(c.monthlyMean, 2)} a month after cost, Newey-West t ${c.nwT}), but the later half was ${r2(c.halves[1] / c.halves[0])} of the earlier and it does not survive the register-wide false-discovery check; the forward record decides.`,
    });
  }
  // 10. Market history: the session before a holiday.
  {
    const hr = await imp("history-results.ts");
    const s1 = hr.historySeasonality.cells.find((x) => x.id === "S1");
    const s2 = hr.historySeasonality.cells.find((x) => x.id === "S2");
    const f1 = cell(hr.historySeasonality.registerId, s1.label);
    row({
      id: "history-pre-holiday", boardIds: [], where: "What works: Market history",
      name: "The session before a market holiday", registerIds: [hr.historySeasonality.registerId, "2026-12-07-history-signals-forward"], verdictRegistered: await verdictOf(hr.historySeasonality.registerId),
      effect: { mean: s1.heldOut.d, lo: r4(s1.heldOut.d - 1.96 * (s1.heldOut.d / s1.heldOut.t)), hi: r4(s1.heldOut.d + 1.96 * (s1.heldOut.d / s1.heldOut.t)), unit: "one-session return over other sessions, 2006 on" },
      events: `${s1.heldOut.flagged} pre-holiday sessions since 2006 (about 9 a year)`,
      outOfSample: `${pctS(s1.first.d, 2)}, ${pctS(s1.second.d, 2)}, then ${pctS(s1.heldOut.d, 2)} held out (t ${s1.heldOut.t})${holiday ? `; recomputed on SPY ${holiday.from} to ${holiday.to}: ${pctS(holiday.d, 3)} (t ${r2(holiday.t)}, ${holiday.pre} sessions)` : ""}`,
      costs: holiday ? `SPY round trip 0.02%: ${pctS(holiday.afterCost, 3)} a session (t ${r2(holiday.tAfter)})` : "–",
      survivesCosts: holiday ? holiday.tAfter >= 2 : null, multiple: bhLine(f1), survivesMultiple: f1 ? f1.bh <= 0.05 : null,
      baseline: "the average session (buy-and-hold earns the average session every day)",
      decay: `held-out ${r2(s1.heldOut.d / s1.first.d)} of the first half`, capacity: "SPY: unlimited; but about 9 sessions a year, so roughly 1% a year at most",
      verdict: holiday && holiday.tAfter >= 2 && f1 && f1.bh <= 0.05 ? "real edge after costs" : holiday && holiday.tAfter > 0 ? "not yet testable" : "no edge",
      line: holiday ? `Since 2006 the session before a holiday beat other sessions by ${pctS(holiday.d, 2)} on SPY (t ${r2(holiday.t)}); it has shrunk to about ${r2(s1.heldOut.d / s1.first.d)} of its early size and adds roughly 1% a year at most.` : `Held out since 2006: ${pctS(s1.heldOut.d, 2)} a session (t ${s1.heldOut.t}).`,
    });
    const f2 = cell(hr.historySeasonality.registerId, s2.label);
    row({
      id: "history-january-small", boardIds: [], where: "What works: Market history",
      name: "Small stocks against large stocks in January", registerIds: [hr.historySeasonality.registerId], verdictRegistered: await verdictOf(hr.historySeasonality.registerId),
      effect: { mean: s2.heldOut.d, lo: r4(s2.heldOut.d - 1.96 * (s2.heldOut.d / s2.heldOut.t)), hi: r4(s2.heldOut.d + 1.96 * (s2.heldOut.d / s2.heldOut.t)), unit: "January small-minus-large over other months, 2006 on" },
      events: `${s2.heldOut.flagged} Januaries since 2006`, outOfSample: `${pctS(s2.first.d, 1)}, ${pctS(s2.second.d, 1)}, then ${pctS(s2.heldOut.d, 1)} held out (t ${s2.heldOut.t})`,
      costs: "smallest tenth of stocks: costs of 1% or more a round trip take most of a 1.5% gap", survivesCosts: false, multiple: bhLine(f2), survivesMultiple: f2 ? f2.bh <= 0.05 : null,
      baseline: "small minus large in other months", decay: `held-out ${r2(s2.heldOut.d / s2.first.d)} of the first half`, capacity: "the smallest tenth of US stocks: thin",
      verdict: "no edge",
      line: `It was large before 2006 (${pctS(s2.first.d, 1)}) and ${pctS(s2.heldOut.d, 1)} since (t ${s2.heldOut.t}), less than the cost of trading the smallest stocks.`,
    });
    const ex = hr.historyExtremes.cells.filter((x) => x.verdict === "passed");
    row({
      id: "history-extremes", boardIds: [], where: "What works: Market history",
      name: "After the market's most extreme weeks and months", registerIds: [hr.historyExtremes.registerId, "2026-12-07-history-signals-forward"], verdictRegistered: await verdictOf(hr.historyExtremes.registerId),
      effect: { mean: null, lo: null, hi: null, unit: "next-period return over other sessions" },
      events: ex.map((x) => `${x.id} ${x.heldOut.episodes} episodes since 2006`).join("; "),
      outOfSample: ex.map((x) => `${x.id} held out ${pctS(x.heldOut.d, 2)} (t ${x.heldOut.t})`).join("; "),
      costs: "SPY cost is negligible", survivesCosts: false, multiple: ex.map((x) => `${x.id} ${bhLine(cell(hr.historyExtremes.registerId, x.label))}`).join("; "), survivesMultiple: false,
      baseline: "other sessions", decay: "every held-out figure under 2 standard errors", capacity: "SPY",
      verdict: "not yet testable",
      line: `${ex.length} of ${hr.historyExtremes.cells.length} checks passed before 2006, but since 2006 none is above 2 standard errors (${ex.map((x) => `t ${x.heldOut.t}`).join(", ")}) on 20 to 40 episodes; the forward record decides.`,
    });
  }
  // 11. Short-end fear gauge.
  {
    const r = (await imp("sentiment-gauges-results.ts")).sentimentGaugesResults;
    const g = r.gauges.find((x) => x.id === "vix9d-ratio");
    const c = g.cells.find((x) => x.verdict === "PASS");
    const f = cell(r.registerId, `vix9d-ratio ${c.side} ${c.h}`);
    row({
      id: "sentiment-vix9d", boardIds: [], where: "Sentiment; Model picks score (input of the combined model)",
      name: "Short-end fear (VIX9D ÷ VIX) at an extreme, next 60 sessions", registerIds: [r.registerId], verdictRegistered: await verdictOf(r.registerId),
      effect: { mean: c.gap, lo: null, hi: null, unit: "SPY 60-session return after extreme fear over all days" },
      events: `${c.extremes} extreme days but only ${c.episodes} separate episodes since ${g.first}`,
      outOfSample: `halves ${pctS(c.half1, 1)} then ${pctS(c.half2, 1)}`,
      costs: "SPY cost is negligible", survivesCosts: null, multiple: `1 of ${r.cellsJudged} cells passed (${r.expectedFalse} expected by chance); ${bhLine(f)}`, survivesMultiple: f ? f.bh <= 0.05 : null,
      baseline: `all days (${pctS(c.baseMean, 1)} over 60 sessions)`, decay: "–", capacity: "SPY",
      verdict: "not yet testable",
      line: `One cell of ${r.cellsJudged} passed, about what chance gives (${r.expectedFalse}), on ${c.episodes} episodes; it does not survive the register-wide false-discovery check.`,
    });
  }
  // 12. Fund uptrend rule (What works headline).
  {
    const ft = (await imp("fund-trend-results.ts")).fundTrendResults;
    const mr = (await imp("matched-risk-results.ts")).matchedRisk;
    const rule = ft.rows.find((x) => x.id === "ma10"), always = ft.rows.find((x) => x.id === "always");
    const tr = mr.halves.map((h) => h.rules.find((x) => x.id === "trend"));
    row({
      id: "fund-uptrend", boardIds: [], where: "What works (headline); the model portfolio; $1K challenge yardstick",
      name: "Hold each broad fund only while it is above its 10-month average", registerIds: [mr.registerId], verdictRegistered: await verdictOf(mr.registerId),
      effect: { mean: rule.all.yearly - always.all.yearly, lo: null, hi: null, unit: "yearly return against always holding the same nine funds" },
      events: `${ft.months} months of nine funds (${ft.from} to ${ft.to}); the registered test: two halves of one US market series, 5 bear markets each`,
      outOfSample: `registered matched-risk test: worst fall smaller than a stock-and-cash mix with the same swing by ${tr.map((x) => `${(x.fallGain.mean * 100).toFixed(0)} percentage points (t ${r2(x.fallGain.t)})`).join(" and ")}, under the 2-standard-error bar`,
      costs: `0.10% a switch in the registered test (${r2(tr[1].rule ? mr.halves[1].rules.find((x) => x.id === "trend").switchesPerYear : NaN)} switches a year on its one series); about ${r2(rule.switchesPerYear)} fund switches a year across the nine funds on the page`, survivesCosts: null,
      multiple: "one registered test", survivesMultiple: null,
      baseline: `always holding: ${pctS(always.all.yearly, 1)} a year (worst fall ${pctS(always.all.worstFall, 0)}) against the rule's ${pctS(rule.all.yearly, 1)} (${pctS(rule.all.worstFall, 0)}); a mix holding less stock gives most of the same protection`,
      decay: `Sharpe gain over the matched mix ${r2(tr[0].sharpeGain.mean)} then ${r2(tr[1].sharpeGain.mean)}`, capacity: "broad funds: unlimited",
      verdict: "no edge",
      line: `It earned less than always holding (${pctS(rule.all.yearly, 1)} against ${pctS(always.all.yearly, 1)} a year) and its smaller falls could not be told apart from simply holding less stock in the registered test, so it is a way to swing less, not an edge.`,
    });
  }
  // 13. Volatility markers: squeeze, explosive, combined chance.
  {
    const sq = (await imp("squeeze-rebuilt-results.ts")).squeezeRebuiltHistory;
    row({
      id: "squeeze-explosive", boardIds: [], where: "Explosive stocks; Squeeze; Model picks score",
      name: "Squeeze and explosive scores (+25% within 10 sessions)", registerIds: [sq.registerId, "2026-12-07-squeeze-v2-history", "2026-12-07-explosive-v3-history", "2026-12-07-explosive-downside-history", "2026-12-07-combined-passed-signals-history", "2026-12-07-big-move-either-way-history"],
      verdictRegistered: await verdictOf(sq.registerId),
      effect: { mean: sq.likely.upRate - sq.likely.allUpRate, lo: null, hi: null, unit: "extra chance of +25% within 10 sessions" },
      events: `${sq.early.dates + sq.late.dates} prediction dates, about ${Math.round(sq.likely.perDate)} stocks a date`,
      outOfSample: `up 25%: ${pctU(sq.likely.upRate, 1)} against ${pctU(sq.likely.allUpRate, 1)}; down 25%: ${pctU(sq.likely.downRate, 1)} against ${pctU(sq.likely.allDownRate, 1)}`,
      costs: "no return test: the score is not judged on average return", survivesCosts: null, multiple: "hit-rate claims, not in the return family", survivesMultiple: null,
      baseline: "all stocks on the same dates: the score finds bigger moves in BOTH directions (2026-12-07-explosive-downside-history: no candidate told up from down)",
      decay: `up-rate gap ${((sq.early.likelyRate - sq.early.allRate) * 100).toFixed(1)} then ${((sq.late.likelyRate - sq.late.allRate) * 100).toFixed(1)} percentage points`, capacity: "mostly small, heavily shorted stocks",
      verdict: "no edge",
      line: `The scores find stocks likely to move a lot (up 25%: ${pctU(sq.likely.upRate, 1)} against ${pctU(sq.likely.allUpRate, 1)}) but they fall 25% more often too (${pctU(sq.likely.downRate, 1)} against ${pctU(sq.likely.allDownRate, 1)}); no test found a direction, so they are a swing warning, not a pick.`,
    });
  }
  // 14-20. Claims whose registered tests did not pass (or have not run), from the ledger's own words.
  const fromLedger = async (id, name, where, ids, verdict, extra) => {
    const vs = await Promise.all(ids.map(async (x) => ({ id: x, v: await verdictOf(x) })));
    const said = await (async () => { try { return (await LEDGER[ids[0]].read(register)).said ?? null; } catch { return null; } })();
    row({ id, boardIds: [], where, name, registerIds: ids, verdictRegistered: vs[0].v, effect: { mean: null, lo: null, hi: null, unit: "" }, events: extra.events ?? "–", outOfSample: said ? said.slice(0, 400) : "–", costs: extra.costs ?? "–", survivesCosts: null, multiple: "–", survivesMultiple: null, baseline: extra.baseline, decay: "–", capacity: "–", verdict, line: extra.line, related: vs });
  };
  await fromLedger("picks-top-ranked", "Top-ranked stocks and Model picks score (the stock-picking models)", "Top-ranked stocks (monthly); Model picks score; the model portfolio", ["2026-12-07-picks-engine-harness", "2026-12-02-picks-engine", "2026-12-07-picks-boosted-trees-holdout", "2026-12-02-model-stock-portfolio", "2026-12-07-outlook-5d-harness", "2026-12-07-drivers-ensemble-history"], "no edge", { baseline: "the average stock and SPY", line: "Every stock-picking model tested (the picks engine, boosted trees, the model portfolio, the 5-day outlook, the drivers ensemble) failed to beat the average stock after costs." });
  await fromLedger("bets-likeliest", "Likeliest winners and the site's chance on Kalshi and Polymarket", "Bets: likeliest winners, fair value, price ladder", ["2026-11-30-likelier-side", "2026-12-01-better-than-price", "2026-12-07-pm-price-ladder-history", "2026-12-01-polymarket-shrink", "2026-12-02-archive-discover-confirm", "2026-12-02-kalshi-longshot-fills"], "no edge", { baseline: "the exchange's own price", costs: "Kalshi and Polymarket fees", line: "No test found a side or a chance better than the exchange's own price after fees: the likeliest winner is the market's own favourite, not an edge." });
  await fromLedger("bets-cross-venue", "Cross-venue spreads (the same question on Kalshi and Polymarket)", "Bets: both exchanges", ["2026-12-06-h10-gap-sightings", "2026-12-06-cross-venue-lead-lag", "2026-12-02-archive-same-question"], "not yet testable", { baseline: "a gap that closes before both legs fill", costs: "both exchanges' fees and the time to fill two legs", line: "Gaps are being written down forward; on 2025's matched games neither exchange was the better forecast. Whether a gap can be locked in after fees is not yet tested." });
  await fromLedger("sports", "Sports: NFL game chances, props and lines", "Sports; NFL; props", ["2026-12-05-nfl-game-model-history", "2026-12-02-props-sportsbook-line", "2026-12-02-props-model-gate", "2026-12-07-props-usage-matchup-forward", "2026-12-02-devig-method"], "no edge", { baseline: "the betting market's own price", line: "The NFL game model was worse than the betting market (2018-2025); props have no graded pairs yet. The better de-vig method is a method, worth 0.085% in score, not an edge against the book." });
  await fromLedger("weather", "Weather questions (corrected forecast against the market)", "Bets: weather", ["2026-12-02-weather-corrected-pick-hit", "2026-12-02-weather-bias-correction", "2026-12-02-weather-forward-nbm"], "no edge", { baseline: "the market's favourite range", line: "The station correction beat the raw forecast, but its likeliest range was right less often than the market's favourite in both halves: the market already prices it in." });
  await fromLedger("congress", "Politicians' trades", "Politicians' trades", ["2026-12-07-congress-trades-history", "2026-12-07-congress-self-directed-history", "2026-12-07-congress-clusters-history", "2026-12-07-congress-fast-filers-history", "2026-12-07-congress-sells-history", "2026-12-07-congress-member-persistence-history"], "no edge", { baseline: "SPY over the same sessions", line: "Buying after House members' disclosed buys (all, self-directed, clusters, fast filers) or selling after their sells did not beat SPY; members' records did not persist." });
  await fromLedger("catalysts", "Catalysts: size of the earnings move", "Catalysts; stock pages", ["2026-12-07-catalyst-size-history", "2026-12-07-catalyst-size-partb-net", "2026-12-07-catalyst-range-coverage", "2026-12-07-pead-history"], "not yet testable", { baseline: "the options market's own implied move (not yet compared)", line: "The size score ranks report moves better than volatility alone, but it has never been compared with the options market's implied move, the price a trader would pay: no edge is shown until it is (new test registered 2026-12-08)." });
  await fromLedger("options-flow", "Unusual options flow, skew, IV rank, dealer gamma", "Options", ["2026-12-07-unusual-clusters-forward", "2026-12-07-options-ivrank-forward", "2026-12-07-options-skew-forward", "2026-12-07-options-gex-range-forward", "2026-12-07-options-unusual-strikes-forward"], "not yet testable", { baseline: "the same-day average stock", line: "All written down forward from 2026-12-07; nothing is graded yet." });
  await fromLedger("crypto-dev", "Coins with fast-growing developer activity", "Coins: developer activity", ["2026-12-07-crypto-dev-history", "2026-12-07-crypto-dev-forward"], "not yet testable", { baseline: "Bitcoin after a 1% round trip", line: "The 90-day part passed on 15 weeks of data, but without one coin (ZEC) the gap turns negative; not yet testable." });
  await fromLedger("supply-shock", "Commodity supply shocks from headlines", "Commodities", ["2026-12-07-commodity-shock-headlines-forward", "2026-12-07-sources-owid-commodities"], "not yet testable", { baseline: "the commodity's own drift", line: "The yearly supply-data rule did not pass; the headline count is written down forward from 2026-12-08." });

  const counts = {};
  for (const r of rows) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
  return {
    generated: "2026-12-08",
    registerEntries: register.length,
    costsAssumed: COSTS,
    family: { cells: fam.length, holmSurvivors: fam.filter((c) => c.holm <= 0.05).length, bhSurvivors: fam.filter((c) => c.bh <= 0.05).map((c) => ({ registerId: c.registerId, label: c.label, bh: c.bh, holm: c.holm })), registerIds: [...new Set(fam.map((c) => c.registerId))].length },
    recompute: {
      ruleSweep: sweep ? Object.fromEntries(Object.entries(sweep).map(([k, v]) => [k, { months: v.months, from: v.from, to: v.to, regFirst: r4(v.registered.first.mean), regSecond: r4(v.registered.second.mean), regTFirst: r2(v.registered.first.t), regTSecond: r2(v.registered.second.t) }])) : null,
      preHoliday: holiday ? { from: holiday.from, to: holiday.to, pre: holiday.pre, other: holiday.other, d: r4(holiday.d), t: r2(holiday.t), afterCost: r4(holiday.afterCost), tAfter: r2(holiday.tAfter) } : null,
    },
    counts,
    notes,
    rows,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = await build();
  const body = JSON.stringify(out, null, 1);
  writeFileSync(
    `${ROOT}src/lib/edge-ledger-results.ts`,
    `// Generated by scripts/edge-ledger.mjs (edge audit 2026-12-08). Do not edit by hand.\nimport type { EdgeLedger } from "./edge-ledger.ts";\n\nexport const edgeLedger: EdgeLedger = ${body};\n`,
  );
  for (const r of out.rows) console.log(`${r.verdict.padEnd(22)} | ${r.id.padEnd(24)} | ${r.line}`);
  console.log(JSON.stringify({ family: out.family, recompute: out.recompute, counts: out.counts, notes: out.notes }, null, 1));
}
