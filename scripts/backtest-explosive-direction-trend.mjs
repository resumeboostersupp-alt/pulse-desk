// Up or down after an explosive move, when the two trend readings agree: the history test registered as
// research/register.json entry 2026-12-07-explosive-direction-trend-agree-history. Writes
// src/lib/explosive-direction-trend-results.ts. Reads only caches (no host is contacted). The event rule, the readings
// and the call are src/lib/explosive-direction.ts (eventAt, inputsAt, trendAgreeCall: imported, never copied); the
// statistics are the ones scripts/backtest-explosive-direction.mjs uses for the earlier direction entries.
//
//   PULSE_CACHE=/path/to/data/cache/ node --experimental-strip-types scripts/backtest-explosive-direction-trend.mjs
//   DRY=1 ...   counts events and calls only (no outcome is computed)
//
// Choices the entry left to the script, fixed here before any outcome was computed:
// - Markets and bars are loaded exactly as scripts/backtest-explosive-direction.mjs loadMarkets (same files, same
//   cutoff, same class map, same 272-bar floor), without the VIX (the call does not read it).
// - The placebo draws a fresh mulberry32(20261207) per cell and counts draws whose mean monthly signed return is at or
//   above the real one. 'Always up' must be beaten on hit rate and on mean after cost (condition 4).
// - The register-hash file lives in EXPLOSIVE_DIRECTION_STATE (default: <cache>/explosive-direction/).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { breakoutForwardList } from "../src/lib/breakout-forward-list.ts";
import { assetGroup } from "../src/lib/explosive-v3.ts";
import { nwT, mulberry32 } from "../src/lib/coin-flow-forward.ts";
import { bhAdjust } from "../src/lib/explosive-rules.ts";
import * as D from "../src/lib/explosive-direction.ts";

const R = D.DIR_RULE;
const ID = D.TREND_ID;
const HS = D.TREND_HORIZONS;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const STATE = process.env.EXPLOSIVE_DIRECTION_STATE ?? `${CACHE}explosive-direction/`;
const OUT = at("../src/lib/explosive-direction-trend-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function guard(id) {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(STATE, { recursive: true });
  const f = `${STATE}${id}.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
  return hash;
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

function buildEvents(markets) {
  const events = [];
  for (const m of markets) {
    const c = m.b.c;
    let n = 0;
    for (let i = 1; i < c.length; i++) {
      const s = D.eventAt(m.cls, c, m.b.v, m.days, i);
      if (!s) continue;
      const x = D.inputsAt(m.cls, m.b, m.days, i, null);
      const call = D.trendAgreeCall(x);
      const ret = {};
      const exit = {};
      for (const h of HS) {
        if (i + h < c.length) {
          ret[h] = c[i + h] / c[i] - 1;
          exit[h] = m.days[i + h];
        }
      }
      events.push({ id: m.id, cls: m.cls, day: m.days[i], month: m.days[i].slice(0, 7), s, call, ret, exit, cost: m.cls === "coin" ? R.costCoin : R.costFutures });
      n++;
    }
    m.events = n;
  }
  return events;
}

const sideStats = (rows, callOf) => {
  if (!rows.length) return { hit: null, mean: null };
  let hits = 0;
  let sum = 0;
  for (const r of rows) {
    const x = callOf(r) * r.R;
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

function cell(cls, h, eventsN, rows, judged) {
  const called = rows.length;
  const series = monthly(rows, rows.map((r) => r.call)).map((x) => x.m);
  const mm = mean(series);
  const t = series.length >= 3 ? nwT(series, R.nwLags) : null;
  const half = Math.ceil(series.length / 2);
  let placeboP = null;
  if (judged && called) {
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
  return {
    cls, h, events: eventsN, called, months: series.length,
    upShare: called ? r4(rows.filter((r) => r.call > 0).length / called) : null,
    model: sideStats(rows, (r) => r.call),
    sameWay: sideStats(rows, (r) => r.s),
    oppositeWay: sideStats(rows, (r) => -r.s),
    coinFlip: { hit: rows.length ? 0.5 : null, mean: r6(mean(rows.map((r) => -r.cost))) },
    alwaysUp: sideStats(rows, () => 1),
    monthlyMean: r6(mm), nwT: r3(t), halves: [r6(mean(series.slice(0, half))), r6(mean(series.slice(half)))],
    placeboP: r6(placeboP), bhP: null,
    verdict: "DID NOT PASS", failed: null,
  };
}

function judgeCell(c, withPlacebo) {
  const fails = [];
  if (c.called < R.minCalled || c.months < R.minMonths) return { verdict: "TOO FEW", failed: `${c.called} called events over ${c.months} months (needs ${R.minCalled} over ${R.minMonths})` };
  if (!((c.monthlyMean ?? 0) > 0 && (c.nwT ?? 0) >= R.tMin)) fails.push(`monthly mean ${c.monthlyMean} with NW t ${c.nwT} (needs above 0 and t ${R.tMin})`);
  if (!c.halves.every((x) => (x ?? 0) > 0)) fails.push(`halves ${c.halves.join(" / ")} (both must be above 0)`);
  const h = c.model.hit ?? 0;
  const m = c.model.mean ?? -1;
  if (!(h > 0.5 && h > (c.sameWay.hit ?? 1) && h > (c.oppositeWay.hit ?? 1) && h > (c.alwaysUp.hit ?? 1))) fails.push(`hit ${c.model.hit} vs coin flip 0.5, same way ${c.sameWay.hit}, opposite ${c.oppositeWay.hit}, always up ${c.alwaysUp.hit}`);
  if (!(m > (c.sameWay.mean ?? Infinity) && m > (c.oppositeWay.mean ?? Infinity) && m > (c.alwaysUp.mean ?? Infinity) && m > (c.coinFlip.mean ?? Infinity))) fails.push(`mean after cost ${c.model.mean} vs same way ${c.sameWay.mean}, opposite ${c.oppositeWay.mean}, always up ${c.alwaysUp.mean}, coin flip ${c.coinFlip.mean}`);
  if (withPlacebo) {
    if (!(c.placeboP != null && c.placeboP <= R.placeboP)) fails.push(`placebo p ${c.placeboP} (needs at most ${R.placeboP})`);
    if (!(c.bhP != null && c.bhP <= R.bhQ)) fails.push(`placebo p after Benjamini-Hochberg ${c.bhP} (needs at most ${R.bhQ})`);
  }
  return fails.length ? { verdict: "DID NOT PASS", failed: fails[0] } : { verdict: "PASSED", failed: null };
}

const isDev = (e, h) => e.exit[h] != null && e.exit[h] < R.judgeFrom;
const isJudge = (e, h) => e.day >= R.judgeFrom && e.ret[h] != null;
const unit = (cls, h) => `${h} ${cls === "coin" ? "days" : "sessions"}`;

function headlineOf(judge) {
  const passed = judge.filter((c) => c.verdict === "PASSED");
  if (!passed.length) {
    const hits = judge.filter((c) => c.model.hit != null).map((c) => c.model.hit);
    const span = hits.length ? `${Math.round(Math.min(...hits) * 100)} to ${Math.round(Math.max(...hits) * 100)} in 100` : "–";
    return `Trend agreement after an unusual move: no class passed. Where the 3-month trend and the year's momentum agreed, their call was right ${span} on held-out months at 10 and 20 bars, and no class and horizon met the registered bar.`;
  }
  return `Trend agreement after an unusual move: passed for ${passed.map((c) => `${c.cls} at ${unit(c.cls, c.h)} (right ${Math.round((c.model.hit ?? 0) * 100)} in 100)`).join(", ")}; every other class and horizon did not.`;
}

async function main() {
  const dry = process.env.DRY === "1";
  const hash = dry ? "dry" : guard(ID);
  const markets = loadMarkets();
  log(`markets ${markets.length}`);
  const events = buildEvents(markets);
  if (dry) {
    for (const cls of D.DIR_CLASSES) {
      const mine = events.filter((e) => e.cls === cls);
      for (const h of HS) {
        const jud = mine.filter((e) => isJudge(e, h));
        const called = jud.filter((e) => e.call !== 0);
        log(cls, h, `judge events ${jud.length}, called ${called.length}, months ${new Set(called.map((e) => e.month)).size}`);
      }
    }
    return;
  }
  const development = [];
  const judge = [];
  for (const cls of D.DIR_CLASSES) {
    const mine = events.filter((e) => e.cls === cls);
    for (const h of HS) {
      const rowsOf = (list) => list.filter((e) => e.call !== 0).map((e) => ({ month: e.month, call: e.call, s: e.s, R: e.ret[h], cost: e.cost }));
      const dev = mine.filter((e) => isDev(e, h));
      const jud = mine.filter((e) => isJudge(e, h));
      development.push(cell(cls, h, dev.length, rowsOf(dev), false));
      judge.push(cell(cls, h, jud.length, rowsOf(jud), true));
    }
  }
  development.forEach((c) => Object.assign(c, judgeCell(c, false)));
  const bh = bhAdjust(judge.map((c) => c.placeboP));
  judge.forEach((c, k) => {
    c.bhP = r6(bh[k]);
    Object.assign(c, judgeCell(c, true));
  });
  for (const c of judge) log(c.cls, c.h, c.called, c.model.hit, c.alwaysUp.hit, c.model.mean, c.nwT, c.placeboP, c.bhP, c.verdict, c.failed ?? "");
  const results = {
    registerId: ID,
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    cutoff: R.cutoff,
    verdict: judge.some((c) => c.verdict === "PASSED") ? "passed in part" : "did not pass",
    headline: headlineOf(judge),
    markets: markets.map((m) => ({ id: m.id, cls: m.cls, from: m.days[0], bars: m.days.length, events: m.events })),
    development,
    judge,
    caveats: [
      "Coins are today's listings that survived to 2026-12-05 (survivorship); futures are Yahoo continuous front contracts, so roll jumps are in the returns.",
      "Events cluster in time and the 10- and 20-bar returns of nearby events overlap, so the months, not the events, are the sample.",
    ],
  };
  const body =
    "// Generated by scripts/backtest-explosive-direction-trend.mjs. Do not edit by hand.\n" +
    "// research/register.json entry 2026-12-07-explosive-direction-trend-agree-history: after the unusual move that puts a\n" +
    "// coin or future on the Explosive tab's assets list, when its 3-month trend and 12-1 month momentum agree, do the\n" +
    "// next 10 or 20 bars go that way?\n" +
    'import type { TrendResults } from "./explosive-direction.ts";\n\n' +
    `export const explosiveDirectionTrend: TrendResults = ${JSON.stringify(results, null, 1)};\n`;
  writeFileSync(OUT, body);
  log(`wrote ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
