// kpm190: the sums of why.mjs, power.mjs and made.mjs. Pure: no file, no clock, no price of its own.
export const sum = (a) => a.reduce((x, y) => x + y, 0), mean = (a) => (a.length ? sum(a) / a.length : null), six = (x) => (x == null ? null : Math.round(x * 1e6) / 1e6);
const F = (z) => 1 / (1 + Math.exp((-z * Math.PI) / Math.sqrt(3)));
/** Chance that the reading lies in lo to hi, whole degrees; the curve of 'wx-card-v1'. */
export const chance = (m, w, lo, hi) => (hi === Infinity ? 1 : F((hi + 0.5 - m) / w)) - (lo === -Infinity ? 0 : F((lo - 0.5 - m) / w));
/** Mean by case, error by night (CR1), as card13 did it. */
export function stat(l, val) {
  if (l.length < 2) return { n: l.length };
  const v = l.map(val), m = mean(v), by = new Map(); l.forEach((s, i) => by.set(s.day, (by.get(s.day) ?? 0) + v[i] - m));
  const G = by.size; if (G < 2) return { n: l.length, nights: G, mean: six(m) };
  const se = Math.sqrt((sum([...by.values()].map((x) => x * x)) * G) / (G - 1)) / v.length; return { n: v.length, nights: G, mean: six(m), se: six(se), t: six(m / se) };
}
/** Each night weighs the same, whatever the number of its bets. */
export function nightly(l, val) {
  const by = new Map(); for (const s of l) { if (!by.has(s.day)) by.set(s.day, []); by.get(s.day).push(val(s)); }
  const v = [...by.values()].map(mean); if (v.length < 2) return { nights: v.length };
  const m = mean(v), sd = Math.sqrt(sum(v.map((x) => (x - m) ** 2)) / (v.length - 1)); return { nights: v.length, mean: six(m), sd: six(sd), se: six(sd / Math.sqrt(v.length)), t: six((m * Math.sqrt(v.length)) / sd) };
}
/** w: how much of what we say above the price was real. 1: all of it; 0: the price was right. Error by night. */
export function lead(l) {
  const xx = sum(l.map((s) => (s.p - s.price) ** 2)); if (!xx) return { n: l.length, w: 0 };
  const w = sum(l.map((s) => (s.won - s.price) * (s.p - s.price))) / xx, by = new Map();
  for (const s of l) { const x = s.p - s.price; by.set(s.day, (by.get(s.day) ?? 0) + x * (s.won - s.price - w * x)); }
  const G = by.size; return { n: l.length, nights: G, w: six(w), se: six(Math.sqrt((sum([...by.values()].map((x) => x * x)) * G) / (G - 1)) / xx) };
}
export function tenths(rows) {
  const T = Array.from({ length: 10 }, () => [0, 0, 0]); for (const r of rows) { const b = T[Math.min(9, Math.floor(r.p * 10))]; b[0]++; b[1] += r.p; b[2] += r.y; }
  return T.map(([n, p, y], i) => ({ tenth: i, rows: n, said: n ? six(p / n) : null, came: n ? six(y / n) : null }));
}
