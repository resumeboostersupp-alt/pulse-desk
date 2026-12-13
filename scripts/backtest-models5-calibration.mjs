// models5 stage A (2026-12-12): does a calibration layer fitted on EARLIER forecasts fix the weather chance?
//
// Register id: 2026-12-12-m5-calibration-weather-history (must exist, unchanged, before scoring).
// Input: the dump written by  M5_WEATHER_DUMP=<file> node scripts/backtest-weather-bias.mjs  (each scored contract's
// corrected chance and whether it settled yes; the registered weather procedure itself is untouched). No network.
//   PULSE_CACHE=/path/to/data/cache node --experimental-strip-types scripts/backtest-models5-calibration.mjs
//
// Walk forward by calendar month: for month M the layer is fitted on every contract dated at least EMBARGO_DAYS
// before the first day of M (a contract's outcome is public the day after its date; the forecast is made up to 3
// days ahead), then applied to M's contracts. Primary: isotonic (pool adjacent violators). Reported: Platt.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isotonicFit, neweyWestT, plattFit } from "../src/lib/harness.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const WORK = `${CACHE}models5/`;
const ID = "2026-12-12-m5-calibration-weather-history";
const OUT = here("../src/lib/models5-calibration-results.ts");
const RULE = { embargoDays: 4, minTrain: 3000, clip: [0.001, 0.999], deciles: 10, minPerDecile: 300, gapBar: 0.04, tBar: 2, lag: 7 };
const r5 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e5) / 1e5);
const log = (...a) => console.log(...a);

if (process.argv[2] === "init") {
  writeOut({ registerId: ID, status: "not yet run", generatedAt: null, verdict: "not yet run", headline: "Written down; not scored yet.", why: null });
  process.exit(0);
}
const entry = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((e) => e.id === ID);
if (!entry) throw new Error(`${ID} is not in research/register.json: register the test before scoring it.`);
mkdirSync(WORK, { recursive: true });
const hash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
const hashFile = `${WORK}register-hash-${ID}.json`;
if (existsSync(hashFile)) { if (JSON.parse(readFileSync(hashFile, "utf8")).hash !== hash) throw new Error(`${ID}: the register entry changed after its first scoring run.`); }
else writeFileSync(hashFile, JSON.stringify({ id: ID, hash, at: new Date().toISOString() }));

function writeOut(res) {
  writeFileSync(OUT, `// Written by scripts/backtest-models5-calibration.mjs. Do not edit by hand: re-run the script.
// models5 stage A: a calibration layer for the weather chance, scored walk-forward on history.
export type M5Decile = { n: number; said: number | null; happened: number | null; gap: number | null };
export type M5Gain = { dates: number; mean: number | null; t: number | null };
export type M5CalBlock = { n: number; from: string; to: string; brier: Record<string, number | null>; logLoss: Record<string, number | null>; isoGain: { brier: M5Gain; logLoss: M5Gain }; plattGain: { brier: M5Gain; logLoss: M5Gain } };
export type M5Calibration = { registerId: string; status: "scored" | "not yet run"; generatedAt: string | null; verdict: string; headline: string; why: string | null; rule?: Record<string, unknown>; parts?: Record<string, boolean>; whole?: M5CalBlock; halves?: M5CalBlock[]; deciles?: Record<string, M5Decile[]>; high?: { n: number; rawSaid: number | null; isoSaid: number | null; happened: number | null } | null; refits?: Array<{ month: string; train: number; through: string; steps: number; plattA: number | null; plattB: number | null }>; layer?: { fittedThrough: string; n: number; knots: Array<number | null>; values: Array<number | null> } };

export const m5Weather: M5Calibration = ${JSON.stringify(res)};
`);
}
const dumpPath = process.env.M5_WEATHER_DUMP ?? `${WORK}weather-dump.json`;
const dump = JSON.parse(readFileSync(dumpPath, "utf8"));
const rows = dump.rows.map(([date, station, ticker, p, y]) => ({ date, station, ticker, p, y })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
log(`${ID}: ${rows.length.toLocaleString("en-US")} contracts, ${rows[0].date} to ${rows.at(-1).date}.`);

// The entry's kill rule: the dump must be the registered weather run's own scored contracts.
const registeredCount = (await import("../src/lib/weather-bias-results.ts")).weatherBias?.data?.scoredContracts ?? null;
if (registeredCount !== rows.length) {
  writeOut({ registerId: ID, status: "scored", generatedAt: new Date().toISOString(), verdict: "void", headline: `The dump holds ${rows.length} contracts; the registered weather run scored ${registeredCount}. Nothing was scored.`, why: null });
  log("VOID: contract counts differ.");
  process.exit(0);
}
const clip = (p) => Math.min(RULE.clip[1], Math.max(RULE.clip[0], p));
const addDays = (d, k) => new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400000).toISOString().slice(0, 10);
const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))];
const scored = [];
const refits = [];
for (const m of months) {
  const cut = addDays(`${m}-01`, -RULE.embargoDays);
  const train = rows.filter((r) => r.date <= cut);
  if (train.length < RULE.minTrain) continue;
  const iso = isotonicFit(train.map((r) => r.p), train.map((r) => r.y));
  const platt = plattFit(train.map((r) => r.p), train.map((r) => r.y));
  refits.push({ month: m, train: train.length, through: cut, steps: iso.values.length, plattA: r5(platt.a), plattB: r5(platt.b) });
  for (const r of rows) if (r.date.slice(0, 7) === m) scored.push({ ...r, iso: clip(iso.apply(r.p)), platt: clip(platt.apply(r.p)), raw: clip(r.p) });
}
if (scored.length < 2000) {
  writeOut({ registerId: ID, status: "scored", generatedAt: new Date().toISOString(), verdict: "too few to tell", headline: `Only ${scored.length} contracts could be scored after the first fit.`, why: null });
  process.exit(0);
}
const brier = (p, y) => (p - y) ** 2;
const ll = (p, y) => -(y ? Math.log(p) : Math.log(1 - p));
// One unit per calendar date (contracts of a day share the weather), Newey-West over dates.
function gain(list, key, fn) {
  const by = new Map();
  for (const r of list) { const a = by.get(r.date) ?? { s: 0, n: 0 }; a.s += fn(r.raw, r.y) - fn(r[key], r.y); a.n++; by.set(r.date, a); }
  const xs = [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, a]) => a.s / a.n);
  const nw = neweyWestT(xs, RULE.lag);
  return { dates: xs.length, mean: r5(nw.mean), t: r5(nw.t) };
}
function deciles(list, key) {
  const s = [...list].sort((a, b) => a[key] - b[key]);
  const out = [];
  for (let d = 0; d < RULE.deciles; d++) {
    const part = s.slice(Math.floor((d * s.length) / RULE.deciles), Math.floor(((d + 1) * s.length) / RULE.deciles));
    const said = part.reduce((a, r) => a + r[key], 0) / part.length, happened = part.reduce((a, r) => a + r.y, 0) / part.length;
    out.push({ n: part.length, said: r5(said), happened: r5(happened), gap: r5(happened - said) });
  }
  return out;
}
const worst = (d) => Math.max(...d.filter((x) => x.n >= RULE.minPerDecile).map((x) => Math.abs(x.gap)));
const dates = [...new Set(scored.map((r) => r.date))];
const mid = dates[Math.floor(dates.length / 2)];
const halves = [scored.filter((r) => r.date < mid), scored.filter((r) => r.date >= mid)];
const mean = (list, f) => list.reduce((a, r) => a + f(r), 0) / list.length;
const block = (list) => ({
  n: list.length, from: list[0].date, to: list.at(-1).date,
  brier: { raw: r5(mean(list, (r) => brier(r.raw, r.y))), iso: r5(mean(list, (r) => brier(r.iso, r.y))), platt: r5(mean(list, (r) => brier(r.platt, r.y))) },
  logLoss: { raw: r5(mean(list, (r) => ll(r.raw, r.y))), iso: r5(mean(list, (r) => ll(r.iso, r.y))), platt: r5(mean(list, (r) => ll(r.platt, r.y))) },
  isoGain: { brier: gain(list, "iso", brier), logLoss: gain(list, "iso", ll) },
  plattGain: { brier: gain(list, "platt", brier), logLoss: gain(list, "platt", ll) },
});
const whole = block(scored);
const H = halves.map(block);
const dec = { raw: deciles(scored, "raw"), iso: deciles(scored, "iso"), platt: deciles(scored, "platt") };
// The fault the layer is for: forecasts the raw model put above 40 in 100.
const high = scored.filter((r) => r.raw >= 0.4);
const highBlock = high.length ? { n: high.length, rawSaid: r5(mean(high, (r) => r.raw)), isoSaid: r5(mean(high, (r) => r.iso)), happened: r5(mean(high, (r) => r.y)) } : null;
const parts = {
  brierGain: whole.isoGain.brier.mean > 0 && whole.isoGain.brier.t >= RULE.tBar,
  bothHalves: H.every((h) => h.isoGain.brier.mean > 0),
  decileGap: worst(dec.iso) <= RULE.gapBar,
  logLossNotWorse: whole.isoGain.logLoss.mean >= 0,
};
const verdict = Object.values(parts).every(Boolean) ? "passed" : parts.brierGain && parts.bothHalves ? "passed in part" : "did not pass";
// The layer a page would use: fitted on every contract in the dump (through the last scored date).
const final = isotonicFit(rows.map((r) => r.p), rows.map((r) => r.y));
const pct = (x) => (x * 100).toFixed(1);
const res = {
  registerId: ID, status: "scored", generatedAt: new Date().toISOString(), verdict,
  headline: `${scored.length.toLocaleString("en-US")} weather contracts scored after ${refits.length} monthly fits (${whole.from} to ${whole.to}). Miss score (Brier) ${whole.brier.raw} as issued, ${whole.brier.iso} with the layer (gain t ${whole.isoGain.brier.t}; halves ${H.map((h) => h.isoGain.brier.mean).join(" and ")}). Widest tenth gap ${pct(worst(dec.raw))} points as issued, ${pct(worst(dec.iso))} with the layer.${highBlock ? ` Forecasts issued at 40 in 100 or more (${highBlock.n}): said ${pct(highBlock.rawSaid)}, with the layer ${pct(highBlock.isoSaid)}, happened ${pct(highBlock.happened)}.` : ""}`,
  why: "Each layer was fitted only on contracts dated at least 4 days before the month it was applied to. Contracts of one day share the weather, so the error bars count days, not contracts. The layer changes each bracket's chance on its own: a day's brackets no longer add up to exactly 100.",
  rule: RULE, parts, whole, halves: H, deciles: dec, high: highBlock, refits,
  layer: { fittedThrough: rows.at(-1).date, n: rows.length, knots: final.knots.map(r5), values: final.values.map(r5) },
};
log(`\n${verdict}\n  ${res.headline}\n  parts ${JSON.stringify(parts)}`);
for (const k of ["raw", "iso"]) log(`  ${k}: ${dec[k].map((d) => `${pct(d.said)}->${pct(d.happened)} (${d.n})`).join("; ")}`);
writeFileSync(`${WORK}calibration-results.json`, JSON.stringify(res));
writeOut(res);
log("Wrote src/lib/models5-calibration-results.ts");
