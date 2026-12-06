// The four history tests of the owner's "Explosive Moves" program, registered 2026-12-06 in research/register.json:
//   2026-12-06-explosive-h1-days-to-cover, -h5-gap-rvol-daily, -h6-max-effect, -h8-crypto-flush-history.
// Writes src/lib/explosive-results.ts. Reads only caches (scripts/explosive-fetch.mjs reads FINRA, Kraken and Deribit
// first; the stock bars are the cheap-stock study's cache). Every definition is in the register entries and in
// src/lib/explosive-rules.ts (imported, never copied).
//
//   node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-explosive.mjs
//
// Choices the entries left to the script, fixed here before any outcome was computed:
// - The master session list is SPY's bars in data/cache/exploder/yahoo-SPY.json cut at 2026-12-01 (the same as the
//   breakout test); a stock's formation session must be one of its own bars.
// - "Top tenth" = the first floor(n/10) after sorting by the feature (descending) then symbol.
// - H1 base, recall and the SQUEEZE base use every eligible stock-date on the formation dates; SQUEEZE needs the
//   stock's FINRA rows on both sides of the run, else that stock-date has no SQUEEZE reading and is left out of the
//   SQUEEZE counts only.
// - H8: a day's open interest is the Kraken candle's close; a day needs at least 150 hourly funding values in its 168
//   hours; the price at the end of day d is Deribit's index price on the first hourly row at or after 00:00 UTC of
//   d+1 (within 2 hours), else none.
// - The entries' SHA-256 is written to data/cache/explosive/register-hash.json at the first scoring run; a later run
//   with different entries refuses to score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import * as E from "../src/lib/explosive-rules.ts";
import { nextSession } from "../src/lib/nyse-calendar.ts";

export const IDS = {
  h1: "2026-12-06-explosive-h1-days-to-cover",
  h5: "2026-12-06-explosive-h5-gap-rvol-daily",
  h6: "2026-12-06-explosive-h6-max-effect",
  h8: "2026-12-06-explosive-h8-crypto-flush-history",
};
export const CUTOFF = "2026-12-01";
const PUBLISH_LAG = 8;
const GAP = 0.04;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const XDIR = `${CACHE}explosive/`;
const OUT = at("../src/lib/explosive-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const pct = (x, d = 1) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);

// ------------------------------------------------------------------ register guard

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const entries = Object.values(IDS).map((id) => reg.find((e) => e.id === id));
  if (entries.some((e) => !e)) throw new Error("a register entry is missing");
  const hashes = Object.fromEntries(entries.map((e) => [e.id, createHash("sha256").update(JSON.stringify(e)).digest("hex")]));
  mkdirSync(XDIR, { recursive: true });
  const f = `${XDIR}register-hash.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    for (const [id, h] of Object.entries(hashes)) if (stored.hashes[id] !== h) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), hashes }));
  return hashes;
}

// ------------------------------------------------------------------ stock loading

function rolling(close, volume) {
  const n = close.length;
  const dv20 = new Array(n).fill(NaN);
  const sig20 = new Array(n).fill(NaN);
  const r = E.dailyReturns(close);
  let s = 0;
  for (let i = 0; i < n; i++) {
    s += close[i] * volume[i];
    if (i >= 20) s -= close[i - 20] * volume[i - 20];
    if (i >= 19) dv20[i] = s / 20;
    if (i >= 20) {
      const ms = E.meanSd(r, i - 19, i, 20);
      sig20[i] = ms ? ms.sd : NaN;
    }
  }
  return { r, dv20, sig20 };
}

function loadStocks() {
  const files = readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    let json;
    try {
      json = JSON.parse(readFileSync(CACHE + f, "utf8"));
    } catch {
      continue;
    }
    const b = parseYahooBars(json, "equity", CUTOFF);
    if (!b || b.close.length < 80) continue;
    const sym = f.slice("cheap-stocks-yahoo-".length, -5).toUpperCase();
    const { r, dv20, sig20 } = rolling(b.close, b.volume);
    const ex = E.explode1d(b.close);
    const run = E.explodeRunStarts(b.close);
    const cumEx = new Int32Array(b.close.length + 1);
    const cumRun = new Int32Array(b.close.length + 1);
    for (let i = 0; i < b.close.length; i++) {
      cumEx[i + 1] = cumEx[i] + (ex[i] === true ? 1 : 0);
      cumRun[i + 1] = cumRun[i] + (run[i] ? 1 : 0);
    }
    const idx = new Map(b.days.map((d, i) => [d, i]));
    out.push({ sym, b, r, dv20, sig20, ex, cumEx, cumRun, idx });
  }
  return { listed: files.length, stocks: out };
}

const eligible = (s, i) => i >= 61 && s.b.close[i] >= 1 && s.dv20[i] >= 1e6;
const exWithin = (s, i, h) => s.cumEx[Math.min(s.b.close.length, i + h + 1)] - s.cumEx[i + 1] > 0;
const runWithin = (s, i, h) => s.cumRun[Math.min(s.b.close.length, i + h + 1)] - s.cumRun[i + 1] > 0;
const retH = (s, i, h) => s.b.close[i + h] / s.b.close[i] - 1;
const costAt = (s, i) => {
  const tier = E.tierOf(s.dv20[i]);
  return { tier, cost: tier ? E.roundTrip(tier, s.sig20[i], s.dv20[i]) : null };
};

/** Per formation date: the equal-weighted mean h-session return and explode base counts over eligible stocks. */
function universeAt(stocks, day, h) {
  let n = 0;
  let sum = 0;
  let ex = 0;
  let run = 0;
  for (const s of stocks) {
    const i = s.idx.get(day);
    if (i == null || !eligible(s, i) || i + h >= s.b.close.length) continue;
    n++;
    sum += retH(s, i, h);
    if (exWithin(s, i, h)) ex++;
    if (runWithin(s, i, h)) run++;
  }
  return { n, mean: n ? sum / n : null, ex, run };
}

// ------------------------------------------------------------------ shared scoring

const monthOf = (d) => d.slice(0, 7);

/** Monthly means of `val(o)` over observations (months in order). */
function monthly(obs, val) {
  const m = new Map();
  for (const o of obs) {
    const v = val(o);
    if (v == null || !Number.isFinite(v)) continue;
    const k = monthOf(o.day);
    const c = m.get(k) ?? { s: 0, n: 0 };
    c.s += v;
    c.n++;
    m.set(k, c);
  }
  return [...m.keys()].sort().map((k) => ({ month: k, v: m.get(k).s / m.get(k).n }));
}

function splitMonths(obs) {
  const months = [...new Set(obs.map((o) => monthOf(o.day)))].sort();
  const h1 = Math.floor(months.length / 2);
  const early = new Set(months.slice(0, h1));
  const lateStart = months[h1] ? `${months[h1]}-01` : "9999";
  return {
    early: obs.filter((o) => early.has(monthOf(o.day)) && o.exit < lateStart),
    late: obs.filter((o) => !early.has(monthOf(o.day))),
  };
}

function half(obs, val) {
  const ms = monthly(obs, val).map((x) => x.v);
  const t = E.tOfMean(ms);
  const days = obs.map((o) => o.day).sort();
  return { from: days[0] ?? null, to: days[days.length - 1] ?? null, months: ms.length, n: obs.length, effect: r6(t.mean), t: r3(t.t) };
}

/** One table row from observations. `net(o)` is the implied trade after costs. */
function row(label, obs, hit, base, net, totalHits) {
  const ms = monthly(obs, (o) => o.excess);
  const t = E.tOfMean(ms.map((x) => x.v));
  const nets = obs.map(net).filter((x) => x != null && Number.isFinite(x));
  const netMonthly = monthly(obs, net).map((x) => x.v);
  const hits = obs.filter(hit).length;
  return {
    label,
    n: obs.length,
    anecdotal: obs.length < E.ANECDOTAL_N,
    hitRate: r6(obs.length ? hits / obs.length : null),
    baseRate: r6(base),
    lift: r3(obs.length && base ? hits / obs.length / base : null),
    recall: r6(totalHits ? hits / totalHits : null),
    meanExcess: r6(t.mean),
    t: r3(t.t),
    meanAfterCost: r6(E.mean(nets)),
    medianAfterCost: r6(E.median(nets)),
    worstDrawdown: r6(netMonthly.length ? E.worstDrawdown(netMonthly) : null),
  };
}

// ------------------------------------------------------------------ H1

function finraReports() {
  const dir = `${XDIR}finra/`;
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(dir + f, "utf8")));
}

function addSessions(day, n) {
  let d = day;
  for (let k = 0; k < n; k++) d = nextSession(d);
  return d;
}

function scoreH1(stocks, reports) {
  const H = 10;
  const obs = [];
  const baseByDay = new Map();
  let squeezeBase = { n: 0, hits: 0 };
  const settle = reports.map((r) => r.date);
  // SQUEEZE per stock: run starts with a reading.
  const squeezeStarts = new Map();
  for (const s of stocks) {
    const runs = E.explodeRuns(s.ex);
    const set = new Map();
    for (const run of runs) {
      const startDay = s.b.days[run.start];
      const endDay = s.b.days[run.end];
      let before = null;
      let after = null;
      for (let k = settle.length - 1; k >= 0; k--) if (settle[k] < startDay && reports[k].rows[s.sym]) {
        before = reports[k].rows[s.sym][0];
        break;
      }
      for (let k = 0; k < settle.length; k++) if (settle[k] > endDay && reports[k].rows[s.sym]) {
        after = reports[k].rows[s.sym][0];
        break;
      }
      set.set(run.start, before == null || after == null ? null : after < before);
    }
    squeezeStarts.set(s.sym, set);
  }
  const squeezeWithin = (s, i, h) => {
    // true: a run starting in the window was a SQUEEZE; null: a run started but FINRA could not tell; false: otherwise.
    const set = squeezeStarts.get(s.sym);
    let unknown = false;
    for (let j = i + 1; j <= i + h; j++) {
      if (!set.has(j)) continue;
      const v = set.get(j);
      if (v === true) return true;
      if (v == null) unknown = true;
    }
    return unknown ? null : false;
  };
  let formations = 0;
  for (const rep of reports) {
    const t = addSessions(rep.date, PUBLISH_LAG);
    if (t > CUTOFF) continue;
    const ranked = [];
    for (const s of stocks) {
      const i = s.idx.get(t);
      if (i == null || !eligible(s, i) || i + 21 >= s.b.close.length) continue;
      const row = rep.rows[s.sym];
      const dtc = row ? row[3] : null;
      if (dtc == null || !(dtc >= 0) || dtc >= 999.99) continue;
      ranked.push({ s, i, dtc });
    }
    if (ranked.length < 100) continue;
    formations++;
    const u10 = universeAt(stocks, t, H);
    const u21 = universeAt(stocks, t, 21);
    baseByDay.set(t, u10);
    ranked.sort((a, b) => b.dtc - a.dtc || (a.s.sym < b.s.sym ? -1 : 1));
    const top = Math.floor(ranked.length / 10);
    ranked.forEach((x, k) => {
      const { s, i, dtc } = x;
      const { tier, cost } = costAt(s, i);
      const sq = squeezeWithin(s, i, H);
      if (sq != null) {
        squeezeBase.n++;
        if (sq) squeezeBase.hits++;
      }
      obs.push({
        sym: s.sym, day: t, exit: s.b.days[i + H], top: k < top, dtc, tier, cost,
        excess: retH(s, i, H) - u10.mean, excess21: retH(s, i, 21) - u21.mean,
        ex: exWithin(s, i, H), squeeze: sq,
      });
    });
  }
  const flagged = obs.filter((o) => o.top);
  const rest = obs.filter((o) => !o.top);
  const days = [...baseByDay.keys()];
  const baseN = days.reduce((a, d) => a + baseByDay.get(d).n, 0);
  const baseEx = days.reduce((a, d) => a + baseByDay.get(d).ex, 0);
  const base = baseN ? baseEx / baseN : null;
  const shortNet = (o) => (o.cost == null ? null : -o.excess - o.cost);
  const primaryMonths = monthly(flagged, (o) => o.excess).map((x) => x.v);
  const pt = E.tOfMean(primaryMonths);
  const { early, late } = splitMonths(flagged);
  const sqFlag = flagged.filter((o) => o.squeeze != null);
  const dtc10 = obs.filter((o) => o.dtc >= 10);
  const table = [
    row("Top tenth by days to cover, next 10 sessions (EXPLODE_1D)", flagged, (o) => o.ex, base, shortNet, baseEx),
    { ...row("Top tenth, SQUEEZE within 10 sessions", sqFlag, (o) => o.squeeze === true, squeezeBase.n ? squeezeBase.hits / squeezeBase.n : null, shortNet, squeezeBase.hits) },
    row("Top tenth, 21-session return (secondary; hit rate is still the 10-session EXPLODE_1D)", flagged.map((o) => ({ ...o, excess: o.excess21 })), (o) => o.ex, base, (o) => (o.cost == null ? null : -o.excess21 - o.cost), baseEx),
    row("Days to cover 10 or more (secondary)", dtc10, (o) => o.ex, base, shortNet, baseEx),
    row("The other nine tenths", rest, (o) => o.ex, base, shortNet, baseEx),
  ];
  const tiers = [1, 2, 3].map((tr) => row(`Tier ${tr} (${E.TIER_WORDS[tr]})`, flagged.filter((o) => o.tier === tr), (o) => o.ex, base, shortNet, baseEx));
  const meanNet = table[0].meanAfterCost;
  return {
    n: flagged.length,
    distinct: new Set(flagged.map((o) => o.sym)).size,
    effect: pt.mean, t: pt.t, months: primaryMonths.length,
    early: half(early, (o) => o.excess), late: half(late, (o) => o.excess),
    table, tiers,
    facts: [
      { label: "FINRA reports used", value: `${formations} of ${reports.length} read (${reports[0]?.date ?? "–"} to ${reports[reports.length - 1]?.date ?? "–"})` },
      { label: "Ranked stock-dates", value: obs.length.toLocaleString() },
      { label: "Distinct stocks flagged", value: new Set(flagged.map((o) => o.sym)).size.toLocaleString() },
      { label: "Break-even annual borrow for the short (10 sessions held)", value: meanNet != null && meanNet > 0 ? pct(meanNet * (252 / H)) : "none: the short loses before borrow" },
      { label: "SQUEEZE readings (top tenth / all)", value: `${sqFlag.length.toLocaleString()} / ${squeezeBase.n.toLocaleString()}` },
    ],
  };
}

// ------------------------------------------------------------------ H6

function scoreH6(stocks, master) {
  const H = 21;
  const obs = [];
  const baseDays = [];
  const monthEnds = master.filter((d, k) => k + 1 < master.length && master[k + 1].slice(0, 7) !== d.slice(0, 7));
  for (const t of monthEnds) {
    const ranked = [];
    for (const s of stocks) {
      const i = s.idx.get(t);
      if (i == null || !eligible(s, i) || i + H >= s.b.close.length) continue;
      let mx = -Infinity;
      for (let k = i - 20; k <= i; k++) if (Number.isFinite(s.r[k])) mx = Math.max(mx, s.r[k]);
      if (!Number.isFinite(mx)) continue;
      ranked.push({ s, i, mx });
    }
    if (ranked.length < 100) continue;
    const u = universeAt(stocks, t, H);
    baseDays.push(u);
    ranked.sort((a, b) => b.mx - a.mx || (a.s.sym < b.s.sym ? -1 : 1));
    const top = Math.floor(ranked.length / 10);
    ranked.forEach(({ s, i, mx }, k) => {
      const { tier, cost } = costAt(s, i);
      obs.push({ sym: s.sym, day: t, exit: s.b.days[i + H], top: k < top, mx, tier, cost, excess: retH(s, i, H) - u.mean, ex: exWithin(s, i, H), run: runWithin(s, i, H) });
    });
  }
  const flagged = obs.filter((o) => o.top);
  const rest = obs.filter((o) => !o.top);
  const baseN = baseDays.reduce((a, u) => a + u.n, 0);
  const baseEx = baseDays.reduce((a, u) => a + u.ex, 0);
  const baseRun = baseDays.reduce((a, u) => a + u.run, 0);
  const shortNet = (o) => (o.cost == null ? null : -o.excess - o.cost);
  const pm = monthly(flagged, (o) => o.excess).map((x) => x.v);
  const pt = E.tOfMean(pm);
  const { early, late } = splitMonths(flagged);
  const table = [
    row("Top tenth by biggest one-day rise (21 sessions), EXPLODE_1D next 21", flagged, (o) => o.ex, baseN ? baseEx / baseN : null, shortNet, baseEx),
    row("Top tenth, EXPLODE_RUN next 21", flagged, (o) => o.run, baseN ? baseRun / baseN : null, shortNet, baseRun),
    row("The other nine tenths", rest, (o) => o.ex, baseN ? baseEx / baseN : null, shortNet, baseEx),
  ];
  const tiers = [1, 2, 3].map((tr) => row(`Tier ${tr} (${E.TIER_WORDS[tr]})`, flagged.filter((o) => o.tier === tr), (o) => o.ex, baseN ? baseEx / baseN : null, shortNet, baseEx));
  const meanNet = table[0].meanAfterCost;
  return {
    n: flagged.length, effect: pt.mean, t: pt.t, months: pm.length,
    early: half(early, (o) => o.excess), late: half(late, (o) => o.excess),
    table, tiers,
    facts: [
      { label: "Month-ends used", value: `${baseDays.length} (${monthEnds[0] ?? "–"} onward)` },
      { label: "Distinct stocks flagged", value: new Set(flagged.map((o) => o.sym)).size.toLocaleString() },
      { label: "Break-even annual borrow for the short (21 sessions held)", value: meanNet != null && meanNet > 0 ? pct(meanNet * (252 / H)) : "none: the short loses before borrow" },
    ],
  };
}

// ------------------------------------------------------------------ H5 (daily proxy)

function scoreH5(stocks) {
  const H = 5;
  const obs = [];
  const uni = new Map();
  for (const s of stocks) {
    const { open, close, volume, days } = s.b;
    for (let i = 62; i + H < close.length; i++) {
      if (!eligible(s, i - 1)) continue;
      const gap = open[i] / close[i - 1] - 1;
      if (!(gap >= GAP)) continue;
      let v = 0;
      for (let k = i - 20; k < i; k++) v += volume[k];
      v /= 20;
      if (!(v > 0)) continue;
      const rvol = volume[i] / v;
      // Cost at the entry close; a stock whose 20-session dollar volume fell under $1M that day is costed as of t-1.
      const c0 = costAt(s, i);
      const { tier, cost } = c0.tier ? c0 : costAt(s, i - 1);
      obs.push({ sym: s.sym, day: days[i], exit: days[i + H], i, s, rvol, tier, cost, oc: close[i] / open[i] - 1, ex: exWithin(s, i, H) });
      if (!uni.has(days[i])) uni.set(days[i], null);
    }
  }
  log(`H5: ${obs.length} gap-ups on ${uni.size} sessions; computing same-day averages`);
  for (const d of uni.keys()) uni.set(d, universeAt(stocks, d, H));
  for (const o of obs) {
    const u = uni.get(o.day);
    o.excess = u.mean == null ? null : retH(o.s, o.i, H) - u.mean;
    delete o.s;
  }
  const ok = obs.filter((o) => o.excess != null);
  const hi = ok.filter((o) => o.rvol >= 3);
  const mid = ok.filter((o) => o.rvol >= 1.5 && o.rvol < 3);
  const lo = ok.filter((o) => o.rvol < 1.5);
  const us = [...uni.values()];
  const baseN = us.reduce((a, u) => a + u.n, 0);
  const baseEx = us.reduce((a, u) => a + u.ex, 0);
  const base = baseN ? baseEx / baseN : null;
  const longNet = (o) => (o.cost == null ? null : o.excess - o.cost);
  const shortNet = (o) => (o.cost == null ? null : -o.excess - o.cost);
  const diffMonthly = (h, l) => {
    const a = new Map(monthly(h, (o) => o.excess).map((x) => [x.month, x.v]));
    return monthly(l, (o) => o.excess).filter((x) => a.has(x.month)).map((x) => a.get(x.month) - x.v);
  };
  const pt = E.tOfMean(diffMonthly(hi, lo));
  const sh = splitMonths(ok);
  const halfDiff = (part) => {
    const d = diffMonthly(part.filter((o) => o.rvol >= 3), part.filter((o) => o.rvol < 1.5));
    const t = E.tOfMean(d);
    const days = part.map((o) => o.day).sort();
    return { from: days[0] ?? null, to: days[days.length - 1] ?? null, months: d.length, n: Math.min(part.filter((o) => o.rvol >= 3).length, part.filter((o) => o.rvol < 1.5).length), effect: r6(t.mean), t: r3(t.t) };
  };
  const table = [
    row("Gap-up on 3x+ volume (long from the close, 5 sessions)", hi, (o) => o.ex, base, longNet, baseEx),
    row("Gap-up on 1.5x-3x volume (long, 5 sessions)", mid, (o) => o.ex, base, longNet, baseEx),
    row("Gap-up on under 1.5x volume (short, 5 sessions)", lo, (o) => o.ex, base, shortNet, baseEx),
  ];
  const tiers = [1, 2, 3].map((tr) => row(`Tier ${tr} (${E.TIER_WORDS[tr]}), 3x+ volume`, hi.filter((o) => o.tier === tr), (o) => o.ex, base, longNet, baseEx));
  const oc = (xs) => pct(E.mean(xs.map((o) => o.oc)), 2);
  return {
    n: Math.min(hi.length, lo.length), effect: pt.mean, t: pt.t, months: pt.n,
    early: halfDiff(sh.early), late: halfDiff(sh.late),
    table, tiers,
    facts: [
      { label: "Gap-ups of 4% or more", value: `${ok.length.toLocaleString()} (high ${hi.length.toLocaleString()}, middle ${mid.length.toLocaleString()}, low ${lo.length.toLocaleString()})` },
      { label: "Open-to-close on the gap day, by day volume (DESCRIPTION ONLY: uses volume the open did not know)", value: `3x+: ${oc(hi)}; 1.5x-3x: ${oc(mid)}; under 1.5x: ${oc(lo)}` },
    ],
  };
}

// ------------------------------------------------------------------ H8

function scoreH8() {
  const coins = ["BTC", "ETH"];
  const perCoin = [];
  for (const coin of coins) {
    const oiFile = `${XDIR}kraken-oi-${coin}.json`;
    const fFile = `${XDIR}deribit-funding-${coin}.json`;
    if (!existsSync(oiFile) || !existsSync(fFile)) continue;
    const oj = JSON.parse(readFileSync(oiFile, "utf8")).result;
    const oiByDay = new Map();
    oj.timestamp.forEach((ts, k) => {
      const c = Number(oj.data[k]?.[3]);
      if (Number.isFinite(c) && c > 0) oiByDay.set(new Date(ts * 1000).toISOString().slice(0, 10), c);
    });
    const hours = new Map();
    for (const rows of Object.values(JSON.parse(readFileSync(fFile, "utf8")).windows)) for (const [ts, f, px] of rows) hours.set(ts, [f, px]);
    const hourTs = [...hours.keys()].sort((a, b) => a - b);
    const first = [...oiByDay.keys()].sort()[0];
    const days = [];
    for (let t = Date.parse(`${first}T00:00:00Z`); t < Date.parse("2026-12-05T00:00:00Z"); t += 86400_000) days.push(new Date(t).toISOString().slice(0, 10));
    const oi = days.map((d) => oiByDay.get(d) ?? null);
    const flush = E.cryptoFlushStarts(oi);
    // Funding: 168-hour mean ending at the end of each day; price at the end of each day.
    let lo = 0;
    const crowded = [];
    const price = [];
    for (const d of days) {
      const end = Date.parse(`${d}T00:00:00Z`) + 86400_000;
      while (lo < hourTs.length && hourTs[lo] <= end - 168 * 3600_000) lo++;
      let n = 0;
      let s = 0;
      let k = lo;
      for (; k < hourTs.length && hourTs[k] <= end; k++) {
        const f = hours.get(hourTs[k])[0];
        if (Number.isFinite(f)) {
          n++;
          s += f;
        }
      }
      crowded.push(n >= 150 ? s / n > 0.0001 : null);
      const pk = hourTs.findIndex((x) => x >= end);
      price.push(pk >= 0 && hourTs[pk] - end <= 2 * 3600_000 ? hours.get(hourTs[pk])[1] : null);
    }
    perCoin.push({ coin, days, flush, crowded, price, flushEvents: flush.filter((x) => x === true).length });
  }
  // Base days, firings, outcomes.
  const all = [];
  const flushes = [];
  for (const c of perCoin) {
    for (let i = 0; i + 7 < c.days.length; i++) {
      if (c.flush[i] == null || c.crowded[i] == null) continue;
      let hit = false;
      for (let j = i + 1; j <= i + 7; j++) if (c.flush[j] === true) hit = true;
      const onset = c.crowded[i] === true && c.crowded[i - 1] === false;
      const ret = c.price[i] != null && c.price[i + 7] != null ? c.price[i + 7] / c.price[i] - 1 : null;
      all.push({ coin: c.coin, day: c.days[i], hit, onset, crowded: c.crowded[i] === true, ret });
    }
    const firstBase = all.find((o) => o.coin === c.coin)?.day ?? "9999";
    c.flush.forEach((v, j) => {
      if (v !== true || c.days[j] <= firstBase) return;
      let had = false;
      for (let k = j - 7; k < j; k++) if (k >= 0 && c.crowded[k] === true && c.crowded[k - 1] === false) had = true;
      flushes.push({ coin: c.coin, day: c.days[j], had });
    });
  }
  const fire = all.filter((o) => o.onset).sort((a, b) => (a.day < b.day ? -1 : 1));
  const rest = all.filter((o) => !o.onset);
  const rate = (xs) => (xs.length ? xs.filter((o) => o.hit).length / xs.length : null);
  const baseAll = rate(all);
  const p = E.fisherGreater(fire.filter((o) => o.hit).length, fire.length, rest.filter((o) => o.hit).length, rest.length);
  const split = fire.length ? fire[Math.floor(fire.length / 2)].day : "9999";
  const halfOf = (pred) => {
    const f = fire.filter(pred);
    const b = all.filter(pred);
    const days = f.map((o) => o.day);
    const pr = rate(f);
    const br = rate(b);
    return { from: days[0] ?? null, to: days[days.length - 1] ?? null, months: new Set(days.map((d) => d.slice(0, 7))).size, n: f.length, effect: pr != null && br != null ? r6(pr - br) : null, t: null };
  };
  const shortNet = (o) => (o.ret == null ? null : -o.ret - E.CRYPTO_ROUND_TRIP);
  const crow = (label, xs) => {
    const nets = xs.map(shortNet).filter((x) => x != null);
    return {
      label, n: xs.length, anecdotal: xs.length < E.ANECDOTAL_N,
      hitRate: r6(rate(xs)), baseRate: r6(baseAll), lift: r3(rate(xs) != null && baseAll ? rate(xs) / baseAll : null),
      recall: r6(flushes.length ? flushes.filter((f) => xs.some((o) => o.coin === f.coin && o.day < f.day && Date.parse(f.day) - Date.parse(o.day) <= 7 * 86400_000)).length / flushes.length : null),
      meanExcess: null, t: null, meanAfterCost: r6(E.mean(nets)), medianAfterCost: r6(E.median(nets)), worstDrawdown: r6(nets.length ? E.worstDrawdown(nets) : null),
    };
  };
  // Overlapping daily rows have no meaningful running drawdown; it is kept for the onsets only.
  const noDd = (r) => ({ ...r, worstDrawdown: null });
  const table = [crow("Crowded-long onsets (7-day funding above 0.01% per 8 h), both coins", fire), noDd(crow("Every crowded day (secondary)", all.filter((o) => o.crowded))), noDd(crow("Every other day", rest))];
  const tiers = perCoin.map((c) => crow(`${c.coin} onsets`, fire.filter((o) => o.coin === c.coin)));
  return {
    n: fire.length, effect: rate(fire) != null && baseAll != null ? rate(fire) - baseAll : null, p, months: new Set(fire.map((o) => o.day.slice(0, 7))).size,
    early: halfOf((o) => o.day < split), late: halfOf((o) => o.day >= split),
    table, tiers,
    facts: [
      ...perCoin.map((c) => ({ label: `${c.coin} days covered`, value: `${c.days[0]} to ${c.days[c.days.length - 1]} (${c.days.length} days; ${c.flushEvents} CRYPTO_FLUSH events once a year of history exists)` })),
      { label: "Flush events with an onset in the 7 days before", value: `${flushes.filter((f) => f.had).length} of ${flushes.length}` },
      { label: "Base days (both coins)", value: all.length.toLocaleString() },
    ],
  };
}

// ------------------------------------------------------------------ main

function result(id, hyp, spec, s, primaryP, adj, hashes) {
  const v = E.verdictOf({ n: s.n, effect: s.effect, direction: spec.predicted === "negative" ? -1 : 1, adjustedP: adj.bh, early: s.early.effect, late: s.late.effect });
  const why =
    v === "inconclusive"
      ? s.n < E.ANECDOTAL_N
        ? `Only ${s.n} firings: anecdotal (fewer than 30).`
        : "The data could not be read."
      : v === "holds"
        ? `In the predicted direction (${spec.predicted}), BH-adjusted p ${adj.bh?.toFixed(4)}, and the same sign in the early and the late half.`
        : `Not all of: predicted direction (${spec.predicted}) [effect ${s.effect == null ? "–" : s.effect.toFixed(4)}], BH-adjusted p below 0.05 [${adj.bh == null ? "–" : adj.bh.toFixed(4)}], same sign in both halves [early ${s.early.effect ?? "–"}, late ${s.late.effect ?? "–"}].`;
  return {
    registerId: id, hypothesis: hyp, status: "scored", generatedAt: new Date().toISOString(), entrySha256: hashes[id],
    firing: spec.firing, event: spec.event, trade: spec.trade, predicted: spec.predicted,
    primary: { label: spec.primaryLabel, effect: r6(s.effect), t: r3(s.t ?? null), p: r6(primaryP), bhP: r6(adj.bh), holmP: r6(adj.holm), n: s.n, months: s.months },
    early: s.early, late: s.late, verdict: v, verdictWhy: why, table: s.table, tiers: s.tiers, facts: s.facts, caveats: spec.caveats,
    headline: spec.headline(s, v),
  };
}

const SURV = "Today's listings only (companies that failed or were bought in the five years are missing), which flatters long figures and hurts short ones.";
const COSTS = "Costs: assumed half spreads by liquidity tier plus square-root slippage for a $10,000 order; borrow for shorts is not charged (the break-even borrow is given instead).";

async function main() {
  const hashes = guard();
  const reports = finraReports();
  log(`FINRA reports cached: ${reports.length}`);
  const { listed, stocks } = loadStocks();
  log(`stocks: ${stocks.length} of ${listed} read`);
  const spy = parseYahooBars(JSON.parse(readFileSync(`${CACHE}exploder/yahoo-SPY.json`, "utf8")), "futures", CUTOFF);
  const master = spy.days.filter((d) => d >= stocks.reduce((a, s) => (s.b.days[0] < a ? s.b.days[0] : a), "9999"));
  const h1 = scoreH1(stocks, reports);
  log(`H1 n=${h1.n}`);
  const h6 = scoreH6(stocks, master);
  log(`H6 n=${h6.n}`);
  const h5 = scoreH5(stocks);
  log(`H5 n=${h5.n}`);
  const h8 = scoreH8();
  log(`H8 n=${h8.n}`);
  const ps = [E.pTwoSided(h1.t), E.pTwoSided(h5.t), E.pTwoSided(h6.t), h8.p];
  const bh = E.bhAdjust(ps);
  const holm = E.holmAdjust(ps);
  const ids = [IDS.h1, IDS.h5, IDS.h6, IDS.h8];
  const adj = (k) => ({ bh: bh[k], holm: holm[k] });
  const signed = (x) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`);
  const H1 = result(IDS.h1, "H1: days to cover", {
    firing: "The top tenth of eligible US stocks by FINRA days to cover, from the close of the 8th session after each settlement date.",
    event: "EXPLODE_1D within 10 sessions",
    trade: "Short the top tenth for 10 sessions (borrow not charged)",
    predicted: "negative",
    primaryLabel: "Monthly mean 10-session excess return of the top tenth (before costs)",
    caveats: [SURV, COSTS, "FINRA's publication time is not in the data; an 8-session lag after settlement is used.", "Five years at most: one market cycle."],
    headline: (s, v) => `Heavily shorted stocks (top tenth by days to cover) returned ${signed(s.effect)} vs the same-day average over 10 sessions (${s.n.toLocaleString()} stock-dates, ${s.months} months); EXPLODE_1D followed ${pct(s.table[0].hitRate)} of the time (all eligible: ${pct(s.table[0].baseRate)}). Verdict: ${v}.`,
  }, h1, ps[0], adj(0), hashes);
  const H5 = result(IDS.h5, "H5: gap-ups by relative volume (daily proxy)", {
    firing: "Gap-ups of 4% or more at the open; bucketed by the day's volume over its 20-session average.",
    event: "EXPLODE_1D within 5 sessions",
    trade: "From the gap day's close for 5 sessions: long the 3x+ and 1.5x-3x buckets, short the under-1.5x bucket",
    predicted: "positive",
    primaryLabel: "Monthly mean of (3x+ bucket excess) minus (under-1.5x bucket excess), 5 sessions from the close (before costs)",
    caveats: [SURV, COSTS, "The day's volume is known only at the close, so entry is the gap day's close; the open-to-close figure is description only (look-ahead).", "The five-minute version runs forward (2026-12-06-explosive-h5-gap-rvol-5min-forward)."],
    headline: (s, v) => `High-volume gap-ups minus low-volume gap-ups: ${signed(s.effect)} over the next 5 sessions from the close (${s.n.toLocaleString()} in the smaller bucket, ${s.months} months). Verdict: ${v}.`,
  }, h5, ps[1], adj(1), hashes);
  const H6 = result(IDS.h6, "H6: the MAX effect", {
    firing: "At each month-end, the top tenth of eligible stocks by their biggest one-day rise over the last 21 sessions.",
    event: "EXPLODE_1D within 21 sessions",
    trade: "Short the top tenth for 21 sessions (borrow not charged)",
    predicted: "negative",
    primaryLabel: "Monthly mean 21-session excess return of the top tenth (before costs)",
    caveats: [SURV, COSTS, "The radar and the Under $10 checklist list recent big movers, so this applies to them."],
    headline: (s, v) => `Stocks with the month's biggest one-day jumps returned ${signed(s.effect)} vs the same-day average over the next 21 sessions (${s.n.toLocaleString()} stock-months, ${s.effect != null && s.effect < 0 ? "lower" : "not lower"} as the doc expects ${s.effect != null && s.effect < 0 ? "" : "it to be "}on today's listings); a +50% run followed ${pct(s.table[1].hitRate)} of the time (all: ${pct(s.table[1].baseRate)}) and EXPLODE_1D ${pct(s.table[0].hitRate)} (all: ${pct(s.table[0].baseRate)}). Verdict: ${v}.`,
  }, h6, ps[2], adj(2), hashes);
  const H8 = result(IDS.h8, "H8: crypto flush after crowded longs (history)", {
    firing: "The first day of a crowded-long run: Deribit 7-day mean funding above 0.01% per 8 hours (Bitcoin, Ether perpetuals).",
    event: "A CRYPTO_FLUSH (Kraken open interest) starting within 7 days",
    trade: "Short the perpetual for 7 days (0.10% round trip; funding received or paid not counted)",
    predicted: "positive",
    primaryLabel: "Flush rate after onsets minus the base rate (one-sided Fisher exact p)",
    caveats: ["Funding is Deribit's, open interest is Kraken's: two venues.", "Kraken's daily open interest starts 2023-03-07, so flushes are labelled only from March 2024 (365 days of history needed).", "The doc's own prior rests on 17 events."],
    headline: (s, v) => `After crowded-long onsets a CRYPTO_FLUSH began within 7 days ${pct(s.table[0].hitRate)} of the time vs ${pct(s.table[0].baseRate)} on all days (${s.n} onsets${s.n < 30 ? ", anecdotal" : ""}). Verdict: ${v}.`,
  }, h8, ps[3], adj(3), hashes);
  const correction = { registerIds: ids, p: ps.map(r6), bh: bh.map(r6), holm: holm.map(r6), note: "One primary p per history test; Benjamini-Hochberg at q = 0.05 decides, Holm printed beside it." };
  const header =
    "// Generated by scripts/backtest-explosive.mjs. Do not edit by hand.\n" +
    "// The history tests of the owner's 'Explosive Moves' program (register entries 2026-12-06-explosive-h1, -h5 daily, -h6, -h8 history).\n" +
    "// Descriptive statistics of past moves. Not predictions, not advice; no list here is a list to buy or sell.\n" +
    'import type { ExplosiveCorrection, HResult } from "./explosive-results-types.ts";\n\n';
  const body = [
    `export const explosiveH1: HResult = ${JSON.stringify(H1, null, 1)};`,
    `export const explosiveH5Daily: HResult = ${JSON.stringify(H5, null, 1)};`,
    `export const explosiveH6: HResult = ${JSON.stringify(H6, null, 1)};`,
    `export const explosiveH8History: HResult = ${JSON.stringify(H8, null, 1)};`,
    `export const explosiveCorrection: ExplosiveCorrection = ${JSON.stringify(correction, null, 1)};`,
  ].join("\n\n");
  writeFileSync(OUT, `${header}${body}\n`);
  for (const x of [H1, H5, H6, H8]) log(x.registerId, x.verdict, x.headline);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
