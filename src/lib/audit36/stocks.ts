// audit36: four records of stocks, pure: the sums of each test as its register entry says, done twice (stocks-b.ts is the
// second program). Costs, lags, floors and bars are the entries' own; stocks.test.ts holds them to the register's words.
//   2026-12-14-media6-entity-features-forward       do a stock's news readings rank its next five sessions?
//   2026-12-21-signals1-indicator-forward           do six shown readings beat the other scanned stocks?
//   2026-12-23-models8-wl-chance-shrunk-forward     does the stock model's chance beat the plain base rate?
//   2026-12-21-signals1-best-buys-formula-challenger  does the formula's top ten beat the Best buys list's?
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { spearman } from "../catalyst-size.ts";
import { costOf } from "../learn/wl-model.ts";
import type { FormulaOutcome } from "../learn/learn5.ts";
import { nextSession, previousSession } from "../nyse-calendar.ts";
import type { BestOutcome } from "../screener-best.ts";
import { neweyWestT, oneSidedP, sessionAfter } from "../signals/forward.ts";
import { bh, bothAbove, closeOn, halves, holm, mean, moveOf, type Closes } from "./sums.ts";

export const MEDIA6_ID = "2026-12-14-media6-entity-features-forward", INDICATOR_ID = "2026-12-21-signals1-indicator-forward";
export const CHANCE_ID = "2026-12-23-models8-wl-chance-shrunk-forward", FORMULA_ID = "2026-12-21-signals1-best-buys-formula-challenger";
export const RULES = {
  media6: { on: "2027-06-30", firstAsOf: "2026-12-15", lastAsOf: "2027-06-22", horizon: 5, minNames: 30, minSessions: 60, lag: 4, t: 2.4, cost: 0.002, q: 0.1, kill: { sessions: 30, by: "2027-05-31" } },
  indicator: { on: "2027-06-30", from: "2026-12-22", to: "2027-06-30", horizon: 5, minSessions: 40, minFlagged: 300, lag: 4, t: 2, alpha: 0.05, yearDays: 364, strengthDays: 91, nearHigh: 0.05, ahead: 0.05 },
  chance: { on: "2027-06-30", closed: 60, horizon: 20, firstScored: 5, minScored: 40, lag: 19, t: 2, version: "wl-1" },
  formula: { on: "2027-09-30", shared: 40, lag: 19, t: 2, voidT: 3 },
} as const;
const FEW = "too few to tell", YES = "passes", NO = "does not pass";

// ---------------------------------------------------------------- news readings of a stock
export const FEATURES = ["S1 surprise", "S2 change", "S3 level", "S4 buzz"] as const;
/** A row is known by `known`; `v` holds surprise, change, level and buzz. */
export type FeatureRow = { s: string; asOf: string; known: string; v: readonly (number | null)[]; novel: number; reader: string };
export type FeatureCell = { id: string; sessions: number; names: number; medianNames: number | null; minNames: number | null; meanIc: number | null; t: number | null; halves: [number | null, number | null]; spread: number | null; adjustedP: number | null; verdict: string };
/** The last session that had closed at a moment. 21:00 UTC is the latest close of the year; the job writes before the open. */
export const closedBefore = (at: string): string => (at.slice(11, 16) >= "21:00" ? previousSession(nextSession(at.slice(0, 10))) : previousSession(at.slice(0, 10)));
/** A stock's last row before the open of the session after its base close. Later rows are late; earlier ones of the same session are older copies. */
export function featureRows(rows: readonly FeatureRow[]): { used: Map<string, FeatureRow[]>; late: number; older: number } {
  const best = new Map<string, { base: string; r: FeatureRow }>();
  let late = 0, older = 0;
  for (const r of rows) {
    const base = closedBefore(r.asOf);
    if (r.known > `${nextSession(base)}T13:30:00.000Z`) { late++; continue; }
    const k = `${base}|${r.s}`, was = best.get(k);
    if (was) older++;
    if (!was || was.r.asOf < r.asOf) best.set(k, { base, r });
  }
  const used = new Map<string, FeatureRow[]>();
  for (const { base, r } of best.values()) { const v = used.get(base); if (v) v.push(r); else used.set(base, [r]); }
  return { used: new Map([...used].sort(([a], [b]) => (a < b ? -1 : 1))), late, older };
}
const median = (xs: readonly number[]) => { const v = [...xs].sort((a, b) => a - b), n = v.length; return n ? (v[(n - 1) >> 1]! + v[n >> 1]!) / 2 : null; };
export function featureCells(rows: readonly FeatureRow[], closes: Closes): FeatureCell[] {
  const R = RULES.media6, { used } = featureRows(rows), early = [...used.keys()].filter((d) => nextSession(d) <= R.kill.by).length;
  const cells = FEATURES.map((id, i) => {
    const ics: number[] = [], nets: number[] = [], names: number[] = [];
    for (const [base, rs] of used) {
      const end = sessionAfter(base, R.horizon), spy = moveOf(closes, "SPY", base, end);
      if (spy == null) continue;
      const xs = rs.flatMap((r) => { const v = r.v[i], m = moveOf(closes, r.s, base, end); return v == null || !Number.isFinite(v) || m == null ? [] : [{ s: r.s, v, y: m - spy }]; });
      if (xs.length < R.minNames) continue;
      const ic = spearman(xs.map((x) => x.v), xs.map((x) => x.y));
      if (ic == null) continue;
      xs.sort((a, b) => a.v - b.v || (a.s < b.s ? -1 : 1));
      const k = Math.floor(xs.length / 5);
      ics.push(ic); names.push(xs.length);
      nets.push(mean(xs.slice(-k).map((x) => x.y))! - mean(xs.slice(0, k).map((x) => x.y))! - R.cost);
    }
    return { id: id as string, sessions: ics.length, names: names.reduce((a, b) => a + b, 0), medianNames: median(names), minNames: names.length ? Math.min(...names) : null, meanIc: mean(ics), t: neweyWestT(ics, R.lag), halves: halves(ics), spread: mean(nets) };
  });
  const adj = bh(cells.map((c) => (c.t == null || c.sessions < R.minSessions ? 1 : oneSidedP(c.t))));
  return cells.map((c, i) => ({
    ...c, adjustedP: adj[i]!,
    verdict: early < R.kill.sessions || c.sessions < R.minSessions ? FEW : c.meanIc! > 0 && c.t != null && c.t >= R.t && bothAbove(c.halves) && c.spread! > 0 && adj[i]! <= R.q ? YES : NO,
  }));
}

// ---------------------------------------------------------------- six readings beside a BUY
export const READINGS6 = ["unusually large up day", "unusually large down day", "new 3-month high", "new 3-month low", "within 5% of the 52-week closing high", "more than 5 points ahead of SPY over 91 days"] as const;
/** One scanned stock on one session; `f`: surge, plunge, high63, low63 as stored. */
export type ScanRow = { s: string; day: string; close: number; f: readonly [boolean, boolean, boolean, boolean] };
export type ReadingCell = { id: string; sessions: number; flagged: number; gain: number | null; t: number | null; halves: [number | null, number | null]; beat: number | null; allBeat: number | null; adjustedP: number | null; verdict: string };
const back = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
/** The last place on the list of days at or before a day; -1 when none. */
const placeOf = (days: readonly string[], day: string): number => { let lo = 0, hi = days.length; while (lo < hi) { const m = (lo + hi) >> 1; if (days[m]! <= day) lo = m + 1; else hi = m; } return lo - 1; };
/** The two chips from closes on or before the session only; null when a year, or 91 days, are not stored. */
export function chipsOf(closes: Closes, s: string, day: string): [boolean | null, boolean | null] {
  const R = RULES.indicator, v = closes.of.get(s), spy = closes.of.get("SPY"), end = placeOf(closes.days, day);
  if (!v || end < 0) return [null, null];
  const first = v.findIndex((x) => x > 0), yearAgo = back(day, R.yearDays);
  let near: boolean | null = null;
  // A whole year: a close on or before the day 365 days back; the high is over the 364 days to the session.
  if (v[end]! > 0 && first >= 0 && closes.days[first]! < yearAgo) {
    let high = 0;
    for (let i = placeOf(closes.days, back(day, R.yearDays + 1)) + 1; i <= end; i++) if (v[i]! > high) high = v[i]!;
    near = v[end]! / high - 1 >= -R.nearHigh;
  }
  const over = (x: Float64Array | undefined): number | null => {
    const at = (d: string) => { if (!x) return null; for (let i = placeOf(closes.days, d); i >= 0; i--) if (x[i]! > 0) return x[i]!; return null; };
    const [a, b] = [at(back(day, R.strengthDays)), at(day)];
    return a == null || b == null ? null : b / a - 1;
  };
  const [mine, theirs] = [over(v), over(spy)];
  return [near, mine == null || theirs == null ? null : mine - theirs > R.ahead];
}
export function readingCells(rows: readonly ScanRow[], closes: Closes, horizon: number = RULES.indicator.horizon) {
  const R = RULES.indicator, by = new Map<string, ScanRow[]>();
  for (const r of rows) { const v = by.get(r.day); if (v) v.push(r); else by.set(r.day, [r]); }
  const got = READINGS6.map(() => ({ gains: [] as number[], flagged: 0, won: 0, allWon: [] as number[] }));
  let unlabelled = 0, labelled = 0, open = 0;
  for (const [day, rs] of [...by].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const end = sessionAfter(day, horizon), spy = moveOf(closes, "SPY", day, end);
    if (spy == null) { open++; continue; }
    const xs = rs.flatMap((r) => { const m = moveOf(closes, r.s, day, end); return m == null ? [] : [{ r: m - spy - costOf(r.close), f: [...r.f, ...chipsOf(closes, r.s, day)] }]; });
    unlabelled += rs.length - xs.length; labelled += xs.length;
    if (!xs.length) continue;
    const all = mean(xs.map((x) => x.r))!, won = xs.filter((x) => x.r > 0).length / xs.length;
    got.forEach((g, i) => {
      const mine = xs.filter((x) => x.f[i] === true);
      if (!mine.length) return;
      g.gains.push(mean(mine.map((x) => x.r))! - all); g.flagged += mine.length; g.won += mine.filter((x) => x.r > 0).length; g.allWon.push(won);
    });
  }
  const cells = got.map((g, i) => ({ id: READINGS6[i] as string, sessions: g.gains.length, flagged: g.flagged, gain: mean(g.gains), t: neweyWestT(g.gains, horizon - 1), halves: halves(g.gains), beat: g.flagged ? g.won / g.flagged : null, allBeat: mean(g.allWon) }));
  const enough = (c: { sessions: number; flagged: number }) => c.sessions >= R.minSessions && c.flagged >= R.minFlagged;
  const adj = holm(cells.map((c) => (c.t == null || !enough(c) ? 1 : oneSidedP(c.t))));
  return {
    labelled, unlabelled, sessionsNotOver: open,
    cells: cells.map((c, i): ReadingCell => ({ ...c, adjustedP: adj[i]!, verdict: !enough(c) ? FEW : c.gain! > 0 && c.t != null && c.t >= R.t && adj[i]! <= R.alpha ? YES : NO })),
  };
}

// ---------------------------------------------------------------- the stock model's chance against the base rate
export type ChanceDay = { day: string; rows: ReadonlyArray<readonly [s: string, chance: number, raw: number, shown: number, close: number]> };
type Against = { mean: number | null; t: number | null };
export type ChanceRead = { closed: number; scored: number; names: number; unlabelled: number; brier: { model: number | null; base: number | null; mix: number | null }; gain: Against; halves: [number | null, number | null]; mixGain: Against; knownThen: { scored: number } & Against };
export function chanceRead(days: readonly ChanceDay[], closes: Closes): ChanceRead {
  const R = RULES.chance, done: Array<{ end: string; yes: number; n: number }> = [];
  const m: number[] = [], b: number[] = [], x: number[] = [], then: number[] = [];
  let names = 0, unlabelled = 0;
  for (const d of [...days].sort((p, q) => (p.day < q.day ? -1 : 1))) {
    const end = sessionAfter(d.day, R.horizon), spy = moveOf(closes, "SPY", d.day, end);
    if (spy == null) continue;
    const ys = d.rows.flatMap(([s, p, , , close]) => { const a = closeOn(closes, s, d.day) ?? close, z = closeOn(closes, s, end); return a > 0 && z != null ? [{ p, y: z / a - 1 - spy - costOf(close) > 0 ? 1 : 0 }] : []; });
    unlabelled += d.rows.length - ys.length;
    if (!ys.length) continue;
    const share = (of: typeof done) => of.reduce((a, o) => a + o.yes, 0) / of.reduce((a, o) => a + o.n, 0);
    const miss = (say: (p: number) => number) => mean(ys.map((r) => (say(r.p) - r.y) ** 2))!;
    if (done.length >= R.firstScored - 1) {
      const base = share(done);
      m.push(miss((p) => p)); b.push(miss(() => base)); x.push(miss((p) => (p + base) / 2)); names += ys.length;
    }
    // Described beside it: a base rate from the sessions whose twenty were over by then.
    const known = done.filter((o) => o.end <= d.day);
    if (known.length >= R.firstScored) { const base = share(known); then.push(miss(() => base) - miss((p) => p)); }
    done.push({ end, yes: ys.filter((r) => r.y === 1).length, n: ys.length });
  }
  const gain = b.map((v, i) => v - m[i]!), mix = x.map((v, i) => v - m[i]!), of = (v: number[]): Against => ({ mean: mean(v), t: neweyWestT(v, R.lag) });
  return { closed: done.length, scored: m.length, names, unlabelled, brier: { model: mean(m), base: mean(b), mix: mean(x) }, gain: of(gain), halves: halves(gain), mixGain: of(mix), knownThen: { scored: then.length, ...of(then) } };
}
export function chanceWord(r: ChanceRead): { verdict: string; against: string; mix: string } {
  const R = RULES.chance;
  if (r.scored < R.minScored) return { verdict: FEW, against: FEW, mix: FEW };
  const won = (g: Against, sign: 1 | -1) => g.mean != null && g.t != null && g.mean * sign > 0 && g.t * sign >= R.t;
  const beaten = won(r.gain, -1) || won(r.mixGain, -1);
  return { verdict: won(r.gain, 1) && !beaten ? YES : NO, against: won(r.gain, 1) ? "the model was closer than the base rate" : won(r.gain, -1) ? "the base rate was closer than the model" : "no clear difference from the base rate", mix: won(r.mixGain, 1) ? "the model was closer than the mix" : won(r.mixGain, -1) ? "the mix was closer than the model" : "no clear difference from the mix" };
}

// ---------------------------------------------------------------- the formula's ten against the Best buys ten
export type Ten<T> = { slot: string; out: T };
export type FormulaRead = { shared: number; gain: Against; halves: [number | null, number | null]; formula: number | null; best: number | null; ahead: number | null; bothLists: number | null; unlabelled: { formula: number | null; best: number | null }; placebo: { formula20: number | null; formula60: number | null; best20: number | null } };
const live = (o: { top: { n: number; mean: number | null } }) => o.top.n > 0 && o.top.mean != null;
export function formulaRead(formula: readonly Ten<FormulaOutcome>[], best: readonly Ten<BestOutcome>[], formula60: readonly Ten<FormulaOutcome>[]): FormulaRead {
  const R = RULES.formula, other = new Map(best.filter((b) => live(b.out)).map((b) => [b.slot, b.out]));
  const both = formula.filter((f) => live(f.out) && other.has(f.slot)).sort((a, b) => (a.slot < b.slot ? -1 : 1)).map((f) => ({ f: f.out, b: other.get(f.slot)! }));
  const d = both.map((x) => x.f.top.mean! - x.b.top.mean!);
  const placebo = (xs: ReadonlyArray<Ten<{ placebo: { n: number; mean: number | null } }>>, lag: number) => neweyWestT([...xs].sort((a, b) => (a.slot < b.slot ? -1 : 1)).filter((x) => x.out.placebo.n > 0 && x.out.placebo.mean != null).map((x) => x.out.placebo.mean!), lag);
  const left = (of: (x: (typeof both)[number]) => { unlabelled: number; top: { n: number } }) => { const n = both.reduce((a, x) => a + of(x).unlabelled + of(x).top.n, 0); return n ? both.reduce((a, x) => a + of(x).unlabelled, 0) / n : null; };
  return {
    shared: both.length, gain: { mean: mean(d), t: neweyWestT(d, R.lag) }, halves: halves(d), formula: mean(both.map((x) => x.f.top.mean!)), best: mean(both.map((x) => x.b.top.mean!)),
    ahead: d.length ? d.filter((x) => x > 0).length / d.length : null, bothLists: mean(both.map((x) => { const names = new Set(x.b.names.map((n) => n[0])); return x.f.names.filter((n) => names.has(n[0])).length; })),
    unlabelled: { formula: left((x) => x.f), best: left((x) => x.b) }, placebo: { formula20: placebo(formula, 19), formula60: placebo(formula60, 59), best20: placebo(best, 19) },
  };
}
export function formulaWord(r: FormulaRead): string {
  const R = RULES.formula;
  if (Object.values(r.placebo).some((t) => t != null && Math.abs(t) >= R.voidT)) return "void";
  return r.shared < R.shared ? FEW : r.gain.mean! > 0 && r.gain.t != null && r.gain.t >= R.t && r.formula! > 0 ? YES : NO;
}
