// models5 stage B (2026-12-13): 2026-12-13-m5-commodity-hp-history. The walk-forward logistic of
// 2026-12-07-explosive-direction-logit-history for commodity futures, with producers' hedging pressure (CFTC) as f8.
// The event, reading, cell and judging code below is copied unchanged from scripts/backtest-explosive-direction.mjs.
// OFFLINE: PULSE_CACHE=/path/to/data/cache nice -n 15 node --experimental-strip-types scripts/backtest-models5-commodity.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { breakoutForwardList } from "../src/lib/breakout-forward-list.ts";
import { assetGroup } from "../src/lib/explosive-v3.ts";
import { nwT, mulberry32 } from "../src/lib/coin-flow-forward.ts";
import { bhAdjust } from "../src/lib/explosive-rules.ts";
import * as D from "../src/lib/explosive-direction.ts";
import { COMMODITIES } from "../src/lib/outside/commodities.ts";

const ID = "2026-12-13-m5-commodity-hp-history";
const R = D.DIR_RULE;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.PULSE_CACHE ?? at("../data/cache")).replace(/\/?$/, "/");
const WORK = `${CACHE}models5/`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function guard(id) {
  const e = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(WORK, { recursive: true });
  const f = `${WORK}register-hash-${id}.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
  return hash;
}

// ------------------------------------------------------------------ copied inputs

function loadVix() {
  const lines = readFileSync(`${CACHE}xasset-cboe-VIX.csv`, "utf8").trim().split(/\r?\n/);
  const head = lines[0].split(",");
  const ci = head.indexOf("CLOSE");
  const rows = [];
  for (const l of lines.slice(1)) {
    const p = l.split(",");
    const [mm, dd, yy] = p[0].split("/");
    const day = `${yy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
    const v = Number(p[ci]);
    if (day <= R.cutoff && fin(v)) rows.push([day, v]);
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const days = rows.map((r) => r[0]);
  const vals = rows.map((r) => r[1]);
  const pct = vals.map((_, k) => D.vixPctAt(vals, k));
  /** The percentile of the latest VIX date on or before `day`. */
  return (day) => {
    let lo = 0;
    let hi = days.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (days[mid] <= day) {
        best = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return best < 0 ? null : pct[best];
  };
}

function loadMarkets() {
  const out = [];
  for (const [id, yahoo, name, kind] of breakoutForwardList.markets) {
    if (kind === "equity") continue;
    const cls = assetGroup(id, kind);
    if (!cls) continue;
    const f = `${CACHE}breakout/yahoo-${yahoo.replace(/=/g, "_")}.json`;
    if (!existsSync(f)) continue;
    const json = JSON.parse(readFileSync(f, "utf8"));
    const bars = parseYahooBars(json, kind, R.cutoff);
    if (!bars || bars.close.length < R.minBars) continue;
    let v = null;
    if (kind === "crypto") {
      const eq = parseYahooBars(json, "equity", R.cutoff);
      if (eq) {
        const m = new Map(eq.days.map((d, k) => [d, eq.volume[k]]));
        v = Float64Array.from(bars.days, (d) => m.get(d) ?? NaN);
      }
    }
    const b = { c: Float64Array.from(bars.close), h: Float64Array.from(bars.high), l: Float64Array.from(bars.low), o: Float64Array.from(bars.open), v };
    out.push({ id, name, cls, days: bars.days, b });
  }
  return out;
}

function buildEvents(markets, vixPctOn) {
  const events = [];
  for (const m of markets) {
    const c = m.b.c;
    let n = 0;
    for (let i = 1; i < c.length; i++) {
      const s = D.eventAt(m.cls, c, m.b.v, m.days, i);
      if (!s) continue;
      const x = D.inputsAt(m.cls, m.b, m.days, i, vixPctOn(m.days[i]));
      const votes = D.votesOf(x);
      const t = D.tallyOf(votes);
      const ret = {};
      const exit = {};
      for (const h of R.horizons) {
        if (i + h < c.length) {
          ret[h] = c[i + h] / c[i] - 1;
          exit[h] = m.days[i + h];
        }
      }
      events.push({ id: m.id, cls: m.cls, day: m.days[i], month: m.days[i].slice(0, 7), s, votes, tally: t, feats: D.featuresOf(x), ret, exit, cost: m.cls === "coin" ? R.costCoin : R.costFutures });
      n++;
    }
    m.events = n;
  }
  return events;
}

// ------------------------------------------------------------------ copied cell statistics

const sideStats = (rows, callOf) => {
  if (!rows.length) return { hit: null, mean: null };
  let hits = 0;
  let sum = 0;
  for (const r of rows) {
    const c = callOf(r);
    const x = c * r.R;
    if (x > 0) hits++;
    sum += x - r.cost;
  }
  return { hit: r4(hits / rows.length), mean: r6(sum / rows.length) };
};

function monthly(rows, calls) {
  const by = new Map();
  rows.forEach((r, k) => {
    const cur = by.get(r.month) ?? { s: 0, n: 0 };
    cur.s += calls[k] * r.R - r.cost;
    cur.n++;
    by.set(r.month, cur);
  });
  return [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([month, v]) => ({ month, m: v.s / v.n }));
}

/** One (class, horizon) cell: `rows` are the events with a call ({month, call, s, R, cost, p?, y?, base?}). */
function cell(cls, h, eventsN, rows, judged) {
  const called = rows.length;
  const months = monthly(rows, rows.map((r) => r.call));
  const series = months.map((x) => x.m);
  const mm = mean(series);
  const t = series.length >= 3 ? nwT(series, R.nwLags) : null;
  const half = Math.ceil(series.length / 2);
  const halves = [r6(mean(series.slice(0, half))), r6(mean(series.slice(half)))];
  const model = sideStats(rows, (r) => r.call);
  const sameWay = sideStats(rows, (r) => r.s);
  const oppositeWay = sideStats(rows, (r) => -r.s);
  const coinFlip = { hit: rows.length ? 0.5 : null, mean: r6(mean(rows.map((r) => -r.cost))) };
  // Added after the one scoring run, reported only (not in the pass rule): 'always up' on the same events, because the
  // one cell that passed calls Up most of the time in years when commodities rose.
  const alwaysUp = sideStats(rows, () => 1);
  let placeboP = null;
  if (judged && called) {
    // Shuffle the calls among the called events of the same month (class is fixed within a cell).
    const byMonth = new Map();
    rows.forEach((r, k) => byMonth.set(r.month, [...(byMonth.get(r.month) ?? []), k]));
    const rng = mulberry32(R.placeboSeed);
    let atLeast = 0;
    const calls = rows.map((r) => r.call);
    for (let d = 0; d < R.placeboDraws; d++) {
      const sh = calls.slice();
      for (const ks of byMonth.values()) {
        for (let a = ks.length - 1; a > 0; a--) {
          const b = Math.floor(rng() * (a + 1));
          const tmp = sh[ks[a]];
          sh[ks[a]] = sh[ks[b]];
          sh[ks[b]] = tmp;
        }
      }
      const ms = mean(monthly(rows, sh).map((x) => x.m));
      if (ms != null && mm != null && ms >= mm) atLeast++;
    }
    placeboP = (1 + atLeast) / (R.placeboDraws + 1);
  }
  let brier = null;
  if (rows.length && rows[0].p != null) {
    const bm = mean(rows.map((r) => (r.p - r.y) ** 2));
    const bb = mean(rows.map((r) => (r.base - r.y) ** 2));
    brier = { model: r6(bm), base: r6(bb) };
  } else if (rows.length && rows[0].pRight != null) {
    brier = { model: r6(mean(rows.map((r) => (r.pRight - (r.call * r.R > 0 ? 1 : 0)) ** 2))), base: null, coinFlip: 0.25 };
  }
  return {
    cls, h, events: eventsN, called, months: series.length,
    upShare: called ? r4(rows.filter((r) => r.call > 0).length / called) : null,
    model, sameWay, oppositeWay, coinFlip, alwaysUp,
    monthlyMean: r6(mm), nwT: r3(t), halves,
    placeboP: r6(placeboP), bhP: null, brier,
    verdict: "DID NOT PASS", failed: null,
  };
}

function judgeCell(c, needBrier) {
  const fails = [];
  if (c.called < R.minCalled || c.months < R.minMonths) return { verdict: "TOO FEW", failed: `${c.called} called events over ${c.months} months (needs ${R.minCalled} over ${R.minMonths})` };
  if (!((c.monthlyMean ?? 0) > 0 && (c.nwT ?? 0) >= R.tMin)) fails.push(`monthly mean ${c.monthlyMean} with NW t ${c.nwT} (needs above 0 and t ${R.tMin})`);
  if (!(c.halves.every((x) => (x ?? 0) > 0))) fails.push(`halves ${c.halves.join(" / ")} (both must be above 0)`);
  const h = c.model.hit ?? 0;
  const m = c.model.mean ?? -1;
  if (!(h > 0.5 && h > (c.sameWay.hit ?? 1) && h > (c.oppositeWay.hit ?? 1))) fails.push(`hit ${c.model.hit} vs coin flip 0.5, same way ${c.sameWay.hit}, opposite ${c.oppositeWay.hit}`);
  if (!(m > (c.sameWay.mean ?? Infinity) && m > (c.oppositeWay.mean ?? Infinity) && m > (c.coinFlip.mean ?? Infinity))) fails.push(`mean after cost ${c.model.mean} vs same way ${c.sameWay.mean}, opposite ${c.oppositeWay.mean}, coin flip ${c.coinFlip.mean}`);
  if (!(c.placeboP != null && c.placeboP <= R.placeboP)) fails.push(`placebo p ${c.placeboP} (needs at most ${R.placeboP})`);
  if (!(c.bhP != null && c.bhP <= R.bhQ)) fails.push(`placebo p after Benjamini-Hochberg ${c.bhP} (needs at most ${R.bhQ})`);
  if (needBrier && !(c.brier && c.brier.model != null && c.brier.base != null && c.brier.model < c.brier.base)) fails.push(`Brier ${c.brier?.model} vs base rate ${c.brier?.base}`);
  return fails.length ? { verdict: "DID NOT PASS", failed: fails[0] } : { verdict: "PASSED", failed: null };
}

function finish(cells, needBrier) {
  const bh = bhAdjust(cells.map((c) => c.placeboP));
  cells.forEach((c, k) => {
    c.bhP = r6(bh[k]);
    Object.assign(c, judgeCell(c, needBrier));
  });
  return cells;
}

function monthStarts(from, to) {
  const out = [];
  let [y, m] = from.split("-").map(Number);
  for (;;) {
    const s = `${y}-${String(m).padStart(2, "0")}-01`;
    if (s > to) break;
    out.push(s);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}


// ------------------------------------------------------------------ hedging pressure (the one new input)
/** code -> sorted [[report day, hp]], hp = -(producer/merchant long - short) / open interest. */
function hedgingPressure() {
  const cot = JSON.parse(readFileSync(`${CACHE}models4/cftc-disagg.json`, "utf8"));
  const by = {};
  for (const r of cot) {
    const code = String(r.cftc_contract_market_code ?? "").trim();
    const net = Number(r.prod_merc_positions_long) - Number(r.prod_merc_positions_short);
    const oi = Number(r.open_interest_all);
    if (!code || !(oi > 0) || !Number.isFinite(net)) continue;
    (by[code] ??= []).push([String(r.report_date_as_yyyy_mm_dd).slice(0, 10), -net / oi]);
  }
  for (const k of Object.keys(by)) by[k].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return by;
}
/** The percentile of the latest report released by `day` (report date + 3 days <= day) among the previous 156 reports including it (at least 52). */
function hpPercentile(series, day) {
  if (!series) return null;
  const lim = new Date(Date.parse(`${day}T00:00:00Z`) - 3 * 86400000).toISOString().slice(0, 10);
  let lo = 0, hi = series.length - 1, best = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (series[m][0] <= lim) { best = m; lo = m + 1; } else hi = m - 1; }
  if (best < 0) return null;
  const w = series.slice(Math.max(0, best - 155), best + 1).map((r) => r[1]);
  if (w.length < 52) return null;
  return w.filter((x) => x <= series[best][1]).length / w.length;
}

function walk(events, withF8) {
  const judge = [];
  const finalFits = [];
  const first = events.reduce((a, e) => (e.day < a ? e.day : a), "9999").slice(0, 7);
  const starts = monthStarts(`${first}-01`, R.cutoff);
  const feats = (e) => (withF8 ? [...e.feats, e.f8] : e.feats);
  for (const h of R.horizons) {
    const rows = [];
    let n = 0;
    for (const start of starts) {
      if (start < R.judgeFrom) continue;
      const month = start.slice(0, 7);
      const calls = events.filter((e) => e.month === month && e.ret[h] != null);
      if (!calls.length) continue;
      n += calls.length;
      const train = events.filter((e) => e.exit[h] != null && e.exit[h] < start);
      if (train.length < R.minTrain) continue;
      const fit = D.fitLogit(train.map(feats), train.map((e) => (e.s * e.ret[h] > 0 ? 1 : 0)));
      for (const e of calls) {
        const p = D.predictLogit(fit, feats(e));
        if (p === 0.5) continue;
        rows.push({ month: e.month, call: p > 0.5 ? e.s : -e.s, s: e.s, R: e.ret[h], cost: e.cost, p, y: e.s * e.ret[h] > 0 ? 1 : 0, base: fit.base });
      }
    }
    judge.push(cell("commodity", h, n, rows, true));
    const all = events.filter((e) => e.ret[h] != null);
    const fit = all.length >= R.minTrain ? D.fitLogit(all.map(feats), all.map((e) => (e.s * e.ret[h] > 0 ? 1 : 0))) : null;
    finalFits.push({ h, fit: fit ? { beta: fit.beta.map(r6), sd: fit.sd.map(r6), n: fit.n } : null });
  }
  finish(judge, true);
  return { judge, finalFits };
}

function main() {
  const hash = guard(ID);
  const vixPctOn = loadVix();
  const markets = loadMarkets().filter((m) => m.cls === "commodity");
  const events = buildEvents(markets, vixPctOn);
  const hp = hedgingPressure();
  const codeOf = new Map(COMMODITIES.filter((c) => c.cftc).map((c) => [c.yahoo, c.cftc]));
  const yahooOf = new Map(breakoutForwardList.markets.map(([id, y]) => [id, y]));
  let missing = 0;
  for (const e of events) {
    const code = codeOf.get(yahooOf.get(e.id) ?? e.id);
    const p = code ? hpPercentile(hp[code], e.day) : null;
    e.f8 = p == null ? null : e.s * (p - 0.5);
    if (p == null) missing++;
  }
  log(`commodity markets ${markets.length}, events ${events.length}, f8 missing ${missing}`);
  const withHp = walk(events, true);
  const without = walk(events, false);
  const c10 = withHp.judge.find((c) => c.h === 10);
  const out = {
    registerId: ID, entrySha256: hash, generatedAt: new Date().toISOString(),
    markets: markets.map((m) => ({ id: m.id, code: codeOf.get(yahooOf.get(m.id) ?? m.id) ?? null, events: m.events })),
    events: events.length, f8Missing: missing,
    judge: withHp.judge, finalFits: withHp.finalFits,
    withoutF8: without.judge.map((c) => ({ h: c.h, called: c.called, hit: c.model.hit, monthlyMean: c.monthlyMean, nwT: c.nwT, placeboP: c.placeboP, verdict: c.verdict })),
    primaryP: c10?.placeboP ?? 1,
    verdict: withHp.judge.some((c) => c.verdict === "PASSED") ? "passed in part" : "did not pass",
    caveat: "The JUDGE months from 2024-07-01 were scored once already by 2026-12-07-explosive-direction-logit-history; this is a second look at them.",
  };
  for (const c of withHp.judge) log("with f8", c.h, c.called, c.model.hit, c.monthlyMean, c.nwT, c.placeboP, c.bhP, c.verdict, c.failed ?? "");
  for (const c of out.withoutF8) log("without", JSON.stringify(c));
  writeFileSync(`${WORK}b-commodity.json`, JSON.stringify(out));
  log("wrote b-commodity.json; re-run scripts/backtest-models5-b.mjs with no arm to fold it into the results file");
}
main();
