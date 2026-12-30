// rise9 (2026-12-30-rise9-before-the-rise): of stock-days drawn by lot, how many were followed by a rise of 15% and how many
// by a fall of 15%, and does anything seen at the close add to swing, past gain, price and dollars traded.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/rise9-before.mjs days <list dir> <events dir> <extras.json> <days dir> <part> <parts> <days-N.bin>   what was seen at each drawn close; no later price
//   node --experimental-strip-types scripts/rise9-before.mjs counts <list dir> <events dir> <extras.json> <days dir> <out.json> <days-*.bin ...>   how many days stand behind each condition; one pooled count of what followed, by no condition
//   node ... scripts/rise9-before.mjs score <list dir> <out.json> <days-*.bin ...>                                         the registered run
//   node ... scripts/rise9-before.mjs trial <none|hidden> [seed]                                                              the same program on a made-up market
// Rows stay outside the repository. No request.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import * as F from "../src/lib/rise/before.ts";
import * as M from "../src/lib/rise/themes.ts";
import * as L from "../src/lib/rise/like.ts";
import * as R from "../src/lib/rise/rises.ts";
import { sessionNumber } from "../src/lib/rise/bars.ts";
import { readEvents, filingsFrom } from "./rise2-events.mjs";
import { market } from "./rise8-themes.mjs";

export const ID = "2026-12-30-rise9-before-the-rise";
/** Columns of a drawn day: stock, session, the five readings, the seven conditions. */
export const COLS = 7 + F.SIGNS.length;
const B = F.BEFORE, round = (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(5)) : v);

/** Everything the study reads, a row a stock. */
export function world(dir, evDir, extras, daysDir) {
  const { b, x } = market(dir), ev = readEvents(evDir), from = filingsFrom(evDir), ex = JSON.parse(readFileSync(extras, "utf8")).shares, doubts = JSON.parse(readFileSync(`${dir}/opens.json`, "utf8")).doubts;
  const no = b.days.map((d) => Date.parse(`${d}T00:00:00Z`) / 86_400_000), on = (n) => { if (n < no[0]) return -1; let lo = 0, hi = no.length; while (lo < hi) { const m = (lo + hi) >> 1; if (no[m] < n) lo = m + 1; else hi = m; } return lo; }, forms = new Map();
  for (const f of readdirSync(daysDir).filter((z) => /^days-\d+\.json\.gz$/.test(z)).sort()) { const j = JSON.parse(gunzipSync(readFileSync(`${daysDir}/${f}`)).toString("utf8")); if (j.clock !== "right") throw new Error("wrong clock"); for (const s of j.symbols) forms.set(s.s, s.f4.map(on).filter((t) => t >= 0 && t < no.length)); }
  const start = b.days.findIndex((d) => d >= "2019-01-01");
  const papers = b.syms.map((s) => ({ since: from.has(s) ? Math.max(start, from.get(s)) : Infinity, results: ev.get(s)?.get("results"), forms: forms.get(s), activist: ev.get(s)?.get("activist"), shares: ex[s] }));
  return ready({ days: b.days, syms: b.syms, C: b.C, P: b.P, D: b.D, have: b.have, spy: b.spy, moves: x, papers, doubts: b.syms.map((s) => (doubts[s] ?? []).map((q) => sessionNumber(q.day) - sessionNumber(b.days[0]))) });
}
export function ready(w) {
  const T = w.days.length, open = w.days.findIndex((d) => d > R.HELD_BACK.to), last = w.days.findLastIndex((d) => d <= B.lastDay);
  return { ...w, T, open, shut: w.days.findIndex((d) => d >= R.HELD_BACK.from), last, first: w.C.map((c) => { let t = 0; while (t < T && !(c[t] > 0)) t++; return t; }) };
}
/** The first session a day of this side of the held-back years may read. */
const openOf = (w, a) => (a >= w.open ? w.open : 0);
/** May this stock-day be drawn at all: on the main list, 63 open sessions either side, prices there, none in doubt. */
export function usable(w, i, a) {
  if (a < B.past || a + B.past > w.last || R.touchesHeldBack(w.days[a - B.past], w.days[a + B.past]) || !L.tradeable({ C: w.C, P: w.P, D: w.D }, i, a)) return false;
  // the years before the exam and the exam do not share a session of what followed
  if (w.days[a] <= B.fitTo && w.days[a + B.past] > B.fitTo) return false;
  if (w.have[i][a + B.past + 1] - w.have[i][a + 1] < B.present * B.past) return false;
  return !w.doubts[i].some((q) => q >= a - B.past - 2 && q <= a + B.past + 2);
}
const weekMid = new WeakMap();
/** The week's middle gain over SPY of each fifth by swing, by the fifths at the close before the week. */
function midsOf(w, a) {
  let m = weekMid.get(w); if (!m) weekMid.set(w, (m = new Map()));
  let z = m.get(a); if (z) return z;
  const s = a - B.week, g = Array.from({ length: 5 }, () => []), spy = w.spy[a] / w.spy[s];
  for (let j = 0; j < w.C.length; j++) { const k = w.moves.fifth[j * w.T + s + 1], x = w.C[j][a] / w.C[j][s] / spy - 1; if (k < 5 && Number.isFinite(x) && w.moves.may(j, s)) g[k].push(x); }
  z = g.map((v) => (v.length ? R.middle(v.sort((p, q) => p - q)) : Number.NaN)); if (m.size > 60) m.delete(m.keys().next().value); m.set(a, z); return z;
}
/** The seven conditions at one close. */
export function signsAt(w, i, a) {
  const open = openOf(w, a), p = F.papersAt(w.papers[i], w.C[i], w.P[i], a, open);
  let like = -1;
  if (w.days[a] >= B.testFrom && a - B.week > open) { const n = M.nearest(w.moves, i, a - B.week), z = n && F.likeAt(n.ids, w.C, w.spy, (j) => w.moves.fifth[j * w.T + a - B.week + 1], midsOf(w, a), a); if (z) like = z.over >= B.like && z.clear >= B.like ? 1 : 0; }
  return [like, p.results, p.due, p.insiders, p.activist, p.sold, F.freshAt(w.first[i], a, open, 0, w.shut)];
}
export function drawDays(w, part = 0, parts = 1) {
  const out = [];
  for (let b = 0; b * B.block < w.T; b++) for (let i = 0; i < w.C.length; i++) {
    if (i % parts !== part) continue;
    const a = F.drawn(i, b); if (a >= w.T || !usable(w, i, a)) continue;
    const x = F.baseAt(w.C[i], w.P[i], w.D[i], a); if (!x) continue;
    out.push(i, a, ...x, ...signsAt(w, i, a));
  }
  return Float64Array.from(out);
}
/** The parts as columns, in the order of session, then stock. */
export function columns(parts) {
  const all = parts.flatMap((p, k) => Array.from({ length: p.length / COLS }, (_, r) => [k, r * COLS])); all.sort((x, y) => parts[x[0]][x[1] + 1] - parts[y[0]][y[1] + 1] || parts[x[0]][x[1]] - parts[y[0]][y[1]]);
  return Array.from({ length: COLS }, (_, c) => Float64Array.from(all, ([k, o]) => parts[k][o + c]));
}
const load = (files) => columns(files.map((f) => { const b = readFileSync(f); return new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }));
const months = (w, T) => { const m = w.days.map((d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1); return Float64Array.from(T, (t) => m[t]); };

/** The whole reckoning, for real and made-up markets alike. */
export function reckon(w, cols) {
  const n = cols[0].length, fitTo = w.days.findLastIndex((d) => d <= B.fitTo), up = new Float64Array(n), down = new Float64Array(n);
  for (let r = 0; r < n; r++) { const z = F.after(w.C[cols[0][r]], cols[1][r]); up[r] = z.up; down[r] = z.down; }
  const old = [], now = []; for (let r = 0; r < n; r++) (cols[1][r] <= fitTo ? old : now).push(r);
  const mean = [], sd = []; for (let k = 0; k < 5; k++) { const v = old.map((r) => cols[2 + k][r]), m = v.reduce((p, q) => p + q, 0) / v.length; mean.push(m); sd.push(Math.sqrt(v.reduce((p, q) => p + (q - m) ** 2, 0) / (v.length - 1))); }
  const X = (rows) => { const t = rows.map((r) => F.terms([2, 3, 4, 5, 6].map((c) => cols[c][r]), mean, sd)); return Array.from({ length: 11 }, (_, k) => Float64Array.from(t, (z) => z[k])); }, Xo = X(old), Xn = X(now);
  const month = months(w, now.map((r) => cols[1][r])), quarter = month.map((m) => Math.floor(m / 3)), late = Uint8Array.from(now, (r) => (cols[1][r] >= w.open ? 1 : 0));
  const res = { days: { fitted: old.length, examined: now.length, stocks: new Set(now.map((r) => cols[0][r])).size, months: new Set(month).size, early: late.filter((z) => !z).length, late: late.filter((z) => z).length }, scale: { mean, sd }, weights: {}, base: {}, signs: {} }, keep = {};
  for (const h of B.horizons) {
    const hit = (s) => (r) => (s[r] > 0 && s[r] <= h ? 1 : 0), side = {};
    for (const [way, s] of [["up", up], ["down", down]]) {
      const wt = F.fit(Xo, Uint8Array.from(old, hit(s))), y = Float64Array.from(now, hit(s)), p = Float64Array.from(now, (_, r) => F.chance(wt, Xn.map((c) => c[r])));
      side[way] = { y, p, band: F.bandsOf(month, p) }; (res.weights[h] ??= {})[way] = Array.from(wt);
    }
    keep[h] = side;
    const per = (rows) => ({ days: rows.length, rises: (1000 * rows.reduce((q, r) => q + side.up.y[r], 0)) / rows.length, falls: (1000 * rows.reduce((q, r) => q + side.down.y[r], 0)) / rows.length }), ids = now.map((_, r) => r);
    // fifths and the top twentieth by the base's chance of a rise, in each month
    res.base[h] = { all: per(ids), said: { rises: (1000 * side.up.p.reduce((q, v) => q + v, 0)) / ids.length, falls: (1000 * side.down.p.reduce((q, v) => q + v, 0)) / ids.length }, fifths: [0, 1, 2, 3, 4].map((k) => per(ids.filter((r) => side.up.band[r] >> 2 === k))), topTwentieth: per(ids.filter((r) => side.up.band[r] === B.bands - 1)), early: per(ids.filter((r) => !late[r])), late: per(ids.filter((r) => late[r])) };
  }
  F.SIGNS.forEach((s, k) => {
    const flag = Int8Array.from(now, (r) => cols[7 + k][r]); res.signs[s.id] = { what: s.what, known: flag.filter((v) => v >= 0).length, there: flag.filter((v) => v === 1).length, at: {} };
    for (const h of B.horizons) res.signs[s.id].at[h] = cellOf(keep[h], flag, month, h <= B.week ? month : quarter, late);
    res.signs[s.id].word = bestWord(Object.values(res.signs[s.id].at).map((c) => c.word));
  });
  return { res, keep, now, month, quarter, late, up, down, X: Xn };
}
const ORDER = ["points to a rise", "a bigger move, not a direction", "adds nothing we can measure", "too few to tell"], bestWord = (w) => ORDER.find((o) => w.includes(o));
export function cellOf(side, flag, month, group, late) {
  const go = (f, way) => F.beside(f, side[way].y, side[way].p, month, side[way].band, group), only = (v) => flag.map((f, r) => (late[r] === v ? f : -1)), U = go(flag, "up"), D = go(flag, "down"), q = F.ranges(U, D), parts = (way) => [0, 1].map((v) => F.liftOf(go(only(v), way)));
  const c = { n: U.n, groups: U.groups.length, rises: U.seen, likeRises: U.like, falls: D.seen, likeFalls: D.like, per1000: { rises: (1000 * U.seen) / U.n, likeRises: (1000 * U.like) / U.n, falls: (1000 * D.seen) / D.n, likeFalls: (1000 * D.like) / D.n }, lift: F.liftOf(U), liftRange: q.up, p: F.pOfT(F.tOf(U), U.groups.length - 1), parts: parts("up"), fallLift: F.liftOf(D), fallRange: q.down, fallP: F.pOfT(F.tOf(D), D.groups.length - 1), fallParts: parts("down"), tilt: F.liftOf(U) / F.liftOf(D), tiltFrom: q.tilt[0], tiltTo: q.tilt[1] };
  return { ...c, word: F.wordOf(c) };
}

/** Before the entry: how many days, and rises at the pooled rate, stand behind each condition. Nothing is split by a condition. */
function counts(w, cols) {
  const fitTo = w.days.findLastIndex((d) => d <= B.fitTo), now = [], out = { registerId: ID, what: "days behind each condition; what followed is counted once over all days together, never by condition", signs: {} };
  for (let r = 0; r < cols[0].length; r++) if (cols[1][r] > fitTo) now.push(r);
  const rate = {}; for (const h of B.horizons) rate[h] = now.reduce((q, r) => { const z = F.after(w.C[cols[0][r]], cols[1][r]); return q + (z.up > 0 && z.up <= h ? 1 : 0); }, 0) / now.length;
  out.days = { fitted: cols[0].length - now.length, examined: now.length, from: w.days[cols[1][now[0]]], to: w.days[cols[1][now.at(-1)]] }; out.risesPer1000 = Object.fromEntries(Object.entries(rate).map(([h, v]) => [h, 1000 * v]));
  F.SIGNS.forEach((s, k) => { const known = now.filter((r) => cols[7 + k][r] >= 0), there = known.filter((r) => cols[7 + k][r] === 1), late = there.filter((r) => cols[1][r] >= w.open).length; out.signs[s.id] = { known: known.length, there: there.length, share: there.length / known.length, stocks: new Set(there.map((r) => cols[0][r])).size, early: there.length - late, late, risesAtPooledRate: Object.fromEntries(B.horizons.map((h) => [h, rate[h] * there.length])) }; });
  // how often "due" was followed by results within five sessions: dates only, no price
  const due = now.filter((r) => cols[9][r] === 1), other = now.filter((r) => cols[9][r] === 0), came = (l) => l.filter((r) => F.countIn(w.papers[cols[0][r]].results, cols[1][r] + 1, cols[1][r] + 5) > 0).length / l.length; if (due.length) out.dueCameTrue = { due: came(due), other: came(other) };
  return out;
}

/** A made-up market: groups that move together, wild and calm stocks, papers by lot. `hidden`: an activist's paper brings a rise. */
export function madeUp({ hidden = false, seed = 7, stocks = 700 } = {}) {
  const days = [], end = Date.parse("2026-12-24"); for (let t = Date.parse("2011-12-27"); t <= end; t += 86_400_000) { const d = new Date(t).toISOString().slice(0, 10), k = new Date(t).getUTCDay(); if (k > 0 && k < 6) days.push(d); }
  const T = days.length; let s = seed >>> 0; const u = () => { s = (s + 0x6d2b79f5) >>> 0; let r = Math.imul(s ^ (s >>> 15), 1 | s); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }, z = () => Math.sqrt(-2 * Math.log(u() + 1e-300)) * Math.cos(2 * Math.PI * u());
  const mk = Float64Array.from({ length: T }, () => 0.01 * z()), th = Array.from({ length: 20 }, () => Float64Array.from({ length: T }, () => 0.01 * z())), wave = new Float64Array(T); let v = 0; for (let t = 0; t < T; t++) { v = 0.98 * v + 0.06 * z(); wave[t] = Math.exp(v); }
  const spy = new Float64Array(T); let m = 100; for (let t = 0; t < T; t++) spy[t] = m *= Math.exp(mk[t]);
  const C = [], P = [], D = [], have = [], papers = [], syms = [];
  for (let i = 0; i < stocks; i++) {
    const wild = 0.01 + 0.035 * u() ** 2, from = u() < 0.25 ? Math.floor(u() * T * 0.95) : 0, c = new Float64Array(T).fill(Number.NaN), lift = new Float64Array(T + 60), ev = (every) => { const o = []; for (let t = from + Math.floor(u() * every); t < T; t += 1 + Math.floor(-Math.log(u() + 1e-12) * every)) o.push(t); return o; };
    const activist = ev(400), results = [], forms = ev(60).flatMap((t) => Array.from({ length: 1 + Math.floor(u() * 5) }, () => t)), shares = []; for (let t = from + Math.floor(u() * 63); t < T; t += 60 + Math.floor(u() * 7)) results.push(t);
    let n = 1e7; for (const t of results) { n *= u() < 0.1 ? 1.1 : 1.002; shares.push([t, Math.max(0, t - 3), n]); }
    if (hidden) for (const t of activist) if (u() < 0.35) lift[t + 1 + Math.floor(u() * 15)] += 0.2;
    let p = 8 + 60 * u();
    for (let t = from; t < T; t++) { p *= Math.exp(mk[t] + (wild / 0.03) * th[i % 20][t] + wild * wave[t] * z() * (u() < 0.02 ? 3 : 1) + lift[t] - 0.0001); c[t] = p; }
    const h = new Int32Array(T + 1); for (let t = 0; t < T; t++) h[t + 1] = h[t] + (c[t] > 0 ? 1 : 0);
    C.push(c); P.push(c); D.push(Float64Array.from(c, () => 2e6 * (1 + 20 * ((i * 37) % 97) / 97))); have.push(h); syms.push(`S${i}`); papers.push({ since: from, results, forms, activist, shares });
  }
  const moves = M.movesOf({ C, spy, may: (j, a) => C[j][a] >= 5, shut: (t) => t < 1 || R.touchesHeldBack(days[t - 1], days[t]), company: syms, industry: syms.map(() => null) });
  return ready({ days, syms, C, P, D, have, spy, moves, papers, doubts: syms.map(() => []) });
}
const say = (r) => { for (const h of B.horizons) { const x = r.base[h]; console.log(h, "all", x.all.rises.toFixed(1), x.all.falls.toFixed(1), "said", x.said.rises.toFixed(1), x.said.falls.toFixed(1), "fifths", x.fifths.map((q) => `${q.rises.toFixed(1)}/${q.falls.toFixed(1)}`).join(" "), "top", x.topTwentieth.rises.toFixed(1), x.topTwentieth.falls.toFixed(1)); } for (const [k, s] of Object.entries(r.signs)) { console.log(k, s.there, "of", s.known, "->", s.word); for (const h of B.horizons) { const c = s.at[h]; console.log("  ", h, Object.values(c.per1000).map((q) => q.toFixed(1)).join(" "), "lift", c.lift.toFixed(2), c.liftRange.map((q) => q.toFixed(2)).join("-"), "p", c.p.toExponential(1), "parts", c.parts.map((q) => q.toFixed(2)).join("/"), "| falls", c.fallLift.toFixed(2), "p", c.fallP.toExponential(1), "| tilt", c.tilt.toFixed(2), c.tiltFrom.toFixed(2), "|", c.word); } } };

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, ...a] = process.argv.slice(2), t0 = Date.now(), entered = () => { if (!JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries.some((e) => e.id === ID)) throw new Error("not registered"); };
  const light = (dir) => { const { b } = { b: market(dir).b }; return ready({ days: b.days, syms: b.syms, C: b.C, spy: b.spy }); };
  if (mode === "days") { const w = world(a[0], a[1], a[2], a[3]), d = drawDays(w, Number(a[4]), Number(a[5])); writeFileSync(a[6], Buffer.from(d.buffer)); console.log(a[4], d.length / COLS, "days"); }
  else if (mode === "counts") { const w = world(a[0], a[1], a[2], a[3]), z = counts(w, load(a.slice(5))); writeFileSync(a[4], `${JSON.stringify(z, round, 1)}\n`); console.log(JSON.stringify(z, round, 1)); }
  else if (mode === "score") { entered(); const { res } = reckon(light(a[0]), load(a.slice(2))); writeFileSync(a[1], `${JSON.stringify({ registerId: ID, rule: B, ...res }, round, 1)}\n`); say(res); }
  else if (mode === "trial") { const w = madeUp({ hidden: a[0] === "hidden", seed: Number(a[1] ?? 7) }); say(reckon(w, columns([drawDays(w)])).res); }
  else { console.error("usage: rise9-before.mjs days|counts|score|trial"); process.exit(2); }
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s, ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}
