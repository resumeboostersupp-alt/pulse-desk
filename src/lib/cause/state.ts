// cause9 (2026-12-30-cause9-state-when-news-lands): the state of a stock at the close before its news, and whether news in
// that state brought more rises than falls of 15%. Pure: closes, papers, share counts and short reports in, numbers out.
// Everything in `stateAt` was public at the close of a; the news came after it. Held-back years are read by neither.
import * as F from "../rise/before.ts";

export const STATE = {
  move: 0.15, past: 63, year: 250, yearHeld: 225, week: 5, weekUp: 0.1, near: 0.05, over: 0.1, small: 5e8, countAge: 130, quiet: 42,
  results: 4, resultsLeast: 2, resultsAge: 260, jumpy: 0.1, shorted: 0.1, shortLag: 8, shortAge: 15, mood: -0.05, lean: 0.2,
  repeatResults: 20, repeatPapers: 5, lateFrom: 2, lateTo: 10, draw: 2, seed: 20261230,
  bands: 10, some: 30, least: 100, lift: 1.25, tilt: 1.25, each: 1.1, q: 0.05, ownDays: 20, from: "2019-01-01", lastDay: "2026-12-01",
} as const;

export const KINDS = ["results", "agreement", "deal-closed", "share-sale", "chiefs", "other-news", "passive-stake", "insider-forms"] as const;
/** The ten states of the entry, and no other. `lean` is worked out from the base, not at the close by a line of its own. */
export const STATES = [
  { id: "small", what: "Worth less than $500 million" },
  { id: "upweek", what: "Up 10% or more in the week before" },
  { id: "high", what: "Within 5% of its year's high" },
  { id: "low", what: "Within 10% of its year's low" },
  { id: "quiet", what: "No such paper in two months" },
  { id: "jumpy", what: "Moved 10% or more on average on its last results days" },
  { id: "sold", what: "5% or more new shares since the quarter before" },
  { id: "shorted", what: "A tenth or more of its shares sold short" },
  { id: "mood", what: "A weak market: SPY down 5% or more in a quarter" },
  { id: "lean", what: "The fifth that swing, past gain, price and dollars traded lean most to a rise" },
] as const;
export type State = (typeof STATES)[number]["id"];
/** Six pairs, asked after results only: after other papers none could be settled. */
export const PAIRS = [["shorted", "jumpy"], ["small", "jumpy"], ["upweek", "jumpy"], ["low", "mood"], ["high", "quiet"], ["small", "shorted"]] as const satisfies ReadonlyArray<readonly [State, State]>;
export type Flag = 1 | 0 | -1;
type Row = ArrayLike<number>;
type Count = readonly [known: number, on: number, shares: number];
/** `papers`: sorted sessions of any of the eight kinds; `results`: of results; `shorts`: [session of settlement, shares short]. */
export type Known = { c: Row; price: Row; spy: Row; have: Row; since: number; papers: Row; results: Row; shares: readonly Count[]; shorts: ReadonlyArray<readonly [number, number]> };

/** The newest share count known at a, put on today's share basis; null when none is 130 sessions old or less. */
export function sharesAt(k: Known, a: number, lo: number): number | null {
  let z: Count | null = null;
  for (const q of k.shares) if (q[0] <= a && q[0] >= lo && q[1] >= lo && q[2] > 0 && k.price[q[1]] > 0 && k.c[q[1]] > 0 && (!z || q[0] > z[0] || (q[0] === z[0] && q[1] > z[1]))) z = q;
  return z && a - z[0] <= STATE.countAge ? (z[2] * k.price[z[1]]) / k.c[z[1]] : null;
}
/** The nine states that a close settles by itself. `lo`: the first session that may be read. */
export function stateAt(k: Known, a: number, lo: number): Record<Exclude<State, "lean">, Flag> {
  const S = STATE, { c, spy } = k, out: Record<Exclude<State, "lean">, Flag> = { small: -1, upweek: -1, high: -1, low: -1, quiet: -1, jumpy: -1, sold: -1, shorted: -1, mood: -1 };
  const n = sharesAt(k, a, lo);
  if (n) out.small = n * c[a] < S.small ? 1 : 0;
  if (a - S.week >= lo && c[a - S.week] > 0) out.upweek = c[a] / c[a - S.week] - 1 >= S.weekUp ? 1 : 0;
  const y = a - S.year + 1;
  if (y >= lo && k.have[a + 1] - k.have[y] >= S.yearHeld) {
    let hi = 0, bottom = Infinity; for (let t = y; t <= a; t++) if (c[t] > 0) { if (c[t] > hi) hi = c[t]; if (c[t] < bottom) bottom = c[t]; }
    out.high = c[a] >= (1 - S.near) * hi ? 1 : 0; out.low = c[a] <= (1 + S.over) * bottom ? 1 : 0;
  }
  if (Math.max(lo, k.since) <= a - S.quiet + 1) out.quiet = F.countIn(k.papers, a - S.quiet + 1, a) ? 0 : 1;
  const m: number[] = [];
  for (let j = k.results.length - 1; j >= 0 && m.length < S.results; j--) { const r = k.results[j]; if (r > a) continue; if (r <= lo || a - r > S.resultsAge) break; const g = c[r] / c[r - 1] / (spy[r] / spy[r - 1]) - 1; if (Number.isFinite(g)) m.push(Math.abs(g)); }
  if (m.length >= S.resultsLeast) out.jumpy = m.reduce((p, q) => p + q, 0) / m.length >= S.jumpy ? 1 : 0;
  out.sold = F.papersAt({ since: Infinity, shares: k.shares }, c, k.price, a, lo).sold;
  let s: readonly [number, number] | null = null;
  for (const q of k.shorts) if (q[0] >= lo && q[0] + S.shortLag <= a && (!s || q[0] > s[0])) s = q;
  if (n && s && a - s[0] - S.shortLag <= S.shortAge && k.price[s[0]] > 0 && c[s[0]] > 0) out.shorted = (s[1] * k.price[s[0]]) / c[s[0]] / n >= S.shorted ? 1 : 0;
  if (a - S.past >= lo) out.mood = spy[a] / spy[a - S.past] - 1 <= S.mood ? 1 : 0;
  return out;
}

export type Event = { e: number; mask: number };
/** Which sessions of a stock count as news, one a session. `calendar`: results days of the second source, only to leave papers out. */
export function newsOf(by: ReadonlyArray<Row | undefined>, calendar: Row, why: (w: string) => void): { results: Event[]; papers: Event[] } {
  const S = STATE, mask = new Map<number, number>(); by.forEach((s, k) => { if (s) for (let j = 0; j < s.length; j++) mask.set(s[j], (mask.get(s[j]) ?? 0) | (1 << k)); });
  const all = [...mask].map(([e, m]) => ({ e, mask: m })).sort((p, q) => p.e - q.e), isR = all.filter((x) => x.mask & 1), results: Event[] = [], papers: Event[] = [];
  let last = -Infinity;
  for (const x of isR) {
    if (x.e - last <= S.repeatResults) { why("a second results paper within 20 sessions"); continue; }
    last = x.e;
    // the calendar has the results two to ten sessions earlier and not nearer: the paper came after the news
    if (F.countIn(calendar, x.e - S.lateTo, x.e - S.lateFrom) && !F.countIn(calendar, x.e - 1, x.e + 1)) { why("results were out days before the paper"); continue; }
    results.push(x);
  }
  last = -Infinity; const rs = isR.map((x) => x.e);
  for (const x of all) {
    if (x.mask & 1) continue;
    if (F.countIn(rs, x.e - 1, x.e + 1) || F.countIn(calendar, x.e - 1, x.e + 1)) { why("a paper beside results"); continue; }
    if (x.e - last < S.repeatPapers) { why("a paper within five sessions of one counted"); continue; }
    last = x.e; papers.push(x);
  }
  return { results, papers };
}

/** A count that is compared: what each flagged event was expected to do, by like events (same stretch, same tenth of the base's chance, not in the state). */
export type Side = { seen: number; like: number; /** each event's part in ln(seen/like) */ part: Float64Array };
/** `cell`: the stratum of each event; cells with no event out of the state are left out, for both. */
export function side(flag: Row, y: Row, p: Row, cell: Row): Side {
  const m = new Map<number, Float64Array>(), n = y.length, part = new Float64Array(n);
  for (let r = 0; r < n; r++) { if (flag[r] < 0) continue; let c = m.get(cell[r]); if (!c) m.set(cell[r], (c = new Float64Array(6))); const o = flag[r] ? 0 : 3; c[o]++; c[o + 1] += y[r]; c[o + 2] += p[r]; }
  let seen = 0, like = 0;
  for (const c of m.values()) if (c[0] && c[3]) { seen += c[1]; like += (c[4] * c[2]) / c[5]; }
  for (let r = 0; r < n; r++) { if (flag[r] < 0) continue; const c = m.get(cell[r]) as Float64Array; if (!c[0] || !c[3]) continue; const k = c[4] / c[5]; part[r] = flag[r] ? y[r] / seen - (k * p[r]) / like : (-(c[2] / c[5]) * (y[r] - k * p[r])) / like; }
  return { seen, like, part };
}
/** How many flagged events have like events. */
export function compared(flag: Row, cell: Row): number { const m = new Map<number, [number, number]>(); for (let r = 0; r < flag.length; r++) { if (flag[r] < 0) continue; let c = m.get(cell[r]); if (!c) m.set(cell[r], (c = [0, 0])); c[flag[r] ? 0 : 1]++; } let n = 0; for (const [a, b] of m.values()) if (b) n += a; return n; }
/** Two-sided p of a log ratio whose events move together inside a group. */
export function pBy(log: number, part: Row, group: Row): number {
  const s = new Map<number, number>(); for (let r = 0; r < part.length; r++) if (part[r]) s.set(group[r], (s.get(group[r]) ?? 0) + part[r]);
  const G = s.size; if (G < 3 || !Number.isFinite(log)) return 1;
  let v = 0; for (const x of s.values()) v += x * x;
  const se = Math.sqrt((v * G) / (G - 1)); return se > 0 ? F.pOfT(log / se, G - 1) : 1;
}
export type Cell = { likeRises: number; likeFalls: number; rises: number; falls: number; lift: number; fallLift: number; tilt: number; p: number; fallP: number; tiltP: number; parts: Array<{ lift: number; fallLift: number; tilt: number }>; own: { tilt: number; from: number; to: number } };
export type Word = "tilts to rises" | "tilts to falls" | "more of both" | "fewer of both" | "more rises" | "more falls" | "adds nothing we can measure" | "too few to tell";
/** The registered lines; `q`, `fallQ`, `tiltQ` are the p's corrected over the register. */
export function wordOf(c: Cell, q: number, fallQ: number, tiltQ: number): Word {
  const S = STATE;
  // something can be said from 30 expected each way if it clears the lines; "nothing" needs 100 each way
  const none: Word = c.likeRises < S.least || c.likeFalls < S.least ? "too few to tell" : "adds nothing we can measure";
  if (c.likeRises < S.some || c.likeFalls < S.some) return "too few to tell";
  if (tiltQ <= S.q) {
    if (c.tilt >= S.tilt && c.parts.every((x) => x.tilt >= S.each) && c.own.from > 1) return "tilts to rises";
    if (c.tilt <= 1 / S.tilt && c.parts.every((x) => x.tilt <= 1 / S.each) && c.own.to < 1) return "tilts to falls";
  }
  const up = q <= S.q && c.lift >= S.lift && c.parts.every((x) => x.lift >= S.each), down = fallQ <= S.q && c.fallLift >= S.lift && c.parts.every((x) => x.fallLift >= S.each);
  if (q <= S.q && fallQ <= S.q && [c, ...c.parts].every((x, k) => x.lift <= 1 / (k ? S.each : S.lift) && x.fallLift <= 1 / (k ? S.each : S.lift))) return "fewer of both";
  return up && down ? "more of both" : up ? "more rises" : down ? "more falls" : none;
}
