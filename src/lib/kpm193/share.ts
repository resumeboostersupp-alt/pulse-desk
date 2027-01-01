// kpm193 (register 2027-01-01-kpm193-own-chance-share-real): how much of our difference from the price is real. One figure, w, the
// same for every kind: what happens = the price + w x (our chance - the price). 1: our chance is right. 0: the price is right and
// our difference says nothing. 0.1: of 10 cents apart, about 1 is real. No fee, no side, no pick: every question counts.
//
// Two prices a question. `early` stood when our chance was written, `late` is the first one stored after it. w is the sum of
// (our chance - early) x (outcome - late) over the sum of (our chance - early) x (our chance - late). With one price for both, an
// old or rough price would make a useless chance look good; with the later one in its place that advantage is gone.
//
// Pure. share-b.ts is written apart from the same words; the two must agree. IMPORTS: none, so scripts can run this file.
export type ShareRow = { /** the game, the city's day, or the coin and minute it settles */ unit: string; /** days stand on their own, units of a day may not */ day: string; p: number; early: number; late: number; yes: boolean };
export type Share = { rows: number; units: number; days: number; w: number | null; se: number | null; /** w over its error */ t: number | null; halves: [number | null, number | null]; /** how surely our chance differs from the later price in the same direction as from the early one */ grip: number | null; apart: number | null };

type Sum = { day: string; top: number; low: number };
function unitsOf(rows: readonly ShareRow[]): Sum[] {
  const by = new Map<string, { day: string; top: number; low: number; n: number }>();
  for (const r of rows) {
    const u = by.get(r.unit) ?? { day: r.day, top: 0, low: 0, n: 0 }, d = r.p - r.early;
    u.top += d * ((r.yes ? 1 : 0) - r.late); u.low += d * (r.p - r.late); u.n++;
    by.set(r.unit, u);
  }
  // Every unit weighs the same, however many bets hang on it.
  return [...by.values()].map((u) => ({ day: u.day, top: u.top / u.n, low: u.low / u.n }));
}
const ratio = (us: readonly Sum[]) => { const low = us.reduce((a, u) => a + u.low, 0); return low > 0 ? us.reduce((a, u) => a + u.top, 0) / low : null; };
/** The error of a sum whose parts hang together within a day. */
function byDay(us: readonly Sum[], f: (u: Sum) => number): number | null {
  const days = new Map<string, number>();
  for (const u of us) days.set(u.day, (days.get(u.day) ?? 0) + f(u));
  const g = days.size;
  return g < 2 ? null : Math.sqrt([...days.values()].reduce((a, x) => a + x * x, 0) * (g / (g - 1)));
}
export function shareOf(rows: readonly ShareRow[]): Share {
  const us = unitsOf(rows), days = [...new Set(us.map((u) => u.day))].sort(), w = ratio(us), low = us.reduce((a, u) => a + u.low, 0);
  const e = w == null ? null : byDay(us, (u) => u.top - w * u.low), se = e == null || !(e > 0) ? null : e / low;
  const mid = low / Math.max(1, days.length), lowPer = new Map<string, number>();
  for (const u of us) lowPer.set(u.day, (lowPer.get(u.day) ?? 0) + u.low);
  const spread = Math.sqrt([...lowPer.values()].reduce((a, x) => a + (x - mid) ** 2, 0) * (days.length / Math.max(1, days.length - 1)));
  const cut = days[Math.floor(days.length / 2)];
  return {
    rows: rows.length, units: us.length, days: days.length, w, se, t: w == null || se == null ? null : w / se,
    halves: [ratio(us.filter((u) => u.day < cut)), ratio(us.filter((u) => u.day >= cut))],
    grip: spread > 0 ? low / spread : null,
    apart: rows.length ? rows.reduce((a, r) => a + Math.abs(r.p - r.early), 0) / rows.length : null,
  };
}

/** As registered. A change of any is a new entry. */
export const BAR = { units: 60, days: 30, grip: 4, t: 2.5, /** for the far end of a one-sided 95% range */ z: 1.645, small: 0.25, minMid: 0.02, maxMid: 0.98, maxGap: 0.1, lateFromMin: 1, lateToMin: 360 } as const;
export type Word = "TOO FEW TO TELL" | "PART IS REAL" | "NOTHING WE CAN USE" | "NOT CLEAR";
export function wordOf(s: Share): Word {
  if (s.units < BAR.units || s.days < BAR.days || s.w == null || s.se == null || s.t == null || s.grip == null || s.grip < BAR.grip) return "TOO FEW TO TELL";
  if (s.t >= BAR.t && s.halves.every((h) => h != null && h > 0)) return "PART IS REAL";
  return s.w + BAR.z * s.se < BAR.small ? "NOTHING WE CAN USE" : "NOT CLEAR";
}
/** The middle of a price we may use, or null: both sides there, at most 10 cents apart, not at the edge. */
export function midOf(bid: number | null, ask: number | null): number | null {
  if (bid == null || ask == null || !(bid > 0) || !(ask < 1) || ask < bid || ask - bid > BAR.maxGap + 1e-9) return null;
  const m = (bid + ask) / 2;
  return m < BAR.minMid - 1e-9 || m > BAR.maxMid + 1e-9 ? null : m;
}
