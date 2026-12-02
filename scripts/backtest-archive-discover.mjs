// Register entry 2026-12-02-archive-discover-confirm: DISCOVER on the early half, then CONFIRM
// (forecast and trade) on the later half, with the 200-seed placebo.
//
// Run with `node scripts/backtest-archive-discover.mjs` from the repo root. Re-runnable; plain Node.
//
// What it does, in order (cells.mjs ORDER steps 4 and 5):
//   1. Checks the sha256 of every stage-A snapshot file and of every frozen rule file
//      (scripts/atlas/*, blockts_step20.bin, as the register lists them). Any mismatch stops the run
//      before anything else is read.
//   2. Loads the frozen snapshot rows (prices only) and the frozen power table, and prints their
//      shapes and counts before any score.
//   3. Applies entry 2's own exclusions to the frozen rows, in the order the entry states them
//      (Kalshi fills-test series in bands below 20 and at 80 or above; Polymarket rows whose question
//      date is before T; politics/world anchors 2024-10-15 to 2024-11-15; the outer bounds). The
//      half of each row is the one written in stage A (median dates fixed in stage A).
//   4. Polymarket: the integrity gate (data/cache/atlas/integrity-gate.json, run after the snapshot
//      was hashed) failed overall, and entry 1 says "If the gate fails overall, Polymarket scoring
//      stops". Entry 2 uses exactly entry 1's snapshot, so no Polymarket outcome is read here.
//   5. Reads Kalshi `markets.result` (the frozen archive-io.mjs refuses result columns by design, so
//      this file reads them itself with hyparquet, here only). Outcomes are joined to DISCOVER-half
//      rows only. Rows whose result is not yes/no are void and dropped (counted).
//   6. DISCOVER: cells that pass the frozen power gate (power-table.tsv power_ok) and have at least
//      100 markets and 40 clusters among the scored discover rows get z = (came - said) / cluster SE.
//      The mechanical short list (|z| >= 2.5, ranked by |z|, ties to more events then cell id; at most
//      3 per category and 1 per category x band; stop at 10) is written to
//      data/cache/atlas/archive-shortlist.json and hashed BEFORE any confirm-half outcome is joined.
//   7. CONFIRM: the same statistic on the confirm half, one-sided in the carried direction, p from a
//      wild cluster bootstrap (Rademacher weights on cluster residual sums, null imposed, 9,999 draws,
//      seed 20261202). Taker trades on the carried side in [T-24h, T): return per dollar under the
//      recorded fee, the conservative fee and zero fee, event-weighted, bootstrap p. Holm step-down.
//   8. Placebo: 200 seeds of simulated payouts (one winner per Kalshi event and horizon when its
//      prices sum to 0.8 to 1.2), the whole pipeline rerun on each; real taker prices.
//   9. Writes data/cache/atlas/archive-discover-full.json and src/lib/archive-discover-results.ts.
import { createHash } from "node:crypto";
import { readFileSync, existsSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { REPO, KALSHI as KDIR, rng } from "./atlas/archive-io.mjs";
import {
  ORDER, BANDS, HORIZONS, DISCOVER, CONFIRM, POWER, PLACEBO, FEES, SPLIT, POLYMARKET, KALSHI, INTEGRITY,
  holmBar, tradeReturn, EXTREME_BANDS,
} from "./atlas/cells.mjs";

const REGISTER_ID = "2026-12-02-archive-discover-confirm";
const ATLAS = REPO + "data/cache/atlas/";
const SHORTLIST_PATH = "data/cache/atlas/archive-shortlist.json";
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
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const pct = (x, d = 1) => (x == null || !Number.isFinite(x) ? "-" : (100 * x).toFixed(d));
const t0all = Date.now();

// ============================================================ 1. hashes
log(`# ${REGISTER_ID}: discover, then confirm`);
let bad = 0;
for (const f of SNAPSHOT) {
  const h = sha(REPO + f.path);
  const ok = h === f.sha256;
  log(`snapshot ${ok ? "ok      " : "MISMATCH"} ${f.path} ${h}`);
  if (!ok) bad++;
}
const register = JSON.parse(readFileSync(REPO + "research/register.json", "utf8"));
const entries = (Array.isArray(register) ? register : register.entries ?? Object.values(register)).flat();
const entry = entries.find((e) => e && e.id === REGISTER_ID);
if (!entry) { console.error("register entry not found"); process.exit(2); }
for (const [p, h] of Object.entries(entry.frozenFiles.files)) {
  const got = sha(REPO + p);
  if (got !== h) { log(`frozen   MISMATCH ${p} ${got} (register ${h})`); bad++; }
}
log(`frozen rule files: ${Object.keys(entry.frozenFiles.files).length} checked against the register`);
if (bad) { console.error(`${bad} hash mismatch(es): stopping before anything else is read.`); process.exit(2); }
const gatePath = ATLAS + "integrity-gate.json";
const gateSha = sha(gatePath);

// ============================================================ 2. snapshot rows, shapes and counts
function loadTsv(path) {
  const lines = readFileSync(path, "utf8").split("\n").filter(Boolean);
  const head = lines[0].split("\t");
  return { head, rows: lines.slice(1).map((l) => { const v = l.split("\t"); const o = {}; head.forEach((k, i) => { o[k] = v[i]; }); return o; }) };
}
const K = loadTsv(REPO + SNAPSHOT[0].path), P = loadTsv(REPO + SNAPSHOT[1].path), PT = loadTsv(REPO + SNAPSHOT[6].path);
for (const [name, t, f] of [["kalshi", K, SNAPSHOT[0]], ["polymarket", P, SNAPSHOT[1]], ["power table", PT, SNAPSHOT[6]]]) {
  if (t.rows.length !== f.rows - (name === "power table" ? 1 : 0) && t.rows.length !== f.rows) { console.error(`${name}: ${t.rows.length} rows, expected ${f.rows}`); process.exit(2); }
}
const medians = JSON.parse(readFileSync(REPO + SNAPSHOT[5].path, "utf8"));
const count = (rows, key) => { const m = {}; for (const r of rows) { const k = key(r); m[k] = (m[k] ?? 0) + 1; } return m; };
log(`\nkalshi snapshot: ${K.rows.length} rows x ${K.head.length} columns; markets ${new Set(K.rows.map((r) => r.market)).size}; events ${new Set(K.rows.map((r) => r.event)).size}; categories ${new Set(K.rows.map((r) => r.category)).size}`);
log("  by horizon", count(K.rows, (r) => r.horizon));
log("  by half", count(K.rows, (r) => r.half));
log(`polymarket snapshot: ${P.rows.length} rows x ${P.head.length} columns; markets ${new Set(P.rows.map((r) => r.market)).size}; categories ${new Set(P.rows.map((r) => r.category)).size}`);
log("  by half", count(P.rows, (r) => r.half));
const anchorRange = (rows) => { let lo = "9999", hi = "0000"; for (const r of rows) { if (r.anchor_ny < lo) lo = r.anchor_ny; if (r.anchor_ny > hi) hi = r.anchor_ny; } return { firstAnchor: lo, lastAnchor: hi }; };
const kRange = anchorRange(K.rows), pRange = anchorRange(P.rows);
log("  kalshi anchors", kRange, "| polymarket anchors", pRange);
log(`power table: ${PT.rows.length} cells (kalshi ${PT.rows.filter((r) => r.exchange === "kalshi").length}, polymarket ${PT.rows.filter((r) => r.exchange === "polymarket").length}); power_ok kalshi ${PT.rows.filter((r) => r.exchange === "kalshi" && r.power_ok === "1").length}, polymarket ${PT.rows.filter((r) => r.exchange === "polymarket" && r.power_ok === "1").length}`);
const gate = JSON.parse(readFileSync(gatePath, "utf8"));
log(`integrity gate (Polymarket, ${gateSha.slice(0, 12)}): overall winner share ${gate.overall.winnerShare} (needs ${INTEGRITY.winnerShare}), loser share ${gate.overall.loserShare} -> ${gate.overall.pass ? "PASS" : "FAIL"}`);
log("\norder of work (cells.mjs ORDER):"); for (const s of ORDER) log("  " + s);

// ============================================================ 3. entry 2 exclusions (prices only), in the entry's order
const excl = { kalshi: { seenSeriesBands: 0, electionWindow: 0, outsideOuterBounds: 0 }, polymarket: { seenSeriesBands: 0, decidedBeforeT: 0, electionWindow: 0, outsideOuterBounds: 0 } };
const electionRowsK = [];
const kUse = [];
for (const r of K.rows) {
  if (r.discover_excluded === "1") { excl.kalshi.seenSeriesBands++; continue; }
  if (r.election_window === "1") { excl.kalshi.electionWindow++; electionRowsK.push(r); continue; }
  if (r.in_outer_bounds !== "1") { excl.kalshi.outsideOuterBounds++; continue; }
  kUse.push(r);
}
let pUse = 0;
for (const r of P.rows) {
  if (r.discover_excluded === "1") { excl.polymarket.seenSeriesBands++; continue; }
  if (r.decided_before_t === "1") { excl.polymarket.decidedBeforeT++; continue; }
  if (r.election_window === "1") { excl.polymarket.electionWindow++; continue; }
  if (r.in_outer_bounds !== "1") { excl.polymarket.outsideOuterBounds++; continue; }
  pUse++;
}
log("\nentry 2 exclusions:", JSON.stringify(excl));
log(`kalshi rows entry 2 may use: ${kUse.length} (discover ${kUse.filter((r) => r.half === "discover").length}, confirm ${kUse.filter((r) => r.half === "confirm").length}); polymarket ${pUse}`);
const cellOf = (r) => `kalshi|${r.category}|${r.horizon}|${r.band}`;
const power = new Map(PT.rows.map((r) => [r.cell_id, r]));
// sanity: the power table's per-cell counts equal those of the rows kept here (both before any result)
{
  const disc = new Map(), conf = new Map();
  for (const r of kUse) { const m = r.half === "discover" ? disc : conf; m.set(cellOf(r), (m.get(cellOf(r)) ?? 0) + 1); }
  let mism = 0;
  for (const p of PT.rows) if (p.exchange === "kalshi" && ((disc.get(p.cell_id) ?? 0) !== +p.discover_markets || (conf.get(p.cell_id) ?? 0) !== +p.confirm_markets)) mism++;
  log(`power table vs kept rows: ${mism} kalshi cells disagree on market counts`);
  if (mism) { console.error("the rows kept do not match the frozen power table: stopping before any result is read"); process.exit(2); }
}
const powerOkK = PT.rows.filter((r) => r.exchange === "kalshi" && r.power_ok === "1").map((r) => r.cell_id);
log(`kalshi cells in the grid ${PT.rows.filter((r) => r.exchange === "kalshi").length}; pass the power gate (MDE <= ${POWER.maxMdePoints}, confirm events/clusters >= ${POWER.minConfirmEvents}/${POWER.minConfirmClusters}): ${powerOkK.length}`);
for (const id of powerOkK) { const p = power.get(id); log(`  ${id}  discover ${p.discover_markets} mkts ${p.discover_clusters} clusters | confirm ${p.confirm_markets} mkts ${p.confirm_events} events ${p.confirm_clusters} clusters | MDE ${(+p.mde_points).toFixed(2)}`); }

// ============================================================ 4. Polymarket: gate
const polyScored = gate.overall.pass;
if (!polyScored) log("\nPolymarket: integrity gate failed overall -> not scored; no Polymarket outcome is read.");

// ============================================================ 5. Kalshi outcomes, in two reads
// Review fix (2026-12-02): the first read takes ONLY the discover-half tickers; confirm-half and
// election-window tickers are read after the short list is written and hashed (step 7). A market
// has one anchor, so every row of a market is in one half and the two ticker sets are disjoint.
const discTickers = new Set(kUse.filter((r) => r.half === "discover").map((r) => r.market));
const laterTickers = new Set(kUse.filter((r) => r.half !== "discover").map((r) => r.market).concat(electionRowsK.map((r) => r.market)));
for (const t of laterTickers) if (discTickers.has(t)) { console.error(`ticker ${t} is in both halves: stopping`); process.exit(2); }
const want = new Set([...discTickers, ...laterTickers]);
const res = new Map();
let conflicts = 0;
async function readResults(tickers, label) {
  const files = readdirSync(KDIR + "markets/").filter((f) => f.endsWith(".parquet")).sort();
  const t0 = Date.now();
  let found = 0, conf = 0;
  const seen = new Map();
  for (const f of files) {
    const rows = await parquetReadObjects({ file: await asyncBufferFromFile(KDIR + "markets/" + f), compressors, columns: ["ticker", "result"] });
    for (const { ticker, result } of rows) {
      if (!tickers.has(ticker)) continue;
      const prev = seen.get(ticker);
      if (prev !== undefined && prev !== result) conf++;
      // the last file in sorted order wins; conflicts are counted
      seen.set(ticker, result);
    }
  }
  for (const [t, v] of seen) { res.set(t, v); found++; }
  conflicts += conf;
  log(`\nkalshi results read (${label}): ${files.length} market files, ${found} of ${tickers.size} wanted tickers found, ${conf} tickers with differing results across files, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
await readResults(discTickers, "discover-half tickers only");
const yOf = (r) => { const v = res.get(r.market); return v === "yes" ? 1 : v === "no" ? 0 : null; };

// ============================================================ stats machinery
function groupBy(rows, key) { const m = new Map(); for (const r of rows) { const k = key(r); (m.get(k) ?? m.set(k, []).get(k)).push(r); } return m; }
/** Per-cell weighted calibration with cluster sums. rows have p, event, cluster; ys aligned. */
function cellStats(rows, ys) {
  const evN = new Map(); for (const r of rows) evN.set(r.event, (evN.get(r.event) ?? 0) + 1);
  let sw = 0, swp = 0, swy = 0;
  const gS = new Map(), gW = new Map();
  rows.forEach((r, i) => {
    const w = 1 / evN.get(r.event); // Kalshi: 1 / (markets of that event in the cell)
    sw += w; swp += w * r.p; swy += w * ys[i];
    gS.set(r.cluster, (gS.get(r.cluster) ?? 0) + w * (ys[i] - r.p)); gW.set(r.cluster, (gW.get(r.cluster) ?? 0) + w);
  });
  const said = swp / sw, came = swy / sw, gap = came - said;
  const s = Float64Array.from(gS.values()), W = Float64Array.from(gW.values());
  const se = clusterSE(s, W, sw, gap);
  return { markets: rows.length, events: evN.size, clusters: s.length, said, came, gap, se, z: se > 0 ? gap / se : null, s, W, sw };
}
/** Cluster-robust SE of a weighted mean: sqrt(G/(G-1) * sum_g (s_g - mean * W_g)^2) / sum w. */
function clusterSE(s, W, sw, mean) {
  const G = s.length; if (G < 2) return null;
  let a = 0; for (let g = 0; g < G; g++) { const e = s[g] - mean * W[g]; a += e * e; }
  return Math.sqrt((a * G) / (G - 1)) / sw;
}
/** Wild cluster bootstrap, null imposed (mean 0): s*_g = e_g s_g with Rademacher e_g; studentized.
 *  One-sided p in direction dir (+1: above, -1: below) = (1 + #{dir t* >= dir t}) / (B + 1). */
function wildP(s, W, sw, tObs, dir, draws = CONFIRM.bootstrap.draws, seed = CONFIRM.bootstrap.seed) {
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
/** Holm step-down over p-values (null p = not tested, never rejected). Returns per input index. */
function holm(ps) {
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

// rows -> working records
const mk = (r) => ({
  market: r.market, event: r.event, series: r.series, category: r.category, horizon: r.horizon, band: r.band, cell: cellOf(r),
  p: Number(r.price_cents) / 100, cluster: r.cluster, half: r.half, anchorMs: Number(r.anchor_ms), tMs: Number(r.t_ms), anchorNy: r.anchor_ny,
  distinctTx: Number(r.distinct_tx), seen: r.seen === "1",
  tk: { yes: { n: Number(r.taker_a_n) || 0, c: Number(r.taker_a_contracts) || 0, cents: r.taker_a_cents === "" ? null : Number(r.taker_a_cents), fee: Number(r.taker_a_fee) || 0 },
        no: { n: Number(r.taker_b_n) || 0, c: Number(r.taker_b_contracts) || 0, cents: r.taker_b_cents === "" ? null : Number(r.taker_b_cents), fee: Number(r.taker_b_fee) || 0 } },
  y: null,
});
const all = kUse.map(mk);
const discRows = [], confRowsPending = [];
const voidN = { discover: 0, confirm: 0 };
for (const r of all) { if (r.half === "discover") discRows.push(r); else confRowsPending.push(r); }

// ============================================================ 6. DISCOVER (discover-half outcomes only)
const discScored = [];
for (const r of discRows) { const y = yOf(r); if (y == null) { voidN.discover++; continue; } r.y = y; discScored.push(r); }
log(`\ndiscover half: ${discRows.length} rows, void ${voidN.discover}, scored ${discScored.length}`);
const discByCell = groupBy(discScored, (r) => r.cell);
// eligibility depends on counts only (no outcome): power_ok and >= 100 markets and >= 40 clusters among scored discover rows
const eligible = [];
for (const id of powerOkK) {
  const rs = discByCell.get(id) ?? [];
  const nC = new Set(rs.map((r) => r.cluster)).size;
  const ok = rs.length >= DISCOVER.minMarkets && nC >= DISCOVER.minClusters;
  log(`  ${ok ? "eligible  " : "too small "} ${id}: ${rs.length} scored discover markets, ${nC} clusters`);
  if (ok) eligible.push(id);
}
log(`cells searched (power gate + discover size): ${eligible.length}`);

function discoverRank(byCell, ysOf) {
  const ranked = [];
  for (const id of eligible) {
    const rs = byCell.get(id);
    const st = cellStats(rs, ysOf(rs));
    ranked.push({ id, st });
  }
  ranked.sort((a, b) => Math.abs(b.st.z ?? 0) - Math.abs(a.st.z ?? 0) || b.st.events - a.st.events || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return ranked;
}
function shortList(ranked) {
  const out = [], perCat = new Map(), perCatBand = new Set();
  for (const x of ranked) {
    if (out.length >= DISCOVER.maxCells) break;
    if (!(x.st.z != null && Math.abs(x.st.z) >= DISCOVER.minAbsZ)) continue;
    const [, cat, , band] = x.id.split("|");
    if ((perCat.get(cat) ?? 0) >= DISCOVER.maxPerCategory) continue;
    if (perCatBand.has(cat + "|" + band)) continue; // the highest-|z| horizon came first and wins
    perCat.set(cat, (perCat.get(cat) ?? 0) + 1); perCatBand.add(cat + "|" + band);
    out.push({ ...x, side: x.st.gap < 0 ? "no" : "yes" });
  }
  return out;
}
const ranked = discoverRank(discByCell, (rs) => rs.map((r) => r.y));
const carried = shortList(ranked);
const discRow = (x, i) => {
  const [, category, horizon, band] = x.id.split("|"); const p = power.get(x.id);
  return { rank: i + 1, id: x.id, category, horizon, band, markets: x.st.markets, events: x.st.events, clusters: x.st.clusters,
    said: r6(x.st.said), came: r6(x.st.came), gap: r6(x.st.gap), se: r6(x.st.se), z: r6(x.st.z), mde: r6(+p.mde_points),
    side: x.st.gap < 0 ? "no" : "yes", carried: carried.some((c) => c.id === x.id) };
};
const top30 = ranked.slice(0, 30).map(discRow);

// write and hash the short list BEFORE any confirm-half outcome is joined
const shortlistDoc = {
  registerId: REGISTER_ID,
  note: "Entry 2 short list, written by scripts/backtest-archive-discover.mjs from the discover half only, before any confirm-half outcome was joined. The entry names research/archive-shortlist.json; this run may write only under data/cache/atlas/, so the file is here and its sha256 still has to be recorded in the register.",
  rule: { minAbsZ: DISCOVER.minAbsZ, maxPerCategory: DISCOVER.maxPerCategory, maxPerCategoryBand: DISCOVER.maxPerCategoryBand, maxCells: DISCOVER.maxCells, tieBreak: DISCOVER.tieBreak, side: DISCOVER.side },
  snapshot: SNAPSHOT.map(({ path, sha256 }) => ({ path, sha256 })),
  kalshi: { cellsSearched: eligible.length, ranking: ranked.map(discRow), shortList: [] },
  polymarket: { scored: polyScored, note: polyScored ? "" : "Not scored: the Polymarket integrity gate failed overall (entry 1: 'If the gate fails overall, Polymarket scoring stops')." },
};
// shortList rows keep their discover-ranking rank (1-based)
shortlistDoc.kalshi.shortList = carried.map((x, i) => ({ ...discRow(x, ranked.findIndex((y) => y.id === x.id)), shortListRank: i + 1 }));
const shortlistText = JSON.stringify(shortlistDoc, null, 1) + "\n";
const shortlistSha = createHash("sha256").update(shortlistText).digest("hex");
mkdirSync(ATLAS, { recursive: true });
if (existsSync(REPO + SHORTLIST_PATH)) {
  const prev = sha(REPO + SHORTLIST_PATH);
  if (prev !== shortlistSha) { console.error(`${SHORTLIST_PATH} already exists with sha256 ${prev}, and this run made ${shortlistSha}. The short list may not change: stopping before any confirm row is read.`); process.exit(4); }
  log(`\nshort list: ${SHORTLIST_PATH} already written; this run reproduces it byte for byte (sha256 ${shortlistSha})`);
} else {
  writeFileSync(REPO + SHORTLIST_PATH, shortlistText);
  log(`\nshort list written: ${SHORTLIST_PATH} sha256 ${shortlistSha}`);
}
const registerHasShortlist = JSON.stringify(entry).includes(shortlistSha);
log(`short list sha256 recorded in the register: ${registerHasShortlist ? "yes" : "NO (this run may not edit the register)"}`);

// ============================================================ 7. CONFIRM (confirm-half outcomes read and joined only now)
await readResults(laterTickers, "confirm-half and election-window tickers, after the short list");
const resultValues = count([...want], (t) => String(res.get(t) ?? "(missing)"));
log("  result values over all wanted tickers:", JSON.stringify(resultValues));
const confScored = [];
for (const r of confRowsPending) { const y = yOf(r); if (y == null) { voidN.confirm++; continue; } r.y = y; confScored.push(r); }
log(`\nconfirm half: ${confRowsPending.length} rows, void ${voidN.confirm}, scored ${confScored.length}`);
const confByCell = groupBy(confScored, (r) => r.cell);
const discByCellAll = discByCell;

/** Taker trade records of a cell's confirm rows on the carried side. */
function takerRows(rows, side) {
  const out = [], skipped = { noTrade: 0 };
  for (const r of rows) {
    const t = r.tk[side];
    if (!(t.n > 0 && t.c > 0 && t.cents != null)) { skipped.noTrade++; continue; }
    const P = t.cents / 100;
    out.push({ r, P, feeRec: t.fee / t.c, feeCons: FEES.kalshiConservative(P) });
  }
  return { out, skipped };
}
function tradeTest(tr, ys, band, side) {
  // event weights among the traded markets of the cell: each event sums to 1
  const evN = new Map(); for (const x of tr) evN.set(x.r.event, (evN.get(x.r.event) ?? 0) + 1);
  const res = {};
  let hit = 0, hitW = 0, sw = 0, sP = 0;
  tr.forEach((x, i) => { const pay = side === "yes" ? ys[i] : 1 - ys[i]; const w = 1 / evN.get(x.r.event); hit += pay; hitW += w * pay; sw += w; sP += w * x.P; });
  for (const [name, feeOf] of [["recorded", (x) => x.feeRec], ["conservative", (x) => x.feeCons], ["zeroFee", () => 0]]) {
    const gS = new Map(), gW = new Map(); let swr = 0;
    tr.forEach((x, i) => {
      const pay = side === "yes" ? ys[i] : 1 - ys[i];
      const ret = tradeReturn(pay, x.P, feeOf(x), band, x.r.anchorMs, x.r.tMs);
      const w = 1 / evN.get(x.r.event);
      swr += w * ret; gS.set(x.r.cluster, (gS.get(x.r.cluster) ?? 0) + w * ret); gW.set(x.r.cluster, (gW.get(x.r.cluster) ?? 0) + w);
    });
    const mean = sw > 0 ? swr / sw : null;
    const s = Float64Array.from(gS.values()), W = Float64Array.from(gW.values());
    const se = s.length >= 2 ? clusterSE(s, W, sw, mean) : null;
    const t = se > 0 ? mean / se : null;
    res[name] = { meanReturn: mean, se, t, p: wildP(s, W, sw, t, +1) };
  }
  return { markets: tr.length, events: evN.size, clusters: new Set(tr.map((x) => x.r.cluster)).size, hitRate: tr.length ? hit / tr.length : null,
    hitRateWeighted: sw > 0 ? hitW / sw : null, avgTakerPrice: sw > 0 ? sP / sw : null, ...res };
}
/** The confirm stage for a list of carried cells and an outcome accessor. Returns per-cell results. */
function confirmStage(list, ysOfConf) {
  const m = list.length;
  const cells = list.map((x) => {
    const [, category, horizon, band] = x.id.split("|");
    const rs = confByCell.get(x.id) ?? [];
    const dir = x.side === "yes" ? +1 : -1;
    const st = rs.length ? cellStats(rs, ysOfConf(rs)) : null;
    const p = st && st.z != null ? wildP(st.s, st.W, st.sw, st.z, dir) : null;
    return { x, category, horizon, band, rs, st, p, dir };
  });
  const hF = holm(cells.map((c) => c.p));
  cells.forEach((c, i) => {
    c.holmF = hF[i];
    c.enough = !!c.st && c.st.events >= CONFIRM.minEvents && c.st.clusters >= CONFIRM.minClusters;
    c.forecastConfirmed = c.holmF.clears && c.enough;
  });
  return { m, cells };
}
function tradeStage(stage, ysOfConf) {
  for (const c of stage.cells) {
    const { out: tr, skipped } = takerRows(c.rs, c.x.side);
    c.tradeSkipped = skipped.noTrade;
    c.trade = tradeTest(tr, ysOfConf(tr.map((t) => t.r)), c.band, c.x.side);
  }
  const hR = holm(stage.cells.map((c) => c.trade.recorded.p)), hC = holm(stage.cells.map((c) => c.trade.conservative.p));
  stage.cells.forEach((c, i) => {
    c.holmR = hR[i]; c.holmC = hC[i];
    c.tradeConfirmed = c.forecastConfirmed && hR[i].clears && hC[i].clears && c.trade.recorded.meanReturn > 0 && c.trade.conservative.meanReturn > 0 && c.trade.clusters >= CONFIRM.minTakerClusters;
  });
  return stage;
}
const t0c = Date.now();
const realStage = tradeStage(confirmStage(carried, (rs) => rs.map((r) => r.y)), (rs) => rs.map((r) => r.y));
log(`confirm stage: ${realStage.m} carried cells, ${((Date.now() - t0c) / 1000).toFixed(1)} s`);

// ============================================================ 8. placebo
// Simulated payouts. An event (per horizon) whose priced markets sum to 0.8 to 1.2 draws ONE winner
// in proportion to price; every other market draws on its own price. Seeds PLACEBO.seed0 .. +199.
// Review fix (2026-12-02): "its prices" are ALL the event's priced markets at that horizon, i.e.
// every stage-A snapshot row of the event (entry 2's excluded and void rows included), not only the
// rows entry 2 scores. Grouping only the kept rows dropped the fills-test long-shot markets of the
// weather events (excluded from entry 2 below 20 and at 80+), so the kept mid-band markets shared the
// one winner among a price sum below 1: the simulated yes rate ran 1.5 to 3.9 points ABOVE the price
// in weather 1d [20,60) (prices only, no outcome), and those cells "confirmed" in most void seeds.
const simRows = K.rows.map((r) => ({ key: r.market + "|" + r.horizon, event: r.event, horizon: r.horizon, p: Number(r.price_cents) / 100 }));
const simGroups = [...groupBy(simRows.map((r, i) => ({ r, i })), (x) => x.r.event + "|" + x.r.horizon).values()];
let simGroupsJoint = 0; for (const g of simGroups) { const s = g.reduce((a, x) => a + x.r.p, 0); if (g.length >= 2 && s >= PLACEBO.kalshiEventSumRange[0] && s <= PLACEBO.kalshiEventSumRange[1]) simGroupsJoint++; }
const simKeyIndex = new Map(simRows.map((r, i) => [r.key, i]));
if (simKeyIndex.size !== simRows.length) { console.error("market|horizon is not unique in the snapshot: stopping"); process.exit(2); }
const simIndex = new Map(discScored.concat(confScored).map((r) => [r, simKeyIndex.get(r.market + "|" + r.horizon)]));
function simulate(seed) {
  const R = rng(seed);
  const ys = new Uint8Array(simRows.length);
  for (const g of simGroups) {
    const sum = g.reduce((s, x) => s + x.r.p, 0);
    if (g.length >= 2 && sum >= PLACEBO.kalshiEventSumRange[0] && sum <= PLACEBO.kalshiEventSumRange[1]) {
      let u = R() * sum, pick = g[g.length - 1];
      for (const x of g) { u -= x.r.p; if (u < 0) { pick = x; break; } }
      ys[pick.i] = 1;
    } else for (const x of g) ys[x.i] = R() < x.r.p ? 1 : 0;
  }
  return ys;
}
const placeboSeeds = [];
const tP = Date.now();
for (let k = 0; k < PLACEBO.seeds; k++) {
  const seed = PLACEBO.seed0 + k;
  const ys = simulate(seed);
  const yOfSim = (rs) => rs.map((r) => ys[simIndex.get(r)]);
  const rk = discoverRank(discByCellAll, yOfSim);
  const sl = shortList(rk);
  const st = confirmStage(sl, yOfSim);
  const anyF = st.cells.some((c) => c.forecastConfirmed);
  let anyT = false;
  if (anyF) { tradeStage(st, yOfSim); anyT = st.cells.some((c) => c.tradeConfirmed); }
  placeboSeeds.push({ seed, carried: sl.length, forecastConfirmed: st.cells.filter((c) => c.forecastConfirmed).length, anyForecastConfirmed: anyF, anyTradeConfirmed: anyT });
  if ((k + 1) % 50 === 0) log(`placebo ${k + 1}/${PLACEBO.seeds} seeds, ${((Date.now() - tP) / 1000).toFixed(0)} s`);
}
const plc = {
  seeds: PLACEBO.seeds, seedRange: [PLACEBO.seed0, PLACEBO.seed0 + PLACEBO.seeds - 1],
  kalshiEventGroupsDrawnJointly: simGroupsJoint, kalshiEventGroups: simGroups.length,
  seedsCarryingAnyCell: placeboSeeds.filter((s) => s.carried > 0).length,
  meanCellsCarried: r4(placeboSeeds.reduce((a, s) => a + s.carried, 0) / PLACEBO.seeds),
  seedsForecastConfirmingAnyCell: placeboSeeds.filter((s) => s.anyForecastConfirmed).length,
  seedsTradeConfirmingAnyCell: placeboSeeds.filter((s) => s.anyTradeConfirmed).length,
  voidAboveSeeds: PLACEBO.entry2VoidSeeds,
};
plc.void = plc.seedsForecastConfirmingAnyCell > PLACEBO.entry2VoidSeeds;
log(`placebo done in ${((Date.now() - tP) / 1000).toFixed(1)} s`);

// ============================================================ 9. assemble
const HALF_LABEL = (st) => st ? { markets: st.markets, events: st.events, clusters: st.clusters, said: r4(st.said), came: r4(st.came), gap: r4(st.gap), se: r4(st.se), z: r4(st.z) } : { markets: 0, events: 0, clusters: 0, said: null, came: null, gap: null, se: null, z: null };
const POL = "politics, elections and government";
const auditHint = (cat, band, side) => {
  const lo = +band.slice(1).split(",")[0], hi = +band.split(",")[1].replace(/[\])]/g, "");
  if (cat.startsWith("politics") && lo >= 90) return "politics 90+ (accuracy audit hint: favourites slightly too high)";
  if (cat.startsWith("sports") && hi <= 10) return "sports under 10 (accuracy audit hint: long shots slightly too high)";
  return null;
};
const beckerLongShot = (band, side) => {
  const lo = +band.slice(1).split(",")[0], hi = +band.split(",")[1].replace(/[\])]/g, "");
  return (hi <= 20 && side === "no") || (lo >= 80 && side === "yes");
};
const cellVerdict = (c) => c.tradeConfirmed ? "TRADE-CONFIRMED" : c.forecastConfirmed ? "FORECAST-CONFIRMED" : "found on early data, not repeated";
const carriedOut = realStage.cells.map((c) => {
  const disc = ranked.find((y) => y.id === c.x.id);
  const elecRows = c.category === POL ? electionRowsK.map(mk).filter((r) => r.cell === c.x.id) : [];
  const elecScored = elecRows.filter((r) => (r.y = yOf(r)) != null);
  const ex2 = { discover: (discByCell.get(c.x.id) ?? []).filter((r) => r.distinctTx === 2).length, confirm: c.rs.filter((r) => r.distinctTx === 2).length };
  const trf = (o, h) => ({ meanReturn: r4(o.meanReturn), se: r4(o.se), p: r4(o.p), holmAdjustedP: h ? r4(h.adjustedP) : null, clearsHolm: h ? h.clears : false });
  return {
    id: c.x.id, category: c.category, horizon: c.horizon, band: c.band, side: c.x.side,
    discover: HALF_LABEL(disc.st), mde: r4(+power.get(c.x.id).mde_points),
    forecast: { ...HALF_LABEL(c.st), p: r4(c.p), holmRank: c.holmF.rank, holmBar: r6(c.holmF.bar), holmAdjustedP: r4(c.holmF.adjustedP), clearsHolm: c.holmF.clears,
      enoughEventsAndClusters: c.enough, confirmed: c.forecastConfirmed },
    trade: {
      marketsInCell: c.rs.length, marketsTraded: c.trade.markets, marketsSkippedNoTrade: c.tradeSkipped, events: c.trade.events, clusters: c.trade.clusters,
      hitRate: r4(c.trade.hitRate), hitRateEventWeighted: r4(c.trade.hitRateWeighted), avgTakerPrice: r4(c.trade.avgTakerPrice),
      recorded: trf(c.trade.recorded, c.holmR), conservative: trf(c.trade.conservative, c.holmC), zeroFee: trf(c.trade.zeroFee, null),
      capitalCharge: EXTREME_BANDS.has(c.band), confirmed: c.tradeConfirmed,
    },
    verdict: cellVerdict(c),
    exactly2Transactions: ex2,
    seenRows: c.rs.filter((r) => r.seen).length + (discByCell.get(c.x.id) ?? []).filter((r) => r.seen).length,
    electionWindow: c.category === POL ? { rows: elecRows.length, scored: elecScored.length, ...(elecScored.length ? (({ markets, events, clusters, said, came, gap }) => ({ markets, events, clusters, said: r4(said), came: r4(came), gap: r4(gap) }))(cellStats(elecScored, elecScored.map((r) => r.y))) : {}) } : null,
    overlap: { auditHint: auditHint(c.category, c.band, c.x.side), beckerLongShot: beckerLongShot(c.band, c.x.side) },
  };
});
const nTrade = carriedOut.filter((c) => c.trade.confirmed).length, nFore = carriedOut.filter((c) => c.forecast.confirmed).length;
const N = eligible.length;
const kalshiVerdict = carried.length === 0
  ? `Kalshi: nothing worth carrying. Of ${N} cells searched on the early half, none reached |z| >= ${DISCOVER.minAbsZ}.`
  : nTrade > 0
    ? `Kalshi: ${nTrade} of ${carried.length} carried cells TRADE-CONFIRMED (${carriedOut.filter((c) => c.trade.confirmed).map((c) => c.id).join("; ")}).`
    : nFore > 0
      ? `Kalshi: ${nFore} of ${carried.length} carried cells FORECAST-CONFIRMED but none TRADE-CONFIRMED. A search of ${N} cells found no category where buying at the real price paid, after fees, made money on later data.`
      : `Kalshi: no carried cell repeated on later data (${carried.length} carried of ${N} searched). No category was mispriced on later data; the price stays the only forecast. A search of ${N} cells found no category where buying at the real price paid, after fees, made money.`;
const polyVerdict = polyScored ? "Polymarket scored." : `Polymarket: not scored. The integrity gate failed overall (the labelled winner traded at 90 cents or more at the end in ${(100 * gate.overall.winnerShare).toFixed(1)}% of ${gate.overall.markets} resolved markets; the rule needs 97%), and entry 1 says Polymarket scoring stops. No Polymarket outcome was read.`;
const placeboVerdict = plc.void
  ? `Placebo: ${plc.seedsForecastConfirmingAnyCell} of ${plc.seeds} seeds forecast-confirmed a cell on simulated outcomes (more than ${PLACEBO.entry2VoidSeeds}): entry 2 is VOID.`
  : `Placebo: ${plc.seedsForecastConfirmingAnyCell} of ${plc.seeds} seeds forecast-confirmed a cell on simulated outcomes (${PLACEBO.entry2VoidSeeds} or fewer allowed): the bar holds.`;
const nothing = nTrade === 0 && nFore === 0;
const verdict = {
  kalshi: plc.void ? `ENTRY 2 IS VOID (its placebo failed), so this is not a finding the site may use. As computed: ${kalshiVerdict}` : kalshiVerdict,
  polymarket: polyVerdict,
  placebo: placeboVerdict,
  entryVoid: plc.void,
  // Review fix (2026-12-02): a void entry gives the site no header, and while Polymarket is not
  // scored the header may not say "across two exchanges".
  siteHeader: !nothing || plc.void ? null : polyScored
    ? `Searched ${N} kinds of bet across two exchanges' full history (Kalshi 2021-2025, Polymarket 2023-2025); none was reliably mispriced on later data after costs. The price is the best forecast we have.`
    : `Searched ${N} kinds of bet in Kalshi's full history (2021-2025); none was reliably mispriced on later data after costs. Polymarket's archive failed a data check and was not searched. The price is the best forecast we have.`,
  forwardTally: plc.void ? [] : carriedOut.filter((c) => c.trade.confirmed || c.forecast.confirmed).map((c) => `archive-lean:${c.id}`),
  cellWords: "Every carried cell that is not FORECAST-CONFIRMED reads 'found on early data, not repeated'.",
};
const snapshotHashes = SNAPSHOT.map(({ path, sha256, rows }) => ({ path, sha256, rows }));
const result = {
  generatedAt: new Date().toISOString(), registerId: REGISTER_ID, registered: entry.registered,
  resultSource: "kalshi markets.result (yes = 1, no = 0; anything else is void); no Polymarket outcome read",
  snapshotHashes,
  otherInputs: [{ path: "data/cache/atlas/integrity-gate.json", sha256: gateSha }],
  shortlistFile: { path: SHORTLIST_PATH, sha256: shortlistSha, recordedInRegister: registerHasShortlist },
  archiveDateRange: {
    registered: { kalshi: "2021-06-30 to 2025-11-25 (trades); entry 2 bounds 2021-07-01 to 2025-11-25", polymarket: "2023-03-05 to 2026-01-25 (fills); entry 2 bounds 2023-03-05 to 2025-12-19" },
    kalshiAnchors: kRange, polymarketAnchors: pRange,
    kalshiSplitDates: Object.fromEntries(Object.entries(medians.kalshi).map(([k, v]) => [k, v.median])),
  },
  integrityGate: { overallPass: gate.overall.pass, winnerShare: gate.overall.winnerShare, loserShare: gate.overall.loserShare, markets: gate.overall.markets },
  counts: {
    kalshiSnapshotRows: K.rows.length, kalshiExcludedSeenSeriesBands: excl.kalshi.seenSeriesBands, kalshiExcludedElectionWindow: excl.kalshi.electionWindow,
    kalshiExcludedOutsideBounds: excl.kalshi.outsideOuterBounds, kalshiVoidDiscover: voidN.discover, kalshiVoidConfirm: voidN.confirm,
    kalshiScoredDiscover: discScored.length, kalshiScoredConfirm: confScored.length, kalshiResultConflicts: conflicts,
    kalshiGridCells: PT.rows.filter((r) => r.exchange === "kalshi").length, kalshiPowerOk: powerOkK.length, kalshiCellsSearched: N, kalshiCarried: carried.length,
    polymarketSnapshotRows: P.rows.length, polymarketRowsEntry2WouldUse: pUse, polymarketGridCells: PT.rows.filter((r) => r.exchange === "polymarket").length,
    polymarketPowerOk: PT.rows.filter((r) => r.exchange === "polymarket" && r.power_ok === "1").length,
  },
  discoverTop30: top30,
  confirm: { exchange: "kalshi", m: realStage.m, familyAlpha: CONFIRM.familyAlpha, bootstrapDraws: CONFIRM.bootstrap.draws, bootstrapSeed: CONFIRM.bootstrap.seed, cells: carriedOut },
  placebo: plc,
  mustAlsoReport: {
    top30AndShortList: "discoverTop30 holds the top 30 of the discover ranking (all cells searched when fewer); confirm.cells holds the short list with its discover numbers and MDE.",
    carriedCells: "confirm.cells: confirm came vs said, p, events and clusters, taker return under the recorded fee, the conservative fee and zero fee, and the hit rate.",
    placeboCounts: { seeds: plc.seeds, seedsForecastConfirmingAnyCell: plc.seedsForecastConfirmingAnyCell, seedsTradeConfirmingAnyCell: plc.seedsTradeConfirmingAnyCell, seedsCarryingAnyCell: plc.seedsCarryingAnyCell },
    kalshiElectionWindow: { window: SPLIT.electionWindow, rowsExcluded: excl.kalshi.electionWindow, carriedCells: carriedOut.filter((c) => c.electionWindow).map((c) => ({ id: c.id, ...c.electionWindow })) },
    polymarketSplit20250630: `Not reported: Polymarket is not scored (integrity gate failed), so no Polymarket cell is carried. Split date ${POLYMARKET.secondarySplit}.`,
    overlap: carriedOut.map((c) => ({ id: c.id, side: c.side, auditHint: c.overlap.auditHint, beckerLongShot: c.overlap.beckerLongShot })),
    overlapRule: "Audit hints: politics bands at 90 and above; sports bands below 10. Becker long-shot: a band below 20 carried 'no', or at 80 and above carried 'yes' (the favourite-long-shot direction). A confirmed cell there is a replication, not a discovery.",
    exactly2Transactions: { total: carriedOut.reduce((a, c) => a + c.exactly2Transactions.discover + c.exactly2Transactions.confirm, 0), byCell: carriedOut.map((c) => ({ id: c.id, ...c.exactly2Transactions })) },
  },
  verdict,
};
const full = { ...result, discoverRankingAll: ranked.map(discRow), placeboSeeds, powerTableKalshiPowerOk: powerOkK.map((id) => power.get(id)) };
writeFileSync(ATLAS + "archive-discover-full.json", JSON.stringify(full, null, 1));

const TYPE = `export type ArchiveDiscoverHalf = {
  markets: number; events: number; clusters: number; said: number | null; came: number | null; gap: number | null; se: number | null; z: number | null;
};
export type ArchiveDiscoverRankRow = {
  rank: number; id: string; category: string; horizon: string; band: string; markets: number; events: number; clusters: number;
  said: number | null; came: number | null; gap: number | null; se: number | null; z: number | null; mde: number | null; side: "yes" | "no"; carried: boolean;
};
export type ArchiveDiscoverReturn = { meanReturn: number | null; se: number | null; p: number | null; holmAdjustedP: number | null; clearsHolm: boolean };
export type ArchiveDiscoverCell = {
  id: string; category: string; horizon: string; band: string; side: "yes" | "no";
  discover: ArchiveDiscoverHalf; mde: number | null;
  forecast: ArchiveDiscoverHalf & {
    p: number | null; holmRank: number; holmBar: number | null; holmAdjustedP: number | null; clearsHolm: boolean; enoughEventsAndClusters: boolean; confirmed: boolean;
  };
  trade: {
    marketsInCell: number; marketsTraded: number; marketsSkippedNoTrade: number; events: number; clusters: number;
    hitRate: number | null; hitRateEventWeighted: number | null; avgTakerPrice: number | null;
    recorded: ArchiveDiscoverReturn; conservative: ArchiveDiscoverReturn; zeroFee: ArchiveDiscoverReturn; capitalCharge: boolean; confirmed: boolean;
  };
  verdict: string;
  exactly2Transactions: { discover: number; confirm: number };
  seenRows: number;
  electionWindow: { rows: number; scored: number; markets?: number; events?: number; clusters?: number; said?: number | null; came?: number | null; gap?: number | null } | null;
  overlap: { auditHint: string | null; beckerLongShot: boolean };
};
export type ArchiveDiscover = {
  generatedAt: string; registerId: string; registered: string; resultSource: string;
  snapshotHashes: { path: string; sha256: string; rows: number }[];
  otherInputs: { path: string; sha256: string }[];
  shortlistFile: { path: string; sha256: string; recordedInRegister: boolean };
  archiveDateRange: {
    registered: { kalshi: string; polymarket: string };
    kalshiAnchors: { firstAnchor: string; lastAnchor: string }; polymarketAnchors: { firstAnchor: string; lastAnchor: string };
    kalshiSplitDates: Record<string, string>;
  };
  integrityGate: { overallPass: boolean; winnerShare: number; loserShare: number; markets: number };
  counts: {
    kalshiSnapshotRows: number; kalshiExcludedSeenSeriesBands: number; kalshiExcludedElectionWindow: number; kalshiExcludedOutsideBounds: number;
    kalshiVoidDiscover: number; kalshiVoidConfirm: number; kalshiScoredDiscover: number; kalshiScoredConfirm: number; kalshiResultConflicts: number;
    kalshiGridCells: number; kalshiPowerOk: number; kalshiCellsSearched: number; kalshiCarried: number;
    polymarketSnapshotRows: number; polymarketRowsEntry2WouldUse: number; polymarketGridCells: number; polymarketPowerOk: number;
  };
  discoverTop30: ArchiveDiscoverRankRow[];
  confirm: { exchange: string; m: number; familyAlpha: number; bootstrapDraws: number; bootstrapSeed: number; cells: ArchiveDiscoverCell[] };
  placebo: {
    seeds: number; seedRange: number[]; kalshiEventGroupsDrawnJointly: number; kalshiEventGroups: number; seedsCarryingAnyCell: number;
    meanCellsCarried: number | null; seedsForecastConfirmingAnyCell: number; seedsTradeConfirmingAnyCell: number; voidAboveSeeds: number; void: boolean;
  };
  mustAlsoReport: {
    top30AndShortList: string; carriedCells: string;
    placeboCounts: { seeds: number; seedsForecastConfirmingAnyCell: number; seedsTradeConfirmingAnyCell: number; seedsCarryingAnyCell: number };
    kalshiElectionWindow: { window: string[]; rowsExcluded: number; carriedCells: ({ id: string } & NonNullable<ArchiveDiscoverCell["electionWindow"]>)[] };
    polymarketSplit20250630: string;
    overlap: { id: string; side: "yes" | "no"; auditHint: string | null; beckerLongShot: boolean }[];
    overlapRule: string;
    exactly2Transactions: { total: number; byCell: { id: string; discover: number; confirm: number }[] };
  };
  verdict: { kalshi: string; polymarket: string; placebo: string; entryVoid: boolean; siteHeader: string | null; forwardTally: string[]; cellWords: string };
};
`;
const ts = "// Generated by `node scripts/backtest-archive-discover.mjs`. Do not edit by hand.\n" +
  `// Register entry ${REGISTER_ID}. Full tables: data/cache/atlas/archive-discover-full.json. Short list: ${SHORTLIST_PATH}.\n` + TYPE +
  `export const archiveDiscover: ArchiveDiscover = ${JSON.stringify(result, null, 1)};\n`;
const tsPath = REPO + "src/lib/archive-discover-results.ts";
writeFileSync(tsPath, ts);
log(`\nwrote data/cache/atlas/archive-discover-full.json (${(JSON.stringify(full).length / 1024).toFixed(0)} KB) and src/lib/archive-discover-results.ts (${(ts.length / 1024).toFixed(0)} KB)`);

// ============================================================ print scores (after shapes and counts)
log("\nDISCOVER ranking (Kalshi): rank | cell | markets events clusters | said came gap | SE | z | side | carried");
for (const r of ranked.map(discRow)) log(`  ${r.rank} | ${r.id} | ${r.markets} ${r.events} ${r.clusters} | ${pct(r.said)} ${pct(r.came)} ${pct(r.gap)} | ${pct(r.se)} | ${r.z?.toFixed(2)} | ${r.side} | ${r.carried ? "CARRIED" : ""}`);
log(`\nCONFIRM (Kalshi, m = ${realStage.m}):`);
for (const c of carriedOut) {
  log(`  ${c.id} side ${c.side}`);
  log(`    forecast: ${c.forecast.markets} mkts ${c.forecast.events} events ${c.forecast.clusters} clusters | said ${pct(c.forecast.said)} came ${pct(c.forecast.came)} gap ${pct(c.forecast.gap)} | z ${c.forecast.z} | p ${c.forecast.p} | Holm bar ${c.forecast.holmBar} adj ${c.forecast.holmAdjustedP} -> ${c.forecast.confirmed ? "CONFIRMED" : "no"}`);
  log(`    trade: ${c.trade.marketsTraded} traded (${c.trade.marketsSkippedNoTrade} skipped) ${c.trade.clusters} clusters | taker price ${pct(c.trade.avgTakerPrice)} hit ${pct(c.trade.hitRate)} | return recorded ${pct(c.trade.recorded.meanReturn, 2)}% p ${c.trade.recorded.p} | conservative ${pct(c.trade.conservative.meanReturn, 2)}% p ${c.trade.conservative.p} | zero fee ${pct(c.trade.zeroFee.meanReturn, 2)}% p ${c.trade.zeroFee.p} -> ${c.trade.confirmed ? "TRADE-CONFIRMED" : "no"}`);
  log(`    verdict: ${c.verdict}; exactly 2 tx: ${JSON.stringify(c.exactly2Transactions)}; overlap ${JSON.stringify(c.overlap)}${c.electionWindow ? "; election window " + JSON.stringify(c.electionWindow) : ""}`);
}
log("\nplacebo:", JSON.stringify(plc));
log("\nverdict:"); for (const [k, v] of Object.entries(verdict)) log(`  ${k}: ${Array.isArray(v) ? JSON.stringify(v) : v}`);
log(`\ndone in ${((Date.now() - t0all) / 1000).toFixed(1)} s`);
