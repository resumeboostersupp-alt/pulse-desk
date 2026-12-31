// algo30: 2026-12-19-learn1-wl-challenger-value-ranking asked for one thing, its list of which inputs were expected to matter
// set beside what the runs measured. The measured rises were stored on 2026-12-19 and never compared; this compares them.
// A description made after both were known: no pass, no fail, and nothing is chosen from it. Pure.
import { wlChallengers } from "../learn/wl-challenger-results.ts";

/** The entry's order, best first. Its seventh, the filings reader's figures, never reached a run, so it has no input here. */
export const EXPECTED: ReadonlyArray<readonly [name: string, inputs: readonly string[]]> = [
  ["Price drift after earnings", ["earnDrift"]], ["Insider buying", ["insider63"]], ["Shares sold short", ["dtc", "siChange"]], ["Share sales by the company", ["dealFin120"]],
  ["How the industry did", ["indRel63", "indMom63"]], ["Daily short sales", ["svShare20", "svShareChg"]], ["Figures from filings", []],
  ["Trading volume", ["volSurge", "volTrend", "dvol20"]], ["Counts of filings, halts and deals", ["ev8k21", "f4n63", "halt63", "dealStrat120"]], ["The state of the whole market", ["rgSpy63", "rgSpyVol20", "rgCredit", "rgRates"]],
];
export type Compared = { run: string; days: number; /** groups that run held */ groups: number; /** 1: the same order, 0: none, -1: the reverse */ agreement: number | null; best: string | null; /** groups whose inputs added nothing */ nothing: string[] };

const ranks = (xs: readonly number[]) => xs.map((x) => xs.filter((y) => y < x).length + (xs.filter((y) => y === x).length + 1) / 2);
/** Rank correlation with ties shared out; null when one side is all alike. */
export function agreementOf(a: readonly number[], b: readonly number[]): number | null {
  const x = ranks(a), y = ranks(b), m = (a.length + 1) / 2;
  const c = x.reduce((s, v, i) => s + (v - m) * (y[i] - m), 0), u = x.reduce((s, v) => s + (v - m) ** 2, 0), w = y.reduce((s, v) => s + (v - m) ** 2, 0);
  return u > 0 && w > 0 ? c / Math.sqrt(u * w) : null;
}
export function compareRanking(runs: Record<string, { horizons: ReadonlyArray<{ h: number; importance: { inputs: ReadonlyArray<{ input: string; rise: number }> } }> }> = (wlChallengers?.runs ?? {}) as never): Compared[] {
  return Object.entries(runs).flatMap(([run, r]) => r.horizons.map((h) => {
    const by = new Map(h.importance.inputs.map((i) => [i.input, i.rise]));
    const got = EXPECTED.flatMap(([name, inputs], i) => { const mine = inputs.filter((x) => by.has(x)); return mine.length ? [{ name, place: -i, rise: mine.reduce((s, x) => s + by.get(x)!, 0) }] : []; });
    const top = [...got].sort((a, b) => b.rise - a.rise)[0];
    return { run, days: h.h, groups: got.length, agreement: agreementOf(got.map((g) => g.place), got.map((g) => g.rise)), best: top && top.rise > 0 ? top.name : null, nothing: got.filter((g) => g.rise === 0).map((g) => g.name) };
  }));
}
export function rankingSaid(c: readonly Compared[] = compareRanking()): string {
  const f = (x: number | null) => (x == null ? "not clear" : x.toFixed(2));
  return `Compared on 31 December 2026, after both were known, so this describes and proves nothing. Agreement between the expected order and the measured one, from 1 (the same order) to -1 (the reverse): ${c.map((x) => `${f(x.agreement)} for ${x.run.toUpperCase()} over ${x.days} sessions`).join(", ")}. The group that helped most: ${c.map((x) => x.best ?? "none").join("; ")}. Neither model passed its own test, so the order decides nothing.`;
}
