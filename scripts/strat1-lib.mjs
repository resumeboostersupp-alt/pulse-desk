// strat1: stored charts of coins, currencies and commodities as worlds for the closes bench (rules: the last sections of
// research/strat1/closes-rules.md), made-up worlds full of trouble, and the second program. The charts are read from the
// project's own cache, outside the repository, and stay there. No request is made.
import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CLOSES } from "../src/lib/buytest/closes.ts";
import { lots } from "../src/lib/buytest/worlds.ts";
import { breakoutForwardList } from "../src/lib/breakout-forward-list.ts";
import { rollWindows } from "../src/lib/futures-roll.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
export const DAY = 86_400_000, HOUR = 3_600_000;
/** The oldest open test began on 2026-12-02: no close after this day is used. */
export const LAST = "2026-12-01";
export const cacheDir = () => (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
export const MAJORS = ["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDJPY", "USDCAD", "USDCHF"];
export const CROSSES = ["EURGBP", "EURJPY", "GBPJPY", "EURCHF", "AUDJPY", "EURAUD", "EURCAD", "GBPCHF", "CADJPY", "CHFJPY", "AUDNZD", "NZDJPY", "GBPAUD", "EURNZD", "AUDCAD", "GBPCAD"];
/** Futures and the fund that holds the metal itself or the futures. */
export const FUND_OF = { "GC=F": "GLD", "SI=F": "SLV", "PL=F": "PPLT", "HG=F": "CPER", "CL=F": "USO", "NG=F": "UNG", "ZC=F": "CORN", "ZW=F": "WEAT" };

const dateIn = new Map();
const dayOf = (sec, zone) => { let f = dateIn.get(zone); if (!f) dateIn.set(zone, (f = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }))); return f.format(new Date(sec * 1000)); };
/** One kept Yahoo daily chart as [day, close], by the exchange's own date. The newest bar was still running when it was fetched. */
export function yahoo(path, adjusted = false) {
  const r = JSON.parse(readFileSync(path, "utf8")).chart.result[0], px = adjusted ? r.indicators.adjclose[0].adjclose : r.indicators.quote[0].close, by = new Map();
  r.timestamp.slice(0, -1).forEach((t, i) => { if (px[i] > 0) by.set(dayOf(t, r.meta.exchangeTimezoneName), px[i]); });
  return [...by].filter(([d]) => d <= LAST).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
/** A currency's price at the END of each day: the open of the next weekday's bar (2026-12-30-audit32-price-clock-rule). Its own close is from the start. */
export function dayEnds(path) {
  const r = JSON.parse(readFileSync(path, "utf8")).chart.result[0], open = r.indicators.quote[0].open, by = new Map();
  r.timestamp.forEach((t, i) => { const d = dayOf(t, r.meta.exchangeTimezoneName); if (open[i] > 0 && weekday(d)) by.set(d, open[i]); });
  const next = (d) => { let t = Date.parse(d); do t += DAY; while (!weekday(new Date(t).toISOString().slice(0, 10))); return new Date(t).toISOString().slice(0, 10); };
  return [...by.keys()].sort().filter((d) => d <= LAST && by.has(next(d))).map((d) => [d, by.get(next(d))]);
}
const weekday = (d) => ![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
const clocks = new Map();
/** The moment `hour` o'clock strikes in a zone on a day. */
export function strike(day, hour, zone) {
  let f = clocks.get(zone);
  if (!f) clocks.set(zone, (f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })));
  const guess = Date.parse(`${day}T00:00:00Z`) + hour * HOUR, off = (ms) => { const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms; };
  return guess - off(guess - off(guess));
}
const closing = { coin: (d) => Date.parse(`${d}T00:00:00Z`) + DAY, currency: (d) => strike(d, 24, "Europe/London"), commodity: (d) => strike(d, 11.5, "America/New_York") };
/** The clock of the registered check (2026-12-30-strat1-closes-bench-check): a future's settlement taken as known at 17:00 only. */
const checked = { ...closing, commodity: (d) => strike(d, 17, "America/New_York") };

/** Lines of [day, close] by name on one calendar. `dates`: the calendar's days, for a reader. */
export function worldOf(kind, lines, costs, cash = null, windowsOf = () => null, clock = closing) {
  const all = [...new Set(Object.values(lines).flatMap((l) => l.map((r) => r[0])))].sort(), dates = [];
  if (kind === "commodity") dates.push(...all);
  else for (let t = Date.parse(all[0]); t <= Date.parse(all.at(-1)); t += DAY) { const d = new Date(t).toISOString().slice(0, 10); if (kind === "coin" || weekday(d)) dates.push(d); }
  const at = new Map(dates.map((d, i) => [d, i])), firstFrom = (d) => { let lo = 0, hi = dates.length; while (lo < hi) { const m = (lo + hi) >> 1; if (dates[m] < d) lo = m + 1; else hi = m; } return lo; };
  let k = -1;
  const kept = cash && dates.map((d) => { while (k + 1 < cash.length && cash[k + 1][0] <= d) k++; return k < 0 ? null : cash[k][1]; });
  const names = Object.fromEntries(Object.entries(lines).map(([s, twice]) => {
    // a day a file holds twice is one day: its last row stands (a slip found after the first scoring; research/strat1/audit.md)
    const l = [...new Map(twice)], w = windowsOf(s, dates);
    return [s, { cost: costs(s), ended: false, doubts: [], front: null, contracts: null, rows: l.filter((r) => at.has(r[0])).map(([d, c]) => [at.get(d), c]), windows: w && w.map((x) => [firstFrom(x.from), firstFrom(`${x.to}~`) - 1]).filter(([a, b]) => a <= b) }];
  }));
  return { dates, world: { kind, days: dates.map(clock[kind]), asOf: dates.length - 1, cash: kept, names } };
}
const bills = () => JSON.parse(readFileSync(cacheDir() + "below-line-swing-yahoo-BIL.json", "utf8")).filter((x) => x[1] > 0);

const storedOn = (clock, ends) => ({
  /** The site's 28 large coins, Yahoo's daily closes. */
  coins: () => worldOf("coin", Object.fromEntries(breakoutForwardList.markets.filter((x) => x[3] === "crypto").map(([id, y]) => [id, yahoo(`${cacheDir()}breakout/yahoo-${y}.json`)])), () => CLOSES.cost.coin, bills()),
  /** Coinbase's own daily candles, larger and smaller coins. */
  "coins on Coinbase": () => {
    const large = new Set(breakoutForwardList.markets.filter((x) => x[3] === "crypto").map((x) => x[0]));
    const lines = Object.fromEntries(readdirSync(cacheDir() + "models4").filter((f) => /^coinbase-.*\.json$/.test(f)).sort().map((f) => { const j = JSON.parse(readFileSync(`${cacheDir()}models4/${f}`, "utf8")); return [`${j.coin}-USD`, j.candles.slice().sort((a, b) => a[0] - b[0]).slice(0, -1).map((c) => [new Date(c[0] * 1000).toISOString().slice(0, 10), c[4]]).filter((r) => r[1] > 0 && r[0] <= LAST)]; }).filter((x) => x[1].length));
    return worldOf("coin", lines, (s) => (large.has(s) ? CLOSES.cost.coin : CLOSES.cost["small coin"]), bills());
  },
  /** Seven majors and sixteen pairs worked out from them. */
  currencies: () => {
    const raw = Object.fromEntries(MAJORS.map((p) => [p, ends(`${cacheDir()}entry-oc-yahoo-${p === "USDJPY" ? "JPY" : p}=X.json`).filter((r) => weekday(r[0]))]));
    const usd = (cur) => new Map((raw[`${cur}USD`] ?? raw[`USD${cur}`]).map(([d, c]) => [d, raw[`${cur}USD`] ? c : 1 / c]));
    return worldOf("currency", { ...raw, ...Object.fromEntries(CROSSES.map((p) => { const b = usd(p.slice(3)); return [p, [...usd(p.slice(0, 3))].filter(([d]) => b.has(d)).map(([d, c]) => [d, c / b.get(d)])]; })) }, () => CLOSES.cost.currency, null, undefined, clock);
  },
  /** Joined charts of 24 futures, each with the days on which it may have changed contract. */
  commodities: () => worldOf("commodity", Object.fromEntries(readdirSync(cacheDir() + "models4").filter((f) => /^yahoo-1d-.*_F\.json$/.test(f)).sort().map((f) => [f.slice(9, -7) + "=F", yahoo(`${cacheDir()}models4/${f}`)])), () => CLOSES.cost.commodity, null, (s, dates) => rollWindows(s, dates[0], dates.at(-1)), clock),
  /** The eight funds that hold a commodity or its futures: a fund pays for its own changes of contract. */
  "commodity funds": () => worldOf("commodity", Object.fromEntries(Object.values(FUND_OF).map((f) => [f, yahoo(`${cacheDir()}entry-oc-yahoo-${f}.json`, true)])), () => CLOSES.cost.commodity, bills(), () => [], clock),
});
export const STORED = storedOn(closing, dayEnds);
/** The same charts on the clock of the registered check, for its own script alone. */
export const AS_CHECKED = storedOn(checked, yahoo);

/** A small made-up world with everything that can go wrong. */
export function roughCloses(seed) {
  const r = lots(seed), kind = ["coin", "currency", "commodity"][seed % 3], T = 260, step = kind === "coin" ? DAY : DAY * 1.4, start = Date.parse("2024-01-01T21:00:00Z"), days = Array.from({ length: T }, (_, t) => start + Math.round(t * step)), names = {}, asOf = T - 1 - r.int(9);
  for (let i = 0; i < 9; i++) {
    const rows = [], swing = { coin: 0.05, currency: 0.006, commodity: 0.02 }[kind] * (0.5 + r.u()), to = r.u() < 0.3 ? 120 + r.int(130) : T, from = r.u() < 0.2 ? r.int(80) : 0;
    let p = 10 + 90 * r.u(), halt = 0, still = 0;
    for (let t = 0; t < T; t++) {
      const x = r.wild();
      if (still > 0) still--; else p = Math.max(0.001, p * Math.max(0.02, 1 + swing * x));
      if (r.u() < 0.004) p *= [7, 0.1, 1.3, 1.6][r.int(4)];
      if (r.u() < 0.006) still = 3 + r.int(4);
      if (!halt && r.u() < 0.02) halt = 1 + r.int(r.u() < 0.3 ? 12 : 4);
      if (halt > 0) { halt--; continue; }
      if (t < from || t >= to) continue;
      rows.push([t, r.u() < 0.008 ? p * [3, 0.3, 1.09, 1.4][r.int(4)] : p]);
    }
    const n = { cost: [0.01, 0.0005, 0.02][r.int(3)], ended: to < T && r.u() < 0.7, rows, doubts: r.u() < 0.2 ? [[r.int(T), "handed in"]] : [], windows: null, front: null, contracts: null };
    if (kind === "commodity") {
      const mode = r.u();
      if (mode < 0.35) { n.windows = []; for (let t = 10 + r.int(20); t < T; t += 40 + r.int(30)) n.windows.push([t, t + r.int(12)]); }
      else if (mode < 0.9) {
        const life = 30 + r.int(40), code = (t) => `C${Math.floor(t / life)}`;
        n.front = rows.flatMap(([t]) => (r.u() < 0.002 ? [] : [[t, code(t)]]));
        n.contracts = {};
        for (const [t, c] of rows) for (const k of [0, 1, -1]) { const m = Math.floor(t / life) + k; if (m < 0 || (k === -1 && t % life > 6) || r.u() < 0.01) continue; (n.contracts[`C${m}`] ??= []).push([t, c * 1.03 ** m]); }
      }
    }
    names[`N${i}`] = n;
  }
  const calls = [];
  for (let i = 0; i < 60; i++) {
    const a = r.int(T), seenAt = days[a] + [0, 1, HOUR, 23.5 * HOUR, 40 * HOUR, -DAY * 3][r.int(6)], x = { id: `c${i}`, name: r.u() < 0.02 ? "GONE" : `N${r.int(9)}`, seenAt, hold: [1, 2, 5, 10, 20, 45][r.int(6)] };
    if (r.u() < 0.03) x.writtenAt = seenAt + 1;
    calls.push(x);
  }
  return { world: { kind, days, asOf, cash: seed % 4 === 0 ? null : days.map((_, t) => (r.u() < 0.01 ? null : 100 * 1.0001 ** t)), names }, calls };
}

const SECOND = here("../research/strat1/second/closes.py");
export function secondCloses(worlds, python = "python3") {
  const dir = mkdtempSync(join(tmpdir(), "closes-")), fds = [];
  try {
    writeFileSync(join(dir, "in.json"), JSON.stringify({ worlds }));
    fds.push(openSync(join(dir, "in.json"), "r"), openSync(join(dir, "out.json"), "w"));
    const r = spawnSync(python, ["-I", SECOND], { stdio: [fds[0], fds[1], "pipe"], encoding: "utf8", timeout: 600_000 });
    if (r.status !== 0) throw new Error(`the second program stopped: ${r.error ?? r.stderr.slice(-2000)}`);
    return JSON.parse(readFileSync(join(dir, "out.json"), "utf8")).outs;
  } finally { for (const f of fds) closeSync(f); rmSync(dir, { recursive: true, force: true }); }
}
const TOL = 1e-6;
const same = (x, y) => (typeof x === "number" && typeof y === "number" ? Math.abs(x - y) <= TOL * Math.max(1, Math.abs(x)) : (x ?? null) === (y ?? null));
const KEYS = ["state", "why", "a", "e", "last", "exit", "p", "q", "changes", "before", "after", "cash", "own", "group"], FIGURES = ["days", "mean", "error", "t", "p", "calls", "middle", "shareAhead", "worstTenth"];
export function closesDifferences(one, two) {
  const out = [];
  if (one.calls.length !== two.calls.length) out.push("number of calls");
  one.calls.forEach((a, i) => { for (const k of ["id", ...KEYS]) if (!same(a[k], two.calls[i]?.[k])) out.push(`${a.id} ${k}: ${JSON.stringify(a[k])} against ${JSON.stringify(two.calls[i]?.[k])}`); });
  const w = one.whole, v = two.whole;
  for (const k of ["counts", "refused", "open", "exits"]) for (const x of new Set([...Object.keys(w[k]), ...Object.keys(v[k])])) if ((w[k][x] ?? 0) !== (v[k][x] ?? 0)) out.push(`${k} ${x}: ${w[k][x]} against ${v[k][x]}`);
  for (const k of ["changes", "greatFalls"]) if (w[k] !== v[k]) out.push(`${k}: ${w[k]} against ${v[k]}`);
  for (const [name, a, b] of [...["cash", "own", "group"].flatMap((o) => ["before", "after"].map((z) => [`${o} ${z}`, w[o][z], v[o][z]])), ["cashIfNothing", w.cashIfNothing, v.cashIfNothing]]) {
    if (!a) { if (b && b.days) out.push(`${name}: only one has it`); continue; }
    for (const k of FIGURES) if (!same(a[k], b?.[k])) out.push(`${name} ${k}: ${a[k]} against ${b?.[k]}`);
  }
  return out;
}
/** Calls drawn by lot on a stored world: any day, any name, odd moments, a few that must be refused. */
export function drawnCalls(w, n, seed, holds) {
  const r = lots(seed), S = Object.keys(w.names);
  return Array.from({ length: n }, (_, i) => { const t = r.int(w.days.length), seenAt = w.days[t] + [0, 10 * 60_000, 2 * HOUR, 23.5 * HOUR][r.int(4)]; return { id: `d${i}`, name: r.u() < 0.005 ? "GONE" : S[r.int(S.length)], seenAt, hold: holds[r.int(holds.length)], ...(r.u() < 0.01 ? { writtenAt: seenAt + 1 } : {}) }; });
}
