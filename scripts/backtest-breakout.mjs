// The history test registered as research/register.json entry 2026-12-05-breakout-rules-history, written to
// src/lib/breakout-results.ts.
//
//   node --experimental-strip-types scripts/backtest-breakout.mjs --fetch    # read coin and futures history only (no outcomes)
//   node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-breakout.mjs   # the one run
//
// Every choice is in the register entry and in src/lib/breakout-rules.ts (the detectors, imported, never copied) and
// src/lib/breakout-stats.ts (the month-block comparison). Choices the entry left to the script, fixed here before any
// outcome was computed:
// - A stock's bars come from parseYahooBars(json, "equity", CUTOFF): a bar needs a positive close and a volume.
// - "An earnings date or the session after one": session t is an episodic-pivot day when the Nasdaq calendar lists
//   the stock on t's own date (a report before the open) or on the date of session t-1 (a report after the close).
//   A stock never listed in the calendar files has no episodic-pivot reading (null), not a false.
// - The event window is the 5 own bars t-4..t; the fakeout is measured from the latest fire in it.
// - The swing fifth: standard deviation of the 20 daily log returns to t; fifths by rank within the day and class
//   (ties share a fifth). The swing-matched expected rate of a row is the rate among the OTHER rows of its day and
//   fifth (leave-one-out); with no other row in the fifth, the other rows of the day.
// - Months for resampling: the grid date's calendar month.
// - Placebo draws use 200 month resamples each (the real comparisons use 1,000).
// - The entry's SHA-256 is written to data/cache/breakout/register-hash.json at the first scoring run; a later run
//   with a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as R from "../src/lib/breakout-rules.ts";
import * as S from "../src/lib/breakout-stats.ts";
import { breakoutForwardList } from "../src/lib/breakout-forward-list.ts";

export const REGISTER_ID = "2026-12-05-breakout-rules-history";
export const SEED = 2026120501;
export const START = "2021-12-02";
export const CUTOFF = "2026-12-01";
export const FIRST = 300;
export const STEP = 5;
export const COST = { equity: 0.004, crypto: 0.005, futures: 0.001 };
const DRAWS = 1000;
const PLACEBO = 200;
const PLACEBO_DRAWS = 200;
const HOST = "query1.finance.yahoo.com";
const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const PAUSE_MS = 1500;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const BCACHE = `${CACHE}breakout/`;
const OUT = at("../src/lib/breakout-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LEADER = { crypto: "BTC-USD", futures: "ES=F" };
const assetFile = (sym) => `${BCACHE}yahoo-${sym.replace(/[^A-Za-z0-9.-]/g, "_")}.json`;

// ------------------------------------------------------------------ fetch (coins and futures only)

async function fetchAssets() {
  mkdirSync(BCACHE, { recursive: true });
  const refusedFile = `${BCACHE}REFUSED.json`;
  if (existsSync(refusedFile)) {
    const r = JSON.parse(readFileSync(refusedFile, "utf8"));
    if (Date.now() - Date.parse(r.at) < 24 * 3600_000) {
      log(`refused at ${r.at} (${r.why}); waiting a day before any read`);
      return { requests: 0, refused: r.why, unknown: [] };
    }
  }
  const unknownFile = `${BCACHE}unknown.json`;
  const unknown = existsSync(unknownFile) ? JSON.parse(readFileSync(unknownFile, "utf8")) : [];
  let requests = 0;
  for (const [, yahoo, , kind] of breakoutForwardList.markets) {
    if (kind === "equity" || existsSync(assetFile(yahoo)) || unknown.includes(yahoo)) continue;
    requests++;
    const res = await fetch(`https://${HOST}/v8/finance/chart/${encodeURIComponent(yahoo)}?interval=1d&range=10y`, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
    const type = res.headers.get("content-type") ?? "";
    if ([403, 418, 429, 451].includes(res.status) || /text\/html/i.test(type)) {
      await res.body?.cancel().catch(() => undefined);
      const why = `${HOST} answered ${res.status}${/text\/html/i.test(type) ? " with a web page" : ""} for ${yahoo}`;
      writeFileSync(refusedFile, JSON.stringify({ at: new Date().toISOString(), why }));
      log(why, "- stopping all reads for a day");
      return { requests, refused: why, unknown };
    }
    if (res.status === 404) {
      await res.body?.cancel().catch(() => undefined);
      unknown.push(yahoo);
      writeFileSync(unknownFile, JSON.stringify(unknown));
      log(`${yahoo}: not known to the host`);
    } else if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      log(`${yahoo}: status ${res.status}, left for a later run`);
    } else {
      writeFileSync(assetFile(yahoo), JSON.stringify(await res.json()));
      log(`${yahoo}: cached`);
    }
    await sleep(PAUSE_MS);
  }
  return { requests, refused: null, unknown };
}

// ------------------------------------------------------------------ shared pieces

function swingAt(close, t) {
  if (t < 20) return null;
  let s = 0;
  let s2 = 0;
  for (let i = t - 19; i <= t; i++) {
    const r = Math.log(close[i] / close[i - 1]);
    s += r;
    s2 += r * r;
  }
  const v = s2 / 20 - (s / 20) ** 2;
  return v >= 0 ? Math.sqrt(v) : null;
}

/** Fifth (0..4) of each value within the list; ties share the lower fifth; null stays null. */
function fifths(values) {
  const p = R.percentiles(values);
  return p.map((x) => (x == null ? null : Math.min(4, Math.floor((x / 100) * 5))));
}

const PIVOT_IDS = R.RULES.filter((r) => r.pivot).map((r) => r.id);

/**
 * One asset's rows on the grid. Each row: the event and state reads, the rank inputs, the swing, the outcome and
 * the fakeout of the latest fire of each pivot rule.
 */
function rowsOf(symbol, bars, kind, gridIndex, earnings) {
  const out = [];
  const hasEarnings = earnings != null;
  const earningsOn = hasEarnings ? (t) => earnings.has(bars.days[t]) || (t > 0 && earnings.has(bars.days[t - 1])) : null;
  const len = bars.close.length;
  for (let t = FIRST; t + R.OUTCOME.horizon < len; t++) {
    const g = gridIndex.get(bars.days[t]);
    if (g == null) continue;
    const c = bars.close[t];
    if (kind === "equity") {
      if (!(c >= 1)) continue;
      let dv = 0;
      for (let i = t - 19; i <= t; i++) dv += bars.close[i] * bars.volume[i];
      if (dv / 20 < 1e6) continue;
    }
    const rise = kind === "equity" ? R.OUTCOME.explode : R.sharpBar(bars.close, t);
    if (rise == null) continue;
    const outcome = R.outcomeAfter(bars.close, t, rise);
    if (!outcome) continue;
    const window = [];
    for (let k = t - R.RULE.eventWindow + 1; k <= t; k++) window.push(R.readDay(bars, k, kind, earningsOn));
    const last = window[window.length - 1];
    const events = {};
    for (const id of R.EVENTS) {
      const rule = R.RULE_BY_ID[id];
      if (!R.ruleApplies(rule, kind, hasEarnings)) continue;
      let any = null;
      for (const d of window) {
        const v = d.today[id];
        if (v === true) {
          any = true;
          break;
        }
        if (v === false) any = false;
      }
      events[id] = any;
    }
    const fake = {};
    for (const id of PIVOT_IDS) {
      if (events[id] !== true) continue;
      const f = R.lastFire(window, id);
      fake[id] = f && f.pivot != null ? R.fakeout(bars.close, f.t, f.pivot) : null;
    }
    out.push({
      s: symbol,
      g,
      close: c,
      events,
      trendPrice: last.trendPrice,
      rsRaw: last.rsRaw,
      r63: last.r63,
      r126: last.r126,
      acc: last.acc ? last.acc.net : null,
      watchBase: last.watchBase,
      swing: swingAt(bars.close, t),
      up: outcome.up,
      collapse: outcome.collapse,
      ret20: outcome.ret20,
      ret60: outcome.ret60,
      fake,
      hasEarnings,
    });
  }
  return out;
}

/** Completes the rank rules, fifths, same-day averages and the leave-one-out matched rates. */
function finishRows(rows, kind, nDates) {
  const byDate = Array.from({ length: nDates }, () => []);
  for (const r of rows) byDate[r.g].push(r);
  for (const day of byDate) {
    if (!day.length) continue;
    const ranks = R.rankDay(day);
    const fifth = fifths(day.map((r) => r.swing));
    let m60 = 0;
    let m20 = 0;
    for (const r of day) {
      m60 += r.ret60;
      m20 += r.ret20;
    }
    m60 /= day.length;
    m20 /= day.length;
    const cellN = [0, 0, 0, 0, 0];
    const cellH = [0, 0, 0, 0, 0];
    let dayH = 0;
    day.forEach((r, i) => {
      r.fifth = fifth[i];
      if (r.up) dayH++;
      if (r.fifth != null) {
        cellN[r.fifth]++;
        if (r.up) cellH[r.fifth]++;
      }
    });
    day.forEach((r, i) => {
      const k = ranks[i];
      const top = 100 * (1 - R.RULE.watchTopShare);
      r.rules = { ...r.events };
      r.rules.trendTemplate = r.trendPrice == null || k.rs == null ? null : r.trendPrice && k.rs >= R.RULE.rsMin;
      if (kind === "equity") {
        r.rules.accumulation = r.acc == null ? null : r.acc >= R.RULE.accNetMin;
        r.rules.watchlist = r.watchBase == null || (k.r63 == null && k.r126 == null) ? null : r.watchBase && ((k.r63 ?? -1) >= top || (k.r126 ?? -1) >= top);
      }
      r.excess60 = r.ret60 - m60;
      r.excess20 = r.ret20 - m20;
      const own = r.up ? 1 : 0;
      if (r.fifth != null && cellN[r.fifth] > 1) r.expected = (cellH[r.fifth] - own) / (cellN[r.fifth] - 1);
      else r.expected = day.length > 1 ? (dayH - own) / (day.length - 1) : r.up ? 1 : 0;
    });
  }
  return byDate;
}

function halvesOf(dates, sessionsIndex) {
  const n = dates.length;
  const h1 = Math.floor(n / 2);
  const lastFirst = sessionsIndex[h1 - 1];
  const half = dates.map((_, i) => (i < h1 ? 0 : sessionsIndex[i] - lastFirst <= R.OUTCOME.horizon ? -1 : 1));
  const range = (h) => {
    const ids = half.map((x, i) => (x === h ? i : -1)).filter((i) => i >= 0);
    return ids.length ? { from: dates[ids[0]], to: dates[ids[ids.length - 1]], dates: ids.length } : { from: null, to: null, dates: 0 };
  };
  return { half, ranges: { first: range(0), gap: range(-1), second: range(1) } };
}

function cellsFor(byDate, dates, half, h, pick, cost) {
  const months = new Map();
  const cellOf = (m) => {
    let c = months.get(m);
    if (!c) months.set(m, (c = S.emptyCell()));
    return c;
  };
  for (let g = 0; g < byDate.length; g++) {
    if (half[g] !== h || !byDate[g].length) continue;
    const c = cellOf(dates[g].slice(0, 7));
    for (const r of byDate[g]) {
      c.baseN++;
      if (r.up) c.baseHits++;
      if (r.collapse) c.baseCollapses++;
    }
    for (const r of pick(g)) {
      c.n++;
      if (r.up) c.hits++;
      if (r.collapse) c.collapses++;
      c.expected += r.expected;
      c.excess += r.excess60 - cost;
    }
  }
  return [...months.keys()].sort().map((k) => months.get(k));
}

/** A partial Fisher-Yates draw of k rows from the day (the index array is reused and left shuffled). */
function drawK(day, idx, k, rng) {
  const out = [];
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(rng() * (idx.length - i));
    const tmp = idx[i];
    idx[i] = idx[j];
    idx[j] = tmp;
    out.push(day[idx[i]]);
  }
  return out;
}

const round = (x, d = 6) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const roundCompare = (c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === "number" ? round(v) : v]));

function scoreClass(kind, byDate, dates, half, rng, bar) {
  const cost = COST[kind];
  const ruleIds = R.RULES.filter((r) => R.ruleApplies(r, kind, kind === "equity")).map((r) => r.id);
  const results = [];
  for (const id of ruleIds) {
    const flagged = (g) => byDate[g].filter((r) => r.rules[id] === true);
    const halves = [0, 1].map((h) => S.compareMonths(cellsFor(byDate, dates, half, h, flagged, cost), rng, DRAWS));
    const distinct = [0, 1].map((h) => {
      const s = new Set();
      for (let g = 0; g < byDate.length; g++) if (half[g] === h) for (const r of byDate[g]) if (r.rules[id] === true) s.add(r.s);
      return s.size;
    });
    const readable = [0, 1].map((h) => {
      let n = 0;
      for (let g = 0; g < byDate.length; g++) if (half[g] === h) for (const r of byDate[g]) if (r.rules[id] != null) n++;
      return n;
    });
    const all = [];
    const ex20 = [];
    for (let g = 0; g < byDate.length; g++) if (half[g] >= 0) for (const r of byDate[g]) if (r.rules[id] === true) {
      all.push(r.excess60 - cost);
      ex20.push(r.excess20);
    }
    let fake = null;
    if (PIVOT_IDS.includes(id)) {
      let n = 0;
      let f = 0;
      let heldN = 0;
      let heldUp = 0;
      let failN = 0;
      let failUp = 0;
      for (let g = 0; g < byDate.length; g++) if (half[g] >= 0) for (const r of byDate[g]) {
        if (r.rules[id] !== true || r.fake[id] == null) continue;
        n++;
        if (r.fake[id]) {
          f++;
          failN++;
          if (r.up) failUp++;
        } else {
          heldN++;
          if (r.up) heldUp++;
        }
      }
      fake = { n, share: n ? f / n : null, heldRate: heldN ? heldUp / heldN : null, failedRate: failN ? failUp / failN : null, heldN, failedN: failN };
    }
    results.push({ id, halves, distinct, readable, medianExcess: S.median(all), meanExcess20: all.length ? ex20.reduce((a, b) => a + b, 0) / ex20.length : null, fake, flaggedTotal: all.length });
  }
  // Placebo: random rows, the same count per date.
  for (const res of results) {
    const counts = byDate.map((day) => day.filter((r) => r.rules[res.id] === true).length);
    const idx = byDate.map((day) => Int32Array.from(day.keys()));
    const minZ = [];
    let clears = 0;
    for (let p = 0; p < PLACEBO; p++) {
      const picks = byDate.map((day, g) => (counts[g] && half[g] >= 0 ? drawK(day, idx[g], counts[g], rng) : []));
      const hs = [0, 1].map((h) => S.compareMonths(cellsFor(byDate, dates, half, h, (g) => picks[g], cost), rng, PLACEBO_DRAWS));
      const zs = hs.map((c) => c.z);
      minZ.push(zs.every((z) => z != null) ? Math.min(...zs) : null);
      if (hs.every((c) => S.clearsBar(c, bar))) clears++;
    }
    res.placebo = { p95MinZ: S.quantile(minZ, 0.95), passShare: clears / PLACEBO };
  }
  const avgShare = results.length ? results.reduce((a, r) => a + r.placebo.passShare, 0) / results.length : 0;
  const voided = avgShare > 0.05;
  for (const res of results) {
    const [a, b] = res.halves;
    const enough = [a, b].every((c) => c.n >= bar.minN && c.months >= bar.minMonths);
    const minZ = a.z != null && b.z != null ? Math.min(a.z, b.z) : null;
    const pass = !voided && enough && [a, b].every((c) => S.clearsBar(c, bar)) && minZ != null && res.placebo.p95MinZ != null && minZ > res.placebo.p95MinZ;
    res.verdict = voided ? "VOID" : !enough ? "TOO FEW" : pass ? "PASS" : "NO EDGE";
    res.beatAverage = pass && [a, b].every(S.returnClears) && res.medianExcess != null && res.medianExcess >= 0;
    res.halves = res.halves.map(roundCompare);
    res.medianExcess = round(res.medianExcess);
    res.meanExcess20 = round(res.meanExcess20);
    res.placebo = { p95MinZ: round(res.placebo.p95MinZ, 3), passShare: round(res.placebo.passShare, 4) };
    if (res.fake) res.fake = Object.fromEntries(Object.entries(res.fake).map(([k, v]) => [k, typeof v === "number" ? round(v) : v]));
  }
  // Base per half.
  const base = [0, 1].map((h) => {
    let n = 0;
    let up = 0;
    let col = 0;
    const s = new Set();
    for (let g = 0; g < byDate.length; g++) if (half[g] === h) for (const r of byDate[g]) {
      n++;
      if (r.up) up++;
      if (r.collapse) col++;
      s.add(r.s);
    }
    return { n, upRate: n ? round(up / n) : null, collapseRate: n ? round(col / n) : null, assets: s.size };
  });
  return { rules: results, base, placeboAverageShare: round(avgShare, 4), voided };
}

function masterOf(json, cutoff) {
  const b = R.parseYahooBars(json, "futures", cutoff);
  return b ? b.days : [];
}

// ------------------------------------------------------------------ main

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has("--fetch")) {
    const f = await fetchAssets();
    log("fetch done", f);
    return;
  }
  // The register guard.
  const entry = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries.find((e) => e.id === REGISTER_ID);
  if (!entry) throw new Error("register entry missing");
  const hash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
  mkdirSync(BCACHE, { recursive: true });
  const hashFile = `${BCACHE}register-hash.json`;
  if (existsSync(hashFile)) {
    const stored = JSON.parse(readFileSync(hashFile, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(hashFile, JSON.stringify({ hash, at: new Date().toISOString() }));

  const fetched = await fetchAssets();
  const rng = S.mulberry32(SEED);
  const classes = {};

  // ---- stocks
  {
    const spy = masterOf(JSON.parse(readFileSync(`${CACHE}exploder/yahoo-SPY.json`, "utf8")), CUTOFF).filter((d) => d >= START);
    const dates = [];
    const sessionIdx = [];
    for (let i = FIRST; i + R.OUTCOME.horizon < spy.length; i += STEP) {
      dates.push(spy[i]);
      sessionIdx.push(i);
    }
    const gridIndex = new Map(dates.map((d, i) => [d, i]));
    const earnings = new Map();
    const edir = `${CACHE}earnings-swing-nasdaq/`;
    for (const f of readdirSync(edir)) {
      if (!f.endsWith(".json") || f < "2021-06" || f > "2026-12-02") continue;
      const j = JSON.parse(readFileSync(edir + f, "utf8"));
      for (const row of j.rows ?? []) {
        if (!row.symbol) continue;
        const s = String(row.symbol).toUpperCase().replace(/[./]/g, "-");
        if (!earnings.has(s)) earnings.set(s, new Set());
        earnings.get(s).add(j.date);
      }
    }
    log(`earnings calendar: ${earnings.size} symbols`);
    const files = readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json"));
    const rows = [];
    let read = 0;
    for (const f of files) {
      const sym = f.slice("cheap-stocks-yahoo-".length, -5);
      let json;
      try {
        json = JSON.parse(readFileSync(CACHE + f, "utf8"));
      } catch {
        continue;
      }
      const bars = R.parseYahooBars(json, "equity", CUTOFF);
      if (!bars) continue;
      read++;
      const key = sym.toUpperCase().replace(/[./]/g, "-");
      for (const r of rowsOf(sym, bars, "equity", gridIndex, earnings.get(key) ?? null)) rows.push(r);
      if (read % 500 === 0) log(`stocks read ${read}/${files.length}, rows ${rows.length}`);
    }
    const byDate = finishRows(rows, "equity", dates.length);
    const { half, ranges } = halvesOf(dates, sessionIdx);
    log(`stocks: ${read} read, ${rows.length} stock-days; scoring`);
    const scored = scoreClass("equity", byDate, dates, half, rng, S.STOCK_BAR);
    classes.equity = { listed: files.length, read, rows: rows.length, assetsInSample: new Set(rows.map((r) => r.s)).size, ranges, ...scored };
  }

  // ---- coins, then futures
  for (const kind of ["crypto", "futures"]) {
    const list = breakoutForwardList.markets.filter((m) => m[3] === kind);
    const leaderFile = assetFile(LEADER[kind]);
    if (!existsSync(leaderFile)) {
      classes[kind] = { listed: list.length, read: 0, rows: 0, note: `the leader series ${LEADER[kind]} was not read`, rules: [], base: [], voided: false };
      continue;
    }
    const master = masterOf(JSON.parse(readFileSync(leaderFile, "utf8")), CUTOFF);
    const dates = [];
    const sessionIdx = [];
    for (let i = FIRST; i + R.OUTCOME.horizon < master.length; i += STEP) {
      dates.push(master[i]);
      sessionIdx.push(i);
    }
    const gridIndex = new Map(dates.map((d, i) => [d, i]));
    const rows = [];
    const missing = [];
    let read = 0;
    for (const [id, yahoo] of list) {
      const file = assetFile(yahoo);
      if (!existsSync(file)) {
        missing.push(id);
        continue;
      }
      const bars = R.parseYahooBars(JSON.parse(readFileSync(file, "utf8")), kind, CUTOFF);
      if (!bars) {
        missing.push(id);
        continue;
      }
      read++;
      for (const r of rowsOf(id, bars, kind, gridIndex, null)) rows.push(r);
    }
    const byDate = finishRows(rows, kind, dates.length);
    const { half, ranges } = halvesOf(dates, sessionIdx);
    log(`${kind}: ${read} read, ${rows.length} rows; scoring`);
    const scored = scoreClass(kind, byDate, dates, half, rng, S.ASSET_BAR);
    classes[kind] = { listed: list.length, read, missing, rows: rows.length, assetsInSample: new Set(rows.map((r) => r.s)).size, ranges, ...scored };
  }

  const passed = [];
  for (const [kind, c] of Object.entries(classes)) for (const r of c.rules ?? []) if (r.verdict === "PASS") passed.push({ kind, id: r.id });
  const results = {
    registerId: REGISTER_ID,
    registerHash: hash,
    generatedAt: new Date().toISOString(),
    seed: SEED,
    cutoff: CUTOFF,
    source: `Stocks: the cheap-stock study's cache (${HOST} v8 chart, range 5y, daily OHLCV, split-adjusted) through ${CUTOFF}; earnings dates from the saved Nasdaq calendar. Coins and futures: ${HOST} v8 chart, range 10y, daily, cached under data/cache/breakout/.`,
    requests: fetched.requests,
    refusal: fetched.refused,
    unknown: fetched.unknown,
    costs: COST,
    classes,
    passed,
    flaws: [
      "Stocks are today's listings only: companies that failed or were bought out in the five years are missing, so every rule and the base under-count the worst outcomes.",
      "Five years of stocks is one market cycle at most.",
      "Closes are split-adjusted, not dividend-adjusted.",
      "Futures are Yahoo's continuous front-month series, which jump when the contract rolls; a roll can look like a breakout.",
      "Coin and futures volume is not used.",
      "A sharp rise for stocks is a close 50% above within 60 sessions; for coins and futures, two of the asset's own typical 60-bar moves.",
    ],
  };
  const header =
    `// Generated by scripts/backtest-breakout.mjs. Do not edit by hand.\n` +
    `// The history test registered as research/register.json entry ${REGISTER_ID}.\n` +
    `// Conditions seen before past sharp rises, with how often a sharp rise did and did not follow. Not predictions; no list here is a list to buy.\n` +
    `import type { BreakoutResults } from "./breakout-results-types.ts";\n\n`;
  writeFileSync(OUT, `${header}export const breakoutResults: BreakoutResults = ${JSON.stringify(results, null, 1)};\n`);
  log(`wrote ${OUT}; passed: ${passed.map((p) => `${p.kind}:${p.id}`).join(", ") || "none"}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
export { rowsOf, finishRows, halvesOf, cellsFor, scoreClass, fifths, swingAt };
