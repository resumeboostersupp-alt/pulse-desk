// rise9 (2026-12-30-rise9-before-the-rise): what could be seen at a stock's close, and what came after, for stock-days drawn
// by lot. Pure: closes, days of filings and share counts in, numbers out. Everything in `seenAt` was public at the close of a;
// everything in `after` came later. Sessions of the held-back years are read by neither.
import { swingAt } from "./like.ts";
import { middle } from "./rises.ts";

export const BEFORE = {
  seed: 20260109, block: 5, past: 63, short: 21, week: 5, horizons: [1, 5, 21, 63], move: 0.15, present: 0.9,
  like: 0.05, priced: 15, results: 5, dueFrom: 58, dueTo: 62, reports: 100, forms: 3, formDays: 10, stake: 21, sold: 0.05, soldTop: 2, countDays: 63, fresh: 250,
  bands: 20, least: 100, lift: 1.25, each: 1.1, tilt: 1.15, looks: 28, fitTo: "2019-12-31", testFrom: "2020-01-01", lastDay: "2026-12-01",
} as const;

/** The conditions named in the entry, and no other. */
export const SIGNS = [
  { id: "like", what: "The 20 stocks that move most like it had risen together in the week before" },
  { id: "results", what: "Results in the last five sessions" },
  { id: "due", what: "Results due within five sessions, going by its last ones" },
  { id: "insiders", what: "Three or more insider forms in ten sessions" },
  { id: "activist", what: "An activist holder's paper in the last month" },
  { id: "sold", what: "5% or more new shares since the quarter before" },
  { id: "fresh", what: "New to the market (a year or less)" },
] as const;
export type Sign = (typeof SIGNS)[number]["id"];
/** 1 there, 0 not there, -1 not known. */
export type Flag = 1 | 0 | -1;
type Row = ArrayLike<number>;

/** One number by lot from three whole numbers (mulberry32 on their mix), the same in any language. */
export function lotOf(seed: number, i: number, b: number): number {
  let s = (seed ^ Math.imul(i + 1, 73856093) ^ Math.imul(b + 1, 19349663)) >>> 0;
  s = (s + 0x6d2b79f5) >>> 0;
  let r = Math.imul(s ^ (s >>> 15), 1 | s);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
}
/** The day drawn for a stock in each run of five sessions. */
export const drawn = (i: number, b: number, seed: number = BEFORE.seed): number => b * BEFORE.block + Math.floor(lotOf(seed, i, b) * BEFORE.block);

/** Swing, gains over a month and a quarter, price and dollars traded, as logs. Null: one is not known. */
export function baseAt(c: Float64Array, price: Row, dollars: Row, a: number): number[] | null {
  if (a < BEFORE.past || !(c[a] > 0) || !(c[a - BEFORE.short] > 0) || !(c[a - BEFORE.past] > 0) || !(price[a] > 0) || !(dollars[a] > 0)) return null;
  const v = swingAt(c, a);
  return v > 0 ? [Math.log(v), Math.log(c[a] / c[a - BEFORE.short]), Math.log(c[a] / c[a - BEFORE.past]), Math.log(price[a]), Math.log(dollars[a])] : null;
}

/** How many of the sorted sessions lie in [from, to]. */
export function countIn(s: Row | undefined, from: number, to: number): number { let n = 0; if (s) for (let k = 0; k < s.length; k++) if (s[k] >= from && s[k] <= to) n++; return n; }
const lastBy = (s: Row | undefined, a: number): number => { let x = -1; if (s) for (let k = 0; k < s.length; k++) if (s[k] <= a && s[k] > x) x = s[k]; return x; };

export type Papers = {
  /** The session from which the company's filing list is held; none held: Infinity. */ since: number;
  /** Sessions by whose close a paper was public: results 8-Ks, insider forms (one entry a form), activist papers. */
  results?: Row; forms?: Row; activist?: Row;
  /** Share counts: [public by the close of, counted on, shares]. */ shares?: ReadonlyArray<readonly [number, number, number]>;
};
/** `open` is the first session that may be read (the held-back years end before it). */
export function papersAt(p: Papers, c: Row, price: Row, a: number, open: number): Record<Exclude<Sign, "like" | "fresh">, Flag> {
  const held = p.since <= a - BEFORE.past, out: Record<Exclude<Sign, "like" | "fresh">, Flag> = { results: -1, due: -1, insiders: -1, activist: -1, sold: -1 };
  const r = lastBy(p.results, a), seen = held && r >= Math.max(open, a - BEFORE.reports + 1);
  if (seen) { out.results = a - r < BEFORE.results ? 1 : 0; out.due = a - r >= BEFORE.dueFrom && a - r <= BEFORE.dueTo ? 1 : 0; }
  if (held && a - BEFORE.stake + 1 >= open) { out.insiders = countIn(p.forms, a - BEFORE.formDays + 1, a) >= BEFORE.forms ? 1 : 0; out.activist = countIn(p.activist, a - BEFORE.stake + 1, a) > 0 ? 1 : 0; }
  // the two newest counts known at a, on one share basis; the newest at most a quarter old
  const k = (p.shares ?? []).filter(([known, on, n]) => known <= a && on >= open && known >= open && n > 0 && price[on] > 0 && c[on] > 0).sort((x, y) => x[0] - y[0] || x[1] - y[1]), z = k[k.length - 1], y = k.filter((q) => z && q[1] < z[1]).pop();
  if (z && y && a - z[0] < BEFORE.countDays) { const grew = (z[2] * price[z[1]] / c[z[1]]) / (y[2] * price[y[1]] / c[y[1]]) - 1; out.sold = grew > BEFORE.soldTop || grew < -0.5 ? -1 : grew >= BEFORE.sold ? 1 : 0; }
  return out;
}
/**
 * `first`: the first session with a close; `edge`: the first session of the history itself; `shut` and `open`: the first
 * held-back session and the first after them. For a day after them a first close before them is old, and one inside them is
 * not read: not known until the stock has traded a year since.
 */
export function freshAt(first: number, a: number, open: number, edge: number, shut: number): Flag {
  if (first <= edge + 5) return 0;
  if (open > 0 && first < open) return first < shut || a - open >= BEFORE.fresh ? 0 : -1;
  return a - first < BEFORE.fresh ? 1 : 0;
}

/** The middle one of the 20 like movers over the week to a, over SPY and over the stocks that swing as much. */
export function likeAt(ids: readonly number[], C: readonly Row[], spy: Row, fifth: (j: number) => number, mid: Row, a: number): { over: number; clear: number } | null {
  const w = a - BEFORE.week, m = spy[a] / spy[w], g: number[] = [], h: number[] = [];
  for (const j of ids) { const k = fifth(j), x = C[j][a] / C[j][w] / m - 1; if (k > 4 || !Number.isFinite(x)) continue; g.push(x); h.push(x - mid[k]); }
  if (g.length < BEFORE.priced) return null;
  return { over: middle(g.sort((p, q) => p - q)), clear: middle(h.sort((p, q) => p - q)) };
}

/** Sessions until the first close 15% above, and until the first 15% below, the close of a; 0: neither within 63. */
export function after(c: Row, a: number): { up: number; down: number } {
  let up = 0, down = 0;
  for (let k = 1; k <= BEFORE.past && !(up && down); k++) { const x = c[a + k]; if (!(x > 0)) continue; const g = x / c[a] - 1; if (!up && g >= BEFORE.move) up = k; if (!down && g <= -BEFORE.move) down = k; }
  return { up, down };
}

/** The base's terms: a constant, the five readings on one scale, and their squares. */
export const terms = (x: Row, mean: Row, sd: Row): number[] => { const z = Array.from({ length: 5 }, (_, k) => Math.max(-4, Math.min(4, (x[k] - mean[k]) / sd[k]))); return [1, ...z, ...z.map((v) => v * v)]; };
export const chance = (w: Row, t: Row): number => { let s = 0; for (let k = 0; k < w.length; k++) s += w[k] * t[k]; return 1 / (1 + Math.exp(-s)); };
/** Plain logistic fit by Newton steps, with a whisper of a pull to zero (1e-6) so a flat term cannot run away. */
export function fit(X: readonly Float64Array[], y: Uint8Array): Float64Array {
  const n = y.length, K = X.length, w = new Float64Array(K);
  for (let step = 0; step < 40; step++) {
    const g = new Float64Array(K), H = Array.from({ length: K }, () => new Float64Array(K));
    for (let r = 0; r < n; r++) {
      let s = 0; for (let k = 0; k < K; k++) s += w[k] * X[k][r];
      const p = 1 / (1 + Math.exp(-s)), v = p * (1 - p), e = y[r] - p;
      for (let k = 0; k < K; k++) { const x = X[k][r]; g[k] += e * x; const xv = x * v; for (let j = 0; j <= k; j++) H[k][j] += xv * X[j][r]; }
    }
    for (let k = 0; k < K; k++) { g[k] -= 1e-6 * w[k]; H[k][k] += 1e-6; for (let j = 0; j < k; j++) H[j][k] = H[k][j]; }
    const d = solve(H, g); let big = 0;
    for (let k = 0; k < K; k++) { w[k] += d[k]; big = Math.max(big, Math.abs(d[k])); }
    if (big < 1e-9) return w;
  }
  throw new Error("the fit did not settle");
}
function solve(A: Float64Array[], b: Float64Array): Float64Array {
  const n = b.length, M = A.map((r, i) => Float64Array.from([...r, b[i]]));
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; if (f) for (let k = i; k <= n; k++) M[r][k] -= f * M[i][k]; }
  }
  return M.map((r, i) => r[n] / r[i]) as unknown as Float64Array;
}

/** Which twentieth of its month a day's base chance falls in, 0 lowest. Ties by the order given. */
export function bandsOf(month: Row, p: Row, bands: number = BEFORE.bands): Uint8Array {
  const by = new Map<number, number[]>(), out = new Uint8Array(p.length);
  for (let r = 0; r < p.length; r++) { const m = by.get(month[r]); if (m) m.push(r); else by.set(month[r], [r]); }
  for (const m of by.values()) { m.sort((x, y) => p[x] - p[y] || x - y); m.forEach((r, k) => { out[r] = Math.floor((k * bands) / m.length); }); }
  return out;
}
export type Tally = { /** Flagged days, seen events, and events expected from like days. */ n: number; seen: number; like: number; groups: Array<{ g: number; n: number; seen: number; like: number }> };
/** Events on flagged days against unflagged days of the same month and twentieth, put at the flagged days' own base chance. `group`: months or quarters that are drawn together. */
export function beside(flag: ArrayLike<number>, y: Row, p: Row, month: Row, band: Row, group: Row): Tally {
  const cell = new Map<number, Float64Array>();
  for (let r = 0; r < y.length; r++) { if (flag[r] < 0) continue; const k = month[r] * 64 + band[r]; let c = cell.get(k); if (!c) cell.set(k, (c = new Float64Array(7))); const o = flag[r] ? 0 : 3; c[o]++; c[o + 1] += y[r]; c[o + 2] += p[r]; c[6] = group[r]; }
  const by = new Map<number, { g: number; n: number; seen: number; like: number }>();
  for (const c of cell.values()) {
    if (!c[0] || !c[3]) continue;
    let z = by.get(c[6]); if (!z) by.set(c[6], (z = { g: c[6], n: 0, seen: 0, like: 0 }));
    z.n += c[0]; z.seen += c[1]; z.like += c[4] * (c[2] / c[5]);
  }
  const groups = [...by.values()].sort((a, b) => a.g - b.g), sum = (f: "n" | "seen" | "like") => groups.reduce((s, z) => s + z[f], 0);
  return { n: sum("n"), seen: sum("seen"), like: sum("like"), groups };
}
export const liftOf = (t: { seen: number; like: number }): number => (t.like > 0 ? t.seen / t.like : Number.NaN);
/** How far the lift is from one, in its own spread between whole groups. */
export function tOf(t: Tally): number {
  const l = liftOf(t), G = t.groups.length;
  if (G < 3 || !(l > 0)) return 0;
  const s = Math.sqrt((t.groups.reduce((q, z) => q + (z.seen - l * z.like) ** 2, 0) * G) / (G - 1)) / t.like;
  return s > 0 ? (l - 1) / s : 0;
}
/** Two-sided p of a t with df degrees of freedom (the incomplete beta by its continued fraction). */
export function pOfT(t: number, df: number): number {
  const x = df / (df + t * t), a = df / 2, b = 0.5;
  if (!(t * t > 0)) return 1;
  const lg = (z: number): number => { const c = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]; let s = 0.99999999999980993; const q = z - 1; c.forEach((v, i) => { s += v / (q + i + 1); }); const u = q + 7.5; return 0.5 * Math.log(2 * Math.PI) + (q + 0.5) * Math.log(u) - u + Math.log(s); };
  const cf = (p: number, q: number, y: number): number => { let c = 1, d = 1 - ((p + q) * y) / (p + 1); d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d); let h = d; for (let m = 1; m < 500; m++) { const e = (m * (q - m) * y) / ((p + 2 * m - 1) * (p + 2 * m)); d = 1 / (1 + e * d); c = 1 + e / c; h *= d * c; const f = (-(p + m) * (p + q + m) * y) / ((p + 2 * m) * (p + 2 * m + 1)); d = 1 / (1 + f * d); c = 1 + f / c; const k = d * c; h *= k; if (Math.abs(k - 1) < 1e-14) break; } return h; };
  const front = Math.exp(lg(a + b) - lg(a) - lg(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (front * cf(a, b, x)) / a : 1 - (front * cf(b, a, 1 - x)) / b;
}
/** 95% range of the lift, and of the rises' lift over the falls' lift, whole groups drawn again. */
export function ranges(up: Tally, down: Tally, times = 2000, seed: number = BEFORE.seed): { up: [number, number]; down: [number, number]; tilt: [number, number] } {
  const d = new Map(down.groups.map((z) => [z.g, z])), g = up.groups.map((z) => [z, d.get(z.g) ?? { seen: 0, like: 0 }] as const), out: number[][] = [[], [], []];
  for (let k = 0; k < times; k++) {
    let a = 0, b = 0, c = 0, e = 0;
    for (let j = 0; j < g.length; j++) { const [x, y] = g[Math.floor(lotOf(seed, k, j) * g.length)]; a += x.seen; b += x.like; c += y.seen; e += y.like; }
    out[0].push(a / b); out[1].push(c / e); out[2].push(a / b / (c / e));
  }
  const cut = (v: number[]): [number, number] => { const s = v.map((q) => (Number.isFinite(q) ? q : 1e9)).sort((p, q) => p - q); return [s[Math.floor(times * 0.025)], s[Math.floor(times * 0.975)]]; };
  return { up: cut(out[0]), down: cut(out[1]), tilt: cut(out[2]) };
}

export type Cell = { n: number; rises: number; likeRises: number; falls: number; likeFalls: number; lift: number; fallLift: number; p: number; fallP: number; parts: number[]; fallParts: number[]; tilt: number; tiltFrom: number };
export type Word = "points to a rise" | "a bigger move, not a direction" | "adds nothing we can measure" | "too few to tell";
/** The registered lines for one condition at one distance. */
export function wordOf(c: Cell): Word {
  const B = BEFORE, more = (l: number, p: number, parts: number[]) => l >= B.lift && p < 0.05 / B.looks && parts.every((x) => x >= B.each);
  if (c.likeRises < B.least) return "too few to tell";
  const up = more(c.lift, c.p, c.parts);
  if (up && c.tilt >= B.tilt && c.tiltFrom > 1) return "points to a rise";
  return up || more(c.fallLift, c.fallP, c.fallParts) ? "a bigger move, not a direction" : "adds nothing we can measure";
}
