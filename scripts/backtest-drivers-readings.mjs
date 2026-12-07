// Each price-based Drivers reading on its own, registered 2026-12-07 in research/register.json as
// 2026-12-07-drivers-readings-history (committed in 739b71a before this script existed). Writes
// src/lib/drivers-readings-results.ts. Reads only caches (no host).
//
//   node --max-old-space-size=8192 --experimental-strip-types scripts/backtest-drivers-readings.mjs
//
// The rules, universe, statistic and pass rule are the entry's, word for word; nothing here was chosen after an outcome.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import * as D from "../src/lib/drivers.ts";
import { LINES } from "../src/lib/drivers-live.ts";
import { cheapUniverse } from "../src/lib/cheap-universe-data.ts";

const ID = "2026-12-07-drivers-readings-history";
const CUTOFF = "2026-12-01";
const FIRST_SAMPLE = "2022-03-01";
const STEP = 5;
const HS = [5, 20];
const COST = 0.005;
const MIN_FLAGGED = 5;
const MIN_DATES = 60;
const T_BAR = 3.0;
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const SPLITS = `${CACHE}exploder-splits/`;
const OUT = at("../src/lib/drivers-readings-results.ts");
const norm = (s) => String(s).trim().toUpperCase().replace(/[./ ]/g, "-");
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
const entry = reg.find((x) => x.id === ID);
if (!entry) throw new Error("the register entry is missing");
const entrySha256 = createHash("sha256").update(JSON.stringify(entry)).digest("hex");

// Thresholds must still be the ones the entry quotes.
if (LINES.nearHigh !== -0.05 || LINES.farFromHigh !== -0.5 || LINES.illiquid !== 1e6 || LINES.sectorLead !== 0.01 || LINES.reverseSplitDays !== 365) throw new Error("LINES changed since registration");

const readBars = (file) => {
  try {
    return parseYahooBars(JSON.parse(readFileSync(file, "utf8")), "equity", CUTOFF);
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------- loading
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
log(`sector funds ${[...funds.keys()].join(" ")}`);
const sectorOf = new Map(cheapUniverse.markets.map((m) => [norm(m.s), m.sec]));

// Reverse splits by symbol: dates (YYYY-MM-DD) with numerator < denominator.
const rsplits = new Map();
let splitFiles = 0;
if (existsSync(SPLITS)) for (const f of readdirSync(SPLITS)) {
  const m = f.match(/^yahoo-(.+)\.json$/);
  if (!m) continue;
  try {
    const r = JSON.parse(readFileSync(SPLITS + f, "utf8")).chart.result[0];
    splitFiles++;
    const days = Object.values(r.events?.splits ?? {})
      .filter((v) => v.numerator < v.denominator)
      .map((v) => new Date(v.date * 1000).toISOString().slice(0, 10));
    rsplits.set(norm(m[1]), days);
  } catch {
    /* unreadable file: symbol left out of R7 */
  }
}
log(`split files ${splitFiles}, symbols with a reverse split ${[...rsplits.values()].filter((d) => d.length).length}`);

const ret5 = (c, i) => (i >= 5 && c[i - 5] > 0 ? c[i] / c[i - 5] - 1 : null);
const DAY = 86400000;

const RULES = [
  { key: "nearHigh", reading: "fromHigh", lean: 1, label: "Within 5% of the 52-week high", fire: (x) => x.fromHigh != null && x.fromHigh >= LINES.nearHigh },
  { key: "farFromHigh", reading: "fromHigh", lean: -1, label: "50% or more below the 52-week high", fire: (x) => x.fromHigh != null && x.fromHigh <= LINES.farFromHigh },
  { key: "up5", reading: "up5", lean: 1, label: "Up 10% or more in 5 sessions", fire: (x) => x.up5 === 1 },
  { key: "illiquid", reading: "dollarVol", lean: -1, label: "Under $1 million a day traded", fire: (x) => x.dv20 < LINES.illiquid },
  { key: "sectorLead", reading: "sectorRel", lean: 1, label: "Sector fund ahead of SPY by 1%+ over 5 sessions", fire: (x) => x.secRel5 != null && x.secRel5 >= LINES.sectorLead },
  { key: "sectorLag", reading: "sectorRel", lean: -1, label: "Sector fund behind SPY by 1%+ over 5 sessions", fire: (x) => x.secRel5 != null && x.secRel5 <= -LINES.sectorLead },
  { key: "reverseSplit", reading: "rsplit", lean: -1, label: "Reverse split within a year", splitsOnly: true, fire: (x) => x.rsplit === 1 },
];

// ---------------------------------------------------------------- per-date excess
const sampleDays = spy.days.filter((d) => d >= FIRST_SAMPLE).filter((_, i) => i % STEP === 0);
// cells[rule][h] = [{day, d}]
const cells = RULES.map(() => HS.map(() => []));
const flaggedN = RULES.map(() => HS.map(() => 0));
let datesUsed = 0;
for (const t of sampleDays) {
  const si = spyIdx.get(t);
  if (si == null) continue;
  const spy5 = ret5(spy.close, si);
  const univ = [];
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
    const tMs = Date.parse(`${t}T00:00:00Z`);
    univ.push({
      sym: s.sym,
      fromHigh: bf.fromHigh,
      up5: bf.up5,
      dv20: s.dv20[i],
      secRel5: f5 != null && spy5 != null ? f5 - spy5 : null,
      hasSplits: rs != null,
      rsplit: rs ? (rs.some((d) => { const ms = Date.parse(`${d}T00:00:00Z`); return ms <= tMs && tMs - ms <= LINES.reverseSplitDays * DAY; }) ? 1 : 0) : null,
      r: HS.map((h) => c[i + h] / c[i] - 1),
    });
  }
  if (univ.length < 100) continue;
  datesUsed++;
  const meanAll = HS.map((_, k) => univ.reduce((a, u) => a + u.r[k], 0) / univ.length);
  const splitUniv = univ.filter((u) => u.hasSplits);
  const meanSplit = HS.map((_, k) => (splitUniv.length ? splitUniv.reduce((a, u) => a + u.r[k], 0) / splitUniv.length : Number.NaN));
  RULES.forEach((rule, ri) => {
    const pool = rule.splitsOnly ? splitUniv : univ;
    const base = rule.splitsOnly ? meanSplit : meanAll;
    const fl = pool.filter(rule.fire);
    if (fl.length < MIN_FLAGGED) return;
    HS.forEach((_, k) => {
      const d = fl.reduce((a, u) => a + rule.lean * (u.r[k] - base[k]), 0) / fl.length;
      cells[ri][k].push({ day: t, d });
      flaggedN[ri][k] += fl.length;
    });
  });
}
log(`sample dates used ${datesUsed}`);

// ---------------------------------------------------------------- statistics
function nwT(xs, lags) {
  const n = xs.length;
  if (n < 3) return { mean: null, t: null };
  const m = xs.reduce((a, x) => a + x, 0) / n;
  const e = xs.map((x) => x - m);
  let v = e.reduce((a, x) => a + x * x, 0) / n;
  for (let L = 1; L <= lags; L++) {
    let c = 0;
    for (let i = L; i < n; i++) c += e[i] * e[i - L];
    v += 2 * (1 - L / (lags + 1)) * (c / n);
  }
  const se = Math.sqrt(v / n);
  return { mean: m, t: se > 0 ? m / se : null };
}
const meanOf = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);

const results = RULES.map((rule, ri) => {
  const hz = HS.map((h, k) => {
    const xs = cells[ri][k];
    const lags = h === 5 ? 0 : 3;
    const gross = xs.map((x) => x.d);
    const net = gross.map((x) => x - COST);
    const days = xs.map((x) => x.day).sort();
    const mid = days[Math.floor(days.length / 2)];
    const early = xs.filter((x) => x.day < mid).map((x) => x.d);
    const late = xs.filter((x) => x.day >= mid).map((x) => x.d);
    const g = nwT(gross, lags);
    const nt = nwT(net, lags);
    return {
      h,
      dates: xs.length,
      flagged: flaggedN[ri][k],
      gross: r6(g.mean),
      tGross: r3(g.t),
      net: r6(nt.mean),
      tNet: r3(nt.t),
      early: { from: days[0] ?? null, gross: r6(meanOf(early)), net: r6(meanOf(early) == null ? null : meanOf(early) - COST) },
      late: { from: mid ?? null, gross: r6(meanOf(late)), net: r6(meanOf(late) == null ? null : meanOf(late) - COST) },
    };
  });
  const enough = hz.some((x) => x.dates >= MIN_DATES);
  const passNet = hz.some((x) => x.dates >= MIN_DATES && x.net > 0 && x.tNet >= T_BAR && x.early.net > 0 && x.late.net > 0);
  const passGross = hz.some((x) => x.dates >= MIN_DATES && x.gross > 0 && x.tGross >= T_BAR && x.early.gross > 0 && x.late.gross > 0);
  const other = hz.some((x) => x.dates >= MIN_DATES && x.gross < 0 && x.tGross <= -T_BAR && x.early.gross < 0 && x.late.gross < 0);
  const verdict = !enough ? "too few to tell" : passNet ? "passed" : passGross ? "passed in part" : other ? "points the other way" : "no edge";
  return { key: rule.key, reading: rule.reading, lean: rule.lean, label: rule.label, verdict, horizons: hz };
});

for (const r of results) log(r.key.padEnd(13), r.verdict.padEnd(22), r.horizons.map((x) => `h${x.h} n${x.dates}/${x.flagged} gross ${(x.gross * 100).toFixed(2)}% t ${x.tGross} net ${(x.net * 100).toFixed(2)}% t ${x.tNet}`).join(" | "));

const out = {
  registerId: ID,
  status: "scored",
  generatedAt: new Date().toISOString(),
  entrySha256,
  coverage: { from: sampleDays[0], to: CUTOFF, datesUsed, stocks: stocks.length, splitFiles },
  cost: COST,
  rules: results,
};
const header = `// Generated by scripts/backtest-drivers-readings.mjs. Do not edit by hand.\n// Register entry ${ID}: each price-based Drivers reading on its own, 2022-2026, today's listings only (survivorship).\nimport type { ReadingsHistory } from "./drivers-live.ts";\n\n`;
writeFileSync(OUT, `${header}export const readingsHistory: ReadingsHistory = ${JSON.stringify(out, null, 1)};\n`);
log(`wrote ${OUT}`);
