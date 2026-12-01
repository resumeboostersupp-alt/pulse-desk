// The closing test for stock picking: eight published signals that are not
// another sort on price or on an accounting ratio, on data with no company
// missing.
//
//   npm run backtest:signals
//
// Everything that could be chosen was fixed in research/register.json and
// committed before this script first ran: the eight signals, the tenth each
// favors, the yardstick, the cost and the pass rule. This script reads that
// file and refuses to run if the data is not laid out the way it assumes.
//
// Data: Open Source Asset Pricing (Chen and Zimmermann), release 2026.10,
// uniform tenths in both weightings, built from CRSP with delisting returns.
// The two files are about 25 MB each and are kept in data/cache.
// Writes src/lib/signal-results.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const register = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === (process.argv[2] ?? "2026-11-30-published-signals"));
// A second registered list can be scored by the same code: `node scripts/backtest-signals.mjs <register id>`.
const SECOND = register && register.id !== "2026-11-30-published-signals";
if (!register) throw new Error("The registered test is missing from research/register.json.");
const SIGNALS = register.signals;
const RELEASE = "https://huggingface.co/datasets/OpenSourceAP/CrossSection/resolve/Data-Release-2026.10/Portfolios/Full%20Sets%20Alt/";
const FROM = "2001-02";
const COSTS = [0.0025, 0.005, 0.01];
const PASS_COST = 0.005;

const cacheDir = here("../data/cache/");
if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
async function tenths(name) {
  const path = `${cacheDir}${name}.parquet`;
  if (!existsSync(path)) {
    const res = await fetch(`${RELEASE}${name}.parquet`, { signal: AbortSignal.timeout(180000) });
    if (!res.ok) throw new Error(`The release answered ${res.status} for ${name}.`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  const rows = await parquetReadObjects({ file: await asyncBufferFromFile(path), compressors, columns: ["signalname", "port", "date", "ret", "signallag"] });
  // signal -> month -> ten returns as fractions, and the average signal value in each tenth.
  const out = new Map();
  const wanted = new Set(SIGNALS.map((s) => s.id));
  for (const row of rows) {
    if (!wanted.has(row.signalname) || row.port === "LS" || row.ret == null) continue;
    const month = new Date(row.date).toISOString().slice(0, 7);
    const k = Number(row.port) - 1;
    if (!(k >= 0 && k < 10)) throw new Error(`Unexpected portfolio label: ${row.port}`);
    if (!out.has(row.signalname)) out.set(row.signalname, { months: new Map(), level: Array.from({ length: 10 }, () => ({ sum: 0, n: 0 })) });
    const entry = out.get(row.signalname);
    if (!entry.months.has(month)) entry.months.set(month, new Array(10).fill(null));
    entry.months.get(month)[k] = row.ret / 100;
    if (row.signallag != null && Number.isFinite(row.signallag)) {
      entry.level[k].sum += row.signallag;
      entry.level[k].n += 1;
    }
  }
  return out;
}

/** The size-weighted market's monthly return (French's market less bills, plus bills), as fractions by month. */
async function marketReturns() {
  const res = await fetch("https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_CSV.zip", { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`The data library answered ${res.status}.`);
  const zip = Buffer.from(await res.arrayBuffer());
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const central = zip.readUInt32LE(end + 16);
  const method = zip.readUInt16LE(central + 10);
  const packed = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const body = zip.subarray(dataAt, dataAt + packed);
  const lines = (method === 8 ? inflateRawSync(body) : body).toString("latin1").split(/\r?\n/);
  const head = lines.findIndex((line) => /Mkt-RF/.test(line));
  const cols = lines[head].split(",").map((c) => c.trim());
  const mkt = cols.indexOf("Mkt-RF");
  const rf = cols.indexOf("RF");
  const out = new Map();
  for (let i = head + 1; i < lines.length; i++) {
    const cells = lines[i].split(",").map((c) => c.trim());
    if (!/^\d{6}$/.test(cells[0])) break;
    out.set(`${cells[0].slice(0, 4)}-${cells[0].slice(4)}`, (Number(cells[mkt]) + Number(cells[rf])) / 100);
  }
  return out;
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const stretch = (gaps) => {
  const m = mean(gaps);
  const variance = gaps.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, gaps.length - 1);
  const se = Math.sqrt(variance / Math.max(1, gaps.length));
  // `needed` is the monthly gap that would have reached two standard errors: the smallest edge this half could have shown.
  return { months: gaps.length, gap: m, t: se > 0 ? m / se : 0, needed: 2 * se };
};
const yearly = (returns) => returns.reduce((level, r) => level * (1 + r), 1) ** (12 / Math.max(1, returns.length)) - 1;

const [vw, ew, market] = [await tenths("PredictorAltPorts_DecilesVW"), await tenths("PredictorAltPorts_DecilesEW"), await marketReturns()];

// The registered assumption: the tenth numbered 10 holds the highest signal values. If not, stop rather than choose.
for (const s of SIGNALS) {
  const level = vw.get(s.id)?.level;
  if (!level) throw new Error(`${s.id} is not in the release.`);
  const lo = level[0].n ? level[0].sum / level[0].n : NaN;
  const hi = level[9].n ? level[9].sum / level[9].n : NaN;
  if (!(hi > lo)) throw new Error(`${s.id}: the tenth numbered 10 does not hold the highest signal values (${lo} vs ${hi}). The registered test assumed it does.`);
}

/** One signal in one weighting: the favored tenth against its yardstick over the months both exist, from `from`. */
function score(series, yardstick, from) {
  const months = [...series.keys()].filter((m) => m >= from && series.get(m)[9] != null && yardstick(m) != null).sort();
  const top = months.map((m) => series.get(m)[9]);
  const base = months.map((m) => yardstick(m));
  const gaps = top.map((r, k) => r - base[k]);
  const half = Math.floor(months.length / 2);
  const first = stretch(gaps.slice(0, half));
  const second = stretch(gaps.slice(half));
  return { from: months[0], to: months.at(-1), months: months.length, split: months[half], first, second, recent: stretch(gaps.slice(-60)), passes: first.t >= 2 && second.t >= 2, topYearly: yearly(top), baseYearly: yearly(base), gaps, top, base, monthsList: months };
}
const netOf = (scored, turnover, cost) => {
  const gaps = scored.gaps.map((g) => g - turnover * cost);
  const half = Math.floor(gaps.length / 2);
  const first = stretch(gaps.slice(0, half));
  const second = stretch(gaps.slice(half));
  return { cost, first, second, passes: first.t >= 2 && second.t >= 2 };
};
const slim = ({ gaps, top, base, monthsList, ...rest }) => rest;

// The placebo of the registered test: a tenth picked at random each month cannot hold information, so it must not pass.
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
function placebo(series, yardstick, from, seed) {
  const random = seeded(seed);
  const months = [...series.keys()].filter((m) => m >= from && series.get(m).every((r) => r != null) && yardstick(m) != null).sort();
  const gaps = months.map((m) => series.get(m)[Math.floor(random() * 10)] - yardstick(m));
  const half = Math.floor(gaps.length / 2);
  const first = stretch(gaps.slice(0, half));
  const second = stretch(gaps.slice(half));
  return { firstT: first.t, secondT: second.t, passes: first.t >= 2 && second.t >= 2 };
}

const results = [];
const shams = [];
const partsVW = [];
const partsEW = [];
for (const s of SIGNALS) {
  const v = vw.get(s.id).months;
  const e = ew.get(s.id)?.months;
  if (!e) throw new Error(`${s.id} is missing from the equal-weighted file.`);
  const sized = score(v, (m) => market.get(m) ?? null, FROM);
  const sham = placebo(v, (m) => market.get(m) ?? null, FROM, 1000 + SIGNALS.indexOf(s));
  const equal = score(e, (m) => (e.get(m).every((x) => x != null) ? mean(e.get(m)) : null), FROM);
  const everSized = score(v, (m) => market.get(m) ?? null, "0000-00");
  shams.push({ id: s.id, ...sham });
  partsVW.push(sized);
  partsEW.push(equal);
  results.push({
    id: s.id,
    what: s.what,
    turnover: s.turnoverPerMonth,
    sized: { ...slim(sized), net: sized.passes ? COSTS.map((c) => netOf(sized, s.turnoverPerMonth, c)) : [] },
    equal: { ...slim(equal), net: equal.passes ? COSTS.map((c) => netOf(equal, s.turnoverPerMonth, c)) : [] },
    wholeRecord: { from: everSized.from, to: everSized.to, first: everSized.first, second: everSized.second, passes: everSized.passes },
  });
}

// The composite: the plain average of the eight favored tenths each month, against the same yardstick averaged the same way.
function composite(parts) {
  const months = [...new Set(parts.flatMap((p) => p.monthsList))].sort();
  const series = new Map();
  const base = new Map();
  for (const m of months) {
    const tops = [];
    const bases = [];
    for (const p of parts) {
      const k = p.monthsList.indexOf(m);
      if (k >= 0) {
        tops.push(p.top[k]);
        bases.push(p.base[k]);
      }
    }
    if (tops.length >= 4) {
      const ten = new Array(10).fill(null);
      ten[9] = mean(tops);
      series.set(m, ten);
      base.set(m, mean(bases));
    }
  }
  return score(series, (m) => base.get(m) ?? null, FROM);
}
const compSized = composite(partsVW);
const compEqual = composite(partsEW);
const avgTurnover = mean(SIGNALS.map((s) => s.turnoverPerMonth));
const compositeRow = {
  id: "composite",
  what: register.composite,
  turnover: avgTurnover,
  sized: { ...slim(compSized), net: compSized.passes ? COSTS.map((c) => netOf(compSized, avgTurnover, c)) : [] },
  equal: { ...slim(compEqual), net: compEqual.passes ? COSTS.map((c) => netOf(compEqual, avgTurnover, c)) : [] },
  wholeRecord: null,
};

const all = [...results, compositeRow];
const verdictOf = (row) => {
  const usable = row.sized.net.find((n) => n.cost === PASS_COST)?.passes === true;
  if (usable) return "usable";
  const real = row.sized.passes || row.equal.passes;
  return real ? "real but not usable" : "no edge seen";
};
for (const row of all) row.verdict = verdictOf(row);

const out = {
  generatedAt: new Date().toISOString(),
  registered: register.registered,
  registerId: register.id,
  source: "Open Source Asset Pricing, release 2026.10 (Chen and Zimmermann), uniform tenths",
  from: FROM,
  to: results[0].sized.to,
  passCost: PASS_COST,
  // Stock rules scored on complete data before this test, so the reader knows how many tries there have been.
  earlierTries: register.earlierTries ?? 15,
  rows: all,
  usable: all.filter((row) => row.verdict === "usable").map((row) => row.id),
  real: all.filter((row) => row.verdict === "real but not usable").map((row) => row.id),
};
const header = `// Generated by \`npm run backtest:signals\` (scripts/backtest-signals.mjs). Do not edit by hand.
export type SignalStretch = { months: number; gap: number; t: number; needed: number };
export type SignalNet = { cost: number; first: SignalStretch; second: SignalStretch; passes: boolean };
/** The first and last month and the split are absent when the signal had no readable months in that weighting. */
export type SignalSide = { from?: string; to?: string; months: number; split?: string; first: SignalStretch; second: SignalStretch; recent: SignalStretch; passes: boolean; topYearly: number; baseYearly: number; net: SignalNet[] };
export type SignalRow = { id: string; what: string; turnover: number; sized: SignalSide; equal: SignalSide; wholeRecord: { from: string; to: string; first: SignalStretch; second: SignalStretch; passes: boolean } | null; verdict: "usable" | "real but not usable" | "no edge seen" };

export const signalResults: { generatedAt: string; registered: string; registerId: string; source: string; from: string; to: string; passCost: number; earlierTries: number; rows: SignalRow[]; usable: string[]; real: string[] } = `;
const target = here(SECOND ? "../src/lib/short-signal-results.ts" : "../src/lib/signal-results.ts");
const secondHeader = `// Generated by \`npm run backtest:shortsignals\` (scripts/backtest-signals.mjs ${register.id}). Do not edit by hand.
import type { SignalRow } from "./signal-results.ts";

export const shortSignalResults: { generatedAt: string; registered: string; registerId: string; source: string; from: string; to: string; passCost: number; earlierTries: number; rows: SignalRow[]; usable: string[]; real: string[]; placebo: Array<{ id: string; firstT: number; secondT: number; passes: boolean }>; placeboClean: boolean } = `;
if (SECOND) {
  out.placebo = shams;
  out.placeboClean = shams.every((x) => !x.passes);
  if (!out.placeboClean) {
    out.usable = [];
    out.real = [];
  }
}
writeFileSync(target, `${SECOND ? secondHeader : header}${JSON.stringify(out)};\n`);
if (SECOND) console.log(`Placebo (a random tenth each month), t in each half: ${shams.map((x) => `${x.id} ${x.firstT.toFixed(1)}/${x.secondT.toFixed(1)}`).join("  ")}  -> ${out.placeboClean ? "clean" : "FAULTY MEASURE: no pass is reported"}`);

const pc = (x, d = 2) => `${x >= 0 ? "+" : "-"}${Math.abs(100 * x).toFixed(d)}%`.padStart(7);
console.log(`Registered ${register.registered}. ${FROM} to ${out.to}. Favored tenth minus its yardstick, per month, gross of cost: first half, second half (t), and the gap each half needed.\n`);
for (const row of all) {
  const side = (s) => `${pc(s.first.gap)} (${s.first.t.toFixed(1)}; needed ${pc(s.first.needed)})  ${pc(s.second.gap)} (${s.second.t.toFixed(1)}; needed ${pc(s.second.needed)})  ${s.passes ? "PASS gross" : "no"}`;
  console.log(`${row.id.padEnd(19)} by size: ${side(row.sized)}`);
  console.log(`${"".padEnd(19)} equal:   ${side(row.equal)}   -> ${row.verdict}`);
  for (const n of [...row.sized.net.map((x) => ["by size", x]), ...row.equal.net.map((x) => ["equal", x])]) console.log(`${"".padEnd(21)}${n[0]} net of ${(n[1].cost * 100).toFixed(2)}% a round trip: ${pc(n[1].first.gap)} (${n[1].first.t.toFixed(1)})  ${pc(n[1].second.gap)} (${n[1].second.t.toFixed(1)})  ${n[1].passes ? "pass" : "fail"}`);
}
console.log(`\nUsable: ${out.usable.join(", ") || "none"}. Real but not usable: ${out.real.join(", ") || "none"}.`);
console.log(`Wrote ${target}`);
