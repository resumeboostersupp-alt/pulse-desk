// The ticker header's five readings, registered 2026-12-07 in research/register.json as
// 2026-12-07-ticker-header-readings-history (written before this script existed). Writes
// src/lib/ticker-header-results.ts. Reads only caches (no host).
//
//   node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-ticker-header.mjs
//   (CACHE_DIR=/path/to/data/cache/ to read another checkout's caches)
//
// The readings, universe, statistic and pass rule are the entry's, word for word; nothing here was chosen after an outcome.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseYahooBars } from "../src/lib/breakout-rules.ts";
import { BUCKET_RULES, bucketsOf, dayRangePos, volVsAvg, yearRangePos } from "../src/lib/ticker-header.ts";

const ID = "2026-12-07-ticker-header-readings-history";
const CUTOFF = "2026-12-01";
const FIRST_SAMPLE = "2022-01-03";
const STEP = 5;
const HS = [5, 20];
const COST = 0.005;
const HALF_MIN = 0.0025;
const T_BAR = 3.0;
const UP_GAP = 0.03;
const MIN_MONTHS = 24;
const MIN_N = 2000;
const SPLIT = "2024-07";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.CACHE_DIR || at("../data/cache/");
const OUT = at("../src/lib/ticker-header-results.ts");
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
const entry = reg.find((x) => x.id === ID);
if (!entry) throw new Error("the register entry is missing");
const entrySha256 = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
// The bucket edges must still be the ones the entry quotes.
const B = BUCKET_RULES;
if (B.dayRange.top !== 0.8 || B.dayRange.bottom !== 0.2 || B.volume.top !== 2 || B.volume.bottom !== 0.5 || B.dayChange.top !== 0.05 || B.dayChange.bottom !== -0.05 || B.yearRange.top !== 0.8 || B.yearRange.bottom !== 0.2 || B.ytdFifth !== 0.2) throw new Error("bucket rules changed since registration");

// ---------------------------------------------------------------- sample dates (SPY sessions)
// The SPY cache is [day, close] pairs, oldest first.
const spy = { days: JSON.parse(readFileSync(`${CACHE}below-line-swing-yahoo-SPY.json`, "utf8")).filter((p) => p[0] <= CUTOFF && Number.isFinite(p[1])).map((p) => p[0]) };
if (!spy.days.length) throw new Error("no SPY sessions");
const first = spy.days.findIndex((d) => d >= FIRST_SAMPLE);
const lastOk = spy.days.length - 1 - 20;
const sampleDays = [];
for (let k = first; k <= lastOk; k += STEP) sampleDays.push(spy.days[k]);
const dayIdx = new Map(sampleDays.map((d, i) => [d, i]));
log(`sample dates ${sampleDays.length}: ${sampleDays[0]} .. ${sampleDays.at(-1)}`);

// ---------------------------------------------------------------- per stock-date rows
const BUCKETS = ["dayRange-top", "dayRange-bottom", "volume-top", "volume-bottom", "dayChange-top", "dayChange-bottom", "yearRange-top", "yearRange-bottom", "ytd-top", "ytd-bottom"];
/** rows[d] = Array<{ s, ytd, buckets (without ytd), r: {5: number|null, 20: number|null} }> */
const rows = sampleDays.map(() => []);
const files = readdirSync(CACHE).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f));
let stocks = 0;
for (const f of files) {
  let bars;
  try {
    bars = parseYahooBars(JSON.parse(readFileSync(`${CACHE}${f}`, "utf8")), "equity", CUTOFF);
  } catch {
    continue;
  }
  if (!bars || bars.days.length < 260 || !bars.volume) continue;
  const { days, high, low, close, volume } = bars;
  let used = false;
  for (let i = 252; i < days.length; i++) {
    const d = dayIdx.get(days[i]);
    if (d == null) continue;
    const c = close[i];
    if (!(c >= 1)) continue;
    let dv = 0;
    for (let k = i - 19; k <= i; k++) dv += close[k] * volume[k];
    if (dv / 20 < 1e6) continue;
    const yr = yearRangePos(c, high, low, i);
    const year = days[i].slice(0, 4);
    let base = null;
    for (let k = i - 1; k >= 0; k--)
      if (days[k].slice(0, 4) < year) {
        base = close[k];
        break;
      }
    const readings = { dayRange: dayRangePos(c, high[i], low[i]), volume: volVsAvg(volume, i), dayChange: close[i - 1] > 0 ? c / close[i - 1] - 1 : null, yearRange: yr?.pos ?? null };
    const r = {};
    for (const h of HS) r[h] = i + h < days.length ? close[i + h] / c - 1 : null;
    if (r[5] == null && r[20] == null) continue;
    rows[d].push({ ytd: base ? c / base - 1 : null, buckets: bucketsOf(readings), r });
    used = true;
  }
  if (used) stocks++;
}
log(`stocks used ${stocks} of ${files.length}`);

// YTD rank among eligible stocks on the same date (ascending position / count).
for (const list of rows) {
  const withYtd = list.filter((x) => x.ytd != null).sort((a, b) => a.ytd - b.ytd);
  withYtd.forEach((x, k) => {
    const rank = k / withYtd.length;
    for (const b of bucketsOf({ dayRange: null, volume: null, dayChange: null, yearRange: null, ytdRank: rank })) x.buckets.push(b);
  });
}

// ---------------------------------------------------------------- statistics
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
function nwT(xs, lag) {
  const n = xs.length;
  if (n < 3) return null;
  const m = mean(xs);
  const e = xs.map((x) => x - m);
  let v = e.reduce((s, x) => s + x * x, 0) / n;
  for (let L = 1; L <= lag; L++) {
    let c = 0;
    for (let k = L; k < n; k++) c += e[k] * e[k - L];
    v += 2 * (1 - L / (lag + 1)) * (c / n);
  }
  const se = Math.sqrt(v / n);
  return se > 0 ? m / se : null;
}

const out = [];
let stockDates = 0;
for (const list of rows) stockDates += list.length;
for (const h of HS) {
  const lag = h === 5 ? 3 : 6;
  // Same-date universe mean and up-share at h.
  const dayAll = rows.map((list) => {
    const rs = list.map((x) => x.r[h]).filter((x) => x != null);
    return rs.length ? { mean: mean(rs), up: rs.filter((x) => x > 0).length / rs.length } : null;
  });
  for (const bucket of BUCKETS) {
    const byMonth = new Map();
    const upGaps = [];
    const allUps = [];
    let n = 0;
    rows.forEach((list, d) => {
      const all = dayAll[d];
      if (!all) return;
      const hit = list.filter((x) => x.r[h] != null && x.buckets.includes(bucket));
      if (!hit.length) return;
      n += hit.length;
      const month = sampleDays[d].slice(0, 7);
      const m = byMonth.get(month) ?? [];
      for (const x of hit) m.push(x.r[h] - all.mean);
      byMonth.set(month, m);
      const up = hit.filter((x) => x.r[h] > 0).length / hit.length;
      upGaps.push(up - all.up);
      allUps.push(all.up);
    });
    const months = [...byMonth.keys()].sort();
    const monthly = months.map((k) => mean(byMonth.get(k)));
    const meanExcess = mean(monthly);
    const t = nwT(monthly, lag);
    const early = mean(months.map((k, j) => (k < SPLIT ? monthly[j] : null)).filter((x) => x != null));
    const late = mean(months.map((k, j) => (k >= SPLIT ? monthly[j] : null)).filter((x) => x != null));
    const gap = mean(upGaps);
    const allUp = mean(allUps);
    let verdict;
    if (months.length < MIN_MONTHS || n < MIN_N) verdict = "TOO FEW TO TELL";
    else {
      const sign = Math.sign(meanExcess ?? 0);
      const a = Math.abs(meanExcess) > COST && t != null && Math.abs(t) >= T_BAR;
      const b = early != null && late != null && Math.sign(early) === sign && Math.sign(late) === sign && Math.abs(early) > HALF_MIN && Math.abs(late) > HALF_MIN;
      const c = gap != null && Math.sign(gap) === sign && Math.abs(gap) >= UP_GAP;
      verdict = a && b && c ? "PASSED" : "NO EDGE";
    }
    out.push({ bucket, h, n, months: months.length, meanExcess: r6(meanExcess), t: r3(t), early: r6(early), late: r6(late), upShare: r3(allUp != null && gap != null ? allUp + gap : null), allUpShare: r3(allUp), verdict });
    log(`${bucket} h${h}: n ${n}, months ${months.length}, excess ${r6(meanExcess)}, t ${r3(t)}, up ${r3(allUp + gap)} vs ${r3(allUp)} -> ${verdict}`);
  }
}

const passed = out.filter((r) => r.verdict === "PASSED");
const verdict = passed.length === 0 ? "did not pass" : passed.length === out.length ? "passed" : "passed in part";
const headline =
  passed.length === 0
    ? `Ticker header readings, 2022-2026 (${stockDates.toLocaleString("en-US")} stock-dates, ${stocks.toLocaleString("en-US")} of today's listed stocks): none of the 20 reading-horizons passed. These readings cannot tell whether a stock goes up or down.`
    : `Ticker header readings, 2022-2026 (${stockDates.toLocaleString("en-US")} stock-dates): ${passed.length} of 20 reading-horizons passed (${passed.map((r) => `${r.bucket} ${r.h}d ${r.meanExcess < 0 ? "down" : "up"}`).join(", ")}).`;
const results = {
  registerId: ID,
  status: "scored",
  verdict,
  headline,
  entrySha256,
  generatedAt: new Date().toISOString(),
  coverage: { from: sampleDays[0], to: sampleDays.at(-1), stocks, stockDates, sampleDates: sampleDays.length },
  rows: out,
};
const body = `// Generated by scripts/backtest-ticker-header.mjs. Do not edit by hand.
// Register entry ${ID}: the ticker header's five readings, each bucket against the same-date average.
// Today's listings only (survivorship). Descriptive record of past moves; a lean is shown only for a bucket that passed. Not advice.
import type { HeaderResults } from "./ticker-header.ts";

export const tickerHeaderResults: HeaderResults & { entrySha256: string; generatedAt: string } = ${JSON.stringify(results, null, 1)};
`;
writeFileSync(OUT, body);
log(`wrote ${OUT}: ${headline}`);
