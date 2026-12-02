// Register entry 2026-12-02-archive-same-question: the same question priced on Kalshi and on
// Polymarket at the same moment. Which price predicted the result better, and does their average do
// no worse than either?
//
// Run with `node scripts/backtest-archive-same-question.mjs` from the repo root. Re-runnable; plain Node.
//
// What it does, in order (cells.mjs ORDER step 6, after entry 2's confirm results were written):
//   1. Checks the sha256 of every stage-A snapshot file and of every frozen rule file the register
//      lists (scripts/atlas/*, blockts_step20.bin). Any mismatch stops the run before anything else.
//   2. Loads the frozen matched-question rows (prices only) and prints shapes and counts. The split
//      date of each horizon (the lower median of the game dates of the pairs where both prices are
//      eligible) is fixed here, from prices only, before any result is read.
//   3. Reads results, joined only to the frozen pairs: Kalshi `markets.result` of each matched
//      Kalshi market, and the Polymarket `outcome_prices` / `closed` of each matched Polymarket market
//      (the frozen archive-io.mjs refuses result columns by design, so this file reads them itself
//      with hyparquet, here only). Per the entry, ties and void games are dropped: a Kalshi result that
//      is not yes/no, or a Polymarket market that is not closed with exactly one '1' (the rest '0').
//      A game whose two exchanges disagree on the winner is also dropped and counted (not in the
//      entry; listed as a deviation), and a Kalshi-result-only run is reported beside it.
//   4. Per pair: log loss of the Kalshi price minus log loss of the Polymarket price, prices held
//      between 1 and 99; also the average of the two prices against each. Mean difference with an SE
//      clustered by New York (game) date, in each half and overall. Pass rule as registered.
//   5. Placebo: exchange labels swapped at random per date, 200 seeds; void if more than 10% pass.
//   6. Lead-lag (descriptive): correlations of 5-minute VWAP changes in the 6 h before T at lags -3..+3.
//   7. The Fed rows, labelled 'too few to decide'.
//   8. Writes data/cache/atlas/archive-same-question-full.json and src/lib/archive-same-question-results.ts.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { REPO, KALSHI as KDIR, POLY as PDIR, rng } from "./atlas/archive-io.mjs";
import { ORDER, PLACEBO, SAME_QUESTION, medianDate } from "./atlas/cells.mjs";

const REGISTER_ID = "2026-12-02-archive-same-question";
const ATLAS = REPO + "data/cache/atlas/";
const SNAPSHOT = [
  { path: "data/cache/atlas/kalshi-snapshot.tsv", sha256: "21cc1200de9620b0e58a8c25ac9e8a4509927f24e4e44f45131c0171679822fe", rows: 171451 },
  { path: "data/cache/atlas/polymarket-snapshot.tsv", sha256: "146e02d6dcf3e052c2f8eee713783f998fe9ff9f191dc083c6757e74d841e77a", rows: 143717 },
  { path: "data/cache/atlas/matched-questions.tsv", sha256: "b0d44a246e1ebe97b50225ab95823a58ad4c77b47ddcebccfac52c93d88ee422", rows: 6667 },
  { path: "data/cache/atlas/matched-leadlag.json", sha256: "815c4eb357ede9428daa3af1fa579815f4de175828f5ff0309b665a0e42c35f0", rows: 3249 },
  { path: "data/cache/atlas/drop-counts.json", sha256: "fbc5b69760e6edf77c050f8842d907466816aed49a2886fec02e920dddcdf8c8", rows: 4 },
  { path: "data/cache/atlas/median-dates.json", sha256: "504d30e7a61d914211366b3f4854df7b7055016d517a9c41fe982e0ec9d10547", rows: 3 },
  { path: "data/cache/atlas/power-table.tsv", sha256: "33c64269730bb437f720309b1f677f4c1e105e0584c49bbaf0838a01d26a1a70", rows: 2185 },
];
const ARCHIVE_RANGE = {
  kalshi: { from: "2021-06-30", to: "2025-11-25", what: "every Kalshi trade" },
  polymarket: { from: "2023-03-05", to: "2026-01-25", what: "every Polymarket order-book fill" },
};
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const log = (...a) => console.log(...a);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const f4 = (x) => (x == null || !Number.isFinite(x) ? "-" : x.toFixed(4));
const t0all = Date.now();

// ============================================================ 1. hashes
log(`# ${REGISTER_ID}: the same question on both exchanges`);
let bad = 0;
const snapshotHashes = [];
for (const f of SNAPSHOT) {
  const h = sha(REPO + f.path);
  const ok = h === f.sha256;
  log(`snapshot ${ok ? "ok      " : "MISMATCH"} ${f.path} ${h}`);
  if (!ok) bad++;
  snapshotHashes.push({ path: f.path, sha256: h, rows: f.rows });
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
// entry 3 runs after entry 2's confirm results are written; record what was there
const entry2Files = ["src/lib/archive-discover-results.ts", "data/cache/atlas/archive-discover-full.json", "data/cache/atlas/archive-shortlist.json"];
const entry2Hashes = entry2Files.map((p) => { try { return { path: p, sha256: sha(REPO + p) }; } catch { return { path: p, sha256: null }; } });
log("entry 2 results present before this run:"); for (const e of entry2Hashes) log(`  ${e.path} ${e.sha256 ?? "MISSING"}`);
if (entry2Hashes.some((e) => !e.sha256)) { console.error("entry 2's confirm results are not written: entry 3 must wait (cells.mjs ORDER)"); process.exit(2); }
log("order of work (cells.mjs ORDER):"); for (const s of ORDER) log("  " + s);
const gate = JSON.parse(readFileSync(ATLAS + "integrity-gate.json", "utf8"));

// ============================================================ 2. frozen pairs, shapes and counts (no result)
function loadTsv(path) {
  const lines = readFileSync(path, "utf8").split("\n").filter(Boolean);
  const head = lines[0].split("\t");
  return { head, rows: lines.slice(1).map((l) => { const v = l.split("\t"); const o = {}; head.forEach((k, i) => { o[k] = v[i] ?? ""; }); return o; }) };
}
const MQ = loadTsv(REPO + SNAPSHOT[2].path);
if (MQ.rows.length !== SNAPSHOT[2].rows) { console.error(`matched-questions: ${MQ.rows.length} rows, expected ${SNAPSHOT[2].rows}`); process.exit(2); }
const num = (s) => (s === "" || s == null ? null : Number(s));
const rows = MQ.rows.map((r) => ({
  pairId: Number(r.pair_id), kind: r.kind, league: r.league_or_move, date: r.date_or_meeting,
  kalshiMarket: r.kalshi_market, kalshiEvent: r.kalshi_event, kalshiTeam: r.kalshi_team,
  polyMarket: r.polymarket_market, polySlug: r.polymarket_slug, polyOutcome0: r.polymarket_outcome0, nameCheck: r.name_check || "(blank)",
  horizon: r.horizon, tMs: Number(r.t_ms), tNyDate: r.t_ny_date,
  k: num(r.kalshi_price_cents), p: num(r.polymarket_price_cents),
  kDrop: r.kalshi_drop, pDrop: r.polymarket_drop, both: r.both_eligible === "1",
}));
const count = (rs, key) => { const m = {}; for (const r of rs) { const k = key(r); m[k] = (m[k] ?? 0) + 1; } return m; };
log(`\nmatched-questions.tsv: ${rows.length} rows x ${MQ.head.length} columns; pairs ${new Set(rows.map((r) => r.pairId)).size}`);
log("  by kind and horizon", count(rows, (r) => `${r.kind} ${r.horizon}`));
log("  both prices eligible, by kind and horizon", count(rows.filter((r) => r.both), (r) => `${r.kind} ${r.horizon}`));
// consistency: both_eligible equals 'no drop on either side' and both prices present; one row per pair and horizon
let inconsistent = 0; const seenKey = new Set(); let dupKeys = 0;
for (const r of rows) {
  const should = !r.kDrop && !r.pDrop && r.k != null && r.p != null;
  if (should !== r.both) inconsistent++;
  const key = `${r.pairId}|${r.horizon}`; if (seenKey.has(key)) dupKeys++; seenKey.add(key);
}
log(`  rows where both_eligible disagrees with the drop columns: ${inconsistent}; duplicate pair x horizon rows: ${dupKeys}`);
if (inconsistent || dupKeys) { console.error("frozen pairs are not consistent: stopping before any result is read"); process.exit(2); }
const games = rows.filter((r) => r.kind === "game"), fed = rows.filter((r) => r.kind === "fed");
const gameDates = games.map((r) => r.date).sort();
log(`  games: dates ${gameDates[0]} to ${gameDates[gameDates.length - 1]} (registered window ${SAME_QUESTION.from} to ${SAME_QUESTION.to}); leagues`, count(games.filter((r) => r.horizon === "G"), (r) => r.league));
log("  game name check (Kalshi title vs Polymarket outcome-0 label), G rows:", count(games.filter((r) => r.horizon === "G"), (r) => r.nameCheck));
const outOfWindow = games.filter((r) => r.date < SAME_QUESTION.from || r.date > SAME_QUESTION.to).length;
log(`  game rows outside the registered window: ${outOfWindow}`);
log(`  fed: ${new Set(fed.map((r) => r.pairId)).size} pairs, meetings ${[...new Set(fed.map((r) => r.date))].sort().join(" ")}`);
log("  fed by move and horizon (both eligible / all)", Object.fromEntries(Object.entries(count(fed, (r) => `${r.league} ${r.horizon}`)).map(([k, v]) => [k, `${fed.filter((r) => r.both && `${r.league} ${r.horizon}` === k).length}/${v}`])));
// price-eligibility drops by league and horizon (prices only)
const eligDrops = {};
for (const r of games) {
  const key = `${r.league} ${r.horizon}`;
  const d = (eligDrops[key] ??= { pairs: 0, bothEligible: 0, kalshiDropped: {}, polymarketDropped: {} });
  d.pairs++; if (r.both) d.bothEligible++;
  if (r.kDrop) d.kalshiDropped[r.kDrop] = (d.kalshiDropped[r.kDrop] ?? 0) + 1;
  if (r.pDrop) d.polymarketDropped[r.pDrop] = (d.polymarketDropped[r.pDrop] ?? 0) + 1;
}
// split dates fixed from prices only, before any result
const HORIZONS = SAME_QUESTION.gameHorizons; // ["G", "1d"]
const splitDate = {};
for (const h of HORIZONS) splitDate[h] = medianDate(games.filter((r) => r.horizon === h && r.both).map((r) => r.date));
log("  split dates (lower median game date of the both-eligible pairs; first half = before, second = from it on):", splitDate);
// |price gap| at G, prices only
function gapDist(rs) {
  const g = rs.map((r) => Math.abs(r.k - r.p)).sort((a, b) => a - b);
  const q = (x) => (g.length ? g[Math.min(g.length - 1, Math.floor(x * (g.length - 1) + 0.5))] : null);
  const bins = [[0, 1], [1, 2], [2, 3], [3, 5], [5, 10], [10, 20], [20, 101]];
  return {
    pairs: g.length, mean: r2(g.reduce((a, b) => a + b, 0) / (g.length || 1)),
    quantiles: { p10: r2(q(0.1)), p25: r2(q(0.25)), p50: r2(q(0.5)), p75: r2(q(0.75)), p90: r2(q(0.9)), p95: r2(q(0.95)), p99: r2(q(0.99)), max: r2(g[g.length - 1] ?? null) },
    histogram: bins.map(([lo, hi]) => ({ fromPoints: lo, toPoints: hi === 101 ? null : hi, pairs: g.filter((x) => x >= lo && x < hi).length })),
    shareAt5OrMore: g.length ? r4(g.filter((x) => x >= 5).length / g.length) : null,
  };
}
const gapAtG = gapDist(games.filter((r) => r.horizon === "G" && r.both));
log(`  |price gap| at G over ${gapAtG.pairs} both-eligible pairs: median ${gapAtG.quantiles.p50} points, 90th ${gapAtG.quantiles.p90}, share >= 5 points ${gapAtG.shareAt5OrMore}`);

// ============================================================ 3. results, joined to the frozen pairs only
log("\n--- results are read from here on ---");
const wantK = new Set(rows.map((r) => r.kalshiMarket)), wantP = new Set(rows.map((r) => r.polyMarket));
const kRes = new Map(); let kConf = 0;
{
  const t0 = Date.now(); const files = readdirSync(KDIR + "markets/").filter((f) => f.endsWith(".parquet")).sort();
  for (const f of files) {
    const rs = await parquetReadObjects({ file: await asyncBufferFromFile(KDIR + "markets/" + f), compressors, columns: ["ticker", "result", "_fetched_at"] });
    for (const { ticker, result, _fetched_at } of rs) {
      if (!wantK.has(ticker)) continue;
      const at = _fetched_at instanceof Date ? _fetched_at.getTime() : Number(_fetched_at ?? 0);
      const prev = kRes.get(ticker);
      if (prev && prev.result !== result) kConf++;
      if (!prev || at >= prev.at) kRes.set(ticker, { result, at }); // the latest fetch wins; conflicts counted
    }
  }
  log(`kalshi results: ${files.length} market files, ${kRes.size} of ${wantK.size} wanted tickers found, ${kConf} with differing results across fetches, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
const pRes = new Map(); let pConf = 0;
{
  const t0 = Date.now(); const files = readdirSync(PDIR + "markets/").filter((f) => f.endsWith(".parquet")).sort();
  for (const f of files) {
    const rs = await parquetReadObjects({ file: await asyncBufferFromFile(PDIR + "markets/" + f), compressors, columns: ["id", "outcome_prices", "closed", "_fetched_at"] });
    for (const { id, outcome_prices, closed, _fetched_at } of rs) {
      const key = String(id); if (!wantP.has(key)) continue;
      const at = _fetched_at instanceof Date ? _fetched_at.getTime() : Number(_fetched_at ?? 0);
      const prev = pRes.get(key);
      if (prev && (prev.op !== outcome_prices || prev.closed !== closed)) pConf++;
      if (!prev || at >= prev.at) pRes.set(key, { op: outcome_prices, closed, at });
    }
  }
  log(`polymarket results: ${files.length} market files, ${pRes.size} of ${wantP.size} wanted markets found, ${pConf} with differing values across fetches, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
const kY = (t) => { const v = kRes.get(t)?.result; return v === "yes" ? 1 : v === "no" ? 0 : null; };
/** Polymarket outcome 0 won: closed and exactly one '1' with the rest '0' (entry 1's resolved rule). */
function pY(id) {
  const v = pRes.get(id); if (!v || v.closed !== true) return null;
  const vals = String(v.op ?? "").match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
  if (vals.length !== 2) return null;
  const ones = vals.filter((x) => x === 1).length, zeros = vals.filter((x) => x === 0).length;
  if (ones !== 1 || zeros !== 1) return null;
  return vals[0] === 1 ? 1 : 0;
}
log("  kalshi result values (matched markets):", count([...wantK], (t) => String(kRes.get(t)?.result ?? "(missing)")));
log("  polymarket resolution (matched markets):", count([...wantP], (id) => { const y = pY(id); return y == null ? (pRes.has(id) ? `void or open: ${pRes.get(id).closed ? "closed" : "not closed"} ${pRes.get(id).op}` : "(missing)") : "resolved"; }));

// ============================================================ 4. scoring
const [LO, HI] = SAME_QUESTION.priceClamp;
const clamp = (c) => Math.min(Math.max(c, LO), HI) / 100;
const ll = (q, y) => -(y ? Math.log(q) : Math.log(1 - q));
const brier = (q, y) => (q - y) * (q - y);
function scorePair(r, y) {
  const qk = clamp(r.k), qp = clamp(r.p), qa = (qk + qp) / 2;
  return { ...r, y, qk, qp, qa, llK: ll(qk, y), llP: ll(qp, y), llA: ll(qa, y), brK: brier(qk, y), brP: brier(qp, y), brA: brier(qa, y), d: ll(qk, y) - ll(qp, y), dKA: ll(qk, y) - ll(qa, y), dPA: ll(qp, y) - ll(qa, y) };
}
/** Mean of x over rows, with SE clustered by key (CR1: sqrt(G/(G-1) * sum_g (sum_i (x_i - mean))^2) / n). */
function meanSE(rs, x, key) {
  const n = rs.length; if (!n) return { mean: null, se: null };
  let s = 0; for (const r of rs) s += x(r); const m = s / n;
  const g = new Map(); for (const r of rs) { const k = key(r); g.set(k, (g.get(k) ?? 0) + x(r) - m); }
  const G = g.size; if (G < 2) return { mean: m, se: null };
  let a = 0; for (const v of g.values()) a += v * v;
  return { mean: m, se: Math.sqrt((a * G) / (G - 1)) / n };
}
const avg = (rs, x) => (rs.length ? rs.reduce((a, r) => a + x(r), 0) / rs.length : null);
function halfStats(label, rs, key = (r) => r.date) {
  const d = meanSE(rs, (r) => r.d, key), ka = meanSE(rs, (r) => r.dKA, key), pa = meanSE(rs, (r) => r.dPA, key);
  const dates = new Set(rs.map(key));
  const ds = rs.map((r) => r.date).sort();
  return {
    half: label, from: ds[0] ?? null, to: ds[ds.length - 1] ?? null, games: rs.length, dates: dates.size,
    enough: rs.length >= SAME_QUESTION.minGamesPerHalf && dates.size >= SAME_QUESTION.minDatesPerHalf,
    came: r4(avg(rs, (r) => r.y)), kalshiPrice: r4(avg(rs, (r) => r.qk)), polymarketPrice: r4(avg(rs, (r) => r.qp)),
    kalshiLogLoss: r4(avg(rs, (r) => r.llK)), polymarketLogLoss: r4(avg(rs, (r) => r.llP)), averageLogLoss: r4(avg(rs, (r) => r.llA)),
    kalshiBrier: r4(avg(rs, (r) => r.brK)), polymarketBrier: r4(avg(rs, (r) => r.brP)), averageBrier: r4(avg(rs, (r) => r.brA)),
    diff: r4(d.mean), diffSE: r4(d.se), diffZ: d.se ? r2(d.mean / d.se) : null,
    kalshiMinusAverage: r4(ka.mean), kalshiMinusAverageSE: r4(ka.se), polymarketMinusAverage: r4(pa.mean), polymarketMinusAverageSE: r4(pa.se),
    _raw: { d: d.mean, dse: d.se, ka: ka.mean, kase: ka.se, pa: pa.mean, pase: pa.se },
  };
}
/** The registered pass rule over the two halves. */
function passRule(h1, h2) {
  const both = [h1, h2];
  const enough = both.every((h) => h.enough);
  const kalshiBetter = enough && both.every((h) => h._raw.dse != null && h._raw.d < -SAME_QUESTION.betterBySE * h._raw.dse);
  const polymarketBetter = enough && both.every((h) => h._raw.dse != null && h._raw.d > SAME_QUESTION.betterBySE * h._raw.dse);
  // an exchange beats the average when its log loss is lower by more than 1 SE
  const beatsAvg = (h) => (h._raw.kase != null && h._raw.ka < -SAME_QUESTION.averageNoWorseBySE * h._raw.kase) || (h._raw.pase != null && h._raw.pa < -SAME_QUESTION.averageNoWorseBySE * h._raw.pase);
  const averageNoWorse = !both.some(beatsAvg);
  return { enough, kalshiBetter, polymarketBetter, averageNoWorse };
}
const strip = (h) => { const { _raw, ...rest } = h; return rest; };
function splitHalves(rs, sd) { return [rs.filter((r) => r.date < sd), rs.filter((r) => r.date >= sd)]; }
/** Placebo: swap the labels per date (d -> -d for every pair on that date), 200 seeds. */
function placebo(rs, sd) {
  const dates = [...new Set(rs.map((r) => r.date))].sort();
  let passing = 0; const perSeed = [];
  for (let s = 0; s < PLACEBO.seeds; s++) {
    const seed = PLACEBO.seed0 + s, rand = rng(seed);
    const flip = new Map(dates.map((d) => [d, rand() < 0.5 ? -1 : 1]));
    const sw = rs.map((r) => { const f = flip.get(r.date); return f === 1 ? r : { ...r, d: -r.d, dKA: r.dPA, dPA: r.dKA }; });
    const [a, b] = splitHalves(sw, sd);
    const pr = passRule(halfStats("first", a), halfStats("second", b));
    const pass = pr.kalshiBetter || pr.polymarketBetter;
    if (pass) passing++;
    perSeed.push({ seed, pass, kalshiBetter: pr.kalshiBetter, polymarketBetter: pr.polymarketBetter });
  }
  const share = passing / PLACEBO.seeds;
  return { seeds: PLACEBO.seeds, firstSeed: PLACEBO.seed0, passingSeeds: passing, share: r4(share), voidAbove: PLACEBO.entry3VoidShare, void: share > PLACEBO.entry3VoidShare, perSeed };
}
function verdictText(h, pr, pl, n) {
  if (pl.void) return `void: the label-swap placebo passed in ${pl.passingSeeds} of ${pl.seeds} seeds (more than ${100 * PLACEBO.entry3VoidShare}%)`;
  // a half under the registered minimum cannot name a better exchange; say so, rather than a bare 'neither' that reads as a decided tie
  if (!pr.enough) return `On ${n} matched 2025 games neither exchange could be shown the better forecast (${h}): a half had fewer than ${SAME_QUESTION.minGamesPerHalf} games or ${SAME_QUESTION.minDatesPerHalf} dates, too few to decide.`;
  if (pr.kalshiBetter) return `Kalshi was the better forecast: its log loss was lower by more than ${SAME_QUESTION.betterBySE} standard errors in both halves, on ${n} matched 2025 games (${h}).`;
  if (pr.polymarketBetter) return `Polymarket was the better forecast: its log loss was lower by more than ${SAME_QUESTION.betterBySE} standard errors in both halves, on ${n} matched 2025 games (${h}).`;
  return `On ${n} matched 2025 games neither exchange was the better forecast (${h}).`;
}
const averageText = (pr) => (pr.averageNoWorse ? "The average of the two prices did no worse than either exchange (neither beat it by 1 standard error in either half)." : "An exchange beat the average of the two prices by more than 1 standard error in at least one half.");

const dropsByLeague = {}; // league -> horizon -> counts
function scoreHorizon(h, outcomeMode) {
  const cand = games.filter((r) => r.horizon === h && r.both);
  const scored = []; const drops = { kalshiVoidOrMissing: 0, polymarketVoidOrOpen: 0, exchangesDisagree: 0 };
  const byLeagueDrops = {};
  for (const r of cand) {
    const ky = kY(r.kalshiMarket), py = pY(r.polyMarket);
    const L = (byLeagueDrops[r.league] ??= { bothEligible: 0, kalshiVoidOrMissing: 0, polymarketVoidOrOpen: 0, exchangesDisagree: 0, scored: 0 });
    L.bothEligible++;
    let y;
    if (outcomeMode === "kalshi") { if (ky == null) { drops.kalshiVoidOrMissing++; L.kalshiVoidOrMissing++; continue; } y = ky; }
    else {
      if (ky == null) { drops.kalshiVoidOrMissing++; L.kalshiVoidOrMissing++; continue; }
      if (py == null) { drops.polymarketVoidOrOpen++; L.polymarketVoidOrOpen++; continue; }
      if (ky !== py) { drops.exchangesDisagree++; L.exchangesDisagree++; continue; }
      y = ky;
    }
    L.scored++;
    scored.push(scorePair(r, y));
  }
  const sd = splitDate[h];
  const [a, b] = splitHalves(scored, sd);
  const h1 = halfStats("first", a), h2 = halfStats("second", b), all = halfStats("all", scored);
  const pr = passRule(h1, h2);
  const pl = placebo(scored, sd);
  const leagues = [...new Set(scored.map((r) => r.league))].sort().map((lg) => strip(halfStats(lg, scored.filter((r) => r.league === lg))));
  if (outcomeMode === "both") for (const [lg, v] of Object.entries(byLeagueDrops)) ((dropsByLeague[lg] ??= {})[h] = v);
  return {
    res: {
      horizon: h, outcomeSource: outcomeMode === "both" ? "Kalshi result and Polymarket resolution, agreeing" : "Kalshi result only",
      splitDate: sd, pairsBothEligible: cand.length, pairsScored: scored.length, drops,
      all: strip(all), halves: [strip(h1), strip(h2)],
      enoughData: pr.enough, kalshiBetter: pr.kalshiBetter, polymarketBetter: pr.polymarketBetter, averageNoWorse: pr.averageNoWorse,
      placebo: { seeds: pl.seeds, firstSeed: pl.firstSeed, passingSeeds: pl.passingSeeds, share: pl.share, voidAbove: pl.voidAbove, void: pl.void },
      verdict: verdictText(h, pr, pl, scored.length), averageVerdict: averageText(pr), byLeague: leagues,
    },
    scored, placeboSeeds: pl.perSeed,
  };
}
const runs = {}, sens = {};
for (const h of HORIZONS) { runs[h] = scoreHorizon(h, "both"); sens[h] = scoreHorizon(h, "kalshi"); }
// agreement of the two exchanges' results on matched games (a check on the token mapping)
const agreement = {};
for (const h of HORIZONS) {
  const c = games.filter((r) => r.horizon === h && r.both);
  let agree = 0, disagree = 0, notBoth = 0;
  for (const r of c) { const a = kY(r.kalshiMarket), b = pY(r.polyMarket); if (a == null || b == null) notBoth++; else if (a === b) agree++; else disagree++; }
  agreement[h] = { agree, disagree, oneOrBothVoid: notBoth };
}

// ============================================================ 5. the Fed (report only)
const fedRows = []; const fedSummary = [];
for (const h of SAME_QUESTION.fedHorizons) {
  const c = fed.filter((r) => r.horizon === h && r.both);
  const sc = [];
  for (const r of c) {
    const ky = kY(r.kalshiMarket), py = pY(r.polyMarket);
    const y = ky != null && py != null && ky === py ? ky : null;
    const row = { meeting: r.date, move: r.league, horizon: h, kalshiMarket: r.kalshiMarket, polymarketSlug: r.polySlug, kalshiPrice: r2(r.k), polymarketPrice: r2(r.p),
      kalshiResult: ky, polymarketResult: py, cameTrue: y, kalshiLogLoss: null, polymarketLogLoss: null, averageLogLoss: null };
    if (y != null) { const s = scorePair(r, y); sc.push(s); row.kalshiLogLoss = r4(s.llK); row.polymarketLogLoss = r4(s.llP); row.averageLogLoss = r4(s.llA); }
    fedRows.push(row);
  }
  const st = strip(halfStats(h, sc, (r) => r.date));
  fedSummary.push({ horizon: h, pairsBothEligible: c.length, pairsScored: sc.length, meetings: st.dates, kalshiLogLoss: st.kalshiLogLoss, polymarketLogLoss: st.polymarketLogLoss, averageLogLoss: st.averageLogLoss, diff: st.diff, diffSE: st.diffSE, label: "too few to decide" });
}
fedRows.sort((a, b) => (a.meeting + a.move + a.horizon).localeCompare(b.meeting + b.move + b.horizon));

// ============================================================ 6. lead-lag (prices only)
const LLJ = JSON.parse(readFileSync(REPO + SNAPSHOT[3].path, "utf8"));
function leadLag(pairs, mode) {
  const lags = SAME_QUESTION.leadLag.lags;
  const acc = Object.fromEntries(lags.map((L) => [L, { n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0 }]));
  let used = 0, noSeries = 0;
  for (const pr of pairs) {
    if (!Array.isArray(pr.kalshi) || !Array.isArray(pr.polymarket)) { noSeries++; continue; }
    const prep = (a) => {
      if (mode === "carried") { const f = []; let last = null; for (const v of a) { if (v != null) last = v; f.push(last); } return f.map((v, i) => (i && v != null && f[i - 1] != null ? v - f[i - 1] : null)); }
      return a.map((v, i) => (i && v != null && a[i - 1] != null ? v - a[i - 1] : null));
    };
    const dk = prep(pr.kalshi), dp = prep(pr.polymarket);
    let any = false;
    for (const L of lags) for (let i = 0; i < dk.length; i++) {
      const j = i + L; if (j < 0 || j >= dp.length) continue;
      const x = dk[i], y = dp[j]; if (x == null || y == null) continue;
      const A = acc[L]; A.n++; A.sx += x; A.sy += y; A.sxx += x * x; A.syy += y * y; A.sxy += x * y; any = true;
    }
    if (any) used++;
  }
  return { pairsUsed: used, pairsWithoutSeries: noSeries, rows: lags.map((L) => { const A = acc[L]; const cov = A.sxy / A.n - (A.sx / A.n) * (A.sy / A.n), vx = A.sxx / A.n - (A.sx / A.n) ** 2, vy = A.syy / A.n - (A.sy / A.n) ** 2; return { lag: L, n: A.n, correlation: A.n > 2 && vx > 0 && vy > 0 ? r4(cov / Math.sqrt(vx * vy)) : null }; }) };
}
const leadLagCarried = leadLag(LLJ.pairs, "carried"), leadLagStrict = leadLag(LLJ.pairs, "strict");

// ============================================================ print
log("\n=== scores (log loss, lower is better; diff = Kalshi minus Polymarket; SE clustered by New York game date) ===");
for (const h of HORIZONS) {
  const R = runs[h].res;
  log(`\n[${h}] split ${R.splitDate}; both-eligible ${R.pairsBothEligible}, scored ${R.pairsScored}; drops ${JSON.stringify(R.drops)}`);
  for (const x of [R.all, ...R.halves]) log(`  ${x.half.padEnd(6)} games ${String(x.games).padStart(5)} dates ${String(x.dates).padStart(4)} (${x.from}..${x.to}) came ${f4(x.came)} | LL kalshi ${f4(x.kalshiLogLoss)} poly ${f4(x.polymarketLogLoss)} avg ${f4(x.averageLogLoss)} | diff ${f4(x.diff)} se ${f4(x.diffSE)} z ${x.diffZ} | K-avg ${f4(x.kalshiMinusAverage)} (${f4(x.kalshiMinusAverageSE)}) P-avg ${f4(x.polymarketMinusAverage)} (${f4(x.polymarketMinusAverageSE)})`);
  log(`  enough data ${R.enoughData}; kalshi better ${R.kalshiBetter}; polymarket better ${R.polymarketBetter}; average no worse ${R.averageNoWorse}; placebo ${R.placebo.passingSeeds}/${R.placebo.seeds} seeds pass (void ${R.placebo.void})`);
  log(`  VERDICT: ${R.verdict}`); log(`  ${R.averageVerdict}`);
  for (const x of R.byLeague) log(`    ${x.half.padEnd(7)} games ${String(x.games).padStart(5)} dates ${String(x.dates).padStart(4)} LL K ${f4(x.kalshiLogLoss)} P ${f4(x.polymarketLogLoss)} avg ${f4(x.averageLogLoss)} diff ${f4(x.diff)} (${f4(x.diffSE)})`);
  const S = sens[h].res;
  log(`  sensitivity (Kalshi result only): scored ${S.pairsScored}; diff ${f4(S.all.diff)} se ${f4(S.all.diffSE)}; halves ${S.halves.map((x) => `${f4(x.diff)} (${f4(x.diffSE)})`).join(", ")}; kalshi better ${S.kalshiBetter}, polymarket better ${S.polymarketBetter}, placebo ${S.placebo.passingSeeds}/200`);
  log(`  exchanges' results on both-eligible pairs: ${JSON.stringify(agreement[h])}`);
}
log("\nfed (too few to decide):"); for (const s of fedSummary) log(`  ${s.horizon}: scored ${s.pairsScored}/${s.pairsBothEligible} over ${s.meetings} meetings; LL K ${f4(s.kalshiLogLoss)} P ${f4(s.polymarketLogLoss)} avg ${f4(s.averageLogLoss)}; diff ${f4(s.diff)} (${f4(s.diffSE)})`);
log(`\nlead-lag (lag L: Kalshi 5-min change at bucket i vs Polymarket change at i+L; L > 0 = Kalshi moves first), ${LLJ.pairs.length} pairs:`);
log("  last price carried: " + leadLagCarried.rows.map((r) => `${r.lag}:${r.correlation}(n${r.n})`).join("  "));
log("  both buckets traded: " + leadLagStrict.rows.map((r) => `${r.lag}:${r.correlation}(n${r.n})`).join("  "));

// ============================================================ 7. write
const G = runs.G.res;
const verdict = {
  headline: G.verdict,
  headlineHorizon: "G",
  game: G.verdict,
  oneDay: runs["1d"].res.verdict,
  average: G.averageVerdict,
  averageOneDay: runs["1d"].res.averageVerdict,
  fed: "too few to decide",
  void: G.placebo.void,
  siteWords: G.kalshiBetter || G.polymarketBetter
    ? `${G.kalshiBetter ? "Kalshi" : "Polymarket"} leads the pick on matched games.`
    : `Each tab keeps its own price. On ${G.pairsScored} matched 2025 games neither exchange was the better forecast.`,
};
const matchCounts = JSON.parse(readFileSync(REPO + SNAPSHOT[4].path, "utf8")).matchedQuestions;
const result = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: entry.registered,
  snapshotHashes,
  entry2ResultsBeforeThisRun: entry2Hashes,
  archiveRange: ARCHIVE_RANGE,
  matchedGameDates: { from: gameDates[0], to: gameDates[gameDates.length - 1] },
  resultSource: "Kalshi markets.result (yes = 1, no = 0) of the matched Kalshi market, and Polymarket outcome_prices with closed = true (exactly one '1') of the matched market; games whose two results are void or disagree are dropped and counted",
  integrityGateNote: `Entry 1's Polymarket integrity gate ${gate.overall.pass ? "passed" : "failed"} overall (winner share ${gate.overall.winnerShare}, needs ${0.97}). Entry 3 does not name the gate; its scored games use only pairs whose two exchanges agree on the winner.`,
  priceClampCents: SAME_QUESTION.priceClamp,
  rules: { betterBySE: SAME_QUESTION.betterBySE, minGamesPerHalf: SAME_QUESTION.minGamesPerHalf, minDatesPerHalf: SAME_QUESTION.minDatesPerHalf, averageNoWorseBySE: SAME_QUESTION.averageNoWorseBySE },
  horizons: HORIZONS.map((h) => runs[h].res),
  sensitivityKalshiResultOnly: HORIZONS.map((h) => { const { byLeague, ...rest } = sens[h].res; return rest; }),
  resultAgreement: HORIZONS.map((h) => ({ horizon: h, ...agreement[h] })),
  mustAlsoReport: {
    matchCountsAndDrops: {
      matching: Object.entries(matchCounts.games).map(([k, v]) => ({ step: k, count: v })).sort((a, b) => a.step.localeCompare(b.step)),
      fedMatching: Object.entries(matchCounts.fed).map(([k, v]) => ({ step: k, count: v })).sort((a, b) => a.step.localeCompare(b.step)),
      byLeagueAndHorizon: Object.entries(eligDrops).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => {
        const [league, horizon] = k.split(" "); const s = dropsByLeague[league]?.[horizon];
        return { league, horizon, pairs: v.pairs, bothEligible: v.bothEligible,
          kalshiPriceDrops: Object.entries(v.kalshiDropped).map(([reason, n]) => ({ reason, count: n })),
          polymarketPriceDrops: Object.entries(v.polymarketDropped).map(([reason, n]) => ({ reason, count: n })),
          kalshiVoidOrMissing: s?.kalshiVoidOrMissing ?? 0, polymarketVoidOrOpen: s?.polymarketVoidOrOpen ?? 0, exchangesDisagree: s?.exchangesDisagree ?? 0, scored: s?.scored ?? 0 };
      }),
    },
    priceGapAtG: gapAtG,
    leadLag: { note: "Correlation of 5-minute VWAP changes in the 6 h before T (game pairs at G), pooled over pairs. Lag L pairs Kalshi's change in bucket i with Polymarket's in bucket i+L: L > 0 means Kalshi moved first. Descriptive only.", pairs: LLJ.pairs.length, lastPriceCarried: leadLagCarried, bothBucketsTraded: leadLagStrict },
    fed: { label: "too few to decide", summary: fedSummary, rows: fedRows },
  },
  verdict,
};
const full = { ...result, scoredPairs: Object.fromEntries(HORIZONS.map((h) => [h, runs[h].scored.map((r) => ({ pairId: r.pairId, league: r.league, date: r.date, kalshiMarket: r.kalshiMarket, polymarketSlug: r.polySlug, kalshiPrice: r.k, polymarketPrice: r.p, y: r.y, llK: r4(r.llK), llP: r4(r.llP), llA: r4(r.llA) }))])),
  placeboSeeds: Object.fromEntries(HORIZONS.map((h) => [h, runs[h].placeboSeeds])) };
mkdirSync(ATLAS, { recursive: true });
writeFileSync(ATLAS + "archive-same-question-full.json", JSON.stringify(full, null, 1));

const TYPE = `export type ArchiveSameQuestionHalf = {
  half: string; from: string | null; to: string | null; games: number; dates: number; enough: boolean;
  came: number | null; kalshiPrice: number | null; polymarketPrice: number | null;
  kalshiLogLoss: number | null; polymarketLogLoss: number | null; averageLogLoss: number | null;
  kalshiBrier: number | null; polymarketBrier: number | null; averageBrier: number | null;
  diff: number | null; diffSE: number | null; diffZ: number | null;
  kalshiMinusAverage: number | null; kalshiMinusAverageSE: number | null; polymarketMinusAverage: number | null; polymarketMinusAverageSE: number | null;
};
export type ArchiveSameQuestionPlacebo = { seeds: number; firstSeed: number; passingSeeds: number; share: number | null; voidAbove: number; void: boolean };
export type ArchiveSameQuestionHorizon = {
  horizon: string; outcomeSource: string; splitDate: string | null; pairsBothEligible: number; pairsScored: number;
  drops: { kalshiVoidOrMissing: number; polymarketVoidOrOpen: number; exchangesDisagree: number };
  all: ArchiveSameQuestionHalf; halves: ArchiveSameQuestionHalf[];
  enoughData: boolean; kalshiBetter: boolean; polymarketBetter: boolean; averageNoWorse: boolean;
  placebo: ArchiveSameQuestionPlacebo; verdict: string; averageVerdict: string;
};
export type ArchiveSameQuestionCount = { step: string; count: number };
export type ArchiveSameQuestionReason = { reason: string; count: number };
export type ArchiveSameQuestionLeadLag = { pairsUsed: number; pairsWithoutSeries: number; rows: { lag: number; n: number; correlation: number | null }[] };
export type ArchiveSameQuestion = {
  generatedAt: string; registerId: string; registered: string;
  snapshotHashes: { path: string; sha256: string; rows: number }[];
  entry2ResultsBeforeThisRun: { path: string; sha256: string | null }[];
  archiveRange: { kalshi: { from: string; to: string; what: string }; polymarket: { from: string; to: string; what: string } };
  matchedGameDates: { from: string; to: string };
  resultSource: string; integrityGateNote: string; priceClampCents: number[];
  rules: { betterBySE: number; minGamesPerHalf: number; minDatesPerHalf: number; averageNoWorseBySE: number };
  horizons: (ArchiveSameQuestionHorizon & { byLeague: ArchiveSameQuestionHalf[] })[];
  sensitivityKalshiResultOnly: ArchiveSameQuestionHorizon[];
  resultAgreement: { horizon: string; agree: number; disagree: number; oneOrBothVoid: number }[];
  mustAlsoReport: {
    matchCountsAndDrops: {
      matching: ArchiveSameQuestionCount[]; fedMatching: ArchiveSameQuestionCount[];
      byLeagueAndHorizon: {
        league: string; horizon: string; pairs: number; bothEligible: number;
        kalshiPriceDrops: ArchiveSameQuestionReason[]; polymarketPriceDrops: ArchiveSameQuestionReason[];
        kalshiVoidOrMissing: number; polymarketVoidOrOpen: number; exchangesDisagree: number; scored: number;
      }[];
    };
    priceGapAtG: {
      pairs: number; mean: number | null;
      quantiles: { p10: number | null; p25: number | null; p50: number | null; p75: number | null; p90: number | null; p95: number | null; p99: number | null; max: number | null };
      histogram: { fromPoints: number; toPoints: number | null; pairs: number }[];
      shareAt5OrMore: number | null;
    };
    leadLag: { note: string; pairs: number; lastPriceCarried: ArchiveSameQuestionLeadLag; bothBucketsTraded: ArchiveSameQuestionLeadLag };
    fed: {
      label: string;
      summary: { horizon: string; pairsBothEligible: number; pairsScored: number; meetings: number; kalshiLogLoss: number | null; polymarketLogLoss: number | null; averageLogLoss: number | null; diff: number | null; diffSE: number | null; label: string }[];
      rows: {
        meeting: string; move: string; horizon: string; kalshiMarket: string; polymarketSlug: string; kalshiPrice: number | null; polymarketPrice: number | null;
        kalshiResult: number | null; polymarketResult: number | null; cameTrue: number | null; kalshiLogLoss: number | null; polymarketLogLoss: number | null; averageLogLoss: number | null;
      }[];
    };
  };
  verdict: { headline: string; headlineHorizon: string; game: string; oneDay: string; average: string; averageOneDay: string; fed: string; void: boolean; siteWords: string };
};
`;
const ts = "// Generated by `node scripts/backtest-archive-same-question.mjs`. Do not edit by hand.\n" +
  `// Register entry ${REGISTER_ID}. Full tables: data/cache/atlas/archive-same-question-full.json.\n` +
  TYPE + `export const archiveSameQuestion: ArchiveSameQuestion = ${JSON.stringify(result, null, 1)};\n`;
writeFileSync(REPO + "src/lib/archive-same-question-results.ts", ts);
log(`\nwrote data/cache/atlas/archive-same-question-full.json (${(JSON.stringify(full).length / 1024).toFixed(0)} KB) and src/lib/archive-same-question-results.ts (${(ts.length / 1024).toFixed(0)} KB)`);
log(`done in ${((Date.now() - t0all) / 1000).toFixed(1)} s`);
