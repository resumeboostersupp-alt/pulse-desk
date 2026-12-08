// The market-history study, register round 'history-study-2026-12-07': four entries scored in one run so the
// Benjamini-Hochberg step covers all 47 cells at once.
//   2026-12-07-history-extremes      moves after the market's extremes (French daily market, 1926-2026), 30 cells
//   2026-12-07-history-seasonality   pre-holiday, January small stocks, sell in May, Fed days, options expiry week, 5
//   2026-12-07-history-lead-lag      credit, dollar, oil, copper/gold, curve -> SPY at 1 and 5 sessions, 10 cells
//   2026-12-07-history-crypto-weekend  Bitcoin and Ether weekends against weekdays, 2 cells
//
//   node scripts/backtest-history-study.mjs           (HS_CACHE=<dir> to read the caches from another checkout)
//
// Caches only: no host is contacted. Writes src/lib/history-results.ts.
// INTEGRITY: each entry's SHA-256 (JSON.stringify of the register entry) must match research/frozen/
// history-study-2026-12-07.json, written before this script existed; otherwise the run stops before reading a price.
// ORDER: every discover figure (and the BH step) is computed and written to <cache>/history-study/discover.json
// before any held-out figure is computed; the held-out stretch is scored once.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import {
  benjaminiHochberg,
  countEpisodes,
  drawdownEvents,
  flagGap,
  flagGapShifted,
  mondayOf,
  mulberry32,
  nwMean,
  nwSlope,
  placeboP,
  preHolidayFlags,
  slope,
  thirdFriday,
  trailingPercentile,
  uniformInt,
} from "./backtest-history-lib.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CACHE = process.env.HS_CACHE ?? `${ROOT}data/cache/`;
const OUT = process.env.HS_OUT ?? `${ROOT}src/lib/history-results.ts`;
const WORK = process.env.HS_WORK ?? `${CACHE}history-study/`;
const ROUND = "history-study-2026-12-07";
const IDS = {
  extremes: "2026-12-07-history-extremes",
  seasonality: "2026-12-07-history-seasonality",
  leadLag: "2026-12-07-history-lead-lag",
  weekend: "2026-12-07-history-crypto-weekend",
};
const DRAWS = 2000;
const SEED = 20261207;
const BH_Q = 0.05;

// ------------------------------------------------------------------ integrity

const frozen = JSON.parse(readFileSync(`${ROOT}research/frozen/history-study-2026-12-07.json`, "utf8"));
const register = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries;
const hashes = {};
for (const id of Object.values(IDS)) {
  const e = register.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} not found`);
  const h = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  if (h !== frozen.entries[id]) throw new Error(`register entry ${id} changed since it was frozen (${h} != ${frozen.entries[id]}); refusing to score`);
  hashes[id] = h;
}

// ------------------------------------------------------------------ reading (caches only)

function zipLines(path) {
  const zip = readFileSync(path);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error(`${path} is not a zip file.`);
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  return (method === 8 ? inflateRawSync(body) : body).toString("latin1").split(/\r?\n/);
}
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const inputs = {};
const use = (name) => {
  const path = `${CACHE}${name}`;
  if (!existsSync(path)) throw new Error(`missing cache file ${path}`);
  inputs[name] = sha(path);
  return path;
};

function frenchDaily() {
  const lines = zipLines(use("history-us-french-F-F_Research_Data_Factors_daily.zip"));
  const start = lines.findIndex((l) => /^\s*,?\s*Mkt-RF/i.test(l));
  const head = lines[start].split(",").map((c) => c.trim());
  const iEx = head.indexOf("Mkt-RF");
  const iRf = head.indexOf("RF");
  const dates = [];
  const r = [];
  const rf = [];
  const x = [];
  for (const line of lines.slice(start + 1)) {
    const cells = line.split(",").map((c) => c.trim());
    if (!/^\d{8}$/.test(cells[0] ?? "")) {
      if (dates.length) break;
      continue;
    }
    const ex = Number(cells[iEx]) / 100;
    const b = Number(cells[iRf]) / 100;
    dates.push(`${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}-${cells[0].slice(6, 8)}`);
    x.push(ex);
    rf.push(b);
    r.push(ex + b);
  }
  return { dates, r, rf, x, note: lines[0].trim() };
}

function sizeMonthly() {
  const lines = zipLines(use("history-us-french-Portfolios_Formed_on_ME.zip"));
  const start = lines.findIndex((l) => /Value Weight Returns -- Monthly/i.test(l));
  const head = lines[start + 1].split(",").map((c) => c.trim());
  const iLo = head.indexOf("Lo 10");
  const iHi = head.indexOf("Hi 10");
  if (iLo < 0 || iHi < 0) throw new Error(`size file columns: ${head.join("|")}`);
  const months = [];
  const y = [];
  for (const line of lines.slice(start + 2)) {
    const cells = line.split(",").map((c) => c.trim());
    if (!/^\d{6}$/.test(cells[0] ?? "")) break;
    const lo = Number(cells[iLo]);
    const hi = Number(cells[iHi]);
    if (lo <= -99.99 || hi <= -99.99) continue;
    months.push(`${cells[0].slice(0, 4)}-${cells[0].slice(4, 6)}`);
    y.push((lo - hi) / 100);
  }
  return { months, y };
}

/** [date, close] pairs from a below-line-swing style cache. */
function pairs(name) {
  const d = JSON.parse(readFileSync(use(name), "utf8"));
  return d.filter((p) => p && typeof p[1] === "number" && Number.isFinite(p[1]) && p[1] > 0).map((p) => [p[0], p[1]]);
}
/** [date, close] pairs from a Yahoo chart cache (dates by the file's own gmtoffset; nulls skipped). */
function chart(name) {
  const r = JSON.parse(readFileSync(use(name), "utf8")).chart.result[0];
  const off = r.meta.gmtoffset ?? 0;
  if (r.meta.dataGranularity && r.meta.dataGranularity !== "1d") throw new Error(`${name} is not daily`);
  const close = r.indicators.quote[0].close;
  const out = [];
  const seen = new Set();
  r.timestamp.forEach((ts, i) => {
    const c = close[i];
    if (typeof c !== "number" || !Number.isFinite(c)) return;
    const date = new Date((ts + off) * 1000).toISOString().slice(0, 10);
    if (seen.has(date)) return;
    seen.add(date);
    out.push([date, c]);
  });
  return out;
}
function coinbase(name) {
  const d = JSON.parse(readFileSync(use(name), "utf8"));
  const rows = [...d.candles].sort((a, b) => a[0] - b[0]);
  return rows.map((c) => [new Date(c[0] * 1000).toISOString().slice(0, 10), c[4]]);
}

// ------------------------------------------------------------------ shared cell machinery

const cells = []; // every cell of the round, in the registered order

/** Score a flag cell (D = flagged mean minus other mean) on one period's arrays. */
function flagStats(y, flag, lag) {
  const f = flag.map((v) => (v ? 1 : 0));
  const s = nwSlope(y, f, lag);
  let n1 = 0;
  let up1 = 0;
  let up0 = 0;
  for (let i = 0; i < y.length; i++) {
    if (flag[i]) {
      n1++;
      if (y[i] > 0) up1++;
    } else if (y[i] > 0) up0++;
  }
  return { d: s.b, t: s.t, n: y.length, flagged: n1, hitFlagged: n1 ? up1 / n1 : null, hitOther: y.length - n1 ? up0 / (y.length - n1) : null };
}

const round6 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1e6) / 1e6);
const round3 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1e3) / 1e3);
const clean = (s) => s && { ...s, d: round6(s.d), t: round3(s.t), hitFlagged: round3(s.hitFlagged), hitOther: round3(s.hitOther) };

// ------------------------------------------------------------------ Q1 extremes

const F = frenchDaily();
const N = F.dates.length;
const cumR = new Float64Array(N + 1);
const cumF = new Float64Array(N + 1);
for (let i = 0; i < N; i++) {
  cumR[i + 1] = cumR[i] + Math.log1p(F.r[i]);
  cumF[i + 1] = cumF[i] + Math.log1p(F.rf[i]);
}
// Level after session i (inclusive) = exp(cumR[i+1]).
const level = Array.from({ length: N }, (_, i) => Math.exp(cumR[i + 1]));
/** Y_t(h): sessions t+2..t+1+h, excess over bills; null past the end. */
const Yex = (t, h) => (t + 1 + h < N ? Math.exp(cumR[t + 2 + h] - cumR[t + 2]) - Math.exp(cumF[t + 2 + h] - cumF[t + 2]) : null);

function moveSeries(I, k) {
  return I.map((v, t) => (t >= k ? v / I[t - k] - 1 : null));
}
function extremeFlags(I) {
  const out = {};
  for (const [k, tail] of [[1, 0.01], [5, 0.02], [20, 0.02]]) {
    const P = trailingPercentile(moveSeries(I, k), 2520, 1260);
    out[`W${k}`] = { flag: P.map((p) => p != null && p <= tail), eligible: P.map((p) => p != null) };
    out[`B${k}`] = { flag: P.map((p) => p != null && p >= 1 - tail), eligible: P.map((p) => p != null) };
  }
  const { hit, newHigh } = drawdownEvents(I, [0.1, 0.2, 0.3]);
  for (const x of [0.1, 0.2, 0.3]) out[`DD${Math.round(x * 100)}`] = { flag: I.map((_, t) => hit[x].has(t)), eligible: I.map((_, t) => t >= 20) };
  out.NH = { flag: newHigh, eligible: I.map((_, t) => t >= 250) };
  return out;
}
const EVENTS = [
  ["W1", "the worst one-session fall in ten years (bottom 1 in 100)", "fall"],
  ["B1", "the best one-session rise in ten years (top 1 in 100)", "rise"],
  ["W5", "the worst week (5 sessions) in ten years (bottom 2 in 100)", "fall"],
  ["B5", "the best week (5 sessions) in ten years (top 2 in 100)", "rise"],
  ["W20", "the worst month (20 sessions) in ten years (bottom 2 in 100)", "fall"],
  ["B20", "the best month (20 sessions) in ten years (top 2 in 100)", "rise"],
  ["DD10", "the first close 10% below a high", "fall"],
  ["DD20", "the first close 20% below a high", "fall"],
  ["DD30", "the first close 30% below a high", "fall"],
  ["NH", "a new all-time high", "rise"],
];
const HS = [5, 20, 60];
const P1 = { start: F.dates[0], discoverEnd: "2005-12-31", firstEnd: "1965-12-31", secondStart: "1966-01-01", heldStart: "2006-01-01", heldEnd: F.dates[N - 1] };
const flagsQ1 = extremeFlags(level);

/** Indices t of a Q1 cell in a period (t in [from, ...], exit date <= to). */
function q1Period(ev, h, from, to) {
  const idx = [];
  for (let t = 0; t + 1 + h < N; t++) {
    if (!flagsQ1[ev].eligible[t]) continue;
    if (F.dates[t] < from) continue;
    if (F.dates[t + 1 + h] > to) break;
    idx.push(t);
  }
  return idx;
}
const rand1 = mulberry32(SEED + 1);
for (const [ev, words, kind] of EVENTS) {
  for (const h of HS) {
    const per = (from, to) => {
      const idx = q1Period(ev, h, from, to);
      const y = idx.map((t) => Yex(t, h));
      const flag = idx.map((t) => flagsQ1[ev].flag[t]);
      const flagIdx = idx.filter((t) => flagsQ1[ev].flag[t]);
      return { idx, y, flag, episodes: countEpisodes(flagIdx, h), first: flagIdx.length ? F.dates[flagIdx[0]] : null, last: flagIdx.length ? F.dates[flagIdx.at(-1)] : null };
    };
    const disc = per(P1.start, P1.discoverEnd);
    const first = per(P1.start, P1.firstEnd);
    const second = per(P1.secondStart, P1.discoverEnd);
    const stat = flagStats(disc.y, disc.flag, h);
    const n = disc.y.length;
    const draws = [];
    for (let k = 0; k < DRAWS; k++) draws.push(flagGapShifted(disc.y, disc.flag, uniformInt(rand1, 3 * h, n - 3 * h)));
    // decades (reported only)
    const decades = [];
    for (let dec = 1920; dec <= 2020; dec += 10) {
      const p = per(`${dec}-01-01`, `${dec + 9}-12-31`);
      if (!p.flag.some(Boolean) || p.y.length < 100) continue;
      decades.push({ decade: `${dec}s`, d: round6(flagGap(p.y, p.flag)), flagged: p.flag.filter(Boolean).length, episodes: p.episodes });
    }
    cells.push({
      entry: "extremes",
      id: `${ev}-${h}`,
      event: ev,
      h,
      words,
      kind,
      lag: h,
      cost: 0.001,
      size: (d) => Math.abs(d),
      discover: { ...stat, episodes: disc.episodes, firstEvent: disc.first, lastEvent: disc.last },
      first: { ...flagStats(first.y, first.flag, h), episodes: first.episodes },
      second: { ...flagStats(second.y, second.flag, h), episodes: second.episodes },
      p: placeboP(stat.d, draws),
      decades,
      heldOut: () => {
        const p = per(P1.heldStart, P1.heldEnd);
        return { ...flagStats(p.y, p.flag, h), episodes: p.episodes };
      },
    });
  }
}

// ETF arm (reported only): the same events on nine funds' adjusted closes, raw h-session returns.
const FUNDS = ["SPY", "IWM", "EFA", "EEM", "VNQ", "TLT", "IEF", "GLD", "DBC"];
const fundArm = {};
for (const sym of FUNDS) {
  const rows = pairs(`below-line-swing-yahoo-${sym}.json`);
  const I = rows.map((p) => p[1]);
  const fl = extremeFlags(I);
  for (const [ev] of EVENTS) for (const h of HS) {
    const y = [];
    const flag = [];
    for (let t = 0; t + 1 + h < I.length; t++) {
      if (!fl[ev].eligible[t]) continue;
      y.push(I[t + 1 + h] / I[t + 1] - 1);
      flag.push(fl[ev].flag[t]);
    }
    const key = `${ev}-${h}`;
    (fundArm[key] ??= []).push({ fund: sym, from: rows[0][0], d: round6(flagGap(y, flag)), flagged: flag.filter(Boolean).length });
  }
}

// ------------------------------------------------------------------ Q4 seasonality

const yearOf = (d) => d.slice(0, 4);
/** Within-group placebo: in each group, the same number of flagged positions redrawn uniformly among the group. */
function withinGroupDraw(y, flag, groups, rand) {
  const byGroup = new Map();
  groups.forEach((g, i) => {
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g).push(i);
  });
  const draws = [];
  for (let k = 0; k < DRAWS; k++) {
    const f = new Array(y.length).fill(false);
    for (const members of byGroup.values()) {
      const c = members.reduce((a, i) => a + (flag[i] ? 1 : 0), 0);
      if (!c) continue;
      const pool = [...members];
      for (let j = 0; j < c; j++) {
        const pick = j + Math.floor(rand() * (pool.length - j));
        [pool[j], pool[pick]] = [pool[pick], pool[j]];
        f[pool[j]] = true;
      }
    }
    draws.push(flagGap(y, f));
  }
  return draws;
}
const rand2 = mulberry32(SEED + 2);
const { flags: preHol, uncounted } = preHolidayFlags(F.dates);
const fomc = new Set(JSON.parse(readFileSync(use("fomc-swing-dates.json"), "utf8")).scheduled.map((s) => s.date));
const opex = F.dates.map((d) => mondayOf(d) === mondayOf(thirdFriday(Number(d.slice(0, 4)), Number(d.slice(5, 7)))));

function dailyCalendarCell({ id, words, flagAll, start, discoverEnd, firstEnd, secondStart, cost, perEvent, placebo }) {
  const per = (from, to) => {
    const idx = [];
    for (let t = 0; t < N; t++) if (F.dates[t] >= from && F.dates[t] <= to) idx.push(t);
    return { idx, y: idx.map((t) => F.x[t]), flag: idx.map((t) => flagAll[t]) };
  };
  const episodesOf = (p) => (id === "S5" ? new Set(p.idx.filter((t) => flagAll[t]).map((t) => mondayOf(F.dates[t]))).size : p.flag.filter(Boolean).length);
  const disc = per(start, discoverEnd);
  const stat = flagStats(disc.y, disc.flag, 1);
  const draws = placebo(disc);
  const first = per(start, firstEnd);
  const second = per(secondStart, discoverEnd);
  const sessionsPerEvent = id === "S5" ? disc.flag.filter(Boolean).length / Math.max(1, episodesOf(disc)) : 1;
  return {
    entry: "seasonality",
    id,
    words,
    lag: 1,
    cost,
    size: (d) => Math.abs(d) * (perEvent ? sessionsPerEvent : 1),
    sessionsPerEvent: round3(sessionsPerEvent),
    discover: { ...stat, episodes: episodesOf(disc), from: start, to: discoverEnd },
    first: { ...flagStats(first.y, first.flag, 1), episodes: episodesOf(first) },
    second: { ...flagStats(second.y, second.flag, 1), episodes: episodesOf(second) },
    p: placeboP(stat.d, draws),
    heldOut: () => {
      const p = per("2006-01-01", F.dates[N - 1]);
      return { ...flagStats(p.y, p.flag, 1), episodes: episodesOf(p) };
    },
  };
}
// S1
cells.push(dailyCalendarCell({
  id: "S1",
  words: "the session before a market holiday",
  flagAll: preHol,
  start: F.dates[0],
  discoverEnd: "2005-12-31",
  firstEnd: "1965-12-31",
  secondStart: "1966-01-01",
  cost: 0.001,
  perEvent: false,
  placebo: (p) => withinGroupDraw(p.y, p.flag, p.idx.map((t) => yearOf(F.dates[t])), rand2),
}));
// S2 January small stocks (monthly)
const SZ = sizeMonthly();
{
  const per = (from, to) => {
    const idx = [];
    SZ.months.forEach((m, i) => {
      if (m >= from && m <= to) idx.push(i);
    });
    return { idx, y: idx.map((i) => SZ.y[i]), flag: idx.map((i) => SZ.months[i].endsWith("-01")) };
  };
  const disc = per(SZ.months[0], "2005-12");
  const stat = flagStats(disc.y, disc.flag, 1);
  const draws = withinGroupDraw(disc.y, disc.flag, disc.idx.map((i) => yearOf(SZ.months[i])), rand2);
  const first = per(SZ.months[0], "1965-12");
  const second = per("1966-01", "2005-12");
  cells.push({
    entry: "seasonality",
    id: "S2",
    words: "small stocks against large stocks in January",
    lag: 1,
    cost: 0.005,
    size: (d) => Math.abs(d),
    discover: { ...stat, episodes: disc.flag.filter(Boolean).length, from: SZ.months[0], to: "2005-12" },
    first: { ...flagStats(first.y, first.flag, 1), episodes: first.flag.filter(Boolean).length },
    second: { ...flagStats(second.y, second.flag, 1), episodes: second.flag.filter(Boolean).length },
    p: placeboP(stat.d, draws),
    heldOut: () => {
      const p = per("2006-01", SZ.months.at(-1));
      return { ...flagStats(p.y, p.flag, 1), episodes: p.flag.filter(Boolean).length };
    },
  });
}
// S3 sell in May (yearly)
{
  const monthEx = new Map();
  let cur = null;
  let gr = 0;
  let gf = 0;
  const close = () => cur && monthEx.set(cur, Math.exp(gr) - Math.exp(gf));
  for (let i = 0; i < N; i++) {
    const m = F.dates[i].slice(0, 7);
    if (m !== cur) {
      close();
      cur = m;
      gr = 0;
      gf = 0;
    }
    gr += Math.log1p(F.r[i]);
    gf += Math.log1p(F.rf[i]);
  }
  close();
  const lastMonth = F.dates[N - 1].slice(0, 7);
  // The last month is only complete if the file ends on its last weekday; the file ends 2026-09-30, a full month.
  const years = [];
  for (let Y = 1927; Y <= 2026; Y++) {
    const seq = [];
    for (let j = 0; j < 12; j++) {
      const mm = ((10 + j) % 12) + 1; // Nov, Dec, Jan..Oct
      const yy = j < 2 ? Y - 1 : Y;
      seq.push(monthEx.get(`${yy}-${String(mm).padStart(2, "0")}`));
    }
    if (seq.some((v) => v == null) || `${Y}-10` > lastMonth) continue;
    years.push({ Y, seq });
  }
  const yOf = (seq, r) => {
    let w = 0;
    let s = 0;
    for (let j = 0; j < 12; j++) {
      if ((j - r + 12) % 12 < 6) w += seq[j];
      else s += seq[j];
    }
    return w - s;
  };
  const per = (from, to) => years.filter((x) => x.Y >= from && x.Y <= to);
  const st = (ys) => {
    const v = ys.map((x) => yOf(x.seq, 0));
    const s = nwMean(v, 1);
    return { d: s.b, t: s.t, n: v.length, flagged: v.length, hitFlagged: v.filter((a) => a > 0).length / Math.max(1, v.length), hitOther: null, episodes: v.length };
  };
  const disc = per(1927, 2005);
  const stat = st(disc);
  const draws = [];
  for (let k = 0; k < DRAWS; k++) {
    let m = 0;
    for (const x of disc) m += yOf(x.seq, uniformInt(rand2, 0, 11));
    draws.push(m / disc.length);
  }
  cells.push({
    entry: "seasonality",
    id: "S3",
    words: "November to April against May to October ('sell in May')",
    lag: 1,
    cost: 0.002,
    size: (d) => Math.abs(d),
    discover: { ...stat, from: "1927", to: "2005" },
    first: st(per(1927, 1965)),
    second: st(per(1966, 2005)),
    p: placeboP(stat.d, draws),
    heldOut: () => st(per(2006, 2026)),
  });
}
// S4 Fed days
cells.push(dailyCalendarCell({
  id: "S4",
  words: "a scheduled Fed announcement day",
  flagAll: F.dates.map((d) => fomc.has(d)),
  start: "1994-02-01",
  discoverEnd: "2005-12-31",
  firstEnd: "1999-12-31",
  secondStart: "2000-01-01",
  cost: 0.001,
  perEvent: false,
  placebo: (p) => withinGroupDraw(p.y, p.flag, p.idx.map((t) => yearOf(F.dates[t])), rand2),
}));
// S5 options expiry week
cells.push(dailyCalendarCell({
  id: "S5",
  words: "the week of monthly options expiry",
  flagAll: opex,
  start: "1973-05-01",
  discoverEnd: "2005-12-31",
  firstEnd: "1989-12-31",
  secondStart: "1990-01-01",
  cost: 0.001,
  perEvent: true,
  placebo: (p) => {
    // within each calendar month, the flagged week is redrawn among the Monday-Sunday weeks with a session in it
    const months = new Map();
    p.idx.forEach((t, i) => {
      const m = F.dates[t].slice(0, 7);
      if (!months.has(m)) months.set(m, new Map());
      const wk = mondayOf(F.dates[t]);
      const w = months.get(m);
      if (!w.has(wk)) w.set(wk, []);
      w.get(wk).push(i);
    });
    const draws = [];
    for (let k = 0; k < DRAWS; k++) {
      const f = new Array(p.y.length).fill(false);
      for (const weeks of months.values()) {
        const list = [...weeks.values()];
        if (!list.some((members) => members.some((i) => p.flag[i]))) continue;
        for (const i of list[Math.floor(rand2() * list.length)]) f[i] = true;
      }
      draws.push(flagGap(p.y, f));
    }
    return draws;
  },
}));

// ------------------------------------------------------------------ Q5 lead-lag

const spy = pairs("below-line-swing-yahoo-SPY.json");
const byDate = (rows) => new Map(rows.map((p) => [p[0], p[1]]));
function ratioSeries(a, b) {
  const mb = byDate(b);
  return a.filter((p) => mb.has(p[0])).map((p) => [p[0], Math.log(p[1] / mb.get(p[0]))]);
}
const LEADERS = [
  ["L1", "credit (high-yield against investment-grade bond funds, HYG/LQD)", () => ratioSeries(pairs("below-line-swing-yahoo-HYG.json"), pairs("below-line-swing-yahoo-LQD.json"))],
  ["L2", "the dollar (DX-Y.NYB)", () => chart("history-world-yahoo-DX-Y.NYB.json").map((p) => [p[0], Math.log(p[1])])],
  ["L3", "oil (the USO fund)", () => pairs("below-line-swing-yahoo-USO.json").map((p) => [p[0], Math.log(p[1])])],
  ["L4", "copper against gold (HG=F/GC=F)", () => ratioSeries(chart("history-world-yahoo-HG_F.json"), chart("history-world-yahoo-GC_F.json"))],
  ["L5", "the yield curve (10-year minus 13-week yield)", () => {
    const irx = byDate(chart("history-us-yahoo-IRX-from1927.json"));
    return chart("history-us-yahoo-TNX-from1927.json").filter((p) => irx.has(p[0])).map((p) => [p[0], p[1] - irx.get(p[0])]);
  }],
];
const rand3 = mulberry32(SEED + 3);
const sd = (v) => {
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};
for (const [lid, words, load] of LEADERS) {
  const L = load();
  const ld = L.map((p) => p[0]);
  const lv = L.map((p) => p[1]);
  for (const h of [1, 5]) {
    const rows = [];
    let j = -1;
    for (let t = 0; t + h < spy.length; t++) {
      while (j + 1 < ld.length && ld[j + 1] < spy[t][0]) j++;
      if (j - h < 0) continue;
      const z = lv[j] - lv[j - h];
      const y = Math.log(spy[t + h][1] / spy[t][1]);
      if (Number.isFinite(z) && Number.isFinite(y)) rows.push({ date: spy[t][0], z, y });
    }
    const cut = Math.floor(rows.length * 0.8);
    const mid = Math.floor(cut / 2);
    const st = (rs) => {
      const s = nwSlope(rs.map((r) => r.y), rs.map((r) => r.z), h);
      const sz = sd(rs.map((r) => r.z));
      return { d: s.b, t: s.t, n: rs.length, spread: s.b * 2 * sz, from: rs[0]?.date ?? null, to: rs.at(-1)?.date ?? null, episodes: Math.floor(rs.length / h) };
    };
    const disc = rows.slice(0, cut);
    const stat = st(disc);
    const yd = disc.map((r) => r.y);
    const zd = disc.map((r) => r.z);
    const n = disc.length;
    const draws = [];
    for (let k = 0; k < DRAWS; k++) {
      const s = uniformInt(rand3, 3 * h + 20, n - 3 * h - 20);
      draws.push(slope(yd, zd.map((_, i) => zd[(i + s) % n])));
    }
    // same-day correlation for reference (leader change and SPY change on the same date, unlagged)
    const spyMap = byDate(spy);
    const sameDay = [];
    for (let i = 1; i < ld.length; i++) {
      const a = spyMap.get(ld[i]);
      const b = spyMap.get(ld[i - 1]);
      if (a && b) sameDay.push([lv[i] - lv[i - 1], Math.log(a / b)]);
    }
    const corr = (() => {
      const xs = sameDay.map((p) => p[0]);
      const ys = sameDay.map((p) => p[1]);
      return slope(ys, xs) * sd(xs) / sd(ys);
    })();
    // expanding out-of-sample R^2 (reported only)
    const oos = (() => {
      let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0;
      let sse = 0;
      let sseB = 0;
      let used = 0;
      for (let t = 0; t < rows.length; t++) {
        const add = t - h; // rows whose outcome ended before row t starts
        if (add >= 0) {
          const r = rows[add];
          sx += r.z; sy += r.y; sxx += r.z * r.z; sxy += r.z * r.y; m++;
        }
        if (m < 500) continue;
        const b = (sxy - (sx * sy) / m) / (sxx - (sx * sx) / m);
        const a = sy / m - b * (sx / m);
        sse += (rows[t].y - a - b * rows[t].z) ** 2;
        sseB += (rows[t].y - sy / m) ** 2;
        used++;
      }
      return used ? 1 - sse / sseB : null;
    })();
    cells.push({
      entry: "leadLag",
      id: `${lid}-${h}`,
      leader: lid,
      h,
      words,
      lag: h,
      cost: 0.001,
      size: () => Math.abs(stat.spread),
      discover: { ...stat },
      first: st(disc.slice(0, mid)),
      second: st(disc.slice(mid)),
      p: placeboP(stat.d, draws),
      sameDayCorr: round3(corr),
      oosR2: oos == null ? null : Math.round(oos * 1e5) / 1e5,
      heldOut: () => st(rows.slice(cut)),
    });
  }
}

// ------------------------------------------------------------------ Q6 crypto weekends

const rand4 = mulberry32(SEED + 4);
for (const coin of ["BTC", "ETH"]) {
  const c = coinbase(`history-world-coinbase-${coin}-USD-daily.json`);
  const rows = [];
  for (let i = 1; i < c.length; i++) {
    const a = Date.parse(`${c[i - 1][0]}T00:00:00Z`);
    const b = Date.parse(`${c[i][0]}T00:00:00Z`);
    if (b - a !== 86400000) continue;
    const wd = new Date(b).getUTCDay();
    rows.push({ date: c[i][0], y: Math.log(c[i][1] / c[i - 1][1]), weekend: wd === 0 || wd === 6 });
  }
  const cut = Math.floor(rows.length * 0.8);
  const mid = Math.floor(cut / 2);
  const st = (rs) => ({ ...flagStats(rs.map((r) => r.y), rs.map((r) => r.weekend), 1), episodes: new Set(rs.filter((r) => r.weekend).map((r) => mondayOf(r.date))).size, from: rs[0].date, to: rs.at(-1).date });
  const disc = rows.slice(0, cut);
  const stat = st(disc);
  const y = disc.map((r) => r.y);
  const weeks = new Map();
  disc.forEach((r, i) => {
    const w = mondayOf(r.date);
    if (!weeks.has(w)) weeks.set(w, []);
    weeks.get(w).push(i);
  });
  const draws = [];
  for (let k = 0; k < DRAWS; k++) {
    const f = disc.map((r) => r.weekend);
    for (const members of weeks.values()) {
      if (members.length !== 7) continue;
      for (const i of members) f[i] = false;
      const pool = [...members];
      for (let j = 0; j < 2; j++) {
        const pick = j + Math.floor(rand4() * (pool.length - j));
        [pool[j], pool[pick]] = [pool[pick], pool[j]];
        f[pool[j]] = true;
      }
    }
    draws.push(flagGap(y, f));
  }
  cells.push({
    entry: "weekend",
    id: coin,
    words: coin === "BTC" ? "Bitcoin" : "Ether",
    lag: 1,
    cost: 0.002,
    size: (d) => Math.abs(d) * 2,
    discover: stat,
    first: st(disc.slice(0, mid)),
    second: st(disc.slice(mid)),
    p: placeboP(stat.d, draws),
    heldOut: () => st(rows.slice(cut)),
  });
}

// ------------------------------------------------------------------ discover verdicts, BH, then held-out once

if (cells.length !== 47) throw new Error(`the round registered 47 cells; built ${cells.length}`);
const keep = benjaminiHochberg(cells.map((c) => c.p), BH_Q);
const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
for (const [i, c] of cells.entries()) {
  const d = c.discover.d;
  c.bh = keep[i];
  c.checks = {
    t: Math.abs(c.discover.t) >= 1.96,
    placebo: c.p <= 0.025,
    bh: keep[i],
    halves: sign(c.first.d) === sign(d) && sign(c.second.d) === sign(d) && sign(d) !== 0,
    enough: c.discover.episodes >= 30 && c.first.episodes >= 10 && c.second.episodes >= 10,
    cost: c.size(d) >= c.cost,
  };
}
mkdirSync(WORK, { recursive: true });
writeFileSync(`${WORK}discover.json`, JSON.stringify({ writtenAt: new Date().toISOString(), cells: cells.map((c) => ({ id: `${c.entry}:${c.id}`, discover: clean(c.discover), first: clean(c.first), second: clean(c.second), p: c.p, checks: c.checks })) }, null, 1));
if (process.env.HS_STAGE === "discover") {
  console.log(`discover written to ${WORK}discover.json; held-out not computed (HS_STAGE=discover)`);
  for (const c of cells) console.log(`${(c.entry + ":" + c.id).padEnd(22)} n ${c.discover.n} flagged ${c.discover.flagged ?? "-"} episodes ${c.discover.episodes} halves ${c.first.episodes}/${c.second.episodes}`);
  process.exit(0);
}
for (const c of cells) {
  c.held = c.heldOut();
  c.checks.heldOut = sign(c.held.d) === sign(c.discover.d) && sign(c.discover.d) !== 0;
  const ch = c.checks;
  c.verdict = !ch.enough ? "too few to tell" : ch.t && ch.placebo && ch.bh && ch.halves && ch.cost && ch.heldOut ? "passed" : "did not pass";
}

// ------------------------------------------------------------------ words

const pct = (v, dp = 2) => (v == null || !Number.isFinite(v) ? "–" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(dp)}%`);
const in100 = (v) => (v == null ? "–" : String(Math.round(v * 100)));
const HW = { 5: "week", 20: "month", 60: "three months" };
const direction = (c) => {
  if (c.entry !== "extremes") return null;
  const up = c.discover.d > 0;
  return c.kind === "fall" ? (up ? "reversal (bounce)" : "continuation") : up ? "continuation" : "reversal";
};
const out = (c) => ({
  id: c.id,
  label: c.entry === "extremes" ? `After ${c.words}, next ${c.h} sessions` : c.entry === "leadLag" ? `${c.words}, last ${c.h} session${c.h > 1 ? "s" : ""} -> SPY next ${c.h}` : c.entry === "weekend" ? `${c.words}: weekends against weekdays` : c.words,
  ...(c.h ? { h: c.h } : {}),
  discover: clean(c.discover),
  first: clean(c.first),
  second: clean(c.second),
  heldOut: clean(c.held),
  placeboP: round6(c.p),
  bh: c.bh,
  checks: c.checks,
  verdict: c.verdict,
  ...(c.entry === "extremes" ? { direction: direction(c), decades: c.decades, funds: fundArm[c.id] } : {}),
  ...(c.entry === "leadLag" ? { spread: round6(c.discover.spread), heldOutSpread: round6(c.held.spread), sameDayCorr: c.sameDayCorr, oosR2: c.oosR2 } : {}),
  ...(c.sessionsPerEvent ? { sessionsPerEvent: c.sessionsPerEvent } : {}),
});
const passedOf = (e) => cells.filter((c) => c.entry === e && c.verdict === "passed");
const verdictOf = (e) => {
  const cs = cells.filter((c) => c.entry === e);
  if (cs.every((c) => c.verdict === "too few to tell")) return "too few to tell";
  return passedOf(e).length ? "passed in part" : "did not pass";
};

// Q1 sentence: the worst week, next month, as the plain example; then the verdict over all 30.
const ex = cells.find((c) => c.entry === "extremes" && c.id === "W5-20");
const q1Pass = passedOf("extremes");
const SHORT = { W1: "the worst day in ten years", B1: "the best day in ten years", W5: "the worst week in ten years", B5: "the best week in ten years", W20: "the worst month in ten years", B20: "the best month in ten years", DD10: "a first fall of 10% from a high", DD20: "a first fall of 20% from a high", DD30: "a first fall of 30% from a high", NH: "a new all-time high" };
const plainDirection = (c) => (c.kind === "fall" ? (c.discover.d > 0 ? "a bounce" : "the fall carried on") : c.discover.d > 0 ? "the rise carried on" : "a pullback");
const sentenceQ1 = `After the US market's worst week in ten years (${ex.discover.flagged + ex.held.flagged} such sessions since the 1930s), the next month beat T-bills ${in100(ex.discover.hitFlagged)} times in 100 before 2006 and ${in100(ex.held.hitFlagged)} in 100 since, against ${in100(ex.discover.hitOther)} and ${in100(ex.held.hitOther)} after other sessions. ${q1Pass.length ? `Of 30 checks of extreme moves (worst and best day, week and month; falls of 10, 20 and 30%; new highs; the next week, month and three months), ${q1Pass.length} held up in both halves of 1926-2005, after the penalty for testing many, and kept their sign since 2006: ${q1Pass.map((c) => `after ${SHORT[c.event]}, the next ${HW[c.h]} averaged ${pct(c.discover.d)} more than after other sessions before 2006 (${pct(c.held.d)} since; ${plainDirection(c)})`).join("; ")}. ${(() => { const few = cells.filter((c) => c.entry === "extremes" && c.verdict === "too few to tell"); const none = 30 - q1Pass.length - few.length; return `${none} other${none === 1 ? "" : "s"} showed no edge${few.length ? `; the ${few.length} after falls of 10%, 20% and 30% from a high are too few to tell (${Math.min(...few.map((c) => c.discover.episodes))} to ${Math.max(...few.map((c) => c.discover.episodes))} falls before 2006)` : ""}.`; })()}` : "Across all 30 checks of extreme moves none held up in both halves, after the penalty for testing many and again since 2006: no edge."}`;
const S = Object.fromEntries(cells.filter((c) => c.entry === "seasonality").map((c) => [c.id, c]));
const q4Pass = passedOf("seasonality");
const sentenceQ4 = `Calendar effects: the session before a market holiday averaged ${pct(S.S1.discover.d, 2)} more than other sessions in 1926-2005 and ${pct(S.S1.held.d, 2)} since 2006; the smallest tenth of stocks beat the largest by ${pct(S.S2.discover.d, 1)} more in January than in other months before 2006 and ${pct(S.S2.held.d, 1)} since. ${q4Pass.length ? `${q4Pass.length === 1 ? "That one" : "Those"} held up (smaller since 2006); ${cells.filter((c) => c.entry === "seasonality" && c.verdict !== "passed").map((c) => ({ S1: "the pre-holiday session", S2: "January small stocks", S3: "sell in May", S4: "Fed announcement days", S5: "options expiry week" })[c.id]).join(", ")} showed no edge.` : "None of the five calendar effects held up: no edge."}`;
const q5Pass = passedOf("leadLag");
const sentenceQ5 = q5Pass.length
  ? `Of ten checks whether credit, the dollar, oil, copper against gold or the yield curve over the last day or week tells the S&P 500's next day or week, ${q5Pass.length} held up: ${q5Pass.map((c) => `${c.words} at ${c.h} session${c.h > 1 ? "s" : ""} (a one-sd move went with ${pct(c.discover.spread, 2)} on SPY)`).join("; ")}; the rest showed no edge.`
  : `Whether credit, the dollar, oil, copper against gold or the yield curve over the last day or week told the S&P 500's next day or week: none of the ten checks held up in both halves, after the testing penalty and cost, and again in the latest fifth of the data: no edge.`;
const W = Object.fromEntries(cells.filter((c) => c.entry === "weekend").map((c) => [c.id, c]));
const q6Pass = passedOf("weekend");
const sentenceQ6 = `Bitcoin's weekend days averaged ${pct(W.BTC.discover.d, 3)} against weekdays (${W.BTC.discover.from} to ${W.BTC.discover.to}) and ${pct(W.BTC.held.d, 3)} since; Ether's ${pct(W.ETH.discover.d, 3)} and ${pct(W.ETH.held.d, 3)}: ${q6Pass.length ? `${q6Pass.map((c) => c.words).join(" and ")} held up.` : "no edge."} Halving cycles (too few: four ever) and Bitcoin dominance (no free history) were not tested.`;

const entryOut = (key, extra) => ({
  registerId: IDS[key],
  registerSha256: hashes[IDS[key]],
  status: "scored",
  verdict: verdictOf(key),
  passes: passedOf(key).length,
  cells: cells.filter((c) => c.entry === key).map(out),
  ...extra,
});
const results = {
  generatedAt: new Date().toISOString(),
  round: ROUND,
  frozenAt: frozen.frozenAt,
  inputs,
  frenchNote: F.note,
  draws: DRAWS,
  bh: { q: BH_Q, cells: cells.length, discoveries: keep.filter(Boolean).length },
  extremes: entryOut("extremes", {
    headline: sentenceQ1,
    sample: { from: F.dates[0], to: F.dates[N - 1], discoverEnd: P1.discoverEnd, halfSplit: P1.firstEnd, heldOutFrom: P1.heldStart },
    heldOutNote: "The 2006-2026 stretch of this file was read before by the turn-of-month test (calendar windows), so it is unscored for this question, not unseen data.",
    fundsNote: "Reported only: the same events on the nine funds' adjusted closes (raw returns, no T-bill subtraction), D per fund over its whole record.",
  }),
  seasonality: entryOut("seasonality", {
    headline: sentenceQ4,
    preHoliday: { sessions: preHol.filter(Boolean).length, uncountedClosures: uncounted.length, uncountedExamples: uncounted.filter((d) => d >= "1940").slice(0, 60) },
  }),
  leadLag: entryOut("leadLag", { headline: sentenceQ5 }),
  weekend: entryOut("weekend", { headline: sentenceQ6, notTested: ["Halving cycles: four halvings ever (2012, 2016, 2020, 2024); the Coinbase record starts 2015-07, so too few independent events.", "Bitcoin dominance swings: no free point-in-time history is kept here; no paid data is bought."] }),
  skipped: [
    { question: "Volatility-managed exposure per asset class", why: "Already scored: 2026-12-01-derisking-matched-risk (US stocks, 1927-2025), 2026-12-01-volshare-episodes (30 industries, Developed ex US) and the volatility-share rules inside 2026-12-01-walkforward-family (commodities, long Treasuries), whose kill clause bars another volatility variant on those classes without truly new data. The ETFs' 2004-2026 record is the nine funds already read for swing." },
    { question: "Time-series momentum (12-1 month sign) across asset classes", why: "Already scored: the 12-month time-series momentum rule is one of the 34 rules of 2026-12-01-walkforward-family, the ten-month rule (the What works fund rule) was re-tested on fresh markets in 2026-12-01-ten-month-fresh-markets, and 12-1 momentum since 2001 is on the refuted list. A 12-1 sign rule is a lookback variant of the same trend rule, which the walk-forward kill clause bars on the same classes." },
  ],
};
const header = `// Generated by \`node scripts/backtest-history-study.mjs\` (scripts/backtest-history-study.mjs). Do not edit by hand.
// Register round '${ROUND}': ${Object.values(IDS).join(", ")}.
import type { HistoryResults } from "./history-study.ts";

export const historyResults: HistoryResults = `;
const perEntry = `
/** One export per register entry, for the Tests tab ledger (each carries its own registerId). */
export const historyExtremes = historyResults.extremes;
export const historySeasonality = historyResults.seasonality;
export const historyLeadLag = historyResults.leadLag;
export const historyWeekend = historyResults.weekend;
`;
writeFileSync(OUT, `${header}${JSON.stringify(results)};\n${perEntry}`);

for (const c of cells) {
  const ch = c.checks;
  console.log(`${(c.entry + ":" + c.id).padEnd(22)} D ${pct(c.discover.d, 3).padStart(8)} t ${c.discover.t?.toFixed(2).padStart(6)} p ${c.p.toFixed(4)} halves ${pct(c.first.d, 3)}/${pct(c.second.d, 3)} ep ${c.discover.episodes} held ${pct(c.held.d, 3)} (t ${c.held.t?.toFixed(2)}) ${Object.entries(ch).filter(([, v]) => !v).map(([k]) => k).join(",") || "ALL"} -> ${c.verdict}`);
}
console.log(`BH discoveries ${keep.filter(Boolean).length} of ${cells.length}`);
for (const k of Object.keys(IDS)) console.log(k, verdictOf(k), results[k].headline);
