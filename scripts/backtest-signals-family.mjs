// History tests of the signals family (signals-2026-12-08) whose inputs are already stored on this machine.
// Registered 2026-12-08 in research/register.json before this script existed:
//   2026-12-08-sig-02-industry-momentum   French 49 industries (cached) and the SPDR sector funds (Yahoo monthly)
//   2026-12-08-sig-15-vol-managed-exposure French daily and monthly market factors (cached)
// Writes src/lib/signals-family-results.ts. Every other family entry needs data this machine does not hold (see
// src/lib/signals/registry.ts for each one's missing input and owner).
//
//   node --experimental-strip-types scripts/backtest-signals-family.mjs
//
// Choices the entries left to the script, fixed before any outcome was computed:
// sig-02
// - "Ranking uses month-ends t-12..t-1": the 11 monthly returns of months t-11..t-1 compounded; month t is skipped and
//   month t+1 is held. An industry is eligible when it has a return (not -99.99/-999) in each of months t-11..t and t+1.
// - The halves are by HOLD month: 1927-01..1975-12 and 1976-01..2025-12; the decay check is hold months 2006-01..2025-12.
// - Turnover is that of the top-5 (top-3) basket: sum |w_new - w_old| / 2, w_old the previous basket's equal weights.
// - The family's primary p is the larger of the two halves' two-sided normal p values (both must hold).
// - ETF arm: Yahoo monthly adjusted closes (interval 1mo, range max) fetched once through politeFetch into
//   data/cache/signals-family/ (one request at a time; any refusal stops the fetch and is recorded); a fund is listed
//   at a ranking date when it has 12 monthly closes up to it. Months with fewer than 4 listed funds are skipped.
// - Placebo: for each hold month, the 12-month ranking window is taken from the same months of a uniformly drawn
//   other calendar year that has data (mulberry32, seed 20261211 + path).
// - Daniel-Moskowitz crash months: hold months where the market's past-24-month return was negative and the market
//   rose in the hold month.
// sig-15
// - Daily market return = Mkt-RF + RF; RV of month m = the sum of squared daily EXCESS returns (Mkt-RF) in m.
// - c before month t: the uncapped ratio sd(f) / sd(f / RV_prev) over every earlier month with a prior RV (expanding),
//   at least 12 months; weight w_t = min(cap, c / RV_{t-1}) with cap 1.5 (also reported: uncapped, 2.0).
// - Managed excess return = w_t * MktRF_t - 0.0005 * |w_t - w_{t-1}|. Baseline k_t * MktRF_t with k_t = sd(managed
//   excess so far) / sd(MktRF over the same months), at least 12 months.
// - Sharpe difference SE: Ledoit and Wolf (2008) delta method on (mean1, mean2, E[r1^2], E[r2^2]) with a Newey-West
//   (Bartlett) HAC covariance, lag floor(4 (n/100)^(2/9)). Halves: hold months 1927-1975 and 1976-2025.
// - Placebo: RV_{t-1} replaced by the RV of a uniformly drawn other month (seed 20261212 + path).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { politeFetch } from "../src/lib/polite-fetch.ts";
import { FEED_UA } from "../src/lib/feed-cache.server.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = at("../data/cache/");
const DIR = `${CACHE}signals-family/`;
const OUT = at("../src/lib/signals-family-results.ts");
const ID02 = "2026-12-08-sig-02-industry-momentum";
const ID15 = "2026-12-08-sig-15-vol-managed-exposure";
const ETFS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY", "XLRE", "XLC"];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
const mean = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
const sd = (xs) => {
  if (xs.length < 2) return null;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function guard(id) {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const e = reg.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing`);
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  mkdirSync(DIR, { recursive: true });
  const f = `${DIR}register-hash-${id}.json`;
  if (existsSync(f)) {
    const stored = JSON.parse(readFileSync(f, "utf8"));
    if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
  } else writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), id, hash }));
  return hash;
}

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

/** The first table after a title line: { header, rows: [[yyyymm(dd), ...numbers]] }. Values in percent -> fractions; -99.99/-999 -> null. */
function frenchTable(lines, titleRe) {
  let i = titleRe ? lines.findIndex((l) => titleRe.test(l)) : 0;
  if (i < 0) throw new Error(`table ${titleRe} not found`);
  while (i < lines.length && !/^\s*,/.test(lines[i])) i++;
  const header = lines[i].split(",").map((x) => x.trim()).slice(1);
  const rows = [];
  for (let k = i + 1; k < lines.length; k++) {
    const l = lines[k].trim();
    if (!/^\d{6,8}\s*,/.test(l)) break;
    const parts = l.split(",").map((x) => x.trim());
    rows.push([parts[0], ...parts.slice(1).map((x) => {
      const v = Number(x);
      return !Number.isFinite(v) || v <= -99.99 ? null : v / 100;
    })]);
  }
  return { header, rows };
}

const ym = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}`;

/** Newey-West t of a mean. */
function nwT(xs, lag) {
  const n = xs.length;
  if (n < 3) return { mean: mean(xs), t: null, se: null, n };
  const m = mean(xs);
  const e = xs.map((x) => x - m);
  let v = e.reduce((a, x) => a + x * x, 0) / n;
  for (let l = 1; l <= Math.min(lag, n - 1); l++) {
    let c = 0;
    for (let t = l; t < n; t++) c += e[t] * e[t - l];
    v += 2 * (1 - l / (lag + 1)) * (c / n);
  }
  const se = v > 0 ? Math.sqrt(v / n) : null;
  return { mean: m, t: se ? m / se : null, se, n };
}

/** Two-sided normal p. */
function pTwo(t) {
  if (t == null || !Number.isFinite(t)) return null;
  const z = Math.abs(t);
  // Abramowitz-Stegun 26.2.17
  const k = 1 / (1 + 0.2316419 * z);
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const q = d * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return Math.min(1, 2 * q);
}

// ------------------------------------------------------------------ sig-02

async function etfMonthly() {
  mkdirSync(DIR, { recursive: true });
  const out = new Map();
  let refusal = null;
  for (const s of ETFS) {
    const f = `${DIR}yahoo-1mo-${s}.json`;
    let j = null;
    if (existsSync(f)) j = JSON.parse(readFileSync(f, "utf8"));
    else if (!refusal) {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${s}?range=max&interval=1mo&events=div%2Csplit`;
      const res = await politeFetch(url, { headers: { "User-Agent": FEED_UA, Accept: "application/json" }, timeoutMs: 15_000 });
      if (res.status !== 200) {
        refusal = `${s}: HTTP ${res.status}${res.headers.get("cf-mitigated") ? " (challenge)" : ""}`;
        log("Yahoo refused or failed:", refusal, "- no further request");
        continue;
      }
      j = await res.json();
      writeFileSync(f, JSON.stringify(j));
      await new Promise((r) => setTimeout(r, 1000));
    }
    const r = j?.chart?.result?.[0];
    if (!r?.timestamp) continue;
    const adj = r.indicators?.adjclose?.[0]?.adjclose ?? [];
    const m = new Map();
    r.timestamp.forEach((ts, i) => {
      const v = adj[i];
      if (v != null && Number.isFinite(v) && v > 0) m.set(new Date(ts * 1000).toISOString().slice(0, 7), v);
    });
    out.set(s, m);
  }
  return { series: out, refusal };
}

function addMonths(m, k) {
  let y = Number(m.slice(0, 4));
  let mo = Number(m.slice(5, 7)) - 1 + k;
  y += Math.floor(mo / 12);
  mo = ((mo % 12) + 12) % 12;
  return `${y}-${String(mo + 1).padStart(2, "0")}`;
}

/** One momentum sort per hold month: returns rows {hold, gross, net, turnover, top} for a table {months, rets: Map name -> Map month -> r}. */
function momentumRun({ months, names, ret }, { top, look = 11, rankFrom = null, cost = 0.002, minNames = 1 }) {
  const out = [];
  let prev = null;
  for (const hold of months) {
    const t = addMonths(hold, -1); // the skipped month
    const rankEnd = rankFrom ? rankFrom(hold) : addMonths(t, -1); // last ranking month
    const elig = [];
    for (const n of names) {
      const r = ret.get(n);
      let ok = r.get(hold) != null && r.get(t) != null;
      let g = 1;
      for (let k = 0; ok && k < look; k++) {
        const v = r.get(addMonths(rankEnd, -k));
        if (v == null) ok = false;
        else g *= 1 + v;
      }
      // the real ranking window must also be present (so the placebo keeps the same universe)
      if (ok && rankFrom) for (let k = 0; ok && k < look; k++) if (r.get(addMonths(addMonths(t, -1), -k)) == null) ok = false;
      if (ok) elig.push({ n, g: g - 1, next: r.get(hold) });
    }
    if (elig.length < Math.max(minNames, top + 1)) {
      prev = null;
      continue;
    }
    elig.sort((a, b) => b.g - a.g || (a.n < b.n ? -1 : 1));
    const basket = elig.slice(0, top).map((x) => x.n);
    const topRet = mean(elig.slice(0, top).map((x) => x.next));
    const allRet = mean(elig.map((x) => x.next));
    let turnover = 1;
    if (prev) {
      const w = 1 / top;
      const names2 = new Set([...prev, ...basket]);
      let s = 0;
      for (const n of names2) s += Math.abs((basket.includes(n) ? w : 0) - (prev.includes(n) ? w : 0));
      turnover = s / 2;
    }
    prev = basket;
    out.push({ hold, gross: topRet - allRet, net: topRet - allRet - cost * turnover, turnover, top: basket, n: elig.length });
  }
  return out;
}

function sig02(etf) {
  const hash = guard(ID02);
  const lines = zipLines(`${CACHE}history-us-french-49_Industry_Portfolios.zip`);
  const vw = frenchTable(lines, /Average Value Weighted Returns -- Monthly/);
  const ret = new Map(vw.header.map((n) => [n, new Map()]));
  const allMonths = [];
  for (const row of vw.rows) {
    const m = ym(row[0]);
    allMonths.push(m);
    vw.header.forEach((n, i) => ret.get(n).set(m, row[i + 1]));
  }
  const ff = frenchTable(zipLines(`${CACHE}history-us-french-F-F_Research_Data_Factors.zip`), null);
  const mkt = new Map(ff.rows.map((r) => [ym(r[0]), r[1] + r[4]]));
  const holdMonths = allMonths.filter((m) => m >= "1927-01" && m <= "2025-12");
  const table = { months: holdMonths, names: vw.header, ret };
  const main = momentumRun(table, { top: 5 });
  const halfOf = (from, to) => {
    const xs = main.filter((r) => r.hold >= from && r.hold <= to).map((r) => r.net);
    const s = nwT(xs, 3);
    return { from, to, months: xs.length, mean: r6(s.mean), t: r3(s.t), se: r6(s.se), p: r6(pTwo(s.t)) };
  };
  const early = halfOf("1927-01", "1975-12");
  const late = halfOf("1976-01", "2025-12");
  const decay = halfOf("2006-01", "2025-12");
  const whole = halfOf("1927-01", "2025-12");
  const grossAll = nwT(main.map((r) => r.gross), 3);
  const vsMkt = nwT(main.map((r) => {
    const top = mean(r.top.map((n) => ret.get(n).get(r.hold)));
    return top - (mkt.get(r.hold) ?? NaN) - 0.002 * r.turnover;
  }).filter(Number.isFinite), 3);
  // reported lookbacks
  const look = (k) => {
    const rr = momentumRun(table, { top: 5, look: k });
    const s = nwT(rr.map((r) => r.net), 3);
    return { months: rr.length, mean: r6(s.mean), t: r3(s.t) };
  };
  // worst 12-month drawdown of the net spread (compounded)
  let worst12 = null;
  for (let i = 11; i < main.length; i++) {
    let g = 1;
    for (let k = i - 11; k <= i; k++) g *= 1 + main[k].net;
    if (worst12 == null || g - 1 < worst12.r) worst12 = { r: g - 1, to: main[i].hold };
  }
  // Daniel-Moskowitz crash months
  const past24 = (m) => {
    let g = 1;
    for (let k = 1; k <= 24; k++) {
      const v = mkt.get(addMonths(m, -k));
      if (v == null) return null;
      g *= 1 + v;
    }
    return g - 1;
  };
  const crash = main.filter((r) => (past24(r.hold) ?? 0) < 0 && (mkt.get(r.hold) ?? 0) > 0);
  const crashS = nwT(crash.map((r) => r.net), 3);
  // ETF arm
  let etfArm = null;
  if (etf.series.size) {
    const names = [...etf.series.keys()];
    const months = [...new Set([...etf.series.values()].flatMap((m) => [...m.keys()]))].sort().filter((m) => m <= "2025-12");
    const eret = new Map(names.map((n) => {
      const px = etf.series.get(n);
      const r = new Map();
      for (const m of months) {
        const a = px.get(addMonths(m, -1));
        const b = px.get(m);
        if (a && b) r.set(m, b / a - 1);
      }
      return [n, r];
    }));
    const rr = momentumRun({ months, names, ret: eret }, { top: 3, minNames: 4 });
    const s = nwT(rr.map((r) => r.net), 3);
    etfArm = { from: rr[0]?.hold ?? null, to: rr[rr.length - 1]?.hold ?? null, months: rr.length, mean: r6(s.mean), t: r3(s.t), se: r6(s.se), notBelowMinus1Se: s.mean != null && s.se != null ? s.mean >= -s.se : null, refusal: etf.refusal };
  }
  // placebo: 200 paths
  const years = [...new Set(allMonths.map((m) => m.slice(0, 4)))];
  let reach = { early: 0, late: 0 };
  let both = 0;
  for (let path = 0; path < 200; path++) {
    const rnd = mulberry32(20261211 + path);
    const pick = new Map();
    const rankFrom = (hold) => {
      if (!pick.has(hold)) {
        const own = addMonths(hold, -2).slice(0, 4);
        let y;
        do y = years[Math.floor(rnd() * years.length)];
        while (y === own || y === years[0]);
        pick.set(hold, `${y}${addMonths(hold, -2).slice(4)}`);
      }
      return pick.get(hold);
    };
    const rr = momentumRun(table, { top: 5, rankFrom });
    const h = (from, to) => nwT(rr.filter((r) => r.hold >= from && r.hold <= to).map((r) => r.net), 3);
    const e = h("1927-01", "1975-12");
    const l = h("1976-01", "2025-12");
    if (e.t != null && Math.abs(e.t) > 2) reach.early++;
    if (l.t != null && Math.abs(l.t) > 2) reach.late++;
    if (e.t >= 2 && l.t >= 2 && e.mean > 0 && l.mean > 0) both++;
  }
  const placeboVoid = reach.early / 200 > 0.07 || reach.late / 200 > 0.07 || both / 200 > 0.01;
  const halfPass = (h) => h.mean != null && h.mean > 0 && h.t != null && h.t >= 2;
  const fails = [];
  if (!halfPass(early)) fails.push(`1927-1975 net spread ${pctTxt(early.mean)} a month (t ${early.t}; needs above 0 with t >= 2)`);
  if (!halfPass(late)) fails.push(`1976-2025 net spread ${pctTxt(late.mean)} a month (t ${late.t})`);
  if (!(etfArm && etfArm.notBelowMinus1Se === true)) fails.push(etfArm ? `sector funds since ${etfArm.from}: ${pctTxt(etfArm.mean)} a month, below -1 SE` : "the sector fund arm could not be read");
  if (!(decay.mean != null && decay.mean > 0)) fails.push(`2006-2025 mean ${pctTxt(decay.mean)} (decay check: must be above 0)`);
  const verdict = placeboVoid ? "void" : fails.length ? "did not pass" : "passed";
  const primaryP = early.p != null && late.p != null ? Math.max(early.p, late.p) : null;
  const headline = `Industry momentum (12-1 months, top 5 of 49 French industries against all, after a 0.2% round trip on turnover): ${verdict.toUpperCase()}.`;
  const answer = `Net spread ${pctTxt(early.mean)} a month in 1927-1975 (t ${early.t}) and ${pctTxt(late.mean)} in 1976-2025 (t ${late.t}); 2006-2025 ${pctTxt(decay.mean)} (t ${decay.t}). Sector funds (top 3 of the SPDRs) ${etfArm ? `${pctTxt(etfArm.mean)} a month since ${etfArm.from} (t ${etfArm.t})` : "not read"}.`;
  return {
    registerId: ID02,
    status: "scored",
    entrySha256: hash,
    verdict,
    headline,
    answer,
    why: verdict === "passed" ? "Every part of the rule met." : verdict === "void" ? "The placebo reached the void line." : fails.join("; "),
    primaryP: r6(primaryP),
    early,
    late,
    decay,
    whole,
    grossWhole: { mean: r6(grossAll.mean), t: r3(grossAll.t) },
    meanTurnover: r3(mean(main.map((r) => r.turnover))),
    vsMarket: { mean: r6(vsMkt.mean), t: r3(vsMkt.t) },
    lookbacks: { "6-1": look(5), "3-1": look(2) },
    worst12: worst12 ? { r: r6(worst12.r), to: worst12.to } : null,
    crashMonths: { months: crash.length, mean: r6(crashS.mean), t: r3(crashS.t) },
    etfArm,
    placebo: { paths: 200, reachEarly: reach.early, reachLate: reach.late, passBoth: both, void: placeboVoid },
    lastBasket: main[main.length - 1] ? { hold: main[main.length - 1].hold, top: main[main.length - 1].top } : null,
    caveats: ["French industries are a research index, not a fund: the 0.2% cost is an ETF-level assumption.", "The sector fund arm is a sign check with low power.", "Survivorship does not apply to the French portfolios (they hold every listed firm at the time)."],
  };
}

const pctTxt = (x) => (x == null ? "–" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`);

// ------------------------------------------------------------------ sig-15

/** Ledoit-Wolf (2008) delta-method SE of Sharpe(a) - Sharpe(b) with a Bartlett HAC covariance. */
function sharpeDiff(a, b) {
  const n = a.length;
  if (n < 24) return { diff: null, se: null, t: null };
  const m1 = mean(a);
  const m2 = mean(b);
  const g1 = mean(a.map((x) => x * x));
  const g2 = mean(b.map((x) => x * x));
  const s1 = Math.sqrt(g1 - m1 * m1);
  const s2 = Math.sqrt(g2 - m2 * m2);
  const diff = m1 / s1 - m2 / s2;
  const grad = [g1 / (g1 - m1 * m1) ** 1.5, -g2 / (g2 - m2 * m2) ** 1.5, (-0.5 * m1) / (g1 - m1 * m1) ** 1.5, (0.5 * m2) / (g2 - m2 * m2) ** 1.5];
  const y = a.map((_, t) => [a[t] - m1, b[t] - m2, a[t] * a[t] - g1, b[t] * b[t] - g2]);
  const lag = Math.floor(4 * (n / 100) ** (2 / 9));
  const psi = Array.from({ length: 4 }, () => new Array(4).fill(0));
  for (let l = 0; l <= lag; l++) {
    const w = l === 0 ? 1 : 1 - l / (lag + 1);
    for (let t = l; t < n; t++) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const c = (y[t][i] * y[t - l][j]) / n;
      psi[i][j] += w * c;
      if (l > 0) psi[j][i] += w * c;
    }
  }
  let v = 0;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) v += grad[i] * psi[i][j] * grad[j];
  const se = v > 0 ? Math.sqrt(v / n) : null;
  return { diff, se, t: se ? diff / se : null };
}

function maxDrawdown(xs) {
  let peak = 1;
  let g = 1;
  let worst = 0;
  for (const x of xs) {
    g *= 1 + x;
    peak = Math.max(peak, g);
    worst = Math.min(worst, g / peak - 1);
  }
  return worst;
}

function volManaged(months, f, rvPrev, rf, cap) {
  const rows = [];
  let wPrev = null;
  const hist = []; // {f, rv} of earlier months
  const managedSoFar = [];
  const fSoFar = [];
  for (const m of months) {
    const rv = rvPrev(m);
    const fm = f.get(m);
    if (rv == null || !(rv > 0) || fm == null) continue;
    if (hist.length >= 12) {
      const c = sd(hist.map((h) => h.f)) / sd(hist.map((h) => h.f / h.rv));
      const w = cap == null ? c / rv : Math.min(cap, c / rv);
      const cost = wPrev == null ? 0 : 0.0005 * Math.abs(w - wPrev);
      const managed = w * fm - cost;
      let base = null;
      if (managedSoFar.length >= 12) {
        const k = sd(managedSoFar) / sd(fSoFar);
        base = k * fm;
      }
      if (base != null) rows.push({ m, managed, base, w, rf: rf.get(m) ?? 0 });
      managedSoFar.push(managed);
      fSoFar.push(fm);
      wPrev = w;
    }
    hist.push({ f: fm, rv });
  }
  return rows;
}

function sig15() {
  const hash = guard(ID15);
  const daily = frenchTable(zipLines(`${CACHE}history-us-french-F-F_Research_Data_Factors_daily.zip`), null);
  const monthly = frenchTable(zipLines(`${CACHE}history-us-french-F-F_Research_Data_Factors.zip`), null);
  const rv = new Map();
  for (const r of daily.rows) {
    const m = `${r[0].slice(0, 4)}-${r[0].slice(4, 6)}`;
    rv.set(m, (rv.get(m) ?? 0) + (r[1] ?? 0) ** 2);
  }
  const f = new Map(monthly.rows.map((r) => [ym(r[0]), r[1]]));
  const rf = new Map(monthly.rows.map((r) => [ym(r[0]), r[4]]));
  const months = [...f.keys()].filter((m) => m <= "2025-12").sort();
  const prevOf = (m) => addMonths(m, -1);
  const run = (cap, rvPrev = (m) => rv.get(prevOf(m)) ?? null) => volManaged(months, f, rvPrev, rf, cap);
  const half = (rows, from, to) => {
    const rr = rows.filter((r) => r.m >= from && r.m <= to);
    const s = sharpeDiff(rr.map((r) => r.managed), rr.map((r) => r.base));
    const sh = (xs) => (sd(xs) ? (mean(xs) / sd(xs)) * Math.sqrt(12) : null);
    return { from: rr[0]?.m ?? null, to: rr[rr.length - 1]?.m ?? null, months: rr.length, sharpeManaged: r3(sh(rr.map((r) => r.managed))), sharpeBase: r3(sh(rr.map((r) => r.base))), diffMonthly: r6(s.diff), se: r6(s.se), t: r3(s.t), p: r6(pTwo(s.t)), maxDdManaged: r3(maxDrawdown(rr.map((r) => r.managed + r.rf))), maxDdBase: r3(maxDrawdown(rr.map((r) => r.base + r.rf))), meanWeight: r3(mean(rr.map((r) => r.w))) };
  };
  const main = run(1.5);
  const early = half(main, "1927-01", "1975-12");
  const late = half(main, "1976-01", "2025-12");
  const uncapped = run(null);
  const cap2 = run(2);
  const rep = (rows) => ({ early: half(rows, "1927-01", "1975-12"), late: half(rows, "1976-01", "2025-12") });
  // placebo
  const rvMonths = [...rv.keys()].sort();
  let reach = { early: 0, late: 0 };
  let both = 0;
  for (let path = 0; path < 200; path++) {
    const rnd = mulberry32(20261212 + path);
    const pick = new Map();
    const rvPrev = (m) => {
      if (!pick.has(m)) {
        let o;
        do o = rvMonths[Math.floor(rnd() * rvMonths.length)];
        while (o === prevOf(m));
        pick.set(m, rv.get(o));
      }
      return pick.get(m);
    };
    const rows = run(1.5, rvPrev);
    const e = half(rows, "1927-01", "1975-12");
    const l = half(rows, "1976-01", "2025-12");
    if (e.t != null && Math.abs(e.t) > 2) reach.early++;
    if (l.t != null && Math.abs(l.t) > 2) reach.late++;
    if (e.t >= 2 && l.t >= 2) both++;
  }
  const placeboVoid = reach.early / 200 > 0.07 || reach.late / 200 > 0.07 || both / 200 > 0.01;
  const fails = [];
  for (const [nm, h] of [["1927-1975", early], ["1976-2025", late]]) if (!(h.diffMonthly > 0 && h.t != null && h.t >= 2)) fails.push(`${nm}: Sharpe gain ${h.sharpeManaged} against ${h.sharpeBase} a year (monthly difference t ${h.t}; needs above 0 by 2 SE)`);
  const verdict = placeboVoid ? "void" : fails.length ? "did not pass" : "passed";
  const primaryP = early.p != null && late.p != null ? Math.max(early.p, late.p) : null;
  return {
    registerId: ID15,
    status: "scored",
    entrySha256: hash,
    verdict,
    headline: `Holding less stock when last month's swings were high (weight capped at 1.5x, after a 0.05% cost per unit of weight change): ${verdict.toUpperCase()}.`,
    answer: `Sharpe ratio a year, managed against a constant weight with the same volatility: ${early.sharpeManaged} vs ${early.sharpeBase} in 1927-1975 (t ${early.t}), ${late.sharpeManaged} vs ${late.sharpeBase} in 1976-2025 (t ${late.t}).`,
    why: verdict === "passed" ? "Every part of the rule met." : verdict === "void" ? "The placebo reached the void line." : fails.join("; "),
    primaryP: r6(primaryP),
    early,
    late,
    uncapped: rep(uncapped),
    cap2: rep(cap2),
    placebo: { paths: 200, reachEarly: reach.early, reachLate: reach.late, passBoth: both, void: placeboVoid },
    caveats: ["A research index of every US stock, not a fund; SPY costs and tracking are not modelled beyond 0.05% per unit of weight change.", "Leverage up to 1.5x assumes borrowing at the T-bill rate.", "The constant-weight baseline is matched to the managed portfolio's volatility in real time, not over the whole sample."],
  };
}

async function main() {
  const etf = await etfMonthly();
  log(`sector funds read: ${etf.series.size}${etf.refusal ? `; refusal ${etf.refusal}` : ""}`);
  const s02 = sig02(etf);
  log(s02.headline);
  log(s02.answer);
  log(s02.why);
  log("placebo", JSON.stringify(s02.placebo), "etf", JSON.stringify(s02.etfArm));
  const s15 = sig15();
  log(s15.headline);
  log(s15.answer);
  log(s15.why);
  log("placebo", JSON.stringify(s15.placebo));
  const header =
    "// Generated by scripts/backtest-signals-family.mjs. Do not edit by hand.\n" +
    "// Register entries 2026-12-08-sig-02-industry-momentum and 2026-12-08-sig-15-vol-managed-exposure (family signals-2026-12-08).\n" +
    "// Descriptive statistics of past returns. Nothing here is a pick or an instruction. Not advice.\n\n";
  const generatedAt = new Date().toISOString();
  writeFileSync(OUT, `${header}export const sig02Results = ${JSON.stringify({ generatedAt, ...s02 }, null, 1)};\n\nexport const sig15Results = ${JSON.stringify({ generatedAt, ...s15 }, null, 1)};\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
