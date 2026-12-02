// Register entry 2026-12-02-archive-calibration-atlas: stage B (the scoring of the atlas).
//
// Run with `node scripts/backtest-archive-atlas.mjs` from the repo root. Re-runnable.
//
// What it does, in order:
//   1. Checks the sha256 of every stage-A snapshot file and of every frozen rule file
//      (scripts/atlas/*, blockts_step20.bin) against the values the workflow and the register
//      give. Any mismatch stops the run before anything else is read.
//   2. Loads the frozen snapshot rows (prices only, no outcome) and prints their shapes and counts.
//   3. ORDER GATE. The entry says "Stage B of this entry runs only AFTER entry 2's confirm results
//      are written and hashed", and cells.mjs ORDER puts the atlas at step 6, after the snapshot
//      hashes are recorded under snapshotFrozen (step 2) and after entry 2's short list (step 4)
//      and confirm results (step 5) are hashed. Reading any outcome before then would show the
//      confirm half of entry 2 early (fault F6) and void entry 2. So this script refuses to read
//      any result until the register shows all three, and exits with code 3 if they are missing.
//   4. Only past the gate: reads Kalshi `result` for the snapshot's tickers (the frozen
//      archive-io.mjs refuses result columns by design, so this file reads them itself with
//      hyparquet, and only here), drops 'void' rows (result not yes/no) and counts them, and
//      scores every cell: markets, events, clusters, average price, share that came true, gap,
//      cluster and event-only standard errors, z, log loss, Brier, seen marks. Polymarket is
//      scored only if the integrity gate passed overall (it did not: see integrity-gate.json),
//      so no Polymarket outcome is read.
//   5. The registered placebo (200 fixed seeds, one winner per Kalshi event whose prices sum to
//      0.8 to 1.2), then writes data/cache/atlas/archive-atlas-full.json and
//      src/lib/archive-atlas-results.ts.
//
// `--dry-placebo` runs steps 1, 2 and the whole of stage B on SIMULATED outcomes only (the
// placebo draw of seed 0), to check the machinery without reading any result. It writes only
// data/cache/atlas/archive-atlas-dryrun.json and data/cache/atlas/archive-atlas-dryrun.ts.
import { createHash } from "node:crypto";
import { readFileSync, existsSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { REPO, KALSHI as KDIR, nyDate, rng } from "./atlas/archive-io.mjs";
import {
  ORDER, SHOW, PLACEBO, POOL_SPORTS_BELOW_CLUSTERS, POOLED_SPORTS, BANDS, HORIZONS, SAME_QUESTION, INTEGRITY, clusterKey,
} from "./atlas/cells.mjs";

const REGISTER_ID = "2026-12-02-archive-calibration-atlas";
const ENTRY2_ID = "2026-12-02-archive-discover-confirm";
const ATLAS = REPO + "data/cache/atlas/";
const DRY = process.argv.includes("--dry-placebo");
const SNAPSHOT = [
  { path: "data/cache/atlas/kalshi-snapshot.tsv", sha256: "21cc1200de9620b0e58a8c25ac9e8a4509927f24e4e44f45131c0171679822fe", rows: 171451 },
  { path: "data/cache/atlas/polymarket-snapshot.tsv", sha256: "146e02d6dcf3e052c2f8eee713783f998fe9ff9f191dc083c6757e74d841e77a", rows: 143717 },
  { path: "data/cache/atlas/matched-questions.tsv", sha256: "b0d44a246e1ebe97b50225ab95823a58ad4c77b47ddcebccfac52c93d88ee422", rows: 6667 },
  { path: "data/cache/atlas/matched-leadlag.json", sha256: "815c4eb357ede9428daa3af1fa579815f4de175828f5ff0309b665a0e42c35f0", rows: 3249 },
  { path: "data/cache/atlas/drop-counts.json", sha256: "fbc5b69760e6edf77c050f8842d907466816aed49a2886fec02e920dddcdf8c8", rows: 4 },
  { path: "data/cache/atlas/median-dates.json", sha256: "504d30e7a61d914211366b3f4854df7b7055016d517a9c41fe982e0ec9d10547", rows: 3 },
  { path: "data/cache/atlas/power-table.tsv", sha256: "33c64269730bb437f720309b1f677f4c1e105e0584c49bbaf0838a01d26a1a70", rows: 2185 },
];
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const log = (...a) => console.log(...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);

// ============================================================ 1. hashes
log(`# ${REGISTER_ID}: stage B${DRY ? " (DRY RUN on simulated outcomes; no result is read)" : ""}`);
let bad = 0;
for (const f of SNAPSHOT) {
  const h = sha(REPO + f.path);
  const ok = h === f.sha256;
  log(`snapshot ${ok ? "ok      " : "MISMATCH"} ${f.path} ${h}`);
  if (!ok) bad++;
}
const register = JSON.parse(readFileSync(REPO + "research/register.json", "utf8"));
const entries = (Array.isArray(register) ? register : register.entries ?? register.tests ?? Object.values(register)).flat();
const entry = entries.find((e) => e && e.id === REGISTER_ID);
const entry2 = entries.find((e) => e && e.id === ENTRY2_ID);
if (!entry || !entry2) { console.error("register entries not found"); process.exit(2); }
for (const [p, h] of Object.entries(entry.frozenFiles.files)) {
  const got = sha(REPO + p);
  if (got !== h) { log(`frozen   MISMATCH ${p} ${got} (register ${h})`); bad++; }
}
log(`frozen rule files: ${Object.keys(entry.frozenFiles.files).length} checked against the register`);
if (bad) { console.error(`${bad} hash mismatch(es): stopping before anything else is read.`); process.exit(2); }

// ============================================================ 2. snapshot rows, shapes and counts
function loadTsv(path) {
  const lines = readFileSync(path, "utf8").split("\n").filter(Boolean);
  const head = lines[0].split("\t");
  return { head, rows: lines.slice(1).map((l) => { const v = l.split("\t"); const o = {}; head.forEach((k, i) => { o[k] = v[i]; }); return o; }) };
}
const K = loadTsv(REPO + SNAPSHOT[0].path), P = loadTsv(REPO + SNAPSHOT[1].path);
for (const [name, t, f] of [["kalshi", K, SNAPSHOT[0]], ["polymarket", P, SNAPSHOT[1]]]) {
  if (t.rows.length !== f.rows) { console.error(`${name}: ${t.rows.length} rows, expected ${f.rows}`); process.exit(2); }
}
const count = (rows, key) => { const m = {}; for (const r of rows) { const k = key(r); m[k] = (m[k] ?? 0) + 1; } return m; };
log(`\nkalshi snapshot: ${K.rows.length} rows x ${K.head.length} columns; markets ${new Set(K.rows.map((r) => r.market)).size}; events ${new Set(K.rows.map((r) => r.event)).size}; categories ${new Set(K.rows.map((r) => r.category)).size}`);
log("  by horizon", count(K.rows, (r) => r.horizon));
log("  seen rows", K.rows.filter((r) => r.seen === "1").length, "| election-window rows", K.rows.filter((r) => r.election_window === "1").length);
log(`polymarket snapshot: ${P.rows.length} rows x ${P.head.length} columns; markets ${new Set(P.rows.map((r) => r.market)).size}; categories ${new Set(P.rows.map((r) => r.category)).size}`);
log("  by horizon", count(P.rows, (r) => r.horizon));
log("  decided, awaiting settlement rows", P.rows.filter((r) => r.decided_before_t === "1").length);
const anchorRange = (rows) => { let lo = "9999", hi = "0000"; for (const r of rows) { if (r.anchor_ny < lo) lo = r.anchor_ny; if (r.anchor_ny > hi) hi = r.anchor_ny; } return { firstAnchor: lo, lastAnchor: hi }; };
const kRange = anchorRange(K.rows), pRange = anchorRange(P.rows);
log("  kalshi anchors", kRange, "| polymarket anchors", pRange);
const gate = JSON.parse(readFileSync(ATLAS + "integrity-gate.json", "utf8"));
log(`integrity gate (Polymarket): overall winner share ${gate.overall.winnerShare} (needs ${INTEGRITY.winnerShare}), loser share ${gate.overall.loserShare} (max ${INTEGRITY.loserShare}) -> ${gate.overall.pass ? "PASS" : "FAIL"}`);
const drops = JSON.parse(readFileSync(REPO + SNAPSHOT[4].path, "utf8"));

// ============================================================ 3. order gate
function orderGate() {
  const missing = [];
  const atlasText = JSON.stringify(entry.snapshotFrozen ?? null);
  if (!entry.snapshotFrozen) missing.push(`register ${REGISTER_ID} has no 'snapshotFrozen' (stage A: "Record their sha256 under snapshotFrozen BEFORE stage B")`);
  else for (const f of SNAPSHOT) if (!atlasText.includes(f.sha256)) missing.push(`snapshotFrozen does not hold the sha256 of ${f.path}`);
  const e2 = JSON.stringify(entry2);
  const shortlist = REPO + "research/archive-shortlist.json";
  if (!existsSync(shortlist)) missing.push("research/archive-shortlist.json (entry 2 short list) does not exist");
  else if (!e2.includes(sha(shortlist))) missing.push(`the sha256 of research/archive-shortlist.json is not recorded in ${ENTRY2_ID}`);
  const confirm = REPO + "src/lib/archive-confirm-results.ts";
  if (!existsSync(confirm)) missing.push("src/lib/archive-confirm-results.ts (entry 2 confirm results) does not exist");
  else if (!e2.includes(sha(confirm))) missing.push(`the sha256 of src/lib/archive-confirm-results.ts is not recorded in ${ENTRY2_ID}`);
  return missing;
}
const missing = orderGate();
log("\norder of work (cells.mjs ORDER):"); for (const s of ORDER) log("  " + s);
if (missing.length) {
  log("\nORDER GATE: closed. Stage B may not read any outcome yet:");
  for (const m of missing) log("  - " + m);
  if (!DRY) { log("\nNo result was read. Nothing was written. Exit 3."); process.exit(3); }
  log("  (dry run: continuing on simulated outcomes only)");
} else log("\nORDER GATE: open (snapshotFrozen recorded; entry 2 short list and confirm results hashed).");

// ============================================================ 4. outcomes
// Kalshi rows carry: category, horizon, band, price (prob), event, cluster, seen, election flag.
const kRows = K.rows.map((r) => ({
  market: r.market, event: r.event, series: r.series, category: r.category, horizon: r.horizon, band: r.band,
  p: Number(r.price_cents) / 100, cluster: r.cluster, seen: r.seen === "1", election: r.election_window === "1", anchor: r.anchor_ny, anchorMs: Number(r.anchor_ms), y: null,
}));
const voidCounts = {}; // category -> horizon -> n
let resultSource;
if (!DRY) {
  // The ONLY place an outcome is read. Kalshi markets.result for the snapshot's tickers.
  const want = new Set(kRows.map((r) => r.market));
  const res = new Map();
  const files = readdirSync(KDIR + "markets/").filter((f) => f.endsWith(".parquet")).sort();
  const t0 = Date.now();
  for (const f of files) {
    const rows = await parquetReadObjects({ file: await asyncBufferFromFile(KDIR + "markets/" + f), compressors, columns: ["ticker", "result"] });
    for (const { ticker, result } of rows) if (want.has(ticker)) res.set(ticker, result);
  }
  log(`kalshi results read: ${files.length} market files, ${res.size} of ${want.size} snapshot tickers found, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  for (const r of kRows) { const v = res.get(r.market); r.y = v === "yes" ? 1 : v === "no" ? 0 : null; }
  resultSource = "kalshi markets.result (yes = 1, no = 0; anything else is void)";
} else {
  const sim = simulateKalshi(kRows, 0);
  kRows.forEach((r, i) => { r.y = sim[i]; });
  resultSource = "SIMULATED (placebo seed 0); dry run, no result read";
}
const scored = [];
for (const r of kRows) {
  if (r.y == null) { ((voidCounts[r.category] ??= {})[r.horizon] = (voidCounts[r.category]?.[r.horizon] ?? 0) + 1); continue; }
  scored.push(r);
}
log(`kalshi rows scored ${scored.length}, void (result not yes/no) ${kRows.length - scored.length}`);

// ============================================================ stage B machinery
const cellId = (c, h, b) => `kalshi|${c}|${h}|${b}`;
/** Sports pooling: a league or bet type with fewer than 30 clusters in a (category, horizon, band)
 *  cell moves into 'other sports' for that horizon and band. Decided once on the scored rows. */
function assignCells(rows) {
  const clusters = new Map();
  for (const r of rows) { const k = cellId(r.category, r.horizon, r.band); (clusters.get(k) ?? clusters.set(k, new Set()).get(k)).add(r.cluster); }
  const pooled = new Set();
  for (const r of rows) {
    let cat = r.category;
    if (cat.startsWith("sports /") && clusters.get(cellId(cat, r.horizon, r.band)).size < POOL_SPORTS_BELOW_CLUSTERS) {
      pooled.add(cat + "|" + r.horizon + "|" + r.band); cat = POOLED_SPORTS;
      // Review 2026-12-02: the registered cluster is "category plus the New York date of the
      // anchor", and a pooled row's category is now 'other sports'. Keeping the league's own key
      // counted two leagues on one date as two clusters, which shrank the standard error and let a
      // cell pass the 30-cluster display bar on clusters it does not have. Re-key with the frozen
      // clusterKey on the pooled category.
      r.cluster = clusterKey(POOLED_SPORTS, r.anchorMs);
    }
    r.cell = cellId(cat, r.horizon, r.band); r.cellCategory = cat;
  }
  return pooled.size;
}
/** One cell's statistics. ys: outcomes aligned with rows (lets the placebo reuse the rows). */
function cellStats(rows, ys) {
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
  return {
    markets: rows.length, events: evN.size, clusters: new Set(rows.map((r) => r.cluster)).size,
    avgPrice: said, cameTrue: came, gap, seCluster: seC, seEvent: seE, z: seC > 0 ? gap / seC : null,
    zEvent: seE > 0 ? gap / seE : null, logLoss: sll / sw, brier: sbr / sw, seenRows: rows.filter((r) => r.seen).length,
  };
}
function groupBy(rows, key) { const m = new Map(); for (const r of rows) { const k = key(r); (m.get(k) ?? m.set(k, []).get(k)).push(r); } return m; }
function scoreCells(rows) {
  const out = [];
  for (const [id, rs] of groupBy(rows, (r) => r.cell)) {
    const [, category, horizon, band] = id.split("|");
    const s = cellStats(rs, rs.map((r) => r.y));
    out.push({ id, exchange: "kalshi", category, horizon, band, ...s, seen: s.seenRows > 0, shown: s.markets >= SHOW.minMarkets && s.clusters >= SHOW.minClusters });
  }
  const bandIx = new Map(BANDS.map(([lo, hi], i) => [`[${lo},${hi}${hi === 100 ? "]" : ")"}`, i]));
  return out.sort((a, b) => a.category.localeCompare(b.category) || HORIZONS.indexOf(a.horizon) - HORIZONS.indexOf(b.horizon) || bandIx.get(a.band) - bandIx.get(b.band));
}
/** Placebo outcomes for Kalshi: an event (per horizon) with 2+ markets whose prices sum to 0.8
 *  to 1.2 draws ONE winner in proportion to price; every other market draws on its own price. */
function simulateKalshi(rows, seed) {
  const R = rng(PLACEBO.seed0 + seed * 7919);
  const ys = new Array(rows.length).fill(0);
  const groups = groupBy(rows.map((r, i) => ({ r, i })), (x) => x.r.event + "|" + x.r.horizon);
  for (const g of groups.values()) {
    const sum = g.reduce((s, x) => s + x.r.p, 0);
    if (g.length >= 2 && sum >= PLACEBO.kalshiEventSumRange[0] && sum <= PLACEBO.kalshiEventSumRange[1]) {
      let u = R() * sum; let pick = g[g.length - 1];
      for (const x of g) { u -= x.r.p; if (u < 0) { pick = x; break; } }
      ys[pick.i] = 1;
    } else for (const x of g) ys[x.i] = R() < x.r.p ? 1 : 0;
  }
  return ys;
}

// ============================================================ 5. score
const pooledCells = assignCells(scored);
const cells = scoreCells(scored);
const shown = cells.filter((c) => c.shown);
log(`\ncells ${cells.length} (sports league/bet-type cells pooled into '${POOLED_SPORTS}': ${pooledCells}); shown (>= ${SHOW.minMarkets} markets and ${SHOW.minClusters} clusters) ${shown.length}`);

// placebo: rerun stage B on simulated outcomes; share of SHOWN cells with |z| > 2, per seed
const shownIds = new Set(shown.map((c) => c.id));
const byCell = groupBy(scored.map((r, i) => ({ r, i })).filter((x) => shownIds.has(x.r.cell)), (x) => x.r.cell);
const placeboShares = [];
const t0 = Date.now();
for (let s = 1; s <= PLACEBO.seeds; s++) {
  const ys = simulateKalshi(scored, s);
  let big = 0;
  for (const xs of byCell.values()) { const st = cellStats(xs.map((x) => x.r), xs.map((x) => ys[x.i])); if (st.z != null && Math.abs(st.z) > 2) big++; }
  placeboShares.push(shownIds.size ? big / shownIds.size : 0);
}
const placeboMean = placeboShares.reduce((a, b) => a + b, 0) / (placeboShares.length || 1);
const sortedShares = [...placeboShares].sort((a, b) => a - b);
const placeboWarn = placeboMean > PLACEBO.atlasWarnShare;
log(`placebo: ${PLACEBO.seeds} seeds, ${((Date.now() - t0) / 1000).toFixed(1)} s; mean share of shown cells with |z| > 2 = ${(100 * placeboMean).toFixed(2)}% (median ${(100 * sortedShares[Math.floor(sortedShares.length / 2)]).toFixed(2)}%, max ${(100 * sortedShares.at(-1)).toFixed(2)}%); warn above ${100 * PLACEBO.atlasWarnShare}% -> ${placeboWarn ? "WARN: counts only, no z" : "z shown"}`);

// mustAlsoReport: Kalshi politics with and without 2024-10-15..2024-11-15
const POL = "politics, elections and government";
const polAll = cells.filter((c) => c.category === POL);
const polRows = scored.filter((r) => r.category === POL && !r.election);
const polWithout = scoreCells(polRows);
// log loss and Brier by category and horizon (all bands)
const byCatH = [];
for (const [k, rs] of groupBy(scored, (r) => r.cellCategory + "|" + r.horizon)) {
  const [category, horizon] = k.split("|");
  const s = cellStats(rs, rs.map((r) => r.y));
  byCatH.push({ exchange: "kalshi", category, horizon, markets: s.markets, events: s.events, clusters: s.clusters, avgPrice: r4(s.avgPrice), cameTrue: r4(s.cameTrue), logLoss: r4(s.logLoss), brier: r4(s.brier) });
}
byCatH.sort((a, b) => a.category.localeCompare(b.category) || HORIZONS.indexOf(a.horizon) - HORIZONS.indexOf(b.horizon));
// decided, awaiting settlement (Polymarket only): counts, not scored (integrity gate failed)
const decided = Object.entries(count(P.rows.filter((r) => r.decided_before_t === "1"), (r) => r.category + "|" + r.horizon))
  .map(([k, n]) => ({ category: k.split("|")[0], horizon: k.split("|")[1], markets: n })).sort((a, b) => b.markets - a.markets);
// drop counts by category and step (summed over horizons for the slot-level reasons)
function dropTable(ex) {
  return Object.entries(drops[ex].categories).map(([category, d]) => {
    const steps = {};
    for (const [k, v] of Object.entries(d.excluded ?? {})) steps["excluded: " + k] = v;
    for (const [k, v] of Object.entries(d.noAnchor ?? {})) steps["no anchor: " + k] = v;
    if (d.questionDateUsed) steps["question date differs from end_date (anchored on it)"] = d.questionDateUsed;
    if (d.noTrades) steps["no trades"] = d.noTrades;
    for (const hs of Object.values(d.slots ?? {})) for (const [k, v] of Object.entries(hs)) steps[k] = (steps[k] ?? 0) + v;
    if (ex === "kalshi") for (const v of Object.values(voidCounts[category] ?? {})) steps["void (result not yes/no)"] = (steps["void (result not yes/no)"] ?? 0) + v;
    if (ex === "polymarket" && d.decidedAwaitingSettlement) steps["decided, awaiting settlement (own row)"] = d.decidedAwaitingSettlement;
    return { category, markets: d.markets ?? 0, anchored: d.anchored ?? 0, steps };
  }).sort((a, b) => a.category.localeCompare(b.category));
}
const sched = drops.kalshi.scheduledCategoryAnchorDiffersFromClose;

// ============================================================ verdict strings and output
const polyVerdict = gate.overall.pass ? "Polymarket integrity gate passed." :
  `No Polymarket cell is shown: the integrity gate failed overall (the labelled winner traded at 90 cents or more at the end in ${(100 * gate.overall.winnerShare).toFixed(1)}% of ${gate.overall.markets} markets; the entry needs 97%). Polymarket scoring stops, so no Polymarket outcome was read.`;
const placeboVerdict = placeboWarn
  ? `Placebo: ${(100 * placeboMean).toFixed(1)}% of shown cells had |z| > 2 on simulated outcomes (over 10%), so cells are shown as counts only, with no z, and the error bars are too small.`
  : `Placebo: ${(100 * placeboMean).toFixed(1)}% of shown cells had |z| > 2 on simulated outcomes (10% or less), so z is shown.`;
const verdict = {
  passRule: "None. The table is descriptive and is published whatever it shows.",
  kalshi: `Kalshi: ${shown.length} cells shown (of ${cells.length}), from ${scored.length} market-horizon rows.`,
  polymarket: polyVerdict,
  placebo: placeboVerdict,
};
const zOut = (z) => (placeboWarn ? null : r4(z));
const shortCell = (c) => ({
  id: c.id, exchange: c.exchange, category: c.category, horizon: c.horizon, band: c.band,
  markets: c.markets, events: c.events, clusters: c.clusters, avgPrice: r4(c.avgPrice), cameTrue: r4(c.cameTrue), gap: r4(c.gap),
  seCluster: r4(c.seCluster), seEvent: r4(c.seEvent), z: zOut(c.z), zEvent: zOut(c.zEvent), logLoss: r4(c.logLoss), brier: r4(c.brier),
  seenRows: c.seenRows, seen: c.seen, shown: c.shown,
});
const snapshotHashes = SNAPSHOT.map(({ path, sha256, rows }) => ({ path, sha256, rows }));
const common = {
  generatedAt: new Date().toISOString(), registerId: REGISTER_ID, registered: entry.registered, resultSource,
  snapshotHashes,
  archiveDateRange: {
    registered: { kalshi: "2021-06-30 to 2025-11-25 (trades)", polymarket: "2023-03-05 to 2026-01-25 (fills); anchors to 2025-12-19" },
    kalshiAnchors: kRange, polymarketAnchors: pRange,
  },
  integrityGate: { overallPass: gate.overall.pass, winnerShare: gate.overall.winnerShare, loserShare: gate.overall.loserShare, markets: gate.overall.markets },
  verdict,
  placebo: { seeds: PLACEBO.seeds, meanShareAbsZOver2: r4(placeboMean), medianShare: r4(sortedShares[Math.floor(sortedShares.length / 2)]), maxShare: r4(sortedShares.at(-1)), warnAbove: PLACEBO.atlasWarnShare, warn: placeboWarn },
  counts: { kalshiRows: kRows.length, kalshiScored: scored.length, kalshiVoid: kRows.length - scored.length, cells: cells.length, shownCells: shown.length, pooledSportsCells: pooledCells },
};
const mustAlsoReport = (full) => ({
  dropCounts: { kalshi: dropTable("kalshi"), polymarket: full ? dropTable("polymarket") : dropTable("polymarket").map(({ category, markets, anchored }) => ({ category, markets, anchored })) },
  scheduledKalshiAnchorDiffersFromClose: { anchored: sched.anchored, differs: sched.anchorDiffersFromClose, share: r4(sched.anchorDiffersFromClose / sched.anchored) },
  seenCells: shown.filter((c) => c.seen).map((c) => c.id),
  standardErrors: "Each cell carries seCluster (clusters as registered) and seEvent (event only) side by side.",
  kalshiPoliticsElectionWindow: {
    window: ["2024-10-15", "2024-11-15"],
    withWindow: polAll.filter((c) => full || c.shown).map(shortCell),
    withoutWindow: polWithout.filter((c) => full || (c.markets >= SHOW.minMarkets && c.clusters >= SHOW.minClusters)).map((c) => shortCell({ ...c, seen: c.seenRows > 0, shown: c.markets >= SHOW.minMarkets && c.clusters >= SHOW.minClusters })),
  },
  decidedAwaitingSettlement: { note: "Polymarket rows whose question date is before T. Counted only: Polymarket is not scored (integrity gate failed).", rows: decided },
  logLossAndBrierByCategoryAndHorizon: byCatH,
});
const full = { ...common, cells: cells.map(shortCell), mustAlsoReport: mustAlsoReport(true), placeboShares: placeboShares.map(r4) };
const site = { ...common, cells: shown.map(shortCell), mustAlsoReport: mustAlsoReport(false) };

mkdirSync(ATLAS, { recursive: true });
const fullPath = ATLAS + (DRY ? "archive-atlas-dryrun.json" : "archive-atlas-full.json");
writeFileSync(fullPath, JSON.stringify(full, null, 1));
const tsPath = DRY ? ATLAS + "archive-atlas-dryrun.ts" : REPO + "src/lib/archive-atlas-results.ts";
const TYPE = `export type ArchiveAtlasCell = {
  id: string; exchange: string; category: string; horizon: string; band: string;
  markets: number; events: number; clusters: number; avgPrice: number | null; cameTrue: number | null; gap: number | null;
  seCluster: number | null; seEvent: number | null; z: number | null; zEvent: number | null; logLoss: number | null; brier: number | null;
  seenRows: number; seen: boolean; shown: boolean;
};
export type ArchiveAtlasDropRow = { category: string; markets: number; anchored: number; steps?: Record<string, number> };
export type ArchiveAtlas = {
  generatedAt: string; registerId: string; registered: string; resultSource: string;
  snapshotHashes: { path: string; sha256: string; rows: number }[];
  archiveDateRange: {
    registered: { kalshi: string; polymarket: string };
    kalshiAnchors: { firstAnchor: string; lastAnchor: string }; polymarketAnchors: { firstAnchor: string; lastAnchor: string };
  };
  integrityGate: { overallPass: boolean; winnerShare: number; loserShare: number; markets: number };
  verdict: { passRule: string; kalshi: string; polymarket: string; placebo: string };
  placebo: { seeds: number; meanShareAbsZOver2: number | null; medianShare: number | null; maxShare: number | null; warnAbove: number; warn: boolean };
  counts: { kalshiRows: number; kalshiScored: number; kalshiVoid: number; cells: number; shownCells: number; pooledSportsCells: number };
  cells: ArchiveAtlasCell[];
  mustAlsoReport: {
    dropCounts: { kalshi: ArchiveAtlasDropRow[]; polymarket: ArchiveAtlasDropRow[] };
    scheduledKalshiAnchorDiffersFromClose: { anchored: number; differs: number; share: number | null };
    seenCells: string[];
    standardErrors: string;
    kalshiPoliticsElectionWindow: { window: string[]; withWindow: ArchiveAtlasCell[]; withoutWindow: ArchiveAtlasCell[] };
    decidedAwaitingSettlement: { note: string; rows: { category: string; horizon: string; markets: number }[] };
    logLossAndBrierByCategoryAndHorizon: {
      exchange: string; category: string; horizon: string; markets: number; events: number; clusters: number;
      avgPrice: number | null; cameTrue: number | null; logLoss: number | null; brier: number | null;
    }[];
  };
};
`;
const ts = "// Generated by `node scripts/backtest-archive-atlas.mjs`. Do not edit by hand.\n" + (DRY ? "// DRY RUN: simulated outcomes, not results.\n" : "") +
  `// Register entry ${REGISTER_ID}. Full cell tables: data/cache/atlas/archive-atlas-full.json.\n` + TYPE +
  `export const archiveAtlas: ArchiveAtlas = ${JSON.stringify(site, null, 1)};\n`;
writeFileSync(tsPath, ts);
log(`\nwrote ${fullPath.replace(REPO, "")} (${(JSON.stringify(full).length / 1024).toFixed(0)} KB) and ${tsPath.replace(REPO, "")} (${(ts.length / 1024).toFixed(0)} KB)`);

// ============================================================ print scores (after shapes and counts)
log("\nshown cells (Kalshi): category | horizon | band | markets events clusters | said came gap | SE cluster / event | z | seen");
for (const c of shown) log(`  ${c.category} | ${c.horizon} | ${c.band} | ${c.markets} ${c.events} ${c.clusters} | ${(100 * c.avgPrice).toFixed(1)} ${(100 * c.cameTrue).toFixed(1)} ${(100 * c.gap).toFixed(1)} | ${(100 * (c.seCluster ?? NaN)).toFixed(1)} / ${(100 * (c.seEvent ?? NaN)).toFixed(1)} | ${placeboWarn ? "-" : c.z?.toFixed(2)}${c.seen ? " | seen" : ""}`);
log("\nverdict:"); for (const v of Object.values(verdict)) log("  " + v);
