// Up or down after an explosive move: the history tests registered as research/register.json entries
// 2026-12-07-explosive-direction-vote-history (a vote of readings with fixed signs) and
// 2026-12-07-explosive-direction-logit-history (a walk-forward L2 logistic on the same readings). Writes
// src/lib/explosive-direction-results.ts. Reads only caches (no host is contacted). Every definition is in the
// register entries and in src/lib/explosive-direction.ts (imported, never copied).
//
//   PULSE_CACHE=/path/to/data/cache/ node --max-old-space-size=4096 --experimental-strip-types scripts/backtest-explosive-direction.mjs
//
// Choices the entries left to the script, fixed here before any outcome was computed:
// - p values of the placebo count draws whose mean monthly signed return is at or above the real one.
// - The logistic's DEVELOPMENT figures walk forward the same way over every month before 2024-07 that has 200
//   training events (reported only).
// - Reliability bins are the quintiles of p over the cell's JUDGE called events; the slope is the coefficient of a
//   plain (lambda 0) logistic of y on logit p.
// - Added after the one scoring run (2026-12-07T23:32Z), reported only and outside both pass rules: each cell's
//   'always up' hit rate and mean after cost on the same events. The verdicts are unchanged (the run is deterministic).
// - The register-hash files live in EXPLOSIVE_DIRECTION_STATE (default: <cache>/explosive-direction/).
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
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const STATE = process.env.EXPLOSIVE_DIRECTION_STATE ?? `${CACHE}explosive-direction/`;
const OUT = at("../src/lib/explosive-direction-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fin = (x) => typeof x === "number" && Number.isFinite(x);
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

// ------------------------------------------------------------------ inputs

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

// ------------------------------------------------------------------ cell statistics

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

const isDev = (e, h) => e.exit[h] != null && e.exit[h] < R.judgeFrom;
const isJudge = (e, h) => e.day >= R.judgeFrom && e.ret[h] != null;

// ------------------------------------------------------------------ the vote

function voteResults(events) {
  const development = [];
  const judge = [];
  const byMargin = [];
  const alone = [];
  for (const cls of D.DIR_CLASSES) {
    const mine = events.filter((e) => e.cls === cls);
    for (const h of R.horizons) {
      const dev = mine.filter((e) => isDev(e, h));
      const jud = mine.filter((e) => isJudge(e, h));
      const rowsOf = (list) => list.filter((e) => e.tally.call !== 0).map((e) => ({ month: e.month, call: e.tally.call, s: e.s, R: e.ret[h], cost: e.cost, margin: e.tally.margin }));
      const devRows = rowsOf(dev);
      // The margin's DEVELOPMENT hit rate, used as the chance of being right on JUDGE (calibration, reported).
      const bucket = (m) => (m >= 3 ? "3+" : String(m));
      const devHit = new Map();
      for (const b of ["1", "2", "3+"]) {
        const g = devRows.filter((r) => bucket(r.margin) === b);
        devHit.set(b, g.length ? g.filter((r) => r.call * r.R > 0).length / g.length : 0.5);
      }
      const judRows = rowsOf(jud).map((r) => ({ ...r, pRight: devHit.get(bucket(r.margin)) }));
      development.push(cell(cls, h, dev.length, devRows, false));
      judge.push(cell(cls, h, jud.length, judRows, true));
      byMargin.push({ cls, h, margins: ["1", "2", "3+"].map((b) => {
        const g = judRows.filter((r) => bucket(r.margin) === b);
        return { margin: b, n: g.length, hit: g.length ? r4(g.filter((r) => r.call * r.R > 0).length / g.length) : null };
      }) });
    }
    const jud5 = mine.filter((e) => isJudge(e, R.shownHorizon));
    for (const id of D.READING_IDS) {
      const read = jud5.filter((e) => e.votes[id] != null);
      const voted = read.filter((e) => e.votes[id] !== 0);
      alone.push({ cls, id, read: read.length, voted: voted.length, hit: voted.length ? r4(voted.filter((e) => e.votes[id] * e.ret[R.shownHorizon] > 0).length / voted.length) : null, mean: voted.length ? r6(mean(voted.map((e) => e.votes[id] * e.ret[R.shownHorizon] - e.cost))) : null });
    }
  }
  development.forEach((c) => Object.assign(c, judgeCell({ ...c, placeboP: 0, bhP: 0 }, false), { placeboP: null, bhP: null }));
  finish(judge, false);
  return { development, judge, byMargin, alone };
}

// ------------------------------------------------------------------ the logistic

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

function logitResults(events) {
  const development = [];
  const judge = [];
  const reliability = [];
  const finalFits = [];
  let refits = 0;
  const first = events.reduce((a, e) => (e.day < a ? e.day : a), "9999").slice(0, 7);
  const starts = monthStarts(`${first}-01`, R.cutoff);
  for (const cls of D.DIR_CLASSES) {
    const mine = events.filter((e) => e.cls === cls);
    for (const h of R.horizons) {
      const devRows = [];
      const judRows = [];
      let devN = 0;
      let judN = 0;
      for (const start of starts) {
        const month = start.slice(0, 7);
        const calls = mine.filter((e) => e.month === month && e.ret[h] != null);
        if (!calls.length) continue;
        const inJudge = start >= R.judgeFrom;
        if (inJudge) judN += calls.length;
        else devN += calls.filter((e) => isDev(e, h)).length;
        const train = mine.filter((e) => e.exit[h] != null && e.exit[h] < start);
        if (train.length < R.minTrain) continue;
        const fit = D.fitLogit(train.map((e) => e.feats), train.map((e) => (e.s * e.ret[h] > 0 ? 1 : 0)));
        refits++;
        for (const e of calls) {
          if (!inJudge && !isDev(e, h)) continue;
          const p = D.predictLogit(fit, e.feats);
          if (p === 0.5) continue;
          const row = { month: e.month, call: p > 0.5 ? e.s : -e.s, s: e.s, R: e.ret[h], cost: e.cost, p, y: e.s * e.ret[h] > 0 ? 1 : 0, base: fit.base };
          (inJudge ? judRows : devRows).push(row);
        }
      }
      development.push(cell(cls, h, devN, devRows, false));
      judge.push(cell(cls, h, judN, judRows, true));
      // Reliability: quintiles of p over the JUDGE rows.
      const sorted = [...judRows].sort((a, b) => a.p - b.p);
      const bins = [];
      for (let q = 0; q < 5; q++) {
        const g = sorted.slice(Math.floor((q * sorted.length) / 5), Math.floor(((q + 1) * sorted.length) / 5));
        bins.push({ n: g.length, p: r4(mean(g.map((r) => r.p))), rate: r4(mean(g.map((r) => r.y))) });
      }
      let slope = null;
      if (judRows.length >= 20) {
        const lp = judRows.map((r) => [Math.log(r.p / (1 - r.p))]);
        const f = D.fitLogit(lp, judRows.map((r) => r.y), 0);
        slope = f.sd[0] > 0 ? r3(f.beta[1] / f.sd[0]) : null;
      }
      reliability.push({ cls, h, bins, slope });
      const all = mine.filter((e) => e.ret[h] != null);
      const fit = all.length >= R.minTrain ? D.fitLogit(all.map((e) => e.feats), all.map((e) => (e.s * e.ret[h] > 0 ? 1 : 0))) : null;
      finalFits.push({ cls, h, fit: fit ? { mean: fit.mean.map(r6), sd: fit.sd.map(r6), beta: fit.beta.map(r6), n: fit.n, base: r4(fit.base) } : null });
    }
  }
  development.forEach((c) => Object.assign(c, judgeCell({ ...c, placeboP: 0, bhP: 0 }, true), { placeboP: null, bhP: null }));
  finish(judge, true);
  return { development, judge, reliability, finalFits, refitMonths: refits };
}

// ------------------------------------------------------------------ main

function headlineOf(name, judge) {
  const passed = judge.filter((c) => c.verdict === "PASSED");
  if (!passed.length) {
    const c5 = judge.filter((c) => c.h === R.shownHorizon && c.model.hit != null);
    const span = c5.length ? `${Math.round(Math.min(...c5.map((c) => c.model.hit)) * 100)} to ${Math.round(Math.max(...c5.map((c) => c.model.hit)) * 100)} in 100` : "–";
    return `${name}: no class passed. After an unusual move, its 5-day calls were right ${span} on held-out months, and no class and horizon met the registered bar.`;
  }
  return `${name}: passed for ${passed.map((c) => `${c.cls} at ${c.h} ${c.cls === "coin" ? "days" : "sessions"} (right ${Math.round((c.model.hit ?? 0) * 100)} in 100)`).join(", ")}; every other class and horizon did not.`;
}

async function main() {
  const dry = process.env.DRY === "1";
  const hVote = dry ? "dry" : guard(D.VOTE_ID);
  const hLogit = dry ? "dry" : guard(D.LOGIT_ID);
  const vixPctOn = loadVix();
  const markets = loadMarkets();
  log(`markets ${markets.length}`);
  const events = buildEvents(markets, vixPctOn);
  log(`events ${events.length}`, Object.fromEntries(D.DIR_CLASSES.map((c) => [c, events.filter((e) => e.cls === c).length])));
  if (dry) {
    // No outcome: event counts, how often each reading was read and voted, and the share of events with a call.
    for (const cls of D.DIR_CLASSES) {
      const mine = events.filter((e) => e.cls === cls);
      const judged = mine.filter((e) => e.day >= R.judgeFrom).length;
      const reads = Object.fromEntries(D.READING_IDS.map((id) => [id, `${mine.filter((e) => e.votes[id] != null).length}/${mine.filter((e) => e.votes[id] != null && e.votes[id] !== 0).length}`]));
      log(cls, `events ${mine.length}, from ${mine[0]?.day}, judged ${judged}, called ${mine.filter((e) => e.tally.call !== 0).length}`, JSON.stringify(reads), "feats", JSON.stringify(mine[0]?.feats));
    }
    return;
  }
  const v = voteResults(events);
  log("vote done");
  const l = logitResults(events);
  log(`logit done (${l.refitMonths} refits)`);
  const verdictOf = (judge) => (judge.some((c) => c.verdict === "PASSED") ? "passed in part" : "did not pass");
  const results = {
    generatedAt: new Date().toISOString(),
    entrySha256: { [D.VOTE_ID]: hVote, [D.LOGIT_ID]: hLogit },
    cutoff: R.cutoff,
    markets: markets.map((m) => ({ id: m.id, cls: m.cls, from: m.days[0], bars: m.days.length, events: m.events })),
    vote: { registerId: D.VOTE_ID, verdict: verdictOf(v.judge), headline: headlineOf("The vote of readings", v.judge), ...v },
    logit: { registerId: D.LOGIT_ID, verdict: verdictOf(l.judge), headline: headlineOf("The walk-forward logistic", l.judge), ...l },
    caveats: [
      "Coins are today's listings that survived to 2026-12-05 (survivorship); futures are Yahoo continuous front contracts, so roll jumps are in the returns.",
      "Coin volume is Yahoo's daily dollar volume, standing in for the page's Coinbase coins traded against their 30-day average; the page's coin change is a rolling 24 hours, the test's a UTC close to close.",
      "Events cluster in time (coins move together), so the months, not the events, are the sample.",
      "Readings not in history (coin driver strip, crypto Fear & Greed, funding, DVOL/OVX/GVZ, CFTC positioning, headline tone, curves, inventories, rate differentials) are not in either model; the page shows them as untested context.",
    ],
  };
  for (const c of results.vote.judge) log("vote", c.cls, c.h, c.called, c.model.hit, c.sameWay.hit, c.model.mean, c.nwT, c.placeboP, c.verdict, c.failed ?? "");
  for (const c of results.logit.judge) log("logit", c.cls, c.h, c.called, c.model.hit, c.sameWay.hit, c.model.mean, c.nwT, c.placeboP, c.brier?.model, c.brier?.base, c.verdict, c.failed ?? "");
  const body =
    "// Generated by scripts/backtest-explosive-direction.mjs. Do not edit by hand.\n" +
    "// The history tests registered as research/register.json entries 2026-12-07-explosive-direction-vote-history and\n" +
    "// 2026-12-07-explosive-direction-logit-history: after the unusual move that puts a coin or future on the Explosive\n" +
    "// tab's assets list, do the readings say whether the next 1, 5 or 10 days go up or down?\n" +
    'import type { DirResults } from "./explosive-direction.ts";\n\n' +
    `export const explosiveDirectionResults: DirResults = ${JSON.stringify(results, null, 1)};\n` +
    "export const explosiveDirectionVote = explosiveDirectionResults.vote;\n" +
    "export const explosiveDirectionLogit = explosiveDirectionResults.logit;\n";
  writeFileSync(OUT, body);
  log(`wrote ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
