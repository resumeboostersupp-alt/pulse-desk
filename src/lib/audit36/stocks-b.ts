// audit36: the second program of stocks.ts. It is handed the same stored rows and works every figure out by other sums:
// ranks by counting, Newey-West by runs of neighbours, returns as growth factors, groups from flat lists. It shares only
// the entries' numbers (RULES), the exchange's calendar and the two one-sided p tables with the first. The judge keeps
// nothing where the two part (sums.ts same).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { FormulaOutcome } from "../learn/learn5.ts";
import { isSession } from "../nyse-calendar.ts";
import type { BestOutcome } from "../screener-best.ts";
import { oneSidedP } from "../signals/forward.ts";
import { FEATURES, READINGS6, RULES, type ChanceDay, type ChanceRead, type FeatureCell, type FeatureRow, type FormulaRead, type ReadingCell, type ScanRow, type Ten } from "./stocks.ts";
import { nwAgain, rankAgain, type Closes } from "./sums.ts";

const DAY = 86_400_000;
const shift = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const steps = new Map<string, string>();
const step = (day: string, n: number): string => {
  const k = `${day} ${n}`, had = steps.get(k);
  if (had) return had;
  let d = day;
  for (let left = Math.abs(n); left > 0; ) { d = shift(d, Math.sign(n)); if (isSession(d)) left--; }
  steps.set(k, d);
  return d;
};
const avg = (xs: readonly number[]) => { let s = 0; for (const x of xs) s += x; return xs.length ? s / xs.length : null; };
const cutUp = (xs: readonly number[]): [number | null, number | null] => { const k = xs.length >> 1; return [avg(xs.filter((_, i) => i < k)), avg(xs.filter((_, i) => i >= k))]; };
const px = (c: Closes, s: string, d: string) => { const i = c.at.get(d), v = c.of.get(s); return i == null || !v || !(v[i]! > 0) ? NaN : v[i]!; };
/** Growth of a stock less the market's, NaN when a close is missing. */
const beyond = (c: Closes, s: string, a: string, b: string) => px(c, s, b) / px(c, s, a) - px(c, "SPY", b) / px(c, "SPY", a);
const stepHolm = (ps: readonly number[]) => { const o = ps.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p), out: number[] = []; let top = 0; o.forEach(({ p, i }, k) => { top = Math.max(top, p * (ps.length - k)); out[i] = Math.min(1, top); }); return out; };
const stepBh = (ps: readonly number[]) => { const o = ps.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p), out: number[] = []; let low = 1; o.forEach(({ p, i }, k) => { low = Math.min(low, (p * ps.length) / (ps.length - k)); out[i] = low; }); return out; };

export function featureAgain(rows: readonly FeatureRow[], closes: Closes): FeatureCell[] {
  const R = RULES.media6, last = new Map<string, FeatureRow & { base: string; end: string }>();
  for (const r of [...rows].sort((a, b) => Date.parse(a.asOf) - Date.parse(b.asOf))) {
    const d = r.asOf.slice(0, 10), base = isSession(d) && Number(r.asOf.slice(11, 13)) >= 21 ? d : step(d, -1);
    if (Date.parse(r.known) - Date.parse(`${step(base, 1)}T13:30:00Z`) > 0) continue;
    last.set(`${r.s} ${base}`, { ...r, base, end: step(base, R.horizon) });
  }
  const all = [...last.values()], sessions = [...new Set(all.map((r) => r.base))].sort(), early = sessions.filter((d) => step(d, 1) <= R.kill.by).length;
  const raw = FEATURES.map((id, i) => {
    const by = new Map<string, Array<{ s: string; v: number; y: number }>>();
    for (const r of all) { const v = r.v[i], y = beyond(closes, r.s, r.base, r.end); if (v != null && Number.isFinite(v) && Number.isFinite(y)) by.set(r.base, [...(by.get(r.base) ?? []), { s: r.s, v, y }]); }
    const kept = sessions.flatMap((d) => { const xs = by.get(d) ?? []; const ic = xs.length >= R.minNames ? rankAgain(xs.map((x) => x.v), xs.map((x) => x.y)) : null; return ic == null ? [] : [{ ic, xs }]; });
    const nets = kept.map(({ xs }) => {
      const k = Math.trunc(xs.length / 5), down = [...xs].sort((a, b) => (a.v !== b.v ? b.v - a.v : a.s > b.s ? -1 : 1));
      return down.reduce((s, x, p) => s + (p < k ? x.y : p >= xs.length - k ? -x.y : 0), 0) / k - R.cost;
    });
    const ics = kept.map((x) => x.ic), sizes = kept.map((x) => x.xs.length).sort((a, b) => a - b), n = sizes.length;
    return { id: id as string, sessions: n, names: sizes.reduce((a, b) => a + b, 0), medianNames: n ? (n % 2 ? sizes[(n - 1) / 2]! : (sizes[n / 2]! + sizes[n / 2 - 1]!) / 2) : null, minNames: sizes[0] ?? null, meanIc: avg(ics), t: nwAgain(ics, R.lag), halves: cutUp(ics), spread: avg(nets) };
  });
  const adj = stepBh(raw.map((c) => (c.sessions >= R.minSessions && c.t != null ? oneSidedP(c.t) : 1)));
  return raw.map((c, i) => {
    const few = early < R.kill.sessions || c.sessions < R.minSessions, good = (c.t ?? -9) >= R.t && (c.halves[0] ?? -1) > 0 && (c.halves[1] ?? -1) > 0 && (c.spread ?? -1) > 0 && adj[i]! <= R.q;
    return { ...c, adjustedP: adj[i]!, verdict: few ? "too few to tell" : good ? "passes" : "does not pass" };
  });
}

/** The chips again, from a plain list of one stock's stored closes. */
function chipsAgain(list: ReadonlyArray<readonly [string, number]>, spy: ReadonlyArray<readonly [string, number]>, day: string): [boolean, boolean] {
  const R = RULES.indicator, from = shift(day, -R.yearDays), then = shift(day, -R.strengthDays), upTo = list.filter(([d]) => d <= day), now = upTo.at(-1);
  const year = upTo.filter(([d]) => d >= from).map(([, c]) => c), whole = upTo.length > year.length;
  const upto = (l: ReadonlyArray<readonly [string, number]>, to: string) => { for (let i = l.length - 1; i >= 0; i--) if (l[i]![0] <= to) return l[i]![1]; return NaN; }, grown = (l: ReadonlyArray<readonly [string, number]>) => upto(l, day) / upto(l, then);
  return [whole && now != null && now[0] === day && year.every((c) => now[1] / c - 1 >= -R.nearHigh), grown(list) - grown(spy) > R.ahead];
}
export function readingAgain(rows: readonly ScanRow[], closes: Closes, horizon: number = RULES.indicator.horizon): { labelled: number; unlabelled: number; sessionsNotOver: number; cells: ReadingCell[] } {
  const R = RULES.indicator, list = (s: string) => [...(closes.of.get(s) ?? [])].flatMap((c, i) => (c > 0 ? [[closes.days[i]!, c] as const] : [])), spy = list("SPY");
  const days = [...new Set(rows.map((r) => r.day))].sort(), over = new Set(days.filter((d) => Number.isFinite(beyond(closes, "SPY", d, step(d, horizon)))));
  type Sum = { n: number; s: number; won: number };
  const sum = (): Sum => ({ n: 0, s: 0, won: 0 }), add = (x: Sum, r: number) => { x.n++; x.s += r; if (r > 0) x.won++; };
  const all = new Map<string, Sum>(), mine = new Map<string, Sum>();
  let unlabelled = 0;
  const ofStock = new Map<string, ScanRow[]>();
  for (const r of rows) if (over.has(r.day)) { const v = ofStock.get(r.s); if (v) v.push(r); else ofStock.set(r.s, [r]); }
  for (const [s, rs] of ofStock) {
    const own = list(s);
    for (const r of rs) {
      const x = beyond(closes, s, r.day, step(r.day, horizon)) - (r.close < 5 ? 0.01 : 0.005);
      if (!Number.isFinite(x)) { unlabelled++; continue; }
      if (!all.has(r.day)) all.set(r.day, sum());
      add(all.get(r.day)!, x);
      [...r.f, ...chipsAgain(own, spy, r.day)].forEach((on, i) => { if (!on) return; const k = `${i} ${r.day}`; if (!mine.has(k)) mine.set(k, sum()); add(mine.get(k)!, x); });
    }
  }
  const raw = READINGS6.map((id, i) => {
    const on = days.filter((d) => mine.has(`${i} ${d}`)).map((d) => ({ m: mine.get(`${i} ${d}`)!, a: all.get(d)! })), gains = on.map(({ m, a }) => m.s / m.n - a.s / a.n), flagged = on.reduce((a, x) => a + x.m.n, 0);
    return { id: id as string, sessions: on.length, flagged, gain: avg(gains), t: nwAgain(gains, horizon - 1), halves: cutUp(gains), beat: flagged ? on.reduce((a, x) => a + x.m.won, 0) / flagged : null, allBeat: avg(on.map((x) => x.a.won / x.a.n)) };
  });
  const ready = raw.map((c) => c.sessions >= R.minSessions && c.flagged >= R.minFlagged), adj = stepHolm(raw.map((c, i) => (ready[i] && c.t != null ? oneSidedP(c.t) : 1)));
  return { labelled: [...all.values()].reduce((a, x) => a + x.n, 0), unlabelled, sessionsNotOver: days.length - over.size, cells: raw.map((c, i) => ({ ...c, adjustedP: adj[i]!, verdict: !ready[i] ? "too few to tell" : (c.t ?? -9) >= R.t && adj[i]! <= R.alpha ? "passes" : "does not pass" })) };
}

/** From the moments of each session: with n names, s their chances summed, q squared, y the ones that beat SPY and h the chances of those. */
export function chanceAgain(days: readonly ChanceDay[], closes: Closes): ChanceRead {
  const R = RULES.chance;
  const at = [...days].sort((a, b) => Date.parse(a.day) - Date.parse(b.day)).flatMap(({ day, rows }) => {
    const end = step(day, R.horizon), spy = px(closes, "SPY", end) / px(closes, "SPY", day), m = { day, end, n: 0, s: 0, q: 0, y: 0, h: 0, left: 0 };
    if (!Number.isFinite(spy)) return [];
    for (const [name, p, , , close] of rows) {
      const from = px(closes, name, day), g = px(closes, name, end) / (Number.isFinite(from) ? from : close);
      if (!Number.isFinite(g)) { m.left++; continue; }
      const y = g - spy - (close < 5 ? 0.01 : 0.005) > 0 ? 1 : 0;
      m.n++; m.s += p; m.q += p * p; m.y += y; m.h += p * y;
    }
    return [m];
  });
  const some = at.filter((m) => m.n > 0), model = (m: (typeof at)[number]) => (m.q - 2 * m.h + m.y) / m.n, flat = (m: (typeof at)[number], c: number) => c * c + (m.y * (1 - 2 * c)) / m.n;
  const half = (m: (typeof at)[number], c: number) => (m.q / 4 + (m.s * c) / 2 + (m.n * c * c) / 4 - m.h - c * m.y + m.y) / m.n;
  const share = (ms: typeof at) => ms.reduce((a, m) => a + m.y, 0) / ms.reduce((a, m) => a + m.n, 0);
  const scored = some.slice(R.firstScored - 1).map((m, i) => { const c = share(some.slice(0, i + R.firstScored - 1)); return { n: m.n, a: model(m), b: flat(m, c), x: half(m, c) }; });
  const then = some.flatMap((m, i) => { const k = some.slice(0, i).filter((o) => Date.parse(o.end) <= Date.parse(m.day)); return k.length < R.firstScored ? [] : [flat(m, share(k)) - model(m)]; });
  const g = scored.map((r) => r.b - r.a), x = scored.map((r) => r.x - r.a), of = (v: number[]) => ({ mean: avg(v), t: nwAgain(v, R.lag) });
  return { closed: some.length, scored: scored.length, names: scored.reduce((a, r) => a + r.n, 0), unlabelled: at.reduce((a, m) => a + m.left, 0), brier: { model: avg(scored.map((r) => r.a)), base: avg(scored.map((r) => r.b)), mix: avg(scored.map((r) => r.x)) }, gain: of(g), halves: cutUp(g), mixGain: of(x), knownThen: { scored: then.length, ...of(then) } };
}

export function formulaAgain(formula: readonly Ten<FormulaOutcome>[], best: readonly Ten<BestOutcome>[], formula60: readonly Ten<FormulaOutcome>[]): FormulaRead {
  type O = { top: { n: number; mean: number | null }; placebo: { n: number; mean: number | null }; unlabelled: number; names: ReadonlyArray<readonly [string, number]> };
  const line = (xs: ReadonlyArray<Ten<O>>) => Object.fromEntries(xs.map((x) => [x.slot, x.out])), a = line(formula), b = line(best), ok = (o?: O) => o != null && o.top.n > 0 && o.top.mean != null;
  const slots = Object.keys(a).sort().filter((s) => ok(a[s]) && ok(b[s])), f = slots.map((s) => a[s]!.top.mean!), g = slots.map((s) => b[s]!.top.mean!), d = f.map((x, i) => x - g[i]!);
  const placebo = (o: Record<string, O>, lag: number) => nwAgain(Object.keys(o).sort().flatMap((s) => (o[s]!.placebo.n > 0 && o[s]!.placebo.mean != null ? [o[s]!.placebo.mean!] : [])), lag);
  const left = (o: Record<string, O>) => { let [u, n] = [0, 0]; for (const s of slots) { u += o[s]!.unlabelled; n += o[s]!.top.n; } return u + n ? u / (u + n) : null; };
  const shared = slots.map((s) => a[s]!.names.reduce((k, [x]) => k + (b[s]!.names.some(([y]) => y === x) ? 1 : 0), 0));
  return { shared: slots.length, gain: { mean: avg(d), t: nwAgain(d, RULES.formula.lag) }, halves: cutUp(d), formula: avg(f), best: avg(g), ahead: d.length ? 1 - d.filter((x) => !(x > 0)).length / d.length : null, bothLists: avg(shared), unlabelled: { formula: left(a), best: left(b) }, placebo: { formula20: placebo(a, 19), formula60: placebo(line(formula60), 59), best20: placebo(b, 19) } };
}
