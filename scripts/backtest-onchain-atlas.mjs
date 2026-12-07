// Register entry 2026-12-02-polymarket-onchain-atlas: the Polymarket archive snapshot scored with
// each question's ON-CHAIN payout (Conditional Tokens contract on Polygon) as its outcome, in place
// of the archive's own labels, through the frozen atlas and discover-confirm designs.
//
// Run with `node scripts/backtest-onchain-atlas.mjs` from the repo root. Re-runnable; plain Node.
// Chain answers are cached in data/cache/onchain-atlas-payouts.jsonl and never fetched twice; a long
// first run can be stopped and restarted (it resumes from the cache).
//
// Order of work (each step is written to disk, with its sha256, before the next one reads anything):
//   0. sha256 of the stage-A snapshot (snapshot-manifest.json values) and of every frozen rule file
//      the register lists for 2026-12-02-archive-discover-confirm. Any mismatch stops the run.
//   1. Snapshot rows (prices only) and the frozen power table: shapes and counts.
//   2. Archive markets: id, condition_id, clob_token_ids, slug only (no resolution field).
//   3. HOLDOUT, before any outcome: condition ids with sha256(condition_id + 'pulse-desk-holdout-2026-12')
//      in the lower half (first hash byte below 0x80) are RESERVED. The list is written to
//      data/cache/onchain-atlas-reserved.json with its hash. No reserved id is ever sent to the chain,
//      and no resolution field of a reserved market is kept.
//   4. EXCLUDED as seen: the market ids and tokens of the earlier Polymarket samples, and the archive
//      same-question rows whose Polymarket outcome was read.
//   5. POWER, before any outcome join: the frozen power table recomputed on the non-reserved,
//      not-seen half (entry 2's exclusions, frozen MDE and gate). Written and hashed.
//   6. Universe: the archive's `closed` flag (not an outcome) for non-reserved snapshot markets.
//      Written and hashed.
//   7. OUTCOMES from the chain, non-reserved closed markets only: payoutDenominator and
//      payoutNumerators(c, 0..1) by batched eth_call at polygon-bor-rpc.publicnode.com, one reader,
//      paced, stopped for good on any 429, 403, rate-limit answer or bot challenge.
//   8. COVERAGE GATE: a usable payout ([1,0] or [0,1]) for at least 95% of the non-reserved closed
//      snapshot markets, else the entry is VOID and Step 2 does not run.
//   9. STEP 1 (labels only, no price read): agreement with the archive's outcome_prices (Wilson
//      interval) by category; every disagreement category written and hashed before Step 2 if the
//      disagreement is above 1%. The archive's winner-at-90 gate re-run with chain labels (diagnostic).
//  10. STEP 2: the atlas (descriptive) and discover -> short list (written and hashed) -> confirm
//      (forecast, then taker trade under both fee rules with the capital charge), Holm, wild cluster
//      bootstrap, and the F7 cluster-copula placebo (200 seeds, the whole pipeline on each).
//  11. Writes data/cache/onchain-atlas-full.json and src/lib/onchain-atlas-results.ts.
import { createHash } from "node:crypto";
import { readFileSync, existsSync, writeFileSync, appendFileSync, readdirSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { REPO, POLY, rng, nyDate } from "./atlas/archive-io.mjs";
import {
  BANDS, HORIZONS, DISCOVER, CONFIRM, POWER, PLACEBO, FEES, SPLIT, POLYMARKET, INTEGRITY, SHOW,
  holmBar, tradeReturn, mdePoints, polyRecordedFeePerToken, EXTREME_BANDS, SAME_QUESTION,
} from "./atlas/cells.mjs";

// ================================================================== pure functions (tested)
export const HOLDOUT_SALT = "pulse-desk-holdout-2026-12";
/** RESERVED when sha256(condition_id + salt) is in the lower half of the 256-bit range. */
export function isReserved(conditionId) {
  const h = createHash("sha256").update(String(conditionId) + HOLDOUT_SALT).digest();
  return h[0] < 0x80;
}
/** Chain payout -> label. den, n0, n1 are BigInt or null (null n = the call reverted). */
export function payoutLabel(den, n0, n1) {
  if (den == null) return { kind: "no answer" };
  if (n0 == null || n1 == null) return den === 0n ? { kind: "condition not prepared" } : { kind: "other payout" };
  if (den === 0n) return { kind: "not resolved on chain" };
  if (n0 === 1n && n1 === 0n) return { kind: "usable", y: 1 };
  if (n0 === 0n && n1 === 1n) return { kind: "usable", y: 0 };
  if (n0 > 0n && n1 > 0n) return { kind: "split or 50/50" };
  return { kind: "other payout" };
}
/** Archive outcome_prices string -> 1 (outcome 0 won), 0 (outcome 1 won) or null, as the atlas defined 'resolved'. */
export function archiveLabel(outcomePrices) {
  let op; try { op = JSON.parse(outcomePrices || "[]").map(Number); } catch { return null; }
  if (op.length !== 2 || op.filter((x) => x === 1).length !== 1 || op.filter((x) => x === 0).length !== 1) return null;
  return op[0] === 1 ? 1 : 0;
}
/** Wilson score interval for k of n at z (95% by default). */
export function wilson(k, n, z = 1.96) {
  if (!(n > 0)) return { rate: null, lo: null, hi: null };
  const p = k / n, z2 = z * z, d = 1 + z2 / n;
  const c = p + z2 / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return { rate: p, lo: (c - m) / d, hi: (c + m) / d };
}
/** Inverse standard normal CDF (Acklam's rational approximation, |error| < 1.2e-9). */
export function normInv(p) {
  if (p <= 0) return -Infinity; if (p >= 1) return Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
/** Standard normal draw from a uniform generator (Box-Muller, one value per call). */
export function normalFrom(R) { let u = R(); while (u <= 0) u = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * R()); }
/** F7 cluster Gaussian copula: one latent per market = sqrt(rho)*Z_cluster + sqrt(1-rho)*e_market;
 *  a row with price p comes true when the latent is below normInv(p), so each row is true with
 *  probability p and rows in one cluster are correlated. rows: [{market, cluster, p}]. */
export function copulaDraw(rows, seed, rho = PLACEBO.polymarketCopulaRho) {
  const R = rng(seed);
  const clusters = [...new Set(rows.map((r) => r.cluster))].sort();
  const markets = [...new Set(rows.map((r) => r.market))].sort();
  const Z = new Map(clusters.map((c) => [c, normalFrom(R)]));
  const E = new Map(markets.map((m) => [m, normalFrom(R)]));
  const a = Math.sqrt(rho), b = Math.sqrt(1 - rho);
  return rows.map((r) => (a * Z.get(r.cluster) + b * E.get(r.market) < normInv(r.p) ? 1 : 0));
}
/** Cluster-robust SE of a weighted mean (copied from backtest-archive-discover.mjs). */
export function clusterSE(s, W, sw, mean) {
  const G = s.length; if (G < 2) return null;
  let a = 0; for (let g = 0; g < G; g++) { const e = s[g] - mean * W[g]; a += e * e; }
  return Math.sqrt((a * G) / (G - 1)) / sw;
}
/** Wild cluster bootstrap, null imposed (copied from backtest-archive-discover.mjs). */
export function wildP(s, W, sw, tObs, dir, draws = CONFIRM.bootstrap.draws, seed = CONFIRM.bootstrap.seed) {
  const G = s.length; if (G < 2 || tObs == null) return null;
  const R = rng(seed);
  let s2 = 0, w2 = 0; for (let g = 0; g < G; g++) { s2 += s[g] * s[g]; w2 += W[g] * W[g]; }
  const sW = new Float64Array(G); for (let g = 0; g < G; g++) sW[g] = s[g] * W[g];
  const k = G / (G - 1);
  let hits = 0;
  for (let b = 0; b < draws; b++) {
    let S1 = 0, S2 = 0;
    for (let g = 0; g < G; g++) { if (R() < 0.5) { S1 -= s[g]; S2 -= sW[g]; } else { S1 += s[g]; S2 += sW[g]; } }
    const m = S1 / sw;
    const v = (s2 - 2 * m * S2 + m * m * w2) * k;
    const t = v > 0 ? m / (Math.sqrt(v) / sw) : 0;
    if (dir * t >= dir * tObs) hits++;
  }
  return (1 + hits) / (draws + 1);
}
/** Holm step-down (copied from backtest-archive-discover.mjs). */
export function holm(ps) {
  const m = ps.length;
  const ord = ps.map((p, i) => ({ p: p ?? Infinity, i })).sort((a, b) => a.p - b.p || a.i - b.i);
  const out = new Array(m);
  let still = true, runMax = 0;
  ord.forEach(({ p, i }, j) => {
    const k = j + 1, bar = holmBar(k, m);
    const ok = still && p <= bar; if (!ok) still = false;
    runMax = Math.max(runMax, Math.min(1, (m - k + 1) * p));
    out[i] = { rank: k, bar, clears: ok, adjustedP: Number.isFinite(p) ? runMax : null };
  });
  return out;
}
/** Discover/confirm cell statistic (copied from backtest-archive-discover.mjs; Polymarket weight 1
 *  falls out because the event key of a Polymarket row is its market). */
export function cellStats(rows, ys) {
  const evN = new Map(); for (const r of rows) evN.set(r.event, (evN.get(r.event) ?? 0) + 1);
  let sw = 0, swp = 0, swy = 0;
  const gS = new Map(), gW = new Map();
  rows.forEach((r, i) => {
    const w = 1 / evN.get(r.event);
    sw += w; swp += w * r.p; swy += w * ys[i];
    gS.set(r.cluster, (gS.get(r.cluster) ?? 0) + w * (ys[i] - r.p)); gW.set(r.cluster, (gW.get(r.cluster) ?? 0) + w);
  });
  const said = swp / sw, came = swy / sw, gap = came - said;
  const s = Float64Array.from(gS.values()), W = Float64Array.from(gW.values());
  const se = clusterSE(s, W, sw, gap);
  return { markets: rows.length, events: evN.size, clusters: s.length, said, came, gap, se, z: se > 0 ? gap / se : null, s, W, sw };
}
/** Atlas cell statistic (copied from backtest-archive-atlas.mjs). */
export function atlasCellStats(rows, ys) {
  const evN = new Map(); for (const r of rows) evN.set(r.event, (evN.get(r.event) ?? 0) + 1);
  let sw = 0, swp = 0, swy = 0, sll = 0, sbr = 0;
  const w = rows.map((r) => 1 / evN.get(r.event));
  rows.forEach((r, i) => {
    const y = ys[i], pc = Math.min(Math.max(r.p, SAME_QUESTION.priceClamp[0] / 100), SAME_QUESTION.priceClamp[1] / 100);
    sw += w[i]; swp += w[i] * r.p; swy += w[i] * y;
    sll += w[i] * -(y ? Math.log(pc) : Math.log(1 - pc)); sbr += w[i] * (r.p - y) ** 2;
  });
  const said = swp / sw, came = swy / sw, gap = came - said;
  const se = (key) => {
    const g = new Map(); rows.forEach((r, i) => { const k = key(r); g.set(k, (g.get(k) ?? 0) + w[i] * (ys[i] - r.p - gap)); });
    if (g.size < 2) return null;
    let s = 0; for (const v of g.values()) s += v * v;
    return Math.sqrt((s * g.size) / (g.size - 1)) / sw;
  };
  const seC = se((r) => r.cluster), seE = se((r) => r.event);
  return { markets: rows.length, events: evN.size, clusters: new Set(rows.map((r) => r.cluster)).size, avgPrice: said, cameTrue: came, gap,
    seCluster: seC, seEvent: seE, z: seC > 0 ? gap / seC : null, zEvent: seE > 0 ? gap / seE : null, logLoss: sll / sw, brier: sbr / sw };
}
/** Short list rule (copied from backtest-archive-discover.mjs). ranked: [{id, st}] sorted. */
export function shortList(ranked) {
  const out = [], perCat = new Map(), perCatBand = new Set();
  for (const x of ranked) {
    if (out.length >= DISCOVER.maxCells) break;
    if (!(x.st.z != null && Math.abs(x.st.z) >= DISCOVER.minAbsZ)) continue;
    const [, cat, , band] = x.id.split("|");
    if ((perCat.get(cat) ?? 0) >= DISCOVER.maxPerCategory) continue;
    if (perCatBand.has(cat + "|" + band)) continue;
    perCat.set(cat, (perCat.get(cat) ?? 0) + 1); perCatBand.add(cat + "|" + band);
    out.push({ ...x, side: x.st.gap < 0 ? "no" : "yes" });
  }
  return out;
}
/** eth_call data for the Conditional Tokens getters. */
export const SEL = { payoutDenominator: "dd34de67", payoutNumerators: "0504c814" };
export function callData(fn, conditionId, index) {
  const c = String(conditionId).toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(c)) throw new Error("bad condition id " + conditionId);
  return "0x" + SEL[fn] + c + (index == null ? "" : BigInt(index).toString(16).padStart(64, "0"));
}

// ================================================================== main
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) await main();

async function main() {
  const REGISTER_ID = "2026-12-02-polymarket-onchain-atlas";
  const ENTRY2_ID = "2026-12-02-archive-discover-confirm";
  const C = REPO + "data/cache/onchain-atlas-";
  const FILES = {
    reserved: C + "reserved.json", seen: C + "seen.json", power: C + "power.tsv", universe: C + "universe.json",
    payouts: C + "payouts.jsonl", refused: C + "host-refused.json", labels: C + "labels.json", step1: C + "step1.json",
    shortlist: C + "shortlist.json", full: C + "full.json",
  };
  const HOST = "https://polygon-bor-rpc.publicnode.com";
  const CTF = "0x4D97DCd97eC945f40cF65F87097ACe5EA0476045";
  const UA = "pulse-desk-research/1.0 (one-off descriptive backtest; single reader, paced)";
  const SNAPSHOT = [
    { path: "data/cache/atlas/polymarket-snapshot.tsv", sha256: "146e02d6dcf3e052c2f8eee713783f998fe9ff9f191dc083c6757e74d841e77a", rows: 143717 },
    { path: "data/cache/atlas/power-table.tsv", sha256: "33c64269730bb437f720309b1f677f4c1e105e0584c49bbaf0838a01d26a1a70", rows: 2185 },
    { path: "data/cache/atlas/median-dates.json", sha256: "504d30e7a61d914211366b3f4854df7b7055016d517a9c41fe982e0ec9d10547", rows: 3 },
    { path: "data/cache/atlas/matched-questions.tsv", sha256: "b0d44a246e1ebe97b50225ab95823a58ad4c77b47ddcebccfac52c93d88ee422", rows: 6667 },
  ];
  const REFERENCE_CODE = ["scripts/backtest-archive-discover.mjs", "scripts/backtest-archive-atlas.mjs", "scripts/atlas-snapshot.mjs"];
  const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
  const shaText = (t) => createHash("sha256").update(t).digest("hex");
  const log = (...a) => console.log(...a);
  const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
  const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
  const pct = (x, d = 1) => (x == null || !Number.isFinite(x) ? "-" : (100 * x).toFixed(d));
  const count = (rows, key) => { const m = {}; for (const r of rows) { const k = key(r); m[k] = (m[k] ?? 0) + 1; } return m; };
  const groupBy = (rows, key) => { const m = new Map(); for (const r of rows) { const k = key(r); (m.get(k) ?? m.set(k, []).get(k)).push(r); } return m; };
  /** Write a step file once; on a re-run it must come out byte for byte the same. */
  const writeFixed = (path, text, what) => {
    const h = shaText(text);
    if (existsSync(path)) {
      const prev = sha(path);
      if (prev !== h) { console.error(`${what}: ${path.replace(REPO, "")} already exists with sha256 ${prev}; this run made ${h}. It may not change: stopping.`); process.exit(4); }
      log(`${what}: reproduced byte for byte (sha256 ${h})`);
    } else { writeFileSync(path, text); log(`${what}: written ${path.replace(REPO, "")} sha256 ${h}`); }
    return h;
  };
  const departures = [];
  const t0all = Date.now();
  mkdirSync(REPO + "data/cache", { recursive: true });

  // ============================================================ 0. hashes
  log(`# ${REGISTER_ID}`);
  let bad = 0;
  const manifest = JSON.parse(readFileSync(REPO + "data/cache/atlas/snapshot-manifest.json", "utf8"));
  for (const f of SNAPSHOT) {
    const h = sha(REPO + f.path), m = manifest.files[f.path]?.sha256;
    const ok = h === f.sha256 && h === m;
    log(`snapshot ${ok ? "ok      " : "MISMATCH"} ${f.path} ${h}`);
    if (!ok) bad++;
  }
  const register = JSON.parse(readFileSync(REPO + "research/register.json", "utf8"));
  const entries = (Array.isArray(register) ? register : register.entries ?? Object.values(register)).flat();
  const entry = entries.find((e) => e && e.id === REGISTER_ID), entry2 = entries.find((e) => e && e.id === ENTRY2_ID);
  if (!entry || !entry2) { console.error("register entry not found"); process.exit(2); }
  for (const [p, h] of Object.entries(entry2.frozenFiles.files)) {
    const got = sha(REPO + p);
    if (got !== h) { log(`frozen   MISMATCH ${p} ${got} (register ${h})`); bad++; }
  }
  log(`frozen rule files: ${Object.keys(entry2.frozenFiles.files).length} checked against ${ENTRY2_ID} frozenFiles`);
  if (bad) { console.error(`${bad} hash mismatch(es): stopping before anything else is read.`); process.exit(2); }
  const referenceCode = REFERENCE_CODE.map((p) => ({ path: p, sha256: sha(REPO + p) }));
  log("reference code (not hash-recorded in the register; hashed here as read):", referenceCode.map((x) => `${x.path} ${x.sha256.slice(0, 12)}`).join(", "));
  departures.push("The frozen discover-confirm and atlas designs exist as two top-level scripts (scripts/backtest-archive-discover.mjs, scripts/backtest-archive-atlas.mjs) that score Kalshi only and cannot be imported. Their statistic, Holm, wild bootstrap and short-list functions are copied into this script word for word; the rules and constants (bands, gates, fees, the capital charge, the split, the clusters) are imported from the hash-checked scripts/atlas/cells.mjs. The register records hashes for scripts/atlas/* only, so the two scripts' sha256 values are recorded here as read.");

  // ============================================================ 1. snapshot rows and power table
  const loadTsv = (path) => {
    const lines = readFileSync(path, "utf8").split("\n").filter(Boolean);
    const head = lines[0].split("\t");
    return { head, rows: lines.slice(1).map((l) => { const v = l.split("\t"); const o = {}; head.forEach((k, i) => { o[k] = v[i]; }); return o; }) };
  };
  const P = loadTsv(REPO + SNAPSHOT[0].path), PT = loadTsv(REPO + SNAPSHOT[1].path);
  if (P.rows.length !== SNAPSHOT[0].rows) { console.error(`polymarket snapshot: ${P.rows.length} rows, expected ${SNAPSHOT[0].rows}`); process.exit(2); }
  const snapMarkets = [...new Set(P.rows.map((r) => r.market))];
  log(`\npolymarket snapshot: ${P.rows.length} rows; ${snapMarkets.length} markets; ${new Set(P.rows.map((r) => r.category)).size} categories`);
  log("  by horizon", JSON.stringify(count(P.rows, (r) => r.horizon)), "| by half", JSON.stringify(count(P.rows, (r) => r.half)));
  const ptPoly = PT.rows.filter((r) => r.exchange === "polymarket");
  log(`frozen power table, polymarket: ${ptPoly.length} cells, power_ok ${ptPoly.filter((r) => r.power_ok === "1").length}`);
  const catOf = new Map(P.rows.map((r) => [r.market, r.category]));
  const topOf = new Map(P.rows.map((r) => [r.market, r.top_category]));
  const slugOf = new Map(P.rows.map((r) => [r.market, r.series]));

  // ============================================================ 2. archive markets (no resolution field)
  const marketFiles = readdirSync(POLY + "markets/").filter((f) => f.endsWith(".parquet")).sort();
  const want = new Set(snapMarkets);
  const condOf = new Map(), tokenToId = new Map(), slugToId = new Map();
  let dupIds = 0;
  for (const f of marketFiles) {
    const rows = await parquetReadObjects({ file: await asyncBufferFromFile(POLY + "markets/" + f), compressors, columns: ["id", "condition_id", "clob_token_ids", "slug"] });
    for (const r of rows) {
      const id = String(r.id);
      let toks = []; try { toks = JSON.parse(r.clob_token_ids || "[]").map(String); } catch { /* ignored */ }
      for (const t of toks) tokenToId.set(t, id);
      if (r.slug) slugToId.set(String(r.slug), id);
      if (!want.has(id)) continue;
      if (condOf.has(id) && condOf.get(id) !== String(r.condition_id).toLowerCase()) dupIds++;
      condOf.set(id, String(r.condition_id ?? "").toLowerCase());
    }
  }
  const noCond = snapMarkets.filter((m) => !/^0x[0-9a-f]{64}$/.test(condOf.get(m) ?? ""));
  const condCount = new Map(); for (const m of snapMarkets) { const c = condOf.get(m); if (c) condCount.set(c, (condCount.get(c) ?? 0) + 1); }
  const sharedCond = [...condCount.values()].filter((n) => n > 1).length;
  log(`\narchive markets: ${marketFiles.length} files; snapshot markets with a condition id ${snapMarkets.length - noCond.length} of ${snapMarkets.length}; ids with differing condition ids across files ${dupIds}; condition ids shared by 2+ snapshot markets ${sharedCond}`);
  if (noCond.length || dupIds || sharedCond) { console.error("condition id mapping is not one to one: stopping before any outcome is read"); process.exit(2); }

  // ============================================================ 3. holdout (before any outcome)
  const reservedConds = [], openConds = [];
  for (const m of snapMarkets) (isReserved(condOf.get(m)) ? reservedConds : openConds).push(condOf.get(m));
  reservedConds.sort();
  const reservedListSha = shaText(reservedConds.join("\n") + "\n");
  const reservedDoc = {
    registerId: REGISTER_ID,
    rule: `RESERVED when sha256(condition_id + '${HOLDOUT_SALT}') is in the lower half, i.e. its first byte is below 0x80. condition_id as stored in the archive, lower-case, with its 0x prefix. Drawn over the ${snapMarkets.length} markets of the frozen Polymarket snapshot, before any outcome was pulled.`,
    reservedFor: "later studies: wallet skill, flow, wash-trade step 3, soccer bookmaker comparison, hitting chances",
    snapshotMarkets: snapMarkets.length, reserved: reservedConds.length, notReserved: openConds.length,
    listSha256: reservedListSha, listSha256Of: "the sorted condition ids joined by newlines, with a final newline",
    conditionIds: reservedConds,
  };
  const reservedFileSha = writeFixed(FILES.reserved, JSON.stringify(reservedDoc) + "\n", "reservation list");
  log(`reserved ${reservedConds.length} of ${snapMarkets.length} condition ids (${pct(reservedConds.length / snapMarkets.length)}%); list sha256 ${reservedListSha}`);
  const reservedSet = new Set(reservedConds);
  const isRes = (m) => reservedSet.has(condOf.get(m));

  // ============================================================ 4. excluded as seen
  const seen = new Map(); // market id -> source
  const markSeen = (id, src) => { if (id != null && want.has(String(id)) && !seen.has(String(id))) seen.set(String(id), src); };
  const seenSources = [];
  {
    const acc = JSON.parse(readFileSync(REPO + "data/cache/accuracy-polymarket.json", "utf8"));
    let n = 0; for (const x of acc.picked ?? []) { n++; markSeen(x.id, "accuracy-polymarket"); markSeen(tokenToId.get(String(x.token)), "accuracy-polymarket"); }
    seenSources.push({ source: "data/cache/accuracy-polymarket.json (picked: market id and token)", items: n });
    for (const [file, src] of [["polymarket-shrink.json", "polymarket-shrink"], ["polymarket-cheap.json", "cheap-yes"]]) {
      const j = JSON.parse(readFileSync(REPO + "data/cache/" + file, "utf8")); let k = 0;
      for (const x of j.cases ?? []) { k++; markSeen(x.id, src); }
      seenSources.push({ source: "data/cache/" + file + " (cases: market id)", items: k });
    }
    const cal = JSON.parse(readFileSync(REPO + "data/cache/calibration.json", "utf8")); let k = 0;
    for (const x of cal.polymarket?.cases ?? []) { k++; markSeen(x.id, "better-than-price"); }
    seenSources.push({ source: "data/cache/calibration.json polymarket (better-than-price; cases: market id)", items: k });
    const fc = JSON.parse(readFileSync(REPO + "data/cache/field-coherence.json", "utf8"));
    const fcFirst = Math.min(...fc.events.map((e) => e.close));
    seenSources.push({ source: "data/cache/field-coherence.json", items: fc.events.length, note: `holds event ids, which the archive's market table does not carry, so it cannot be mapped; its earliest close is ${new Date(fcFirst * 1000).toISOString().slice(0, 10)}, after the snapshot's last anchor (2025-12-19)` });
    // archive same-question: every scored pair whose Polymarket outcome was read (games, G and 1d; and the Fed rows)
    const sq = JSON.parse(readFileSync(REPO + "data/cache/atlas/archive-same-question-full.json", "utf8"));
    const mq = loadTsv(REPO + SNAPSHOT[3].path);
    const pairMarket = new Map(mq.rows.map((r) => [r.pair_id, r.polymarket_market]));
    let g = 0; for (const h of Object.keys(sq.scoredPairs ?? {})) for (const x of sq.scoredPairs[h]) { g++; markSeen(pairMarket.get(String(x.pairId)), "archive-same-question (2025 games)"); }
    let fed = 0; for (const x of sq.mustAlsoReport?.fed?.rows ?? []) { fed++; markSeen(slugToId.get(x.polymarketSlug), "archive-same-question (Fed)"); }
    seenSources.push({ source: "data/cache/atlas/archive-same-question-full.json scoredPairs (via matched-questions.tsv pair_id)", items: g });
    seenSources.push({ source: "data/cache/atlas/archive-same-question-full.json Fed rows (via slug)", items: fed });
  }
  departures.push("The Fed rows of archive-same-question also read Polymarket outcomes, so they are excluded as seen with the 2025 game rows (the entry names only the game rows; excluding more is the harder reading).");
  departures.push("field-coherence.json holds Polymarket event ids, which the archive's market table does not carry, so it cannot be mapped to condition ids; every one of its events closed after 2026-02-23, after the snapshot's last anchor.");
  const seenCount = count([...seen.values()], (s) => s);
  const seenNonReserved = [...seen.keys()].filter((m) => !isRes(m)).length;
  log(`\nexcluded as seen: ${seen.size} snapshot markets (${seenNonReserved} non-reserved)`, JSON.stringify(seenCount));
  const seenDoc = { sources: seenSources, markets: [...seen.entries()].sort(), byExperiment: seenCount };
  const seenSha = writeFixed(FILES.seen, JSON.stringify(seenDoc) + "\n", "seen list");

  // ============================================================ 5. power, recomputed on the non-reserved half (prices only)
  const entry2Keep = (r) => r.decided_before_t !== "1" && r.election_window !== "1" && r.in_outer_bounds === "1" && r.discover_excluded !== "1";
  // sanity: the same counting on the FULL snapshot reproduces the frozen power table's Polymarket market counts and MDE
  {
    const full = new Map();
    for (const r of P.rows.filter(entry2Keep)) {
      const id = `polymarket|${r.category}|${r.horizon}|${r.band}`; const c = full.get(id) ?? full.set(id, { d: 0, ps: [] }).get(id);
      if (r.half === "discover") c.d++; else c.ps.push({ w: 1, p: +r.price_cents / 100 });
    }
    let mism = 0;
    for (const f of ptPoly) { const c = full.get(f.cell_id) ?? { d: 0, ps: [] }; const mde = mdePoints(c.ps); if (c.d !== +f.discover_markets || c.ps.length !== +f.confirm_markets || (f.mde_points !== "" && Math.abs(mde - +f.mde_points) > 1e-3)) mism++; }
    log(`power recount on the full snapshot vs the frozen table: ${mism} Polymarket cells differ`);
    if (mism || full.size !== ptPoly.length) { console.error("the power recount does not reproduce the frozen table: stopping"); process.exit(2); }
  }
  const powerRows = P.rows.filter((r) => !isRes(r.market) && !seen.has(r.market) && entry2Keep(r));
  const pw = new Map();
  for (const r of powerRows) {
    const id = `polymarket|${r.category}|${r.horizon}|${r.band}`;
    let c = pw.get(id); if (!c) { c = { cat: r.category, h: r.horizon, band: r.band, disc: { markets: 0, events: new Set(), clusters: new Set() }, conf: { markets: 0, events: new Map(), clusters: new Set() } }; pw.set(id, c); }
    const H = r.half === "discover" ? c.disc : c.conf; H.markets++; H.clusters.add(r.cluster);
    if (r.half === "discover") H.events.add(r.event); else { let e = H.events.get(r.event); if (!e) { e = []; H.events.set(r.event, e); } e.push(+r.price_cents / 100); }
  }
  const powerLines = [["cell_id", "exchange", "category", "horizon", "band", "discover_markets", "discover_events", "discover_clusters", "confirm_markets", "confirm_events", "confirm_clusters", "mde_points", "power_ok"].join("\t")];
  const power = new Map();
  for (const id of [...pw.keys()].sort()) {
    const c = pw.get(id);
    const rows = []; for (const ps of c.conf.events.values()) for (const p of ps) rows.push({ w: 1, p });
    const mde = mdePoints(rows), ce = c.conf.events.size, cc = c.conf.clusters.size;
    const ok = mde <= POWER.maxMdePoints && ce >= POWER.minConfirmEvents && cc >= POWER.minConfirmClusters;
    power.set(id, { id, cat: c.cat, h: c.h, band: c.band, discMarkets: c.disc.markets, discClusters: c.disc.clusters.size, confMarkets: c.conf.markets, confEvents: ce, confClusters: cc, mde, ok });
    powerLines.push([id, "polymarket", c.cat, c.h, c.band, c.disc.markets, c.disc.events.size, c.disc.clusters.size, c.conf.markets, ce, cc, Number.isFinite(mde) ? mde.toFixed(4) : "", ok ? 1 : 0].join("\t"));
  }
  const powerSha = writeFixed(FILES.power, powerLines.join("\n") + "\n", "power table (non-reserved half)");
  const powerOk = [...power.values()].filter((c) => c.ok).map((c) => c.id);
  const frozenOk = new Set(ptPoly.filter((r) => r.power_ok === "1").map((r) => r.cell_id));
  log(`power gate on the non-reserved half: ${power.size} cells, ${powerOk.length} pass (the full snapshot had ${frozenOk.size}); too few: ${power.size - powerOk.length}`);

  // ============================================================ 6. universe: closed flag, non-reserved markets only
  const openMarkets = snapMarkets.filter((m) => !isRes(m));
  const openSet = new Set(openMarkets);
  const closedOf = new Map();
  for (const f of marketFiles) {
    const rows = await parquetReadObjects({ file: await asyncBufferFromFile(POLY + "markets/" + f), compressors, columns: ["id", "closed"] });
    for (const r of rows) { const id = String(r.id); if (openSet.has(id)) closedOf.set(id, r.closed === true); }
  }
  const universe = openMarkets.filter((m) => closedOf.get(m)).sort((a, b) => +a - +b);
  const notClosed = openMarkets.length - universe.length;
  const universeDoc = { rule: "non-reserved snapshot markets whose archive 'closed' flag is true", nonReservedMarkets: openMarkets.length, closed: universe.length, notClosed, markets: universe.map((m) => [m, condOf.get(m)]) };
  const universeSha = writeFixed(FILES.universe, JSON.stringify(universeDoc) + "\n", "coverage universe");
  log(`universe: ${universe.length} closed of ${openMarkets.length} non-reserved markets (${notClosed} not closed in the archive)`);

  // ============================================================ 7. chain payouts (non-reserved closed only)
  const cache = new Map();
  if (existsSync(FILES.payouts)) for (const l of readFileSync(FILES.payouts, "utf8").split("\n")) { if (!l) continue; try { const o = JSON.parse(l); cache.set(o.c, o); } catch { /* ignored */ } }
  let refused = existsSync(FILES.refused) ? JSON.parse(readFileSync(FILES.refused, "utf8")) : null;
  const limArg = process.argv.find((a) => a.startsWith("--fetch-limit="));
  const todo = universe.map((m) => condOf.get(m)).filter((c) => !cache.has(c)).slice(0, limArg ? +limArg.split("=")[1] : Infinity);
  log(`\nchain: ${cache.size} payouts cached, ${todo.length} to fetch${refused ? `; HOST REFUSED EARLIER (${refused.why}) so nothing is fetched` : ""}`);
  const fetchLog = { batches: 0, calls: 0, startBlock: null, endBlock: null, networkErrors: 0, batchSize: 25 };
  const refuse = (why) => { refused = { host: HOST, at: new Date().toISOString(), why }; writeFileSync(FILES.refused, JSON.stringify(refused, null, 1)); log(`HOST REFUSED: ${why}. This host is not used again.`); };
  async function rpc(body) {
    for (let attempt = 0; ; attempt++) {
      let res, text;
      try {
        res = await fetch(HOST, { method: "POST", headers: { "content-type": "application/json", "user-agent": UA }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
        text = await res.text();
      } catch (e) {
        fetchLog.networkErrors++;
        if (attempt >= 2) throw new Error("network: " + e.message);
        await new Promise((r) => setTimeout(r, 5000 * (attempt + 1))); continue;
      }
      if (res.status === 429 || res.status === 403) { refuse(`HTTP ${res.status}`); return null; }
      if (/captcha|cf-chl|challenge-platform|attention required/i.test(text)) { refuse("bot challenge page"); return null; }
      if (!res.ok) { if (attempt >= 2) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`); await new Promise((r) => setTimeout(r, 5000 * (attempt + 1))); continue; }
      let j; try { j = JSON.parse(text); } catch { refuse("answer was not JSON: " + text.slice(0, 120)); return null; }
      const errs = (Array.isArray(j) ? j : [j]).map((x) => x?.error?.message ?? "").filter(Boolean);
      if (errs.some((m) => /rate|limit|too many|throttl|quota/i.test(m))) { refuse("rate-limit answer: " + errs.find((m) => /rate|limit|too many|throttl|quota/i.test(m))); return null; }
      return j;
    }
  }
  if (process.argv.includes("--stop-before-fetch")) { log("--stop-before-fetch: stopping before the chain is asked anything."); process.exit(0); }
  if (!refused && todo.length) {
    const bn = await rpc({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] });
    if (bn) fetchLog.startBlock = parseInt(bn.result, 16);
    const tF = Date.now();
    for (let i = 0; i < todo.length && !refused; i += fetchLog.batchSize) {
      const chunk = todo.slice(i, i + fetchLog.batchSize);
      for (const c of chunk) if (reservedSet.has(c) || isReserved(c)) { console.error("a reserved id reached the fetch list: stopping"); process.exit(2); }
      const body = [];
      chunk.forEach((c, k) => {
        body.push({ jsonrpc: "2.0", id: k * 3, method: "eth_call", params: [{ to: CTF, data: callData("payoutDenominator", c) }, "latest"] });
        body.push({ jsonrpc: "2.0", id: k * 3 + 1, method: "eth_call", params: [{ to: CTF, data: callData("payoutNumerators", c, 0) }, "latest"] });
        body.push({ jsonrpc: "2.0", id: k * 3 + 2, method: "eth_call", params: [{ to: CTF, data: callData("payoutNumerators", c, 1) }, "latest"] });
      });
      const j = await rpc(body);
      if (!j) break;
      if (!Array.isArray(j)) { refuse("batch answered with a single object: " + JSON.stringify(j).slice(0, 160)); break; }
      const byId = new Map(j.map((x) => [x.id, x]));
      const lines = [];
      chunk.forEach((c, k) => {
        const g = (id) => { const x = byId.get(id); return x == null ? { miss: true } : x.error ? { err: String(x.error.message ?? x.error.code).slice(0, 80) } : { v: x.result }; };
        const d = g(k * 3), n0 = g(k * 3 + 1), n1 = g(k * 3 + 2);
        if (d.miss || n0.miss || n1.miss) return; // not answered: stays uncached and is retried on the next run
        const o = { c, d: d.v ?? null, de: d.err ?? null, n0: n0.v ?? null, n0e: n0.err ?? null, n1: n1.v ?? null, n1e: n1.err ?? null, at: new Date().toISOString().slice(0, 19) };
        cache.set(c, o); lines.push(JSON.stringify(o));
      });
      if (lines.length) appendFileSync(FILES.payouts, lines.join("\n") + "\n");
      fetchLog.batches++; fetchLog.calls += body.length;
      if (fetchLog.batches % 100 === 0) log(`  chain ${Math.min(i + fetchLog.batchSize, todo.length)}/${todo.length}, ${((Date.now() - tF) / 1000).toFixed(0)} s`);
      await new Promise((r) => setTimeout(r, 400)); // modest pace, one reader
    }
    if (!refused) { const bn2 = await rpc({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }); if (bn2) fetchLog.endBlock = parseInt(bn2.result, 16); }
    log(`chain fetch: ${fetchLog.batches} batches, ${fetchLog.calls} calls, blocks ${fetchLog.startBlock}..${fetchLog.endBlock}, network errors ${fetchLog.networkErrors}`);
  }

  departures.push("The holdout hash is taken over the condition id as the archive stores it, lower-case with its 0x prefix, then the salt (the entry does not say which spelling).");
  departures.push("The coverage universe counts the non-reserved closed markets that were excluded as seen (they are only left out of scoring), so they are in the 95% denominator.");
  departures.push("The chain reader retries a dropped connection or a server error (5xx) at most twice, 5 and 10 seconds apart; a 429, a 403, a rate-limit answer or a challenge page stops the host for good with no retry.");
  departures.push("Sports game markets as their own atlas category = every row whose anchor rule is a game rule (game kickoff, or game date when end_date is not a kickoff), pooled across leagues and re-clustered by New York day on the pooled name.");
  departures.push("Entry 2 records its short list's sha256 in the register before confirm rows are read. This study may not edit the register, so the short list is written and hashed in data/cache/onchain-atlas-shortlist.json and its hash is carried in the results before confirm outcomes are joined (only if Step 2 runs).");
  if (refused) departures.push(`Chain host refused (${refused.why}) at ${refused.at}. The pace used was one batched request of 25 questions (75 eth_calls) about every 0.4 s, which is likely more than this free public node allows; by the entry's rule the host is not retried or replaced, so the remaining questions were never asked and the entry is VOID, partly run.`);
  // ============================================================ 8. labels and the COVERAGE GATE
  const big = (h) => { if (h == null) return null; try { return h === "0x" ? null : BigInt(h); } catch { return null; } };
  const chainY = new Map(), kindOf = new Map();
  const kinds = {}, kindsByCat = {};
  for (const m of universe) {
    const o = cache.get(condOf.get(m));
    const lab = o ? payoutLabel(o.de ? null : big(o.d), o.n0e ? null : big(o.n0), o.n1e ? null : big(o.n1)) : { kind: refused ? "not fetched (host refused)" : "no answer" };
    kindOf.set(m, lab.kind);
    kinds[lab.kind] = (kinds[lab.kind] ?? 0) + 1;
    const cat = catOf.get(m); (kindsByCat[cat] ??= {})[lab.kind] = (kindsByCat[cat][lab.kind] ?? 0) + 1;
    if (lab.kind === "usable") chainY.set(m, lab.y);
  }
  const usable = chainY.size, U = universe.length;
  const coverage = U ? usable / U : 0;
  const coveragePass = coverage >= 0.95;
  const splitDropped = kinds["split or 50/50"] ?? 0;
  const labelsDoc = { universe: U, usable, coverage, coveragePass, kinds, kindsByCategory: kindsByCat, refused, fetch: fetchLog, labels: [...chainY.entries()].sort((a, b) => +a[0] - +b[0]) };
  const labelsSha = shaText(JSON.stringify(labelsDoc));
  writeFileSync(FILES.labels, JSON.stringify(labelsDoc) + "\n");
  log(`\nCOVERAGE GATE: usable payout for ${usable} of ${U} non-reserved closed markets = ${pct(coverage, 2)}% (needs 95%) -> ${coveragePass ? "PASS" : "FAIL: entry VOID"}`);
  log("  payout kinds:", JSON.stringify(kinds));

  // ============================================================ 9. STEP 1: agreement with the archive's labels (no price read)
  const archY = new Map();
  const uniSet = new Set(universe);
  for (const f of marketFiles) {
    const rows = await parquetReadObjects({ file: await asyncBufferFromFile(POLY + "markets/" + f), compressors, columns: ["id", "outcome_prices"] });
    for (const r of rows) { const id = String(r.id); if (!uniSet.has(id)) continue; archY.set(id, archiveLabel(r.outcome_prices)); }
  }
  const agreeBy = {}, agreeAll = { both: 0, agree: 0, chainOnly: 0, archiveOnly: 0, neither: 0 };
  const disagreements = [];
  for (const m of universe) {
    const c = chainY.get(m), a = archY.get(m) ?? null, cat = catOf.get(m);
    const A = (agreeBy[cat] ??= { both: 0, agree: 0, chainOnly: 0, archiveOnly: 0, neither: 0 });
    for (const o of [A, agreeAll]) {
      if (c != null && a != null) { o.both++; if (c === a) o.agree++; }
      else if (c != null) o.chainOnly++; else if (a != null) o.archiveOnly++; else o.neither++;
    }
    if (c != null && a != null && c !== a) disagreements.push({ market: m, category: cat, chain: c, archive: a });
  }
  const wl = (o) => { const w = wilson(o.agree, o.both); return { ...o, rate: r6(w.rate), lo: r6(w.lo), hi: r6(w.hi) }; };
  const coverageByCategory = Object.entries(kindsByCat).map(([category, k]) => {
    const n = Object.values(k).reduce((a, b) => a + b, 0), u = k.usable ?? 0, w = wilson(u, n);
    return { category, closedMarkets: n, usable: u, share: r4(w.rate), lo: r4(w.lo), hi: r4(w.hi), splitOr5050: k["split or 50/50"] ?? 0, notResolved: k["not resolved on chain"] ?? 0, other: n - u - (k["split or 50/50"] ?? 0) - (k["not resolved on chain"] ?? 0) };
  }).sort((a, b) => b.closedMarkets - a.closedMarkets);
  const agreement = { overall: wl(agreeAll), byCategory: Object.entries(agreeBy).map(([category, o]) => ({ category, ...wl(o) })).sort((a, b) => b.both - a.both) };
  const disagreeShare = agreeAll.both ? 1 - agreeAll.agree / agreeAll.both : null;
  const disagreeByCat = Object.entries(count(disagreements, (d) => d.category)).map(([category, n]) => ({ category, disagree: n, both: agreeBy[category].both, share: r4(n / agreeBy[category].both) })).sort((a, b) => b.disagree - a.disagree);
  // winner-at-90 gate re-run with chain labels (diagnostic), on the gate-input markets of this universe
  const gateIn = new Map(JSON.parse(readFileSync(REPO + "data/cache/atlas/polymarket-gate-input.json", "utf8")));
  const gateRun = (labelOf) => {
    const res = { overall: { markets: 0, winnerAt90: 0, loserAt90: 0 }, byTopCategory: {} };
    for (const m of universe) {
      const v = gateIn.get(m), y = labelOf(m); if (v === undefined || y == null) continue;
      const wp = y === 1 ? v : 100 - v, lp = 100 - wp;
      const T = (res.byTopCategory[topOf.get(m)] ??= { markets: 0, winnerAt90: 0, loserAt90: 0 });
      for (const o of [res.overall, T]) { o.markets++; if (wp >= 100 * INTEGRITY.winnerMin) o.winnerAt90++; if (lp >= 100 * INTEGRITY.loserMax) o.loserAt90++; }
    }
    const sh = (o) => ({ ...o, winnerShare: o.markets ? r4(o.winnerAt90 / o.markets) : null, loserShare: o.markets ? r4(o.loserAt90 / o.markets) : null });
    res.overall = sh(res.overall); res.overall.pass = res.overall.winnerShare >= INTEGRITY.winnerShare && res.overall.loserShare <= INTEGRITY.loserShare;
    res.byTopCategory = Object.entries(res.byTopCategory).map(([top, o]) => ({ top, ...sh(o) })).sort((a, b) => b.markets - a.markets);
    return res;
  };
  const winnerAt90 = { chain: gateRun((m) => chainY.get(m) ?? null), archive: gateRun((m) => (chainY.has(m) ? archY.get(m) ?? null : null)), note: "Diagnostic only. The archive's integrity gate (last-10-fill price of the winner at 90 or more in 97% of markets, the loser in 1% or fewer), run on this entry's non-reserved closed markets that were in the gate's input and have a usable chain payout, once with chain labels and once with the archive's labels on the same markets." };
  departures.push("The winner-at-90 diagnostic is run on the non-reserved closed snapshot markets that were in the gate's input, not on all 166,342 gate markets, so that no reserved id and no market outside the snapshot is read from the chain.");
  const step1Doc = { coverageByCategory, agreement, disagreeShare, disagreeOverOnePercent: disagreeShare != null && disagreeShare > 0.01, disagreementsByCategory: disagreeByCat, disagreements, winnerAt90 };
  const step1Text = JSON.stringify(step1Doc) + "\n";
  writeFileSync(FILES.step1, step1Text);
  const step1Sha = shaText(step1Text);
  log(`\nSTEP 1 (labels only): chain and archive both usable for ${agreeAll.both}; agree ${agreeAll.agree} = ${pct(agreement.overall.rate, 3)}% [${pct(agreement.overall.lo, 3)}, ${pct(agreement.overall.hi, 3)}]; chain only ${agreeAll.chainOnly}, archive only ${agreeAll.archiveOnly}, neither ${agreeAll.neither}`);
  if (step1Doc.disagreeOverOnePercent) { log("DISAGREEMENT above 1%: every category, before Step 2:"); for (const d of disagreeByCat) log(`  ${d.category}: ${d.disagree} of ${d.both}`); }
  else if (disagreeByCat.length) log("disagreements by category:", disagreeByCat.map((d) => `${d.category} ${d.disagree}/${d.both}`).join("; "));
  log(`winner-at-90 diagnostic: chain labels winner share ${winnerAt90.chain.overall.winnerShare} loser share ${winnerAt90.chain.overall.loserShare} on ${winnerAt90.chain.overall.markets}; archive labels ${winnerAt90.archive.overall.winnerShare} / ${winnerAt90.archive.overall.loserShare} on ${winnerAt90.archive.overall.markets}`);
  log(`step 1 written: ${FILES.step1.replace(REPO, "")} sha256 ${step1Sha}`);

  // ============================================================ 10. STEP 2
  let atlas = null, dc = null, placebo = null, atlasPlacebo = null;
  const mk = (r) => ({
    market: r.market, event: r.event, category: r.category, horizon: r.horizon, band: r.band, cell: `polymarket|${r.category}|${r.horizon}|${r.band}`,
    p: Number(r.price_cents) / 100, cluster: r.cluster, half: r.half, anchorMs: Number(r.anchor_ms), tMs: Number(r.t_ms), anchorNy: r.anchor_ny, rule: r.rule,
    distinctTx: Number(r.distinct_tx), decided: r.decided_before_t === "1", election: r.election_window === "1", inBounds: r.in_outer_bounds === "1", entry2: entry2Keep(r),
    tk: { yes: { n: Number(r.taker_a_n) || 0, c: Number(r.taker_a_contracts) || 0, cents: r.taker_a_cents === "" ? null : Number(r.taker_a_cents), fee: Number(r.taker_a_fee) || 0 },
          no: { n: Number(r.taker_b_n) || 0, c: Number(r.taker_b_contracts) || 0, cents: r.taker_b_cents === "" ? null : Number(r.taker_b_cents), fee: Number(r.taker_b_fee) || 0 } },
    y: null,
  });
  const dropCounts = { reservedRows: P.rows.filter((r) => isRes(r.market)).length, seenRows: P.rows.filter((r) => !isRes(r.market) && seen.has(r.market)).length };
  if (coveragePass) {
    const base = P.rows.filter((r) => !isRes(r.market) && !seen.has(r.market)).map(mk);
    dropCounts.notClosedRows = base.filter((r) => !uniSet.has(r.market)).length;
    dropCounts.noUsablePayoutRows = base.filter((r) => uniSet.has(r.market) && !chainY.has(r.market)).length;
    dropCounts.splitPayoutRows = base.filter((r) => kindOf.get(r.market) === "split or 50/50").length;
    const scorable = base.filter((r) => chainY.has(r.market));

    // ---------------- discover-confirm (entry 2 design), discover outcomes first
    const dRows = scorable.filter((r) => r.entry2);
    const disc = dRows.filter((r) => r.half === "discover"), conf = dRows.filter((r) => r.half !== "discover");
    for (const r of disc) r.y = chainY.get(r.market);
    const discByCell = groupBy(disc, (r) => r.cell);
    const eligible = [];
    for (const id of powerOk) { const rs = discByCell.get(id) ?? []; const nC = new Set(rs.map((r) => r.cluster)).size; if (rs.length >= DISCOVER.minMarkets && nC >= DISCOVER.minClusters) eligible.push(id); }
    const discoverRank = (byCell, ysOf) => {
      const ranked = eligible.map((id) => ({ id, st: cellStats(byCell.get(id), ysOf(byCell.get(id))) }));
      ranked.sort((a, b) => Math.abs(b.st.z ?? 0) - Math.abs(a.st.z ?? 0) || b.st.events - a.st.events || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      return ranked;
    };
    const ranked = discoverRank(discByCell, (rs) => rs.map((r) => r.y));
    const carried = shortList(ranked);
    const discRow = (x, i) => { const pw0 = power.get(x.id); return { rank: i + 1, id: x.id, category: x.id.split("|")[1], horizon: x.id.split("|")[2], band: x.id.split("|")[3], markets: x.st.markets, events: x.st.events, clusters: x.st.clusters,
      said: r6(x.st.said), came: r6(x.st.came), gap: r6(x.st.gap), se: r6(x.st.se), z: r6(x.st.z), mde: r6(pw0.mde), side: x.st.gap < 0 ? "no" : "yes", carried: carried.some((c) => c.id === x.id) }; };
    const shortDoc = { registerId: REGISTER_ID, note: "Written from the discover half's chain outcomes only, before any confirm-half outcome was joined.", powerFile: { path: FILES.power.replace(REPO, ""), sha256: powerSha },
      cellsSearched: eligible.length, ranking: ranked.map(discRow), shortList: carried.map((x) => ({ ...discRow(x, ranked.findIndex((y) => y.id === x.id)) })) };
    const shortSha = writeFixed(FILES.shortlist, JSON.stringify(shortDoc, null, 1) + "\n", "short list");
    log(`\nDISCOVER: ${disc.length} scored discover rows; ${powerOk.length} cells pass the power gate, ${eligible.length} also have ${DISCOVER.minMarkets} markets and ${DISCOVER.minClusters} clusters; carried ${carried.length}`);

    // confirm outcomes joined only now
    for (const r of conf) r.y = chainY.get(r.market);
    const confByCell = groupBy(conf, (r) => r.cell);
    const takerRows = (rows, side) => { const out = []; let skipped = 0; for (const r of rows) { const t = r.tk[side]; if (!(t.n > 0 && t.c > 0 && t.cents != null)) { skipped++; continue; } const Pp = t.cents / 100; out.push({ r, P: Pp, feeRec: polyRecordedFeePerToken(t.fee, t.c, Pp), feeCons: FEES.polymarketConservative(Pp) }); } return { out, skipped }; };
    const tradeTest = (tr, ys, band, side) => {
      const evN = new Map(); for (const x of tr) evN.set(x.r.event, (evN.get(x.r.event) ?? 0) + 1);
      const res = {}; let hit = 0, hitW = 0, sw = 0, sP = 0;
      tr.forEach((x, i) => { const pay = side === "yes" ? ys[i] : 1 - ys[i]; const w = 1 / evN.get(x.r.event); hit += pay; hitW += w * pay; sw += w; sP += w * x.P; });
      for (const [name, feeOf] of [["recorded", (x) => x.feeRec], ["conservative", (x) => x.feeCons], ["zeroFee", () => 0]]) {
        const gS = new Map(), gW = new Map(); let swr = 0;
        tr.forEach((x, i) => { const pay = side === "yes" ? ys[i] : 1 - ys[i]; const ret = tradeReturn(pay, x.P, feeOf(x), band, x.r.anchorMs, x.r.tMs); const w = 1 / evN.get(x.r.event); swr += w * ret; gS.set(x.r.cluster, (gS.get(x.r.cluster) ?? 0) + w * ret); gW.set(x.r.cluster, (gW.get(x.r.cluster) ?? 0) + w); });
        const mean = sw > 0 ? swr / sw : null; const s = Float64Array.from(gS.values()), W = Float64Array.from(gW.values());
        const se = s.length >= 2 ? clusterSE(s, W, sw, mean) : null; const t = se > 0 ? mean / se : null;
        res[name] = { meanReturn: mean, se, t, p: wildP(s, W, sw, t, +1) };
      }
      return { markets: tr.length, events: evN.size, clusters: new Set(tr.map((x) => x.r.cluster)).size, hitRate: tr.length ? hit / tr.length : null, hitRateWeighted: sw > 0 ? hitW / sw : null, avgTakerPrice: sw > 0 ? sP / sw : null, ...res };
    };
    const confirmStage = (list, ysOf) => {
      const cells = list.map((x) => { const [, category, horizon, band] = x.id.split("|"); const rs = confByCell.get(x.id) ?? []; const dir = x.side === "yes" ? +1 : -1; const st = rs.length ? cellStats(rs, ysOf(rs)) : null; const p = st && st.z != null ? wildP(st.s, st.W, st.sw, st.z, dir) : null; return { x, category, horizon, band, rs, st, p, dir }; });
      const hF = holm(cells.map((c) => c.p));
      cells.forEach((c, i) => { c.holmF = hF[i]; c.enough = !!c.st && c.st.events >= CONFIRM.minEvents && c.st.clusters >= CONFIRM.minClusters; c.forecastConfirmed = c.holmF.clears && c.enough; });
      return { m: list.length, cells };
    };
    const tradeStage = (stage, ysOf) => {
      for (const c of stage.cells) { const { out: tr, skipped } = takerRows(c.rs, c.x.side); c.tradeSkipped = skipped; c.trade = tradeTest(tr, ysOf(tr.map((t) => t.r)), c.band, c.x.side); }
      const hR = holm(stage.cells.map((c) => c.trade.recorded.p)), hC = holm(stage.cells.map((c) => c.trade.conservative.p));
      stage.cells.forEach((c, i) => { c.holmR = hR[i]; c.holmC = hC[i]; c.tradeConfirmed = c.forecastConfirmed && hR[i].clears && hC[i].clears && c.trade.recorded.meanReturn > 0 && c.trade.conservative.meanReturn > 0 && c.trade.clusters >= CONFIRM.minTakerClusters; });
      return stage;
    };
    const real = tradeStage(confirmStage(carried, (rs) => rs.map((r) => r.y)), (rs) => rs.map((r) => r.y));

    // F7 placebo: 200 seeds, cluster copula rho 0.3 over every scorable row, the whole pipeline on each
    const simIdx = new Map(dRows.map((r, i) => [r, i]));
    const tP = Date.now(); const seeds = [];
    for (let k = 0; k < PLACEBO.seeds; k++) {
      const seed = PLACEBO.seed0 + k, ys = copulaDraw(dRows, seed);
      const yOf = (rs) => rs.map((r) => ys[simIdx.get(r)]);
      const sl = shortList(discoverRank(discByCell, yOf)); const st = confirmStage(sl, yOf);
      const anyF = st.cells.some((c) => c.forecastConfirmed); let anyT = false;
      if (anyF) { tradeStage(st, yOf); anyT = st.cells.some((c) => c.tradeConfirmed); }
      seeds.push({ seed, carried: sl.length, forecastConfirmed: st.cells.filter((c) => c.forecastConfirmed).length, anyForecastConfirmed: anyF, anyTradeConfirmed: anyT });
    }
    placebo = { seeds: PLACEBO.seeds, seedRange: [PLACEBO.seed0, PLACEBO.seed0 + PLACEBO.seeds - 1], rho: PLACEBO.polymarketCopulaRho,
      seedsCarryingAnyCell: seeds.filter((s) => s.carried > 0).length, meanCellsCarried: r4(seeds.reduce((a, s) => a + s.carried, 0) / PLACEBO.seeds),
      seedsForecastConfirmingAnyCell: seeds.filter((s) => s.anyForecastConfirmed).length, seedsTradeConfirmingAnyCell: seeds.filter((s) => s.anyTradeConfirmed).length, voidAboveSeeds: PLACEBO.entry2VoidSeeds };
    placebo.void = placebo.seedsForecastConfirmingAnyCell > PLACEBO.entry2VoidSeeds;
    log(`placebo (copula): ${((Date.now() - tP) / 1000).toFixed(1)} s; ${placebo.seedsForecastConfirmingAnyCell} of 200 seeds forecast-confirmed a cell (void above ${PLACEBO.entry2VoidSeeds})`);

    const HALF = (st) => st ? { markets: st.markets, events: st.events, clusters: st.clusters, said: r4(st.said), came: r4(st.came), gap: r4(st.gap), se: r4(st.se), z: r4(st.z) } : { markets: 0, events: 0, clusters: 0, said: null, came: null, gap: null, se: null, z: null };
    const electionRows = scorable.filter((r) => r.election && !r.decided && r.inBounds);
    const carriedOut = real.cells.map((c) => {
      const trf = (o, h) => ({ meanReturn: r4(o.meanReturn), se: r4(o.se), p: r4(o.p), holmAdjustedP: h ? r4(h.adjustedP) : null, clearsHolm: h ? h.clears : false });
      const before = c.rs.filter((r) => r.anchorNy < POLYMARKET.secondarySplit), after = c.rs.filter((r) => r.anchorNy >= POLYMARKET.secondarySplit);
      const el = electionRows.filter((r) => r.cell === c.x.id);
      return {
        id: c.x.id, category: c.category, horizon: c.horizon, band: c.band, side: c.x.side,
        discover: HALF(ranked.find((y) => y.id === c.x.id).st), mde: r4(power.get(c.x.id).mde),
        forecast: { ...HALF(c.st), p: r4(c.p), holmRank: c.holmF.rank, holmBar: r6(c.holmF.bar), holmAdjustedP: r4(c.holmF.adjustedP), clearsHolm: c.holmF.clears, enoughEventsAndClusters: c.enough, confirmed: c.forecastConfirmed },
        trade: { marketsInCell: c.rs.length, marketsTraded: c.trade.markets, marketsSkippedNoTrade: c.tradeSkipped, clusters: c.trade.clusters, hitRate: r4(c.trade.hitRate), avgTakerPrice: r4(c.trade.avgTakerPrice),
          recorded: trf(c.trade.recorded, c.holmR), conservative: trf(c.trade.conservative, c.holmC), zeroFee: trf(c.trade.zeroFee, null), capitalCharge: EXTREME_BANDS.has(c.band), confirmed: c.tradeConfirmed },
        verdict: c.tradeConfirmed ? "TRADE-CONFIRMED" : c.forecastConfirmed ? "FORECAST-CONFIRMED" : "found on early data, not repeated",
        split20250630: { before: HALF(before.length ? cellStats(before, before.map((r) => r.y)) : null), from: HALF(after.length ? cellStats(after, after.map((r) => r.y)) : null) },
        electionWindow: el.length ? HALF(cellStats(el, el.map((r) => chainY.get(r.market)))) : null,
        exactly2Transactions: (discByCell.get(c.x.id) ?? []).concat(c.rs).filter((r) => r.distinctTx === 2).length,
      };
    });
    const nT = carriedOut.filter((c) => c.trade.confirmed).length, nF = carriedOut.filter((c) => c.forecast.confirmed).length;
    dc = { scoredDiscover: disc.length, scoredConfirm: conf.length, questions: new Set(dRows.map((r) => r.market)).size, powerCells: power.size, powerOk: powerOk.length, tooFew: power.size - powerOk.length,
      cellsSearched: eligible.length, carried: carried.length, forecastConfirmed: nF, tradeConfirmed: nT, shortlistFile: { path: FILES.shortlist.replace(REPO, ""), sha256: shortSha },
      discoverTop30: ranked.slice(0, 30).map(discRow), cells: carriedOut, electionWindowRowsExcluded: electionRows.length };
    log(`CONFIRM: ${carried.length} carried; forecast-confirmed ${nF}; trade-confirmed ${nT}`);
    for (const c of carriedOut) log(`  ${c.id} side ${c.side}: discover z ${c.discover.z}; confirm said ${pct(c.forecast.said)} came ${pct(c.forecast.came)} p ${c.forecast.p} -> ${c.forecast.confirmed ? "CONFIRMED" : "no"}; trade ${c.trade.marketsTraded} mkts, recorded ${pct(c.trade.recorded.meanReturn, 2)}% conservative ${pct(c.trade.conservative.meanReturn, 2)}% -> ${c.verdict}`);

    // ---------------- atlas (descriptive), all scorable rows; decided-before-T rows in their own table
    const GAME = "sports game markets (all leagues)";
    const atlasRows = scorable.filter((r) => !r.decided).map((r) => ({ ...r, y: chainY.get(r.market) }));
    const decidedRows = scorable.filter((r) => r.decided).map((r) => ({ ...r, y: chainY.get(r.market) }));
    const bandIx = new Map(BANDS.map(([lo, hi], i) => [`[${lo},${hi}${hi === 100 ? "]" : ")"}`, i]));
    const scoreAtlas = (rows, catKey) => {
      const out = [];
      for (const [id, rs] of groupBy(rows, (r) => `polymarket|${catKey(r)}|${r.horizon}|${r.band}`)) {
        const [, category, horizon, band] = id.split("|");
        const s = atlasCellStats(rs, rs.map((r) => r.y));
        out.push({ id, category, horizon, band, ...s, shown: s.markets >= SHOW.minMarkets && s.clusters >= SHOW.minClusters, rows: rs });
      }
      return out.sort((a, b) => a.category.localeCompare(b.category) || HORIZONS.indexOf(a.horizon) - HORIZONS.indexOf(b.horizon) || bandIx.get(a.band) - bandIx.get(b.band));
    };
    const cellsA = scoreAtlas(atlasRows, (r) => r.category);
    // sports game markets as their own pooled category (rows anchored by the kickoff rule), re-clustered by the frozen key on the pooled name
    const gameRows = atlasRows.filter((r) => String(r.rule).startsWith("game ")).map((r) => ({ ...r, cluster: `${GAME}|${nyDate(r.anchorMs)}` }));
    const cellsG = scoreAtlas(gameRows, () => GAME);
    const allCells = cellsA.concat(cellsG);
    const shown = allCells.filter((c) => c.shown);
    // atlas F7 placebo: 200 seeds, share of shown cells with |z| > 2. As in the frozen atlas, ONE draw per
    // seed over every atlas row (their own clusters), so a market's simulated outcome is the same in
    // every cell it sits in (its category cell and the pooled game cell) and cells sharing a cluster
    // move together. (Review 2026-12-02: the first version drew each cell separately from the same seed.)
    const simKey = (r) => r.market + "|" + r.horizon;
    const simIx = new Map(atlasRows.map((r, i) => [simKey(r), i]));
    if (simIx.size !== atlasRows.length) { console.error("market|horizon is not unique among atlas rows: stopping"); process.exit(2); }
    const shares = [];
    for (let s = 1; s <= PLACEBO.seeds; s++) {
      const ysAll = copulaDraw(atlasRows, PLACEBO.seed0 + s * 7919);
      let bigZ = 0;
      for (const c of shown) { const st = atlasCellStats(c.rows, c.rows.map((r) => ysAll[simIx.get(simKey(r))])); if (st.z != null && Math.abs(st.z) > 2) bigZ++; }
      shares.push(shown.length ? bigZ / shown.length : 0);
    }
    const meanShare = shares.reduce((a, b) => a + b, 0) / (shares.length || 1);
    atlasPlacebo = { seeds: PLACEBO.seeds, rho: PLACEBO.polymarketCopulaRho, meanShareAbsZOver2: r4(meanShare), maxShare: r4(Math.max(...shares)), warnAbove: PLACEBO.atlasWarnShare, warn: meanShare > PLACEBO.atlasWarnShare };
    const zOut = (z) => (atlasPlacebo.warn ? null : r4(z));
    const cellOut = (c) => ({ id: c.id, category: c.category, horizon: c.horizon, band: c.band, markets: c.markets, clusters: c.clusters, avgPrice: r4(c.avgPrice), cameTrue: r4(c.cameTrue), gap: r4(c.gap),
      seCluster: r4(c.seCluster), seMarket: r4(c.seEvent), z: zOut(c.z), logLoss: r4(c.logLoss), brier: r4(c.brier), shown: c.shown });
    const decidedCells = scoreAtlas(decidedRows, (r) => r.category).map(cellOut);
    const byCatH = []; for (const [k, rs] of groupBy(atlasRows, (r) => r.category + "|" + r.horizon)) { const s = atlasCellStats(rs, rs.map((r) => r.y)); byCatH.push({ category: k.split("|")[0], horizon: k.split("|")[1], markets: s.markets, avgPrice: r4(s.avgPrice), cameTrue: r4(s.cameTrue), logLoss: r4(s.logLoss), brier: r4(s.brier) }); }
    atlas = { rowsScored: atlasRows.length, markets: new Set(atlasRows.map((r) => r.market)).size, cells: allCells.length, shownCells: shown.length, shown: shown.map(cellOut), allCells: allCells.map(cellOut), decidedAwaitingSettlement: decidedCells,
      logLossAndBrierByCategoryAndHorizon: byCatH.sort((a, b) => a.category.localeCompare(b.category) || HORIZONS.indexOf(a.horizon) - HORIZONS.indexOf(b.horizon)) };
    log(`ATLAS: ${atlasRows.length} rows, ${allCells.length} cells, shown ${shown.length}; placebo mean share |z| > 2 = ${pct(meanShare, 2)}% (${atlasPlacebo.warn ? "WARN: counts only" : "z shown"})`);
  } else {
    log("\nSTEP 2 not run: the coverage gate failed, so the entry is VOID.");
  }

  // ============================================================ 11. verdict and output
  let verdict, headline, siteChange;
  const N = dc?.questions ?? 0;
  if (!coveragePass) {
    const asked = U - (kinds["not fetched (host refused)"] ?? 0);
    const ag = agreement.overall;
    if (refused) {
      verdict = `VOID (partly run): the coverage gate failed because the only allowed chain host (${HOST.replace("https://", "")}) answered ${refused.why} after ${asked.toLocaleString("en-US")} of ${U.toLocaleString("en-US")} non-reserved closed markets had been asked, and the entry forbids retrying or switching host. Usable payouts ${usable.toLocaleString("en-US")} of ${U.toLocaleString("en-US")} = ${pct(coverage, 2)}% (needs 95%). Step 1 ran on what was read: of the ${asked} asked, ${usable} paid [1,0] or [0,1] and ${splitDropped} split; chain and archive labels agreed on ${ag.agree} of ${ag.both} (${pct(ag.rate, 2)}%, 95% interval ${pct(ag.lo, 2)} to ${pct(ag.hi, 2)}). Step 2 (atlas, discover-confirm, placebo) was not run; no cell was searched.`;
      headline = `Void: the one public blockchain server this check was allowed to use stopped answering after ${asked.toLocaleString("en-US")} of ${U.toLocaleString("en-US")} past Polymarket questions, so the check could not say whether any kind of Polymarket bet was mispriced.`;
      siteChange = `No change to the Polymarket 'kinds of bets' record and no atlas rows: this check is void because the on-chain results could not be read (the server refused after ${asked.toLocaleString("en-US")} questions). If shown at all, show it as 'not run' with the small label check (${ag.agree} of ${ag.both} on-chain answers matched the archive's). The non-reserved half was NOT searched, so it stays unused.`;
    } else {
      verdict = `VOID: coverage gate failed. A usable on-chain payout was found for ${usable} of ${U} non-reserved closed snapshot markets (${pct(coverage, 2)}%; the gate needs 95%). Step 2 was not run.`;
      headline = `We could not check Polymarket's past bets: the blockchain gave a clear final answer for only ${pct(coverage, 1)} in 100 of the questions, short of the 95 we required.`;
      siteChange = "No change to the Polymarket 'kinds of bets' record and no atlas rows. Show that this check was void because too few on-chain results could be read.";
    }
  } else if (placebo.void) {
    verdict = `VOID: the F7 copula placebo forecast-confirmed a cell in ${placebo.seedsForecastConfirmingAnyCell} of 200 simulated seeds (more than ${PLACEBO.entry2VoidSeeds}), so the bar is not trustworthy. As computed: ${dc.tradeConfirmed} trade-confirmed, ${dc.forecastConfirmed} forecast-confirmed of ${dc.carried} carried (${dc.cellsSearched} searched). Coverage ${pct(coverage, 2)}%.`;
    headline = "The test of Polymarket's past bets was void: on made-up outcomes it 'found' patterns too often, so its real findings cannot be trusted.";
    siteChange = "Publish the descriptive Polymarket atlas rows (how often bets at each price came true), marked with the placebo warning if it applies. Make no claim that any kind of Polymarket bet was or was not mispriced.";
  } else if (dc.tradeConfirmed > 0) {
    verdict = `PASS (a): ${dc.tradeConfirmed} cell(s) TRADE-CONFIRMED (${dc.cells.filter((c) => c.trade.confirmed).map((c) => c.id).join("; ")}). ${dc.cellsSearched} cells searched, ${dc.carried} carried; placebo ${placebo.seedsForecastConfirmingAnyCell}/200. Coverage ${pct(coverage, 2)}%.`;
    headline = `In Polymarket's past, ${dc.tradeConfirmed} kind(s) of bet were mispriced in a way that held up on later data and paid after fees.`;
    siteChange = "Publish the Polymarket atlas rows and list the trade-confirmed kind(s) of bet; each enters the forward tally as 'archive-lean:<cell id>'.";
  } else {
    verdict = `FAIL, recorded null (b): ${dc.cellsSearched} powered cells searched on the discover half, ${dc.carried} carried, ${dc.forecastConfirmed} forecast-confirmed, 0 trade-confirmed after both fee rules and the capital charge. Placebo ${placebo.seedsForecastConfirmingAnyCell}/200 seeds (void above ${PLACEBO.entry2VoidSeeds}). Coverage ${pct(coverage, 2)}%. ${dc.questions} non-reserved questions.`;
    headline = `Checked against the blockchain's final answers, no kind of Polymarket bet was mispriced after costs across ${dc.questions.toLocaleString("en-US")} past questions; the price was the best forecast.`;
    siteChange = `The Polymarket 'kinds of bets' record says: no kind was mispriced after costs on ${dc.questions.toLocaleString("en-US")} non-reserved questions (${dc.cellsSearched} kinds searched). Publish the descriptive atlas rows (bets like this came true N in 100). The non-reserved half may not be searched again.`;
  }
  const result = {
    generatedAt: new Date().toISOString(), registerId: REGISTER_ID, registered: entry.registered,
    verdict, headline, siteChange,
    outcomeSource: `On-chain payout of the Conditional Tokens contract ${CTF} on Polygon (payoutDenominator and payoutNumerators by eth_call at ${HOST.replace("https://", "")}); [1,0] = outcome 0 came true, [0,1] = outcome 1 came true; anything else is dropped.`,
    hashes: { snapshot: SNAPSHOT.map(({ path, sha256 }) => ({ path, sha256 })), referenceCode, reservedFile: reservedFileSha, seenFile: seenSha, powerFile: powerSha, universeFile: universeSha, labelsFile: labelsSha, step1File: step1Sha },
    reservation: { snapshotMarkets: snapMarkets.length, reserved: reservedConds.length, notReserved: openConds.length, listSha256: reservedListSha, file: FILES.reserved.replace(REPO, "") },
    excludedAsSeen: { markets: seen.size, nonReserved: seenNonReserved, byExperiment: seenCount, sources: seenSources },
    coverageGate: { universe: U, usable, share: r4(coverage), needs: 0.95, pass: coveragePass, payoutKinds: kinds, splitOr5050Dropped: splitDropped, splitOr5050Share: r4(U ? splitDropped / U : null),
      askedOfChain: U - (kinds["not fetched (host refused)"] ?? 0), splitOr5050ShareOfAsked: r4(U - (kinds["not fetched (host refused)"] ?? 0) ? splitDropped / (U - (kinds["not fetched (host refused)"] ?? 0)) : null),
      cachedChainAnswers: cache.size, notClosedInArchive: notClosed, hostRefused: refused, fetch: fetchLog, fetchNote: "fetch counts only this run's requests; cachedChainAnswers counts every answer kept from all runs" },
    step1: { agreementOverall: agreement.overall, agreementByCategory: agreement.byCategory, coverageByCategory, disagreeShare: r4(disagreeShare), disagreeOverOnePercent: step1Doc.disagreeOverOnePercent, disagreementsByCategory: disagreeByCat },
    winnerAt90Diagnostic: { chain: winnerAt90.chain.overall, archive: winnerAt90.archive.overall, chainByTop: winnerAt90.chain.byTopCategory, note: winnerAt90.note },
    power: { statement: `Power gate recomputed on the non-reserved, not-seen half before any outcome join (MDE <= ${POWER.maxMdePoints} points, confirm half >= ${POWER.minConfirmEvents} markets and ${POWER.minConfirmClusters} clusters): ${powerOk.length} of ${power.size} Polymarket cells pass; the other ${power.size - powerOk.length} are reported as too few.`, cells: power.size, pass: powerOk.length, tooFew: power.size - powerOk.length, frozenFullSnapshotPass: frozenOk.size },
    dropCounts,
    discoverConfirm: dc ? { ...dc } : null,
    placebo, atlasPlacebo,
    atlas: atlas ? { rowsScored: atlas.rowsScored, markets: atlas.markets, cells: atlas.cells, shownCells: atlas.shownCells, shown: atlas.shown, decidedAwaitingSettlement: atlas.decidedAwaitingSettlement.filter((c) => c.shown), logLossAndBrierByCategoryAndHorizon: atlas.logLossAndBrierByCategoryAndHorizon } : null,
    departures,
    plainWords: {
      chainPayout: "The final answer recorded on the blockchain when Polymarket settled the question: which side was paid.",
      coverageGate: "Before scoring, at least 95 in 100 of the questions had to have a clear on-chain answer.",
      reserved: "Half the questions, picked by a fixed scramble of their ids, were set aside unread for later studies.",
      placebo: "The same search run on made-up outcomes; if it 'finds' something too often, the real search cannot be trusted.",
      afterCosts: "After the trading fee (as recorded, and a stricter 5% x P x (1-P) rule) and a 5%-a-year charge for money tied up in near-certain bets.",
    },
  };
  writeFileSync(FILES.full, JSON.stringify({ ...result, atlasAllCells: atlas?.allCells ?? null, discoverRankingAll: dc ? JSON.parse(readFileSync(FILES.shortlist, "utf8")).ranking : null, step1Disagreements: disagreements }, null, 1));
  const TYPE = `export type OnchainAtlasCell = { id: string; category: string; horizon: string; band: string; markets: number; clusters: number; avgPrice: number | null; cameTrue: number | null; gap: number | null; seCluster: number | null; seMarket: number | null; z: number | null; logLoss: number | null; brier: number | null; shown: boolean };
export type OnchainAtlas = {
  generatedAt: string; registerId: string; registered: string; verdict: string; headline: string; siteChange: string; outcomeSource: string;
  hashes: Record<string, unknown>;
  reservation: { snapshotMarkets: number; reserved: number; notReserved: number; listSha256: string; file: string };
  excludedAsSeen: { markets: number; nonReserved: number; byExperiment: Record<string, number>; sources: { source: string; items: number; note?: string }[] };
  coverageGate: { universe: number; usable: number; share: number | null; needs: number; pass: boolean; payoutKinds: Record<string, number>; splitOr5050Dropped: number; splitOr5050Share: number | null; askedOfChain: number; splitOr5050ShareOfAsked: number | null; cachedChainAnswers: number; fetchNote: string; notClosedInArchive: number; hostRefused: { host: string; at: string; why: string } | null; fetch: Record<string, number | null> };
  step1: { agreementOverall: Record<string, number | null>; agreementByCategory: ({ category: string } & Record<string, number | string | null>)[]; coverageByCategory: Record<string, number | string | null>[]; disagreeShare: number | null; disagreeOverOnePercent: boolean; disagreementsByCategory: { category: string; disagree: number; both: number; share: number | null }[] };
  winnerAt90Diagnostic: { chain: Record<string, number | boolean | null>; archive: Record<string, number | boolean | null>; chainByTop: Record<string, number | string | null>[]; note: string };
  power: { statement: string; cells: number; pass: number; tooFew: number; frozenFullSnapshotPass: number };
  dropCounts: Record<string, number>;
  discoverConfirm: Record<string, unknown> | null;
  placebo: Record<string, unknown> | null; atlasPlacebo: Record<string, unknown> | null;
  atlas: { rowsScored: number; markets: number; cells: number; shownCells: number; shown: OnchainAtlasCell[]; decidedAwaitingSettlement: OnchainAtlasCell[]; logLossAndBrierByCategoryAndHorizon: Record<string, number | string | null>[] } | null;
  departures: string[];
  plainWords: Record<string, string>;
};
`;
  const ts = "// Generated by `node scripts/backtest-onchain-atlas.mjs`. Do not edit by hand.\n" +
    `// Register entry ${REGISTER_ID}. Full tables: data/cache/onchain-atlas-full.json.\n` + TYPE +
    `export const onchainAtlas: OnchainAtlas = ${JSON.stringify(result, null, 1)};\n`;
  writeFileSync(REPO + "src/lib/onchain-atlas-results.ts", ts);
  log(`\nwrote data/cache/onchain-atlas-full.json and src/lib/onchain-atlas-results.ts (${(ts.length / 1024).toFixed(0)} KB)`);
  log(`\nVERDICT: ${verdict}\nHEADLINE: ${headline}`);
  log(`done in ${((Date.now() - t0all) / 1000).toFixed(1)} s`);
}
