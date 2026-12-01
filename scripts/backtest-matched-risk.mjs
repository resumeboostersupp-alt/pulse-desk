// Does the ten-month trend rule protect against big falls, or does it only
// hold less stock?
//
//   node scripts/backtest-matched-risk.mjs
//
// Register id: 2026-12-01-derisking-matched-risk (research/register.json),
// written down before any of this data was read.
//
// The site's one kept stock rule holds a fund only while it is above its
// ten-month average and sits in Treasury bills otherwise. Its worst fall is
// smaller than buy-and-hold's, but it is out of stocks about a third of the
// time, and anyone holding a third less stock would also fall less. So the
// fair yardstick is buy-and-hold scaled down (the rest in T-bills) until its
// month-to-month swing matches the rule's. The rule passes only if its worst
// fall from a high is smaller than that yardstick's by two standard errors in
// BOTH 1927-1975 and 1976-2025. A second rule, which shrinks the stock share
// after a jumpy month (stock share = min(1, typical swing / last month's
// swing)), is scored the same way.
//
// Data: Kenneth French's data library, US market (Mkt-RF + RF, a total-return
// series built from every listed US stock) monthly and daily since 1926. No key.
// Downloads are cached under data/cache/matched-risk-*.csv.
// Writes src/lib/matched-risk-results.ts.
import { inflateRawSync } from "node:zlib";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REGISTER_ID = "2026-12-01-derisking-matched-risk";
const REGISTERED = "2026-12-01";
const BASE = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/";
const CACHE = fileURLToPath(new URL("../data/cache/", import.meta.url));
const COST = 0.001; // 0.1% of the amount moved, each time the stock share changes
const BLOCK = 24; // months per resampled block
const DRAWS = 2000; // bootstrap resamples
const HALVES = [
  { id: "first", label: "1927-1975", from: "1927-01", to: "1975-12" },
  { id: "second", label: "1976-2025", from: "1976-01", to: "2025-12" },
];

// ---------- download (same zip handling as backtest-french.mjs) ----------
async function fetchLines(file) {
  const cached = `${CACHE}matched-risk-${file}.csv`;
  if (existsSync(cached)) return readFileSync(cached, "latin1").split(/\r?\n/);
  const res = await fetch(`${BASE}${file}_CSV.zip`, { signal: AbortSignal.timeout(120000) });
  if (res.status === 429 || res.status === 403) throw new Error(`The data library refused the request (${res.status}). Stop; do not retry.`);
  if (!res.ok) throw new Error(`The data library answered ${res.status} for ${file}.`);
  const zip = Buffer.from(await res.arrayBuffer());
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${file} is not a zip file.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  const text = (method === 8 ? inflateRawSync(body) : body).toString("latin1");
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(cached, text, "latin1");
  return text.split(/\r?\n/);
}

/** Rows of [date, Mkt-RF, RF] as fractions, from the first table whose dates have `digits` digits. */
function parse(lines, digits) {
  const head = lines.findIndex((line) => /Mkt-RF/.test(line));
  if (head < 0) throw new Error("No Mkt-RF column found.");
  const cols = lines[head].split(",").map((c) => c.trim());
  const iM = cols.indexOf("Mkt-RF");
  const iR = cols.indexOf("RF");
  if (iM < 0 || iR < 0) throw new Error(`Unexpected columns: ${cols.join("|")}`);
  const rows = [];
  const pattern = new RegExp(`^\\d{${digits}}$`);
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    // The monthly table ends where the annual one (four-digit years) begins.
    if (!pattern.test(cells[0])) break;
    const m = Number(cells[iM]);
    const r = Number(cells[iR]);
    // Missing values are marked -99.99 or -999.
    if (!Number.isFinite(m) || !Number.isFinite(r) || m <= -99 || r <= -99) continue;
    rows.push({ date: cells[0], excess: m / 100, rf: r / 100 });
  }
  return rows;
}

const monthlyLines = await fetchLines("F-F_Research_Data_Factors");
const dailyLines = await fetchLines("F-F_Research_Data_Factors_daily");
const note = monthlyLines[0].trim() || monthlyLines[1].trim();
const monthly = parse(monthlyLines, 6).map((r) => ({ month: `${r.date.slice(0, 4)}-${r.date.slice(4)}`, excess: r.excess, rf: r.rf, stock: r.excess + r.rf }));
const daily = parse(dailyLines, 8);

// ---------- signals ----------
// Market total-return level at each month end (start = 1 before the first month).
const level = [];
let lv = 1;
for (const m of monthly) level.push((lv *= 1 + m.stock));
const avg = (list) => list.reduce((a, b) => a + b, 0) / list.length;

// Trend rule: share for month i+1 decided at end of month i.
const trendShare = new Array(monthly.length).fill(null);
for (let i = 9; i + 1 < monthly.length; i++) trendShare[i + 1] = level[i] > avg(level.slice(i - 9, i + 1)) ? 1 : 0;

// Swing of each month from its daily excess returns (realised volatility).
const dailyByMonth = new Map();
for (const d of daily) {
  const key = `${d.date.slice(0, 4)}-${d.date.slice(4, 6)}`;
  if (!dailyByMonth.has(key)) dailyByMonth.set(key, []);
  dailyByMonth.get(key).push(d.excess);
}
const swing = monthly.map((m) => {
  const days = dailyByMonth.get(m.month);
  return days && days.length >= 10 ? Math.sqrt(days.reduce((a, b) => a + b * b, 0)) : null;
});
const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};
// Vol rule: target = median of all swings up to and including month i (no hindsight).
const volShare = new Array(monthly.length).fill(null);
{
  const seen = [];
  for (let i = 0; i + 1 < monthly.length; i++) {
    if (swing[i] == null) continue;
    seen.push(swing[i]);
    volShare[i + 1] = Math.min(1, median(seen) / swing[i]);
  }
}

/** Monthly returns of a rule after the switching cost. */
function ruleReturns(shares, idx) {
  return idx.map((i) => {
    const w = shares[i];
    const prev = shares[i - 1] ?? w;
    return w * monthly[i].stock + (1 - w) * monthly[i].rf - COST * Math.abs(w - prev);
  });
}

// ---------- scores ----------
function fall(returns) {
  let wealth = 1;
  let peak = 1;
  let worst = 0;
  let sq = 0;
  for (const r of returns) {
    wealth *= 1 + r;
    peak = Math.max(peak, wealth);
    const dd = wealth / peak - 1;
    worst = Math.min(worst, dd);
    sq += (100 * dd) ** 2;
  }
  return { worstFall: -worst, ulcer: Math.sqrt(sq / returns.length) };
}
const sd = (list) => {
  const m = avg(list);
  return Math.sqrt(list.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, list.length - 1));
};
const worst5 = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return avg(s.slice(0, Math.max(1, Math.ceil(0.05 * s.length))));
};
const sharpe = (returns, rf) => {
  const ex = returns.map((r, k) => r - rf[k]);
  const s = sd(ex);
  return s > 0 ? (avg(ex) / s) * Math.sqrt(12) : 0;
};
/** Constant stock share c so that c*stock + (1-c)*rf has the target swing. */
function matchScale(target, stock, rf) {
  const ex = stock.map((s, k) => s - rf[k]);
  // swing(c)^2 = c^2 var(ex) + 2c cov(ex, rf) + var(rf): solve for c >= 0.
  const me = avg(ex);
  const mr = avg(rf);
  const n1 = Math.max(1, ex.length - 1);
  const vx = ex.reduce((a, b) => a + (b - me) ** 2, 0) / n1;
  const vr = rf.reduce((a, b) => a + (b - mr) ** 2, 0) / n1;
  const cv = ex.reduce((a, b, k) => a + (b - me) * (rf[k] - mr), 0) / n1;
  const disc = cv * cv - vx * (vr - target * target);
  return (-cv + Math.sqrt(Math.max(0, disc))) / vx;
}

/** Every figure for one rule against its matched yardstick on one set of months. */
function compare(rule, stock, rf) {
  const c = matchScale(sd(rule), stock, rf);
  const yard = stock.map((s, k) => c * s + (1 - c) * rf[k]);
  const fr = fall(rule);
  const fy = fall(yard);
  return {
    scale: c,
    fallGain: fy.worstFall - fr.worstFall, // positive = rule fell less
    ulcerGain: fy.ulcer - fr.ulcer,
    worst5Gain: worst5(rule) - worst5(yard), // positive = rule's worst months were milder
    sharpeGain: sharpe(rule, rf) - sharpe(yard, rf),
    rule: { ...fr, worst5: worst5(rule), sharpe: sharpe(rule, rf), swing: sd(rule) * Math.sqrt(12) },
    yard: { ...fy, worst5: worst5(yard), sharpe: sharpe(yard, rf), swing: sd(yard) * Math.sqrt(12) },
  };
}
/** Head-to-head: trend minus vol (positive = trend did better). */
function headToHead(a, b, rf) {
  const fa = fall(a);
  const fb = fall(b);
  return { fallGain: fb.worstFall - fa.worstFall, ulcerGain: fb.ulcer - fa.ulcer, worst5Gain: worst5(a) - worst5(b), sharpeGain: sharpe(a, rf) - sharpe(b, rf) };
}

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Circular block bootstrap: resample 24-month blocks of whole months (all series together). */
function bootstrap(n, fn, seed) {
  const random = seeded(seed);
  const draws = [];
  for (let b = 0; b < DRAWS; b++) {
    const pick = [];
    while (pick.length < n) {
      const start = Math.floor(random() * n);
      for (let k = 0; k < BLOCK && pick.length < n; k++) pick.push((start + k) % n);
    }
    draws.push(fn(pick));
  }
  return draws;
}
const keys = ["fallGain", "ulcerGain", "worst5Gain", "sharpeGain"];
function withErrors(point, draws) {
  const out = {};
  for (const key of keys) {
    const se = sd(draws.map((d) => d[key]));
    out[key] = { mean: point[key], se, t: se > 0 ? point[key] / se : 0, smallestDetectable: 2 * se };
  }
  return out;
}

// ---------- run each half ----------
const firstScored = monthly.findIndex((_, i) => trendShare[i] != null && volShare[i] != null && trendShare[i - 1] != null && volShare[i - 1] != null);
function halfIndex(h) {
  const idx = [];
  monthly.forEach((m, i) => {
    if (i >= firstScored && m.month >= h.from && m.month <= h.to) idx.push(i);
  });
  return idx;
}

function bearMarkets(stock) {
  // A fall of 20% or more from a high; it ends when a new high is reached.
  let wealth = 1;
  let peak = 1;
  let inBear = false;
  let count = 0;
  for (const r of stock) {
    wealth *= 1 + r;
    if (wealth >= peak) {
      peak = wealth;
      inBear = false;
    } else if (!inBear && wealth / peak - 1 <= -0.2) {
      inBear = true;
      count++;
    }
  }
  return count;
}

// Placebo: the trend rule's own in/out pattern, moved 25 years along the record
// (wrapping round). Same time in stocks, same spell lengths, same switching,
// but unrelated to what the market was doing. It must not pass.
const scoredIdx = monthly.map((_, i) => i).filter((i) => i >= firstScored);
const SHIFT = 300;
const placeboShare = new Array(monthly.length).fill(null);
scoredIdx.forEach((i, k) => {
  placeboShare[i] = trendShare[scoredIdx[(k + SHIFT) % scoredIdx.length]];
});
placeboShare[firstScored - 1] = placeboShare[firstScored];

const RULES = [
  { id: "trend", label: "Above its 10-month average, else T-bills", shares: trendShare, seed: 101 },
  { id: "vol", label: "Stock share = min(1, typical swing / last month's swing)", shares: volShare, seed: 202 },
  { id: "placebo", label: "Placebo: the trend rule's in/out pattern moved 25 years", shares: placeboShare, seed: 303 },
];

const halves = HALVES.map((h) => {
  const idx = halfIndex(h);
  const stock = idx.map((i) => monthly[i].stock);
  const rf = idx.map((i) => monthly[i].rf);
  const series = Object.fromEntries(RULES.map((r) => [r.id, ruleReturns(r.shares, idx)]));
  const rules = RULES.map((r) => {
    const point = compare(series[r.id], stock, rf);
    const draws = bootstrap(idx.length, (pick) => compare(pick.map((k) => series[r.id][k]), pick.map((k) => stock[k]), pick.map((k) => rf[k])), r.seed);
    const invested = avg(idx.map((i) => r.shares[i]));
    const switchesPerYear = (idx.reduce((a, i) => a + Math.abs(r.shares[i] - (r.shares[i - 1] ?? r.shares[i])), 0) / idx.length) * 12;
    return { id: r.id, label: r.label, invested, switchesPerYear, scale: point.scale, rule: point.rule, yardstick: point.yard, ...withErrors(point, draws) };
  });
  const hhPoint = headToHead(series.trend, series.vol, rf);
  const hhDraws = bootstrap(idx.length, (pick) => headToHead(pick.map((k) => series.trend[k]), pick.map((k) => series.vol[k]), pick.map((k) => rf[k])), 404);
  return {
    id: h.id,
    label: h.label,
    from: monthly[idx[0]].month,
    to: monthly[idx.at(-1)].month,
    months: idx.length,
    bearMarkets: bearMarkets(stock),
    buyAndHold: { ...fall(stock), swing: sd(stock) * Math.sqrt(12), sharpe: sharpe(stock, rf) },
    rules,
    trendVsVol: withErrors(hhPoint, hhDraws),
  };
});

const passes = (id) => halves.every((h) => h.rules.find((r) => r.id === id).fallGain.t >= 2);
const iOct87 = monthly.findIndex((m) => m.month === "1987-10");
const october1987 = { trendShare: trendShare[iOct87], volShare: volShare[iOct87], marketReturn: monthly[iOct87].stock };

const out = {
  generatedAt: new Date().toISOString(),
  registerId: REGISTER_ID,
  registered: REGISTERED,
  source: BASE,
  note,
  cost: COST,
  blockMonths: BLOCK,
  draws: DRAWS,
  halves,
  passRule: "PASS (risk only): a smaller worst fall by 2 SE in both halves. Otherwise: the rule's protection cannot be told apart from holding less stock.",
  pass: passes("trend"),
  verdict: passes("trend") ? "PASS (risk only)" : "no pass: the trend rule's protection cannot be told apart from holding less stock",
  volPass: passes("vol"),
  placeboPass: passes("placebo"),
  mustAlsoReport: {
    oneSeries: "This tests one US stock-market series (every listed US stock, by size), not the nine funds the page shows.",
    october1987: { ...october1987, text: `In October 1987 the 10-month rule's stock share was ${october1987.trendShare === 1 ? "100%: fully invested" : `${100 * october1987.trendShare}%`} when the market returned ${(100 * october1987.marketReturn).toFixed(1)}% that month.` },
    bearMarkets: { registerSaid: "5-10 per half", counted: Object.fromEntries(halves.map((h) => [h.label, h.bearMarkets])), text: "Falls of 20% or more from a high are few in each half, so a single crash can swing the result." },
  },
};

const header = `// Generated by \`node scripts/backtest-matched-risk.mjs\` (scripts/backtest-matched-risk.mjs). Do not edit by hand.
/** One score with its bootstrap standard error; smallestDetectable = 2 standard errors. */
export type MatchedRiskStat = { mean: number; se: number; t: number; smallestDetectable: number };
export type MatchedRiskSide = { worstFall: number; ulcer: number; worst5: number; sharpe: number; swing: number };
/** A rule against buy-and-hold scaled (by \`scale\`, the rest in T-bills) to the rule's own swing. Gains are positive when the rule did better. */
export type MatchedRiskRule = { id: "trend" | "vol" | "placebo"; label: string; invested: number; switchesPerYear: number; scale: number; rule: MatchedRiskSide; yardstick: MatchedRiskSide; fallGain: MatchedRiskStat; ulcerGain: MatchedRiskStat; worst5Gain: MatchedRiskStat; sharpeGain: MatchedRiskStat };
export type MatchedRiskHalf = { id: "first" | "second"; label: string; from: string; to: string; months: number; bearMarkets: number; buyAndHold: { worstFall: number; ulcer: number; swing: number; sharpe: number }; rules: MatchedRiskRule[]; trendVsVol: { fallGain: MatchedRiskStat; ulcerGain: MatchedRiskStat; worst5Gain: MatchedRiskStat; sharpeGain: MatchedRiskStat } };
export type MatchedRisk = { generatedAt: string; registerId: string; registered: string; source: string; note: string; cost: number; blockMonths: number; draws: number; halves: MatchedRiskHalf[]; passRule: string; pass: boolean; verdict: string; volPass: boolean; placeboPass: boolean; mustAlsoReport: { oneSeries: string; october1987: { trendShare: number; volShare: number; marketReturn: number; text: string }; bearMarkets: { registerSaid: string; counted: Record<string, number>; text: string } } };

export const matchedRisk: MatchedRisk = `;
const target = fileURLToPath(new URL("../src/lib/matched-risk-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out, null, 1)};\n`);

const pc = (x, d = 1) => `${(100 * x).toFixed(d)}%`;
const st = (s, pct = true) => `${pct ? pc(s.mean) : s.mean.toFixed(2)} (SE ${pct ? pc(s.se) : s.se.toFixed(2)}, t ${s.t.toFixed(2)}, smallest detectable ${pct ? pc(s.smallestDetectable) : s.smallestDetectable.toFixed(2)})`;
console.log(note);
for (const h of halves) {
  console.log(`\n${h.label}: ${h.from} to ${h.to}, ${h.months} months, ${h.bearMarkets} falls of 20%+. Buy-and-hold worst fall ${pc(h.buyAndHold.worstFall)}, swing ${pc(h.buyAndHold.swing)}/yr.`);
  for (const r of h.rules) {
    console.log(`  ${r.label}`);
    console.log(`    in stocks ${pc(r.invested)}, switches/yr ${r.switchesPerYear.toFixed(2)}, yardstick stock share ${pc(r.scale)}`);
    console.log(`    worst fall: rule ${pc(r.rule.worstFall)} vs yardstick ${pc(r.yardstick.worstFall)} -> smaller by ${st(r.fallGain)}`);
    console.log(`    Ulcer index: rule ${r.rule.ulcer.toFixed(2)} vs ${r.yardstick.ulcer.toFixed(2)} -> lower by ${st(r.ulcerGain, false)}`);
    console.log(`    worst-5% months avg: rule ${pc(r.rule.worst5, 2)} vs ${pc(r.yardstick.worst5, 2)} -> milder by ${st(r.worst5Gain)}`);
    console.log(`    Sharpe: rule ${r.rule.sharpe.toFixed(2)} vs ${r.yardstick.sharpe.toFixed(2)} -> higher by ${st(r.sharpeGain, false)}`);
  }
  const hh = h.trendVsVol;
  console.log(`  Trend rule against vol rule (positive = trend better): fall ${st(hh.fallGain)}; Ulcer ${st(hh.ulcerGain, false)}; worst-5% ${st(hh.worst5Gain)}; Sharpe ${st(hh.sharpeGain, false)}`);
}
console.log(`\nVerdict (trend rule): ${out.verdict}. Vol rule passes: ${out.volPass}. Placebo passes: ${out.placeboPass}.`);
console.log(out.mustAlsoReport.october1987.text);
console.log(`Wrote ${target}`);
