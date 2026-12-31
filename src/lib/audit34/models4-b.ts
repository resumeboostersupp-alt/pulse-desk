// audit34, program B: the figures of models4.ts again, from the raw rows and by other sums (running totals in place of
// lists of differences, halving in place of Newton's steps). It takes types from program A and nothing else. RIGHT holds
// each choice once, so that a test can plant one mistake at a time and see the two programs part.
import type { PropFigures, PropRow, TrailFigures, TrailRow } from "./models4.ts";

export const RIGHT = {
  firstRowOnly: true, currentRecordOnly: true, groupByDay: true, receptionsPrefix: "KXNFLREC-", bands: 10,
  windowMin: 180, reports: 3, openEnd: 1, from: 0, before: 3, weighted: true, missIs: "reading less centre" as "reading less centre" | "centre less reading",
};
export type Rules = typeof RIGHT;

/** The slope where both score sums are zero, found by halving twice. */
function slopeByHalving(pts: ReadonlyArray<{ x: number; y: number }>): number | null {
  const yes = pts.reduce((s, p) => s + p.y, 0), avg = pts.reduce((s, p) => s + p.x, 0) / (pts.length || 1);
  if (!yes || yes === pts.length || Math.max(...pts.map((p) => Math.abs(p.x - avg))) < 1e-12) return null;
  const chance = (a: number, b: number, x: number) => 1 / (1 + Math.exp(-(a + b * (x - avg))));
  const best = (b: number) => { let lo = -1500, hi = 1500; for (let k = 0; k < 90; k++) { const a = (lo + hi) / 2; if (pts.reduce((s, p) => s + chance(a, b, p.x), 0) > yes) hi = a; else lo = a; } return (lo + hi) / 2; };
  const pull = (b: number) => { const a = best(b); return pts.reduce((s, p) => s + (p.y - chance(a, b, p.x)) * (p.x - avg), 0); };
  if (pull(-100) < 0 || pull(100) > 0) return null;
  let lo = -100, hi = 100;
  for (let k = 0; k < 60; k++) { const b = (lo + hi) / 2; if (pull(b) > 0) lo = b; else hi = b; }
  return (lo + hi) / 2;
}

export function propsB(rows: readonly PropRow[], day: string, is: Rules = RIGHT): PropFigures | null {
  const seen = new Set<string>(), days = new Map<string, { n: number; d: number }>(), rec: Array<{ x: number; y: number }> = [];
  const bands = { o: new Map<number, [number, number, number]>(), p: new Map<number, [number, number, number]>() };
  let n = 0, so = 0, sp = 0, yes = 0;
  for (const r of [...rows].sort((a, b) => Date.parse(a.made) - Date.parse(b.made))) {
    if (is.firstRowOnly && seen.has(r.subject)) continue;
    seen.add(r.subject);
    if (is.currentRecordOnly && (typeof r.throughWeek !== "number" || r.seasonMissing !== "0")) continue;
    if (r.ours === null || r.quoted === null || r.quoted <= 0 || r.quoted >= 1 || r.hit === null || Date.parse(r.due) >= Date.parse(day) + 864e5) continue;
    const y = Number(r.hit), o = r.ours < 0 ? 0 : r.ours > 1 ? 1 : r.ours, p = r.quoted, eo = o * o - 2 * o * y + y, ep = p * p - 2 * p * y + y;
    n++; so += eo; sp += ep; yes += y;
    const key = is.groupByDay ? r.due.slice(0, 10) : r.subject, d = days.get(key) ?? { n: 0, d: 0 };
    d.n++; d.d += eo - ep; days.set(key, d);
    for (const [m, x] of [[bands.o, o], [bands.p, p]] as const) { const k = Math.min(is.bands - 1, Math.trunc(x * is.bands)), b = m.get(k) ?? [0, 0, 0]; m.set(k, [b[0] + 1, b[1] + x, b[2] + y]); }
    if (r.subject.startsWith(is.receptionsPrefix)) { const c = Math.max(1e-4, Math.min(1 - 1e-4, o)); rec.push({ x: Math.log(c) - Math.log(1 - c), y }); }
  }
  if (!n) return null;
  const gap = (so - sp) / n, G = days.size, base = yes / n;
  const se = G > 1 ? Math.sqrt(([...days.values()].reduce((s, d) => s + (d.d - d.n * gap) ** 2, 0) * G) / (G - 1)) / n : null;
  // Resolution as the spread of the bands' shares: sum of (yes squared / count) less the whole.
  const split = (m: Map<number, [number, number, number]>) => { let rel = 0, res = 0; for (const [k, x, y] of m.values()) { rel += (x - y) ** 2 / k; res += (y * y) / k; } return { rel: rel / n, res: res / n - base * base, unc: base - base * base }; };
  return { n, days: G, brierOurs: so / n, brierPrice: sp / n, gap, se, t: se ? gap / se : null, ours: split(bands.o), price: split(bands.p), receptions: { n: rec.length, slope: slopeByHalving(rec) } };
}

/** A range's two ends in whole degrees, read from the words anew. */
function ends(label: string): [number | null, number | null] | null {
  const s = label.replace(/\*/g, ""), n = [...s.matchAll(/(?<![\d])-?\d+/g)].map((m) => Number(m[0])), a = n[0];
  if (a === undefined || /celsius|°\s*C\b/i.test(s)) return null;
  if (/above|higher|more/i.test(s) && /\bor\b/i.test(s) || /\d\s*°?\s*F?\s*\+/.test(s)) return [a, null];
  if (/below|lower|less/i.test(s) && /\bor\b/i.test(s)) return [null, a];
  if (/^\s*(<|below|under|less)/i.test(s)) return [null, a - 1];
  if (/^\s*(>|above|over|more|greater)/i.test(s)) return [a + 1, null];
  if (n[1] === undefined) return null;
  const b = a >= 0 ? Math.abs(n[1]) : n[1]; // a dash between two numbers is not a minus
  return [Math.min(a, b), Math.max(a, b)];
}

export function trailB(rows: readonly TrailRow[], day: string, is: Rules = RIGHT): TrailFigures {
  type G = { date: string; at: string; trail: NonNullable<TrailRow["trail"]>; w: number; wm: number; value: number | null; seen: Set<string> };
  const groups = new Map<string, G>();
  for (const r of [...rows].sort((a, b) => Date.parse(a.made) - Date.parse(b.made) || (a.subject < b.subject ? -1 : 1))) {
    const cut = r.title.lastIndexOf(" high, "), date = r.title.slice(cut + 7), h = new Date(r.made).getUTCHours();
    if (cut < 1 || !r.trail || r.made.slice(0, 10) !== date || h < is.from || h >= is.before) continue;
    const g: G = groups.get(r.title) ?? { date, at: r.trail.at, trail: r.trail, w: 0, wm: 0, value: null, seen: new Set() };
    groups.set(r.title, g);
    if (g.seen.has(r.subject)) continue;
    g.seen.add(r.subject);
    g.value ??= r.value;
    const e = ends(r.label);
    if (!e || r.ours === null) continue;
    const m = e[1] === null ? e[0]! + is.openEnd : e[0] === null ? e[1] - is.openEnd : e[0] + (e[1] - e[0]) / 2, w = is.weighted ? r.ours : r.ours > 0 ? 1 : 0;
    g.w += w; g.wm += w * m;
  }
  const pts: Array<{ x: number; y: number; d: string }> = [];
  let under90 = 0;
  for (const g of groups.values()) {
    if (g.value === null || g.date > day || !(g.w > 0)) continue;
    const start = Date.parse(g.trail.dayStart), end = Date.parse(g.at);
    let k = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [min, f] of g.trail.temps ?? []) {
      const when = start + min * 6e4;
      if (when > end || when < end - is.windowMin * 6e4) continue;
      const x = (when - end) / 36e5;
      k++; sx += x; sy += f; sxx += x * x; sxy += x * f;
    }
    const den = k * sxx - sx * sx;
    if (k < is.reports || !(den > 1e-12)) continue;
    if (g.w < 0.9) under90++;
    const miss = g.value - g.wm / g.w;
    pts.push({ x: (k * sxy - sx * sy) / den, y: is.missIs === "reading less centre" ? miss : -miss, d: g.date });
  }
  const fit = (p: typeof pts) => {
    const n = p.length;
    let a = 0, b = 0, aa = 0, bb = 0, ab = 0;
    for (const q of p) { a += q.x; b += q.y; aa += q.x * q.x; bb += q.y * q.y; ab += q.x * q.y; }
    const vx = n * aa - a * a, vy = n * bb - b * b, c = n * ab - a * b;
    if (n < 3 || !(vx > 1e-12) || !(vy > 1e-12)) return { r: null, slope: null, t: null };
    const slope = c / vx, cept = (b - slope * a) / n, days = new Map<string, number>();
    for (const q of p) { const key = is.groupByDay ? q.d : `${days.size}`; days.set(key, (days.get(key) ?? 0) + (q.x - a / n) * (q.y - cept - slope * q.x)); }
    let s = 0;
    for (const v of days.values()) s += v * v;
    const G = days.size, se = G > 1 ? (Math.sqrt((s * G) / (G - 1)) * n) / vx : 0;
    return { r: c / Math.sqrt(vx) / Math.sqrt(vy), slope, t: se > 0 ? slope / se : null };
  };
  const dates = [...new Set(pts.map((p) => p.d))].sort(), mid = dates[Math.ceil(dates.length / 2)] ?? "9";
  return { units: pts.length, dates: dates.length, ...fit(pts), halves: [fit(pts.filter((p) => p.d < mid)).r, fit(pts.filter((p) => p.d >= mid)).r], under90 };
}

/** The names of the figures on which two answers part; never the figures. */
export function parts(a: unknown, b: unknown, at = "", tol = 1e-7): string[] {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a)) ? [] : [at];
  if (a && b && typeof a === "object" && typeof b === "object") return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => parts((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], at ? `${at}.${k}` : k, tol));
  return a === b ? [] : [at || "one has no answer"];
}
