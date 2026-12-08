// The rebuilt squeeze score's history test, registered 2026-12-07 in research/register.json as
// 2026-12-07-squeeze-rebuilt-history (before this script existed). Writes src/lib/squeeze-rebuilt-results.ts.
// Reads only caches: the FINRA short-interest reports and daily bars the v1 test read (its loaders are imported, so
// rows are built by the very same code), and the FINRA daily short-sale volume files fetched once by
// scripts/fetch-finra-shortvol-history.mjs. Every definition is in the entry and in src/lib/squeeze-rebuilt.ts.
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-squeeze-rebuilt.mjs
//
// Choices the entry left to the script, fixed before any outcome was computed:
// - "Training rows' share with the label" counts rows whose outcome window ended before the month (as squeeze-v2).
// - Halves split the qualifying dates by count (first floor(n/2) dates EARLY), not by month.
// - The Brier gain per half is the mean of monthly mean gains over the months whose dates fall in that half.
// - (2026-12-08) The helpers below are exported, unchanged, for scripts/backtest-squeeze-rebuilt-placebo.mjs.
// - The entry's SHA-256 is written to data/cache/squeeze/register-hash-rebuilt.json at the first scoring run; a later
//   run with a different entry refuses to score.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { previousSession } from "../src/lib/nyse-calendar.ts";
import * as Q from "../src/lib/squeeze.ts";
import * as V from "../src/lib/squeeze-v2.ts";
import * as R from "../src/lib/squeeze-rebuilt.ts";
import { CUTOFF, PUBLISH_LAG, addSessions, eligible, loadStocks, norm } from "./backtest-squeeze.mjs";

const ID = R.REBUILT_ID;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const SQDIR = `${CACHE}squeeze/`;
const FINRA_DIR = `${CACHE}explosive/finra/`;
const SV_DIR = `${CACHE}squeeze-shortvol/`;
const OUT = at("../src/lib/squeeze-rebuilt-results.ts");
const L = R.R_LINES;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(SQDIR, { recursive: true });
  const f = `${SQDIR}register-hash-rebuilt.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id: ID, hash }));
  return hash;
}

const prevDays = (t, n) => {
  const out = [];
  let d = t;
  for (let k = 0; k < n; k++) {
    d = previousSession(d);
    out.push(d);
  }
  return out;
};

export function loadSv() {
  const byDay = new Map();
  if (!existsSync(SV_DIR)) return { byDay, files: 0 };
  let files = 0;
  for (const f of readdirSync(SV_DIR)) {
    if (!/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) continue;
    const j = JSON.parse(readFileSync(SV_DIR + f, "utf8"));
    byDay.set(j.day, j.rows);
    if (j.rows) files++;
  }
  return { byDay, files };
}

export function buildObs(stocks, reports, sv) {
  const obs = [];
  let formations = 0;
  let svRead = 0;
  for (const rep of reports) {
    const t = addSessions(rep.date, PUBLISH_LAG);
    if (t > CUTOFF) continue;
    const ranked = [];
    for (const s of stocks) {
      const i = s.idx.get(t);
      if (i == null || !eligible(s, i) || i + L.h >= s.b.close.length) continue;
      const row = rep.rows[s.sym];
      const dtc = row ? row[3] : null;
      if (dtc == null || !(dtc >= 0) || dtc >= 999.99) continue;
      ranked.push({ s, i, dtc });
    }
    if (ranked.length < 100) continue;
    formations++;
    const ranks = Q.percentileRanks(ranked.map((x) => x.dtc));
    const store = R.storeOf(prevDays(t, V.SV_DAYS).map((d) => ({ day: d, rows: sv.get(d) ?? null })).filter((d) => sv.has(d.day)));
    ranked.forEach((x, k) => {
      const { s, i } = x;
      const c = s.b.close;
      const { parts } = R.rebuiltParts({ dtcRank: ranks[k], sv: V.shortVolTrend(s.sym, store), brk20: V.brk20At(c, s.b.volume, i) === true, rvol2in5: Q.rvol2Within5(s.b.volume, i) === true });
      if (!parts) return;
      if (!parts.svMissing) svRead++;
      const y = R.upNetAt(c, i);
      const down = R.downAt(c, i);
      if (y == null || down == null) return;
      obs.push({ sym: s.sym, day: t, month: t.slice(0, 7), x: R.rVector(parts), y, down, exit: s.b.days[i + L.h] });
    });
  }
  return { obs, formations, svRead };
}

/** Walk-forward: per month M, fit on rows of earlier months whose window ended before M. Returns predictions and base rates. */
export function walk(obs, xs, months, firstIdx) {
  const pred = new Float64Array(obs.length).fill(Number.NaN);
  const base = new Float64Array(obs.length).fill(Number.NaN);
  const ys = obs.map((o) => o.y);
  let last = null;
  for (let mi = firstIdx; mi < months.length; mi++) {
    const M = months[mi];
    const start = `${M}-01`;
    const keep = (j) => obs[j].month < M && obs[j].exit < start;
    const groups = V.groupRows(xs, ys, keep);
    const fit = V.fitLogisticMulti(groups);
    const n = groups.reduce((s, g) => s + g.n, 0);
    const yy = groups.reduce((s, g) => s + g.y, 0);
    const br = n ? yy / n : Number.NaN;
    last = { month: M, a: fit.a, w: fit.w, base: br };
    for (let j = 0; j < obs.length; j++) if (obs[j].month === M) {
      pred[j] = V.predict(fit, xs[j]);
      base[j] = br;
    }
  }
  return { pred, base, last };
}

export function nwT(xs, lags) {
  const n = xs.length;
  if (n < 3) return { mean: n ? Q.meanOf(xs) : null, t: null };
  const m = xs.reduce((a, x) => a + x, 0) / n;
  const se = Q.nwSe(xs, lags);
  return { mean: m, t: se ? m / se : null };
}

/** Per qualifying date: E_d, the likely group's and everyone's hit rates, and the down rates. */
export function perDate(obs, pred, base) {
  const byDay = new Map();
  for (let j = 0; j < obs.length; j++) {
    if (!Number.isFinite(pred[j])) continue;
    const a = byDay.get(obs[j].day) ?? [];
    a.push(j);
    byDay.set(obs[j].day, a);
  }
  const out = [];
  for (const day of [...byDay.keys()].sort()) {
    const ids = byDay.get(day);
    const likely = ids.filter((j) => pred[j] >= L.likelyX * base[j]);
    if (likely.length < L.minLikely) continue;
    const rate = (xs, f) => xs.reduce((s, j) => s + f(obs[j]), 0) / xs.length;
    const lr = rate(likely, (o) => o.y);
    const ar = rate(ids, (o) => o.y);
    out.push({ day, month: day.slice(0, 7), e: lr - ar, n: likely.length, lr, ar, ld: rate(likely, (o) => o.down), ad: rate(ids, (o) => o.down) });
  }
  return out;
}

export function monthlyBrierGain(obs, pred, base) {
  const by = new Map();
  for (let j = 0; j < obs.length; j++) {
    if (!Number.isFinite(pred[j])) continue;
    const g = Q.brier(base[j], obs[j].y) - Q.brier(pred[j], obs[j].y);
    const a = by.get(obs[j].month) ?? { s: 0, n: 0 };
    a.s += g;
    a.n++;
    by.set(obs[j].month, a);
  }
  return new Map([...by].map(([m, a]) => [m, a.s / a.n]));
}

export function halvesOf(dates, gains) {
  const h = Math.floor(dates.length / 2);
  const parts = [dates.slice(0, h), dates.slice(h)];
  return parts.map((ds) => {
    const es = ds.map((d) => d.e);
    const st = nwT(es, L.nwLags);
    const ms = [...new Set(ds.map((d) => d.month))];
    const gs = ms.map((m) => gains.get(m)).filter((x) => x != null && Number.isFinite(x));
    return {
      from: ds[0]?.day ?? null,
      to: ds[ds.length - 1]?.day ?? null,
      dates: ds.length,
      meanE: r6(st.mean),
      t: r3(st.t),
      likelyRate: r6(Q.meanOf(ds.map((d) => d.lr))),
      allRate: r6(Q.meanOf(ds.map((d) => d.ar))),
      brierGain: r6(Q.meanOf(gs)),
      months: ms.length,
    };
  });
}

function shuffled(obs, xs, seed) {
  const rnd = Q.mulberry32(seed);
  const out = xs.slice();
  const byDay = new Map();
  obs.forEach((o, j) => byDay.set(o.day, [...(byDay.get(o.day) ?? []), j]));
  for (const day of [...byDay.keys()].sort()) {
    const ids = byDay.get(day);
    const vals = ids.map((j) => xs[j]);
    for (let i = vals.length - 1; i > 0; i--) {
      const r = Math.floor(rnd() * (i + 1));
      [vals[i], vals[r]] = [vals[r], vals[i]];
    }
    ids.forEach((j, q) => (out[j] = vals[q]));
  }
  return out;
}

export const halfPass = (h) => h.meanE != null && h.meanE > 0 && h.t != null && h.t >= L.passT;

async function main() {
  const hash = guard();
  const refusal = existsSync(`${SV_DIR}refusal.json`) ? readFileSync(`${SV_DIR}refusal.json`, "utf8") : null;
  const reports = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [norm(k), v]));
  const { byDay: sv, files } = loadSv();
  log(`FINRA reports ${reports.length}; short-volume files ${files} (${sv.size} days)${refusal ? `; REFUSAL ${refusal}` : ""}`);
  const { listed, stocks } = loadStocks();
  log(`stocks ${stocks.length} of ${listed}`);
  const { obs, formations, svRead } = buildObs(stocks, reports, sv);
  obs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  log(`stock-dates ${obs.length} on ${formations} formations; short volume read on ${svRead}`);
  const months = [...new Set(obs.map((o) => o.month))].sort();
  let firstIdx = months.length;
  for (let mi = 0; mi < months.length; mi++) {
    const earlier = new Set(obs.filter((o) => o.month < months[mi] && o.exit < `${months[mi]}-01`).map((o) => o.month));
    if (earlier.size >= L.minTrainMonths) {
      firstIdx = mi;
      break;
    }
  }
  const xs = obs.map((o) => o.x);
  const w = walk(obs, xs, months, firstIdx);
  const dates = perDate(obs, w.pred, w.base);
  const gains = monthlyBrierGain(obs, w.pred, w.base);
  const [early, late] = halvesOf(dates, gains);
  const pw = walk(obs, shuffled(obs, xs, R.R_SEED), months, firstIdx);
  const [pe, pl] = halvesOf(perDate(obs, pw.pred, pw.base), monthlyBrierGain(obs, pw.pred, pw.base));
  const placeboPasses = halfPass(pe) && halfPass(pl);
  let verdict;
  const fails = [];
  if (placeboPasses) verdict = "void";
  else if (dates.length < L.minDates) verdict = "too few to tell";
  else {
    for (const [nm, h] of [["early", early], ["late", late]]) {
      if (!halfPass(h)) fails.push(`${nm} half: likely-group excess ${h.meanE == null ? "–" : `${(h.meanE * 100).toFixed(2)} points`} (t ${h.t ?? "–"}; needs above 0 with t >= 2)`);
      if (!(h.brierGain != null && h.brierGain > 0)) fails.push(`${nm} half: no Brier gain over the base rate (${h.brierGain ?? "–"})`);
    }
    verdict = fails.length ? "did not pass" : "passed";
  }
  const why = verdict === "passed" ? "Every part of the rule met." : verdict === "void" ? "The placebo (parts shuffled within each date) met the rule." : verdict === "too few to tell" ? `Only ${dates.length} qualifying dates (40 needed).` : fails.join("; ");
  const mean = (f) => r6(Q.meanOf(dates.map(f)));
  const pc = (x) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
  const likely = { perDate: r3(Q.meanOf(dates.map((d) => d.n))), upRate: mean((d) => d.lr), allUpRate: mean((d) => d.ar), downRate: mean((d) => d.ld), allDownRate: mean((d) => d.ad) };
  const headline = `Rebuilt squeeze score, walk-forward on ${obs.length.toLocaleString("en-US")} stock-dates (${months[firstIdx] ?? "–"} to ${months[months.length - 1] ?? "–"} predicted, ${dates.length} dates with a likely group): ${verdict.toUpperCase()}.`;
  const answer = `Stocks it called likely reached +25% within 10 sessions after costs ${pc(likely.upRate)} of the time against ${pc(likely.allUpRate)} for all stocks on the same dates (early half ${pc(early.likelyRate)} vs ${pc(early.allRate)}, t ${early.t ?? "–"}; late half ${pc(late.likelyRate)} vs ${pc(late.allRate)}, t ${late.t ?? "–"}). They also fell 25% ${pc(likely.downRate)} of the time against ${pc(likely.allDownRate)}: bigger moves both ways.`;
  const out = {
    registerId: ID,
    status: "scored",
    generatedAt: new Date().toISOString(),
    entrySha256: hash,
    verdict,
    headline,
    answer,
    coverage: { stockDates: obs.length, distinct: new Set(obs.map((o) => o.sym)).size, formations, from: obs[0]?.day ?? null, to: obs[obs.length - 1]?.day ?? null, predictedFrom: months[firstIdx] ?? null, predictedTo: months[months.length - 1] ?? null, svRead: r6(obs.length ? svRead / obs.length : null), files, refusal },
    early,
    late,
    placebo: { early: { meanE: pe.meanE, t: pe.t }, late: { meanE: pl.meanE, t: pl.t }, passes: placeboPasses },
    likely,
    fit: w.last ? { month: w.last.month, a: r6(w.last.a), w: w.last.w.map((x) => r6(x)), base: r6(w.last.base) } : null,
    why,
    caveats: [
      "Today's listings only (companies that failed or were bought in the five years are missing), which flatters long figures.",
      "Closes only: an intraday spike that closed lower does not count.",
      "One usable date per FINRA report (8 sessions after settlement); live, the score is read every session on the newest report.",
      "History reads the 20 short-volume files before the date; live reads the newest 20 stored, which can include the session itself.",
      "Short interest as a share of shares outstanding is not in the score: no point-in-time share counts here.",
      "Five years at most: one market cycle.",
    ],
  };
  const header =
    "// Generated by scripts/backtest-squeeze-rebuilt.mjs. Do not edit by hand.\n" +
    `// Register entry ${ID}: the rebuilt squeeze score's likely group against all stocks, +25% in 10 sessions after a cost.\n` +
    "// Descriptive statistics of past moves. A call is shown as tested only if the verdict is passed. Not advice.\n" +
    'import type { RebuiltHistory } from "./squeeze-rebuilt.ts";\n\n';
  writeFileSync(OUT, `${header}export const squeezeRebuiltHistory: RebuiltHistory = ${JSON.stringify(out, null, 1)};\n`);
  log(headline);
  log(answer);
  log(why);
  log("placebo", JSON.stringify(out.placebo));
  log("fit", JSON.stringify(out.fit));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
