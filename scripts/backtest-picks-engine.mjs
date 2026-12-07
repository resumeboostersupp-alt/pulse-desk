// The walk-forward history test of the picks engine, exactly as registered in
// research/register.json entry 2026-12-02-picks-engine, written to
// src/lib/picks-engine-results.ts.
//
//   node --experimental-strip-types scripts/backtest-picks-engine.mjs
//
// No network of any kind: everything is read from files already on disk.
//
// Data: data/cache/monthly-full.json, the complete monthly file made under the model portfolio's
// amendment (month-end closes with dividends folded in). The calendar, the dropped newest
// (unfinished) month and the stocks left out for a missing month are exactly that run's
// (buildCalendar, keepComplete, alignSeries in scripts/backtest-model-portfolio.mjs). Sectors:
// src/lib/universe-data.ts, as the model portfolio reads them.
//
// Every rule of the engine and its open choices are fixed in the header of src/lib/picks-engine.ts.
// The choices this script adds, fixed here BEFORE the script was first run, never changed after:
//   H1. The price for the "under $5" rule. The monthly file's closes are adjusted for splits and
//       dividends, so an old close can sit far below the price that was actually printed (NVIDIA's
//       adjusted January 2006 close is $0.34; it traded near $45). Testing $5 on adjusted closes
//       would shut out most of the later big winners for years. So the price used is the close
//       as printed then: the split-adjusted close in the saved raw response
//       (data/cache/monthly-full-raw/<symbol>.json, quote close) times every split ratio dated in
//       a later month. Dividends are not undone for this (the raw close does not fold them in).
//       A stock with no readable raw file falls back to its adjusted close; the count is reported.
//       Returns always come from the adjusted closes in monthly-full.json.
//   H2. History acts at every month-end from 2006-01 to the second-last calendar month; each act
//       is followed by one month of returns (case months 2006-02 to the last finished month). The
//       sums use stock-months from the first month any stock has 36 earlier closes. One more act
//       at the last finished month-end gives the lists held when history ended; it has no return.
//   H3. The average stock (the yardstick) each month: the plain average return of every stock in
//       the file with closes at both ends of the month, as in the model portfolio (choice 7).
//   H4. Halves: the model portfolio's halves() (first half gets floor(n/2) months); each half
//       needs 24 months or the result is VOID. Latest 5 years = the last 60 months.
//   H5. Placebo: within each training month, next month's return ranks are reordered at random
//       among that month's stocks (Fisher-Yates), before fitting; then the whole walk runs
//       unchanged. 200 shuffles, one mulberry32 stream seeded 20261202, shuffle by shuffle, month
//       by month in date order. "Beat 95% of them": the real whole-period BUY gap is above at
//       least 190 of the 200 shuffled gaps. "Clear the pass bar": the shuffle's BUY clears the
//       BUY bar, or its AVOID clears the AVOID bar; if either happens in more than 10% of
//       shuffles the harness is faulty and BOTH verdicts are VOID. The 95% requirement is
//       registered for BUY only; AVOID's place among the shuffles is reported, not used.
//   H6. Each reading alone: the same walk, the same rules and costs, fitted on that one reading
//       (the one-column part of the same sums). Reported, not used by any verdict.
//   H7. Hit rate: a pick "beat the average stock over its holding" when its own price gain from
//       the month-end it joined to the month-end it left (or the last finished month, if still
//       held) is above the average stock's compounded return over the same months; cost is not
//       taken off. For AVOID the hit is the opposite: the pick trailed the average stock. Also
//       reported: the share whose own price fell. Picks are counted in the block (half, latest
//       5 years) in which they joined.
//   H8. Trades a year and holding times follow the model portfolio (choices 5 and 12): the first
//       fill is left out of trades; holding time counts month-ends from joining to leaving, for
//       picks that left. Double cost applies to BUY only (AVOID is charged nothing as registered).
//   H9. Fitted weights over time: the nine weights at every month-end, rounded to 5 decimals.
//   H10. (Review fix, 2026-12-02.) The register's data field says the monthly file is used "2001 on".
//       The model portfolio's calendar starts at 2000-01, and the first run inherited that, so
//       readings at 2003 used 2000 closes. The calendar here is the model portfolio's cut to
//       2001-01 and later (historyCalendar), before the missing-month check: the first readings
//       are at 2004-01 and the first act at 2006-01 fits on 24 finished months, which is how the
//       registered 2006-01 start fits a 2001 data start. This conforms the run to a registered
//       field; it is not a choice made from results. The first run's figures (2000 data) are kept
//       in the review report for comparison; both runs give NO EDGE on both lists.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { alignSeries, buildCalendar, keepComplete } from "./backtest-model-portfolio.mjs";
import { clearsBar, curve, gapStats, halves, holdingStats, placeboSummary, quantile, seeded } from "../src/lib/model-portfolio.ts";
import {
  drift,
  emptyStats,
  monthReadings,
  monthRows,
  PICKS_RULE,
  READINGS,
  rowStats,
  scoreRows,
  solveRidge,
  sortScored,
  standardisedRanks,
  stepList,
  VERDICT_WORDS,
} from "../src/lib/picks-engine.ts";

const R = PICKS_RULE;
const K = R.readings;

/** Choice H1: the printed close at each month from a raw response: split-adjusted close x later splits. */
export function printedCloses(json) {
  const r = json?.chart?.result?.[0];
  const close = r?.indicators?.quote?.[0]?.close ?? [];
  const splits = Object.values(r?.events?.splits ?? {})
    .map((s) => ({ month: new Date(s.date * 1000).toISOString().slice(0, 7), ratio: s.numerator / s.denominator }))
    .filter((s) => Number.isFinite(s.ratio) && s.ratio > 0);
  const out = new Map();
  (r?.timestamp ?? []).forEach((stamp, k) => {
    const c = close[k];
    if (c == null || !Number.isFinite(c) || c <= 0) return;
    const m = new Date(stamp * 1000).toISOString().slice(0, 7);
    let f = 1;
    for (const s of splits) if (s.month > m) f *= s.ratio;
    out.set(m, c * f);
  });
  return out;
}

/** Choice H10: the model portfolio's calendar (newest, unfinished month dropped), from the register's 2001 on. */
export function historyCalendar(months) {
  return buildCalendar(months).filter((m) => m >= R.dataFrom);
}

/** Every per-month quantity the walk needs, computed once. */
export function prepare(panel) {
  const { calendar, closes, sectors } = panel;
  const L = calendar.length;
  const months = new Array(L).fill(null);
  for (let i = R.lookback; i < L; i++) {
    const mr = monthReadings(closes, sectors, i);
    const n = mr.index.length;
    if (n < 2) continue;
    const z = standardisedRanks(mr.raw, n);
    let rows = null;
    let stats = null;
    if (i + 1 < L) {
      rows = monthRows(closes, sectors, i);
      if (rows) stats = rowStats(rows.z, rows.y, rows.n, K, calendar[i]);
    }
    months[i] = { index: mr.index, z, n, rows, stats };
  }
  const yard = new Float64Array(L);
  for (let i = 0; i + 1 < L; i++) {
    let s = 0;
    let c = 0;
    for (const cl of closes) {
      const a = cl[i];
      const b = cl[i + 1];
      if (a != null && b != null && a > 0 && b > 0) {
        s += b / a - 1;
        c += 1;
      }
    }
    yard[i] = c ? s / c : 0;
  }
  return { months, yard };
}

function addInto(acc, s, zy) {
  acc.n += s.n;
  acc.sy += s.sy;
  acc.syy += s.syy;
  for (let j = 0; j < K; j++) {
    acc.sz[j] += s.sz[j];
    acc.zy[j] += zy ? zy[j] : s.zy[j];
  }
  for (let j = 0; j < K * K; j++) acc.zz[j] += s.zz[j];
  acc.through = s.through;
}

/** The one-column (or any-column) part of the sums: exact, since the sums are plain sums. */
export function subStats(s, cols) {
  const k = cols.length;
  return {
    k,
    n: s.n,
    sy: s.sy,
    syy: s.syy,
    sz: cols.map((j) => s.sz[j]),
    zz: cols.flatMap((a) => cols.map((b) => s.zz[a * K + b])),
    zy: cols.map((j) => s.zy[j]),
    through: s.through,
  };
}

/**
 * The walk-forward run. opts: start (calendar index of the first act), cost (BUY), cols (readings
 * used, default all nine), zyOf (month index => the month's Z'y to use instead of its own: the
 * placebo), detail (keep picks, weights and the final lists).
 */
export function walk(panel, prep, opts) {
  const { calendar, closes, sectors, symbols, floor } = panel;
  const L = calendar.length;
  const cols = opts.cols ?? [...Array(K).keys()];
  const all = cols.length === K;
  const cost = opts.cost ?? R.cost;
  const symIndex = panel.symIndex ?? new Map(symbols.map((s, k) => [s, k]));
  const acc = emptyStats(K);
  let added = 0;
  let buy = [];
  let avoid = [];
  const cases = [];
  const picks = [];
  const weights = [];
  const open = { buy: new Map(), avoid: new Map() };
  let last = null;
  let lastFit = null;
  const end = opts.end ?? L - 1;
  for (let t = opts.start; t <= end; t++) {
    while (added <= t - 1) {
      const m = prep.months[added];
      if (m?.stats) addInto(acc, m.stats, opts.zyOf ? opts.zyOf(added) : null);
      added += 1;
    }
    const mo = prep.months[t];
    if (!mo || acc.n < 1) continue;
    const s = all ? acc : subStats(acc, cols);
    const fit = solveRidge(s, R.penalty);
    let z = mo.z;
    if (!all) {
      z = new Float64Array(mo.n * cols.length);
      for (let r = 0; r < mo.n; r++) for (let q = 0; q < cols.length; q++) z[r * cols.length + q] = mo.z[r * K + cols[q]];
    }
    const scores = scoreRows(z, mo.n, fit);
    const cands = new Array(mo.n);
    for (let r = 0; r < mo.n; r++) {
      const si = mo.index[r];
      const p = floor[si][t];
      cands[r] = { symbol: symbols[si], sector: sectors[si], score: scores[r], price: p != null && Number.isFinite(p) ? p : null };
    }
    sortScored(cands);
    const month = calendar[t];
    const b = stepList(buy, cands, month, "buy", cost);
    const a = stepList(avoid, cands, month, "avoid", 0);
    if (opts.detail) {
      weights.push({ month, w: fit.weights.map((w) => Math.round(w * 1e5) / 1e5) });
      for (const [side, step] of [["buy", b], ["avoid", a]]) {
        for (const x of step.sells) {
          const o = open[side].get(x.symbol);
          picks.push({ side, symbol: x.symbol, from: o.from, to: t, held: x.monthsHeld, done: true });
          open[side].delete(x.symbol);
        }
        for (const x of step.buys) open[side].set(x.symbol, { from: t });
      }
    }
    last = { t, b, a, cands };
    lastFit = fit;
    if (t + 1 >= L) break;
    const ret = (sym) => {
      const cl = closes[symIndex.get(sym)];
      const p = cl[t];
      const q = cl[t + 1];
      return p != null && q != null && p > 0 && q > 0 ? q / p - 1 : null;
    };
    const mb = drift(b.holdings, ret);
    const ma = drift(a.holdings, ret);
    const first = cases.length === 0;
    cases.push({
      at: month,
      month: calendar[t + 1],
      t,
      buy: mb.gross - b.cost,
      buyGross: mb.gross,
      buyTurnover: b.turnover,
      avoid: ma.gross,
      yard: prep.yard[t],
      buyTrades: first ? 0 : b.sells.length + b.buys.length,
      avoidTrades: first ? 0 : a.sells.length + a.buys.length,
    });
    buy = mb.holdings;
    avoid = ma.holdings;
  }
  if (opts.detail) for (const side of ["buy", "avoid"]) for (const [symbol, o] of open[side]) picks.push({ side, symbol, from: o.from, to: last?.t ?? o.from, held: null, done: false });
  return { cases, picks, weights, last, lastFit, stats: acc };
}

const BUY_GAP = (c) => c.buy - c.yard;
const AVOID_GAP = (c) => c.yard - c.avoid;

/** Hit, miss and lost-money shares and count for picks of one side (choice H7). */
export function pickOutcomes(picks, panel, prep) {
  let hit = 0;
  let lost = 0;
  let n = 0;
  for (const p of picks) {
    if (p.to <= p.from) continue;
    const cl = panel.closes[panel.symIndex.get(p.symbol)];
    const a = cl[p.from];
    const b = cl[p.to];
    if (!(a > 0 && b > 0)) continue;
    let avg = 1;
    for (let t = p.from; t < p.to; t++) avg *= 1 + prep.yard[t];
    const own = b / a;
    n += 1;
    if (p.side === "buy" ? own > avg : own < avg) hit += 1;
    if (own < 1) lost += 1;
  }
  return { n, hitRate: n ? hit / n : null, missRate: n ? (n - hit) / n : null, lostMoney: n ? lost / n : null };
}

/** One block (whole, half, latest 5 years) of one side. */
export function sideBlock(side, cases, picks, panel, prep, dblCases) {
  const listOf = side === "buy" ? (c) => c.buy : (c) => c.avoid;
  const gapOf = side === "buy" ? BUY_GAP : AVOID_GAP;
  const ats = new Set(cases.map((c) => c.t));
  const mine = picks.filter((p) => p.side === side && ats.has(p.from));
  const out = pickOutcomes(mine, panel, prep);
  const years = cases.length / 12;
  const trades = cases.reduce((s, c) => s + (side === "buy" ? c.buyTrades : c.avoidTrades), 0);
  return {
    months: cases.length,
    from: cases[0]?.month ?? null,
    to: cases.at(-1)?.month ?? null,
    list: curve(cases.map(listOf)),
    average: curve(cases.map((c) => c.yard)),
    gap: gapStats(cases.map(gapOf)),
    ahead: cases.length ? cases.filter((c) => gapOf(c) > 0).length / cases.length : 0,
    hitRate: out.hitRate,
    missRate: out.missRate,
    lostMoney: out.lostMoney,
    picks: out.n,
    tradesPerYear: years ? trades / years : 0,
    holding: holdingStats(mine.filter((p) => p.done).map((p) => p.held), mine.filter((p) => !p.done).length),
    doubleCost: dblCases ? { list: curve(dblCases.map((c) => c.buy)), gap: gapStats(dblCases.map(BUY_GAP)) } : null,
  };
}

/** The four blocks of a side. */
export function sideBlocks(side, cases, picks, panel, prep, dbl) {
  const [a, b] = halves(cases);
  const [da, db] = dbl ? halves(dbl) : [null, null];
  const n = R.recentMonths;
  return {
    whole: sideBlock(side, cases, picks, panel, prep, dbl),
    first: sideBlock(side, a, picks, panel, prep, da),
    second: sideBlock(side, b, picks, panel, prep, db),
    recent: sideBlock(side, cases.slice(-n), picks, panel, prep, dbl ? dbl.slice(-n) : null),
  };
}

/** The halves' gap statistics of a run, for each side. */
export function halfGaps(cases) {
  const [a, b] = halves(cases);
  return { buy: [gapStats(a.map(BUY_GAP)), gapStats(b.map(BUY_GAP))], avoid: [gapStats(a.map(AVOID_GAP)), gapStats(b.map(AVOID_GAP))] };
}

/** The placebo: shuffled next-month ranks within each training month, the whole walk rerun. */
export function runPlacebo(panel, prep, start, draws = R.shuffles, seed = R.seed, log = () => {}) {
  const rand = seeded(seed);
  const L = panel.calendar.length;
  const buyGaps = [];
  const avoidGaps = [];
  let buyCleared = 0;
  let avoidCleared = 0;
  let eitherCleared = 0;
  for (let d = 0; d < draws; d++) {
    const zys = new Array(L).fill(null);
    for (let i = 0; i < L; i++) {
      const rows = prep.months[i]?.rows;
      if (!rows || !prep.months[i].stats) continue;
      const y = Float64Array.from(rows.y);
      for (let k = y.length - 1; k > 0; k--) {
        const j = Math.floor(rand() * (k + 1));
        const tmp = y[k];
        y[k] = y[j];
        y[j] = tmp;
      }
      const zy = new Float64Array(K);
      for (let r = 0; r < rows.n; r++) {
        const yr = y[r];
        const o = r * K;
        for (let q = 0; q < K; q++) zy[q] += rows.z[o + q] * yr;
      }
      zys[i] = zy;
    }
    const run = walk(panel, prep, { start, cost: R.cost, zyOf: (i) => zys[i], end: L - 2 });
    const h = halfGaps(run.cases);
    const bc = clearsBar(h.buy[0], h.buy[1], R.minHalfMonths);
    const ac = clearsBar(h.avoid[0], h.avoid[1], R.minHalfMonths);
    if (bc) buyCleared += 1;
    if (ac) avoidCleared += 1;
    if (bc || ac) eitherCleared += 1;
    buyGaps.push(gapStats(run.cases.map(BUY_GAP)).mean);
    avoidGaps.push(gapStats(run.cases.map(AVOID_GAP)).mean);
    if (d % 20 === 19) log(`placebo ${d + 1}/${draws}`);
  }
  return { buyGaps, avoidGaps, buyCleared, avoidCleared, eitherCleared };
}

const pct = (x, d = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${x < 0 ? "minus " : ""}${Math.abs(x * 100).toFixed(d)}%`);
const fall = (x) => pct(Math.abs(x), 0);

/** Verdicts from the halves and the placebo (passRule, placebo, choice H5). */
export function verdicts(buyHalves, avoidHalves, placebo) {
  const tooShort = buyHalves[0].months < R.minHalfMonths || buyHalves[1].months < R.minHalfMonths;
  if (tooShort) return { buy: ["VOID", "too few months in a half"], avoid: ["VOID", "too few months in a half"] };
  if (!placebo || !placebo.draws) return { buy: ["VOID", "the shuffled runs did not run"], avoid: ["VOID", "the shuffled runs did not run"] };
  const share = placebo.eitherCleared / placebo.draws;
  if (share > R.placeboVoidShare) {
    const why = `${(share * 100).toFixed(1)}% of the runs on shuffled results cleared a pass bar, more than the 10% allowed, so the test itself is faulty`;
    return { buy: ["VOID", why], avoid: ["VOID", why] };
  }
  const buyBar = clearsBar(buyHalves[0], buyHalves[1], R.minHalfMonths);
  const avoidBar = clearsBar(avoidHalves[0], avoidHalves[1], R.minHalfMonths);
  const buy = !buyBar
    ? ["NO EDGE", "it was not ahead of the average stock by at least 2 standard errors in both halves of history after costs"]
    : placebo.buyBeaten < R.placeboBeat
      ? ["NO EDGE", "it was ahead in both halves, but its lead did not beat 95% of the runs fitted on shuffled results"]
      : ["PASS ON HISTORY", "ahead of the average stock by at least 2 standard errors in both halves after costs, and ahead of 95% of the runs fitted on shuffled results"];
  const avoid = !avoidBar
    ? ["NO EDGE", "the avoided stocks did not trail the average stock by at least 2 standard errors in both halves of history"]
    : ["PASS ON HISTORY", "the avoided stocks trailed the average stock by at least 2 standard errors in both halves of history"];
  return { buy, avoid };
}

/** The plain headline of one side, built only from its own figures. */
export function sideHeadline(side, verdict, why, blocks) {
  const w = blocks.whole;
  const first = VERDICT_WORDS[side][verdict];
  if (verdict === "VOID" && !w) return `${first} Reason: ${why}.`;
  const span = `${w.from?.slice(0, 4)} to ${w.to?.slice(0, 4)}`;
  const who = side === "buy" ? "The 20 highest-ranked stocks" : "The 20 lowest-ranked stocks";
  const ret = `${who} returned ${pct(w.list.yearly)} a year${side === "buy" ? " after costs" : ""} from ${span}, against ${pct(w.average.yearly)} for the average stock. The worst fall was ${fall(w.list.worstFall)}, against ${fall(w.average.worstFall)}.`;
  const hits =
    side === "buy"
      ? `Of ${w.picks.toLocaleString("en-US")} picks, ${pct(w.hitRate, 0)} beat the average stock while held and ${pct(w.missRate, 0)} trailed it; ${pct(w.lostMoney, 0)} lost money outright.`
      : `Of ${w.picks.toLocaleString("en-US")} stocks named, ${pct(w.hitRate, 0)} did trail the average stock while named and ${pct(w.missRate, 0)} beat it${w.gap.mean < 0 ? ", yet the list as a whole did better than the average stock" : ""}.`;
  const test = verdict === "PASS ON HISTORY" ? "That is on history only, flattered by missing failed companies; the forward record is the final word." : `Why: ${why}.`;
  return `${first} ${ret} ${hits} ${test} Companies that failed are missing from this history, which flatters every figure, and each stock's sector is the one it has today.`;
}

/** The registered panel (choices H1, H10): reused by scripts/backtest-picks-models.mjs so both read the same stocks. */
export async function loadPanel() {
  const at = (p) => new URL(p, import.meta.url).href;
  const { universe } = await import(at("../src/lib/universe-data.ts"));
  const sectorOf = new Map(universe.markets.map((m) => [m.s, m.sec]));
  const cacheDir = fileURLToPath(new URL("../data/cache/", import.meta.url));
  const file = `${cacheDir}monthly-full.json`;
  const raw = new Map();
  const months = new Set();
  for (const [symbol, entries] of Object.entries(JSON.parse(readFileSync(file, "utf8")))) {
    raw.set(symbol, new Map(entries));
    for (const [m] of entries) months.add(m);
  }
  const calendar = historyCalendar(months);
  const { kept, left } = keepComplete(raw, calendar);
  const series = alignSeries(kept, calendar);
  const symbols = [...series.keys()].sort();
  const closes = symbols.map((s) => series.get(s));
  const sectors = symbols.map((s) => {
    const v = sectorOf.get(s);
    return v && v.trim() ? v : R.otherSector;
  });
  // Choice H1: printed prices for the $5 rule.
  let fellBack = 0;
  const floor = symbols.map((s, k) => {
    const rawFile = `${cacheDir}monthly-full-raw/${encodeURIComponent(s)}.json`;
    let printed = null;
    if (existsSync(rawFile)) {
      try {
        printed = printedCloses(JSON.parse(readFileSync(rawFile, "utf8")));
      } catch {
        printed = null;
      }
    }
    if (!printed || !printed.size) fellBack += 1;
    return calendar.map((m, i) => (printed?.get(m) ?? closes[k][i]));
  });
  const panel = { calendar, symbols, sectors, closes, floor, symIndex: new Map(symbols.map((s, k) => [s, k])) };
  const start = calendar.indexOf(R.startMonth);
  console.log(`${symbols.length} stocks (${left.length} left out for a missing month), calendar ${calendar[0]} to ${calendar.at(-1)}, first act ${calendar[start]}; ${fellBack} without a printed price.`);
  return { panel, start, symbols, left, fellBack, calendar, file };
}

async function main() {
  const t0 = Date.now();
  const { panel, start, symbols, left, fellBack, calendar, file } = await loadPanel();
  const prep = prepare(panel);
  console.log(`prepared in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  const real = walk(panel, prep, { start, cost: R.cost, detail: true });
  const dbl = walk(panel, prep, { start, cost: R.doubleCost, end: calendar.length - 2 });
  console.log(`real run done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  const singles = READINGS.map((rd, j) => {
    const run = walk(panel, prep, { start, cost: R.cost, cols: [j], end: calendar.length - 2 });
    const h = halfGaps(run.cases);
    return {
      id: rd.id,
      label: rd.label,
      buyGap: gapStats(run.cases.map(BUY_GAP)).mean,
      buyFirstT: h.buy[0].t,
      buySecondT: h.buy[1].t,
      buyClears: clearsBar(h.buy[0], h.buy[1], R.minHalfMonths),
      avoidGap: gapStats(run.cases.map(AVOID_GAP)).mean,
      avoidFirstT: h.avoid[0].t,
      avoidSecondT: h.avoid[1].t,
      avoidClears: clearsBar(h.avoid[0], h.avoid[1], R.minHalfMonths),
    };
  });
  console.log(`single readings done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  const pl = runPlacebo(panel, prep, start, R.shuffles, R.seed, (s) => console.log(`${s} (${((Date.now() - t0) / 1000).toFixed(0)}s)`));
  const cases = real.cases;
  const realBuyGap = gapStats(cases.map(BUY_GAP)).mean;
  const realAvoidGap = gapStats(cases.map(AVOID_GAP)).mean;
  const buyPlacebo = placeboSummary(realBuyGap, pl.buyGaps, pl.buyCleared);
  const avoidPlacebo = placeboSummary(realAvoidGap, pl.avoidGaps, pl.avoidCleared);
  const sortedB = [...pl.buyGaps].sort((a, b) => a - b);
  const sortedA = [...pl.avoidGaps].sort((a, b) => a - b);
  const h = halfGaps(cases);
  const v = verdicts(h.buy, h.avoid, { draws: pl.buyGaps.length, eitherCleared: pl.eitherCleared, buyBeaten: buyPlacebo.beaten });

  const buyBlocks = sideBlocks("buy", cases, real.picks, panel, prep, dbl.cases);
  const avoidBlocks = sideBlocks("avoid", cases, real.picks, panel, prep, null);
  const dh = halfGaps(dbl.cases);
  const buy = {
    side: "buy",
    verdict: v.buy[0],
    why: v.buy[1],
    headline: sideHeadline("buy", v.buy[0], v.buy[1], buyBlocks),
    ...buyBlocks,
    doubleCostClearsBar: clearsBar(dh.buy[0], dh.buy[1], R.minHalfMonths),
    placebo: { ...buyPlacebo, medianGap: quantile(sortedB, 0.5) },
  };
  const avoid = {
    side: "avoid",
    verdict: v.avoid[0],
    why: v.avoid[1],
    headline: sideHeadline("avoid", v.avoid[0], v.avoid[1], avoidBlocks),
    ...avoidBlocks,
    doubleCostClearsBar: null,
    placebo: { ...avoidPlacebo, medianGap: quantile(sortedA, 0.5) },
  };

  // The lists held when history ended (choice H2), best place first.
  const lastT = real.last?.t ?? null;
  const placeOf = new Map((real.last?.cands ?? []).map((c, k) => [c.symbol, k]));
  const nC = real.last?.cands.length ?? 0;
  const entry = (side) => (hd) => {
    const k = placeOf.get(hd.symbol);
    const c = real.last.cands[k];
    return { symbol: hd.symbol, sector: hd.sector, bought: hd.bought, score: Math.round(c.score * 1e5) / 1e5, place: side === "buy" ? k + 1 : nC - k, price: c.price == null ? null : Math.round(c.price * 100) / 100 };
  };
  const lastLists = {
    asOf: lastT == null ? null : calendar[lastT],
    buy: (real.last?.b.holdings ?? []).map(entry("buy")).sort((a, b) => a.place - b.place),
    avoid: (real.last?.a.holdings ?? []).map(entry("avoid")).sort((a, b) => a.place - b.place),
  };

  const bestSingle = [...singles].sort((a, b) => b.buyGap - a.buyGap)[0];
  const bestAvoidSingle = [...singles].sort((a, b) => b.avoidGap - a.avoidGap)[0];
  const w = buyBlocks.whole;
  const aw = avoidBlocks.whole;
  const tt = (x) => `${x < 0 ? "minus " : ""}${Math.abs(x).toFixed(1)}`;
  const count = (n) => (n === 0 ? "none" : String(n));
  const lead = (g) => (g >= 0 ? `ahead of the average stock by ${pct(g, 2)} a month` : `behind the average stock by ${pct(-g, 2)} a month`);
  const lag = (g) => (g >= 0 ? `behind the average stock by ${pct(g, 2)} a month` : `ahead of the average stock by ${pct(-g, 2)} a month, the opposite of what the list is for`);
  const findings = [
    `The highest-ranked list was ahead of the average stock in ${pct(w.ahead, 0)} of months. On average it was ${lead(w.gap.mean)} after costs: ${tt(h.buy[0].t)} standard errors in the earlier half and ${tt(h.buy[1].t)} in the later half, where 2 were needed in both.`,
    `Of its ${w.picks.toLocaleString("en-US")} picks, ${pct(w.hitRate, 0)} beat the average stock over the time they were held and ${pct(w.missRate, 0)} trailed it. ${pct(w.lostMoney, 0)} lost money outright. No list of picks is all winners.`,
    `The lowest-ranked list was behind the average stock in ${pct(aw.ahead, 0)} of months. On average it was ${lag(aw.gap.mean)}: ${tt(h.avoid[0].t)} standard errors in the earlier half and ${tt(h.avoid[1].t)} in the later half, where 2 were needed in both. ${pct(aw.hitRate, 0)} of the stocks it named did trail the average stock while named, and ${pct(aw.missRate, 0)} beat it${aw.gap.mean < 0 ? "; the ones that beat it did so by enough that the list as a whole did better than the average stock" : ""}.${w.hitRate != null && aw.hitRate != null && w.hitRate > 0.5 && aw.hitRate > 0.5 && buy.verdict !== "PASS ON HISTORY" ? " So both lists look good when picks are simply counted, yet neither passed the test: a count of picks alone does not show an edge." : ""}`,
    `Against chance: the same procedure was fitted ${R.shuffles} times on results shuffled at random. The real highest-ranked list's lead was bigger than ${pct(buyPlacebo.beaten, 0)} of those runs, where 95% was needed. Of the shuffled runs, ${count(pl.buyCleared)} cleared the bar for the highest-ranked list and ${count(pl.avoidCleared)} for the lowest-ranked list; more than 10% would have meant the test itself was faulty.`,
    `Each reading alone: for the highest-ranked list the best single reading was "${bestSingle.label}", which was ${lead(bestSingle.buyGap)}; all nine together were ${lead(w.gap.mean)}. For the lowest-ranked list the best single reading was "${bestAvoidSingle.label}", which was ${lag(bestAvoidSingle.avoidGap)}; all nine together were ${lag(aw.gap.mean)}. ${singles.some((s) => s.buyClears || s.avoidClears) ? "Readings that cleared the bar in both halves on their own are marked in the table; none of them is used alone." : "No single reading cleared the bar in both halves on its own."}`,
    `At double the cost (0.20% of every amount traded) the highest-ranked list returned ${pct(buyBlocks.whole.doubleCost.list.yearly)} a year and ${buy.doubleCostClearsBar ? "still cleared" : "did not clear"} the bar. It traded about ${w.tradesPerYear.toFixed(0)} times a year; a pick that left was held a median of ${w.holding.median ?? "n/a"} months.`,
    `Latest 5 years: the highest-ranked list returned ${pct(buyBlocks.recent.list.yearly)} a year against ${pct(buyBlocks.recent.average.yearly)} for the average stock, with a worst fall of ${fall(buyBlocks.recent.list.worstFall)} against ${fall(buyBlocks.recent.average.worstFall)}.`,
  ];
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const out = {
    registerId: R.registerId,
    generatedAt: new Date().toISOString(),
    source: `the complete monthly price file with dividends folded in (data/cache/monthly-full.json, saved ${day(statSync(file).mtimeMs)}); prices for the $5 rule from the saved raw responses with later splits undone`,
    stocks: symbols.length,
    from: cases[0]?.month ?? null,
    to: cases.at(-1)?.month ?? null,
    split: halves(cases)[1][0]?.month ?? null,
    seed: R.seed,
    cost: R.cost,
    verdicts: { buy: buy.verdict, avoid: avoid.verdict },
    why: { buy: buy.why, avoid: avoid.why },
    headline: { buy: buy.headline, avoid: avoid.headline },
    buyHeading: buy.verdict === "PASS ON HISTORY" ? "The model's BUY list" : "What the model ranks highest",
    buy,
    avoid,
    singles,
    weights: real.weights,
    findings,
    survivorNote: "The stocks are today's survivors worth $1 billion or more. Companies that shrank or failed are missing from this history, which lifts every figure here, the lists' and the average stock's alike.",
    sectorNote: "Each stock's sector is the one it has today, not the one it had at the time.",
    notes: [
      `Prices include dividends and are used from ${R.dataFrom.slice(0, 4)} on, as registered. ${left.length} stocks missing a month-end were left out. The number of stocks grows over the years as companies list; a stock needs 37 month-ends of prices before it can be scored.`,
      "Cost: 0.10% of every amount traded on the highest-ranked list, trims and top-ups included. The lowest-ranked list and the average stock are charged nothing; nobody is assumed to sell short.",
      `The $5 rule uses the price actually printed at the time (adjusted prices undone for later splits); ${fellBack} stocks without a saved raw response used their adjusted price.`,
      "A pick is counted as beating the average stock when its own gain, dividends included, over the months it was listed is above the average stock's over the same months, before cost. \"Lost money outright\" uses the same gain, dividends included.",
    ],
    choices: [
      "Readings need 37 month-ends of prices; monthly swing divides by 12; the 12-month high and deepest fall use the 13 month-ends ending now; the sector reading uses the 12-month gain ending now.",
      "Ranks run 0 to 1 with ties averaged; standardised by a fixed formula so the fit's sums add up month by month.",
      "Ridge fit with an unpenalised intercept and a penalty of 1.0 on the nine weights.",
      "A held stock whose price falls under $5 is replaced; AVOID ties run Z to A, the mirror of BUY.",
      "Placebo: 200 shuffles, seed 20261202; if more than 10% of shuffles clear either list's bar, both verdicts are VOID. The 95% requirement applies to BUY only.",
      "Stop: 2.5 times the standard deviation of daily log returns over the last 250 sessions times the square root of 20, below entry.",
    ],
    stats: { ...real.stats, sz: [...real.stats.sz], zz: [...real.stats.zz], zy: [...real.stats.zy] },
    statsUsedAt: lastLists.asOf,
    lastLists,
  };
  const header = `// Generated by scripts/backtest-picks-engine.mjs. Do not edit by hand.
// The history test registered as research/register.json entry ${R.registerId}.
import type { PicksResults } from "./picks-engine.ts";

export const picksEngineResults: PicksResults = `;
  const target = fileURLToPath(new URL("../src/lib/picks-engine-results.ts", import.meta.url));
  writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);
  console.log(`Wrote ${target} (${(statSync(target).size / 1024).toFixed(0)} KB) in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

  const line = (label, b) =>
    console.log(
      `${label.padEnd(12)} ${b.months} mo list ${pct(b.list.yearly)}/yr swing ${pct(b.list.swing)} fall ${pct(b.list.worstFall)} | avg ${pct(b.average.yearly)}/yr fall ${pct(b.average.worstFall)} | gap ${pct(b.gap.mean, 2)}/mo t ${b.gap.t.toFixed(2)} ahead ${pct(b.ahead, 0)} | hit ${pct(b.hitRate, 1)} lost$ ${pct(b.lostMoney, 1)} picks ${b.picks} trades/yr ${b.tradesPerYear.toFixed(1)} median hold ${b.holding.median}${b.doubleCost ? ` | 2x cost ${pct(b.doubleCost.list.yearly)}/yr t ${b.doubleCost.gap.t.toFixed(2)}` : ""}`,
    );
  for (const [name, s] of [["BUY", buy], ["AVOID", avoid]]) {
    console.log(`\n${name}: ${s.verdict} (${s.why})`);
    line("whole", s.whole);
    line("first half", s.first);
    line("second half", s.second);
    line("last 5 yrs", s.recent);
    console.log(`placebo: beaten ${pct(s.placebo.beaten)}, p95 ${pct(s.placebo.p95 ?? 0, 3)}/mo, cleared ${s.placebo.cleared}/${s.placebo.draws}`);
    console.log(s.headline);
  }
  console.log(`\neither cleared: ${pl.eitherCleared}/${R.shuffles}`);
  for (const s of singles) console.log(`${s.id.padEnd(10)} buy ${pct(s.buyGap, 3)} t ${s.buyFirstT.toFixed(2)}/${s.buySecondT.toFixed(2)} ${s.buyClears ? "CLEARS" : ""} | avoid ${pct(s.avoidGap, 3)} t ${s.avoidFirstT.toFixed(2)}/${s.avoidSecondT.toFixed(2)} ${s.avoidClears ? "CLEARS" : ""}`);
  console.log(`final weights ${calendar[lastT]}: ${real.lastFit.weights.map((x) => x.toFixed(4)).join(" ")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
