// algo23: the arithmetic of round 23's seven judges. Which sessions a test reads, and what is done where its entry leaves a
// word out, is register entry 2026-12-30-algo23-round23-rows. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { studentUpper } from "../algo1/scan.ts";
import { bhOfFirst } from "../algo7/looks.ts";
import { rd, type OnceCell } from "../algo11/cells.ts";
import { mulberry32 } from "../breakout-stats.ts";
import { neweyWestT } from "../explosive-today.ts";

export const LAST_DAY = "2027-12-31";
export const rules = {
  implied: { rows: 300, plays: 60, sessions: 40, edge: 0.05, t: 2, lag: 9 },
  explosive4: { sessions: 60, rows: { stocks: 3000, coins: 1000, futures: 1000 }, t: 2, lag: 9, off: 0.2 },
  ensemble: { sessions: 60, rows: 3000, stocks: 20, t: 2, lag: 5, draws: 200, seed: 20261207, voidShare: 0.1 },
  readings: { sessions: 60, fewest: 20, flagged: 5, cost: 0.005, t: 3, lag: { 5: 4, 20: 19 } as Record<number, number> },
  under10: { sessions: 60, fewest: 30, names: 100, avoid: 10, t: 3, placebo: 3 },
  top10: { sessions: 60, fewest: 30, big: 100, names10: 30, names50: 100, t: 2, lag: 9 },
  spark: { sessions: 60, fewest: 30, big: 100, t: 2, lag: 9 },
  family: { cells: 8, q: 0.1 },
} as const;
export const FEW = "TOO FEW TO TELL", OPEN = "OPEN: its bars are met, and the family's correction waits for its other tests";

// ---------------------------------------------------------------- which sessions
export type Session = { day: string; state: "open" | "graded" | "closed"; /** first written after the next open, where the entry says before it */ late?: boolean };
/** The shortest run from the oldest session that is enough. An open session holds back the ones after it; on the last day everything graded is read. */
export function runOf<S extends Session>(all: readonly S[], enough: (run: readonly S[]) => boolean, last: boolean): { run: S[]; enough: boolean; held: number } {
  const run: S[] = [], sorted = [...all].sort((a, b) => (a.day < b.day ? -1 : 1));
  for (const [i, s] of sorted.entries()) {
    if (s.state === "open" && !last) return { run, enough: false, held: sorted.slice(i).filter((x) => x.state === "graded" && !x.late).length };
    if (s.state !== "graded" || s.late) continue;
    run.push(s);
    if (enough(run)) return { run, enough: true, held: 0 };
  }
  return { run, enough: false, held: 0 };
}

// ---------------------------------------------------------------- one series of session figures
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export type Read = { n: number; mean: number | null; t: number | null; halves: Array<number | null>; p: number | null };
/** Mean, Newey-West t (Bartlett) and the mean of each half, in the order given. p is one-sided, sessions less 1. */
export function readOf(ds: readonly number[], lag: number): Read {
  const cut = Math.floor(ds.length / 2), t = neweyWestT(ds, lag);
  return { n: ds.length, mean: mean(ds), t, halves: [mean(ds.slice(0, cut)), mean(ds.slice(cut))], p: t == null ? null : studentUpper(t, ds.length - 1) };
}
export const holds = (r: Read, bar: number, over = false) => r.mean != null && r.mean > 0 && r.t != null && (over ? r.t > bar : r.t >= bar) && r.halves.every((h) => h != null && h > 0);
/** The family's correction where its other cells are not read yet: a pass that survives the worst case, a fail that no case saves, or open. */
export function familyWord(r: Read, met: boolean, pass: string, fail: string): string {
  const { cells, q } = rules.family;
  if (!met || r.p == null || r.p > q) return fail;
  return bhOfFirst([r.p, ...Array.from({ length: cells - 1 }, () => 1)]) <= q ? pass : OPEN;
}
export const shown = (r: Read) => ({ sessions: r.n, mean: rd(r.mean, 6), t: rd(r.t, 3), halves: r.halves.map((h) => rd(h, 6)), p: rd(r.p, 6) });
function cellOf(rows: number, r: Read, own: Record<string, string>, good: readonly string[]): OnceCell {
  const words = Object.values(own);
  return { rows, dueDays: r.n, meanD: rd(r.mean, 6), t: rd(r.t, 3), z: null, halves: r.halves.map((h) => rd(h, 6)), p: r.p, enough: words.some((w) => w !== FEW), barsOk: words.length > 0 && words.every((w) => good.includes(w)), own };
}

// ---------------------------------------------------------------- explosive4 and the implied chance
/** A graded row: our chance, the implied one or null, and whether the big move came. */
export type Row4 = { p: number; implied: number | null; big: 0 | 1 };
export const isPlay = (p: number, implied: number) => p - implied >= rules.implied.edge - 1e-9;
export function impliedD(rows: readonly Row4[]): { d: number | null; play: number; other: number } {
  const side = (want: boolean) => rows.filter((r) => r.implied != null && isPlay(r.p, r.implied) === want).map((r) => r.big - r.implied!);
  const a = side(true), b = side(false);
  return { d: a.length && b.length ? mean(a)! - mean(b)! : null, play: a.length, other: b.length };
}
export const impliedEnough = (run: ReadonlyArray<{ play: number; other: number }>) => {
  const s = run.filter((x) => x.play && x.other), plays = s.reduce((a, x) => a + x.play, 0);
  return s.length >= rules.implied.sessions && plays >= rules.implied.plays && plays + s.reduce((a, x) => a + x.other, 0) >= rules.implied.rows;
};
export function impliedCell(days: ReadonlyArray<readonly Row4[]>): OnceCell {
  const all = days.map(impliedD), used = all.filter((x) => x.d != null), r = readOf(used.map((x) => x.d!), rules.implied.lag);
  const word = !impliedEnough(all) ? FEW : holds(r, rules.implied.t) ? "PASS" : "NO EDGE";
  return cellOf(used.reduce((a, x) => a + x.play + x.other, 0), r, { verdict: word }, ["PASS"]);
}
export type Group4 = keyof typeof rules.explosive4.rows;
export const e4Enough = (g: Group4) => (run: ReadonlyArray<{ n: number }>) => run.filter((x) => x.n).length >= rules.explosive4.sessions && run.reduce((a, x) => a + x.n, 0) >= rules.explosive4.rows[g];
export function e4Read(days: ReadonlyArray<readonly Row4[]>, base: number) {
  const used = days.filter((d) => d.length), rows = used.flat();
  const r = readOf(used.map((d) => mean(d.map((x) => (base - x.big) ** 2 - (x.p - x.big) ** 2))!), rules.explosive4.lag);
  return { r, rows: rows.length, meanChance: mean(rows.map((x) => x.p)), rate: mean(rows.map((x) => x.big)) };
}
export function e4Cell(g: Group4, days: ReadonlyArray<readonly Row4[]>, base: number): OnceCell {
  const x = e4Read(days, base), R = rules.explosive4;
  const level = x.meanChance != null && x.rate != null && Math.abs(x.meanChance - x.rate) <= R.off * x.rate;
  const word = x.rows < R.rows[g] / 2 ? FEW : x.r.n >= R.sessions && x.rows >= R.rows[g] && x.r.mean! > 0 && x.r.t != null && x.r.t >= R.t && level ? "PASS" : "NO EDGE";
  return cellOf(x.rows, x.r, { verdict: word }, ["PASS"]);
}

// ---------------------------------------------------------------- the drivers ensemble
export type EnsembleDay = { day: string; b: number; gainBase: number; gainMom: number; ys: readonly number[]; ps: readonly number[] };
export const ensembleEnough = (run: ReadonlyArray<{ n: number }>) => { const c = run.filter((x) => x.n >= rules.ensemble.stocks); return c.length >= rules.ensemble.sessions && c.reduce((a, x) => a + x.n, 0) >= rules.ensemble.rows; };
/** The share of draws that pass the rule against the base rate once each session's chances are dealt out again among its stocks. */
export function ensemblePlacebo(days: readonly EnsembleDay[], draws: number = rules.ensemble.draws): number {
  const rnd = mulberry32(rules.ensemble.seed);
  let passed = 0;
  for (let k = 0; k < draws; k++) {
    const ds = days.map((d) => {
      const ps = [...d.ps];
      for (let i = ps.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ps[i], ps[j]] = [ps[j], ps[i]]; }
      return mean(d.ys.map((y, i) => (d.b - y) ** 2 - (ps[i] - y) ** 2))!;
    });
    if (holds(readOf(ds, rules.ensemble.lag), rules.ensemble.t)) passed++;
  }
  return passed / draws;
}
export function ensembleRead(all: readonly EnsembleDay[], draws?: number) {
  const days = all.filter((d) => d.ys.length >= rules.ensemble.stocks), R = rules.ensemble;
  const base = readOf(days.map((d) => d.gainBase), R.lag), mom = readOf(days.map((d) => d.gainMom), R.lag), rows = days.reduce((a, d) => a + d.ys.length, 0);
  const enough = ensembleEnough(days.map((d) => ({ n: d.ys.length }))), placebo = enough ? ensemblePlacebo(days, draws) : null;
  const word = placebo == null ? FEW : placebo > R.voidShare ? "VOID" : holds(base, R.t) && holds(mom, R.t) ? "PASS" : "NO EDGE";
  return { rows, base, mom, placebo, word };
}
export const ensembleCell = (r: ReturnType<typeof ensembleRead>): OnceCell => cellOf(r.rows, r.base, { verdict: r.word }, ["PASS"]);

// ---------------------------------------------------------------- the drivers readings, one by one
/** Every reading of the Drivers card that can lean (drivers-live.ts); cells.test.ts fails when one is added and not named here. */
export const LEANING = ["above20", "burn", "callShare", "concern", "dilution", "dollarVol", "estimates", "fromHigh", "gap", "htf", "insider", "media", "notice", "offerings", "ret20", "rsplit", "runway", "rvol", "sectorRel", "shares", "up5", "yoy"] as const;
export type ReadingDay = ReadonlyArray<{ h: number; flagged: number; d: number | null }>;
const HS = [5, 20] as const;
const counted = (x: { flagged: number } | undefined) => (x?.flagged ?? 0) >= rules.readings.flagged;
export const readingEnough = (run: ReadonlyArray<{ hs: ReadonlyArray<{ h: number; flagged: number }> }>) => HS.every((h) => run.filter((s) => counted(s.hs.find((x) => x.h === h))).length >= rules.readings.sessions);
export function readingRead(days: readonly ReadingDay[]) {
  const R = rules.readings;
  return HS.map((h) => {
    const xs = days.map((d) => d.find((x) => x.h === h)).filter((x) => x != null && counted(x) && x.d != null).slice(0, R.sessions) as Array<{ flagged: number; d: number }>, r = readOf(xs.map((x) => x.d - R.cost), R.lag[h]);
    return { h, flagged: xs.reduce((a, x) => a + x.flagged, 0), r, word: r.n < R.fewest ? FEW : holds(r, R.t) ? "PASSED" : "NO EDGE" };
  });
}
export function readingCell(days: readonly ReadingDay[]): OnceCell {
  const x = readingRead(days), best = x.find((y) => y.word === "PASSED") ?? x[0];
  const word = x.some((y) => y.word === "PASSED") ? `PASSED at ${x.filter((y) => y.word === "PASSED").map((y) => y.h).join(" and ")} sessions` : x.every((y) => y.word === FEW) ? FEW : "NO EDGE";
  return cellOf(best.flagged, best.r, { verdict: word }, [word.startsWith("PASSED") ? word : ""]);
}

// ---------------------------------------------------------------- the Under $10 count
export type Pair = { a: { n: number; mean: number | null }; b: { n: number; mean: number | null } };
export type SetupCell = "a20" | "a60" | "b20";
const LAG: Record<SetupCell, number> = { a20: 19, a60: 59, b20: 19 };
export const pairCounts = (cell: SetupCell, a: number, b: number) => a >= (cell === "b20" ? rules.under10.avoid : 1) && b >= 1;
export function setupRead(cell: SetupCell, pairs: readonly Pair[], placebo: readonly Pair[]) {
  const R = rules.under10, d = (xs: readonly Pair[]) => xs.map((x) => x.a.mean! - x.b.mean!), used = pairs.filter((x) => pairCounts(cell, x.a.n, x.b.n)), r = readOf(d(used), LAG[cell]);
  const chance = cell === "a20" ? readOf(d(placebo.filter((x) => x.a.n && x.b.n)), LAG.a20) : null, names = used.reduce((a, x) => a + x.a.n, 0);
  const fail = cell === "b20" ? "NOT SHOWN" : "NO EDGE", isVoid = chance?.t != null && Math.abs(chance.t) >= R.placebo;
  const side = (k: "a" | "b") => { const n = used.reduce((s, x) => s + x[k].n, 0); return { names: n, mean: rd(n ? used.reduce((s, x) => s + x[k].mean! * x[k].n, 0) / n : null, 5) }; };
  return { r, names, chance, groups: { first: side("a"), others: side("b") }, word: r.n < R.fewest || names < R.names ? FEW : isVoid ? "VOID" : familyWord(r, holds(r, R.t, true), "PASSES", fail) };
}
export const setupCell = (x: ReturnType<typeof setupRead>): OnceCell => cellOf(x.names, x.r, { verdict: x.word }, ["PASSES"]);

// ---------------------------------------------------------------- the top lists
export type Arm = { n: number; big: number; rate: number | null };
export type TopDay = { scored: number; model10: Arm; swings10: Arm; random10: Arm; model50: Arm; swings50: Arm; all: Arm };
export function topRead(days: readonly TopDay[]) {
  const R = rules.top10, arm = (a: "model10" | "model50", b: "swings10" | "swings50" | "random10", least: number) => {
    const s = days.filter((d) => d.scored >= least && d[a].rate != null && d[b].rate != null);
    return { r: readOf(s.map((d) => d[a].rate! - d[b].rate!), R.lag), names: s.reduce((x, d) => x + d[a].n, 0), big: s.reduce((x, d) => x + d[a].big, 0) };
  };
  const ten = arm("model10", "swings10", R.names10), fifty = arm("model50", "swings50", R.names50), chance = arm("model10", "random10", R.names10).r, broken = chance.mean != null && chance.mean <= 0;
  const word = (x: typeof ten) => (days.length < R.fewest || x.r.n < R.fewest || x.big < R.big ? FEW : broken ? "VOID" : familyWord(x.r, holds(x.r, R.t), "PASSES", "NO EDGE OVER VOLATILITY ALONE"));
  return { ten, fifty, chance, words: { "top 10": word(ten), "top 50": word(fifty) } };
}
export const topCell = (x: ReturnType<typeof topRead>): OnceCell => cellOf(x.ten.names, x.ten.r, x.words, ["PASSES"]);

// ---------------------------------------------------------------- a report inside the window
export type SparkDay = { d: number | null; big: number; names: number };
export function sparkRead(days: readonly SparkDay[]) {
  const R = rules.spark, r = readOf(days.filter((x) => x.d != null).map((x) => x.d!), R.lag), big = days.reduce((a, x) => a + x.big, 0);
  return { r, big, names: days.reduce((a, x) => a + x.names, 0), word: r.n < R.fewest || big < R.big ? FEW : familyWord(r, holds(r, R.t), "ADDS", "ALREADY PRICED") };
}
export const sparkCell = (x: ReturnType<typeof sparkRead>): OnceCell => cellOf(x.names, x.r, { verdict: x.word }, ["ADDS"]);
