// The Drivers strip as a weighted model, registered 2026-12-07 in research/register.json as
// 2026-12-07-drivers-weighted-history (before this script existed). Writes src/lib/drivers-weighted-results.ts.
// Reads only caches (no host), the same ones 2026-12-07-drivers-readings-history read. Every reading, lean and line is
// src/lib/drivers-weighted.ts's (imported, never copied).
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-drivers-weighted.mjs
//
// Choices the entry left to the script, fixed before any outcome was computed:
// - A sample date s's h-session window "ended before t" when the SPY session h after s is earlier than t.
// - A date is skipped when no reading has 24 earlier dates yet (every weight 0).
// - The newest weights (applied live) use every sample date whose window ended on or before 2026-12-01.
// - Halves split the qualifying dates by count (first floor(n/2) EARLY).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import * as D from "../src/lib/drivers.ts";
import * as W from "../src/lib/drivers-weighted.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";
import { mulberry32, nwSe } from "../src/lib/squeeze.ts";

const ID = W.WEIGHTED_ID;
const CUTOFF = "2026-12-01";
const FIRST_SAMPLE = "2022-03-01";
const STEP = 5;
const HS = W.W_HORIZONS;
const WL = W.W_LINES;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const SPLITS = `${CACHE}exploder-splits/`;
const OUT = at("../src/lib/drivers-weighted-results.ts");
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const meanOf = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
const lagsOf = (h) => (h === 5 ? 0 : 3);
function tOf(xs, lags) {
  const n = xs.length;
  if (n < 3) return { mean: meanOf(xs), t: null };
  const m = xs.reduce((a, x) => a + x, 0) / n;
  const se = nwSe(xs, lags);
  return { mean: m, t: se ? m / se : null };
}

const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
const entry = reg.find((x) => x.id === ID);
if (!entry) throw new Error("the register entry is missing");
const entrySha256 = createHash("sha256").update(JSON.stringify(entry)).digest("hex");

const readBars = (file) => {
  try {
    return parseYahooBars(JSON.parse(readFileSync(file, "utf8")), "equity", CUTOFF);
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------- loading (as the readings test)
const files = readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json"));
const stocks = [];
for (const f of files) {
  const b = readBars(CACHE + f);
  if (!b || b.close.length < 80 || !b.volume) continue;
  const n = b.close.length;
  const dv20 = new Float64Array(n).fill(Number.NaN);
  let s = 0;
  for (let i = 0; i < n; i++) {
    s += b.close[i] * b.volume[i];
    if (i >= 20) s -= b.close[i - 20] * b.volume[i - 20];
    if (i >= 19) dv20[i] = s / 20;
  }
  stocks.push({ sym: norm(f.slice("cheap-stocks-yahoo-".length, -5)), b, dv20, idx: new Map(b.days.map((d, i) => [d, i])) });
}
log(`stocks ${stocks.length} of ${files.length}`);
const spyPairs = JSON.parse(readFileSync(`${CACHE}below-line-swing-yahoo-SPY.json`, "utf8")).filter((p) => p[0] <= CUTOFF && Number.isFinite(p[1]));
const spy = { days: spyPairs.map((p) => p[0]), close: spyPairs.map((p) => p[1]) };
const spyIdx = new Map(spy.days.map((d, i) => [d, i]));
const funds = new Map();
for (const etf of new Set(Object.values(D.SECTOR_FUND))) {
  const b = readBars(`${CACHE}entry-oc-yahoo-${etf}.json`);
  if (b) funds.set(etf, { b, idx: new Map(b.days.map((d, i) => [d, i])) });
}
const sectorOf = new Map(cheapUniverse.markets.map((m) => [norm(m.s), m.sec]));
const rsplits = new Map();
let splitFiles = 0;
if (existsSync(SPLITS)) for (const f of readdirSync(SPLITS)) {
  const m = f.match(/^yahoo-(.+)\.json$/);
  if (!m) continue;
  try {
    const r = JSON.parse(readFileSync(SPLITS + f, "utf8")).chart.result[0];
    splitFiles++;
    rsplits.set(norm(m[1]), Object.values(r.events?.splits ?? {}).filter((v) => v.numerator < v.denominator).map((v) => new Date(v.date * 1000).toISOString().slice(0, 10)));
  } catch {
    /* unreadable: left out */
  }
}
const ret5 = (c, i) => (i >= 5 && c[i - 5] > 0 ? c[i] / c[i - 5] - 1 : null);
const DAY = 86400000;

// ---------------------------------------------------------------- per-date universes
const sampleDays = spy.days.filter((d) => d >= FIRST_SAMPLE).filter((_, i) => i % STEP === 0);
const dates = [];
for (const t of sampleDays) {
  const si = spyIdx.get(t);
  if (si == null || si + 20 >= spy.days.length) continue;
  const spy5 = ret5(spy.close, si);
  const univ = [];
  const tMs = Date.parse(`${t}T00:00:00Z`);
  for (const s of stocks) {
    const i = s.idx.get(t);
    if (i == null || i < 61 || i + 20 >= s.b.close.length) continue;
    const c = s.b.close;
    if (!(c[i] >= 1) || !(s.dv20[i] >= 100_000)) continue;
    const bf = D.barFeatures({ close: c, high: s.b.high, volume: s.b.volume }, i);
    const sec = sectorOf.get(s.sym);
    const fund = sec ? funds.get(D.SECTOR_FUND[sec]) : null;
    const fi = fund?.idx.get(t);
    const f5 = fund && fi != null ? ret5(fund.b.close, fi) : null;
    const rs = rsplits.get(s.sym);
    const o = s.b.open?.[i];
    const facts = {
      ret20: bf.ret20,
      above20: bf.above20,
      fromHigh: bf.fromHigh,
      up5: bf.up5,
      rvol: bf.rvol,
      chg: bf.ret1,
      gap: o > 0 && c[i - 1] > 0 ? o / c[i - 1] - 1 : null,
      dv20: s.dv20[i],
      secRel5: f5 != null && spy5 != null ? f5 - spy5 : null,
      rsplit: rs ? (rs.some((d) => { const ms = Date.parse(`${d}T00:00:00Z`); return ms <= tMs && tMs - ms <= 365 * DAY; }) ? 1 : 0) : null,
    };
    univ.push({ facts, fires: W.W_RULES.map((r) => r.fire(facts)), r: HS.map((h) => c[i + h] / c[i] - 1) });
  }
  if (univ.length < 100) continue;
  const meanR = HS.map((_, k) => univ.reduce((a, u) => a + u.r[k], 0) / univ.length);
  const upShare = HS.map((_, k) => univ.filter((u) => u.r[k] > 0).length / univ.length);
  // Each reading's own signed excess this date (as the readings test): at least 5 flagged.
  const x = W.W_RULES.map((rule, ri) => HS.map((_, k) => {
    const fl = univ.filter((u) => u.fires[ri]);
    return fl.length >= WL.minFlagged ? fl.reduce((a, u) => a + rule.lean * (u.r[k] - meanR[k]), 0) / fl.length : null;
  }));
  dates.push({ day: t, exit: HS.map((h) => spy.days[si + h]), univ, meanR, upShare, x });
}
log(`sample dates ${dates.length}`);

/** Each reading's weight for horizon index k as of day t: its own t on earlier dates whose window ended before t. */
function weightsAt(t, k, inclusive = false) {
  const w = {};
  let any = false;
  W.W_RULES.forEach((rule, ri) => {
    const xs = dates.filter((d) => (inclusive ? d.exit[k] <= t : d.exit[k] < t) && d.x[ri][k] != null).map((d) => d.x[ri][k]);
    if (xs.length < WL.minPrior) {
      w[rule.key] = 0;
      return;
    }
    any = true;
    w[rule.key] = r3(W.clipT(tOf(xs, lagsOf(HS[k])).t));
  });
  return { w, any };
}

function scoreDates(k, shuffleSeed) {
  const rnd = shuffleSeed == null ? null : mulberry32(shuffleSeed);
  const out = [];
  for (const d of dates) {
    const { w, any } = weightsAt(d.day, k);
    if (!any) continue;
    let S = d.univ.map((u) => W.leanOf(u.facts, w).s);
    if (rnd) {
      S = S.slice();
      for (let i = S.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [S[i], S[j]] = [S[j], S[i]];
      }
    }
    let n = 0;
    let nUp = 0;
    let right = 0;
    let xs = 0;
    d.univ.forEach((u, i) => {
      if (S[i] === 0) return;
      const sgn = S[i] > 0 ? 1 : -1;
      n++;
      if (sgn > 0) nUp++;
      if (sgn * u.r[k] > 0) right++;
      xs += sgn * (u.r[k] - d.meanR[k]);
    });
    if (n < WL.minCalled) continue;
    const U = d.upShare[k];
    const hit = right / n - (nUp * U + (n - nUp) * (1 - U)) / n;
    out.push({ day: d.day, n, upShare: nUp / n, hit, x: xs / n });
  }
  return out;
}

function halves(rows, h) {
  const m = Math.floor(rows.length / 2);
  return [rows.slice(0, m), rows.slice(m)].map((rs) => {
    const ht = tOf(rs.map((r) => r.hit), lagsOf(h));
    const xt = tOf(rs.map((r) => r.x - WL.cost), lagsOf(h));
    const xg = meanOf(rs.map((r) => r.x));
    return { from: rs[0]?.day ?? null, to: rs[rs.length - 1]?.day ?? null, dates: rs.length, hit: r6(ht.mean), tHit: r3(ht.t), x: r6(xg), xNet: r6(xt.mean), tX: r3(xt.t) };
  });
}

const hitPass = (hf) => hf.hit != null && hf.hit > 0 && hf.tHit != null && hf.tHit >= WL.passT;
const results = HS.map((h, k) => {
  const rows = scoreDates(k, null);
  const [early, late] = halves(rows, h);
  const [pe, pl] = halves(scoreDates(k, W.W_SEED + k), h);
  const placeboPasses = hitPass(pe) && hitPass(pl);
  const fails = [];
  for (const [nm, hf] of [["early", early], ["late", late]]) {
    if (!hitPass(hf)) fails.push(`${nm} half: direction hit over the base rate ${hf.hit == null ? "–" : `${(hf.hit * 100).toFixed(2)} points`} (t ${hf.tHit ?? "–"}; needs above 0 with t >= 2)`);
    if (!(hf.xNet != null && hf.xNet > 0)) fails.push(`${nm} half: called side ${hf.xNet == null ? "–" : `${(hf.xNet * 100).toFixed(2)}%`} against the same-day average after the 0.5% cost`);
  }
  const verdict = placeboPasses ? "void" : rows.length < WL.minDates ? "too few to tell" : fails.length ? "did not pass" : "passed";
  const why = verdict === "passed" ? "Every part of the rule met." : verdict === "void" ? "The placebo (leans shuffled within each date) met the rule." : verdict === "too few to tell" ? `Only ${rows.length} qualifying dates (60 needed).` : fails.join("; ");
  const newest = weightsAt(CUTOFF, k, true);
  log(`h${h}: ${verdict} — ${why}`);
  log(`  early ${JSON.stringify(early)}`);
  log(`  late  ${JSON.stringify(late)}`);
  log(`  placebo ${JSON.stringify({ pe: [pe.hit, pe.tHit], pl: [pl.hit, pl.tHit] })}`);
  log(`  weights ${JSON.stringify(newest.w)}`);
  return {
    h,
    dates: rows.length,
    calledPerDate: r3(meanOf(rows.map((r) => r.n))),
    upShare: r6(meanOf(rows.map((r) => r.upShare))),
    early,
    late,
    placebo: { early: { hit: pe.hit, t: pe.tHit }, late: { hit: pl.hit, t: pl.tHit }, passes: placeboPasses },
    verdict,
    why,
    weights: newest.w,
    weightsAsOf: CUTOFF,
  };
});

const passed = results.filter((r) => r.verdict === "passed");
const fileVerdict = passed.length === results.length ? "passed" : passed.length ? "passed in part" : results.every((r) => r.verdict === "too few to tell") ? "too few to tell" : results.every((r) => r.verdict === "void") ? "void" : "did not pass";
const out = {
  registerId: ID,
  status: "scored",
  generatedAt: new Date().toISOString(),
  entrySha256,
  verdict: fileVerdict,
  headline: `The Drivers lean, each reading weighted by its own earlier record, on ${dates.length} sample dates (${dates[0]?.day ?? "–"} to ${dates[dates.length - 1]?.day ?? "–"}): ${results.map((r) => `${r.h} sessions ${r.verdict}`).join(", ")}. Verdict: ${fileVerdict}.`,
  coverage: { from: dates[0]?.day ?? null, to: CUTOFF, datesUsed: dates.length, stocks: stocks.length, splitFiles },
  horizons: results,
  caveats: [
    "Today's listings only (survivorship): companies that failed or were delisted are missing.",
    "Sector from today's classification; split files cover about 1,600 symbols.",
    "Options, analyst, insider, dilution, filings and headline readings have no free history here and are never in the lean.",
    "A flat 0.5% round-trip cost; 20-session windows overlap and are corrected only approximately (Newey-West, 3 lags).",
    "Found after scoring, not changed: the registered direction measure takes the base rate of a down call as 1 - (share up), so a flat close (no change) counts as a miss for the call but as a hit for the base rate. That pulls the measure slightly below 0 even for shuffled leans (the placebo shows it). The verdict does not rest on it: the called side also trailed the same-day average after the 0.5% cost in every half at both horizons.",
  ],
};
const header = `// Generated by scripts/backtest-drivers-weighted.mjs. Do not edit by hand.\n// Register entry ${ID}: the Drivers lean, each reading weighted by its own earlier record, 2022-2026, today's listings only.\nimport type { WeightedHistory } from "./drivers-weighted.ts";\n\n`;
writeFileSync(OUT, `${header}export const driversWeightedHistory: WeightedHistory = ${JSON.stringify(out, null, 1)};\n`);
log(out.headline);
log(`wrote ${OUT}`);
