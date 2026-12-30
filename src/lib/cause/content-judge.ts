// cause5 (2026-12-30-cause5-what-the-results-said): the reckoning. Results days with the side each feature falls on in; for each
// feature three answers out, kept apart: does it tell a jump from a fall, does it move the day's average, was anything left
// from the next open. Then one plain rule, fitted on 2019 to 2022 and tried once on 2025 to 2026-12-01. Pure.
import * as F from "../rise/before.ts";
import * as A from "../rise/after.ts";
import { zOf } from "../rise/like.ts";
import { CONTENT, IDS, type Feature } from "./content.ts";

/** Named before any price was read beside a feature, on the counts alone. */
export const PAIRS = [["sales", "profit"], ["profit", "pace"], ["profit", "raised"], ["pace", "cash"], ["profit", "last"]] as const satisfies ReadonlyArray<readonly [Feature, Feature]>;
export const NAMES: readonly string[] = [...IDS, ...PAIRS.map((p) => p.join("+"))];
export const LINES = { q: 0.05, gap: 10, gapEach: 5, day: 1, dayEach: 0.5, big: 100, days: 300, clip: 0.005, ruleP: 0.05, ruleBig: 50, ruleGain: 5, ruleTop: 0.2, others: 1700 } as const;
/** 21 sessions after a raised forecast or a release's tone belong to 2026-12-14-filings-b2-guidance and 2026-12-14-filings-f1-tone, not yet run: not read here. */
export const asked = (name: string, h: number): boolean => h < 21 || !/raised|tone/.test(name);
const HOLD = [1, 5, 21];

export type Event = { stock: number; month: number; season: number; late: boolean; base: number[]; past: number; side: number[]; move: number; open: number; spy: number[]; like: number[]; cost: number; year: string };
const sum = (v: readonly number[]) => v.reduce((p, q) => p + q, 0), mean = (v: readonly number[]) => (v.length ? sum(v) / v.length : Number.NaN);
const big = (x: Event) => Math.abs(x.move) >= CONTENT.move;

/** What every feature has to add to: round 9's base (swing, gains over a month and a quarter, price, dollars traded, and their squares) and the sales growth known before. */
export function controls(ev: readonly Event[]): number[][] {
  const scale = [0, 1, 2, 3, 4].map((k) => { const v = ev.map((x) => x.base[k]), m = mean(v); return [m, Math.sqrt(mean(v.map((x) => (x - m) ** 2))) || 1]; });
  return ev.map((x) => [...F.terms(x.base, scale.map((q) => q[0]), scale.map((q) => q[1])).slice(1), x.past >= CONTENT.salesUp ? 1 : 0, x.past < CONTENT.salesDown ? 1 : 0, Number.isNaN(x.past) ? 1 : 0]);
}
/** Least squares by elimination; a column that says nothing new gets 0. */
export function solve(M: number[][], b: number[]): number[] {
  const n = b.length, A2 = M.map((r, i) => [...r, b[i]]), at: number[] = [], top = M.map((r, i) => r[i]);
  for (let c = 0, r = 0; c < n; c++) {
    if (!(Math.abs(A2[c][c]) > 1e-9 * Math.max(1e-12, top[c]))) { at.push(-1); continue; }
    at.push(c); r++;
    for (let i = 0; i < n; i++) if (i !== c) { const f = A2[i][c] / A2[c][c]; if (f) for (let k = c; k <= n; k++) A2[i][k] -= f * A2[c][k]; }
  }
  return at.map((c) => (c < 0 ? 0 : A2[c][n] / A2[c][c]));
}
export type Gap = { gap: number; se: number; p: number; n: number };
/** y on the better side less y on the worse, with the controls held equal and days compared inside their season. One month is one case, and again one company; the larger error counts. */
export function gapOf(y: readonly number[], better: readonly number[], X: readonly number[][], ev: readonly Event[]): Gap {
  const n = y.length, none = { gap: Number.NaN, se: Number.NaN, p: 1, n }; if (n < 30) return none;
  const cols = [better, y, ...X[0].map((_, k) => X.map((r) => r[k]))].map((c) => { const s = new Map<number, [number, number]>(); c.forEach((v, r) => { let z = s.get(ev[r].season); if (!z) s.set(ev[r].season, (z = [0, 0])); z[0] += v; z[1]++; }); return c.map((v, r) => { const z = s.get(ev[r].season) as [number, number]; return v - z[0] / z[1]; }); });
  const Z = cols.slice(2), dot = (p: readonly number[], q: readonly number[]) => { let t = 0; for (let r = 0; r < n; r++) t += p[r] * q[r]; return t; }, M = Z.map((p) => Z.map((q) => dot(p, q)));
  const rest = (c: readonly number[]) => { const w = solve(M, Z.map((z) => dot(z, c))); return c.map((v, r) => v - Z.reduce((t, z, k) => t + w[k] * z[r], 0)); };
  const s = rest(cols[0]), e = rest(cols[1]), ss = dot(s, s); if (!(ss > 1e-9 * n)) return none;
  const gap = dot(s, e) / ss; let se = 0, p = 0;
  for (const key of [(x: Event) => x.month, (x: Event) => x.stock]) {
    const g = new Map<number, number>(); for (let r = 0; r < n; r++) { const k = key(ev[r]); g.set(k, (g.get(k) ?? 0) + s[r] * (e[r] - gap * s[r])); }
    const G = g.size; if (G < 3) return none; let v = 0; for (const q of g.values()) v += q * q;
    const x = Math.sqrt((v * G) / (G - 1)) / ss, z = x > 0 ? F.pOfT(gap / x, G - 1) : 1; se = Math.max(se, x); p = Math.max(p, z);
  }
  return { gap, se, p, n };
}
/** Smallest gaps found 8 times in 10 at a two-sided 0.05 shared among all the register's tries. `sd`: of one results day's move, in points. */
export function power(bigBetter: number, bigWorse: number, better: number, worse: number, sd = 8.5): { smallestGapInPoints: number; smallestMeanInPoints: number } {
  const k = zOf(1 - 0.05 / LINES.others / 2) + zOf(0.8);
  return { smallestGapInPoints: 100 * k * Math.sqrt(0.25 / bigBetter + 0.25 / bigWorse), smallestMeanInPoints: k * sd * Math.sqrt(1 / better + 1 / worse) };
}

export type Apart = "tells them apart" | "tells them apart, the other way round" | "does not tell them apart clearly" | "too few to tell";
export type Day = "moves the average" | "moves the average the other way" | "does not move it clearly" | "too few to tell";
const side2 = (g: number, parts: readonly number[], q: number, line: number, each: number): number => (q > LINES.q ? 0 : g >= line && parts.every((x) => x >= each) ? 1 : g <= -line && parts.every((x) => x <= -each) ? -1 : 0);
export function apartWord(c: { gap: number; parts: number[]; q: number; better: { n: number }; worse: { n: number } }): Apart {
  if (Math.min(c.better.n, c.worse.n) < LINES.big) return "too few to tell";
  const s = side2(c.gap, c.parts, c.q, LINES.gap, LINES.gapEach); return s > 0 ? "tells them apart" : s < 0 ? "tells them apart, the other way round" : "does not tell them apart clearly";
}
export function dayWord(c: { gap: number; parts: number[]; q: number; better: { n: number }; worse: { n: number } }): Day {
  if (Math.min(c.better.n, c.worse.n) < LINES.days) return "too few to tell";
  const s = side2(c.gap, c.parts, c.q, LINES.day, LINES.dayEach); return s > 0 ? "moves the average" : s < 0 ? "moves the average the other way" : "does not move it clearly";
}
export type Left = { h: number; n: number; overSpy: number; overLike: number; cost: number; afterCosts: number; p: number; q?: number; parts: number[]; word?: string };
/** Bought at the next open after the session, over like stocks, a round trip paid; the largest half percent at each end held in. */
export function leftOf(rows: readonly Event[], all: readonly Event[], k: number): Left {
  const h = HOLD[k], cut = A.clipOf(all.map((x) => x.like[k]).filter(Number.isFinite)), v = rows.filter((x) => Number.isFinite(x.like[k])), net = v.map((x) => ({ month: x.month, x: cut(x.like[k]) - x.cost })), t = v.length ? A.monthlyT(net, h > 5 ? 2 : 1) : { mean: Number.NaN, t: Number.NaN };
  return { h, n: v.length, overSpy: 100 * mean(v.map((x) => x.spy[k]).filter(Number.isFinite)), overLike: 100 * mean(v.map((x) => cut(x.like[k]))), cost: 100 * mean(v.map((x) => x.cost)), afterCosts: 100 * t.mean, p: A.tail(t.t), parts: [false, true].map((l) => 100 * mean(net.filter((_, j) => v[j].late === l).map((q) => q.x))) };
}
export const leftWord = (x: Left): string => (x.n < LINES.days ? "too few to tell" : (x.q as number) <= LINES.q && x.afterCosts > 0 && x.parts.every((v) => v > 0) ? "something was left" : "nothing left that pays");

const per = (v: readonly Event[]) => { const b = v.filter(big); return { n: v.length, jumped: (1000 * b.filter((x) => x.move > 0).length) / v.length, fell: (1000 * b.filter((x) => x.move < 0).length) / v.length }; };
/** The rule: which single features told jumps from falls in 2019 to 2022 alone, one weight each, then the later years once. */
function ruleOf(ev: readonly Event[], early: ReadonlyMap<string, Gap & { least: number }>) {
  const used = IDS.map((n, k) => ({ n, k, g: early.get(n) as Gap & { least: number } })).filter((x) => x.g.p <= LINES.ruleP && Math.abs(x.g.gap) >= LINES.gap && x.g.least >= LINES.ruleBig);
  if (!used.length) return null;
  const knows = (x: Event) => used.some((u) => !Number.isNaN(x.side[u.k])), row = (x: Event) => [1, ...used.map((u) => x.side[u.k] || 0)], learn = ev.filter((x) => !x.late && big(x) && knows(x)), later = ev.filter((x) => x.late && big(x)), tried = later.filter(knows);
  const cols = (r: number[][]) => r[0].map((_, k) => Float64Array.from(r, (q) => q[k])), rose = (v: readonly Event[]) => Uint8Array.from(v, (x) => (x.move > 0 ? 1 : 0)), w = F.fit(cols(learn.map(row)), rose(learn)), chance = (x: Event) => F.chance(w, row(x));
  // the opponent: the base and past growth, fitted on the same earlier days
  const every = [...learn, ...tried], X = controls(every).map((r) => [1, ...r]), w0 = F.fit(cols(X.slice(0, learn.length)), rose(learn));
  const up = tried.filter((x) => x.move > 0).length, side = up * 2 >= tried.length, right = tried.map((x) => (chance(x) > 0.5 === x.move > 0 ? 1 : 0)), common = tried.map((x) => (x.move > 0 === side ? 1 : 0)), base = tried.map((x, r) => (F.chance(w0, X[learn.length + r]) > 0.5 === x.move > 0 ? 1 : 0));
  const against = (o: number[]) => { const t = A.monthlyT(tried.map((x, r) => ({ month: x.month, x: right[r] - o[r] })), 0); return { gain: 100 * t.mean, se: Math.abs((100 * t.mean) / t.t), p: A.tail(t.t) }; }, all = ev.filter(knows), cut = all.filter((x) => !x.late).map(chance).sort((p, q) => q - p)[Math.ceil(all.filter((x) => !x.late).length * LINES.ruleTop) - 1], best = all.filter((x) => x.late && chance(x) >= cut);
  const at = (f: (c: number) => boolean) => { const v = tried.filter((x) => f(chance(x))); return { n: v.length, rose: (100 * v.filter((x) => x.move > 0).length) / v.length }; };
  return { features: used.map((u, j) => ({ id: u.n, earlyGap: u.g.gap, weight: w[j + 1] })), start: w[0], learnedOn: learn.length, rightOnThose: 100 * mean(learn.map((x) => (chance(x) > 0.5 === x.move > 0 ? 1 : 0))), later: later.length, triedOn: tried.length, months: new Set(tried.map((x) => x.month)).size, right: 100 * mean(right), commonerSide: side ? "a rise" : "a fall", commoner: 100 * mean(common), baseAndPastGrowth: 100 * mean(base), overCommoner: against(common), overBase: against(base), whenItSaidRise: at((c) => c > 0.5), whenItSaidFall: at((c) => c <= 0.5), bestFifth: { days: best.length, ...per(best), left: [0, 1].map((k) => leftOf(best, ev, k)) } };
}
/** The whole reckoning, the same for real and made-up days. `others`: a p for every other test on the register. */
export function reckon(ev: readonly Event[], others: readonly number[], adjust: (p: number[]) => number[]) {
  const clip = A.clipOf(ev.map((x) => x.move)), features: Record<string, any> = {}, order: Array<Record<string, any>> = [], early = new Map<string, Gap & { least: number }>();
  NAMES.forEach((name, k) => {
    const known = ev.filter((x) => Math.abs(x.side[k]) === 1), B = known.filter(big), good = (x: Event) => (x.side[k] === 1 ? 1 : 0), cell = (v: readonly Event[], y: (x: Event) => number) => gapOf(v.map(y), v.map(good), v.length ? controls(v) : [[]], v);
    const rose = (x: Event) => (x.move > 0 ? 100 : 0), move = (x: Event) => 100 * clip(x.move), two = (f: (v: readonly Event[]) => unknown, v: readonly Event[]) => ({ better: f(v.filter((x) => good(x))), worse: f(v.filter((x) => !good(x))) });
    const a = cell(B, rose), d = cell(known, move), parts = (v: readonly Event[], y: (x: Event) => number) => [false, true].map((l) => cell(v.filter((x) => x.late === l), y)), ap = parts(B, rose);
    early.set(name, { ...ap[0], least: Math.min(B.filter((x) => !x.late && good(x)).length, B.filter((x) => !x.late && !good(x)).length) });
    const bigCell = { ...two((v) => ({ n: v.length, rose: mean(v.map(rose)) }), B), ...a, parts: ap.map((x) => x.gap), months: new Set(B.map((x) => x.month)).size } as Record<string, any>;
    const day = { ...two((v) => ({ n: v.length, mean: mean(v.map(move)) }), known), ...d, parts: parts(known, move).map((x) => x.gap), months: new Set(known.map((x) => x.month)).size } as Record<string, any>;
    const left = HOLD.flatMap((h, j) => (asked(name, h) ? [leftOf(known.filter((x) => good(x)), ev, j)] : [])), leftWorse = HOLD.flatMap((h, j) => (asked(name, h) ? [(({ n, overSpy, overLike, cost }) => ({ h, n, overSpy, overLike, cost }))(leftOf(known.filter((x) => !good(x)), ev, j))] : []));
    const open = (v: readonly Event[]) => ({ rises: mean(v.filter((x) => x.move > 0 && Number.isFinite(x.open)).map((x) => x.open)), falls: mean(v.filter((x) => x.move < 0 && Number.isFinite(x.open)).map((x) => x.open)) });
    features[name] = { days: two(per, known), big: bigCell, day, thereByTheOpen: two(open, B), left, leftWorse }; order.push(bigCell, day, ...left);
  });
  const rule = ruleOf(ev, early) as Record<string, any> | null; if (rule) order.push(rule.overCommoner, ...rule.bestFifth.left);
  const q = adjust([...order.map((c) => c.p), ...others]); order.forEach((c, j) => { c.q = q[j]; });
  for (const f of Object.values(features)) { f.big.word = apartWord(f.big); f.day.word = dayWord(f.day); for (const x of f.left) x.word = leftWord(x); }
  if (rule) { rule.word = rule.triedOn < 2 * LINES.big ? "too few to tell" : rule.overCommoner.q <= LINES.q && rule.overCommoner.gain >= LINES.ruleGain ? "names the side better than always guessing the commoner one" : "no better than always guessing the commoner side"; for (const x of rule.bestFifth.left) x.word = leftWord(x); }
  const B = ev.filter(big), all = { ...per(ev), big: B.length, rose: 100 * mean(B.map((x) => (x.move > 0 ? 1 : 0))), mean: 100 * mean(ev.map((x) => clip(x.move))), left: HOLD.map((_, j) => (({ p: _p, ...z }) => z)(leftOf(ev, ev, j))) };
  return { all, family: { own: order.length, others: others.length }, features, rule };
}
