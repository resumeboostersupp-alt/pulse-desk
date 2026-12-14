// Scores research/register.json 2026-12-14-m7-cheap-arms-vol-matched (models7 audit G1): the two Under $10 arms,
// measured from the next open with price-band costs (2026-12-14-m6-next-open-rescore), against cheap stocks of the SAME
// recent volatility on the same day. Group, arms and first-flag rule from src/lib/cheap-screen.ts; bars, outcome and
// costs from scripts/backtest-m6-next-open.mjs (imported, never copied). Meant for the models7 GitHub Actions job,
// never the builders' Mac:
//
//   M6_CACHE=<dir> node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-m7-vol-matched.mjs <out.json>
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ARMS, flagHistory, halfCut, mulberry32 } from "../src/lib/cheap-screen.ts";
import { benjaminiHochberg, normCdf } from "../src/lib/harness.ts";
import { m6NextOpenResults } from "../src/lib/m6-next-open-results.ts";
import { costAt, nextOpenOutcome, parseWithOpens } from "./backtest-m6-next-open.mjs";

export const ID = "2026-12-14-m7-cheap-arms-vol-matched";
export const SEED = 20261214;
export const BOOT = 1000;
export const PLACEBO = 200;
export const TENTHS = 10;
export const MIN_DAY = 20;
export const VOL_N = 20;
export const BAR = { jump: 2.3, ret: 2.0, beat: 0.95, broken: 0.1, harness: 0.002 };

/** Sample sd of the VOL_N daily log returns of closes i-VOL_N..i (known at the close of i), or null. */
export function vol20(closes, i) {
  if (i < VOL_N) return null;
  const r = [];
  for (let k = i - VOL_N + 1; k <= i; k++) {
    const a = closes[k - 1], b = closes[k];
    if (!(a > 0) || !(b > 0)) return null;
    r.push(Math.log(b / a));
  }
  const m = r.reduce((s, x) => s + x, 0) / r.length;
  return Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / (r.length - 1));
}

/** Tenths by volatility rank within one day (rank 0 = calmest): floor(10 x rank / n). Pure; ties broken by symbol. */
export function tenths(rows) {
  const sorted = [...rows].sort((a, b) => a.vol - b.vol || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0));
  const out = new Map();
  sorted.forEach((r, k) => out.set(r.symbol, Math.floor((TENTHS * k) / sorted.length)));
  return out;
}

/** Leave-one-out matched excess of one member against the other members of its cell, or null if it is alone. */
export function matched(own, cell) {
  const n = cell.n - 1;
  if (n < 1) return null;
  return {
    jump: (own.jump ? 1 : 0) - (cell.j - (own.jump ? 1 : 0)) / n,
    drop: (own.drop ? 1 : 0) - (cell.d - (own.drop ? 1 : 0)) / n,
    r1: own.r1 - (cell.r1 - own.r1) / n,
    r2: own.r2 - (cell.r2 - own.r2) / n,
  };
}

const KEYS = ["jump", "drop", "r1", "r2"];
/** Month sums of matched excesses: month -> { n, jump, drop, r1, r2 }. */
export function months(rows) {
  const m = new Map();
  for (const x of rows) {
    const k = x.day.slice(0, 7);
    const c = m.get(k) ?? { n: 0, jump: 0, drop: 0, r1: 0, r2: 0 };
    c.n++;
    for (const key of KEYS) c[key] += x[key];
    m.set(k, c);
  }
  return m;
}

/** Flag-weighted means with month-block bootstrap SEs (resampling whole months). */
export function blockStats(rows, rng, draws = BOOT) {
  const cells = months(rows);
  const list = [...cells.keys()].sort();
  const tot = (pick) => {
    const t = { n: 0, jump: 0, drop: 0, r1: 0, r2: 0 };
    for (const k of pick) {
      const c = cells.get(k);
      t.n += c.n;
      for (const key of KEYS) t[key] += c[key];
    }
    return t;
  };
  const all = tot(list);
  const mean = Object.fromEntries(KEYS.map((k) => [k, all.n ? all[k] / all.n : null]));
  const boots = Object.fromEntries(KEYS.map((k) => [k, []]));
  if (list.length >= 2 && all.n) {
    const pick = new Array(list.length);
    for (let d = 0; d < draws; d++) {
      for (let k = 0; k < list.length; k++) pick[k] = list[Math.floor(rng() * list.length)];
      const t = tot(pick);
      if (!t.n) continue;
      for (const key of KEYS) boots[key].push(t[key] / t.n);
    }
  }
  const sd = (xs) => {
    if (xs.length < 2) return null;
    const m = xs.reduce((s, x) => s + x, 0) / xs.length;
    return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
  };
  const se = Object.fromEntries(KEYS.map((k) => [k, sd(boots[k])]));
  const z = Object.fromEntries(KEYS.map((k) => [k, mean[k] != null && se[k] ? mean[k] / se[k] : null]));
  return { n: all.n, months: list.length, mean, se, z };
}

/** Whole-record mean r1 with the single best month (largest summed r1) left out. */
export function withoutBestMonth(rows) {
  const cells = months(rows);
  let best = null;
  for (const [k, c] of cells) if (!best || c.r1 > cells.get(best).r1) best = k;
  let n = 0, s = 0, total = 0;
  for (const [k, c] of cells) {
    total += c.r1;
    if (k === best) continue;
    n += c.n;
    s += c.r1;
  }
  return { month: best, mean: n ? s / n : null, share: best && total ? cells.get(best).r1 / total : null };
}

/** The whole score of one set of matched rows: halves, whole, bars. */
export function scoreRows(rows, cut, rng) {
  const first = blockStats(rows.filter((x) => x.day < cut), rng);
  const second = blockStats(rows.filter((x) => x.day >= cut), rng);
  const whole = blockStats(rows, rng);
  const jumpBar = first.z.jump != null && second.z.jump != null && first.z.jump >= BAR.jump && second.z.jump >= BAR.jump;
  return { first, second, whole, jumpBar };
}

const at = (p) => fileURLToPath(new URL(p, import.meta.url));

function main() {
  const CACHE = (process.env.M6_CACHE ?? at("../data/cache")).replace(/\/?$/, "/");
  const OUT = process.argv[2] ?? "m7-vol-matched-results.json";
  const entry = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries.find((e) => e.id === ID);
  if (!entry) throw new Error("register entry missing; refusing to score");
  const registerHash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
  const files = readdirSync(CACHE).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f)).sort();
  const dataHash = createHash("sha256").update(files.map((f) => `${f}:${statSync(CACHE + f).size}`).join("\n")).digest("hex");
  const series = new Map();
  for (const f of files) {
    try {
      const b = parseWithOpens(JSON.parse(readFileSync(CACHE + f, "utf8")));
      if (b.closes.length >= 63) series.set(f.slice("cheap-stocks-yahoo-".length, -".json".length), b);
    } catch {
      /* unreadable: left out */
    }
  }
  const { groupByDay, flags } = flagHistory(series);

  // Per day: members with an outcome and a volatility, their tenth, and per-cell sums.
  const byDay = new Map(); // day -> { members: Map(symbol -> row), cells: Map(tenth -> cell), pools: Map(tenth -> rows) }
  let baseRows = 0;
  for (const [day, members] of groupByDay) {
    const rows = [];
    for (const m of members) {
      const bars = series.get(m.symbol);
      const o = nextOpenOutcome(bars, m.i, 1);
      if (!o) continue;
      const v = vol20(bars.closes, m.i);
      if (v == null) continue;
      const entryPx = bars.opens[m.i + 1];
      rows.push({ symbol: m.symbol, day, vol: v, jump: o.jump, drop: o.drop, r1: o.ret, r2: o.ret - costAt(entryPx) });
    }
    if (rows.length < MIN_DAY) continue;
    const t = tenths(rows);
    const cells = new Map();
    const pools = new Map();
    const memberMap = new Map();
    for (const r of rows) {
      r.tenth = t.get(r.symbol);
      memberMap.set(r.symbol, r);
      const c = cells.get(r.tenth) ?? { n: 0, j: 0, d: 0, r1: 0, r2: 0 };
      c.n++;
      c.j += r.jump ? 1 : 0;
      c.d += r.drop ? 1 : 0;
      c.r1 += r.r1;
      c.r2 += r.r2;
      cells.set(r.tenth, c);
      const p = pools.get(r.tenth) ?? [];
      p.push(r);
      pools.set(r.tenth, p);
    }
    byDay.set(day, { members: memberMap, cells, pools });
    baseRows += rows.length;
  }
  const cut = halfCut([...byDay.keys()]);
  const rng = mulberry32(SEED);

  const arms = ARMS.map((arm) => {
    let unmatchedN = 0, unmatchedJumps = 0, droppedNoVol = 0, droppedCell = 0;
    const rows = [];
    const tenthShare = new Array(TENTHS).fill(0);
    const counts = new Map(); // day|tenth -> k
    for (const f of flags[arm.id]) {
      const bars = series.get(f.symbol);
      const o = nextOpenOutcome(bars, f.i, 1);
      if (!o) continue;
      unmatchedN++;
      if (o.jump) unmatchedJumps++;
      const d = byDay.get(f.day);
      const own = d?.members.get(f.symbol);
      if (!own) {
        droppedNoVol++;
        continue;
      }
      const ex = matched(own, d.cells.get(own.tenth));
      if (!ex) {
        droppedCell++;
        continue;
      }
      rows.push({ day: f.day, ...ex });
      tenthShare[own.tenth]++;
      const key = `${f.day}|${own.tenth}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const scored = scoreRows(rows, cut, rng);
    const best = withoutBestMonth(rows);
    // Placebo: as many random members per day and tenth as the arm flagged there.
    const pj = [], pr = [];
    let cleared = 0;
    for (let k = 0; k < PLACEBO; k++) {
      const sample = [];
      for (const [key, cnt] of counts) {
        const [day, tStr] = key.split("|");
        const d = byDay.get(day);
        const pool = d.pools.get(Number(tStr));
        const take = Math.min(cnt, pool.length);
        const idx = pool.map((_, j) => j);
        for (let j = 0; j < take; j++) {
          const r = j + Math.floor(rng() * (idx.length - j));
          [idx[j], idx[r]] = [idx[r], idx[j]];
          const own = pool[idx[j]];
          const ex = matched(own, d.cells.get(own.tenth));
          if (ex) sample.push({ day, ...ex });
        }
      }
      const s = scoreRows(sample, cut, rng);
      if (s.whole.mean.jump != null) pj.push(s.whole.mean.jump);
      if (s.whole.mean.r1 != null) pr.push(s.whole.mean.r1);
      if (s.jumpBar) cleared++;
    }
    const q95 = (xs) => {
      const a = [...xs].sort((x, y) => x - y);
      return a.length ? a[Math.min(a.length - 1, Math.ceil(BAR.beat * a.length) - 1)] : null;
    };
    const beat = (x, xs) => (x != null && xs.length ? xs.filter((y) => x > y).length / xs.length : null);
    const placebo = { draws: PLACEBO, jumpP95: q95(pj), retP95: q95(pr), jumpBeaten: beat(scored.whole.mean.jump, pj), retBeaten: beat(scored.whole.mean.r1, pr), cleared: cleared / PLACEBO, broken: cleared / PLACEBO > BAR.broken };
    const unmatchedRate = unmatchedN ? unmatchedJumps / unmatchedN : null;
    const m6 = m6NextOpenResults.oneX.arms.find((a) => a.id === arm.id)?.summary.flagged.jumpRate ?? null;
    const harnessOk = unmatchedRate != null && m6 != null && Math.abs(unmatchedRate - m6) <= BAR.harness;
    const jumpPass = scored.jumpBar && placebo.jumpBeaten != null && placebo.jumpBeaten >= BAR.beat;
    const retPass =
      scored.first.z.r1 != null && scored.second.z.r1 != null && scored.first.z.r1 >= BAR.ret && scored.second.z.r1 >= BAR.ret &&
      scored.whole.mean.r2 != null && scored.whole.mean.r2 > 0 &&
      best.mean != null && best.mean > 0 &&
      placebo.retBeaten != null && placebo.retBeaten >= BAR.beat;
    const voided = placebo.broken || !harnessOk;
    return {
      id: arm.id,
      label: arm.label,
      jumpVerdict: voided ? "VOID" : jumpPass ? "PASS ON HISTORY" : "NO EDGE",
      returnVerdict: voided ? "VOID" : retPass ? "PASS ON HISTORY" : "NO EDGE",
      kept: rows.length,
      droppedNoVol,
      droppedCell,
      unmatched: { n: unmatchedN, jumpRate: unmatchedRate, m6JumpRate: m6, harnessOk },
      first: scored.first,
      second: scored.second,
      whole: scored.whole,
      bestMonthOut: best,
      placebo,
      tenthShare: tenthShare.map((x) => (rows.length ? x / rows.length : null)),
    };
  });
  const cellsP = arms.flatMap((a) => [
    { cell: `${a.id} jump`, p: a.second.z.jump != null ? 1 - normCdf(a.second.z.jump) : 1 },
    { cell: `${a.id} return`, p: a.second.z.r1 != null ? 1 - normCdf(a.second.z.r1) : 1 },
  ]);
  const bh = benjaminiHochberg(cellsP.map((c) => c.p), 0.1);
  let commit = null;
  try {
    commit = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  } catch {
    commit = null;
  }
  const out = {
    registerId: ID,
    registerHash,
    data: { files: files.length, used: series.size, dataHash, baseRows, days: byDay.size },
    commit,
    ranAt: new Date().toISOString(),
    cut,
    costs: "under $5 2.0%, $5 to $10 1.0%, $10+ 0.3% round trip, by the next-open entry price; r2 = twice that",
    arms,
    laterHalfBh: cellsP.map((c, i) => ({ ...c, adjusted: bh.adjusted[i] })),
  };
  writeFileSync(OUT, JSON.stringify(out, null, 1));
  for (const a of arms) console.log(`arm ${a.id}: jump ${a.jumpVerdict} (matched ${a.whole.mean.jump}, z ${a.first.z.jump}/${a.second.z.jump}); return ${a.returnVerdict} (matched ${a.whole.mean.r1}, z ${a.first.z.r1}/${a.second.z.r1}); harness ${a.unmatched.harnessOk}`);
  console.log(`wrote ${OUT}`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) main();
