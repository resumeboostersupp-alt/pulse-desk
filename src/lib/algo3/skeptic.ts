// algo3 (the learning engine, round 3 of 175; Wave A step T1.6): the built-in skeptic, pure. Registered first:
// 2026-12-27-algo3-skeptic-gate-read (four checks, bars fixed before this code ran on any proposal). On each stored
// proposal's own cell, family and split (training: due days before its split day; held out: its split day up to the
// day before its first night; parameters as first stored):
//   1. look-ahead   no stamp of ours's own inputs (forecastAt, correctionAt, seasonAt) after a used row's write; the
//                   cell's dimension price-free; every training day before the split day;
//   2. overlap      covered by a registered entry's family-and-cell list, or per-row held-out gains correlating at 0.8+
//                   (on 50%+ of its own held-out rows) with an earlier proposal's or a registered learning-rule member's;
//   3. few days     drop each held-out day (gain on the rest) and each training day (refit, re-score): every gain > 0;
//   4. luck         sign-flip randomisation over held-out due days (exact up to 16 days, else 4,000 seeded draws): p <= 0.05.
// Verdict: "clears the skeptic" only when all four pass, else "held by the skeptic" naming the failed checks. It changes
// no status, chance, page or register entry; the engine registers nothing.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { applyFrozen, fitFamily, inCell, PRICE_FREE_DIMS, type Family, type Row } from "../algo1/scan.ts";
import { skepticRule as S } from "./params.ts";

export type SkepticProposal = { key: string; family: Family; group: string; dim: string; cell: string; params: Record<string, number>; firstNight: string; coveredBy: string | null; splitDay: string | null; testT: number | null };
export type RowStamps = { made: string; stamps: Record<string, string | null> };

export type Check = { pass: boolean; why: string; detail: Record<string, unknown> };
export type SkepticVerdict = {
  key: string; registerId: string; verdict: "clears the skeptic" | "held by the skeptic"; failed: string[];
  trainRows: number; trainDays: number; testRows: number; testDays: number; testGain: number | null;
  lookAhead: Check; overlap: Check; fewDays: Check; luck: Check;
};

const rd = (x: number, k = 5) => (Number.isFinite(x) ? Math.round(x * 10 ** k) / 10 ** k : null);
const lg = (p: number) => {
  const q = Math.min(1 - 1e-4, Math.max(1e-4, p));
  return Math.log(q / (1 - q));
};
const sg = (x: number) => 1 / (1 + Math.exp(-x));

/** Row-weighted mean gain of f over ours (ours' Brier minus f's: positive = f better). */
const gainRows = (rs: Row[], f: (o: number) => number) => (rs.length ? rs.reduce((a, r) => a + (r.o - r.y) ** 2 - (f(r.o) - r.y) ** 2, 0) / rs.length : NaN);

/** Pearson correlation; 0 when either side is constant. */
export function pearson(a: number[], b: number[]): number {
  const n = a.length;
  if (n < 3 || b.length !== n) return 0;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa > 1e-18 && sbb > 1e-18 ? sab / Math.sqrt(saa * sbb) : 0;
}

/** A small seeded generator (mulberry32), so the sampled permutation p is the same every night for the same rows. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Sign-flip randomisation over days: each day's summed gain times plus or minus one. p = the share of patterns whose
 * row-weighted mean is at or over the observed one (the observed pattern counts). Exact when days <= exactUpToDays.
 */
export function signFlipP(daySums: number[], rows: number, opts: { exactUpTo?: number; draws?: number; seed?: number } = {}): { p: number; patterns: number; exact: boolean } {
  const G = daySums.length;
  if (!G || rows <= 0) return { p: 1, patterns: 0, exact: true };
  const obs = daySums.reduce((a, b) => a + b, 0) / rows;
  const exactUpTo = opts.exactUpTo ?? S.exactUpToDays;
  let hit = 0;
  if (G <= exactUpTo) {
    const total = 2 ** G;
    for (let m = 0; m < total; m++) {
      let s = 0;
      for (let d = 0; d < G; d++) s += (m >> d) & 1 ? -daySums[d] : daySums[d];
      if (s / rows >= obs - 1e-12) hit++;
    }
    return { p: hit / total, patterns: total, exact: true };
  }
  const draws = opts.draws ?? S.draws;
  const r = rng(opts.seed ?? S.seed);
  hit = 1; // the observed pattern
  for (let k = 0; k < draws; k++) {
    let s = 0;
    for (let d = 0; d < G; d++) s += r() < 0.5 ? -daySums[d] : daySums[d];
    if (s / rows >= obs - 1e-12) hit++;
  }
  return { p: hit / (draws + 1), patterns: draws + 1, exact: false };
}

/** The proposal's own split on today's rows: training = due days before its split day; held out = split day to the day before its first night. */
export function splitOf(p: SkepticProposal, rows: Row[]) {
  const cell = rows.filter((r) => inCell(r, p.group, p.dim, p.cell));
  const split = p.splitDay ?? "";
  const train = cell.filter((r) => r.day < split);
  const test = cell.filter((r) => r.day >= split && r.day < p.firstNight);
  return { train, test, groupTrain: rows.filter((r) => r.g === p.group && r.day < split) };
}

const days = (rs: Row[]) => [...new Set(rs.map((r) => r.day))].sort();

/** Per-row held-out gains of a proposal, by subject. */
export function rowGains(p: SkepticProposal, test: Row[]): Map<string, number> {
  const f = applyFrozen(p.family, p.params);
  return new Map(test.map((r) => [r.t, (r.o - r.y) ** 2 - (f(r.o) - r.y) ** 2]));
}

/** Earlier first night, then larger held-out t, then key order: a proposal is compared with those before it. */
export const skepticOrder = (a: SkepticProposal, b: SkepticProposal) => (a.firstNight < b.firstNight ? -1 : a.firstNight > b.firstNight ? 1 : (b.testT ?? -Infinity) - (a.testT ?? -Infinity) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

export function skepticOne(p: SkepticProposal, rows: Row[], stamps: ReadonlyMap<string, RowStamps>, earlier: SkepticProposal[]): SkepticVerdict {
  const { train, test, groupTrain } = splitOf(p, rows);
  const f = applyFrozen(p.family, p.params);
  const tDays = days(test);
  const trDays = days(train);
  // 1. look-ahead
  const broken: Array<{ subject: string; stamp: string; at: string; made: string }> = [];
  for (const r of [...train, ...test]) {
    const s = stamps.get(r.t);
    if (!s) continue;
    for (const k of S.stamps) {
      const at = s.stamps[k];
      if (at && Date.parse(at) > Date.parse(s.made)) broken.push({ subject: r.t, stamp: k, at, made: s.made });
    }
  }
  const priceFree = PRICE_FREE_DIMS.includes(p.dim);
  const splitOk = !!p.splitDay && train.every((r) => r.day < (p.splitDay as string));
  const unstamped = [...train, ...test].filter((r) => !stamps.has(r.t)).length;
  const lookAhead: Check = {
    pass: broken.length === 0 && priceFree && splitOk,
    why: broken.length ? `${broken.length} rows carry an input stamp after their write` : !priceFree ? `dimension ${p.dim} is chosen by the price` : !splitOk ? "a training day is not before the split day" : "no input stamp after a write; price-free cell; training days precede the split",
    detail: { broken: broken.slice(0, 5), brokenRows: broken.length, priceFree, splitOk, rowsWithoutStamps: unstamped },
  };
  // 2. overlap
  const mine = rowGains(p, test);
  const corrWith = (other: Map<string, number>) => {
    const shared = [...mine.keys()].filter((k) => other.has(k));
    if (!mine.size || shared.length < S.overlapShare * mine.size) return { corr: null as number | null, shared: shared.length };
    return { corr: pearson(shared.map((k) => mine.get(k) as number), shared.map((k) => other.get(k) as number)), shared: shared.length };
  };
  const hits: Array<{ with: string; corr: number; shared: number }> = [];
  for (const e of earlier) {
    const c = corrWith(rowGains(e, splitOf(e, rows).test));
    if (c.corr != null) hits.push({ with: `proposal ${e.key}`, corr: rd(c.corr, 3) as number, shared: c.shared });
  }
  const recal = fitFamily("recal", groupTrain);
  const members: Array<[string, (o: number) => number]> = [
    ["learning rule temper (0.8 logit)", (o) => sg(S.ruleTemper * lg(o))],
    ["learning rule sharpen (1.25 logit)", (o) => sg(S.ruleSharpen * lg(o))],
    ["learning rule recal (whole group, same training days)", recal.apply],
  ];
  for (const [name, g] of members) {
    const c = corrWith(new Map(test.map((r) => [r.t, (r.o - r.y) ** 2 - (g(r.o) - r.y) ** 2])));
    if (c.corr != null) hits.push({ with: name, corr: rd(c.corr, 3) as number, shared: c.shared });
  }
  hits.sort((a, b) => b.corr - a.corr);
  const over = hits.filter((h) => h.corr >= S.overlapCorr);
  const overlap: Check = {
    pass: !p.coveredBy && over.length === 0,
    why: p.coveredBy ? `covered by the registered entry ${p.coveredBy}` : over.length ? `held-out gains correlate ${over[0].corr} with ${over[0].with} on ${over[0].shared} rows` : `no correlation at ${S.overlapCorr}+ (top: ${hits[0] ? `${hits[0].corr} with ${hits[0].with}` : "none"})`,
    detail: { coveredBy: p.coveredBy, top: hits.slice(0, 4) },
  };
  // 3. few-day dependence
  const dropTest = tDays.map((d) => ({ day: d, gain: rd(gainRows(test.filter((r) => r.day !== d), f), 6) }));
  const dropTrain = trDays.map((d) => {
    const g = fitFamily(p.family, train.filter((r) => r.day !== d));
    return { day: d, gain: rd(gainRows(test, g.apply), 6) };
  });
  const all = [...dropTest.map((x) => ({ ...x, side: "held-out" })), ...dropTrain.map((x) => ({ ...x, side: "training" }))];
  const worst = all.filter((x) => x.gain != null).sort((a, b) => (a.gain as number) - (b.gain as number))[0];
  const fewDays: Check = {
    pass: all.length > 0 && all.every((x) => x.gain != null && x.gain > 0),
    why: worst ? `smallest gain ${worst.gain} with the ${worst.side} day ${worst.day} dropped` : "no days to drop",
    detail: { worst: worst ?? null, heldOut: dropTest, training: dropTrain },
  };
  // 4. luck
  const sums = tDays.map((d) => test.filter((r) => r.day === d).reduce((a, r) => a + (r.o - r.y) ** 2 - (f(r.o) - r.y) ** 2, 0));
  const perm = signFlipP(sums, test.length);
  const luck: Check = {
    pass: perm.p <= S.permutationP && test.length > 0,
    why: `sign-flip p ${rd(perm.p, 4)} over ${tDays.length} held-out days (${perm.patterns} patterns${perm.exact ? ", exact" : ", sampled"}; floor ${tDays.length ? rd(1 / 2 ** Math.min(tDays.length, 30), 4) : "n/a"})`,
    detail: { p: rd(perm.p, 5), patterns: perm.patterns, exact: perm.exact, days: tDays.length, positiveDays: sums.filter((x) => x > 0).length },
  };
  const failed = (["lookAhead", "overlap", "fewDays", "luck"] as const).filter((k) => !({ lookAhead, overlap, fewDays, luck })[k].pass);
  return {
    key: p.key, registerId: S.registerId, verdict: failed.length ? "held by the skeptic" : "clears the skeptic", failed: failed.map((k) => ({ lookAhead: "look-ahead", overlap: "overlap", fewDays: "few-day dependence", luck: "luck" })[k]),
    trainRows: train.length, trainDays: trDays.length, testRows: test.length, testDays: tDays.length, testGain: rd(gainRows(test, f), 6),
    lookAhead, overlap, fewDays, luck,
  };
}

/** Every proposal through the gate, in skeptic order (each compared with those before it). */
export function skepticAll(props: SkepticProposal[], rows: Row[], stamps: ReadonlyMap<string, RowStamps>): SkepticVerdict[] {
  const ordered = [...props].sort(skepticOrder);
  return ordered.map((p, i) => skepticOne(p, rows, stamps, ordered.slice(0, i)));
}
