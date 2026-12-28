// buys4 (accurate BUY ratings, round 4 of 20): the pure parts of scripts/buys4.mjs. Registers
// 2026-12-27-buys4-laggard-veto-history and -no-call-history fix every number here; both were pushed before this file.
// No I/O, nothing tuned after a run.
import { blockMeans, blockStat, type BlockStat } from "../learn/buys2.ts";
import { mulberry, nw6, pUpper } from "../ratings6/study.ts";
import { tradableRow, type DateRows, type Period, type Row } from "../buys1/study.ts";

export const IDS_B4 = { veto: "2026-12-27-buys4-laggard-veto-history", noCall: "2026-12-27-buys4-no-call-history" } as const;
export const B4 = {
  discoveryTo: "2019-12-31", confirmFrom: "2020-04-01", minSide: 5, tMin: 2, alpha: 0.05,
  veto: { h: 120, cuts: [0.1, 0.2, 0.3, 0.5], minChances: 100, minBlocks: 8, minGain: 0.0025, paths: 500, seed: 20261230, placeboBar: 0.05 },
  noCall: { h: 20, lag: 8, silentMin: 0.05, silentMax: 0.5, minSpells: 4, confirmSilent: 40, confirmSpells: 5, halfSilent: 8, shifts: 1000, seed: 20261231, placeboBar: 0.05, breadth: 0.4, trend: 0.5, fewBack: 50, fewQ: 0.2, ownBack: 12 },
} as const;

export type Row4 = Row & { chance120: number | null };
export type Date4 = Omit<DateRows, "rows"> & { rows: readonly Row4[] };
const meanOf = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const within = (d: { day: string }, p: Period) => d.day >= p.from && d.day <= p.to;

// ------------------------------------------------------------------ 1. likely laggards left out
/** A date's cut for share q of ALL its eligible stocks' chances; null with too few chances. */
export function cutOf(d: Date4, q: number, minChances: number = B4.veto.minChances): number | null {
  const l = d.rows.map((r) => r.chance120).filter((x): x is number => x != null).sort((a, b) => a - b);
  return l.length >= minChances ? l[Math.floor(l.length * q)] : null;
}
export type VetoDate = { day: string; m: number; all: number[]; kept: number[]; out: number[]; any: number[]; pool: number; left: number };
/** One cut at one horizon, date by date. `pool` and `left` count every BUY with a chance, its outcome known or not. */
export function vetoDates(dates: readonly Date4[], q: number, h: number, per: Period, only: (r: Row4) => boolean = () => true, minChances?: number): VetoDate[] {
  const res: VetoDate[] = [];
  for (const d of dates) {
    if (!within(d, per)) continue;
    const cut = cutOf(d, q, minChances);
    if (cut == null) continue;
    const x: VetoDate = { day: d.day, m: d.m, all: [], kept: [], out: [], any: [], pool: 0, left: 0 };
    for (const r of d.rows) {
      if (r.chance120 == null || !only(r)) continue;
      const v = r.net[h], ok = Number.isFinite(v), low = r.chance120 < cut;
      if (ok) x.any.push(v);
      if (!r.buy) continue;
      x.pool++;
      if (low) x.left++;
      if (!ok) continue;
      x.all.push(v);
      (low ? x.out : x.kept).push(v);
    }
    if (x.kept.length >= B4.minSide) res.push(x);
  }
  return res;
}
export type VetoStat = { dates: number; from: string | null; to: string | null; buys: number; leftOut: number; share: number | null; gain: BlockStat; spy: BlockStat; any: BlockStat; allSpy: number | null; outSpy: number | null; hitKept: number | null; hitAll: number | null; hitAny: number | null };
const hit = (xs: readonly number[]) => (xs.length ? xs.filter((x) => x > 0).length / xs.length : null);
export function vetoStat(ds: readonly VetoDate[], h: number): VetoStat {
  const first = ds[0]?.m ?? 0;
  const st = (f: (d: VetoDate) => number) => blockStat(blockMeans(ds.map((d) => ({ m: d.m, v: f(d) })), h, first));
  const pool = ds.reduce((a, d) => a + d.pool, 0), left = ds.reduce((a, d) => a + d.left, 0);
  return {
    dates: ds.length, from: ds[0]?.day ?? null, to: ds.at(-1)?.day ?? null, buys: pool, leftOut: left, share: pool ? left / pool : null,
    gain: st((d) => meanOf(d.kept)! - meanOf(d.all)!), spy: st((d) => meanOf(d.kept)!), any: st((d) => meanOf(d.kept)! - meanOf(d.any)!),
    allSpy: meanOf(ds.map((d) => meanOf(d.all)!)), outSpy: meanOf(ds.flatMap((d) => d.out)),
    hitKept: hit(ds.flatMap((d) => d.kept)), hitAll: hit(ds.flatMap((d) => d.all)), hitAny: hit(ds.flatMap((d) => d.any)),
  };
}
/** The registered choice among the wider cuts: the highest t of the gain on discovery, ties to the smaller cut. */
export function chooseCut(rows: ReadonlyArray<{ q: number; t: number | null }>): number | null {
  let best: { q: number; t: number } | null = null;
  for (const { q, t } of rows) if (q > 0.1 && t != null && (!best || t > best.t + 1e-12)) best = { q, t };
  return best?.q ?? null;
}
/** Share of seeded random removals of as many BUYs a date whose gain reaches the real one. */
export function vetoPlacebo(ds: readonly VetoDate[], h: number, paths: number = B4.veto.paths): number | null {
  if (!ds.length) return null;
  const real = vetoStat(ds, h).gain.mean;
  if (real == null) return null;
  const R = mulberry(B4.veto.seed), first = ds[0].m;
  const pools = ds.map((d) => ({ m: d.m, xs: [...d.all], n: d.out.length, sum: d.all.reduce((a, b) => a + b, 0) }));
  let reach = 0;
  for (let p = 0; p < paths; p++) {
    const g = pools.map(({ m, xs, n, sum }) => {
      let s = 0;
      for (let i = 0; i < n; i++) { const j = i + Math.floor(R() * (xs.length - i)); [xs[i], xs[j]] = [xs[j], xs[i]]; s += xs[i]; }
      return { m, v: (sum - s) / (xs.length - n) - sum / xs.length };
    });
    if (blockStat(blockMeans(g, h, first)).mean! >= real) reach++;
  }
  return reach / paths;
}
export type Verdict4 = { verdict: "passed" | "did not pass" | "too few to tell"; why: string };
export function vetoVerdict(s: VetoStat, placebo: number | null, bh: number | null, minBlocks: number = B4.veto.minBlocks): Verdict4 {
  if (s.gain.blocks < minBlocks) return { verdict: "too few to tell", why: `${s.gain.blocks} separate stretches, ${minBlocks} needed` };
  const no: string[] = [];
  if (!((s.gain.mean ?? 0) >= B4.veto.minGain)) no.push("the gain is under 0.25 points");
  if (!((s.gain.t ?? 0) >= B4.tMin)) no.push("the gain is not clear of chance");
  if (!((s.gain.firstHalf ?? 0) > 0 && (s.gain.secondHalf ?? 0) > 0)) no.push("not better in both halves");
  if (!(placebo != null && placebo < B4.veto.placeboBar)) no.push("leaving out BUYs at random did as well too often");
  if (!(bh != null && bh <= B4.alpha)) no.push("not clear of chance over the whole register");
  return no.length ? { verdict: "did not pass", why: no.join("; ") } : { verdict: "passed", why: "better without them, by enough to matter" };
}

// ------------------------------------------------------------------ 2. days with no call
export const NO_CALL_IDS = ["SPY200", "SPY63", "WILD", "TREND", "BREADTH", "FEW", "OWNANY", "OWNSPY"] as const;
export type NoCallId = (typeof NO_CALL_IDS)[number];
export type DayFacts = { day: string; m: number; silent: Record<NoCallId, boolean>; y: Record<number, number | null>; g: Record<number, number | null> };
const quantileLow = (xs: readonly number[], q: number) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * q)];

/** Each date's eight answers (known at its close) and its outcome. `is`: which rows are the BUYs, `base` the comparison. */
export function dayFacts(dates: readonly Date4[], hs: readonly number[], is: (r: Row4, d: Date4) => boolean = (r) => r.buy, base: (r: Row4) => boolean = () => true, minSide: number = B4.minSide): DayFacts[] {
  const N = B4.noCall, share: number[] = [];
  const own: Array<{ end: number; y: number; g: number }> = [];
  return dates.map((d) => {
    const n = d.rows.length || 1;
    const buys = d.rows.filter((r) => r.buy).length / n;
    const back = share.slice(-N.fewBack);
    // The Signal BUY's own record: the newest 12 decision dates whose 20 sessions had ended by this close, for every
    // stock (one that missed sessions may end up to 3 sessions later, as buys1.mjs readDates allows).
    const done = own.filter((o) => o.end <= d.m).slice(-N.ownBack);
    const silent: Record<NoCallId, boolean> = {
      SPY200: !d.market.above200, SPY63: !d.market.up63, WILD: d.market.vol20,
      TREND: d.rows.filter((r) => r.c[1]).length / n < N.trend, BREADTH: d.rows.filter((r) => r.c[0]).length / n < N.breadth,
      FEW: back.length === N.fewBack && buys < quantileLow(back, N.fewQ),
      OWNANY: done.length === N.ownBack && meanOf(done.map((o) => o.g))! < 0, OWNSPY: done.length === N.ownBack && meanOf(done.map((o) => o.y))! < 0,
    };
    share.push(buys);
    const at = (h: number, who: (r: Row4) => boolean) => d.rows.filter((r) => who(r) && Number.isFinite(r.net[h])).map((r) => r.net[h]);
    const mine = at(N.h, (r) => r.buy);
    if (mine.length >= B4.minSide) own.push({ end: d.m + N.h + 3, y: meanOf(mine)!, g: meanOf(mine)! - meanOf(at(N.h, () => true))! });
    const y: DayFacts["y"] = {}, g: DayFacts["g"] = {};
    for (const h of hs) {
      const a = at(h, (r) => is(r, d)), b = at(h, base);
      y[h] = a.length >= minSide ? meanOf(a) : null;
      g[h] = a.length >= minSide && b.length ? meanOf(a)! - meanOf(b)! : null;
    }
    return { day: d.day, m: d.m, silent, y, g };
  });
}

export const spellsOf = (s: readonly boolean[]): number => s.filter((x, i) => x && !s[i - 1]).length;
export type SplitStat = { dates: number; silent: number; spells: number; share: number | null; D: number | null; t: number | null; p: number | null; spoken: { mean: number | null; t: number | null }; quiet: { mean: number | null; t: number | null }; always: number | null };
/** Spoken minus silent, with a Newey-West t on the influence series of that difference. */
export function splitStat(v: readonly number[], silent: readonly boolean[], lag: number = B4.noCall.lag): SplitStat {
  const a = v.filter((_, i) => !silent[i]), b = v.filter((_, i) => silent[i]);
  const out: SplitStat = { dates: v.length, silent: b.length, spells: spellsOf(silent), share: v.length ? b.length / v.length : null, D: null, t: null, p: null, spoken: nw6(a, lag), quiet: nw6(b, lag), always: meanOf(v) };
  if (!a.length || !b.length) return out;
  const ma = meanOf(a)!, mb = meanOf(b)!, n = v.length, D = ma - mb;
  // Each date's pull on D, centred on D itself, so the series' mean is D and its spread is D's own.
  const t = nw6(v.map((x, i) => D + (silent[i] ? (-(x - mb) * n) / b.length : ((x - ma) * n) / a.length)), lag).t;
  return { ...out, D, t, p: t == null ? null : pUpper(t) };
}
export type Series4 = { v: number[]; silent: boolean[]; days: string[] };
export function seriesOf(facts: readonly DayFacts[], id: NoCallId, h: number, per: Period, key: "y" | "g" = "y"): Series4 {
  const ok = facts.filter((f) => within(f, per) && f[key][h] != null);
  return { v: ok.map((f) => f[key][h]!), silent: ok.map((f) => f.silent[id]), days: ok.map((f) => f.day) };
}
export const qualifies = (s: SplitStat, minSpells: number = B4.noCall.minSpells): boolean => s.share != null && s.share >= B4.noCall.silentMin && s.share <= B4.noCall.silentMax && s.spells >= minSpells && (s.D ?? 0) > 0 && s.t != null;
/** The registered choice: the highest t among those that qualify, ties to list order; null when none does. */
export function chooseNoCall(rows: ReadonlyArray<{ id: NoCallId; s: SplitStat }>, minSpells?: number): NoCallId | null {
  let best: { id: NoCallId; t: number } | null = null;
  for (const { id, s } of rows) if (qualifies(s, minSpells) && (!best || s.t! > best.t + 1e-12)) best = { id, t: s.t! };
  return best?.id ?? null;
}
/** Share of seeded circular shifts of the silent pattern whose D reaches the real one. */
export function shiftPlacebo(x: Series4, shifts: number = B4.noCall.shifts): number | null {
  const n = x.v.length, real = splitStat(x.v, x.silent).D;
  if (real == null || n < 3) return null;
  const R = mulberry(B4.noCall.seed), tot = x.v.reduce((a, b) => a + b, 0), q = x.silent.filter(Boolean).length;
  let reach = 0;
  for (let k = 0; k < shifts; k++) {
    const by = 1 + Math.floor(R() * (n - 1));
    let s = 0;
    for (let i = 0; i < n; i++) if (x.silent[(i + by) % n]) s += x.v[i];
    if ((tot - s) / (n - q) - s / q >= real - 1e-15) reach++;
  }
  return reach / shifts;
}
export function halvesOf(x: Series4): [SplitStat, SplitStat] {
  const c = Math.floor(x.v.length / 2);
  return [splitStat(x.v.slice(0, c), x.silent.slice(0, c)), splitStat(x.v.slice(c), x.silent.slice(c))];
}
export function noCallVerdict(s: SplitStat, halves: readonly SplitStat[], placebo: number | null, bh: number | null, min: { silent: number; spells: number } = { silent: B4.noCall.confirmSilent, spells: B4.noCall.confirmSpells }): Verdict4 {
  if (s.silent < min.silent || s.spells < min.spells) return { verdict: "too few to tell", why: `${s.silent} silent dates in ${s.spells} spells; ${min.silent} in ${min.spells} needed` };
  const no: string[] = [];
  if (!((s.D ?? 0) > 0 && (s.t ?? 0) >= B4.tMin)) no.push("silent dates were not clearly worse than the others");
  if (!((s.quiet.mean ?? 0) < 0)) no.push("BUYs on silent dates did not lose to SPY");
  if (halves.some((x) => x.silent >= B4.noCall.halfSilent && !((x.D ?? 0) > 0))) no.push("not better in both halves");
  if (!(placebo != null && placebo <= B4.noCall.placeboBar)) no.push("the same pattern moved to other dates did as well too often");
  if (!(bh != null && bh <= B4.alpha)) no.push("not clear of chance over the whole register");
  return no.length ? { verdict: "did not pass", why: no.join("; ") } : { verdict: "passed", why: "silent dates were clearly worse" };
}
export const easyRow = (r: Row4): boolean => tradableRow(r);
