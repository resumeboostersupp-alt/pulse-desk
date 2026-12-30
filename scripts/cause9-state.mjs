// cause9 (2026-12-30-cause9-state-when-news-lands): of all results filings and company papers since 2019, how many stocks rose
// and how many fell 15% or more over SPY on the session the news first reached, by the state of the stock at the close before.
//   node --max-old-space-size=2600 --experimental-strip-types scripts/cause9-state.mjs rows <list dir> <extras.json> <short reports dir> <part> <parts> <rows-N.bin>   events and ordinary days with their states; the move of the session is in the row and is split by no state
//   node --experimental-strip-types scripts/cause9-state.mjs counts <list dir> <out.json> <rows-*.bin ...>       how many events stand behind each state; rises and falls over all events together only
//   node ... scripts/cause9-state.mjs score <list dir> <out.json> <rows-*.bin ...>                               the registered run
//   node ... scripts/cause9-state.mjs trial <none|tilt|both> [seed]                                              the same program on a made-up market
//   node ... scripts/cause9-state.mjs dump <none|tilt|both> <seed> <dir>, then rows and try <dir> <out.json> <rows>        a made-up market through the files, for both programs
// Rows stay outside the repository. No request.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as S from "../src/lib/cause/state.ts";
import * as F from "../src/lib/rise/before.ts";
import * as A from "../src/lib/rise/after.ts";
import * as L from "../src/lib/rise/like.ts";
import * as R from "../src/lib/rise/rises.ts";
import { sessionNumber } from "../src/lib/rise/bars.ts";
import { bhAdjust } from "../src/lib/multiple-testing.ts";
import { filingsFrom, readEvents } from "./rise2-events.mjs";
import { readMarket } from "./rise3-after.mjs";

export const ID = "2026-12-30-cause9-state-when-news-lands";
const Z = S.STATE, CLOSE = S.STATES.filter((s) => s.id !== "lean").map((s) => s.id), AFTER = [5, 21];
/** Columns of a row: group (0 results, 1 papers, 2 ordinary day), stock, session, kinds, five readings, nine states, move over SPY, its part by the open, then for 5 and 21 sessions from the next open: gain over SPY, over like stocks; cost. */
export const COLS = 4 + 5 + CLOSE.length + 2 + 2 * AFTER.length + 1, AT = { state: 9, move: 9 + CLOSE.length, open: 10 + CLOSE.length, after: 11 + CLOSE.length, cost: COLS - 1 };
const round = (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(5)) : v);

/** FINRA's reports as kept: a stock's [session of settlement, shares short]. */
export function shortReports(dir, days, syms) {
  const on = (d) => { let lo = 0, hi = days.length; while (lo < hi) { const m = (lo + hi) >> 1; if (days[m] < d) lo = m + 1; else hi = m; } return lo; }, by = new Map(syms.map((s) => [s, []]));
  for (const f of readdirSync(dir).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) { const j = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")), t = on(j.date); if (t >= days.length) continue; for (const [s, x] of Object.entries(j.rows)) if (x[0] >= 0) by.get(s.toUpperCase().replace(/[-/ ]/g, "."))?.push([t, x[0]]); }
  return by;
}
export function world(dir, extras, shortDir) {
  const m = readMarket(dir), ev = readEvents(dir), from = filingsFrom(dir), ex = JSON.parse(readFileSync(extras, "utf8")).shares, si = shortReports(shortDir, m.days, m.syms), zero = sessionNumber(m.days[0]);
  return ready({ ...m, doubtAt: m.doubts.map((d) => d.map((q) => sessionNumber(q.day) - zero)), from: m.syms.map((s) => from.get(s) ?? Infinity), by: m.syms.map((s) => S.KINDS.map((k) => ev.get(s)?.get(k))), calendar: m.syms.map((s) => ev.get(s)?.get("results-calendar") ?? []), shares: m.syms.map((s) => ex[s] ?? []), shorts: m.syms.map((s) => si.get(s) ?? []) });
}
export function ready(w) {
  const T = w.days.length, start = w.days.findIndex((d) => d >= Z.from), known = w.C.map((c, i) => ({ c, price: w.P[i], spy: w.spy, have: w.have[i], since: Math.max(start, w.from[i]), papers: [...new Set(w.by[i].flatMap((x) => [...(x ?? [])]))].sort((p, q) => p - q), results: [...(w.by[i][0] ?? [])].sort((p, q) => p - q), shares: w.shares[i], shorts: w.shorts[i] }));
  return { ...w, T, start, known, open: w.days.findIndex((d) => d > R.HELD_BACK.to), last: w.days.findLastIndex((d) => d <= Z.lastDay) };
}
const lowest = (w, a) => (a >= w.open ? w.open : 0);
/** Why a stock's session e may not be used; null when it may. */
export function shutOut(w, i, e) {
  const a = e - 1;
  if (e < w.start || a < Z.past) return "before 2019";
  if (e > w.last) return "an open forward record holds it";
  if (R.touchesHeldBack(w.days[a - Z.past], w.days[e])) return "held-back years";
  if (!L.tradeable(w, i, a)) return "not on the main list that day";
  if (!(w.C[i][e] > 0)) return "no close that day";
  if (w.doubtAt[i].some((q) => q >= a - Z.past - 2 && q <= e + 1)) return "a price in doubt";
  return null;
}
const gain = (O, C, e, h) => C[e + h] / O[e + 1] - 1;
/** One row; null when the base cannot be read. */
function rowOf(w, group, i, e, mask, news) {
  const a = e - 1, c = w.C[i], x = F.baseAt(c, w.P[i], w.D[i], a); if (!x) return null;
  const st = S.stateAt(w.known[i], a, lowest(w, a)), spy = w.spy[e] / w.spy[a], g = c[e] / c[a], out = [group, i, e, mask, ...x, ...CLOSE.map((k) => st[k]), g / spy - 1, Math.abs(g / spy - 1) >= Z.move ? Math.log(w.O[i][e] / c[a] / (w.spyO[e] / w.spy[a])) / Math.log(g / spy) : NaN];
  if (group === 2) return [...out, NaN, NaN, NaN, NaN, NaN];
  // from the next open: like stocks chosen at the close before, without a paper that day or the day before
  const like = L.likeAt(w, i, a, (j) => !news[j].has(e) && !news[j].has(a));
  for (const h of AFTER) {
    const t = e + h; let s = NaN, l = NaN;
    if (t <= w.last && !R.touchesHeldBack(w.days[a], w.days[t]) && !w.doubtAt[i].some((q) => q > e && q <= t + 1)) {
      const r = gain(w.O[i], c, e, h), v = (like?.ids ?? []).filter((j) => !w.doubtAt[j].some((q) => q >= a && q <= t + 1)).map((j) => gain(w.O[j], w.C[j], e, h)).filter(Number.isFinite);
      s = r - gain(w.spyO, w.spy, e, h); if (v.length >= L.LIKE.least) l = r - v.reduce((p, q) => p + q, 0) / v.length;
    }
    out.push(s, l);
  }
  return [...out, A.costOf({ price: w.P[i][a], dollars: w.D[i][a] })];
}
export function rowsOf(w, part = 0, parts = 1) {
  const out = [], left = {}, news = w.known.map((k) => new Set(k.papers)), no = (g) => (y) => { const k = `${g}: ${y}`; left[k] = (left[k] ?? 0) + 1; };
  const jobs = [];
  for (let i = part; i < w.C.length; i += parts) {
    const n = S.newsOf(w.by[i], w.calendar[i], no("news"));
    for (const [g, list] of [[0, n.results], [1, n.papers]]) for (const x of list) { const y = shutOut(w, i, x.e); if (y) no(g ? "papers" : "results")(y); else jobs.push([x.e, g, i, x.mask]); }
    // ordinary days: one by lot in every two sessions, with no paper and no results a session either side
    for (let b = 0; b * Z.draw < w.T; b++) { const e = b * Z.draw + Math.floor(F.lotOf(Z.seed, i, b) * Z.draw); if (e >= w.T || e < w.start || w.known[i].since > e - 1 - Z.past || shutOut(w, i, e) || [e - 1, e, e + 1].some((t) => news[i].has(t)) || F.countIn(w.calendar[i], e - 1, e + 1)) continue; jobs.push([e, 2, i, 0]); }
  }
  jobs.sort((p, q) => p[0] - q[0] || p[2] - q[2]);
  for (const [e, g, i, mask] of jobs) { const r = rowOf(w, g, i, e, mask, news); if (r) out.push(...r); else no(["results", "papers", "ordinary days"][g])("the base cannot be read"); }
  return { rows: Float64Array.from(out), left };
}
/** The parts as columns, by session, then stock. */
export function columns(parts) {
  const all = parts.flatMap((p, k) => Array.from({ length: p.length / COLS }, (_, r) => [k, r * COLS])); all.sort((x, y) => parts[x[0]][x[1] + 2] - parts[y[0]][y[1] + 2] || parts[x[0]][x[1] + 1] - parts[y[0]][y[1] + 1]);
  return Array.from({ length: COLS }, (_, c) => Float64Array.from(all, ([k, o]) => parts[k][o + c]));
}
const load = (files) => columns(files.map((f) => { const b = readFileSync(f); return new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }));
const mean = (v) => (v.length ? v.reduce((p, q) => p + q, 0) / v.length : NaN);
const per = (n, k) => (n ? (1000 * k) / n : NaN);
/** 95% range of numbers per 1,000 and of a ratio, whole groups drawn again. */
function drawn(group, cols, f, times = 2000) {
  const g = new Map(); group.forEach((k, r) => { let z = g.get(k); if (!z) g.set(k, (z = new Float64Array(cols.length))); cols.forEach((c, j) => { z[j] += c[r]; }); });
  const v = [...g.keys()].sort((p, q) => p - q).map((k) => g.get(k)), out = [];
  for (let k = 0; k < times; k++) { const s = new Float64Array(cols.length); for (let j = 0; j < v.length; j++) { const z = v[Math.floor(F.lotOf(Z.seed, k, j) * v.length)]; for (let q = 0; q < s.length; q++) s[q] += z[q]; } out.push(f(s)); }
  return out[0].map((_, q) => { const s = out.map((o) => (Number.isFinite(o[q]) ? o[q] : 1e9)).sort((p, r) => p - r); return [s[Math.floor(times * 0.025)], s[Math.floor(times * 0.975)]]; });
}

/** Everything of one group (0 results, 1 papers) that the lines need: the base, the lean, and the flags by state and pair. */
function setUp(w, cols, g) {
  const ids = [], own = []; cols[0].forEach((v, r) => { if (v === g) ids.push(r); else if (v === 2) own.push(r); });
  const pick = (c) => Float64Array.from(ids, (r) => cols[c][r]), part = Uint8Array.from(ids, (r) => (cols[2][r] >= w.open ? 1 : 0)), m = w.days.map((d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1), month = Float64Array.from(ids, (r) => m[cols[2][r]]), quarter = month.map((x) => Math.floor(x / 3));
  const move = pick(AT.move), up = Uint8Array.from(move, (x) => (x >= Z.move ? 1 : 0)), down = Uint8Array.from(move, (x) => (x <= -Z.move ? 1 : 0)), kinds = g ? [1, 2, 3, 4, 5, 6, 7] : [];
  // the base on the five readings of round 9, fitted on one stretch of years and used on the other
  const scale = [4, 5, 6, 7, 8].map((c) => { const v = pick(c), a = mean([...v]); return [a, Math.sqrt(mean([...v].map((x) => (x - a) ** 2)))]; }), termsOf = (r) => [...F.terms([4, 5, 6, 7, 8].map((c) => cols[c][r]), scale.map((q) => q[0]), scale.map((q) => q[1])), ...kinds.map((k) => (cols[3][r] >> k) & 1)];
  const X = ids.map(termsOf), chance = (way, y) => { const w2 = [0, 1].map((v) => { const at = X.flatMap((_, r) => (part[r] === v ? [r] : [])); return F.fit(Array.from({ length: X[0].length }, (_, k) => Float64Array.from(at, (r) => X[r][k])), Uint8Array.from(at, (r) => y[r])); }); return { w: w2, p: Float64Array.from(X, (x, r) => F.chance(w2[1 - part[r]], x)) }; };
  const U = chance("up", up), D = chance("down", down), both = U.p.map((v, r) => v + D.p[r]), lean = U.p.map((v, r) => Math.log(v / D.p[r]));
  const band = (p) => F.bandsOf(quarter, p, Z.bands), bu = band(U.p), bd = band(D.p), bb = band(both), cut = new Map();
  for (const q of new Set(quarter)) { const v = [...lean].filter((_, r) => quarter[r] === q).sort((x, y) => y - x); cut.set(q, v[Math.ceil(v.length * Z.lean) - 1]); }
  const flags = Object.fromEntries(CLOSE.map((k, j) => [k, Int8Array.from(ids, (r) => cols[AT.state + j][r])])); flags.lean = Int8Array.from(lean, (v, r) => (v >= cut.get(quarter[r]) ? 1 : 0));
  // the same states on the same stocks' ordinary days
  const oq = own.map((r) => Math.floor(m[cols[2][r]] / 3)), oflags = Object.fromEntries(CLOSE.map((k, j) => [k, Int8Array.from(own, (r) => cols[AT.state + j][r])])); oflags.lean = Int8Array.from(own, (r, k) => { if (!cut.has(oq[k])) return -1; const x = termsOf(r), v = cols[2][r] >= w.open ? 0 : 1; return Math.log(F.chance(U.w[v], x) / F.chance(D.w[v], x)) >= cut.get(oq[k]) ? 1 : 0; });
  for (const [x, y] of S.PAIRS) { const two = (f) => Int8Array.from(f[x], (v, r) => (v < 0 || f[y][r] < 0 ? -1 : v & f[y][r])); flags[`${x}+${y}`] = two(flags); oflags[`${x}+${y}`] = two(oflags); }
  const late = (c) => Float64Array.from(ids, (r) => cols[c][r]);
  return { ids, part, month, quarter, up, down, U, D, both, cells: { up: quarter.map((q, r) => q * 64 + bu[r]), down: quarter.map((q, r) => q * 64 + bd[r]), both: quarter.map((q, r) => q * 64 + bb[r]), moodUp: bu.map((b, r) => part[r] * 64 + b), moodDown: bd.map((b, r) => part[r] * 64 + b) }, stock: pick(1), mask: pick(3), flags, own: { stock: Float64Array.from(own, (r) => cols[1][r]), up: Uint8Array.from(own, (r) => (cols[AT.move][r] >= Z.move ? 1 : 0)), down: Uint8Array.from(own, (r) => (cols[AT.move][r] <= -Z.move ? 1 : 0)), flags: oflags }, open: late(AT.open), after: AFTER.map((_, k) => ({ spy: late(AT.after + 2 * k), like: late(AT.after + 2 * k + 1) })), cost: late(AT.cost), scale };
}
const namesOf = (g) => [...S.STATES.map((s) => s.id), ...(g ? [] : S.PAIRS.map((p) => p.join("+")))], WHAT = Object.fromEntries([...S.STATES.map((s) => [s.id, s.what]), ...S.PAIRS.map((p) => [p.join("+"), p.map((k) => S.STATES.find((s) => s.id === k).what).join(", and ")])]);
/** One state of one group, all its figures but the corrected p's and the word. */
function cellOf(z, name) {
  const flag = z.flags[name], lean = name === "lean", mood = name === "mood", cu = lean ? z.cells.both : mood ? z.cells.moodUp : z.cells.up, cd = lean ? z.cells.both : mood ? z.cells.moodDown : z.cells.down, pu = lean ? z.both : z.U.p, pd = lean ? z.both : z.D.p;
  const make = (f) => { const u = S.side(f, z.up, pu, cu), d = S.side(f, z.down, pd, cd), lift = u.seen / u.like, fallLift = d.seen / d.like; return { u, d, lift, fallLift, tilt: lift / fallLift }; }, all = make(flag), there = flag.reduce((p, v) => p + (v === 1 ? 1 : 0), 0);
  const p = (log, part) => Math.max(S.pBy(log, part, z.month), S.pBy(log, part, z.stock)), tp = all.u.part.map((v, r) => v - all.d.part[r]);
  const at = []; flag.forEach((v, r) => { if (v === 1) at.push(r); });
  // the same stocks' ordinary days in the same state
  const os = new Map(); z.own.stock.forEach((s, k) => { if (z.own.flags[name][k] !== 1) return; let q = os.get(s); if (!q) os.set(s, (q = [0, 0, 0])); q[0]++; q[1] += z.own.up[k]; q[2] += z.own.down[k]; });
  const mine = at.filter((r) => (os.get(z.stock[r])?.[0] ?? 0) >= Z.ownDays), col = (f) => mine.map(f), od = [col(() => 1), col((r) => z.up[r]), col((r) => z.down[r]), col((r) => os.get(z.stock[r])[1] / os.get(z.stock[r])[0]), col((r) => os.get(z.stock[r])[2] / os.get(z.stock[r])[0])], sum = (v) => v.reduce((a, b) => a + b, 0), s = od.map(sum), tiltOwn = (q) => [q[1] / q[2] / (q[3] / q[4])], ownRange = mine.length ? drawn(col((r) => z.stock[r]), od, tiltOwn)[0] : [0, 1e9];
  const [rr, fr] = at.length ? drawn(at.map((r) => z.month[r]), [at.map(() => 1), at.map((r) => z.up[r]), at.map((r) => z.down[r])], (q) => [per(q[0], q[1]), per(q[0], q[2])]) : [[NaN, NaN], [NaN, NaN]];
  const big = (v) => at.filter((r) => v[r] && Number.isFinite(z.open[r])).map((r) => z.open[r]);
  return { what: WHAT[name], known: flag.reduce((q, v) => q + (v >= 0 ? 1 : 0), 0), there, stocks: new Set(at.map((r) => z.stock[r])).size, months: new Set(at.map((r) => z.month[r])).size, compared: S.compared(flag, cu),
    per1000: { rises: per(there, sum(at.map((r) => z.up[r]))), risesRange: rr, falls: per(there, sum(at.map((r) => z.down[r]))), fallsRange: fr, likeRises: per(S.compared(flag, cu), all.u.like), likeFalls: per(S.compared(flag, cd), all.d.like) },
    rises: all.u.seen, likeRises: all.u.like, falls: all.d.seen, likeFalls: all.d.like, lift: all.lift, fallLift: all.fallLift, tilt: all.tilt, p: p(Math.log(all.lift), all.u.part), fallP: p(Math.log(all.fallLift), all.d.part), tiltP: p(Math.log(all.tilt), tp),
    parts: [0, 1].map((v) => { const m = make(flag.map((f, r) => (z.part[r] === v ? f : -1))); return { lift: m.lift, fallLift: m.fallLift, tilt: m.tilt }; }),
    own: { events: mine.length, news: [per(s[0], s[1]), per(s[0], s[2])], ordinary: [per(s[0], s[3]), per(s[0], s[4])], tilt: tiltOwn(s)[0], from: ownRange[0], to: ownRange[1] },
    thereByTheOpen: { rises: mean(big(z.up)), falls: mean(big(z.down)) },
    fromTheNextOpen: Object.fromEntries(AFTER.map((h, k) => { const v = at.filter((r) => Number.isFinite(z.after[k].like[r])); return [h, { n: v.length, overSpy: mean(v.map((r) => z.after[k].spy[r]).filter(Number.isFinite)), overLike: mean(v.map((r) => z.after[k].like[r])), cost: mean(v.map((r) => z.cost[r])) }]; })) };
}
const lines = (z, at) => { const n = at.length, u = at.reduce((p, r) => p + z.up[r], 0), d = at.reduce((p, r) => p + z.down[r], 0); return { events: n, rises: per(n, u), falls: per(n, d) }; };
/** What was left from the next open for a state that tilts: over like stocks, after a round trip, months together. */
export function paysOf(z, name, way) {
  return AFTER.map((h, k) => { const at = []; z.flags[name].forEach((v, r) => { if (v === 1 && Number.isFinite(z.after[k].like[r])) at.push(r); }); const cut = A.clipOf([...z.after[k].like].filter(Number.isFinite)), x = at.map((r) => way * cut(z.after[k].like[r]) - z.cost[r]), t = A.monthlyT(at.map((r, j) => ({ month: z.month[r], x: x[j] })), h > 5 ? 2 : 1); return { h, n: at.length, afterCosts: t.mean, p: A.tail(t.t), parts: [0, 1].map((v) => mean(x.filter((_, j) => z.part[at[j]] === v))) }; });
}
/** The whole reckoning, for real and made-up markets alike. `others`: a p for every other test on the register. */
export function reckon(w, cols, others = []) {
  const res = { groups: {} }, order = [], zs = [];
  ["results", "papers"].forEach((name, g) => {
    const z = setUp(w, cols, g), all = z.ids.map((_, r) => r), G = (res.groups[name] = { all: { ...lines(z, all), stocks: new Set(z.stock).size, months: new Set(z.month).size }, years: {}, base: { fifthsBySize: [0, 1, 2, 3, 4].map((k) => lines(z, all.filter((r) => (z.cells.both[r] & 63) >> 1 === k))), said: { rises: 1000 * mean([...z.U.p]), falls: 1000 * mean([...z.D.p]) }, weights: { rises: z.U.w.map((v) => Array.from(v, (x) => x.toPrecision(12))), falls: z.D.w.map((v) => Array.from(v, (x) => x.toPrecision(12))) }, scale: z.scale.map((v) => v.map((x) => x.toPrecision(12))) }, readings: {}, kinds: {}, states: {} }); zs.push(z);
    for (const r of all) { const y = w.days[cols[2][z.ids[r]]].slice(0, 4); (G.years[y] ??= []).push(r); } for (const y of Object.keys(G.years)) G.years[y] = lines(z, G.years[y]);
    // each reading of the base by fifths of its quarter: a description, no line
    ["swing", "gain21", "gain63", "price", "dollars"].forEach((k, c) => { const b = F.bandsOf(z.quarter, Float64Array.from(z.ids, (r) => cols[4 + c][r]), 5); G.readings[k] = [0, 1, 2, 3, 4].map((v) => lines(z, all.filter((r) => b[r] === v))); });
    S.KINDS.forEach((k, b) => { const at = all.filter((r) => (z.mask[r] >> b) & 1); if (at.length) G.kinds[k] = lines(z, at); });
    if (g) G.withoutStakesAndInsiders = lines(z, all.filter((r) => z.mask[r] & 62));
    const big = (v) => mean(all.filter((r) => v[r] && Number.isFinite(z.open[r])).map((r) => z.open[r])); G.thereByTheOpen = { rises: big(z.up), falls: big(z.down) };
    G.fromTheNextOpen = Object.fromEntries(AFTER.map((h, k) => { const v = all.filter((r) => Number.isFinite(z.after[k].like[r])); return [h, { n: v.length, overSpy: mean(v.map((r) => z.after[k].spy[r]).filter(Number.isFinite)), overLike: mean(v.map((r) => z.after[k].like[r])), cost: mean(v.map((r) => z.cost[r])) }]; }));
    for (const s of namesOf(g)) { const c = (G.states[s] = cellOf(z, s)); order.push([c, "p"], [c, "fallP"], [c, "tiltP"]); }
  });
  const adj = bhAdjust([...order.map(([c, k]) => c[k]), ...others]); order.forEach(([c, k], j) => { c[k.replace("p", "q").replace("P", "Q")] = adj[j]; });
  res.family = { own: order.length, others: others.length };
  const pays = [];
  ["results", "papers"].forEach((name, g) => { for (const s of namesOf(g)) { const c = res.groups[name].states[s]; c.word = S.wordOf(c, c.q, c.fallQ, c.tiltQ); if (c.word.startsWith("tilts")) { c.pays = paysOf(zs[g], s, c.word === "tilts to rises" ? 1 : -1); pays.push(...c.pays); } } });
  if (pays.length) { const a = bhAdjust([...pays.map((x) => x.p), ...order.map(([c, k]) => c[k]), ...others]); pays.forEach((x, j) => { x.q = a[j]; x.word = x.q <= Z.q && x.afterCosts > 0 && x.parts.every((v) => v > 0) ? "something was left" : "nothing left that pays"; }); }
  return res;
}
/** Rises and falls to expect at the rate of all, and the smallest tilt that many could show 8 times in 10 at a two-sided p of 0.05 in 1,300. */
const atRate = (u, d) => ({ atTheRateOfAll: { rises: u, falls: d }, smallestTilt: Math.exp((L.zOf(1 - 0.05 / 1300 / 2) + L.zOf(0.8)) * Math.sqrt(1 / u + 1 / d)) });
function counts(w, cols) {
  const out = { registerId: ID, what: "events behind each state; rises and falls are counted over all events together, never by a state", groups: {} };
  ["results", "papers", "ordinary days"].forEach((name, g) => {
    const at = []; cols[0].forEach((v, r) => { if (v === g) at.push(r); }); const up = at.filter((r) => cols[AT.move][r] >= Z.move).length, down = at.filter((r) => cols[AT.move][r] <= -Z.move).length, year = (r) => w.days[cols[2][r]].slice(0, 4), G = (out.groups[name] = { events: at.length, stocks: new Set(at.map((r) => cols[1][r])).size, per1000: { rises: per(at.length, up), falls: per(at.length, down) }, years: {}, states: {} });
    for (const r of at) G.years[year(r)] = (G.years[year(r)] ?? 0) + 1;
    if (g === 1) G.kinds = Object.fromEntries(S.KINDS.map((k, b) => [k, at.filter((r) => (cols[3][r] >> b) & 1).length]));
    const one = (f) => { const known = at.filter((r) => f(r) >= 0), there = known.filter((r) => f(r) === 1), years = {}; for (const r of there) years[year(r)] = (years[year(r)] ?? 0) + 1; return { known: known.length, there: there.length, share: there.length / known.length, stocks: new Set(there.map((r) => cols[1][r])).size, months: new Set(there.map((r) => w.days[cols[2][r]].slice(0, 7))).size, years, ...atRate(there.length * up / at.length, there.length * down / at.length) }; }, col = (k) => (r) => cols[AT.state + CLOSE.indexOf(k)][r];
    for (const k of CLOSE) G.states[k] = one(col(k));
    G.states.lean = { known: at.length, there: Math.round(at.length * Z.lean), share: Z.lean, ...atRate(up * Z.lean, down * Z.lean) };
    if (!g) for (const [x, y] of S.PAIRS) G.states[`${x}+${y}`] = one((r) => { const p = col(x)(r), q = col(y)(r); return p < 0 || q < 0 ? -1 : p & q; });
  });
  return out;
}

/** A made-up market: wild and calm stocks, results and papers by lot with jumps on them. `hidden`: "tilt", news after a quiet spell jumps up more often; "both", heavily shorted stocks move more both ways. */
export function madeUp({ hidden = "none", seed = 7, stocks = 900 } = {}) {
  const days = [], end = Date.parse("2026-12-24"); for (let t = Date.parse("2018-01-02"); t <= end; t += 86_400_000) { const k = new Date(t).getUTCDay(); if (k > 0 && k < 6) days.push(new Date(t).toISOString().slice(0, 10)); }
  const T = days.length; let s = seed >>> 0; const u = () => { s = (s + 0x6d2b79f5) >>> 0; let r = Math.imul(s ^ (s >>> 15), 1 | s); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }, z = () => Math.sqrt(-2 * Math.log(u() + 1e-300)) * Math.cos(2 * Math.PI * u());
  const spy = new Float64Array(T); let m = 100; for (let t = 0; t < T; t++) spy[t] = m *= Math.exp(0.01 * z());
  const w = { days, spy, spyO: spy, syms: [], sector: [], C: [], P: [], D: [], O: [], have: [], from: [], by: [], calendar: [], shares: [], shorts: [], doubtAt: [] };
  for (let i = 0; i < stocks; i++) {
    const wild = 0.012 + 0.03 * u() ** 2, by = S.KINDS.map(() => []), short = [], counts = []; let n = 1e6 * Math.exp(4 * u());
    const each = 12 + 60 * u(); for (let t = 5 + Math.floor(60 * u()); t < T; t += 60 + Math.floor(7 * u())) by[0].push(t);
    for (let t = Math.floor(each * u()); t < T; t += 1 + Math.floor(-Math.log(u() + 1e-12) * each)) by[1 + Math.floor(7 * u())].push(t);
    for (const t of by[0]) { n *= u() < 0.12 ? 1.1 : 1.002; counts.push([t, Math.max(0, t - 3), n]); }
    let si = u() < 0.2 ? 0.13 : 0.03; for (let t = 0; t < T; t += 11) { si = Math.max(0.001, si + 0.004 * z()); const k = counts.filter((q) => q[0] <= t).pop(); if (k) short.push([t, si * k[2]]); }
    const all = [...new Set(by.flat())].sort((p, q) => p - q), jump = new Float64Array(T);
    all.forEach((t, k) => { const r = by[0].includes(t), quiet = k > 0 && t - all[k - 1] > Z.quiet + 1, x = short.filter((q) => q[0] + Z.shortLag <= t - 1).pop(), c = counts.filter((q) => q[0] <= t - 1).pop(), heavy = x && c && x[1] / c[2] >= Z.shorted; let j = z() * wild * (r ? 3 : 1.6) * (u() < 0.1 ? 2.5 : 1); if (hidden === "tilt" && quiet && u() < 0.12) j += 0.2; if (hidden === "both" && heavy) j *= 1.7; jump[t] = j; });
    const c = new Float64Array(T), o = new Float64Array(T); let p = 8 + 60 * u(), pull = Math.log(p);
    for (let t = 0; t < T; t++) { const q = p * Math.exp(0.7 * jump[t]); o[t] = q; p *= Math.exp(Math.log(spy[t] / (spy[t - 1] ?? spy[0])) + jump[t] + wild * z() * (u() < 0.02 ? 3.5 : 1) - 0.004 * (Math.log(p) - pull)); c[t] = p; }
    const h = new Int32Array(T + 1); for (let t = 0; t < T; t++) h[t + 1] = h[t] + 1;
    w.syms.push(`S${String(i).padStart(4, "0")}`); w.sector.push(`T${i % 8}`); w.C.push(c); w.P.push(c); w.O.push(o); w.D.push(new Float64Array(T).fill(1.5e6 * Math.exp(4 * u()))); w.have.push(h); w.from.push(0); w.by.push(by); w.calendar.push([]); w.shares.push(counts); w.shorts.push(short); w.doubtAt.push([]);
  }
  return ready(w);
}
/** The made-up market in the files the real one comes in, for the second program. */
function dump(w, dir) {
  mkdirSync(`${dir}/short`, { recursive: true }); const buf = (rows, T2) => Buffer.concat(rows.map((x) => Buffer.from(T2.from(x).buffer)));
  writeFileSync(`${dir}/board.json`, JSON.stringify({ days: w.days, spy: [...w.spy], syms: w.syms, sector: w.sector, from: w.syms.map(() => w.days[0]) })); writeFileSync(`${dir}/board.bin`, Buffer.concat([buf(w.C, Float64Array), buf(w.P, Float32Array), buf(w.D, Float32Array)]));
  writeFileSync(`${dir}/opens.json`, JSON.stringify({ spy: [...w.spyO], doubts: {} })); writeFileSync(`${dir}/opens.bin`, buf(w.O, Float64Array));
  writeFileSync(`${dir}/events.json`, JSON.stringify({ events: Object.fromEntries(w.syms.map((s, i) => [s, Object.fromEntries(S.KINDS.map((k, j) => [k, w.by[i][j]]))])), filings: Object.fromEntries(w.syms.map((s) => [s, 0])) })); writeFileSync(`${dir}/extras.json`, JSON.stringify({ shares: Object.fromEntries(w.syms.map((s, i) => [s, w.shares[i]])) }));
  const by = new Map(); w.shorts.forEach((x, i) => { for (const [t, n] of x) { let z = by.get(t); if (!z) by.set(t, (z = {})); z[w.syms[i]] = [n]; } }); for (const [t, z] of by) writeFileSync(`${dir}/short/${w.days[t]}.json`, JSON.stringify({ date: w.days[t], rows: z }));
}
const say = (r) => { for (const [g, G] of Object.entries(r.groups)) { console.log(g, JSON.stringify(G.all, round), "size fifths", G.base.fifthsBySize.map((q) => `${q.rises.toFixed(1)}/${q.falls.toFixed(1)}`).join(" "), "open", JSON.stringify(G.thereByTheOpen, round), JSON.stringify(G.fromTheNextOpen, round)); for (const [k, c] of Object.entries(G.states)) console.log("  ", k.padEnd(14), String(c.there).padStart(6), Object.values(c.per1000).filter((v) => typeof v === "number").map((v) => v.toFixed(1)).join(" "), "lift", c.lift.toFixed(2), c.p.toExponential(1), "falls", c.fallLift.toFixed(2), c.fallP.toExponential(1), "tilt", c.tilt.toFixed(2), c.tiltP.toExponential(1), c.parts.map((x) => x.tilt.toFixed(2)).join("/"), "own", c.own.tilt.toFixed(2), c.own.from.toFixed(2), "-", c.own.to.toFixed(2), "|", c.word, c.pays ? JSON.stringify(c.pays, round) : ""); } };

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, ...a] = process.argv.slice(2), t0 = Date.now(), light = (dir) => { const j = JSON.parse(readFileSync(`${dir}/board.json`, "utf8")); return { days: j.days, open: j.days.findIndex((d) => d > R.HELD_BACK.to) }; };
  if (mode === "rows") { const { rows, left } = rowsOf(world(a[0], a[1], a[2]), Number(a[3]), Number(a[4])); writeFileSync(a[5], Buffer.from(rows.buffer)); writeFileSync(`${a[5]}.left.json`, JSON.stringify(left)); console.log(a[3], rows.length / COLS, "rows"); }
  else if (mode === "counts") { const o = counts(light(a[0]), load(a.slice(2))); o.leftOut = {}; for (const f of a.slice(2)) for (const [k, v] of Object.entries(JSON.parse(readFileSync(`${f}.left.json`, "utf8")))) o.leftOut[k] = (o.leftOut[k] ?? 0) + v; writeFileSync(a[1], `${JSON.stringify(o, round, 1)}\n`); console.log(JSON.stringify(o, round)); }
  else if (mode === "score") {
    const entries = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8")).entries; if (!entries.some((e) => e.id === ID)) throw new Error("not registered");
    const { registerPs } = await import("./sig21.mjs"), X = await import("../src/lib/sig21/study.ts"), others = [...(await registerPs(entries.filter((e) => e.id !== ID))), ...new Array(X.MANY[X.BATCH_ID]).fill(1)];
    if (process.env.OTHERS) writeFileSync(process.env.OTHERS, JSON.stringify(others));
    const r = reckon(light(a[0]), load(a.slice(2)), others); writeFileSync(a[1], `${JSON.stringify({ registerId: ID, rule: Z, ...r }, round, 1)}\n`); say(r);
  } else if (mode === "trial") { const w = madeUp({ hidden: a[0], seed: Number(a[1] ?? 7) }); say(reckon(w, columns([rowsOf(w).rows]), new Array(1000).fill(1))); }
  else if (mode === "dump") dump(madeUp({ hidden: a[0], seed: Number(a[1]) }), a[2]);
  else if (mode === "try") { const r = reckon(light(a[0]), load(a.slice(2)), new Array(1000).fill(1)); writeFileSync(a[1], JSON.stringify({ ...r }, round, 1)); say(r); }
  else { console.error("usage: cause9-state.mjs rows|counts|score|trial|dump|try"); process.exit(2); }
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s, ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
}
