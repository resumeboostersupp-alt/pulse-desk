// The event building and the tests of register entries 2026-12-13-catalysts4-event-study and
// 2026-12-13-catalysts4-after-the-news, kept apart from the file reading in scripts/catalyst-study.mjs so they can be
// tested with fixtures (scripts/catalyst-study.test.mjs). Every number here is the register's: change one and it is a
// new entry.
import { dropRepeats } from "./catalyst-size-lib.mjs";
import { bhAdjust, normCdf } from "../src/lib/multiple-testing.ts";

export const FIRST_DAY = "2010-01-01";
export const LAST_DAY = "2026-11-27";
export const MIN_PRICE = 1;
export const DV_DAYS = 20;
export const BIG = 0.25;
export const MID = 0.1;
export const MIN_CELL = 30;
export const RATIO_MIN = 1.5;
export const Q = 0.1;
export const BASE_GAP = 5;
export const PLACEBO_SHIFT = 10;
export const SURPRISE_DAYS = 3;
export const AFTER = { hJudged: 20, hReported: 5, move: 0.1, costOver10: 0.005, costUnder10: 0.02, minGroup: 10, minGroups: 8 };

export const DV_BUCKETS = ["under $1M a day", "$1M-$10M", "$10M-$100M", "$100M+"];
export const PRICE_BUCKETS = ["under $10", "$10+"];
export const dvBucket = (dv) => (dv < 1e6 ? 0 : dv < 1e7 ? 1 : dv < 1e8 ? 2 : 3);
export const priceBucket = (p) => (p < 10 ? 0 : 1);
export const quarterOf = (d) => `${d.slice(0, 4)}Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
const DAYMS = 86400000;
const dayNum = (d) => Math.round(Date.parse(d + "T00:00:00Z") / DAYMS);
const ok = (x) => x != null && x > 0;
const ln = (a, b) => (ok(a) && ok(b) ? Math.log(b / a) : null);

/** The point-in-time facts at row k needed by every window (rows k-20..k+1 with close and volume): null when missing. */
export function windowAt(p, k, from = FIRST_DAY, to = LAST_DAY) {
  if (k - DV_DAYS < 0 || k + 1 >= p.dates.length) return null;
  const d = p.dates[k];
  if (d < from || d > to) return null;
  let dv = 0, vol = 0;
  for (let i = k - DV_DAYS; i <= k - 1; i++) {
    if (!ok(p.close[i]) || !ok(p.volume[i])) return null;
    dv += p.close[i] * p.volume[i];
    vol += p.volume[i];
  }
  if (!ok(p.close[k + 1]) || !(p.close[k - 1] >= MIN_PRICE)) return null;
  const R = ln(p.close[k - 1], p.close[k + 1]);
  if (R == null) return null;
  return { d, k, R, dv: dv / DV_DAYS, vol20: vol / DV_DAYS, before: p.close[k - 1] };
}

/** One event's figures (procedure of the event-study entry); null when the window is incomplete. */
export function eventAt(p, k) {
  const w = windowAt(p, k);
  if (!w) return null;
  const c = p.close;
  const P = ln(c[k - 6], c[k - 1]);
  const at = (h) => (k + h < c.length ? ln(c[k - 1], c[k + h]) : null);
  const heldAt = (h) => {
    if (Math.abs(w.R) < MID) return null;
    const m = k + 1 + h < c.length ? ln(c[k - 1], c[k + 1 + h]) : null;
    return m == null ? null : Math.sign(w.R) * m >= 0.5 * Math.abs(w.R);
  };
  const vr = ok(p.volume[k]) && ok(p.volume[k + 1]) && w.vol20 > 0 ? (p.volume[k] + p.volume[k + 1]) / 2 / w.vol20 : null;
  const pk = k + PLACEBO_SHIFT;
  const placebo = pk + 1 < c.length ? ln(c[pk - 1], c[pk + 1]) : null;
  return {
    d: w.d, k, q: quarterOf(w.d), R: w.R, dvb: dvBucket(w.dv), pb: priceBucket(w.before), before: w.before,
    runup: P == null ? null : Math.abs(P) + Math.abs(w.R) > 0 ? Math.abs(P) / (Math.abs(P) + Math.abs(w.R)) : null,
    m5: at(5), m20: at(20), held5: heldAt(5), held20: heldAt(20), volRatio: vr, placebo,
  };
}

/** A stock's kept listing rows (repeats dropped; listings with no price row counted). */
export function listingRows(p, listingDates) {
  const kept = dropRepeats(listingDates);
  const at = new Map(p.dates.map((d, i) => [d, i]));
  const rows = [];
  let noRow = 0;
  for (const d of kept) {
    const k = at.get(d);
    if (k == null) noRow++;
    else rows.push(k);
  }
  return { kept, rows, noRow, repeat: new Set(listingDates).size - kept.length };
}

/** Base windows of one stock: every row with a complete window and no kept listing within BASE_GAP sessions. Adds to `acc`. */
export function addBase(acc, p, listingKs) {
  const near = new Uint8Array(p.dates.length);
  for (const k of listingKs) for (let i = Math.max(0, k - BASE_GAP); i <= Math.min(p.dates.length - 1, k + BASE_GAP); i++) near[i] = 1;
  for (let j = DV_DAYS; j + 1 < p.dates.length; j++) {
    if (near[j]) continue;
    const w = windowAt(p, j);
    if (!w) continue;
    const big = Math.abs(w.R) >= BIG ? 1 : 0;
    const keys = [`dv${dvBucket(w.dv)}`, `p${priceBucket(w.before)}`];
    const q = quarterOf(w.d);
    for (const b of keys) {
      const t = (acc.total[b] ??= { n: 0, big: 0 });
      t.n++; t.big += big;
      const qt = ((acc.byQ[b] ??= {})[q] ??= { n: 0, big: 0 });
      qt.n++; qt.big += big;
    }
  }
}

/** Match surprise rows to kept listing rows within SURPRISE_DAYS calendar days. */
export function matchSurprise(p, keptDates, surpriseRows) {
  const out = [];
  let unmatched = 0;
  const at = new Map(p.dates.map((d, i) => [d, i]));
  for (const s of surpriseRows) {
    let best = null;
    for (const d of keptDates) {
      const gap = Math.abs(dayNum(d) - dayNum(s.date));
      if (gap <= SURPRISE_DAYS && (best == null || gap < best.gap)) best = { d, gap };
    }
    const k = best ? at.get(best.d) : undefined;
    if (k == null) { unmatched++; continue; }
    out.push({ k, kind: s.pct > 0 ? "beat" : s.pct < 0 ? "miss" : "inline" });
  }
  return { out, unmatched };
}

const quant = (xs, f) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * f;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
};
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10000) / 10000);
const share = (xs, f) => (xs.length ? r4(xs.filter(f).length / xs.length) : null);

/** The descriptive figures of one cell. */
export function cellFigures(events) {
  const absR = events.map((e) => Math.abs(e.R));
  const bigs = events.filter((e) => Math.abs(e.R) >= BIG);
  const h5 = events.map((e) => e.held5).filter((x) => x != null);
  const h20 = events.map((e) => e.held20).filter((x) => x != null);
  return {
    n: events.length,
    medianAbs: r4(quant(absR, 0.5)), p90Abs: r4(quant(absR, 0.9)),
    median5: r4(quant(events.map((e) => e.m5).filter((x) => x != null).map(Math.abs), 0.5)),
    median20: r4(quant(events.map((e) => e.m20).filter((x) => x != null).map(Math.abs), 0.5)),
    share10: share(absR, (x) => x >= MID), share25: share(absR, (x) => x >= BIG),
    big25: bigs.length, big25Up: share(bigs, (e) => e.R > 0),
    runupShare: r4(quant(events.map((e) => e.runup).filter((x) => x != null), 0.5)),
    held5: h5.length ? r4(h5.filter(Boolean).length / h5.length) : null, held5N: h5.length,
    held20: h20.length ? r4(h20.filter(Boolean).length / h20.length) : null, held20N: h20.length,
    volRatio: r4(quant(events.map((e) => e.volRatio).filter((x) => x != null), 0.5)),
    first: events.length ? events.reduce((a, e) => (e.d < a ? e.d : a), events[0].d) : null,
    last: events.length ? events.reduce((a, e) => (e.d > a ? e.d : a), events[0].d) : null,
  };
}

/** H1 for one cell: x_i = 1{|R|>=25%} - b_i, clustered by quarter. `pick` gives the move (R or placebo). */
export function h1Cell(events, base, bucketKey, pick = (e) => e.R) {
  const rows = [];
  for (const e of events) {
    const m = pick(e);
    if (m == null) continue;
    const qb = base.byQ[bucketKey]?.[e.q];
    if (!qb || !qb.n) continue;
    rows.push({ d: e.d, q: e.q, hit: Math.abs(m) >= BIG ? 1 : 0, b: qb.big / qb.n });
  }
  const n = rows.length;
  const pooled = base.total[bucketKey] && base.total[bucketKey].n ? base.total[bucketKey].big / base.total[bucketKey].n : null;
  if (n < MIN_CELL) return { n, tested: false, share25: n ? r4(rows.reduce((a, r) => a + r.hit, 0) / n) : null, base: r4(pooled), p: null };
  const x = rows.map((r) => r.hit - r.b);
  const mean = x.reduce((a, v) => a + v, 0) / n;
  const byQ = new Map();
  rows.forEach((r, i) => byQ.set(r.q, (byQ.get(r.q) ?? 0) + (x[i] - mean)));
  const se = Math.sqrt([...byQ.values()].reduce((a, s) => a + s * s, 0)) / n;
  const z = se > 0 ? mean / se : mean > 0 ? Infinity : 0;
  const p = 1 - normCdf(z);
  const sorted = [...rows].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  const half = Math.floor(n / 2);
  const halfOf = (rs) => ({ n: rs.length, share25: r4(rs.reduce((a, r) => a + r.hit, 0) / rs.length), base: r4(rs.reduce((a, r) => a + r.b, 0) / rs.length) });
  const share25 = rows.reduce((a, r) => a + r.hit, 0) / n;
  return { n, tested: true, share25: r4(share25), base: r4(pooled), ratio: pooled ? r4(share25 / pooled) : null, mean: r4(mean), se: r4(se), z: r4(z), p, halves: [halfOf(sorted.slice(0, half)), halfOf(sorted.slice(half))], quarters: byQ.size };
}

/** Apply BH over the tested cells and the pass rule; mutates and returns the cells. */
export function judgeCells(cells) {
  const tested = cells.filter((c) => c.h1.tested);
  const adj = bhAdjust(tested.map((c) => c.h1.p));
  tested.forEach((c, i) => {
    c.h1.bhP = r4(adj[i]);
    const halvesOk = c.h1.halves.every((h) => h.share25 > h.base);
    c.h1.pass = adj[i] < Q && c.h1.ratio != null && c.h1.ratio >= RATIO_MIN && halvesOk;
    c.h1.verdict = c.h1.pass ? "passed" : "did not pass";
    c.h1.p = r4(c.h1.p);
  });
  for (const c of cells) if (!c.h1.tested) c.h1.verdict = "too few to tell";
  return cells;
}

/** After-the-news NET for one event (entry close[k+1+shift], h sessions); null when a row is missing. */
export function afterNet(p, spyAt, k, sign, h, shift = 0) {
  const e = k + 1 + shift, x = e + h;
  if (x >= p.close.length) return null;
  const a = p.close[e], b = p.close[x];
  const sa = spyAt.get(p.dates[e]), sb = spyAt.get(p.dates[x]);
  if (!ok(a) || !ok(b) || !ok(sa) || !ok(sb)) return null;
  const cost = a >= 10 ? AFTER.costOver10 : AFTER.costUnder10;
  return sign * (Math.log(b / a) - Math.log(sb / sa)) - cost;
}

/** One after-the-news part: rows {q, net} → the group test. */
export function afterPart(rows) {
  const g = new Map();
  for (const r of rows) { const a = g.get(r.q) ?? []; a.push(r.net); g.set(r.q, a); }
  const groups = [...g.entries()].filter(([, a]) => a.length >= AFTER.minGroup).sort(([a], [b]) => (a < b ? -1 : 1)).map(([q, a]) => ({ q, mean: a.reduce((s, v) => s + v, 0) / a.length }));
  const events = rows.length;
  const pos = events ? r4(rows.filter((r) => r.net > 0).length / events) : null;
  const allMean = events ? r4(rows.reduce((s, r) => s + r.net, 0) / events) : null;
  if (groups.length < AFTER.minGroups) return { events, groups: groups.length, tested: false, mean: allMean, pos, p: null };
  const ms = groups.map((x) => x.mean);
  const mean = ms.reduce((s, v) => s + v, 0) / ms.length;
  const sd = Math.sqrt(ms.reduce((s, v) => s + (v - mean) ** 2, 0) / (ms.length - 1));
  const t = sd > 0 ? mean / (sd / Math.sqrt(ms.length)) : 0;
  const h = Math.floor(ms.length / 2);
  const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  return { events, groups: groups.length, tested: true, mean: r4(mean), t: r4(t), p: 1 - normCdf(t), halves: [r4(avg(ms.slice(0, h))), r4(avg(ms.slice(h)))], pos, eventMean: allMean };
}

export function judgeParts(parts) {
  const tested = parts.filter((x) => x.r20.tested);
  const adj = bhAdjust(tested.map((x) => x.r20.p));
  tested.forEach((x, i) => {
    x.r20.bhP = r4(adj[i]);
    x.r20.p = r4(x.r20.p);
    x.ok = adj[i] < Q && x.r20.mean > 0 && x.r20.halves.every((h) => h != null && h > 0);
    x.verdict = x.ok ? "passed" : "did not pass";
  });
  for (const x of parts) if (!x.r20.tested) { x.ok = false; x.verdict = "too few to tell"; }
  const judged = parts.filter((x) => x.verdict !== "too few to tell");
  const verdict = !judged.length ? "too few to tell" : judged.some((x) => x.ok) ? (judged.every((x) => x.ok) && judged.length === parts.length ? "passed" : "passed in part") : "did not pass";
  return verdict;
}
