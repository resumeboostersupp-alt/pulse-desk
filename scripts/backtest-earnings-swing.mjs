// Register id: 2026-12-02-earnings-week-swing (registered 2026-12-02, before any of its data was read).
// For large US stocks, does a forecast of the size of the two-session move around an earnings report that blends the
// stock's own last eight report moves (E) with a generic earnings bump (P_k = EWMA x 2 x k) beat the generic bump
// alone by QLIKE, out of sample, at t >= 2.24 in both halves (2010-2017 and 2018-2026)?
// Plain Node, no dependencies: node scripts/backtest-earnings-swing.mjs
//   (node scripts/backtest-earnings-swing.mjs --dates-only runs only the resumable Nasdaq download.)
// Order, visible below: Step 0 dates download -> Step 1 universe (written + sha256) -> Step 2 DATE GATE on the seen
// Dow names (written + sha256) -> Step 3 power run (written + sha256) -> Step 4 exam prices fetched -> Step 5 exam,
// placebo, reported figures -> results file src/lib/earnings-swing-results.ts.
// Downloads are cached under data/cache/earnings-swing-* and never fetched again once cached. Network rules: one
// reader per host, paced, plain User-Agent; any 403, 429 or non-JSON answer stops that host for good (a marker file is
// written and the host is never asked again by this script).
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mulberry32, nwSE, bootSE, writeTs, roundTree, quantile7 } from "./xasset-ranges-lib.mjs";
import { refuseAtStart } from "./refused-guard.mjs";
// dataaudit9 stage B: api.nasdaq.com is on the refused list (scope everywhere). The stop sits at the start of a run (the
// block at the end) and at the start of downloadDates, the one path that asks it, so tests that import the pure helpers
// still load this file.

const REGISTER_ID = "2026-12-02-earnings-week-swing";
const REGISTERED = "2026-12-02";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CACHE = path.join(ROOT, "data/cache");
const OUT = path.join(ROOT, "src/lib/earnings-swing-results.ts");
const NASDAQ_DIR = path.join(CACHE, "earnings-swing-nasdaq");
const NASDAQ_REFUSED = path.join(CACHE, "earnings-swing-nasdaq-REFUSED.json");
const YAHOO_REFUSED = path.join(CACHE, "earnings-swing-yahoo-REFUSED.json");
const WIKI_FILE = path.join(CACHE, "earnings-swing-sp100-wikipedia.json");
const UNIVERSE_FILE = path.join(CACHE, "earnings-swing-universe.json");
const GATE_FILE = path.join(CACHE, "earnings-swing-gate.json");
const POWER_FILE = path.join(CACHE, "earnings-swing-power.json");
const UA = "Mozilla/5.0 (compatible; PulseDesk-research/1.0; earnings-date backtest)";
const NASDAQ_PACE_MS = 1500;
const YAHOO_PACE_MS = 2000;
const FIRST_DAY = "2008-01-02";
const LAST_LISTED = "2026-11-30";
const LAST_PRICE_DAY = "2026-12-01"; // the session after a 2026-11-30 listing closes the window
const T_PASS = 2.24;
const HALVES = [{ id: "first", label: "2010-2017", from: "2010-01-01", to: "2017-12-31" }, { id: "second", label: "2018-2026", from: "2018-01-01", to: "2026-11-30" }];
const TICKER_MAP = { FB: "META", PCLN: "BKNG", GOOG: "GOOGL" };
const MIN_EVENTS = 40;
/** The registered seen set: the 30 Dow members in force from 2004-04-08, less GM (bankrupt 2009) and old Alcoa. */
export const SEEN_DOW28 = "AIG AXP BA C CAT DD DIS GE HD HON HPQ IBM INTC JNJ JPM KO MCD MMM MO MRK MSFT PFE PG RTX T VZ WMT XOM".split(" ");
const NW_LAG = 4;
const BLOCK = 8;
const DRAWS = 1000;
const POWER_REPS = Number(process.env.POWER_REPS ?? 200);
const SEED = 20261202 + 120000;
const EWMA_M = 22; // EWMA seeded as in the site's other EWMA tests: v_M = mean of the first M+1 squared returns
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const sha256Text = (t) => createHash("sha256").update(t).digest("hex");
const sha256File = (f) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");

// ====================================================================== pure arithmetic (tested)
/** Monday (ISO week start) of a YYYY-MM-DD date. */
export function mondayOf(d) {
  const ms = Date.parse(d + "T00:00:00Z");
  const wd = new Date(ms).getUTCDay();
  return new Date(ms - ((wd + 6) % 7) * 86400000).toISOString().slice(0, 10);
}
/** QLIKE loss of variance forecast F for realised squared move RV. */
export const qlike = (RV, F) => RV / F - Math.log(RV / F) - 1;
/** QLIKE(A) - QLIKE(B), written so a zero move is allowed (the log of RV cancels). Positive = B better. */
export const qlikeGain = (RV, A, B) => RV / A - RV / B + Math.log(A / B);
export function median(xs) {
  const s = Float64Array.from(xs).sort();
  const n = s.length;
  if (!n) return NaN;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
/** Root-mean-square of the last `max` values (needs at least `min`), else null. */
export function rmsLast(values, max = 8, min = 4) {
  if (values.length < min) return null;
  const xs = values.slice(-max);
  return Math.sqrt(xs.reduce((a, v) => a + v * v, 0) / xs.length);
}
/** The deciding model: geometric mean of E^2 and P_k. */
export const blend = (E2, P) => Math.exp(0.5 * Math.log(E2) + 0.5 * Math.log(P));
/** EWMA(0.94) of daily variance: v_M = mean of r_0^2..r_M^2, then v_t = 0.94 v_(t-1) + 0.06 r_t^2; removed returns (null) leave v unchanged. */
export function ewma(ret, M = EWMA_M) {
  const v = new Float64Array(ret.length).fill(NaN);
  const kept = [];
  let started = false, cur = NaN;
  for (let t = 0; t < ret.length; t++) {
    const r = ret[t];
    if (!started) {
      if (r != null) kept.push(r);
      if (kept.length === M + 1) { cur = kept.reduce((a, x) => a + x * x, 0) / (M + 1); started = true; v[t] = cur; }
      continue;
    }
    if (r != null) cur = 0.94 * cur + 0.06 * r * r;
    v[t] = cur;
  }
  return v;
}
/** Mean, Newey-West SE (lag L), circular block bootstrap SE (block B, draws), deciding SE = the larger, t. */
export function weeklyStat(x, seed, L = NW_LAG, B = BLOCK, draws = DRAWS) {
  const n = x.length;
  const mean = n ? x.reduce((a, v) => a + v, 0) / n : NaN;
  if (n < 3) return { mean, seNeweyWest: null, seBootstrap: null, se: null, t: null, weeks: n };
  const nw = nwSE(x, L);
  const boot = draws > 0 ? bootSE(x, B, draws, seed) : 0;
  const se = Math.max(nw, boot);
  return { mean, seNeweyWest: nw, seBootstrap: draws > 0 ? boot : null, se, t: se > 0 ? mean / se : null, weeks: n };
}
/** The date-gate rule for one event: the larger of the listed day's and the next session's volume is at least 2x the 60-session median. */
export const gateHit = (v0, v1, base) => base > 0 && Math.max(v0 ?? 0, v1 ?? 0) >= 2 * base;
/** Group per-event values into calendar weeks (Monday key), average within each week, weeks in date order. */
export function weeklyMeans(items) {
  const m = new Map();
  for (const { week, v } of items) {
    const g = m.get(week);
    if (g) { g.s += v; g.n++; } else m.set(week, { s: v, n: 1 });
  }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, g]) => g.s / g.n);
}
/** Parse the Wikipedia S&P 100 constituents table (wikitext) -> [{symbol, name, sector}]. */
export function parseSp100(wikitext) {
  const start = wikitext.indexOf('id="constituents"');
  if (start < 0) return [];
  const body = wikitext.slice(start, wikitext.indexOf("\n|}", start));
  const out = [];
  for (const block of body.split("\n|-").slice(1)) {
    const cells = block.split("\n").map((s) => s.trim()).filter((s) => s.startsWith("|") && !s.startsWith("|}") && !s.startsWith("|-"));
    if (cells.length < 3) continue;
    const symbol = cells[0].slice(1).replace(/<!--[\s\S]*?-->/g, "").trim();
    const name = cells[1].slice(1).replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1").trim();
    const sector = cells[2].slice(1).trim();
    if (/^[A-Z][A-Z.]*$/.test(symbol)) out.push({ symbol, name, sector });
  }
  return out;
}

/**
 * Forecasts and scores. stocks: [{id, sector, events: [{date, n (1-based listed ordinal), o (origin index),
 * end (window-close index), w2 (squared window move or null), h (EWMA x 2 at origin or null)}]}].
 * k for year Y = median over ALL stocks' events in years < Y of w2/h. Returns per-event records with E2, P, M, EW.
 */
export function buildForecasts(stocks) {
  const byYear = new Map();
  for (const s of stocks) for (const e of s.events) {
    if (e.w2 == null || !(e.h > 0)) continue;
    const y = Number(e.date.slice(0, 4));
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(e.w2 / e.h);
  }
  const years = [...byYear.keys()].sort((a, b) => a - b);
  const kOf = new Map();
  if (years.length) {
    const pool = [];
    for (let Y = years[0] + 1; Y <= years[years.length - 1] + 1; Y++) {
      for (const r of byYear.get(Y - 1) ?? []) pool.push(r);
      if (pool.length) kOf.set(Y, { k: median(pool), from: pool.length });
    }
  }
  const recs = [];
  for (const s of stocks) {
    const done = []; // {end, w} of usable earlier events, in date order
    for (const e of s.events) {
      const prior = e.o == null ? [] : done.filter((d) => d.end <= e.o).map((d) => d.w);
      const E = rmsLast(prior, 8, 4);
      const y = Number(e.date.slice(0, 4));
      const k = kOf.get(y)?.k ?? null;
      const P = k != null && e.h > 0 ? e.h * k : null;
      const E2 = E != null ? E * E : null;
      const M = E2 != null && E2 > 0 && P != null ? blend(E2, P) : null;
      recs.push({ id: s.id, sector: s.sector, date: e.date, week: mondayOf(e.date), year: y, n: e.n, w: e.w ?? null, w2: e.w2, h: e.h, E2, P, M, k });
      if (e.w2 != null) done.push({ end: e.end, w: Math.sqrt(e.w2) });
    }
  }
  return { recs, kOf };
}
/** The registered scoring set: event date in the half, year >= 2010, 5th listed event or later, every forecast defined. */
export const scorable = (r, half) => r.date >= half.from && r.date <= half.to && r.year >= 2010 && r.n >= 5 && r.w2 != null && r.h > 0 && r.E2 > 0 && r.P > 0 && r.M > 0;
/** Weekly-averaged gain of forecast B over forecast A (QLIKE(A) - QLIKE(B)) in one half. */
export function compare(recs, half, A, B, seed, draws = DRAWS, filter = () => true) {
  const items = recs.filter((r) => scorable(r, half) && filter(r)).map((r) => ({ week: r.week, v: qlikeGain(r.w2, A(r), B(r)) }));
  return { ...weeklyStat(weeklyMeans(items), seed, NW_LAG, BLOCK, draws), events: items.length };
}

// ====================================================================== network (one reader per host)
export function tradingDays() {
  const j = JSON.parse(fs.readFileSync(path.join(CACHE, "xasset-yahoo-SPY.json"), "utf8")).chart.result[0];
  return j.timestamp.map((t) => new Date((t + j.meta.gmtoffset) * 1000).toISOString().slice(0, 10)).filter((d) => d >= FIRST_DAY && d <= LAST_PRICE_DAY);
}

export async function downloadDates() {
  refuseAtStart(["api.nasdaq.com"], "backtest-earnings-swing.mjs");
  if (fs.existsSync(NASDAQ_REFUSED)) { log(`  api.nasdaq.com refused earlier (never asked again): ${fs.readFileSync(NASDAQ_REFUSED, "utf8")}`); return { complete: false, refused: true }; }
  fs.mkdirSync(NASDAQ_DIR, { recursive: true });
  const days = tradingDays().filter((d) => d <= LAST_LISTED);
  let fetched = 0, last = 0;
  for (const d of days) {
    const f = path.join(NASDAQ_DIR, `${d}.json`);
    if (fs.existsSync(f)) continue;
    const wait = last + NASDAQ_PACE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    let res, text;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(`https://api.nasdaq.com/api/calendar/earnings?date=${d}`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(30000) });
        text = await res.text();
        break;
      } catch (e) {
        if (attempt >= 1) { log(`  network failure on ${d} twice (${e.message}); stopping this run, re-run to resume`); return { complete: false, refused: false }; }
        await sleep(30000);
        last = Date.now();
      }
    }
    if (res.status === 403 || res.status === 429 || /^\s*</.test(text) || /captcha|challenge/i.test(text.slice(0, 500))) {
      fs.writeFileSync(NASDAQ_REFUSED, JSON.stringify({ date: d, status: res.status, at: new Date().toISOString(), body: text.slice(0, 300) }));
      log(`  api.nasdaq.com refused on ${d} (HTTP ${res.status}); host abandoned for good.`);
      return { complete: false, refused: true };
    }
    if (res.status !== 200) { log(`  HTTP ${res.status} on ${d}; stopping this run`); return { complete: false, refused: false }; }
    const j = JSON.parse(text);
    const rows = (j?.data?.rows ?? []).map((r) => ({ symbol: r.symbol, name: r.name, time: r.time, fq: r.fiscalQuarterEnding, cap: r.marketCap }));
    fs.writeFileSync(f + ".tmp", JSON.stringify({ date: d, asOf: j?.data?.asOf ?? null, rows }));
    fs.renameSync(f + ".tmp", f);
    fetched++;
    if (fetched % 100 === 0) log(`  ${d}: ${fetched} fetched this run`);
  }
  log(`  dates: ${days.length} trading days cached (${fetched} fetched this run)`);
  return { complete: true, refused: false, days: days.length };
}

const yahooFile = (t) => path.join(CACHE, `earnings-swing-yahoo-${t}.json`);
let yahooLast = 0;
async function yahoo(t) {
  const f = yahooFile(t);
  if (fs.existsSync(f)) return { ok: true };
  if (fs.existsSync(YAHOO_REFUSED)) return { ok: false, refused: true };
  const sym = t.replace(".", "-");
  const wait = yahooLast + YAHOO_PACE_MS - Date.now();
  if (wait > 0) await sleep(wait);
  yahooLast = Date.now();
  let res, text;
  try {
    res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&period1=0&period2=${Math.floor(Date.parse("2026-12-02T05:00:00Z") / 1000)}&events=div%2Csplits`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
    text = await res.text();
  } catch (e) {
    return { ok: false, refused: false, error: e.message };
  }
  if (res.status === 403 || res.status === 429 || /^\s*</.test(text)) {
    fs.writeFileSync(YAHOO_REFUSED, JSON.stringify({ ticker: t, status: res.status, at: new Date().toISOString(), body: text.slice(0, 300) }));
    return { ok: false, refused: true };
  }
  if (res.status !== 200) return { ok: false, refused: false, error: `HTTP ${res.status}` };
  const j = JSON.parse(text);
  if (!j?.chart?.result?.[0]?.timestamp) return { ok: false, refused: false, error: "no rows" };
  fs.writeFileSync(f + ".tmp", text);
  fs.renameSync(f + ".tmp", f);
  return { ok: true };
}

// ====================================================================== prices
/** Yahoo v8 file -> {rows:[{date, close, volume}], removed: Map date->reason, first}. Quote close; corporate-action sessions removed. */
export function loadPrices(file) {
  const res = JSON.parse(fs.readFileSync(file, "utf8")).chart.result[0];
  const off = res.meta.gmtoffset ?? 0;
  const q = res.indicators.quote[0];
  const rows = [];
  for (let k = 0; k < res.timestamp.length; k++) {
    const date = new Date((res.timestamp[k] + off) * 1000).toISOString().slice(0, 10);
    if (date > LAST_PRICE_DAY) continue;
    const close = q.close[k];
    if (close == null || !(close > 0)) continue;
    if (rows.length && rows[rows.length - 1].date === date) { rows[rows.length - 1] = { date, close, volume: q.volume?.[k] ?? null }; continue; }
    rows.push({ date, close, volume: q.volume?.[k] ?? null });
  }
  const byDate = new Map(rows.map((r, k) => [r.date, k]));
  const removed = new Map();
  const ev = res.events ?? {};
  for (const d of Object.values(ev.dividends ?? {})) {
    const date = new Date((d.date + off) * 1000).toISOString().slice(0, 10);
    const k = byDate.get(date);
    if (k == null || k === 0) continue;
    const share = d.amount / rows[k - 1].close;
    if (share >= 0.03) removed.set(date, `dividend ${(100 * share).toFixed(1)}% of the previous close`);
  }
  for (const s of Object.values(ev.splits ?? {})) {
    const date = new Date((s.date + off) * 1000).toISOString().slice(0, 10);
    if (byDate.has(date) && !removed.has(date)) removed.set(date, `split or spin-off row ${s.splitRatio}`);
  }
  return { rows, byDate, removed, first: rows[0]?.date ?? null, firstTradeDate: res.meta.firstTradeDate != null ? new Date((res.meta.firstTradeDate + off) * 1000).toISOString().slice(0, 10) : null };
}

/** Events of one stock (listed dates, optionally shifted by `shift` NYSE sessions) -> event records for buildForecasts. */
export function stockEvents(px, listed, opts = {}) {
  const { shift = 0, cal = null, calIndex = null } = opts;
  const ret = px.rows.map((r, k) => (k === 0 || px.removed.has(r.date) ? null : Math.log(r.close / px.rows[k - 1].close)));
  const v = ewma(ret);
  const drops = { beforeFirstPrice: 0, notASession: 0, removedSessionInWindow: 0, noNextSession: 0, ewmaNotStarted: 0, shiftedPastEnd: 0 };
  const events = [];
  let n = 0;
  for (const d0 of listed) {
    let d = d0;
    if (shift) {
      const i = calIndex.get(d0);
      if (i == null || i + shift >= cal.length || cal[i + shift] > LAST_LISTED) { drops.shiftedPastEnd++; continue; }
      d = cal[i + shift];
    }
    if (px.first == null || d0 < px.first || d < px.first) { drops.beforeFirstPrice++; continue; }
    n++;
    const iL = px.byDate.get(d);
    const ev = { date: d, n, o: null, end: null, w: null, w2: null, h: null };
    events.push(ev);
    if (iL == null || iL === 0) { drops.notASession++; continue; }
    ev.o = iL - 1; ev.end = iL + 1;
    if (iL + 1 >= px.rows.length) { drops.noNextSession++; ev.end = null; continue; }
    const vo = v[iL - 1];
    if (Number.isFinite(vo) && vo > 0) ev.h = 2 * vo; else drops.ewmaNotStarted++;
    if (px.removed.has(px.rows[iL].date) || px.removed.has(px.rows[iL + 1].date)) { drops.removedSessionInWindow++; continue; }
    const w = Math.log(px.rows[iL + 1].close / px.rows[iL - 1].close);
    ev.w = w;
    ev.w2 = w * w;
  }
  return { events, drops };
}

// ====================================================================== power simulation (event-level)
function gauss(rnd) {
  let u = 0;
  while (u === 0) u = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}
/**
 * One synthetic world on the universe's real listed dates. Normal two-session variance h follows a per-stock
 * log-AR(1) across events; the EWMA x 2 the models see is h times lognormal noise; the report window's variance is
 * h x (1 + 2m) so its mean is 3h; log m follows AR(1) with persistence 0.3 across a stock's events.
 */
export function simulateWorld(stockDates, seed, P = { phiJump: 0.3, sdJump: 0.8, phiVol: 0.7, sdVolInnov: 0.3, sdFirm: 0.5, sdEwmaNoise: 0.25 }) {
  const rnd = mulberry32(seed);
  return stockDates.map((s) => {
    const mu = P.sdFirm * gauss(rnd);
    let a = 0, g = P.sdJump * gauss(rnd);
    const events = s.dates.map((date, j) => {
      a = P.phiVol * a + P.sdVolInnov * gauss(rnd);
      if (j > 0) g = P.phiJump * g + Math.sqrt(1 - P.phiJump * P.phiJump) * P.sdJump * gauss(rnd);
      const h = Math.exp(mu + a) * 1e-4;
      const m = Math.exp(g - (P.sdJump * P.sdJump) / 2);
      const z = gauss(rnd);
      const w2 = h * (1 + 2 * m) * z * z;
      const hSeen = h * Math.exp(P.sdEwmaNoise * gauss(rnd) - (P.sdEwmaNoise * P.sdEwmaNoise) / 2);
      return { date, n: j + 1, o: 10 * j, end: 10 * j + 2, w2, h: hSeen };
    });
    return { id: s.id, sector: s.sector, events };
  });
}

// ====================================================================== main
async function main() {
  log(`${REGISTER_ID}: do a stock's own past report moves help forecast the size of its next earnings move?`);
  const departures = [];
  const hostsRefused = [];

  // ---------------- Step 0. dates ----------------
  log("\nStep 0. Nasdaq earnings calendar, one request per NYSE trading day 2008-01-02..2026-11-30 (cached per day).");
  const partialDebug = process.argv.includes("--pre-exam-debug"); // never downloads: reads only the days already cached
  const dl = partialDebug ? { complete: false, refused: false } : await downloadDates();
  if (!dl.complete && !partialDebug) {
    if (dl.refused) hostsRefused.push(`api.nasdaq.com: ${fs.readFileSync(NASDAQ_REFUSED, "utf8")}`);
    log(dl.refused ? "  VOID: the registered date source refused; the entry cannot be run (no dates)." : "  Dates incomplete; re-run to resume. Nothing else is computed.");
    if (dl.refused) writeVoid("VOID: api.nasdaq.com refused the registered date download, so the entry has no dates.", hostsRefused);
    return;
  }
  const cal = tradingDays();
  const calIndex = new Map(cal.map((d, i) => [d, i]));
  const listedDays = cal.filter((d) => d <= LAST_LISTED && (!partialDebug || fs.existsSync(path.join(NASDAQ_DIR, `${d}.json`))));

  // ---------------- Step 1. universe, fixed before any price is read ----------------
  log("\nStep 1. Universe, fixed by rule before any price is read.");
  const wiki = JSON.parse(fs.readFileSync(WIKI_FILE, "utf8")).query.pages[0].revisions[0];
  const sp100 = parseSp100(wiki.slots.main.content);
  log(`  S&P 100 constituents from the Wikipedia 'S&P 100' article, revision ${wiki.revid} of ${wiki.timestamp} (the last revision on or before 2026-12-01): ${sp100.length} share lines.`);
  const manifest = JSON.parse(fs.readFileSync(path.join(CACHE, "levels-manifest.json"), "utf8")).files;
  const seenFiles = Object.keys(manifest).filter((f) => /^levels-yahoo-[A-Z]+\.json$/.test(f));
  const SEEN = seenFiles.map((f) => f.slice("levels-yahoo-".length, -5)).sort();
  log(`  Seen names (US single-stock data/cache/levels-yahoo-* files): ${SEEN.length}: ${SEEN.join(" ")}`);
  // Reviewer fix: the entry's '28 names' and '28 Dow names' are the 2004-04-08 Dow members less GM and old Alcoa
  // (research/levels-and-card-2026-12-02.md, which also warns never to glob levels-yahoo-*). The gate and the seen arm
  // use exactly these 28. The exam universe still drops all US single-stock levels-yahoo files (the harder reading).
  const missing28 = SEEN_DOW28.filter((t) => !SEEN.includes(t));
  if (missing28.length) throw new Error(`STOP: registered seen names without a pinned file: ${missing28.join(" ")}`);
  departures.push(`The entry's '28 names with data/cache/levels-yahoo-* files' are the 2004 Dow members less GM and old Alcoa (the list in research/levels-and-card-2026-12-02.md): ${SEEN_DOW28.join(" ")}. The date gate and the seen arm use exactly these 28. The cache now holds ${SEEN.length} US single-stock levels-yahoo files (the 28 plus later Dow joiners and HWM); all ${SEEN.length} are kept out of the exam universe, the reading that leaves the exam fewer names. The gate share over all ${SEEN.length} files is reported only.`);

  // Calendar rows -> events per (mapped) ticker, with the name rule.
  const raw = new Map(); // ticker -> [{date, name, rawSymbol}]
  let rowsRead = 0;
  for (const d of listedDays) {
    const j = JSON.parse(fs.readFileSync(path.join(NASDAQ_DIR, `${d}.json`), "utf8"));
    for (const r of j.rows) {
      rowsRead++;
      const t = TICKER_MAP[r.symbol] ?? r.symbol;
      if (!raw.has(t)) raw.set(t, []);
      raw.get(t).push({ date: d, name: (r.name ?? "").trim(), rawSymbol: r.symbol });
    }
  }
  log(`  ${listedDays.length} calendar days read, ${rowsRead} listing rows, ${raw.size} distinct tickers after the fixed map ${JSON.stringify(TICKER_MAP)}.`);
  function listedFor(t) {
    const rows = (raw.get(t) ?? []).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    const counts = { listed: rows.length, mappedFromOldTicker: 0, sameDayDuplicate: 0, earlierName: 0 };
    const finalName = rows.length ? rows[rows.length - 1].name : null;
    const out = [];
    const names = [...new Set(rows.map((r) => r.name))];
    for (const r of rows) {
      if (r.rawSymbol !== t) counts.mappedFromOldTicker++;
      if (out.length && out[out.length - 1] === r.date) { counts.sameDayDuplicate++; continue; }
      if (r.name !== finalName) { counts.earlierName++; continue; }
      out.push(r.date);
    }
    return { dates: out, counts, names };
  }
  const universeRows = [];
  for (const m of sp100) {
    const t = m.symbol;
    if (SEEN.includes(t)) { universeRows.push({ ticker: t, sector: m.sector, status: "seen (levels-yahoo file)", listed: null, kept: null }); continue; }
    const L = listedFor(t);
    const ok = L.dates.length >= MIN_EVENTS;
    universeRows.push({ ticker: t, sector: m.sector, status: ok ? "exam" : `fewer than ${MIN_EVENTS} listed events`, listed: L.counts.listed, kept: L.dates.length, counts: L.counts, names: L.names });
  }
  const universe = universeRows.filter((r) => r.status === "exam");
  departures.push(`'Fewer than ${MIN_EVENTS} listed events' is counted after the ticker map, same-day duplicates and the name rule (the reading that drops more names).`);
  departures.push("Symbols are matched exactly as the Wikipedia table writes them; no rename beyond the fixed map was applied (rows already carry today's tickers). Where Nasdaq lists a company under another share class (for example BRK.A for Berkshire), the S&P 100 line has no events and falls out under the 40-event rule.");
  for (const r of universeRows) log(`  ${r.ticker.padEnd(6)} ${r.sector.padEnd(24)} ${r.status}${r.listed != null ? `  listed ${r.listed}, kept ${r.kept}${r.counts.earlierName ? `, ${r.counts.earlierName} under an earlier name` : ""}${r.counts.mappedFromOldTicker ? `, ${r.counts.mappedFromOldTicker} under an old ticker` : ""}` : ""}`);
  const universeDoc = {
    registerId: REGISTER_ID,
    written: "before any price of these names is read",
    sp100Source: { article: "S&P 100 (en.wikipedia.org)", revid: wiki.revid, timestamp: wiki.timestamp, sha256: sha256File(WIKI_FILE) },
    tickerMap: TICKER_MAP,
    seen: SEEN,
    universe: universe.map((r) => ({ ticker: r.ticker, sector: r.sector, listed: r.listed, kept: r.kept })),
    excluded: universeRows.filter((r) => r.status !== "exam").map((r) => ({ ticker: r.ticker, reason: r.status, kept: r.kept })),
    listedEventsKept: universe.reduce((a, r) => a + r.kept, 0),
  };
  const universeText = JSON.stringify(universeDoc, null, 1);
  fs.writeFileSync(UNIVERSE_FILE, universeText);
  const universeSha = sha256Text(universeText);
  log(`  EXAM UNIVERSE: ${universe.length} names, ${universeDoc.listedEventsKept} listed events kept. Written to data/cache/earnings-swing-universe.json, sha256 ${universeSha}.`);

  // ---------------- Step 2. DATE GATE on the seen Dow names (before the exam) ----------------
  log("\nStep 2. DATE GATE on the seen names: volume on the listed day or the next session >= 2 x the median of the 60 sessions before.");
  const seenHashes = [];
  for (const t of SEEN) {
    const h = sha256File(path.join(CACHE, `levels-yahoo-${t}.json`));
    if (h !== manifest[`levels-yahoo-${t}.json`]) throw new Error(`STOP: sha256 mismatch for levels-yahoo-${t}.json`);
    seenHashes.push({ file: `levels-yahoo-${t}.json`, sha256: h });
  }
  log(`  ${SEEN.length} seen price files re-verified against data/cache/levels-manifest.json.`);
  const seenListed = new Map();
  const seenPxGate = new Map();
  for (const t of SEEN) { seenListed.set(t, listedFor(t)); seenPxGate.set(t, loadPrices(path.join(CACHE, `levels-yahoo-${t}.json`))); }
  /** The gate rule over a list of seen names; shift moves each listed day by that many sessions in the name's own file (check only). */
  function gateFor(names, shift = 0) {
    const rows = [];
    let gHit = 0, gCount = 0, gNoHistory = 0, gBeforeFile = 0;
    const gYear = new Map();
    for (const t of names) {
      const L = seenListed.get(t);
      const px = seenPxGate.get(t);
      let hit = 0, count = 0, noHist = 0, before = 0;
      for (const d of L.dates) {
        if (d < px.first) { before++; continue; }
        let i = px.byDate.get(d);
        if (i != null && shift) { i += shift; if (i < 0 || i >= px.rows.length) continue; }
        if (i != null && i < 60) { noHist++; continue; }
        count++;
        const y = d.slice(0, 4);
        if (!gYear.has(y)) gYear.set(y, { events: 0, hits: 0, missingSession: 0 });
        const gy = gYear.get(y);
        gy.events++;
        if (i == null) { gy.missingSession++; continue; } // listed day is not a session in the file: counted as a miss
        const base = median(px.rows.slice(i - 60, i).map((r) => r.volume ?? 0));
        const v0 = px.rows[i].volume ?? 0, v1 = px.rows[i + 1]?.volume ?? 0;
        if (gateHit(v0, v1, base)) { hit++; gy.hits++; }
      }
      gHit += hit; gCount += count; gNoHistory += noHist; gBeforeFile += before;
      rows.push({ ticker: t, events: count, hits: hit, share: count ? hit / count : null, beforePriceFile: before, under60Sessions: noHist, earlierNameDropped: L.counts.earlierName });
    }
    const byYear = [...gYear.entries()].sort().map(([year, g]) => ({ year: Number(year), ...g, share: g.events ? g.hits / g.events : null }));
    return { hits: gHit, events: gCount, share: gCount ? gHit / gCount : 0, beforePriceFile: gBeforeFile, under60Sessions: gNoHistory, perName: rows, byYear };
  }
  const G = gateFor(SEEN_DOW28);
  const gHit = G.hits, gCount = G.events, gateShare = G.share, gateRows = G.perName, gateByYear = G.byYear;
  const gBeforeFile = G.beforePriceFile, gNoHistory = G.under60Sessions;
  const gatePass = gateShare >= 0.9;
  for (const r of gateRows) log(`  ${r.ticker.padEnd(5)} ${String(r.hits).padStart(4)}/${String(r.events).padEnd(4)} ${r.share == null ? "-" : (100 * r.share).toFixed(1)}%`);
  log(`  By year: ${gateByYear.map((g) => `${g.year} ${(100 * g.share).toFixed(0)}%`).join(", ")}`);
  log(`  GATE (the registered 28 names): ${gHit} of ${gCount} listed events (${(100 * gateShare).toFixed(2)}%) show the volume jump; needs >= 90%. ${gatePass ? "PASSED" : "FAILED -> the entry is VOID"}. (${gBeforeFile} events before a price file starts and ${gNoHistory} without 60 earlier sessions not counted; a listed day missing from the file counts as a miss.)`);
  // Reported only, never decides: the same rule over every US single-stock levels-yahoo file, and with the listed days
  // moved by whole sessions (if the dates are right, the share should peak at the listed day and collapse far from it).
  const G44 = gateFor(SEEN);
  const shiftCheck = [-10, -1, 0, 1, 10].map((s) => { const g = gateFor(SEEN_DOW28, s); return { shiftSessions: s, events: g.events, hits: g.hits, share: g.share }; });
  log(`  Reported only: over all ${SEEN.length} files ${(100 * G44.share).toFixed(1)}% (${G44.hits}/${G44.events}). Listed days moved by sessions: ${shiftCheck.map((x) => `${x.shiftSessions >= 0 ? "+" : ""}${x.shiftSessions}: ${(100 * x.share).toFixed(1)}%`).join(", ")}.`);
  departures.push("Gate: a listed day that is not a session in the price file, or a session with no volume, counts as a miss (the stricter reading); events without 60 earlier sessions cannot be measured and are not counted.");
  const gateDoc = { registerId: REGISTER_ID, written: "before any exam price is read", names: SEEN_DOW28, events: gCount, hits: gHit, share: gateShare, pass: gatePass, notCounted: { beforePriceFile: gBeforeFile, under60Sessions: gNoHistory }, perName: gateRows, byYear: gateByYear, reportedOnly: { allSingleStockFiles: { names: SEEN.length, events: G44.events, hits: G44.hits, share: G44.share }, datesMovedBySessions: shiftCheck } };
  const gateText = JSON.stringify(gateDoc, null, 1);
  fs.writeFileSync(GATE_FILE, gateText);
  const gateSha = sha256Text(gateText);
  log(`  Written to data/cache/earnings-swing-gate.json, sha256 ${gateSha}.`);

  // ---------------- Step 3. power (before the exam) ----------------
  log(`\nStep 3. Power: ${POWER_REPS} synthetic worlds on the universe's real listed dates (report window variance 3x a normal two-session window; persistence 0.3 in log jump size).`);
  const stockDates = universe.map((r) => ({ id: r.ticker, sector: r.sector, dates: listedFor(r.ticker).dates }));
  const PP = { phiJump: 0.3, sdJump: 0.8, phiVol: 0.7, sdVolInnov: 0.3, sdFirm: 0.5, sdEwmaNoise: 0 };
  departures.push(`Power world settings the entry does not fix, chosen before the exam: spread of log jump size ${PP.sdJump} (standard deviation); 'persistence 0.3' read as the event-to-event autocorrelation of log jump size; normal variance drifts per stock (log AR(1) ${PP.phiVol}, step ${PP.sdVolInnov}, firm spread ${PP.sdFirm}) and the EWMA is taken as exactly right; moves are normal given their variance. A second, reported-only run sets persistence to 0 (no firm-specific signal at all) to show what the rule does when there is nothing to find.`);
  function powerRun(params, seedOff) {
    let fires = 0;
    const tFirst = [], tSecond = [], evH = [[], []], wkH = [[], []];
    for (let rep = 0; rep < POWER_REPS; rep++) {
      const world = simulateWorld(stockDates, SEED + seedOff + rep, params);
      const { recs } = buildForecasts(world);
      const res = HALVES.map((h, hi) => compare(recs, h, (r) => r.P, (r) => r.M, SEED + seedOff + 500 + 10 * rep + hi));
      if (res.every((x) => x.t != null && x.t >= T_PASS)) fires++;
      tFirst.push(res[0].t); tSecond.push(res[1].t);
      res.forEach((x, hi) => { evH[hi].push(x.events); wkH[hi].push(x.weeks); });
    }
    return { reps: POWER_REPS, shareFiring: fires / POWER_REPS, medianT: [median(tFirst), median(tSecond)], eventsPerHalf: [median(evH[0]), median(evH[1])], weeksPerHalf: [median(wkH[0]), median(wkH[1])], settings: params };
  }
  const power = powerRun(PP, 3000);
  const powerNull = powerRun({ ...PP, phiJump: 0 }, 5000);
  log(`  The pass rule fires in ${(100 * power.shareFiring).toFixed(1)}% of ${POWER_REPS} worlds. Median t: ${power.medianT.map((v) => v.toFixed(2)).join(" / ")}. Scored events per half ~ ${power.eventsPerHalf.join(" / ")} over ${power.weeksPerHalf.join(" / ")} weeks.`);
  log(`  Reported only, persistence 0 (nothing firm-specific to find): the rule fires in ${(100 * powerNull.shareFiring).toFixed(1)}% of worlds (median t ${powerNull.medianT.map((v) => v.toFixed(2)).join(" / ")}).${powerNull.shareFiring > 0.05 ? " So the rule can fire with nothing firm-specific to find: k is a MEDIAN ratio, so P_k runs low, and M wins partly by correcting that; the +10-session placebo is the registered guard against exactly this." : ""}`);
  const powerText = JSON.stringify({ registerId: REGISTER_ID, written: "before any exam price is read", ...power, nullPersistence: powerNull }, null, 1);
  fs.writeFileSync(POWER_FILE, powerText);
  const powerSha = sha256Text(powerText);
  log(`  Written to data/cache/earnings-swing-power.json, sha256 ${powerSha}.`);

  if (partialDebug) { log("\n--pre-exam-debug: stopping before any exam price is read."); return; }
  if (!gatePass) {
    // The entry is VOID before the exam. The exam names' prices are NOT fetched or read, so the universe stays clean
    // for a repaired entry.
    log("\nThe date gate failed: the entry is VOID. No exam price is fetched or read (the exam universe stays unread).");
    const verdict = `VOID: the date gate failed. Only ${gHit} of ${gCount} listed events of the ${SEEN_DOW28.length} registered seen Dow names (${(100 * gateShare).toFixed(1)}%) had volume on the listed day or the next session at least 2x the median of the 60 sessions before; 90% was needed. The exam was not run and its prices were not read.`;
    const result = {
      generatedAt: new Date().toISOString(), registerId: REGISTER_ID, registered: REGISTERED, status: "VOID", pass: false, verdict,
      headline: `This test was void and says nothing either way: the registered check that trading volume at least doubles around each listed earnings day held for only ${Math.round(100 * gateShare)} in 100 report days (90 were needed), so the forecast was never tried.`,
      reviewNotes: [
        `Reviewer, 2026-12-02: the gate was first run on all ${SEEN.length} US single-stock levels-yahoo files (${(100 * G44.share).toFixed(1)}%); the entry means the 28 names of the 2004 Dow list, now used (${(100 * gateShare).toFixed(1)}%). The verdict is unchanged: VOID either way.`,
        `The dates themselves look right: the share of report days with doubled volume is ${(100 * gateShare).toFixed(1)}% on the listed day and falls to ${shiftCheck.map((x) => `${(100 * x.share).toFixed(1)}% at ${x.shiftSessions >= 0 ? "+" : ""}${x.shiftSessions}`).filter((_, i) => i !== 2).join(", ")} sessions. The gate fails because the 2x bar is too high for very large, steady companies, not because the calendar is wrong. This is a reported check, not a reason to set the gate aside.`,
        "The claim that the +10-session placebo would also have fired rests on the power simulation and simple arithmetic (k is a median ratio, so P_k runs low and QLIKE favours any larger forecast), not on any exam or placebo data, none of which was read.",
        "Latent issue for any repaired run, not reached here: k for year Y pools every event dated before 1 January, so an event listed on the first session of January (origin in late December) can use a late-December event whose window closes after that origin. It is tiny but should be closed by pooling only windows closed by the origin.",
      ],
      siteChange: "No change to stock pages: no earnings-week figure is shown, and 'no range for single stocks' stays. The kill clause does not apply (the blend was never judged), and the exam names' prices were left unread.",
      passRule: `M beats P_k at t >= ${T_PASS} in both halves; the date gate (>= 90% of the seen names' listed events show volume >= 2x the 60-session median on the listed day or the next session) must pass first; the +10-session placebo must not also pass.`,
      sources: { dates: `api.nasdaq.com/api/calendar/earnings, one request per NYSE trading day ${FIRST_DAY}..${LAST_LISTED} (${listedDays.length} days)`, sp100: `Wikipedia 'S&P 100' article, revision ${wiki.revid} (${wiki.timestamp})`, prices: "seen names only: the pinned data/cache/levels-yahoo-* files (volume and quote close)" },
      preExam: {
        universe: { file: "data/cache/earnings-swing-universe.json", sha256: universeSha, names: universe.length, listedEventsKept: universeDoc.listedEventsKept, tickers: universe.map((r) => r.ticker), excluded: universeDoc.excluded },
        gate: { file: "data/cache/earnings-swing-gate.json", sha256: gateSha, names: SEEN_DOW28, events: gCount, hits: gHit, share: gateShare, pass: gatePass, notCounted: gateDoc.notCounted, perName: gateRows, byYear: gateByYear, reportedOnly: gateDoc.reportedOnly },
        power: { file: "data/cache/earnings-swing-power.json", sha256: powerSha, ...power, nullPersistence: powerNull, statement: `In ${POWER_REPS} simulated worlds on these names' real listed dates, with report windows 3x a normal two-session window and persistence 0.3 in log jump size, the pass rule fired in ${(100 * power.shareFiring).toFixed(1)}% of worlds; with no firm-specific persistence at all it fired in ${(100 * powerNull.shareFiring).toFixed(1)}%, so a high firing rate here does not show the rule can tell a firm-specific effect from none.` },
      },
      exam: null, placebo: null, seenArm: null,
      notRun: "Exam, placebo, sector and k breakdowns, range coverage and the seen arm's scores need prices read after a passing gate; none was computed.",
      drops: { seenNamesListedEvents: SEEN_DOW28.map((t) => seenListed.get(t)).reduce((a, L) => a + L.counts.listed, 0), seenNamesEarlierName: SEEN_DOW28.map((t) => seenListed.get(t)).reduce((a, L) => a + L.counts.earlierName, 0), seenNamesSameDayDuplicate: SEEN_DOW28.map((t) => seenListed.get(t)).reduce((a, L) => a + L.counts.sameDayDuplicate, 0), universeListedEvents: universe.reduce((a, r) => a + r.listed, 0), universeEarlierName: universe.reduce((a, r) => a + r.counts.earlierName, 0), universeSameDayDuplicate: universe.reduce((a, r) => a + r.counts.sameDayDuplicate, 0), universeMappedFromOldTicker: universe.reduce((a, r) => a + r.counts.mappedFromOldTicker, 0) },
      departures, hostsRefused,
      inputHashes: [{ file: path.basename(WIKI_FILE), sha256: sha256File(WIKI_FILE) }, ...seenHashes],
    };
    result.drops.universeShareDroppedByNameRule = result.drops.universeListedEvents ? (result.drops.universeEarlierName + result.drops.universeSameDayDuplicate) / result.drops.universeListedEvents : null;
    writeTs(OUT, "backtest-earnings-swing.mjs", "EarningsSwingResults", "earningsSwingResults", roundTree(result, 5), `Results of register entry ${REGISTER_ID}. Earnings-week move SIZE only; nothing here is a direction call.`);
    log(`\nVERDICT: ${verdict}\nWrote ${path.relative(ROOT, OUT)}.`);
    return;
  }

  // ---------------- Step 4. exam prices ----------------
  log(`\nStep 4. Exam prices: Yahoo v8 daily (period1=0, events=div,splits) for ${universe.length} names, one every ${YAHOO_PACE_MS / 1000} s, cached.`);
  const missingPrices = [];
  for (const r of universe) {
    const got = await yahoo(r.ticker);
    if (!got.ok) {
      if (got.refused) { hostsRefused.push(`query1.finance.yahoo.com: ${fs.readFileSync(YAHOO_REFUSED, "utf8")}`); log(`  Yahoo refused at ${r.ticker}; host abandoned for good.`); break; }
      missingPrices.push({ ticker: r.ticker, error: got.error });
      log(`  ${r.ticker}: no prices (${got.error})`);
    }
  }
  const priced = universe.filter((r) => fs.existsSync(yahooFile(r.ticker)));
  if (priced.length < universe.length) log(`  ${universe.length - priced.length} names without prices.`);

  // ---------------- Step 5. exam ----------------
  log("\nStep 5. Exam.");
  const examInputHashes = priced.map((r) => ({ file: path.basename(yahooFile(r.ticker)), sha256: sha256File(yahooFile(r.ticker)) }));
  const pxOf = new Map(priced.map((r) => [r.ticker, loadPrices(yahooFile(r.ticker))]));
  function arm(names, priceOf, listedOf, shift = 0) {
    const drops = {};
    let listedTotal = 0;
    const stocks = names.map((r) => {
      const L = listedOf(r.ticker);
      listedTotal += L.counts.listed;
      for (const [k, v] of Object.entries(L.counts)) if (k !== "listed" && k !== "mappedFromOldTicker") drops[k] = (drops[k] ?? 0) + v;
      const { events, drops: d } = stockEvents(priceOf(r.ticker), L.dates, { shift, cal, calIndex });
      for (const [k, v] of Object.entries(d)) drops[k] = (drops[k] ?? 0) + v;
      return { id: r.ticker, sector: r.sector, events, mapped: L.counts.mappedFromOldTicker };
    });
    return { stocks, drops, listedTotal, ...buildForecasts(stocks) };
  }
  const COMPS = {
    M_vs_Pk: [(r) => r.P, (r) => r.M],
    E_vs_Pk: [(r) => r.P, (r) => r.E2],
    EWMAx2_vs_Pk: [(r) => r.P, (r) => r.h],
    M_vs_EWMAx2: [(r) => r.h, (r) => r.M],
  };
  function scoreArm(A, seedBase) {
    const out = {};
    Object.entries(COMPS).forEach(([name, [fa, fb]], ci) => {
      out[name] = HALVES.map((h, hi) => ({ half: h.label, ...compare(A.recs, h, fa, fb, seedBase + 10 * ci + hi) }));
    });
    return out;
  }
  const exam = arm(priced, (t) => pxOf.get(t), listedFor);
  const scores = scoreArm(exam, SEED + 7000);
  const passHalves = scores.M_vs_Pk.map((x) => x.t != null && x.t >= T_PASS);
  const pass = passHalves.every(Boolean);
  for (const [name, rows] of Object.entries(scores)) for (const x of rows) log(`  ${name.padEnd(13)} ${x.half}: gain ${x.mean.toExponential(3)} over ${x.events} events / ${x.weeks} weeks, SE NW ${x.seNeweyWest?.toExponential(3)} boot ${x.seBootstrap?.toExponential(3)}, t ${x.t?.toFixed(2)}`);
  log(`  DECIDING: M beats P_k at t >= ${T_PASS} in both halves? ${pass ? "YES" : "NO"} (t = ${scores.M_vs_Pk.map((x) => x.t?.toFixed(2)).join(", ")}).`);

  // Placebo: every listed date +10 sessions.
  const plac = arm(priced, (t) => pxOf.get(t), listedFor, 10);
  const placScores = HALVES.map((h, hi) => ({ half: h.label, ...compare(plac.recs, h, (r) => r.P, (r) => r.M, SEED + 8000 + hi) }));
  const placeboBeats = placScores.every((x) => x.t != null && x.t >= T_PASS);
  for (const x of placScores) log(`  PLACEBO +10 sessions ${x.half}: gain ${x.mean.toExponential(3)}, t ${x.t?.toFixed(2)} (${x.events} events)`);
  log(`  Placebo: M_fake beats P_k_fake in both halves? ${placeboBeats ? "YES -> VOID" : "no (as required)"}`);

  // Reported: by sector, by year and k, range coverage, seen arm, drops.
  const sectors = [...new Set(priced.map((r) => r.sector))].sort();
  const bySector = sectors.map((s, si) => ({ sector: s, names: priced.filter((r) => r.sector === s).length, halves: HALVES.map((h, hi) => ({ half: h.label, ...compare(exam.recs, h, (r) => r.P, (r) => r.M, SEED + 9000 + 10 * si + hi, DRAWS, (r) => r.sector === s) })) }));
  const years = [...new Set(exam.recs.filter((r) => r.year >= 2010).map((r) => r.year))].sort();
  const all = { from: "2010-01-01", to: "2026-11-30" };
  const byYear = years.map((y) => ({ year: y, k: exam.kOf.get(y)?.k ?? null, ...compare(exam.recs, all, (r) => r.P, (r) => r.M, SEED + 9500 + y, DRAWS, (r) => r.year === y) }));
  const kMed = median(byYear.map((x) => x.k));
  const byKSize = ["below", "above"].map((side, si) => {
    const ys = new Set(byYear.filter((x) => (si ? x.k > kMed : x.k <= kMed)).map((x) => x.year));
    return { kYears: side === "below" ? `k at or below the median year (${kMed.toFixed(2)})` : `k above the median year (${kMed.toFixed(2)})`, years: [...ys], ...compare(exam.recs, all, (r) => r.P, (r) => r.M, SEED + 9900 + si, DRAWS, (r) => ys.has(r.year)) };
  });
  // Coverage of an 80-in-100 range: M x pooled earlier-year 10th and 90th percentiles of z = move / sqrt(M).
  const zByYear = new Map();
  for (const r of exam.recs) if (r.w != null && r.M > 0 && r.n >= 5) {
    if (!zByYear.has(r.year)) zByYear.set(r.year, []);
    zByYear.get(r.year).push(r.w / Math.sqrt(r.M));
  }
  const bandOf = new Map();
  for (const y of new Set(exam.recs.map((r) => r.year))) {
    const pool = [];
    for (const [yy, zs] of zByYear) if (yy < y) pool.push(...zs);
    if (pool.length < 200) continue;
    pool.sort((a, b) => a - b);
    bandOf.set(y, { lo: quantile7(pool, 0.1), hi: quantile7(pool, 0.9), from: pool.length });
  }
  const coverage = HALVES.map((h, hi) => {
    let inside = 0, n = 0, noRange = 0;
    const items = [];
    for (const r of exam.recs) {
      if (!scorable(r, h) || r.w == null) continue;
      const b = bandOf.get(r.year);
      if (!b) { noRange++; continue; }
      const z = r.w / Math.sqrt(r.M);
      const hit = z >= b.lo && z <= b.hi ? 1 : 0;
      inside += hit; n++;
      items.push({ week: r.week, v: hit - 0.8 });
    }
    const st = weeklyStat(weeklyMeans(items), SEED + 9990 + hi);
    return { half: h.label, events: n, inside, coverage: n ? inside / n : null, weeklySe: st.se, t: st.t, noRange };
  });
  const bands = [...bandOf.entries()].sort((a, b) => a[0] - b[0]).map(([year, b]) => ({ year, ...b }));
  for (const c of coverage) log(`  80-in-100 size band ${c.half}: ${c.inside}/${c.events} = ${c.coverage == null ? "-" : (100 * c.coverage).toFixed(1)}% inside`);

  // Seen arm (labelled; its own k pool).
  const seenNames = SEEN_DOW28.map((t) => ({ ticker: t, sector: sp100.find((m) => m.symbol === t)?.sector ?? "not in S&P 100 today" }));
  const seenPx = seenPxGate;
  const seenArm = arm(seenNames, (t) => seenPx.get(t), (t) => seenListed.get(t));
  const seenScores = scoreArm(seenArm, SEED + 11000);
  for (const x of seenScores.M_vs_Pk) log(`  SEEN ARM M vs P_k ${x.half}: t ${x.t?.toFixed(2)} (${x.events} events)`);

  // Drops.
  const examListed = exam.listedTotal;
  const dropShare = {
    listedEvents: examListed,
    earlierName: exam.drops.earlierName ?? 0,
    sameDayDuplicate: exam.drops.sameDayDuplicate ?? 0,
    beforeFirstYahooDate: exam.drops.beforeFirstPrice ?? 0,
    mappedFromOldTicker: exam.stocks.reduce((a, s) => a + s.mapped, 0),
  };
  dropShare.shareDroppedByTickerAndNameRules = (dropShare.earlierName + dropShare.sameDayDuplicate + dropShare.beforeFirstYahooDate) / examListed;
  log(`  Dropped by the ticker and name rules: ${(100 * dropShare.shareDroppedByTickerAndNameRules).toFixed(2)}% of ${examListed} listed events (earlier name ${dropShare.earlierName}, same-day duplicate ${dropShare.sameDayDuplicate}, before the first Yahoo date ${dropShare.beforeFirstYahooDate}). Other drops: ${JSON.stringify(exam.drops)}`);
  const bigMoves = exam.recs.filter((r) => r.w2 != null && Math.sqrt(r.w2) > 0.4).map((r) => ({ ticker: r.id, date: r.date, move: Math.sqrt(r.w2) }));
  log(`  Data check: ${bigMoves.length} windows with |log move| > 0.4: ${bigMoves.map((b) => `${b.ticker} ${b.date} ${b.move.toFixed(2)}`).join(", ") || "none"}`);

  // ---------------- verdict ----------------
  const status = !gatePass ? "VOID" : placeboBeats ? "VOID" : pass ? "PASS" : "FAIL";
  const tTxt = scores.M_vs_Pk.map((x) => `${x.half} t = ${x.t?.toFixed(2)}`).join(", ");
  const verdict = status === "VOID"
    ? `VOID: ${!gatePass ? `the date gate failed (${(100 * gateShare).toFixed(1)}% of the seen names' listed events showed the volume jump; 90% needed)` : `the placebo with dates shifted 10 sessions also passed (t = ${placScores.map((x) => x.t?.toFixed(2)).join(", ")})`}. Exam figures, for the record: ${tTxt}.`
    : status === "PASS" ? `PASS: the blend M beats the generic earnings bump P_k by QLIKE at t >= ${T_PASS} in both halves (${tTxt}).`
    : `FAIL: the blend M does not beat the generic earnings bump P_k at t >= ${T_PASS} in both halves (${tTxt}).`;
  const avgMove = (() => {
    const xs = exam.recs.filter((r) => r.w2 != null && r.year >= 2010).map((r) => Math.sqrt(r.w2));
    return median(xs);
  })();
  const headline = status === "PASS"
    ? `For ${priced.length} large US companies, a forecast that mixes a stock's own last eight earnings-day moves with a general earnings bump predicted the size of the next earnings move better than the general bump alone, in both 2010-2017 and 2018-2026.`
    : status === "FAIL"
      ? "Past report moves did not forecast the next one better than a general earnings bump."
      : `This test was void and says nothing either way: ${!gatePass ? "the earnings dates failed the trading-volume check" : "the same method also 'worked' on fake dates"}.`;
  const siteChange = status === "PASS"
    ? "Stock pages for these names may show the earnings-week figure from M as 'earnings week: moves of about +/-X% are typical' (the size of the move, not its direction). No earnings-week RANGE is shown: the range coverage is report-only and needs its own entry."
    : status === "FAIL"
      ? "The stock card says 'past report moves did not forecast the next one better than a general earnings bump' and keeps 'no range for single stocks'. No other per-firm earnings-size forecast may be registered and judged on this universe and period."
      : "No change to stock pages: no earnings-week figure is shown, and 'no range for single stocks' stays.";

  const result = {
    generatedAt: new Date().toISOString(),
    registerId: REGISTER_ID,
    registered: REGISTERED,
    status,
    pass: status === "PASS",
    verdict,
    headline,
    siteChange,
    passRule: `M beats P_k at t >= ${T_PASS} in both halves (2010-2017, 2018-2026); the date gate (>= 90% of the seen names' listed events show volume >= 2x the 60-session median on the listed day or the next session) must pass first; the +10-session placebo must not also pass.`,
    glossary: {
      QLIKE: "A score for variance forecasts that punishes forecasts that are too small more than ones too large; lower is better. Gains below are QLIKE of the yardstick minus QLIKE of the challenger, so positive means the challenger was better.",
      E: "The root-mean-square (typical size) of the stock's own last 8 earnings-window moves, needing at least 4.",
      EWMA: "An exponentially weighted average of recent squared daily moves (lambda 0.94): the stock's recent everyday swing.",
      P_k: "The generic earnings bump: the stock's recent everyday two-day swing times k, where k is how many times bigger earnings windows were than normal across all stocks in earlier years.",
      M: "The deciding blend: the geometric mean of E squared and P_k.",
      t: "The average gain divided by its standard error (the larger of a Newey-West and an 8-week block-bootstrap estimate); 2.24 or more counts as a win.",
    },
    window: "From the close of the session before the listed date to the close of the session after it (two sessions).",
    sources: {
      dates: `api.nasdaq.com/api/calendar/earnings, one request per NYSE trading day ${FIRST_DAY}..${LAST_LISTED} (${listedDays.length} days)`,
      sp100: `Wikipedia 'S&P 100' article, revision ${wiki.revid} (${wiki.timestamp})`,
      prices: "query1.finance.yahoo.com v8 chart (period1=0, events=div,splits), quote close; seen names from the pinned data/cache/levels-yahoo-* files",
    },
    preExam: {
      universe: { file: "data/cache/earnings-swing-universe.json", sha256: universeSha, names: universe.length, listedEventsKept: universeDoc.listedEventsKept, tickers: universe.map((r) => r.ticker), excluded: universeDoc.excluded },
      gate: { file: "data/cache/earnings-swing-gate.json", sha256: gateSha, events: gCount, hits: gHit, share: gateShare, pass: gatePass, notCounted: gateDoc.notCounted, perName: gateRows, byYear: gateByYear },
      power: { file: "data/cache/earnings-swing-power.json", sha256: powerSha, ...power, nullPersistence: powerNull, statement: `In ${POWER_REPS} simulated worlds on these names' real listed dates, with report windows 3x a normal two-session window and persistence 0.3 in log jump size, the pass rule fired in ${(100 * power.shareFiring).toFixed(1)}% of worlds; with no firm-specific persistence at all it fired in ${(100 * powerNull.shareFiring).toFixed(1)}%.` },
    },
    exam: {
      names: priced.length,
      missingPrices,
      deciding: scores.M_vs_Pk,
      alsoReported: { E_vs_Pk: scores.E_vs_Pk, EWMAx2_vs_Pk: scores.EWMAx2_vs_Pk, M_vs_EWMAx2: scores.M_vs_EWMAx2 },
      kByYear: [...exam.kOf.entries()].map(([year, v]) => ({ year, k: v.k, fromEvents: v.from })),
      byYearAndK: byYear,
      byKSize,
      bySector,
      rangeCoverage80: { reportOnly: "A range claim needs its own register entry.", halves: coverage, bandsByYear: bands },
      typicalWindowMove2010on: avgMove,
      bigMoves,
    },
    placebo: { description: "Every listed date shifted +10 NYSE sessions; E, k and M rebuilt from the fake dates and scored on the fake windows. It must NOT pass.", halves: placScores, passedWhenItMustNot: placeboBeats },
    seenArm: { label: "Seen arm: the 28 registered Dow names (2004 members less GM and old Alcoa), already used by other tests; reported only, never decides.", names: SEEN_DOW28.length, scores: seenScores },
    drops: { ...dropShare, otherExamDrops: exam.drops, examStocksWithEvents: exam.stocks.length },
    clean: "These names' 2016-2026 closes sit in daily-volume.json, read only by a direction test: touched by a direction test, never by a size question.",
    survivorBias: "Today's large names only, which is expected to make moves look somewhat bigger.",
    departures,
    hostsRefused,
    inputHashes: [{ file: path.basename(WIKI_FILE), sha256: sha256File(WIKI_FILE) }, ...examInputHashes, ...seenHashes],
  };
  writeTs(OUT, "backtest-earnings-swing.mjs", "EarningsSwingResults", "earningsSwingResults", roundTree(result, 5), `Results of register entry ${REGISTER_ID}. Earnings-week move SIZE only; nothing here is a direction call.`);
  log(`\nVERDICT: ${verdict}\nHeadline: ${headline}\nWrote ${path.relative(ROOT, OUT)}.`);
}

function writeVoid(verdict, hostsRefused) {
  const result = { generatedAt: new Date().toISOString(), registerId: REGISTER_ID, registered: REGISTERED, status: "VOID", pass: false, verdict, headline: "This test could not be run because the earnings-date source refused, so it says nothing either way.", siteChange: "No change to stock pages: no earnings-week figure is shown, and 'no range for single stocks' stays.", departures: [], hostsRefused };
  writeTs(OUT, "backtest-earnings-swing.mjs", "EarningsSwingResults", "earningsSwingResults", result, `Results of register entry ${REGISTER_ID}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  refuseAtStart(["api.nasdaq.com"], "backtest-earnings-swing.mjs");
  if (process.argv.includes("--dates-only")) await downloadDates();
  else await main();
}
