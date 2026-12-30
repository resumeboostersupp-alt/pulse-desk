// rise2 item b: like stocks for every rise of the main list, how alike they are, and how many events each kind needs
// (2026-12-30-rise2-matched-controls-and-power). Reads the kept board, lists and events only; no request, no outcome of an event.
//   node --max-old-space-size=1800 --experimental-strip-types scripts/rise2-match.mjs <list dir> <counts.json>
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as L from "../src/lib/rise/like.ts";
import * as R from "../src/lib/rise/rises.ts";
import { sampleKey } from "../src/lib/tiingo-research.ts";
import { readBoard } from "./rise2-list.mjs";
import { readEvents } from "./rise2-events.mjs";

const SEED = "rise2 power 2026-12-30", FROM = "2019-01-01", DRAWN = 20_000;
export const rows = (dir, f) => readFileSync(`${dir}/${f}.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

function main([dir, out]) {
  const b = readBoard(dir), at = new Map(b.days.map((d, i) => [d, i])), row = new Map(b.syms.map((s, i) => [s, i])), ev = readEvents(dir);
  const rose = b.syms.map(() => []);
  for (const r of ["main", "small", "suspects", "second-disagrees"].flatMap((f) => rows(dir, f))) if ((r.holder ?? "today") === "today") rose[row.get(r.s)].push([at.get(r.from), at.get(r.to)]);
  // A
  const main = rows(dir, "main").map((r, k) => ({ ...r, k, i: row.get(r.s), a: at.get(r.from), t: at.get(r.to) })).sort((p, q) => p.a - q.a);
  const over = (i, a, n) => (a >= n && b.C[i][a - n] > 0 ? b.C[i][a] / b.C[i][a - n] / (b.spy[a] / b.spy[a - n]) - 1 : null);
  const busy = b.syms.map((s) => { const x = new Uint16Array(b.days.length + 1), e = ev.get(s), d = new Set(); if (e) for (const [k, z] of e) if (k !== "results-calendar" && k !== "split") for (const t of z) d.add(t); for (let t = 0; t < b.days.length; t++) x[t + 1] = x[t] + (d.has(t) ? 1 : 0); return x; });
  const facts = (i, a) => ({ "price then (log)": Math.log(b.P[i][a]), "dollars a day (log)": Math.log(b.D[i][a]), "daily spread, %": L.swingAt(b.C[i], a) * 100, "over SPY, 21 sessions before": over(i, a, 21), "over SPY, 63 sessions before": over(i, a, 63), "over SPY, 252 sessions before": over(i, a, 252), "days with a filing, 60 sessions before": b.days[a] >= "2019-04-01" ? busy[i][a + 1] - busy[i][a - 59] : null });
  const lines = [], found = {}, sheet = {};
  for (const r of main) {
    const spy = b.spy[r.t] / b.spy[r.a], m = L.likeAt(b, r.i, r.a, (j) => L.quietOver(b, j, r.a, r.t, spy, R.LINE[r.w], rose[j])), f = (found[r.w] ??= { rises: 0, matched: 0, wide: 0, five: 0, noSector: 0 });
    f.rises++;
    if (!m) { if (!r.sector || r.sector === "not stated") f.noSector++; continue; }
    f.matched++; if (m.wide) f.wide++; if (m.ids.length === L.LIKE.take) f.five++;
    lines.push({ s: r.s, w: r.w, from: r.from, to: r.to, like: m.ids.map((j) => b.syms[j]), wide: m.wide });
    const x = facts(r.i, r.a), ys = m.ids.map((j) => facts(j, r.a));
    for (const k of Object.keys(x)) { const y = ys.map((z) => z[k]).filter((z) => z != null && Number.isFinite(z)); if (x[k] == null || !Number.isFinite(x[k]) || !y.length) continue; for (const w of [r.w, "all"]) { const z = ((sheet[w] ??= {})[k] ??= [[], []]); z[0].push(x[k]); z[1].push(y.reduce((p, q) => p + q, 0) / y.length); } }
  }
  writeFileSync(`${dir}/controls.jsonl`, `${lines.map((x) => JSON.stringify(x)).join("\n")}\n`);
  const bal = Object.fromEntries(Object.entries(sheet).map(([w, s]) => [w, Object.fromEntries(Object.entries(s).map(([k, [x, y]]) => [k, L.balance(x, y)]))]));
  console.log("matched", JSON.stringify(found));
  // spread of a difference, on days drawn by lot
  const first = b.days.findIndex((d) => d >= FROM), pool = [];
  let seen = 0;
  const keep = [];                                // the lowest DRAWN keys, by a heap kept as a sorted cut
  for (let i = 0; i < b.syms.length; i++) for (let a = first; a < b.days.length - 5; a++) if (!R.touchesHeldBack(b.days[a], b.days[a + 5]) && L.tradeable(b, i, a)) { seen++; pool.push(sampleKey(`${b.syms[i]}|${b.days[a]}`, SEED), i * 4096 + a); if (pool.length >= 400_000) { cut(); } }
  function cut() { const z = [...keep.splice(0)]; for (let q = 0; q < pool.length; q += 2) z.push([pool[q], pool[q + 1]]); pool.length = 0; z.sort((p, q) => p[0] - q[0]); keep.push(...z.slice(0, DRAWN)); }
  cut();
  const drawn = keep.map(([, n]) => ({ i: Math.floor(n / 4096), a: n % 4096 })).sort((p, q) => p.a - q.a), H = [5, 20, 63], got = Object.fromEntries(H.map((h) => [h, []]));
  let none = 0;
  for (const { i, a } of drawn) {
    const m = L.likeAt(b, i, a, () => true);
    if (!m) { none++; continue; }
    const swing = L.swingAt(b.C[i], a);
    for (const h of H) {
      const t = a + h;
      if (t >= b.days.length || R.touchesHeldBack(b.days[a], b.days[t]) || !(b.C[i][t] > 0)) continue;
      const g = m.ids.filter((j) => b.C[j][t] > 0).map((j) => b.C[j][t] / b.C[j][a] - 1);
      if (g.length < L.LIKE.least) continue;
      got[h].push({ x: b.C[i][t] / b.C[i][a] - 1 - g.reduce((p, q) => p + q, 0) / g.length, month: b.days[a].slice(0, 7), swing });
    }
  }
  const months = new Set(b.days.filter((d) => d >= FROM && !R.touchesHeldBack(d, d)).map((d) => d.slice(0, 7))).size;
  const spreadOf = (z) => { const s = z.map((q) => q.x).sort((p, q) => p - q), lo = s[Math.floor(s.length * 0.005)], hi = s[Math.ceil(s.length * 0.995) - 1], g = new Map(); for (const q of z) g.set(q.month, [...(g.get(q.month) ?? []), Math.min(hi, Math.max(lo, q.x))]); return { ...L.together([...g.values()]), cut: [lo, hi] }; };
  const spread = {};
  for (const h of H) { const z = got[h], s = z.map((q) => q.swing).sort((p, q) => p - q), top = s[Math.floor((s.length * 2) / 3)]; spread[h] = { all: spreadOf(z), widestThird: spreadOf(z.filter((q) => q.swing >= top)) }; }
  // events held by kind: one per stock and kind in 20 sessions, main-list stocks on the day before
  const kinds = {};
  for (const [s, e] of ev) { const i = row.get(s); for (const [k, z] of e) { let last = -99; for (const t of z) { if (t < first || t < 1 || t - last < 20 || !L.tradeable(b, i, t - 1)) continue; last = t; const q = (kinds[k] ??= { open: 0, heldBack: 0 }); if (R.touchesHeldBack(b.days[t], b.days[t])) q.heldBack++; else q.open++; } } }
  const need = Object.fromEntries(Object.entries(kinds).sort((p, q) => q[1].open - p[1].open).map(([k, n]) => {
    const perMonth = n.open / months, row = {};
    for (const edge of [1, 2, 3, 5]) for (const [name, z] of [["all", spread[20].all], ["widestThird", spread[20].widestThird]]) row[`${edge} points, ${name}`] = { p05: L.eventsNeeded(z.sd * 100, edge, 0.05, z.share, perMonth), shared30: L.eventsNeeded(z.sd * 100, edge, 0.05 / 30, z.share, perMonth) };
    return [k, { ...n, perMonth, need20: row }];
  }));
  const plain = Object.fromEntries(H.map((h) => [h, Object.fromEntries([1, 2, 3, 5].map((e) => [e, { p05: L.eventsNeeded(spread[h].all.sd * 100, e, 0.05), shared30: L.eventsNeeded(spread[h].all.sd * 100, e, 0.05 / 30) }]))]));
  writeFileSync(out, `${JSON.stringify({ registerId: "2026-12-30-rise2-matched-controls-and-power", matched: found, balance: bal, power: { stockDays: seen, drawn: drawn.length, withoutLikeStocks: none, monthsOpen: months, spread, needWithoutMonths: plain, kinds: need } }, null, 1)}\n`);
  console.log(`${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
