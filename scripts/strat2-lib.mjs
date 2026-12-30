// strat2: the stored files behind the bond lines, read from the project's own cache outside the repository. No request is made.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cashOf, LAST, linesOf, parseH15 } from "../src/lib/strat2/line.ts";
import { against, byMonth, daily, gap, inStep, monthly, pairStat } from "../src/lib/strat2/check.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
export const cacheDir = () => (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const text = (p) => readFileSync(cacheDir() + p, "utf8");
const clocks = new Map(), dayIn = (sec, zone) => { let f = clocks.get(zone); if (!f) clocks.set(zone, (f = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }))); return f.format(new Date(sec * 1000)); };
/** A kept Yahoo chart as [day, value], to LAST. */
export function chart(p, adjusted = true) {
  const j = JSON.parse(text(p));
  if (Array.isArray(j)) return j.filter((x) => x[1] > 0 && x[0] <= LAST).map((x) => [x[0], x[1]]);
  const r = j.chart ? j.chart.result[0] : j, v = adjusted ? r.indicators.adjclose[0].adjclose : r.indicators.quote[0].close;
  return [...new Map(r.timestamp.flatMap((t, i) => (v[i] == null ? [] : [[dayIn(t, r.meta.exchangeTimezoneName), v[i]]])))].filter((x) => x[0] <= LAST).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
/** A fund's worth with each payment spread evenly over the days since the last one; one of 1% of the price or more stays on its day. */
export function spreadInterest(p) {
  const j = JSON.parse(text(p)), r = j.chart ? j.chart.result[0] : j, zone = r.meta.exchangeTimezoneName, close = chart(p, false), n = (d) => Date.parse(d) / 86_400_000;
  return spread(close, Object.values(r.events.dividends).map((x) => [dayIn(x.date, zone), x.amount]).sort((a, b) => (a[0] < b[0] ? -1 : 1)), n);
}
export function spread(close, paid, n = (d) => Date.parse(d) / 86_400_000) {
  const out = [[close[0][0], 100]]; let last = close[0][0];
  const parts = paid.filter((x) => x[0] > close[0][0]).map(([d, amount]) => { const x = { from: last, to: d, amount }; last = d; return x; });
  for (let i = 1; i < close.length; i++) {
    const [d, c] = close[i], [e, q] = close[i - 1]; let got = 0;
    for (const x of parts) { if (x.amount >= 0.01 * q) { if (x.to > e && x.to <= d) got += x.amount; continue; } const days = Math.min(n(d), n(x.to)) - Math.max(n(e), n(x.from)); if (days > 0) got += (x.amount * days) / (n(x.to) - n(x.from)); }
    out.push([d, (out[i - 1][1] * (c + got)) / q]);
  }
  return out;
}
export function readLines() {
  const rows = parseH15(text("strat2/h15-tcm-2026-12-30.csv")), lines = linesOf(rows);
  return { rows, lines, cash: cashOf(lines.days, chart("history-us-yahoo-IRX-from1927.json", false)) };
}
export function treasuryRows() {
  const out = new Map();
  for (const f of ["1990-2023", "2024", "2025", "2026"]) {
    const [head, ...body] = text(`mortgage-treasury/par-yield-curve-rates-${f}.csv`).trim().split(/\r?\n/).map((l) => l.split(",").map((x) => x.trim().replace(/"/g, "")));
    for (const r of body) { const [m, d, y] = r[0].split("/"), at = {}; head.forEach((h, i) => { const n = /^(\d+) yr$/i.exec(h); if (n && r[i]) at[n[1]] = Number(r[i]); }); out.set(`${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`, at); }
  }
  return out;
}
export function checkOf({ rows, lines, cash }) {
  const long = { must: 20, with: 30, may: true }, W = ["2002-08", "2026-11"], C = (s) => chart(`xasset-yahoo-${s}.json`), simple = (p, fee) => ({ months: p.length, corr: pairStat(p.map((x) => x.line), p.map((x) => x.fund)).corr, gap: gap(p, fee) });
  const shy = [...byMonth(lines, { must: 2 }, chart("entry-spread-yahoo-SHY.json"), W[0], "2006-12"), ...monthly(lines, { must: 2 }, chart("entry-oc-yahoo-SHY.json"), "2007-01", W[1])];
  const cashLines = { days: lines.days, gain: { 2: cash.map((c, i) => (i ? c / cash[i - 1] - 1 : null)) } }, bil = monthly(cashLines, { must: 2 }, chart("below-line-swing-yahoo-BIL.json"), "2007-07", W[1]);
  const [head, ...gw] = text("history-pred-goyal-welch-2024-monthly.csv").trim().split(/\r?\n/).map((l) => l.split(",")), at = head.indexOf("ltr"); let level = 1;
  const ltr = gw.flatMap((r) => { const x = Number(r[at]); if (!Number.isFinite(x)) return []; level *= 1 + x; return [[`${r[0].slice(0, 4)}-${r[0].slice(4, 6)}-15`, level]]; });
  const V = C("VUSTX"), B = ["1986-06", "2002-07"], tsy = treasuryRows(), yields = {};
  for (const n of [2, 5, 7, 10, 20, 30]) { const x = { both: 0, same: 0, apart: [] }; for (const r of rows) { const a = r.y[n], b = tsy.get(r.day)?.[n]; if (a === undefined || b === undefined) continue; x.both++; if (Math.abs(a - b) <= 0.011) x.same++; else x.apart.push(r.day); } yields[n] = x; }
  return {
    funds: { SHY: against(shy, 0.15), VFITX: against(monthly(lines, { must: 5 }, C("VFITX"), ...W), 0.2), IEF: against(monthly(lines, { must: 7, with: 10 }, C("IEF"), ...W), 0.15), TLT: against(monthly(lines, long, C("TLT"), ...W), 0.15) },
    tltDaily: inStep(daily(lines, long, C("TLT"), ...W)), cash: { months: bil.length, gap: gap(bil, 0.1354) },
    before: { vustx: { ...simple(monthly(lines, { must: "long" }, V, ...B), 0.2), ...inStep(daily(lines, { must: "long" }, V, ...B)) }, goyal: simple(byMonth(lines, { must: "long" }, ltr, "1962-02", "1986-05"), 0), vfitx: simple(monthly(lines, { must: 5 }, C("VFITX"), "1991-11", B[1]), 0.2) },
    yields,
  };
}
/** The second program's answer: lines or check from line.py, batch from batch.py. */
export function second(mode) {
  const r = spawnSync("python3", ["-I", here(`../research/strat2/second/${mode === "batch" ? "batch" : "line"}.py`), mode, cacheDir()], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 300_000 });
  if (r.status !== 0) throw new Error(`the second program stopped: ${r.error ?? r.stderr.slice(-2000)}`);
  return JSON.parse(r.stdout);
}
/** Every number of one that differs from the other's by more than one part in a thousand million, far inside the bar of one in a million (or is on one side only). */
export function apart(a, b, at = "") {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)) ? [] : [`${at}: ${a} against ${b}`];
  if (a && b && typeof a === "object" && typeof b === "object") return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => apart(a[k], b[k], `${at}/${k}`));
  return (a ?? null) === (b ?? null) ? [] : [`${at}: ${JSON.stringify(a)} against ${JSON.stringify(b)}`];
}
