// The history test registered as research/register.json entry 2026-12-08-swing-setups-history, written to
// src/lib/swing-results.ts (the family summaries) and public/swing-past/<first letter>.json (each stock's 5 most recent
// trades per family, for the drawer's "similar past setups"; static files the browser reads for one letter at a time).
//
//   node --max-old-space-size=4096 --experimental-strip-types scripts/backtest-swing.mjs
//
// Every rule is in the register entry and in src/lib/swing-rules.ts (imported, never copied). Choices the entry left to
// the script, fixed here before any outcome was computed:
// - A stock's bars: parseYahooBars(json, "equity", CUTOFF) (a bar needs a positive close and a volume).
// - The SPY map is SPY's close by day; a stock day SPY lacks makes M, RS and the excess unreadable for that trade (the
//   trade is dropped and counted).
// - "Window held an earnings date": a Nasdaq calendar date for the stock in (signal day, exit day].
// - The halves split by the SIGNAL day; weeks by the ENTRY day (ISO week). A week's mean counts each trade once.
// - Random draws: the qualifying stocks of session t are those with a bar on that date passing qualifies(); the draw
//   picks uniformly among them excluding the trade's own stock and applies tradeAt with the drawn stock's own ATR(t).
//   A drawn stock whose window is not covered is redrawn up to 5 times, then the trade is left out of that draw.
// - The entry's SHA-256 (JSON.stringify of the entry) is written to data/cache/swing/register-hash.json on the first
//   run; a later run with a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { neweyWest } from "../src/lib/model-eval.ts";
import { bh, mulberry32, normCdf } from "../src/lib/squeeze.ts";
import { FAMILIES, RULES, nwLag, qualifies, quantile, tradeAt, triggers, weeklyMeans, worstFall } from "../src/lib/swing-rules.ts";

export const REGISTER_ID = "2026-12-08-swing-setups-history";
export const SEED = 2026120801;
export const CUTOFF = "2026-12-01";
export const FIRST_SIGNAL = "2022-12-01";
export const HALF_SPLIT = "2024-11-15";
const DRAWS = 200;
const RECENT_PER_STOCK = 5;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const SCACHE = `${CACHE}swing/`;
const OUT = at("../src/lib/swing-results.ts");
const OUT_TRADES = at("../public/swing-past/");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const pOne = (t) => (t == null || !Number.isFinite(t) ? 1 : 1 - normCdf(t));

function guard() {
  const entry = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries.find((e) => e.id === REGISTER_ID);
  if (!entry) throw new Error("register entry missing");
  const hash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
  mkdirSync(SCACHE, { recursive: true });
  const hashFile = `${SCACHE}register-hash.json`;
  if (existsSync(hashFile)) {
    const stored = JSON.parse(readFileSync(hashFile, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(hashFile, JSON.stringify({ hash, at: new Date().toISOString() }));
  return hash;
}

/** Summary of one set of trades (with their SPY return and excess attached). */
function summarise(trades, hold) {
  const n = trades.length;
  if (!n) return { trades: 0, weeks: 0, winRate: null, meanR: null, meanNetR: null, meanNet: null, meanSpy: null, meanExcess: null, nw: null, target: null, stop: null, time: null, worstTrade: null, worstTradeAt: null, worstFall: null };
  const weekly = weeklyMeans(trades, (t) => t.excess);
  const nw = neweyWest(weekly.map((w) => w.mean), nwLag(hold));
  const mean = (f) => trades.reduce((s, t) => s + f(t), 0) / n;
  const worst = trades.reduce((w, t) => (t.net < w.net ? t : w), trades[0]);
  return {
    trades: n,
    weeks: weekly.length,
    winRate: r4(trades.filter((t) => t.netR > 0).length / n),
    meanR: r4(mean((t) => t.r)),
    meanNetR: r4(mean((t) => t.netR)),
    meanNet: r4(mean((t) => t.net)),
    meanSpy: r4(mean((t) => t.spy)),
    meanExcess: r4(mean((t) => t.excess)),
    nw: { mean: r4(nw.mean), se: r4(nw.se), t: r2(nw.t), lag: nw.lag },
    target: r4(trades.filter((t) => t.reason === "target").length / n),
    stop: r4(trades.filter((t) => t.reason === "stop").length / n),
    time: r4(trades.filter((t) => t.reason === "time").length / n),
    worstTrade: r4(worst.net),
    worstTradeAt: { symbol: worst.sym, signal: worst.signal, reason: worst.reason },
    worstFall: r4(worstFall(weekly.map((w) => w.mean))),
  };
}

function main() {
  const hash = guard();
  // ---- SPY
  const spyBars = parseYahooBars(JSON.parse(readFileSync(`${CACHE}exploder/yahoo-SPY.json`, "utf8")), "equity", CUTOFF);
  const spy = new Map(spyBars.days.map((d, i) => [d, spyBars.close[i]]));
  log(`SPY ${spyBars.days[0]}..${spyBars.days.at(-1)} (${spyBars.days.length})`);
  // ---- earnings calendar
  const earnings = new Map();
  const edir = `${CACHE}earnings-swing-nasdaq/`;
  for (const f of readdirSync(edir)) {
    if (!f.endsWith(".json") || f < "2022-06" || f > CUTOFF) continue;
    const j = JSON.parse(readFileSync(edir + f, "utf8"));
    for (const row of j.rows ?? []) {
      if (!row.symbol) continue;
      const s = String(row.symbol).toUpperCase().replace(/[./]/g, "-");
      if (!earnings.has(s)) earnings.set(s, []);
      earnings.get(s).push(j.date);
    }
  }
  for (const v of earnings.values()) v.sort();
  log(`earnings calendar: ${earnings.size} symbols`);
  const hasEarnings = (sym, from, to) => {
    const ds = earnings.get(sym.toUpperCase().replace(/[./]/g, "-"));
    if (!ds) return false;
    return ds.some((d) => d > from && d <= to);
  };

  // ---- stocks: triggers, trades and the qualifying set per date
  const files = readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json")).sort();
  const stocks = []; // { sym, days, close }
  const qualByDay = new Map(); // day -> [{ i, t, atr }]
  const trades = Object.fromEntries(FAMILIES.map((f) => [f.id, []]));
  const skipped = Object.fromEntries(FAMILIES.map((f) => [f.id, { open: 0, noWindow: 0, noSpy: 0 }]));
  let read = 0;
  for (const f of files) {
    const sym = f.slice("cheap-stocks-yahoo-".length, -5);
    let bars;
    try {
      bars = parseYahooBars(JSON.parse(readFileSync(CACHE + f, "utf8")), "equity", CUTOFF);
    } catch {
      continue;
    }
    if (!bars || bars.close.length < RULES.minBars + 2 || !bars.volume) continue;
    const idx = stocks.length;
    stocks.push({ sym, days: bars.days, close: Float64Array.from(bars.close) });
    read++;
    const openUntil = Object.fromEntries(FAMILIES.map((fam) => [fam.id, ""]));
    for (let t = RULES.minBars - 1; t < bars.close.length - 1; t++) {
      const day = bars.days[t];
      if (day < FIRST_SIGNAL) continue;
      const q = qualifies(bars, t);
      if (!q.ok) continue;
      if (!qualByDay.has(day)) qualByDay.set(day, []);
      qualByDay.get(day).push({ i: idx, t, atr: q.atr });
      for (const fam of FAMILIES) {
        if (!triggers(fam.id, bars, t, spy)) continue;
        if (openUntil[fam.id] && day <= openUntil[fam.id]) {
          skipped[fam.id].open++;
          continue;
        }
        const tr = tradeAt(bars.days, bars.close, t, q.atr, fam.hold);
        if (!tr) {
          skipped[fam.id].noWindow++;
          continue;
        }
        const s = spy.has(tr.entryDay) && spy.has(tr.exitDay) ? spy.get(tr.exitDay) / spy.get(tr.entryDay) - 1 : null;
        if (s == null) {
          skipped[fam.id].noSpy++;
          continue;
        }
        openUntil[fam.id] = tr.exitDay;
        trades[fam.id].push({ ...tr, sym, i: idx, t, spy: s, excess: tr.net - s, earn: hasEarnings(sym, tr.signal, tr.exitDay), half: tr.signal < HALF_SPLIT ? 1 : 2 });
      }
    }
    if (read % 500 === 0) log(`stocks read ${read}/${files.length}; trades ${FAMILIES.map((x) => `${x.id} ${trades[x.id].length}`).join(", ")}`);
  }
  log(`stocks read ${read}; qualifying days ${qualByDay.size}`);

  // ---- random-entry draws (one generator, families in order, draws in order)
  const rng = mulberry32(SEED);
  const out = [];
  for (const fam of FAMILIES) {
    const list = trades[fam.id];
    const halves = [list.filter((x) => x.half === 1), list.filter((x) => x.half === 2)];
    const full = summarise(list, fam.hold);
    const h = halves.map((x) => summarise(x, fam.hold));
    const drawMeans = [];
    let drawsMeetingA = 0;
    for (let d = 0; d < DRAWS; d++) {
      const drawn = [];
      for (const tr of list) {
        const pool = qualByDay.get(tr.signal) ?? [];
        if (pool.length < 2) continue;
        let got = null;
        for (let k = 0; k < 5 && !got; k++) {
          const c = pool[Math.floor(rng() * pool.length)];
          if (c.i === tr.i) continue;
          const st = stocks[c.i];
          const rt = tradeAt(st.days, st.close, c.t, c.atr, fam.hold);
          if (!rt || !spy.has(rt.entryDay) || !spy.has(rt.exitDay)) continue;
          const s = spy.get(rt.exitDay) / spy.get(rt.entryDay) - 1;
          got = { entryDay: rt.entryDay, excess: rt.net - s, half: tr.half };
        }
        if (got) drawn.push(got);
      }
      const all = weeklyMeans(drawn, (x) => x.excess);
      drawMeans.push(all.length ? all.reduce((s, w) => s + w.mean, 0) / all.length : NaN);
      const ok = [1, 2].every((hh) => {
        const w = weeklyMeans(drawn.filter((x) => x.half === hh), (x) => x.excess);
        const nw = neweyWest(w.map((x) => x.mean), nwLag(fam.hold));
        return nw.mean != null && nw.mean > 0 && nw.t != null && nw.t >= 2;
      });
      if (ok) drawsMeetingA++;
    }
    const finite = drawMeans.filter(Number.isFinite);
    const weeklyFull = weeklyMeans(list, (x) => x.excess);
    const actual = weeklyFull.length ? weeklyFull.reduce((s, w) => s + w.mean, 0) / weeklyFull.length : null;
    const pRandom = actual == null ? 1 : (1 + finite.filter((m) => m >= actual).length) / (finite.length + 1);
    // Mandated extra reports.
    const noEarn = summarise(list.filter((x) => !x.earn), fam.hold);
    const sortedSignals = list.map((x) => x.signal).sort();
    const last20From = sortedSignals.length ? sortedSignals[Math.floor(sortedSignals.length * 0.8)] : null;
    const last20 = summarise(last20From ? list.filter((x) => x.signal >= last20From) : [], fam.hold);
    out.push({
      id: fam.id,
      name: fam.name,
      rule: fam.rule,
      hold: fam.hold,
      full,
      halves: h,
      random: { draws: finite.length, mean: r4(finite.reduce((s, m) => s + m, 0) / Math.max(1, finite.length)), p5: r4(quantile(finite, 0.05)), p95: r4(quantile(finite, 0.95)), pRandom: r4(pRandom), drawsMeetingA },
      withoutEarnings: noEarn,
      earningsShare: r4(list.filter((x) => x.earn).length / Math.max(1, list.length)),
      last20: { from: last20From, ...last20 },
      skipped: skipped[fam.id],
      pFull: pOne(full.nw?.t ?? null),
    });
    log(`${fam.id}: ${list.length} trades, mean excess ${full.meanExcess}, t ${full.nw?.t}, halves t ${h.map((x) => x.nw?.t).join(" / ")}, random ${out.at(-1).random.mean} p ${out.at(-1).random.pRandom}`);
  }
  // ---- multiple testing and verdicts
  const adj = bh(out.map((x) => x.pFull));
  for (const [k, x] of out.entries()) {
    x.pFull = r4(x.pFull);
    x.pBH = r4(adj[k]);
    const few = x.halves.some((h) => h.trades < 100);
    const a = x.halves.every((h) => h.nw?.mean != null && h.nw.mean > 0 && h.nw.t != null && h.nw.t >= 2);
    const b = x.random.pRandom <= 0.05;
    const c = adj[k] != null && adj[k] <= 0.1;
    const voided = x.random.drawsMeetingA / Math.max(1, x.random.draws) > 0.07;
    x.bars = { a, b, c, d: !few };
    x.verdict = few ? "too few to tell" : voided ? "void" : a && b && c ? "passed" : "did not pass";
  }
  const passed = out.filter((x) => x.verdict === "passed").length;
  const verdict = passed === out.length ? "passed" : passed > 0 ? "passed in part" : "did not pass";

  const result = {
    generatedAt: new Date().toISOString(),
    registerId: REGISTER_ID,
    registerHash: hash,
    verdict,
    data: { stocks: read, listed: files.length, from: FIRST_SIGNAL, cutoff: CUTOFF, halfSplit: HALF_SPLIT, survivorsOnly: true, cost: RULES.cost, seed: SEED, draws: DRAWS },
    families: out,
  };
  const header = `// Generated by \`node --experimental-strip-types scripts/backtest-swing.mjs\`. Do not edit by hand.\n/** Results of register entry ${REGISTER_ID}: five swing setup families scored as trades on today's listings (survivors only), after a 0.5% round trip, against SPY and random entries. */\n`;
  writeFileSync(OUT, `${header}export const swingHistory = ${JSON.stringify(result, null, 1)};\n`);

  // ---- each stock's most recent trades per family (similar past setups)
  const recent = {};
  for (const fam of FAMILIES) {
    const by = new Map();
    for (const tr of trades[fam.id]) {
      if (!by.has(tr.sym)) by.set(tr.sym, []);
      by.get(tr.sym).push(tr);
    }
    for (const [sym, list] of by) {
      const last = list.sort((a, b) => (a.signal < b.signal ? -1 : 1)).slice(-RECENT_PER_STOCK);
      recent[sym] ??= [];
      for (const tr of last) recent[sym].push([fam.id, tr.signal, tr.exitDay, ({ target: "T", stop: "S", time: "W" })[tr.reason], r2(tr.netR), r4(tr.excess)]);
    }
  }
  mkdirSync(OUT_TRADES, { recursive: true });
  const byLetter = {};
  for (const sym of Object.keys(recent).sort()) {
    const letter = /^[A-Z]/.test(sym) ? sym[0] : "_";
    (byLetter[letter] ??= {})[sym] = recent[sym];
  }
  for (const [letter, part] of Object.entries(byLetter)) {
    writeFileSync(`${OUT_TRADES}${letter}.json`, JSON.stringify({ registerId: REGISTER_ID, generatedAt: result.generatedAt, columns: ["family", "signal day", "exit day", "how it ended (T target, S stop, W window end)", "net R", "excess over SPY"], stocks: part }));
  }
  log(`wrote ${OUT} (${verdict}) and ${OUT_TRADES} (${Object.keys(recent).length} stocks in ${Object.keys(byLetter).length} files)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
