// earn6: when a company's reported figure counts as turning, and how often a turn turns back. Every number here is fixed in the
// register (2026-12-30-earn6-company-trends) and entered before the first count. Pure: no price, no store, no clock.
// scripts/earn6-second.py is the same rule written apart; the two are laid side by side on made-up and on real companies.

/** One quarter of one reading: its period end, its value (null when unknown, never zero for that), and the day it was filed. */
export type Point = { end: string; x: number | null; day: string | null };
export type Known = { end: string; x: number; day: string };
export type Way = "up" | "down";
/** t is the place of the turn's newest quarter in its run; low is two quarters before it (a high, for a turn down). */
export type Turn = { way: Way; t: number; end: string; low: string; from: number; to: number; before: number; day: string };

export const TURN = Object.freeze({ least: 6, farBack: 12, apart: [75, 105] as const, yearApart: [355, 375] as const, freshDays: 120, seed: 20261230, shuffles: 20, judgedUntil: "2022-06-30" });
const EPS = 1e-9;
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** 2023 and 2024 are held back; nothing before 2012 is counted. */
export const openYear = (day: string): boolean => { const y = Number(day.slice(0, 4)); return y >= 2012 && y !== 2023 && y !== 2024; };

/** Unbroken lines of quarters, oldest first. An unknown value or a missing quarter ends one. */
export function runsOf(points: readonly Point[]): Known[][] {
  const out: Known[][] = [];
  let run: Known[] = [];
  const close = () => { if (run.length) out.push(run); run = []; };
  for (const p of [...points].sort((a, b) => (a.end < b.end ? -1 : 1))) {
    if (p.x == null || !Number.isFinite(p.x) || !p.day) { close(); continue; }
    const last = run.at(-1), gap = last ? daysBetween(last.end, p.end) : 0;
    if (last && (gap < TURN.apart[0] || gap > TURN.apart[1])) close();
    run.push({ end: p.end, x: p.x, day: p.day });
  }
  close();
  return out;
}

/** Whether quarter t of a run has the history a turn needs. */
export const judgeable = (run: readonly Known[], t: number): boolean => t >= TURN.least && t < run.length;

export function turnAt(run: readonly Known[], t: number, move: number): Turn | null {
  if (!judgeable(run, t)) return null;
  const from = Math.max(0, t - TURN.farBack), day = run.slice(from, t + 1).reduce((d, p) => (p.day > d ? p.day : d), "");
  for (const s of [1, -1]) {
    const x = (i: number) => s * run[i].x, low = x(t - 2);
    if (!(x(t) > x(t - 1) && x(t - 1) > low) || x(t) - low < move - EPS) continue;
    if ([3, 4, 5, 6].some((k) => x(t - k) < low)) continue;
    let top = -Infinity;
    for (let i = from; i <= t - 3; i++) top = Math.max(top, x(i));
    if (top - low < move - EPS) continue;
    return { way: s > 0 ? "up" : "down", t, end: run[t].end, low: run[t - 2].end, from: run[t - 2].x, to: run[t].x, before: s * top, day };
  }
  return null;
}
export const turnsIn = (run: readonly Known[], move: number): Turn[] => run.flatMap((_, t) => turnAt(run, t, move) ?? []);

/** Whether the next two quarters gave back half of the move, or all of it. Null: not judged. */
export function turnedBack(run: readonly Known[], u: Turn): { half: boolean; all: boolean } | null {
  if (u.t + 2 >= run.length) return null;
  const s = u.way === "up" ? 1 : -1, move = s * (u.to - u.from), next = [1, 2].map((k) => s * (run[u.t + k].x - u.from));
  return { half: next.some((g) => g <= move / 2 + EPS), all: next.some((g) => g <= EPS) };
}
/** A turn known late in 2022 would be judged on figures filed in the held-back years, so it is counted and not judged. */
export function mayJudge(run: readonly Known[], u: Turn): boolean {
  if (!openYear(u.day) || u.t + 2 >= run.length) return false;
  return !(u.day > TURN.judgedUntil && u.day < "2023-01-01") && openYear(run[u.t + 1].day) && openYear(run[u.t + 2].day);
}

export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffled<T>(xs: readonly T[], rand: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
/** The same quarters and days with the run's own quarterly changes in a random order: what chance alone would draw. */
export function byChance(run: readonly Known[], rand: () => number): Known[] {
  const steps = shuffled(run.slice(1).map((p, i) => p.x - run[i].x), rand);
  let x = run[0]?.x ?? 0;
  return run.map((p, i) => ({ ...p, x: (x += i ? steps[i - 1] : 0) }));
}
