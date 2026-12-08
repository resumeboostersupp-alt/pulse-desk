// Register entry 2026-12-07-squeeze-rebuilt-placebo-v2 (registered before this script existed): the rebuilt squeeze
// score's likely group against random groups of the SAME SIZE from the same date (outcomes shuffled among each date's
// predicted stocks), a placebo that can fire. The old entry's placebo (parts shuffled, model refitted) left the model
// with nothing to learn, so it never formed a likely group and its statistic was empty. Rows, walk-forward predictions
// and likely groups are rebuilt by the old script's own exported helpers from the same caches; no new read.
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-squeeze-rebuilt-placebo.mjs
//
// Writes data/cache/mathfix-a/squeeze-rebuilt-placebo-v2.json (raw, before the round's Benjamini-Hochberg step);
// scripts/mathfix-a-round.mjs then writes src/lib/mathfix-a-results.ts. Refuses to score if the register entry changed
// since its hash was recorded at registration (data/cache/register-hash-<id>.json).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as Q from "../src/lib/squeeze.ts";
import * as R from "../src/lib/squeeze-rebuilt.ts";
import { loadStocks, norm } from "./backtest-squeeze.mjs";
import { buildObs, halfPass, halvesOf, loadSv, monthlyBrierGain, nwT, perDate, walk } from "./backtest-squeeze-rebuilt.mjs";

const ID = "2026-12-07-squeeze-rebuilt-placebo-v2";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const FINRA_DIR = `${CACHE}explosive/finra/`;
const L = R.R_LINES;
const RULE = Object.freeze({ perms: 2000, seed: 20261209, pMax: 0.025 });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

function guard() {
  const e = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries.find((x) => x.id === ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  const f = `${CACHE}register-hash-${ID}.json`;
  if (!existsSync(f)) throw new Error(`no registration hash at ${f}; refusing to score`);
  const stored = JSON.parse(readFileSync(f, "utf8"));
  if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since ${stored.at}; refusing to score`);
  return { hash, registeredHashAt: stored.at };
}

/**
 * The permutation placebo. `days`: per qualifying date (in order) the outcome values of every predicted eligible stock
 * (`ys`, 0/1) and the likely group's size `n`. Each permutation draws, for every date, `n` of the date's outcomes at
 * random without replacement (the same as shuffling outcomes among the date's stocks and reading the likely group's
 * places), so E_d* = the drawn mean - the date's all-stock mean. S* = min over the two halves of the Newey-West t.
 * Returns the S* values and each half's permutation mean of mean E_d.
 */
export function permute(days, perms, seed, lags) {
  const rnd = Q.mulberry32(seed);
  const h = Math.floor(days.length / 2);
  const all = days.map((d) => d.ys.reduce((a, y) => a + y, 0) / d.ys.length);
  const work = days.map((d) => Float64Array.from(d.ys));
  const S = new Float64Array(perms);
  let m0 = 0;
  let m1 = 0;
  for (let p = 0; p < perms; p++) {
    const e = new Array(days.length);
    for (let k = 0; k < days.length; k++) {
      const a = work[k];
      const n = days[k].n;
      let s = 0;
      for (let i = 0; i < n; i++) {
        const r = i + Math.floor(rnd() * (a.length - i));
        const tmp = a[i];
        a[i] = a[r];
        a[r] = tmp;
        s += a[i];
      }
      e[k] = s / n - all[k];
    }
    const t0 = nwT(e.slice(0, h), lags);
    const t1 = nwT(e.slice(h), lags);
    m0 += t0.mean ?? 0;
    m1 += t1.mean ?? 0;
    S[p] = Math.min(t0.t ?? -Infinity, t1.t ?? -Infinity);
  }
  return { S, meanE: [m0 / perms, m1 / perms] };
}

export const permP = (S, observed) => {
  let ge = 0;
  for (const s of S) if (s >= observed) ge++;
  return (1 + ge) / (1 + S.length);
};

function main() {
  const { hash, registeredHashAt } = guard();
  const reports = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [norm(k), v]));
  const { byDay: sv } = loadSv();
  const { stocks } = loadStocks();
  const { obs } = buildObs(stocks, reports, sv);
  obs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sym < b.sym ? -1 : 1));
  const months = [...new Set(obs.map((o) => o.month))].sort();
  let firstIdx = months.length;
  for (let mi = 0; mi < months.length; mi++) {
    const earlier = new Set(obs.filter((o) => o.month < months[mi] && o.exit < `${months[mi]}-01`).map((o) => o.month));
    if (earlier.size >= L.minTrainMonths) {
      firstIdx = mi;
      break;
    }
  }
  const w = walk(obs, obs.map((o) => o.x), months, firstIdx);
  const dates = perDate(obs, w.pred, w.base);
  const [early, late] = halvesOf(dates, monthlyBrierGain(obs, w.pred, w.base));
  log(`rows ${obs.length}; dates ${dates.length}; early t ${early.t}, late t ${late.t}`);
  // Per qualifying date: every predicted eligible row's outcome and the likely group's size.
  const byDay = new Map();
  for (let j = 0; j < obs.length; j++) if (Number.isFinite(w.pred[j])) byDay.set(obs[j].day, [...(byDay.get(obs[j].day) ?? []), j]);
  const daysUp = dates.map((d) => ({ n: d.n, ys: byDay.get(d.day).map((j) => obs[j].y) }));
  const daysDown = dates.map((d) => ({ n: d.n, ys: byDay.get(d.day).map((j) => obs[j].down) }));
  const S = Math.min(early.t ?? -Infinity, late.t ?? -Infinity);
  const up = permute(daysUp, RULE.perms, RULE.seed, L.nwLags);
  const p = permP(up.S, S);
  // DOWN25_10, reported: the observed statistic from the same likely groups.
  const eDown = dates.map((d) => d.ld - d.ad);
  const h = Math.floor(dates.length / 2);
  const Sd = Math.min(nwT(eDown.slice(0, h), L.nwLags).t ?? -Infinity, nwT(eDown.slice(h), L.nwLags).t ?? -Infinity);
  const down = permute(daysDown, RULE.perms, RULE.seed + 1, L.nwLags);
  const pDown = permP(down.S, Sd);
  const sorted = [...up.S].sort((a, b) => a - b);
  const q975 = sorted[Math.floor(0.975 * (sorted.length - 1))];
  const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
  const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
  const enough = dates.length >= L.minDates;
  const brierOk = [early, late].every((x) => x.brierGain != null && x.brierGain > 0);
  const preBh = !enough ? "too few to tell" : halfPass(early) && halfPass(late) && brierOk && p <= RULE.pMax ? "passes before BH" : "did not pass";
  const res = {
    registerId: ID,
    entrySha256: hash,
    registeredHashAt,
    generatedAt: new Date().toISOString(),
    rule: RULE,
    rows: obs.length,
    dates: dates.length,
    early,
    late,
    S: r3(S),
    perm: { q975: r3(q975), meanE: up.meanE.map(r6) },
    p: r6(p),
    down: { S: r3(Sd), p: r6(pDown), meanE: down.meanE.map(r6) },
    preBh,
  };
  mkdirSync(`${CACHE}mathfix-a`, { recursive: true });
  writeFileSync(`${CACHE}mathfix-a/squeeze-rebuilt-placebo-v2.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
