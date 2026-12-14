// Scores research/register.json 2026-12-14-m8-squeeze-rebuilt-vol-matched (models8 audit H1): the rebuilt squeeze
// score's LIKELY group (2026-12-07-squeeze-rebuilt-history, walk-forward) against stocks of the SAME recent volatility
// scored on the same date. Rows, fit, likely rule and qualifying dates come from scripts/backtest-squeeze-rebuilt.mjs and
// scripts/backtest-squeeze.mjs (imported); the statistics from scripts/backtest-m7-vol-matched.mjs (imported). The few
// driver lines of the parent's main() (report loading, row order, first predicted month) are repeated here, and the
// harness check (the parent's unmatched likely rate and date count, to the digit) proves they match. Meant for the
// models8 GitHub Actions job, never the builders' Mac:
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-m8-squeeze-vol-matched.mjs <out.json>
//
// The caches must sit at data/cache/ (the job decrypts them there).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mulberry32 } from "../src/lib/cheap-screen.ts";
import { benjaminiHochberg, normCdf } from "../src/lib/harness.ts";
import * as R from "../src/lib/squeeze-rebuilt.ts";
import { squeezeRebuiltHistory } from "../src/lib/squeeze-rebuilt-results.ts";
import { CUTOFF, loadStocks, norm } from "./backtest-squeeze.mjs";
import { buildObs, loadSv, perDate, walk } from "./backtest-squeeze-rebuilt.mjs";
import { costAt, parseWithOpens } from "./backtest-m6-next-open.mjs";
import { blockStats, withoutBestMonth } from "./backtest-m7-vol-matched.mjs";

export const ID = "2026-12-14-m8-squeeze-rebuilt-vol-matched";
export const SEED = 20261215;
export const PLACEBO = 200;
export const TENTHS = 10;
export const BAR = { jump: 2.3, ret: 2.0, beat: 0.95, broken: 0.1, harnessRate: 0.002, harnessDates: 89 };

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const L = R.R_LINES;

/** Tenths by volatility rank within one date (rank 0 = calmest; ties by symbol): floor(10 x rank / n). Pure. */
export function tenthsOf(rows) {
  const sorted = [...rows].sort((a, b) => a.vol - b.vol || (a.sym < b.sym ? -1 : a.sym > b.sym ? 1 : 0));
  const out = new Map();
  sorted.forEach((r, k) => out.set(r.sym, Math.floor((TENTHS * k) / sorted.length)));
  return out;
}

/**
 * Leave-one-out matched excess of one row against the other rows of its cell. JUMP and DROP use every row; RET uses
 * the rows with a next open only (the own row too). null fields where the cell has no other usable member.
 * cell = { n, j, d, rn, r1, r2 } (rn = rows with a RET).
 */
export function matchedRow(own, cell) {
  const n = cell.n - 1;
  const out = { jump: null, drop: null, r1: null, r2: null };
  if (n >= 1) {
    out.jump = (own.jump ? 1 : 0) - (cell.j - (own.jump ? 1 : 0)) / n;
    out.drop = (own.drop ? 1 : 0) - (cell.d - (own.drop ? 1 : 0)) / n;
  }
  if (own.r1 != null) {
    const m = cell.rn - 1;
    if (m >= 1) {
      out.r1 = own.r1 - (cell.r1 - own.r1) / m;
      out.r2 = own.r2 - (cell.r2 - own.r2) / m;
    }
  }
  return out;
}

/** Cell sums of a list of rows. */
export function cellOf(rows) {
  const c = { n: 0, j: 0, d: 0, rn: 0, r1: 0, r2: 0 };
  for (const r of rows) {
    c.n++;
    c.j += r.jump ? 1 : 0;
    c.d += r.drop ? 1 : 0;
    if (r.r1 != null) {
      c.rn++;
      c.r1 += r.r1;
      c.r2 += r.r2;
    }
  }
  return c;
}

/** Halves, whole and bar for one set of matched rows; JUMP/DROP and RET scored on their own row sets. */
export function scoreSet(rows, cut, rng) {
  const sizeRows = rows.filter((x) => x.jump != null).map((x) => ({ day: x.day, jump: x.jump, drop: x.drop, r1: 0, r2: 0 }));
  const retRows = rows.filter((x) => x.r1 != null).map((x) => ({ day: x.day, jump: 0, drop: 0, r1: x.r1, r2: x.r2 }));
  const part = (xs) => ({ first: blockStats(xs.filter((x) => x.day < cut), rng), second: blockStats(xs.filter((x) => x.day >= cut), rng), whole: blockStats(xs, rng) });
  const size = part(sizeRows);
  const ret = part(retRows);
  const z = (s, k) => s.z[k];
  const jumpBar = z(size.first, "jump") != null && z(size.second, "jump") != null && z(size.first, "jump") >= BAR.jump && z(size.second, "jump") >= BAR.jump;
  return { size, ret, jumpBar, best: withoutBestMonth(retRows) };
}

function main() {
  const OUT = process.argv[2] ?? "m8-squeeze-vol-matched-results.json";
  const entry = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries.find((e) => e.id === ID);
  if (!entry) throw new Error("register entry missing; refusing to score");
  const registerHash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");

  // The parent's inputs, loaded as its main() does.
  const FINRA_DIR = `${CACHE}explosive/finra/`;
  const reports = readdirSync(FINRA_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(FINRA_DIR + f, "utf8")));
  for (const r of reports) r.rows = Object.fromEntries(Object.entries(r.rows).map(([k, v]) => [norm(k), v]));
  const { byDay: sv, files: svFiles } = loadSv();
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

  // Harness: the parent's unmatched likely rate (mean over dates of the per-date likely rate) and date count.
  const unmatchedUp = dates.length ? dates.reduce((s, d) => s + d.lr, 0) / dates.length : null;
  const harnessOk = unmatchedUp != null && Math.abs(unmatchedUp - squeezeRebuiltHistory.likely.upRate) <= BAR.harnessRate && dates.length === BAR.harnessDates;

  // Next opens, read with the m6 parser (no fallback to the previous close), keyed by symbol and day.
  const opens = new Map();
  const files = readdirSync(CACHE).filter((f) => f.startsWith("cheap-stocks-yahoo-") && f.endsWith(".json")).sort();
  const dataHash = createHash("sha256").update(files.map((f) => `${f}:${statSync(CACHE + f).size}`).join("\n")).digest("hex");
  for (const f of files) {
    try {
      const b = parseWithOpens(JSON.parse(readFileSync(CACHE + f, "utf8")), CUTOFF);
      const m = new Map();
      b.days.forEach((d, k) => m.set(d, b.opens[k]));
      opens.set(norm(f.slice("cheap-stocks-yahoo-".length, -5)), m);
    } catch {
      /* unreadable: no RET for it */
    }
  }
  const bySym = new Map(stocks.map((s) => [s.sym, s]));

  // Per qualifying date: predicted rows with a volatility, their tenth, cells; the likely members.
  const qual = new Map(dates.map((d) => [d.day, d]));
  const perDay = new Map();
  let noVol = 0, noOpen = 0;
  for (let j = 0; j < obs.length; j++) {
    if (!Number.isFinite(w.pred[j])) continue;
    const o = obs[j];
    if (!qual.has(o.day)) continue;
    const s = bySym.get(o.sym);
    const i = s?.idx.get(o.day);
    const vol = i == null ? NaN : s.sig20[i];
    const likely = w.pred[j] >= L.likelyX * w.base[j];
    if (!Number.isFinite(vol)) {
      if (likely) noVol++;
      continue;
    }
    const nextDay = s.b.days[i + 1];
    const entryPx = nextDay ? opens.get(o.sym)?.get(nextDay) ?? null : null;
    const exitPx = s.b.close[i + L.h];
    let r1 = null, r2 = null;
    if (entryPx != null && entryPx > 0 && exitPx > 0) {
      r1 = exitPx / entryPx - 1 - costAt(entryPx);
      r2 = exitPx / entryPx - 1 - 2 * costAt(entryPx);
    } else if (likely) noOpen++;
    const d = perDay.get(o.day) ?? [];
    d.push({ sym: o.sym, day: o.day, vol, likely, jump: o.y === 1, drop: o.down === 1, r1, r2 });
    perDay.set(o.day, d);
  }
  const cellsByDay = new Map();
  const likelyRows = [];
  const tenthShare = new Array(TENTHS).fill(0);
  const counts = new Map();
  let emptyCell = 0;
  for (const [day, rows] of perDay) {
    const t = tenthsOf(rows);
    const pools = new Map();
    for (const r of rows) {
      r.tenth = t.get(r.sym);
      const p = pools.get(r.tenth) ?? [];
      p.push(r);
      pools.set(r.tenth, p);
    }
    const cells = new Map([...pools].map(([k, p]) => [k, cellOf(p)]));
    cellsByDay.set(day, { pools, cells });
    for (const r of rows) {
      if (!r.likely) continue;
      const ex = matchedRow(r, cells.get(r.tenth));
      if (ex.jump == null) {
        emptyCell++;
        continue;
      }
      likelyRows.push({ day, ...ex, raw: r });
      tenthShare[r.tenth]++;
      const key = `${day}|${r.tenth}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const sortedDays = dates.map((d) => d.day);
  const cut = sortedDays[Math.floor(sortedDays.length / 2)];
  const rng = mulberry32(SEED);
  const scored = scoreSet(likelyRows, cut, rng);

  // Unmatched (flag-weighted) for the report.
  const raw = likelyRows.map((x) => x.raw);
  const share = (xs, f) => (xs.length ? xs.filter(f).length / xs.length : null);
  const meanOf = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const allRows = [...perDay.values()].flat();
  const unmatched = {
    likely: { n: raw.length, jump: share(raw, (r) => r.jump), drop: share(raw, (r) => r.drop), r1: meanOf(raw.filter((r) => r.r1 != null).map((r) => r.r1)) },
    everyone: { n: allRows.length, jump: share(allRows, (r) => r.jump), drop: share(allRows, (r) => r.drop), r1: meanOf(allRows.filter((r) => r.r1 != null).map((r) => r.r1)) },
  };

  // Placebo: as many random predicted rows per date and tenth as the likely group had there.
  const pj = [], pr = [];
  let cleared = 0;
  for (let k = 0; k < PLACEBO; k++) {
    const sample = [];
    for (const [key, cnt] of counts) {
      const [day, tStr] = key.split("|");
      const { pools, cells } = cellsByDay.get(day);
      const pool = pools.get(Number(tStr));
      const take = Math.min(cnt, pool.length);
      const idx = pool.map((_, q) => q);
      for (let q = 0; q < take; q++) {
        const r = q + Math.floor(rng() * (idx.length - q));
        [idx[q], idx[r]] = [idx[r], idx[q]];
        const own = pool[idx[q]];
        const ex = matchedRow(own, cells.get(own.tenth));
        if (ex.jump != null) sample.push({ day, ...ex });
      }
    }
    const s = scoreSet(sample, cut, rng);
    if (s.size.whole.mean.jump != null) pj.push(s.size.whole.mean.jump);
    if (s.ret.whole.mean.r1 != null) pr.push(s.ret.whole.mean.r1);
    if (s.jumpBar) cleared++;
  }
  const q95 = (xs) => {
    const a = [...xs].sort((x, y) => x - y);
    return a.length ? a[Math.min(a.length - 1, Math.ceil(BAR.beat * a.length) - 1)] : null;
  };
  const beat = (x, xs) => (x != null && xs.length ? xs.filter((y) => x > y).length / xs.length : null);
  const placebo = { draws: PLACEBO, jumpP95: q95(pj), retP95: q95(pr), jumpBeaten: beat(scored.size.whole.mean.jump, pj), retBeaten: beat(scored.ret.whole.mean.r1, pr), cleared: cleared / PLACEBO };
  placebo.broken = placebo.cleared > BAR.broken;

  const S = scored;
  const jumpPass = S.jumpBar && placebo.jumpBeaten != null && placebo.jumpBeaten >= BAR.beat;
  const retPass =
    S.ret.first.z.r1 != null && S.ret.second.z.r1 != null && S.ret.first.z.r1 >= BAR.ret && S.ret.second.z.r1 >= BAR.ret &&
    S.ret.whole.mean.r2 != null && S.ret.whole.mean.r2 > 0 &&
    S.best.mean != null && S.best.mean > 0 &&
    placebo.retBeaten != null && placebo.retBeaten >= BAR.beat;
  const voided = placebo.broken || !harnessOk;
  const cellsP = [
    { cell: "jump", p: S.size.second.z.jump != null ? 1 - normCdf(S.size.second.z.jump) : 1 },
    { cell: "return", p: S.ret.second.z.r1 != null ? 1 - normCdf(S.ret.second.z.r1) : 1 },
  ];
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
    commit,
    ranAt: new Date().toISOString(),
    data: { files: files.length, dataHash, svFiles, reports: reports.length, stockDates: obs.length, qualifyingDates: dates.length },
    harness: { unmatchedUp, parentUp: squeezeRebuiltHistory.likely.upRate, dates: dates.length, ok: harnessOk },
    cut,
    costs: "under $5 2.0%, $5 to $10 1.0%, $10+ 0.3% round trip, by the next-open entry price; r2 = twice that",
    jumpVerdict: voided ? "VOID" : jumpPass ? "PASS ON HISTORY" : "NO EDGE",
    returnVerdict: voided ? "VOID" : retPass ? "PASS ON HISTORY" : "NO EDGE",
    kept: likelyRows.length,
    dropped: { noVol, emptyCell, noOpenForReturn: noOpen },
    unmatched,
    size: S.size,
    ret: S.ret,
    bestMonthOut: S.best,
    placebo,
    tenthShare: tenthShare.map((x) => (likelyRows.length ? x / likelyRows.length : null)),
    laterHalfBh: cellsP.map((c, i) => ({ ...c, adjusted: bh.adjusted[i] })),
  };
  writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log(`harness ${harnessOk} (unmatched ${unmatchedUp} vs ${squeezeRebuiltHistory.likely.upRate}; dates ${dates.length})`);
  console.log(`jump ${out.jumpVerdict}: matched ${S.size.whole.mean.jump} (z ${S.size.first.z.jump} / ${S.size.second.z.jump}); drop matched ${S.size.whole.mean.drop}`);
  console.log(`return ${out.returnVerdict}: matched ${S.ret.whole.mean.r1} (z ${S.ret.first.z.r1} / ${S.ret.second.z.r1}); 2x ${S.ret.whole.mean.r2}; best month out ${S.best.month} ${S.best.mean}`);
  console.log(`placebo ${JSON.stringify(placebo)}`);
  console.log(`wrote ${OUT}`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) main();
