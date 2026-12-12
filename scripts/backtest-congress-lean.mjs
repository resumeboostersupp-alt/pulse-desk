// The test of the Politicians' trades "what recent trades point to" score, registered as research/register.json entry
// 2026-12-12-congress-lean-history before this script existed. Writes src/lib/congress-lean-results.ts. Reads only
// the record shipped with the site and caches (no host is contacted): src/lib/congress-history-data.ts through the
// page's own buildViews (with an empty database), the cheap-stock study's daily bars and the exploder study's SPY
// series. The score, the lists, the calendar and the statistics are the site's own, imported, never copied.
//
//   PULSE_CACHE=/path/to/data/cache/ node --max-old-space-size=4096 --experimental-strip-types scripts/backtest-congress-lean.mjs
//
// Choices the entry left to the script, fixed here before any outcome was computed:
// - "The last NYSE session of each month" is lastSessionOfMonth (nyse-calendar.ts); the first is 2022-03-31.
// - SPY's return for a name is taken over that name's own entry and exit dates; a month's SPY figure is the mean over
//   the list's priced names, so the excess is the mean of per-name excesses.
// - The all-disclosed mean (benchmark B) needs at least 10 priced stocks in a month, else that month has no B figure.
// - The placebo compares time-means of net returns (draws of 10 from benchmark B's priced stocks, without replacement).
// - A per-year figure is the mean of that year's monthly figures (by formation month).
// - The register-hash file is <CONGRESS_STATE>/register-hash-<id>.json (default <cache>/congress/state/).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseBars, parseCloses } from "../src/lib/exploder-forward.ts";
import { lastSessionOfMonth, nextSession } from "../src/lib/nyse-calendar.ts";
import { nwT, meanOf, median } from "../src/lib/congress-signals.ts";
import { bhAdjust, normCdf } from "../src/lib/multiple-testing.ts";
import { buildViews, leanRows, useHistory } from "../src/lib/congress-trades.server.ts";
import { LEAN_VERSION, LEAN_WINDOW, leanLists, leanScores } from "../src/lib/congress-lean.ts";

const ID = "2026-12-12-congress-lean-history";
const HORIZONS = [21, 63, 126];
const COST = 0.003;
const CUTOFF = "2026-12-01";
const FIRST_MONTH = "2022-03";
const MIN_MONTHS = 36;
const Q = 0.1;
const DRAWS = 2000;
const SEED = 20261212;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const STATE = process.env.CONGRESS_STATE ?? `${CACHE}congress/state/`;
const OUT = at("../src/lib/congress-lean-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
const pct = (x) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`);

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === ID);
  if (!e) throw new Error(`the register entry ${ID} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}register-hash-${ID}.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: ID, hash }));
  return hash.slice(0, 16);
}

// ------------------------------------------------------------------ prices (as the other House tests read them)

function cut(b, day) {
  let n = b.days.length;
  while (n > 0 && b.days[n - 1] > day) n--;
  return { days: b.days.slice(0, n), closes: b.closes.slice(0, n) };
}
const stockCache = new Map();
function stockSeries(ticker) {
  const sym = norm(ticker);
  if (stockCache.has(sym)) return stockCache.get(sym);
  const f = `${CACHE}cheap-stocks-yahoo-${sym}.json`;
  let s = null;
  if (existsSync(f)) {
    try {
      s = cut(parseBars(JSON.parse(readFileSync(f, "utf8"))), CUTOFF);
      if (!s.days.length) s = null;
    } catch {
      s = null;
    }
  }
  stockCache.set(sym, s);
  return s;
}
function barOnOrAfter(s, day) {
  let lim = day;
  for (let k = 0; k < 5; k++) lim = nextSession(lim);
  for (let i = 0; i < s.days.length; i++) if (s.days[i] >= day) return s.days[i] <= lim ? i : -1;
  return -1;
}
const spy = cut(parseCloses(JSON.parse(readFileSync(`${CACHE}exploder/yahoo-SPY.json`, "utf8"))), CUTOFF);
const spyIdx = new Map(spy.days.map((d, i) => [d, i]));

/** One name entered at the first close after D and held H sessions: net return, SPY over the same dates; null when a bar is missing. */
function trade(ticker, D, H) {
  const s = stockSeries(ticker);
  if (!s) return { why: "no series" };
  const i0 = barOnOrAfter(s, nextSession(D));
  if (i0 < 0) return { why: "no entry bar" };
  const i1 = i0 + H;
  if (i1 >= s.days.length) return { why: "no exit bar" };
  const a = spyIdx.get(s.days[i0]);
  const b = spyIdx.get(s.days[i1]);
  if (a == null || b == null) return { why: "no SPY bar" };
  const raw = s.closes[i1] / s.closes[i0] - 1;
  return { raw, net: raw - COST, spy: spy.closes[b] / spy.closes[a] - 1 };
}

// ------------------------------------------------------------------ the record, as the page reads it

const hash = guard();
useHistory(undefined);
const emptySql = async () => [];
const built = await buildViews(emptySql, Date.parse("2026-12-12T17:00:00Z"));
const rows = leanRows(built.views);
const pageStockRows = built.views.filter((v) => v.ticker && v.assetType === "stock" && (v.tx === "buy" || v.tx === "sell" || v.tx === "partial sale")).length;
log(`record: ${built.views.length} rows, ${rows.length} scored rows (stock buys and sales with a ticker), disclosed ${built.meta.total.from} to ${built.meta.total.to}`);

// Formation days.
const formation = [];
for (let y = 2022; y <= 2026; y++)
  for (let m = 1; m <= 12; m++) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    if (month < FIRST_MONTH) continue;
    const D = lastSessionOfMonth(`${month}-15`);
    if (D >= CUTOFF) continue;
    formation.push(D);
  }

let lookAhead = 0;
const months = formation.map((D) => {
  const all = leanScores(rows, D);
  for (const s of all) if (s.newest > D || s.first > D) lookAhead++;
  const lists = leanLists(all, 10);
  return { D, all, bought: lists.bought, sold: lists.sold };
});
log(`formation days ${formation.length} (${formation[0]} to ${formation[formation.length - 1]}); look-ahead rows ${lookAhead}`);

const rng = (() => {
  let a = SEED >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();

const pOne = (t, side) => (t == null ? null : side === "above" ? 1 - normCdf(t) : normCdf(t));
function series(xs, H) {
  const lags = Math.ceil(H / 21);
  const half = Math.ceil(xs.length / 2);
  return { n: xs.length, mean: meanOf(xs), t: nwT(xs, lags), first: meanOf(xs.slice(0, half)), second: meanOf(xs.slice(half)) };
}

function horizon(H) {
  const out = { H, bought: [], sold: [], skipped: { bought: 0, sold: 0 }, listed: { bought: 0, sold: 0 }, priced: { bought: 0, sold: 0 }, dropped: { bought: {}, sold: {} }, universe: [] };
  for (const m of months) {
    // Benchmark B: every stock with a counted row in the 90-day window.
    const uni = [];
    for (const s of m.all) {
      const t = trade(s.ticker, m.D, H);
      if (t.net != null) uni.push(t.net);
    }
    const uniMean = uni.length >= 10 ? meanOf(uni) : null;
    for (const side of ["bought", "sold"]) {
      const list = m[side];
      if (list.length < 5) {
        out.skipped[side]++;
        continue;
      }
      const got = [];
      for (const s of list) {
        out.listed[side]++;
        const t = trade(s.ticker, m.D, H);
        if (t.net == null) out.dropped[side][t.why] = (out.dropped[side][t.why] ?? 0) + 1;
        else got.push(t);
      }
      out.priced[side] += got.length;
      if (got.length < 3) {
        out.skipped[side]++;
        continue;
      }
      out[side].push({ D: m.D, n: got.length, net: meanOf(got.map((g) => g.net)), raw: meanOf(got.map((g) => g.raw)), spy: meanOf(got.map((g) => g.spy)), uni: uniMean, uniPool: uni });
    }
  }
  return out;
}

const perYear = (ms, value) =>
  [2022, 2023, 2024, 2025, 2026].map((y) => {
    const xs = ms.filter((m) => m.D.startsWith(String(y))).map(value).filter((x) => x != null);
    return { year: y, months: xs.length, mean: r4(meanOf(xs)) };
  });

const raw = HORIZONS.map(horizon);
// The nine p-values, in a fixed order: bought vs SPY x3, bought vs all-disclosed x3, sold vs SPY x3.
const stats = raw.map((h) => {
  const bSpy = series(h.bought.map((m) => m.net - m.spy), h.H);
  const withUni = h.bought.filter((m) => m.uni != null);
  const bUni = series(withUni.map((m) => m.net - m.uni), h.H);
  const sSpy = series(h.sold.map((m) => m.net - m.spy), h.H);
  return { h, bSpy, bUni, sSpy };
});
const ps = [...stats.map((s) => pOne(s.bSpy.t, "above")), ...stats.map((s) => pOne(s.bUni.t, "above")), ...stats.map((s) => pOne(s.sSpy.t, "below"))];
const adj = bhAdjust(ps);

const parts = [];
const detail = [];
stats.forEach((s, i) => {
  const { h, bSpy, bUni, sSpy } = s;
  const pA = adj[i];
  const pB = adj[3 + i];
  const pS = adj[6 + i];
  const buyVerdict =
    bSpy.n < MIN_MONTHS
      ? "TOO FEW TO TELL"
      : bSpy.mean > 0 && bSpy.t != null && bSpy.t >= 2 && bUni.mean != null && bUni.mean > 0 && bUni.t != null && bUni.t >= 2 && bSpy.first > 0 && bSpy.second > 0 && pA <= Q && pB <= Q
        ? "PASSED"
        : "NO EDGE";
  const soldVerdict = sSpy.n < MIN_MONTHS ? "TOO FEW TO TELL" : sSpy.mean < 0 && sSpy.t != null && sSpy.t <= -2 && sSpy.first < 0 && sSpy.second < 0 && pS <= Q ? "PASSED" : "NO EDGE";
  // The placebo: random 10 a month from benchmark B's priced stocks.
  let beat = 0;
  const listMean = meanOf(h.bought.map((m) => m.net));
  for (let d = 0; d < DRAWS; d++) {
    const ms = [];
    for (const m of h.bought) {
      const pool = m.uniPool;
      if (pool.length < 10) continue;
      const idx = new Set();
      while (idx.size < 10) idx.add(Math.floor(rng() * pool.length));
      let sum = 0;
      for (const k of idx) sum += pool[k];
      ms.push(sum / 10);
    }
    if (meanOf(ms) > listMean) beat++;
  }
  const soldNoCost = series(h.sold.map((m) => m.raw - m.spy), h.H);
  parts.push({ label: `most bought, ${h.H} sessions`, list: "bought", horizon: h.H, ok: buyVerdict === "PASSED", verdict: buyVerdict, months: bSpy.n, meanVsSpy: r4(bSpy.mean), tVsSpy: r2(bSpy.t), meanVsDisclosed: r4(bUni.mean), tVsDisclosed: r2(bUni.t), firstHalf: r4(bSpy.first), secondHalf: r4(bSpy.second), p: [r4(ps[i]), r4(ps[3 + i])], pAdjusted: [r4(pA), r4(pB)] });
  parts.push({ label: `most sold, ${h.H} sessions`, list: "sold", horizon: h.H, ok: soldVerdict === "PASSED", verdict: soldVerdict, months: sSpy.n, meanVsSpy: r4(sSpy.mean), tVsSpy: r2(sSpy.t), meanVsDisclosed: null, tVsDisclosed: null, firstHalf: r4(sSpy.first), secondHalf: r4(sSpy.second), p: [r4(ps[6 + i])], pAdjusted: [r4(pS)] });
  detail.push({
    horizon: h.H,
    bought: {
      months: bSpy.n,
      skippedMonths: h.skipped.bought,
      listed: h.listed.bought,
      priced: h.priced.bought,
      dropped: h.dropped.bought,
      meanNet: r4(listMean),
      meanRaw: r4(meanOf(h.bought.map((m) => m.raw))),
      medianNet: r4(median(h.bought.map((m) => m.net))),
      meanSpy: r4(meanOf(h.bought.map((m) => m.spy))),
      meanDisclosed: r4(meanOf(h.bought.filter((m) => m.uni != null).map((m) => m.uni))),
      placeboBeatShare: r4(beat / DRAWS),
      years: perYear(h.bought, (m) => m.net - m.spy),
    },
    sold: {
      months: sSpy.n,
      skippedMonths: h.skipped.sold,
      listed: h.listed.sold,
      priced: h.priced.sold,
      dropped: h.dropped.sold,
      meanNet: r4(meanOf(h.sold.map((m) => m.net))),
      meanRaw: r4(meanOf(h.sold.map((m) => m.raw))),
      medianNet: r4(median(h.sold.map((m) => m.net))),
      meanSpy: r4(meanOf(h.sold.map((m) => m.spy))),
      // The entry takes the 0.30% cost off the sold list too, which leans it toward "trails"; the figure without it is beside it.
      meanVsSpyNoCost: r4(soldNoCost.mean),
      tVsSpyNoCost: r2(soldNoCost.t),
      years: perYear(h.sold, (m) => m.net - m.spy),
    },
  });
});

const h63 = raw.find((h) => h.H === 63);
const coverage = h63.listed.bought + h63.listed.sold ? (h63.priced.bought + h63.priced.sold) / (h63.listed.bought + h63.listed.sold) : 0;
const voidWhy = lookAhead > 0 ? `${lookAhead} scored rows were made public after their formation day` : rows.length !== pageStockRows ? `the script scored ${rows.length} rows but the page has ${pageStockRows} stock rows` : coverage < 0.6 ? `only ${Math.round(coverage * 100)}% of listed names had both bars at 63 sessions` : null;

const buyParts = parts.filter((p) => p.list === "bought");
const anyPass = parts.some((p) => p.ok);
const verdict = voidWhy ? "void" : buyParts.every((p) => p.ok) ? "passed" : anyPass ? "passed in part" : "did not pass";
const firm = { bought: !voidWhy && parts.find((p) => p.list === "bought" && p.horizon === 63).ok, sold: !voidWhy && parts.find((p) => p.list === "sold" && p.horizon === 63).ok };
const b63 = parts.find((p) => p.list === "bought" && p.horizon === 63);
const s63 = parts.find((p) => p.list === "sold" && p.horizon === 63);
const headline = voidWhy
  ? `VOID: ${voidWhy}.`
  : verdict === "did not pass"
    ? `No edge: each month-end's 10 most-bought stocks by this score, bought at the next close, averaged ${pct(b63.meanVsSpy)} against the S&P 500 over 63 sessions after 0.30% costs (t ${b63.tVsSpy ?? "–"}, ${b63.months} months) and ${pct(b63.meanVsDisclosed)} against the average disclosed stock (t ${b63.tVsDisclosed ?? "–"}); the 10 most-sold averaged ${pct(s63.meanVsSpy)} against the S&P 500 (t ${s63.tVsSpy ?? "–"}). None of the 6 parts passed.`
    : `${parts.filter((p) => p.ok).length} of 6 parts passed (${parts.filter((p) => p.ok).map((p) => p.label).join("; ")}). At 63 sessions the 10 most-bought averaged ${pct(b63.meanVsSpy)} against the S&P 500 after 0.30% costs (t ${b63.tVsSpy ?? "–"}) and ${pct(b63.meanVsDisclosed)} against the average disclosed stock (t ${b63.tVsDisclosed ?? "–"}); the 10 most-sold averaged ${pct(s63.meanVsSpy)} (t ${s63.tVsSpy ?? "–"}).`;

const freq = new Map();
let scoreSum = 0;
let scoreN = 0;
for (const m of months)
  for (const s of m.bought) {
    freq.set(s.ticker, (freq.get(s.ticker) ?? 0) + 1);
    scoreSum += s.score;
    scoreN++;
  }
const last = months[months.length - 1];
const brief = (s) => ({ ticker: s.ticker, score: s.score, buyers: s.buyers, sellers: s.sellers });

const results = {
  registerId: ID,
  status: "scored",
  verdict,
  headline,
  firm,
  scoredAt: new Date().toISOString().slice(0, 10),
  registerHash: hash,
  version: LEAN_VERSION,
  window: LEAN_WINDOW,
  cost: COST,
  cutoff: CUTOFF,
  counts: { recordRows: built.views.length, scoredRows: rows.length, formationDays: formation.length, from: formation[0], to: formation[formation.length - 1], coverageAt63: r4(coverage), lookAheadRows: lookAhead },
  parts,
  detail,
  family: { size: 9, q: Q, p: ps.map(r4), pAdjusted: adj.map(r4), order: "bought vs SPY 21/63/126, bought vs the all-disclosed mean 21/63/126, sold vs SPY 21/63/126" },
  mostListed: [...freq].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 15).map(([ticker, n]) => ({ ticker, months: n })),
  meanListedScore: r2(scoreN ? scoreSum / scoreN : null),
  newestFormation: { day: last.D, bought: last.bought.map(brief), sold: last.sold.map(brief) },
  caveats: [
    "Today's listings only: a stock no longer listed has no bars and is dropped (survivorship); the dropped counts are in the detail.",
    "Committee seats come from one mid-Congress list per Congress, not the exact seat on each trade date.",
    "Closes are split-adjusted, not dividend-adjusted; SPY likewise.",
    "The 0.30% cost is taken off the most-sold list too, as registered; that leans it toward trailing, so the figure without the cost is given beside it.",
    "Stock rows only: options, funds and bonds are not counted by the score.",
  ],
};
writeFileSync(OUT, `// Generated by scripts/backtest-congress-lean.mjs for register entry ${ID}. Do not edit by hand.\n// ${headline}\nexport const congressLeanResults = ${JSON.stringify(results, null, 1)};\n`);
log(`wrote ${OUT}: ${verdict}`);
log(headline);
for (const p of parts) log(`${p.label}: ${p.verdict}; months ${p.months}, vs SPY ${p.meanVsSpy} (t ${p.tVsSpy}), vs disclosed ${p.meanVsDisclosed} (t ${p.tVsDisclosed}), halves ${p.firstHalf}/${p.secondHalf}, p ${p.p.join("/")}, adjusted ${p.pAdjusted.join("/")}`);
for (const d of detail) log(`H${d.horizon}: bought listed ${d.bought.listed} priced ${d.bought.priced} dropped ${JSON.stringify(d.bought.dropped)} placebo beat share ${d.bought.placeboBeatShare}; sold listed ${d.sold.listed} priced ${d.sold.priced} no-cost vs SPY ${d.sold.meanVsSpyNoCost} (t ${d.sold.tVsSpyNoCost})`);
