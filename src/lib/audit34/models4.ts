// audit34, program A for the two readings models4 left without one. Pure: rows in, counts and figures out.
//   2026-12-25-models4-props-current-record-read   our player-prop chance written from a current season record, against the price
//   2026-12-25-models4-weather-obs-trail-read      part 2: did the evening's temperature trend say which way our chance would miss?
// Written from the entries' words; what they leave open is settled in research/audit34/audit.md, before any figure existed.
// models4-b.ts works the same figures out apart from this file.
import { clustered, murphy } from "../bp2/scoreboard.ts";
import { parseRange } from "../outside/nws.ts";

export const PROPS_ID = "2026-12-25-models4-props-current-record-read";
export const TRAIL_ID = "2026-12-25-models4-weather-obs-trail-read";
export const DATES = { props: { first: "2027-01-12", last: "2027-02-15" }, trail: { first: "2027-01-20", last: "2027-02-15", dates: 14 } } as const;

export type PropRow = { subject: string; made: string; due: string; settled: boolean; hit: boolean | null; quoted: number | null; ours: number | null; throughWeek: number | null; seasonMissing: string | null };
export type PropCase = { t: string; p: number; o: number; y: number; day: string };
export type PropFigures = { n: number; days: number; brierOurs: number; brierPrice: number; gap: number; se: number | null; t: number | null; ours: { rel: number; res: number; unc: number }; price: { rel: number; res: number; unc: number }; receptions: { n: number; slope: number | null } };

/** The first made row of each contract that a score can use; and it must be one written from a current record. */
export function propCell(rows: readonly PropRow[]): PropRow[] {
  const first = new Map<string, PropRow>();
  for (const r of rows) { const was = first.get(r.subject); if (!was || r.made < was.made) first.set(r.subject, r); }
  return [...first.values()].filter((r) => r.throughWeek != null && r.seasonMissing === "0" && r.ours != null && r.quoted != null && r.quoted > 0 && r.quoted < 1);
}
/** "The week 16 and 17 contracts settled": some of each week's are in the cell, and none due by the first day still waits. */
export function propsDay(cell: readonly PropRow[]): string {
  const due = cell.filter((r) => r.due.slice(0, 10) <= DATES.props.first), in_ = (a: string, b: string) => due.some((r) => r.due.slice(0, 10) >= a && r.due.slice(0, 10) <= b);
  return due.every((r) => r.settled) && in_("2026-12-24", "2026-12-30") && in_("2026-12-31", "2027-01-06") ? DATES.props.first : DATES.props.last;
}
export const propCases = (cell: readonly PropRow[], day: string): PropCase[] => cell.flatMap((r) => (r.hit == null || r.due.slice(0, 10) > day ? [] : [{ t: r.subject, p: r.quoted!, o: Math.min(1, Math.max(0, r.ours!)), y: r.hit ? 1 : 0, day: r.due.slice(0, 10) }]));

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const logit = (p: number) => { const q = Math.min(1 - 1e-4, Math.max(1e-4, p)); return Math.log(q / (1 - q)); };

/** The slope of y on x in a logistic fit, by Newton's steps; null where one side never happens or x does not move. */
export function logisticSlope(xs: readonly number[], ys: readonly number[]): number | null {
  const m = xs.length ? mean(xs) : 0;
  if (!ys.includes(1) || !ys.includes(0) || xs.every((x) => Math.abs(x - m) < 1e-12)) return null;
  let a = 0, b = 0;
  for (let k = 0; k < 200; k++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
    xs.forEach((x, i) => { const z = x - m, q = 1 / (1 + Math.exp(-(a + b * z))), w = q * (1 - q), e = (ys[i] ?? 0) - q; ga += e; gb += e * z; haa += w; hab += w * z; hbb += w * z * z; });
    const det = haa * hbb - hab * hab;
    if (!(det > 1e-14)) return null;
    // A step is cut to 1 so that a far start cannot jump past the answer.
    const cut = (s: number) => Math.max(-1, Math.min(1, s)), da = cut((hbb * ga - hab * gb) / det), db = cut((haa * gb - hab * ga) / det);
    a += da; b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-12) return b;
    if (Math.abs(b) > 100) return null;
  }
  return null;
}

export function propsA(cases: readonly PropCase[]): PropFigures | null {
  if (!cases.length) return null;
  const byDay = new Map<string, number[]>();
  for (const c of cases) byDay.set(c.day, [...(byDay.get(c.day) ?? []), (c.o - c.y) ** 2 - (c.p - c.y) ** 2]);
  const g = clustered(byDay), ys = cases.map((c) => c.y), rec = cases.filter((c) => c.t.startsWith("KXNFLREC-"));
  const brierOurs = mean(cases.map((c) => (c.o - c.y) ** 2)), brierPrice = mean(cases.map((c) => (c.p - c.y) ** 2));
  return { n: cases.length, days: byDay.size, brierOurs, brierPrice, gap: brierOurs - brierPrice, se: g?.se ?? null, t: g?.t ?? null, ours: murphy(cases.map((c) => c.o), ys), price: murphy(cases.map((c) => c.p), ys), receptions: { n: rec.length, slope: logisticSlope(rec.map((c) => logit(c.o)), rec.map((c) => c.y)) } };
}

// ---------------------------------------------------------------- the weather trail

export type TrailRow = { subject: string; made: string; title: string; label: string; ours: number | null; settled: boolean; value: number | null; trail: { at: string; dayStart: string; temps: Array<[number, number]> | null } | null };
export type TrailUnit = { station: string; date: string; trend: number; centre: number; sum: number; settled: boolean; value: number | null };
export type TrailFigures = { units: number; dates: number; r: number | null; slope: number | null; t: number | null; halves: [number | null, number | null]; under90: number };

/** The place and the day a high question is about; null for any other row. */
export const highOf = (title: string): { station: string; date: string } | null => { const m = /^(.+) high, (20\d\d-\d\d-\d\d)$/.exec(title); return m?.[1] && m[2] ? { station: m[1], date: m[2] } : null; };
/** Degrees an hour over the three hours before the read; null under three reports. */
export function trendOf(t: NonNullable<TrailRow["trail"]>): number | null {
  const read = (Date.parse(t.at) - Date.parse(t.dayStart)) / 60_000, pts = (t.temps ?? []).filter(([m]) => m <= read && m >= read - 180);
  if (pts.length < 3) return null;
  const x = mean(pts.map((p) => p[0])), y = mean(pts.map((p) => p[1])), sxx = pts.reduce((s, p) => s + (p[0] - x) ** 2, 0);
  return sxx > 0 ? (60 * pts.reduce((s, p) => s + (p[0] - x) * (p[1] - y), 0)) / sxx : null;
}
export function middle(label: string): number | null {
  const r = parseRange(label);
  if (!r) return null;
  return r.hi === Infinity ? r.lo + 1 : r.lo === -Infinity ? r.hi - 1 : (r.lo + r.hi) / 2;
}
/** About 00Z: written from 00:00 to 02:59 UTC on the day itself, the evening before in America. */
export const aboutMidnight = (r: TrailRow): boolean => { const h = highOf(r.title); return !!h && r.made.slice(0, 10) === h.date && Number(r.made.slice(11, 13)) < 3; };

export function trailUnits(rows: readonly TrailRow[]): { units: TrailUnit[]; left: Record<string, number>; dates: string[] } {
  const groups = new Map<string, Map<string, TrailRow>>(), left: Record<string, number> = {}, dates = new Set<string>();
  for (const r of rows) {
    const h = highOf(r.title);
    if (!h || !aboutMidnight(r) || !r.trail) continue;
    dates.add(h.date);
    const g = groups.get(`${h.station}|${h.date}`) ?? new Map<string, TrailRow>(), was = g.get(r.subject);
    if (!was || r.made < was.made) g.set(r.subject, r);
    groups.set(`${h.station}|${h.date}`, g);
  }
  const units: TrailUnit[] = [], drop = (why: string) => void (left[why] = (left[why] ?? 0) + 1);
  for (const [key, g] of groups) {
    const all = [...g.values()].sort((a, b) => (a.made < b.made ? -1 : a.made > b.made ? 1 : a.subject < b.subject ? -1 : 1)), trend = trendOf(all[0]!.trail!);
    if (trend == null) { drop("fewer than 3 reports in the 3 hours"); continue; }
    const used = all.flatMap((r) => { const m = middle(r.label); return r.ours == null || m == null ? [] : [{ w: r.ours, m }]; }), sum = used.reduce((s, u) => s + u.w, 0);
    if (!(sum > 0)) { drop("no chance of ours, or no range"); continue; }
    const cut = key.lastIndexOf("|");
    units.push({ station: key.slice(0, cut), date: key.slice(cut + 1), trend, centre: used.reduce((s, u) => s + u.w * u.m, 0) / sum, sum, settled: all.some((r) => r.settled), value: all.find((r) => r.value != null)?.value ?? null });
  }
  return { units, left, dates: [...dates].sort() };
}
/** 14 days of such rows by the first day, else the last day. */
export const trailDay = (dates: readonly string[]): string => (dates.filter((d) => d <= DATES.trail.first).length >= DATES.trail.dates ? DATES.trail.first : DATES.trail.last);

type Pt = { x: number; y: number; date: string };
function line(pts: readonly Pt[]): { r: number | null; slope: number | null; t: number | null } {
  if (pts.length < 3) return { r: null, slope: null, t: null };
  const mx = mean(pts.map((p) => p.x)), my = mean(pts.map((p) => p.y));
  let xx = 0, yy = 0, xy = 0;
  for (const p of pts) { xx += (p.x - mx) ** 2; yy += (p.y - my) ** 2; xy += (p.x - mx) * (p.y - my); }
  if (!(xx > 0 && yy > 0)) return { r: null, slope: null, t: null };
  const slope = xy / xx, by = new Map<string, number>();
  for (const p of pts) by.set(p.date, (by.get(p.date) ?? 0) + (p.x - mx) * (p.y - my - slope * (p.x - mx)));
  const G = by.size, se = G > 1 ? Math.sqrt((G / (G - 1)) * [...by.values()].reduce((s, v) => s + v * v, 0)) / xx : 0;
  return { r: xy / Math.sqrt(xx * yy), slope, t: se > 0 ? slope / se : null };
}
export function trailA(units: readonly TrailUnit[], day: string): TrailFigures {
  const mine = units.filter((u) => u.value != null && u.date <= day), pts = mine.map((u) => ({ x: u.trend, y: u.value! - u.centre, date: u.date }));
  const dates = [...new Set(pts.map((p) => p.date))].sort(), first = new Set(dates.slice(0, Math.ceil(dates.length / 2)));
  const all = line(pts);
  return { units: pts.length, dates: dates.length, ...all, halves: [line(pts.filter((p) => first.has(p.date))).r, line(pts.filter((p) => !first.has(p.date))).r], under90: mine.filter((u) => u.sum < 0.9).length };
}
