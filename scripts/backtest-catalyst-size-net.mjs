// Register entry 2026-12-07-catalyst-size-partb-net (registered before this script existed): is the size score's gain
// over the median past report move (Part B of 2026-12-07-catalyst-size-history) larger in report weeks than in the
// same stocks' no-report window 10 sessions later? OFFLINE: the same pinned files and the same event code as the
// Part B test (scripts/catalyst-size-lib.mjs), no network. Part B itself is not re-scored.
//
//   node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-catalyst-size-net.mjs
//
// Writes data/cache/mathfix-a/catalyst-size-partb-net.json (raw, before the round's Benjamini-Hochberg step);
// scripts/mathfix-a-round.mjs then writes src/lib/mathfix-a-results.ts. Refuses to score if the register entry changed
// since its hash was recorded at registration (data/cache/register-hash-<id>.json).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { reportMove, spearman } from "../src/lib/catalyst-size.ts";
import { mulberry32, nwSe } from "../src/lib/squeeze.ts";
import { cByYear, quarterOf, scoreEvents, stockEvents } from "./catalyst-size-lib.mjs";

const ID = "2026-12-07-catalyst-size-partb-net";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CACHE = `${ROOT}data/cache/`;
const ARCHIVE = `${CACHE}earnings-swing-nasdaq/`;
const PRICE_LAST = "2026-11-29";
const RULE = Object.freeze({ minGroup: 30, minGroups: 40, minEvents: 20_000, nwLags: 4, tMin: 1.96, flips: 10_000, seed: 20261210, pMax: 0.025, controlShift: 20 });

function guard() {
  const e = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries.find((x) => x.id === ID);
  if (!e) throw new Error("the register entry is missing");
  const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
  const f = `${CACHE}register-hash-${ID}.json`;
  if (!existsSync(f)) throw new Error(`no registration hash at ${f}; refusing to score`);
  const stored = JSON.parse(readFileSync(f, "utf8"));
  if (stored.hash !== hash) throw new Error(`register entry ${ID} changed since ${stored.at}; refusing to score`);
  return { hash, registeredHashAt: stored.at };
}

// The price loading of scripts/backtest-catalyst-size.mjs, word for word (that script runs on import, so it is copied).
function loadPrices(file) {
  const res = JSON.parse(readFileSync(CACHE + file, "utf8")).chart?.result?.[0];
  if (!res || res.meta?.instrumentType !== "EQUITY" || !Array.isArray(res.timestamp)) return null;
  const off = res.meta.gmtoffset ?? 0;
  const q = res.indicators.quote[0];
  const dates = [];
  const close = [];
  for (let k = 0; k < res.timestamp.length; k++) {
    const date = new Date((res.timestamp[k] + off) * 1000).toISOString().slice(0, 10);
    if (date > PRICE_LAST) continue;
    const c = q.close[k];
    if (dates.length && dates[dates.length - 1] === date) {
      if (c != null && c > 0) close[close.length - 1] = c;
      continue;
    }
    dates.push(date);
    close.push(c != null && c > 0 ? c : null);
  }
  return { symbol: String(res.meta.symbol).toUpperCase(), dates, close };
}

/** Mean, Newey-West t and the two halves of a series in order. */
export function netStat(xs, lags = RULE.nwLags) {
  const n = xs.length;
  const mean = n ? xs.reduce((a, x) => a + x, 0) / n : null;
  const se = nwSe(xs, lags);
  const h = Math.floor(n / 2);
  const m = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return { n, mean, t: mean != null && se ? mean / se : null, halves: [m(xs.slice(0, h)), m(xs.slice(h))] };
}

/** One-sided sign-flip randomization p of a mean: (1 + flips with mean >= observed) / (1 + flips). */
export function signFlipP(xs, flips = RULE.flips, seed = RULE.seed) {
  const n = xs.length;
  if (!n) return null;
  const obs = xs.reduce((a, x) => a + x, 0) / n;
  const rnd = mulberry32(seed);
  let ge = 0;
  for (let f = 0; f < flips; f++) {
    let s = 0;
    for (const x of xs) s += rnd() < 0.5 ? -x : x;
    if (s / n >= obs - 1e-15) ge++;
  }
  return (1 + ge) / (1 + flips);
}

/** Per quarter: the gain of SCORE over M8 against `out` (Spearman), for events with every needed value. */
function gainBy(rows, out) {
  const by = new Map();
  for (const r of rows) by.set(r.group, [...(by.get(r.group) ?? []), r]);
  const res = new Map();
  for (const [g, list] of by) {
    const o = list.map(out);
    const a = spearman(list.map((r) => r.score), o);
    const b = spearman(list.map((r) => r.m8), o);
    if (a != null && b != null) res.set(g, a - b);
  }
  return res;
}

function main() {
  const { hash, registeredHashAt } = guard();
  const t0 = Date.now();
  const families = [["levels", /^levels-yahoo-(?!idx)(.+)\.json$/], ["entry-oc", /^entry-oc-yahoo-(.+)\.json$/], ["cheap", /^cheap-stocks-yahoo-(.+)\.json$/]];
  const prices = new Map();
  for (const f of readdirSync(CACHE).sort()) {
    const fam = families.find(([, re]) => re.test(f));
    if (!fam) continue;
    const p = loadPrices(f);
    if (!p) continue;
    const old = prices.get(p.symbol);
    if (!old || p.dates.length > old.dates.length) prices.set(p.symbol, p);
  }
  const listings = new Map();
  for (const f of readdirSync(ARCHIVE).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
    const j = JSON.parse(readFileSync(ARCHIVE + f, "utf8"));
    for (const r of j.rows ?? []) {
      const s = typeof r.symbol === "string" ? r.symbol.trim().toUpperCase() : "";
      if (!s) continue;
      const l = listings.get(s) ?? [];
      l.push(j.date);
      listings.set(s, l);
    }
  }
  const all = [];
  for (const [s, dates] of listings) {
    const p = prices.get(s);
    if (!p) continue;
    for (const e of stockEvents(s, dates, p).events) {
      const ck = e.k + RULE.controlShift;
      all.push({ ...e, control: ck + 1 < p.dates.length ? reportMove(p.close[ck - 1], p.close[ck + 1]) : null });
    }
  }
  const years = Array.from({ length: 2026 - 2009 + 1 }, (_, i) => 2009 + i);
  const { scored } = scoreEvents(all, cByYear(all, years));
  const rows = scored.filter((e) => e.placebo != null).map((e) => ({ ...e, group: quarterOf(e.date) }));
  const counts = new Map();
  for (const r of rows) counts.set(r.group, (counts.get(r.group) ?? 0) + 1);
  const keep = rows.filter((r) => counts.get(r.group) >= RULE.minGroup);
  const groups = [...new Set(keep.map((r) => r.group))].sort();
  const gR = gainBy(keep, (r) => r.move);
  const gN = gainBy(keep, (r) => r.placebo);
  const gs = groups.filter((g) => gR.has(g) && gN.has(g));
  const net = gs.map((g) => gR.get(g) - gN.get(g));
  const st = netStat(net);
  const p = signFlipP(net);
  // Control: the 10-session no-report window against a second one 20 sessions after the report (should be near 0).
  const cRows = keep.filter((r) => r.control != null);
  const gC = gainBy(cRows, (r) => r.control);
  const gN2 = gainBy(cRows, (r) => r.placebo);
  const cg = gs.filter((g) => gC.has(g) && gN2.has(g));
  const control = netStat(cg.map((g) => gC.get(g) - gN2.get(g)));
  const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
  const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e3) / 1e3);
  const out = (s) => ({ groups: s.n, mean: r6(s.mean), t: r3(s.t), halves: s.halves.map(r6) });
  const enough = gs.length >= RULE.minGroups && keep.length >= RULE.minEvents;
  const preBh = !enough ? (gs.length < RULE.minGroups ? "too few to tell" : "did not pass") : st.mean > 0 && st.t != null && st.t >= RULE.tMin && st.halves.every((h) => h != null && h > 0) && p != null && p <= RULE.pMax ? "passes before BH" : "did not pass";
  const res = {
    registerId: ID,
    entrySha256: hash,
    registeredHashAt,
    generatedAt: new Date().toISOString(),
    rule: RULE,
    events: keep.length,
    groups: gs.length,
    from: gs[0] ?? null,
    to: gs[gs.length - 1] ?? null,
    gainReport: out(netStat(gs.map((g) => gR.get(g)))),
    gainNoReport: out(netStat(gs.map((g) => gN.get(g)))),
    net: out(st),
    p: r6(p),
    control: { ...out(control), events: cRows.length, note: "the same NET with the report window replaced by a second no-report window 20 sessions after the report; should be near 0" },
    preBh,
    secs: (Date.now() - t0) / 1000,
  };
  mkdirSync(`${CACHE}mathfix-a`, { recursive: true });
  writeFileSync(`${CACHE}mathfix-a/catalyst-size-partb-net.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
