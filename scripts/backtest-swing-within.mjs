// Register id: 2026-12-02-xasset-swing-within (research/register.json), registered 2026-12-02
// before any result was computed. Design, faults fixed and build plan:
// research/cross-asset-2026-12-02.md, section HINTS.
//
//   node scripts/backtest-swing-within.mjs
//
// Question: on 23 foreign stock indexes never used for this question, does each index
// swing more in the month after its own month-end close BELOW its ten-month line than in
// the month after a close ABOVE it? "Swing" is half the log of the month's daily return
// variance (a typical daily move, on a log scale). For each index the gap is
// (average swing after below) minus (average swing after above); the gaps are averaged
// across indexes. The standard error treats each calendar month as one unit (foreign
// markets fall together) with Bartlett weights out to 12 and 24 months, taking the larger.
//
// PASS only if (a) both placebo gates pass, (b) t >= 2 in both halves (before / from
// 2009-07) on the 23 indexes, and (c) t >= 2 over the whole period on the strictly unseen
// arm. A failed placebo gate makes the run VOID. This is about the size of moves only,
// never their direction.
//
// Order of output, as registered: shape counts; placebo P1 (memoryless, seed 5101) and P2
// (circular shift); the real SE and smallest detectable gap; only then the real gaps.
// Reads only cached files (no network). Writes src/lib/swing-within-results.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as X from "./xasset-hints-lib.mjs";

const { DECIDING, DEVELOPED, EMERGING, ETF_SEEN, SPLIT_M, ETF_M, monthNum, monthStr, mean, sdOf, f, withinGap, observations, monthTable, seeded, nw } = X;
const REGISTER_ID = "2026-12-02-xasset-swing-within";
const register = JSON.parse(readFileSync(`${X.ROOT}research/register.json`, "utf8")).entries.find((e) => e.id === REGISTER_ID);
if (!register) throw new Error("The registered entry is missing from research/register.json. Stop.");
const at = (p) => new URL(p, import.meta.url).href;
const { PORTFOLIO_ASSETS } = await import(at("../src/lib/portfolio.ts"));

const LO = monthNum("1970-11-01");
const HI = monthNum("2026-11-01");
const PATHS = 200;
const SEED = 5101;
const t0 = Date.now();
const log = console.log;
log(`Register ${REGISTER_ID} (registered ${register.registered}). No network; cached files only.`);

// ================================================================ 1. inputs, hashes, shapes
const idxManifestSha = X.sha256Of(`${X.CACHE}xasset-idx-manifest.json`);
const records = DECIDING.map((s) => X.loadIndex(s));
const tables = records.map((r) => monthTable(r));
const inputs = records.map((r) => ({ file: r.hash.file, sha256: r.hash.sha256, checkedAgainst: r.hash.manifest }));
log(`\nAll 23 index files match their sha256 in xasset-idx-manifest.json (manifest itself sha256 ${idxManifestSha}).`);

const allObs = observations(tables, LO, HI);
const shapeRows = records.map((r, i) => {
  const o = allObs.filter((x) => x.i === i);
  const ms = r.manifestShape;
  return {
    index: DECIDING[i],
    firstSession: r.first,
    segments: r.segments.length,
    breakMonths: r.breakMonths.map(monthStr),
    staleMonths: [...r.staleMonths].sort((a, b) => a - b).map(monthStr),
    scorableMonths: o.length,
    firstScorable: o.length ? monthStr(Math.min(...o.map((x) => x.m))) : null,
    manifestScorableMonths: ms?.scorableMonths ?? null,
    muhuratDropped: r.dropped.muhurat,
  };
});
log("\nSHAPE (dates only, no outcome). Per index: segments, reset-break months, stale months, scorable months (manifest figure).");
for (const s of shapeRows) log(`  ${s.index.padEnd(10)} from ${s.firstSession}: ${s.segments} segment(s); breaks ${s.breakMonths.join(" ") || "none"}; stale ${s.staleMonths.length}; scorable ${s.scorableMonths} from ${s.firstScorable} (manifest ${s.manifestScorableMonths})${s.muhuratDropped.length ? `; Muhurat rows dropped: ${s.muhuratDropped.join(", ")}` : ""}`);
const manifestDiffs = shapeRows.filter((s) => s.scorableMonths !== s.manifestScorableMonths).map((s) => `${s.index}: ${s.scorableMonths} vs manifest ${s.manifestScorableMonths}`);
log(`  Differences from the manifest's scorable counts: ${manifestDiffs.length ? manifestDiffs.join("; ") : "none"}. BSESN Muhurat rows dropped: ${records[DECIDING.indexOf("BSESN")].dropped.muhurat.length}.`);

// The split: the month boundary that best balances series-months (the series-month median), recomputed from dates.
const sortedM = allObs.map((o) => o.m).sort((a, b) => a - b);
const medianMonth = sortedM[Math.floor(sortedM.length / 2)];
let bestSplit = null;
let bestGap = Infinity;
for (let s = LO; s <= HI + 1; s++) {
  const before = sortedM.filter((m) => m < s).length;
  const g = Math.abs(before - (sortedM.length - before));
  if (g < bestGap) {
    bestGap = g;
    bestSplit = s;
  }
}
log(`  ${sortedM.length} series-months in all; the median series-month is ${monthStr(medianMonth)}; the balancing month boundary is ${monthStr(bestSplit)}.`);
if (bestSplit !== SPLIT_M) throw new Error(`The split recomputed from dates is ${monthStr(bestSplit)}, not 2009-07. Stop.`);

const HALVES = [
  { id: "H1", label: "first half", m0: LO, m1: SPLIT_M - 1 },
  { id: "H2", label: "second half", m0: SPLIT_M, m1: HI },
];
const inHalf = (h) => (o) => o.m >= h.m0 && o.m <= h.m1;
const unseenFilter = (o) => !(ETF_SEEN.includes(DECIDING[o.i]) && o.m >= ETF_M);
for (const h of HALVES) {
  const o = allObs.filter(inHalf(h));
  log(`  ${h.id} ${monthStr(h.m0)}..${monthStr(h.m1)}: ${o.length} series-months in ${new Set(o.map((x) => x.m)).size} calendar months (range ${h.m1 - h.m0 + 1}); strictly unseen arm ${o.filter(unseenFilter).length}; pre-ETF (before 1996-04) ${o.filter((x) => x.m < ETF_M).length}.`);
}
const countsBy = (yr) => new Set(allObs.filter((o) => monthStr(o.m) === yr).map((o) => o.i)).size;
log(`  Indexes with a scorable month in 1975-06: ${countsBy("1975-06")}, 1990-06: ${countsBy("1990-06")}, 2000-06: ${countsBy("2000-06")}, 2010-06: ${countsBy("2010-06")}.`);

// ---- reported arms and the seen arm: build and print shapes
const fx = X.loadFx();
const oil = X.loadOil();
const gold = X.loadGold();
const fxTables = fx.records.map((r) => monthTable(r));
const oilTables = oil.records.map((r) => monthTable(r));
const goldTables = gold.records.map((r) => monthTable(r));

// Seen arm: the 49 French industries and 21 funds exactly as backtest-below-line-swing.mjs builds them.
const NINE = PORTFOLIO_ASSETS.map(([s]) => s);
const TWELVE = "QQQ DIA MDY EWJ EWG EWU EWC EWA LQD HYG SLV USO".split(" ");
const seenHashes = [];
function seenIndustries() {
  const file = "below-line-swing-49_Industry_Portfolios_daily.csv";
  seenHashes.push(X.checkedHash(file, false));
  const lines = readFileSync(`${X.CACHE}${file}`, "latin1").split(/\r?\n/);
  const title = lines.findIndex((line) => /Average Value Weighted Returns/i.test(line));
  let head = title + 1;
  while (!lines[head].trim().startsWith(",")) head++;
  const names = lines[head].split(",").slice(1).map((c) => c.trim());
  const days = [];
  const rets = names.map(() => []);
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0])) break;
    days.push(`${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6)}`);
    names.forEach((_, k) => {
      const v = Number(cells[k + 1]);
      rets[k].push(!Number.isFinite(v) || v <= -99 ? NaN : v / 100);
    });
  }
  return names.map((name, k) => {
    const bad = new Set();
    rets[k].forEach((x, t) => Number.isNaN(x) && bad.add(days[t].slice(0, 7)));
    const firstClean = [...new Set(days.map((d) => d.slice(0, 7)))].find((m) => !bad.has(m));
    const rows = [];
    let level = 1;
    rets[k].forEach((x, t) => {
      if (days[t].slice(0, 7) < firstClean || Number.isNaN(x) || days[t] > X.LAST_DAY) return;
      if (!rows.length) {
        rows.push({ date: days[t], close: 1 }); // first clean day: its return starts the level
        return;
      }
      level *= 1 + x;
      rows.push({ date: days[t], close: level });
    });
    return X.buildRecord(`IND ${name}`, rows);
  });
}
function seenFunds() {
  return [...NINE, ...TWELVE].map((s) => {
    const file = `below-line-swing-yahoo-${s}.json`;
    seenHashes.push(X.checkedHash(file, false));
    const rows = JSON.parse(readFileSync(`${X.CACHE}${file}`, "utf8")).filter(([d, c]) => d <= X.LAST_DAY && c > 0).map(([date, close]) => ({ date, close }));
    return X.buildRecord(`FUND ${s}`, rows);
  });
}
const indRecs = seenIndustries();
const fundRecs = seenFunds();
const indTables = indRecs.map((r) => monthTable(r));
const fundTables = fundRecs.map((r) => monthTable(r));
const armShape = (label, recs, tbs) => {
  const o = observations(tbs, 0, HI);
  return { arm: label, series: recs.length, seriesMonths: o.length, H1: o.filter((x) => x.m < SPLIT_M).length, H2: o.filter((x) => x.m >= SPLIT_M).length, from: o.length ? monthStr(Math.min(...o.map((x) => x.m))) : null, breaks: recs.reduce((a, r) => a + r.breakMonths.length, 0), stale: recs.reduce((a, r) => a + r.staleMonths.size, 0) };
};
const armShapes = [armShape("FX (partly seen)", fx.records, fxTables), armShape("OIL (partly seen)", oil.records, oilTables), armShape("GOLD (partly seen)", gold.records, goldTables), armShape("SEEN 49 US industries", indRecs, indTables), armShape("SEEN 21 funds", fundRecs, fundTables)];
log("\nSHAPE of the reported arms (series-months with a state the month before and a swing):");
for (const a of armShapes) log(`  ${a.arm.padEnd(24)} ${a.series} series, ${a.seriesMonths} series-months from ${a.from} (H1 ${a.H1}, H2 ${a.H2}); ${a.breaks} break months, ${a.stale} stale months.`);

// ================================================================ 2. placebo P1 (memoryless) and the old measure's tilt
/** The old cross-sectional measure of 2026-12-01-below-line-swing: per calendar month, below average minus above average; NW lag 1. */
function oldMeasure(obs) {
  const by = new Map();
  for (const o of obs) {
    let a = by.get(o.m);
    if (!a) by.set(o.m, (a = [0, 0, 0, 0]));
    a[2 * o.below] += o.x;
    a[2 * o.below + 1]++;
  }
  const gaps = [...by.entries()].sort((a, b) => a[0] - b[0]).filter(([, a]) => a[1] > 0 && a[3] > 0).map(([, a]) => a[2] / a[3] - a[0] / a[1]);
  return nw(gaps, 1);
}

// Flatten each index's returns with a day lookup.
const D0 = Math.min(...records.map((r) => X.dayNum(r.segments[0].dates[0])));
const D1 = Math.max(...records.map((r) => X.dayNum(r.segments.at(-1).dates.at(-1))));
const flat = records.map((r) => {
  const ret = [];
  const where = [];
  const day = [];
  r.segments.forEach((seg, si) => {
    for (let t = 1; t < seg.dates.length; t++) {
      ret.push(seg.closes[t] / seg.closes[t - 1] - 1);
      where.push([si, t]);
      day.push(X.dayNum(seg.dates[t]));
    }
  });
  const lookup = new Int32Array(D1 - D0 + 1).fill(-1);
  day.forEach((d, p) => (lookup[d - D0] = p));
  return { ret: Float64Array.from(ret), where, day, lookup };
});
const splitDay = X.dayNum(`${monthStr(SPLIT_M)}-01`);
const halfOfDay = (d) => (d < splitDay ? 0 : 1);
const unionDays = [0, 1].map((h) => [...new Set(flat.flatMap((fl) => fl.day.filter((d) => halfOfDay(d) === h)))].sort((a, b) => a - b));
const ownDays = flat.map((fl) => [0, 1].map((h) => fl.day.map((d, p) => (halfOfDay(d) === h ? p : -1)).filter((p) => p >= 0)));

function p1Path(h, random) {
  const union = unionDays[h];
  const next = flat.map((fl) => Float64Array.from(fl.ret));
  for (const d of union) {
    const u = union[Math.floor(random() * union.length)];
    for (let i = 0; i < flat.length; i++) {
      const pos = flat[i].lookup[d - D0];
      if (pos < 0) continue;
      const pu = flat[i].lookup[u - D0];
      if (pu >= 0) next[i][pos] = flat[i].ret[pu];
      else {
        const own = ownDays[i][h];
        next[i][pos] = flat[i].ret[own[Math.floor(random() * own.length)]];
      }
    }
  }
  return records.map((r, i) => {
    const rets = r.segments.map((seg) => new Float64Array(seg.dates.length));
    flat[i].where.forEach(([si, t], p) => (rets[si][t] = next[i][p]));
    return monthTable(r, rets);
  });
}

log(`\nPLACEBO P1 (memoryless, ${PATHS} paths per half, mulberry32 seed ${SEED}, one stream). Gate: |mean of Dbar| <= 0.2 x its SD across paths.`);
const random = seeded(SEED);
const p1 = HALVES.map((h, hi) => {
  const dbars = [];
  const ts = [];
  const olds = [];
  const oldTs = [];
  for (let p = 0; p < PATHS; p++) {
    const tb = p1Path(hi, random);
    const o = observations(tb, h.m0, h.m1);
    const g = withinGap(o, h.m0, h.m1);
    dbars.push(g.Dbar);
    ts.push(g.t);
    const om = oldMeasure(o);
    olds.push(om.mean);
    oldTs.push(om.t);
  }
  const m = mean(dbars);
  const sd = sdOf(dbars);
  const res = {
    half: h.id,
    paths: PATHS,
    meanDbar: m,
    sdDbar: sd,
    gateRatio: sd > 0 ? Math.abs(m) / sd : null,
    gatePass: Math.abs(m) <= 0.2 * sd,
    shareTOver2: ts.filter((t) => t != null && t >= 2).length / PATHS,
    shareTUnderMinus2: ts.filter((t) => t != null && t <= -2).length / PATHS,
    oldMeasureMeanGap: mean(olds),
    oldMeasureSd: sdOf(olds),
    oldMeasureShareTOver2: oldTs.filter((t) => t != null && t >= 2).length / PATHS,
  };
  log(`  ${h.id}: mean Dbar over paths ${f(res.meanDbar, 4)} log, SD ${f(res.sdDbar, 4)}, |mean|/SD ${f(res.gateRatio, 3)} -> gate ${res.gatePass ? "PASSES" : "FAILS"}; paths with t >= 2: ${(100 * res.shareTOver2).toFixed(1)}%, t <= -2: ${(100 * res.shareTUnderMinus2).toFixed(1)}%.`);
  log(`      old cross-sectional measure on the same paths (its built-in tilt): mean ${f(res.oldMeasureMeanGap, 4)} log, SD ${f(res.oldMeasureSd, 4)}, paths with t >= 2: ${(100 * res.oldMeasureShareTOver2).toFixed(1)}%.`);
  return res;
});
log(`  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);

// ================================================================ 3. placebo P2 (circular shift of states)
function shifted(obs, tbs, m0, m1, s) {
  const M = m1 - m0 + 1;
  const out = [];
  for (const o of obs) {
    const mp = m0 + ((((o.m - 1 - m0 + s) % M) + M) % M);
    const st = tbs[o.i].state.get(mp);
    if (st === undefined) continue;
    out.push({ ...o, below: st });
  }
  return out;
}
function p2Run(obs, tbs, h, fn) {
  const M = h.m1 - h.m0 + 1;
  const ts = [];
  const ses = [];
  for (let s = 24; s <= M - 24; s++) {
    const r = fn(shifted(obs, tbs, h.m0, h.m1, s), h.m0, h.m1);
    ts.push(r.t);
    ses.push(r.se);
  }
  const valid = ts.filter((t) => t != null);
  return { offsets: ts.length, shareTOver2: valid.filter((t) => t >= 2).length / ts.length, shareTUnderMinus2: valid.filter((t) => t <= -2).length / ts.length, meanT: mean(valid), sdT: sdOf(valid), meanSe: mean(ses.filter((x) => x != null)) };
}
log("\nPLACEBO P2 (circular shift: each index's state sequence moved by a common offset of 24..M-24 months within the half, real swings kept). Gate: share with t >= 2 at most 0.08, and with t <= -2 at most 0.08.");
const p2 = HALVES.map((h) => {
  const obs = allObs.filter(inHalf(h));
  const r = p2Run(obs, tables, h, (o, a, b) => withinGap(o, a, b));
  const res = { half: h.id, ...r, gatePass: r.shareTOver2 <= 0.08 && r.shareTUnderMinus2 <= 0.08 };
  log(`  ${h.id}: ${r.offsets} offsets; t >= 2 in ${(100 * r.shareTOver2).toFixed(1)}%, t <= -2 in ${(100 * r.shareTUnderMinus2).toFixed(1)}%; mean t ${f(r.meanT, 2)}, SD ${f(r.sdT, 2)}; mean placebo SE ${f(r.meanSe, 4)} -> gate ${res.gatePass ? "PASSES" : "FAILS"}.`);
  return res;
});
const gatesPass = p1.every((x) => x.gatePass) && p2.every((x) => x.gatePass);

// ================================================================ 4. real SE and smallest detectable gap, before any gap
const real = HALVES.map((h) => withinGap(allObs.filter(inHalf(h)), h.m0, h.m1, DECIDING));
log("\nREAL SE (the SE alone does not reveal the gap's sign) and the smallest detectable gap = 2 x SE:");
real.forEach((r, k) => log(`  ${HALVES[k].id}: ${r.K} indexes enter; SE ${f(r.se, 4)} log (V12 ${f(r.se12, 4)}, V24 ${f(r.se24, 4)}); smallest detectable gap ${f(2 * r.se, 3)} log (about ${f(Math.exp(2 * r.se), 2)} times); placebo P2 mean SE ${f(p2[k].meanSe, 4)}.`));

const target = fileURLToPath(new URL("../src/lib/swing-within-results.ts", import.meta.url));
const NULLABLE = new Set(["Dbar", "se", "t", "se12", "se24", "t12", "t24", "D", "ratio", "mean", "meanGap", "gateRatio", "beta", "betaPrev", "tAllUnseen", "firstScorable", "manifestScorableMonths", "from", "to", "X", "meanT", "sdT", "meanSe", "oldMeasureMeanGap", "oldMeasureSd", "count", "smallestDetectable", "tH1", "tH2"]);
function writeResults(out) {
  const type = X.tsType(out, NULLABLE);
  const text = `// Generated by \`node scripts/backtest-swing-within.mjs\`. Do not edit by hand.\n/** Results of register entry ${REGISTER_ID}. Swing = 0.5 x ln(variance of the month's daily returns); gaps are in log units; t uses the larger of the 12- and 24-month Bartlett calendar-month SEs. */\nexport type SwingWithin = ${type};\n\nexport const swingWithin: SwingWithin = ${JSON.stringify(out, null, 1)};\n`;
  writeFileSync(target, text);
  return text.length;
}
const STATEMENTS = [
      "The 1970s of the first half rest on one index (N225 alone until 1980-05); 7 indexes in 1990, 21 in 2000, 23 from 2010.",
      "The 1987, 1998, 2000-02, 2008, 2020 and 2022 world sell-offs are shared across markets, so count episodes, not months.",
      "EFA (2001+) and EEM (2003+) held these markets inside aggregates whose swing results were read, so after 2003 the sample is fresh in series, not in time.",
      "A pass does not show that 'out' adds anything beyond recent swing; only the conditional regression speaks to that, and it is reported only.",
      "This is a statement about swing (the size of moves), never about direction or protection. On a pass the sentence is for stock funds only; no FX, oil, gold, developed or emerging sentence comes from the reported arms.",
    ];
const DEVIATIONS = [
    "The split is the month boundary that best balances series-months (4,802 / 4,793), recomputed from dates; the plain median series-month is 2009-06, and the boundary that balances the halves is 2009-07 as registered.",
    "P1 redraws only returns dated inside the half being tested; a half's first months take their state from real month ends just before the half.",
    "In P2 the wrapped calendar range is every month from the half's first to last month (464 and 209), including months with no observation.",
    "The seen arm uses the same 2009-07 calendar split and the full history of each series (industries from 1926); fund rows are cut at 2026-11-30.",
    `GOLD arm: GC=F under the gmtoffset date rule has ${gold.duplicateDates.length} duplicate date(s) (${gold.duplicateDates.join(", ")}); the later row is kept instead of stopping, because the stop rule is written for the 23 indexes and gold is reported only.`,
    "A month holding a session more than 15 days after the previous valid close is cut whole; the record restarts with the next month (this reproduces the manifest's break months exactly).",
  ];
const base = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: register.registered,
  claim: register.claim,
  passRule: register.passRule,
  inputs: { indexManifest: { file: "xasset-idx-manifest.json", sha256: idxManifestSha }, indexes: inputs, fx: fx.hash, oil: oil.hashes, gold: gold.hash, seen: seenHashes },
  shape: { perIndex: shapeRows, manifestDifferences: manifestDiffs, seriesMonths: sortedM.length, medianSeriesMonth: monthStr(medianMonth), split: monthStr(bestSplit), arms: armShapes },
  placebo: { p1, p2, gatesPass },
};
if (!gatesPass) {
  // VOID: the entry says "register again before any real gap is read", so no gap (D, Dbar, t, regression, arm) is computed.
  // Only counts of states (no swing values) are reported, with the smallest detectable gaps from the real SE.
  const failed = [...p1.filter((x) => !x.gatePass).map((x) => `P1 ${x.half}`), ...p2.filter((x) => !x.gatePass).map((x) => `P2 ${x.half}`)];
  const stateCounts = HALVES.map((h) => {
    const obs = allObs.filter(inHalf(h));
    const below = obs.filter((o) => o.below);
    const countBelow = new Map();
    for (const o of below) countBelow.set(o.m, (countBelow.get(o.m) ?? 0) + 1);
    let episodes = 0;
    let inRun = false;
    for (let m = h.m0; m <= h.m1; m++) {
      const hit = (countBelow.get(m) ?? 0) >= 8;
      if (hit && !inRun) episodes++;
      inRun = hit;
    }
    const unseenObs = obs.filter(unseenFilter);
    return {
      half: h.id,
      from: monthStr(h.m0),
      to: monthStr(h.m1),
      seriesMonths: obs.length,
      belowSeriesMonths: below.length,
      aboveSeriesMonths: obs.length - below.length,
      calendarMonthsWithBelow: countBelow.size,
      selloffEpisodes: episodes,
      unseenSeriesMonths: unseenObs.length,
      preEtfSeriesMonths: obs.filter((o) => o.m < ETF_M).length,
      perIndex: DECIDING.map((name, i) => ({ index: name, below: below.filter((o) => o.i === i).length, above: obs.filter((o) => o.i === i && !o.below).length })),
    };
  });
  for (const s of stateCounts) log(`  ${s.half}: below series-months ${s.belowSeriesMonths} of ${s.seriesMonths}; calendar months with at least one index below ${s.calendarMonthsWithBelow}; sell-off episodes (runs of months with 8+ indexes below) ${s.selloffEpisodes}.`);
  const notComputed = "Not computed: the run is VOID, and the entry forbids reading any real gap before the measure is fixed and registered again.";
  const out = {
    ...base,
    verdict: "VOID",
    pass: false,
    voidReason: `Placebo gate(s) failed: ${failed.join(", ")}. The measure or its SE is faulty, so nothing is decided and no real gap was read.`,
    checks: { gatesPass, tH1: null, tH2: null, tAllUnseen: null },
    smallestDetectable: real.map((r, k) => ({ half: HALVES[k].id, K: r.K, se: r.se, se12: r.se12, se24: r.se24, twoSe: 2 * r.se, twoSeRatio: Math.exp(2 * r.se) })),
    stateCounts,
    siteSentence: null,
    killText: register.kill,
    mustAlsoReport: {
      perIndexGaps: notComputed,
      unseenArm: notComputed,
      preEtfArm: notComputed,
      developedVsEmerging: notComputed,
      oldCrossSectional: `${notComputed} Its P1 tilt on memoryless paths is in placebo.p1 (oldMeasureMeanGap).`,
      conditional: notComputed,
      arms: `${notComputed} FX, OIL and GOLD are labelled PARTLY SEEN (FX majors 2016+, oil from 2006-04, gold from 2004-11); their shapes are in shape.arms.`,
      seen: `${notComputed} Shapes of the seen 49 industries and 21 funds are in shape.arms.`,
      statements: STATEMENTS,
    },
    deviations: DEVIATIONS,
  };
  const n = writeResults(out);
  log(`\nVERDICT: VOID (placebo gate failed: ${failed.join(", ")}). No real gap was read; nothing is decided. Wrote ${target} (${n} bytes).`);
  process.exit(0);
}

// ================================================================ 5. the real gaps
log("\nREAL GAPS (below minus above, log swing; ratio = exp of the gap).");
const fmtGap = (g) => `Dbar ${f(g.Dbar, 4)} (about ${f(g.Dbar == null ? null : Math.exp(g.Dbar), 3)} times), SE ${f(g.se, 4)}, t ${f(g.t, 2)} [V12 t ${f(g.t12, 2)}, V24 t ${f(g.t24, 2)}], ${g.K} indexes`;
const strip = (g) => ({ K: g.K, Dbar: g.Dbar, ratio: g.Dbar == null ? null : Math.exp(g.Dbar), se: g.se, t: g.t, se12: g.se12, se24: g.se24, t12: g.t12, t24: g.t24, calendarMonths: g.months });
const halvesOut = real.map((r, k) => {
  const h = HALVES[k];
  const obs = allObs.filter(inHalf(h));
  const below = obs.filter((o) => o.below);
  const belowMonths = new Set(below.map((o) => o.m));
  const countBelow = new Map();
  for (const o of below) countBelow.set(o.m, (countBelow.get(o.m) ?? 0) + 1);
  let episodes = 0;
  let inRun = false;
  for (let m = h.m0; m <= h.m1; m++) {
    const hit = (countBelow.get(m) ?? 0) >= 8;
    if (hit && !inRun) episodes++;
    inRun = hit;
  }
  log(`  ${h.id} ${monthStr(h.m0)}..${monthStr(h.m1)}: ${fmtGap(r)}.`);
  log(`      below series-months ${below.length} of ${obs.length}; distinct calendar months with at least one index below ${belowMonths.size}; sell-off episodes (runs of months with 8+ indexes below) ${episodes}.`);
  return { half: h.id, from: monthStr(h.m0), to: monthStr(h.m1), ...strip(r), smallestDetectable: 2 * r.se, seriesMonths: obs.length, belowSeriesMonths: below.length, aboveSeriesMonths: obs.length - below.length, calendarMonthsWithBelow: belowMonths.size, selloffEpisodes: episodes, perIndex: r.perIndex };
});
for (const h of halvesOut) for (const p of h.perIndex) log(`      ${h.half} ${p.index.padEnd(10)} D ${f(p.D, 3)}  below ${p.below}, above ${p.above}${p.enters ? "" : " (does not enter: fewer than 12 in a state)"}`);

const whole = withinGap(allObs, LO, HI, DECIDING);
const Xratio = Math.exp(whole.Dbar);
log(`  WHOLE 1970-11..2026-11: ${fmtGap(whole)}. Tracker ratio X = exp(Dbar_all) = ${Xratio.toFixed(1)}.`);

const unseenObs = allObs.filter(unseenFilter);
const unseen = {
  halves: HALVES.map((h) => ({ half: h.id, ...strip(withinGap(unseenObs.filter(inHalf(h)), h.m0, h.m1, DECIDING)) })),
  whole: strip(withinGap(unseenObs, LO, HI, DECIDING)),
};
log(`  STRICTLY UNSEEN arm (N225, FTSE, GDAXI, GSPTSE, AORD dropped from 1996-04): H1 t ${f(unseen.halves[0].t, 2)}, H2 t ${f(unseen.halves[1].t, 2)}; whole Dbar ${f(unseen.whole.Dbar, 4)}, SE ${f(unseen.whole.se, 4)}, t_all_unseen ${f(unseen.whole.t, 2)}.`);
const preEtf = strip(withinGap(allObs.filter((o) => o.m < ETF_M), LO, ETF_M - 1, DECIDING));
log(`  PRE-ETF arm (months before 1996-04, fresh in series and time; reported): ${fmtGap(preEtf)}.`);

const subset = (names) => {
  const keep = (o) => names.includes(DECIDING[o.i]);
  return { halves: HALVES.map((h) => ({ half: h.id, ...strip(withinGap(allObs.filter(keep).filter(inHalf(h)), h.m0, h.m1, DECIDING)) })), whole: strip(withinGap(allObs.filter(keep), LO, HI, DECIDING)) };
};
const developed = subset(DEVELOPED);
const emerging = subset(EMERGING);
log(`  Developed (reported): H1 ${f(developed.halves[0].Dbar, 3)} t ${f(developed.halves[0].t, 2)}; H2 ${f(developed.halves[1].Dbar, 3)} t ${f(developed.halves[1].t, 2)}; whole t ${f(developed.whole.t, 2)}.`);
log(`  Emerging  (reported): H1 ${f(emerging.halves[0].Dbar, 3)} t ${f(emerging.halves[0].t, 2)}; H2 ${f(emerging.halves[1].Dbar, 3)} t ${f(emerging.halves[1].t, 2)}; whole t ${f(emerging.whole.t, 2)}.`);

const oldReal = HALVES.map((h, k) => {
  const om = oldMeasure(allObs.filter(inHalf(h)));
  log(`  Old cross-sectional measure on the 23 (reported): ${h.id} gap ${f(om.mean, 4)}, t ${f(om.t, 2)} (NW lag 1, ${om.count} months); its P1 tilt ${f(p1[k].oldMeasureMeanGap, 4)}.`);
  return { half: h.id, meanGap: om.mean, se: om.se, t: om.t, months: om.count, p1Tilt: p1[k].oldMeasureMeanGap };
});

// ---- conditional regression: x_im on x_(i,m-1) and BELOW, index fixed effects, calendar-month SE; with its own P2 check.
function condReg(obs, m0, m1) {
  const by = new Map();
  for (const o of obs) {
    let g = by.get(o.i);
    if (!g) by.set(o.i, (g = []));
    g.push(o);
  }
  const rows = [];
  for (const g of by.values()) {
    const my = mean(g.map((o) => o.x));
    const ma = mean(g.map((o) => o.xPrev));
    const mb = mean(g.map((o) => o.below));
    for (const o of g) rows.push({ m: o.m, y: o.x - my, a: o.xPrev - ma, b: o.below - mb });
  }
  let saa = 0, sab = 0, sbb = 0, say = 0, sby = 0;
  for (const r of rows) {
    saa += r.a * r.a;
    sab += r.a * r.b;
    sbb += r.b * r.b;
    say += r.a * r.y;
    sby += r.b * r.y;
  }
  const det = saa * sbb - sab * sab;
  if (!(det > 0)) return { beta: null, betaPrev: null, se: null, t: null, n: rows.length };
  const i00 = sbb / det, i01 = -sab / det, i11 = saa / det;
  const betaPrev = i00 * say + i01 * sby;
  const beta = i01 * say + i11 * sby;
  const c = new Float64Array(m1 - m0 + 1);
  for (const r of rows) {
    const e = r.y - betaPrev * r.a - beta * r.b;
    c[r.m - m0] += (i01 * r.a + i11 * r.b) * e;
  }
  const se12 = Math.sqrt(X.hacV(c, 12));
  const se24 = Math.sqrt(X.hacV(c, 24));
  const se = Math.max(se12, se24);
  return { beta, betaPrev, se, t: se > 0 ? beta / se : null, se12, se24, n: rows.length };
}
const condObs = allObs.filter((o) => tables[o.i].x.has(o.m - 1)).map((o) => ({ ...o, xPrev: tables[o.i].x.get(o.m - 1) }));
const conditional = HALVES.map((h) => {
  const obs = condObs.filter(inHalf(h));
  const r = condReg(obs, h.m0, h.m1);
  const pl = p2Run(obs, tables, h, condReg);
  const ok = pl.shareTOver2 <= 0.08 && pl.shareTUnderMinus2 <= 0.08;
  log(`  Conditional (reported): ${h.id} BELOW coefficient ${f(r.beta, 4)} log, SE ${f(r.se, 4)}, t ${f(r.t, 2)}; last month's swing coefficient ${f(r.betaPrev, 3)}; ${r.n} obs. Its P2 check: t >= 2 in ${(100 * pl.shareTOver2).toFixed(1)}%, t <= -2 in ${(100 * pl.shareTUnderMinus2).toFixed(1)}% -> ${ok ? "passes" : "fails"}.`);
  return { half: h.id, beta: r.beta, betaPrev: r.betaPrev, se: r.se, se12: r.se12, se24: r.se24, t: r.t, observations: r.n, p2: { ...pl, pass: ok } };
});
const addsToRecent = conditional.every((c) => c.t != null && c.t >= 2 && c.p2.pass);

// ---- reported arms
function armReport(label, recs, tbs, seenNote) {
  const obs = observations(tbs, LO, HI);
  const names = recs.map((r) => r.id);
  const res = { arm: label, label: seenNote, halves: HALVES.map((h) => ({ half: h.id, ...strip(withinGap(obs.filter(inHalf(h)), h.m0, h.m1, names)) })), whole: strip(withinGap(obs, LO, HI, names)), perSeries: withinGap(obs, LO, HI, names).perIndex };
  log(`  ${label}: H1 ${f(res.halves[0].Dbar, 3)} t ${f(res.halves[0].t, 2)} (${res.halves[0].K}); H2 ${f(res.halves[1].Dbar, 3)} t ${f(res.halves[1].t, 2)} (${res.halves[1].K}); whole ${f(res.whole.Dbar, 3)} t ${f(res.whole.t, 2)}. ${seenNote}`);
  return res;
}
log("\nREPORTED ARMS (not deciding):");
const arms = [
  armReport("FX", fx.records, fxTables, "PARTLY SEEN: the seven majors 2016+ were read for range calibration (compare-vol.mjs, backtest-entry.mjs). Stated prediction: mixed sign (yen and franc strengthen in stress)."),
  armReport("OIL", oil.records, oilTables, "PARTLY SEEN: USO (2006-04+) read for both hints; CL=F 2016+ for range calibration. Stated prediction: > 0."),
  armReport("GOLD", gold.records, goldTables, "PARTLY SEEN: GLD (2004-11+) read for both hints; GC=F is front month, not roll-adjusted. Stated prediction: possibly < 0 (Baur 2012)."),
];
// Seen arm: whole history, halves split at 2009-07 (the same calendar split).
function seenReport(label, recs, tbs) {
  const obs = observations(tbs, 0, HI);
  const first = Math.min(...obs.map((o) => o.m));
  const names = recs.map((r) => r.id);
  const hs = [
    { id: "H1", m0: first, m1: SPLIT_M - 1 },
    { id: "H2", m0: SPLIT_M, m1: HI },
  ];
  const res = { arm: label, label: "SEEN (already read for this question in 2026-12-01-below-line-swing)", from: monthStr(first), halves: hs.map((h) => ({ half: h.id, ...strip(withinGap(obs.filter(inHalf(h)), h.m0, h.m1, names)) })), whole: strip(withinGap(obs, first, HI, names)) };
  log(`  ${label} (SEEN, from ${res.from}): H1 ${f(res.halves[0].Dbar, 3)} t ${f(res.halves[0].t, 2)}; H2 ${f(res.halves[1].Dbar, 3)} t ${f(res.halves[1].t, 2)}; whole ${f(res.whole.Dbar, 3)} t ${f(res.whole.t, 2)}.`);
  return res;
}
const seen = [seenReport("49 US industries", indRecs, indTables), seenReport("21 funds", fundRecs, fundTables)];

// ================================================================ 6. verdict
const tH1 = halvesOut[0].t;
const tH2 = halvesOut[1].t;
const tAllUnseen = unseen.whole.t;
const pass = gatesPass && tH1 != null && tH1 >= 2 && tH2 != null && tH2 >= 2 && tAllUnseen != null && tAllUnseen >= 2;
const verdict = pass ? "PASS" : "no clear swing difference on foreign markets";
const siteSentence = pass
  ? `After past outs on 23 foreign stock markets (mostly 1990-2026), the next month's typical daily move was about ${Xratio.toFixed(1)} times that after ins. Out means bigger moves are likely, not that a fall is likely. Register ${REGISTER_ID}.${addsToRecent ? " This adds to what recent swings already show." : ""}`
  : "After past outs, the next month's swing was not shown to differ on fresh markets.";
log(`\nChecks: placebo gates ${gatesPass}; t_H1 ${f(tH1, 2)} >= 2: ${tH1 >= 2}; t_H2 ${f(tH2, 2)} >= 2: ${tH2 >= 2}; t_all_unseen ${f(tAllUnseen, 2)} >= 2: ${tAllUnseen >= 2}. 'Adds to recent swing' allowed: ${addsToRecent}.`);
log(`VERDICT: ${verdict}`);
log(`Site sentence: ${siteSentence}`);

const out = {
  ...base,
  verdict,
  pass,
  checks: { gatesPass, tH1, tH2, tAllUnseen },
  smallestDetectable: halvesOut.map((h) => ({ half: h.half, se: h.se, twoSe: 2 * h.se })),
  halves: halvesOut,
  whole: { ...strip(whole), X: Number(Xratio.toFixed(1)), perIndex: whole.perIndex },
  siteSentence,
  addsToRecentSwing: addsToRecent,
  mustAlsoReport: {
    unseenArm: unseen,
    preEtfArm: preEtf,
    developed,
    emerging,
    oldCrossSectional: oldReal,
    conditional,
    arms,
    seen,
    statements: STATEMENTS,
  },
  deviations: DEVIATIONS,
};
const bytes = writeResults(out);
log(`Wrote ${target} (${bytes} bytes). ${((Date.now() - t0) / 1000).toFixed(0)}s.`);
