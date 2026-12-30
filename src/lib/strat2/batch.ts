// strat2: four questions on Treasury bonds (2026-12-30-strat2-bond-batch), one setting each. The rules, step by step:
// research/strat2/batch-rules.md. This file turns yields into decisions; the closes bench prices them. Pure.
import { runCloses, type ClosesCall, type ClosesWorld } from "../buytest/closes.ts";
import { statOf, type Stat } from "../buytest/bench.ts";
import { dayNumber, leftYield, worth, type Length, type Lines, type YieldDay } from "./line.ts";

export const BATCH_ID = "2026-12-30-strat2-bond-batch";
export const SET = { cost: 0.001, before: 120, back: 252, extra: 0.005, month: 365.25 / 12, lastDecision: "2026-10", end: { first: "1962-02", last: "2002-06", hold: 4 }, worthHaving: 0.01 / 12 } as const;
export const QUESTIONS = ["Q1", "Q2", "Q3", "Q4"] as const;
export type Question = (typeof QUESTIONS)[number];
export const PICKS = ["2", "5", "10", "long"] as const;
export type Pick = (typeof PICKS)[number];
export type Bonds = { rows: readonly YieldDay[]; lines: Lines; cash: readonly number[]; bills: ReadonlyArray<readonly [string, number]> };
export type Level = ReadonlyArray<readonly [number, number]>;
export type Decision = { a: number; name: string; hold: number };
/** span: the first and last day on which the rule could decide, where it stayed out at one of them. */
export type Asked = { decisions: Decision[]; trips: number; amounts?: number[]; span?: [number, number] };
/** Which opponents judge a question. */
export const JUDGES: Record<Question, ReadonlyArray<"own" | "cash" | "group">> = { Q1: ["own", "cash"], Q2: ["group", "own"], Q3: ["cash"], Q4: ["own", "cash"] };

export function levelOf(gain: ReadonlyArray<number | null>): Level {
  const out: Array<[number, number]> = []; let v = 100, on = false;
  gain.forEach((g, i) => {
    if (g === null) { if (on && i) throw new Error("a line that breaks has no single level"); if (gain[i + 1] != null) { on = true; out.push([i, v]); } return; }
    v *= 1 + g; out.push([i, v]);
  });
  return out;
}
/** The last published day of each month that has a later month after it, or is over. */
export function monthEnds(days: readonly string[]): number[] { return days.flatMap((d, i) => (i + 1 < days.length && days[i + 1].slice(0, 7) !== d.slice(0, 7) ? [i] : [])); }
const mean = (x: readonly number[]) => x.reduce((a, b) => a + b, 0) / x.length;
const spread = (x: readonly number[]) => { const m = mean(x); return Math.sqrt(x.reduce((s, z) => s + (z - m) ** 2, 0) / (x.length - 1)); };
/** Unbroken runs of the same name on neighbouring month ends. */
export const runs = (ends: readonly number[], d: readonly Decision[]) => { const at = new Map(ends.map((e, i) => [e, i])); return d.filter((x, i) => !i || d[i - 1].name !== x.name || (at.get(x.a) as number) !== (at.get(d[i - 1].a) as number) + 1).length; };
const months = (b: Bonds) => { const M = monthEnds(b.lines.days); return M.slice(0, -1).map((a, i) => ({ a, hold: M[i + 1] - a, month: b.lines.days[a].slice(0, 7) })).filter((x) => x.month <= SET.lastDecision); };

export function slopes(b: Bonds): number[] {
  let k = -1; const M = months(b), out: number[] = [];
  for (const { a } of M) { while (k + 1 < b.bills.length && b.bills[k + 1][0] <= b.lines.days[a]) k++; const r = b.bills[k][1] / 100; out.push((b.rows[a].y[10] as number) - (36500 * r) / (360 - 91 * r)); }
  return out;
}
export function askSteep(b: Bonds): Asked {
  const M = months(b), s = slopes(b), decisions = M.flatMap(({ a, hold }, i) => (i >= SET.before && s[i] > mean(s.slice(0, i)) ? [{ a, hold, name: "10" }] : []));
  return { decisions, trips: runs(M.map((m) => m.a), decisions), span: [M[SET.before].a, M[M.length - 1].a] };
}
/** What each length gains in a month if the curve stays as it is. */
export function ifStill(q: YieldDay): Record<Pick, number> | null {
  const of = (n: Length) => { const y = q.y[n], z = leftYield(q, n, SET.month); return y === undefined || z === null ? null : worth(n, y / 100, z / 100, SET.month) - 1; };
  const x = { "2": of(2), "5": of(5), "10": of(10), long: of(20) ?? of(30) };
  return Object.values(x).some((v) => v === null) ? null : (x as Record<Pick, number>);
}
export function askRoll(b: Bonds, from = "1962-01"): Asked {
  const M = months(b), decisions = M.flatMap(({ a, hold, month }) => { const x = month < from ? null : ifStill(b.rows[a]); return x ? [{ a, hold, name: PICKS.reduce((p, n) => (x[n] > x[p] + 1e-9 ? n : p)) as string }] : []; });
  return { decisions, trips: runs(M.map((m) => m.a), decisions) };
}
/** The amount of the short bond, and the made-up line that holds it. g2, g10: daily gains by day, null where there is none. */
export function askShort(b: Bonds, g2: ReadonlyArray<number | null>, g10: ReadonlyArray<number | null>, extra: number = SET.extra): Asked & { level: Level } {
  const c = b.cash.map((v, i) => (i ? v / b.cash[i - 1] - 1 : 0)), decisions: Decision[] = [], amounts: number[] = [], level: Array<[number, number]> = [];
  let v = 100, trips = 0;
  for (const { a, hold } of months(b)) {
    const past: Array<[number, number]> = [];
    for (let i = a; i > 0 && past.length < SET.back; i--) { const x = g2[i], y = g10[i]; if (x !== null && y !== null) past.push([x - c[i], y - c[i]]); }
    if (past.length < SET.back) continue;
    const k = spread(past.map((z) => z[1])) / spread(past.map((z) => z[0]));
    trips += amounts.length ? Math.abs(k - amounts[amounts.length - 1]) / 2 : 1;
    if (!level.length) level.push([a + 1, v]);
    for (let i = a + 2; i <= a + hold + 1 && i < c.length; i++) {
      const g = g2[i]; if (g === null) continue;
      v *= 1 + c[i] + k * (g - c[i]) - ((k - 1) * extra * (dayNumber(b.lines.days[i]) - dayNumber(b.lines.days[i - 1]))) / 365;
      level.push([i, v]);
    }
    decisions.push({ a, hold, name: "short" }); amounts.push(k);
  }
  return { decisions, trips, amounts, level };
}
export function askMonthEnd(b: Bonds, first: string = SET.end.first): Asked {
  const d = b.lines.days, decisions = monthEnds(d).filter((T) => d[T].slice(0, 7) >= first && d[T].slice(0, 7) <= SET.end.last).map((T) => ({ a: T - SET.end.hold - 1, hold: SET.end.hold, name: "long" }));
  return { decisions, trips: decisions.length };
}

/** A name no world holds: a call on it is refused, and only tells the bench which days the rule was asked about. */
export const SPAN = "span";
/** 23:00 UTC of each published day. */
export const moments = (days: readonly string[]) => days.map((d) => Date.parse(`${d}T23:00:00Z`));
export function worldOf(days: readonly string[], cash: ReadonlyArray<number | null>, names: Record<string, Level>, cost: number): ClosesWorld {
  return { kind: "currency", days: moments(days), asOf: days.length - 1, cash, names: Object.fromEntries(Object.entries(names).map(([s, rows]) => [s, { cost, ended: false, rows, doubts: [] }])) };
}
export const callsOf = (w: ClosesWorld, d: readonly Decision[], span?: readonly number[]): ClosesCall[] => [...d, ...(span ?? []).map((a) => ({ a, name: SPAN, hold: 1 }))].map((x) => ({ id: `${x.a} ${x.name}`, name: x.name, hold: x.hold, seenAt: w.days[x.a] }));

export type Stage = { world: ClosesWorld; asked: Asked; calls: ClosesCall[] };
/** Everything the bench needs for a question. `real` puts a fund's line in the place of a worked-out one. */
export function stage(b: Bonds, q: Question, real?: Record<string, Level>): Stage {
  const line = (n: Pick) => real?.[n] ?? levelOf(b.lines.gain[n === "long" ? "long" : (Number(n) as Length)]), days = b.lines.days;
  const by = (l: Level) => { const out: Array<number | null> = days.map(() => null); l.forEach(([i, v], k) => { if (k && l[k - 1][0] === i - 1) out[i] = v / l[k - 1][1] - 1; }); return out; };
  const inside = (a: Asked, names: Record<string, Level>, from: string): Asked => { const first = Math.max(...Object.values(names).map((l) => l[0][0])), d = a.decisions.filter((x) => days[x.a].slice(0, 7) >= from && x.a >= first); const could = monthEnds(days).filter((m) => days[m].slice(0, 7) >= from && m >= first)[0]; return { decisions: d, trips: runs(monthEnds(days), d), ...(a.span ? { span: [could, a.span[1]] as [number, number] } : {}) }; };
  let asked: Asked, names: Record<string, Level>, cash: ReadonlyArray<number | null> = b.cash;
  if (q === "Q1") { names = { "10": line("10") }; asked = real ? inside(askSteep(b), names, "2002-08") : askSteep(b); }
  else if (q === "Q2") { names = Object.fromEntries(PICKS.map((n) => [n, line(n)])); asked = real ? inside(askRoll(b), names, "2007-01") : askRoll(b); }
  else if (q === "Q4") { names = { long: line("long") }; asked = askMonthEnd(b, real ? "1986-06" : undefined); }
  else {
    const ten = line("10"), s = askShort(b, by(line("2")), by(ten)); names = { short: s.level }; asked = s;
    const at = new Map(ten); cash = days.map((_, i) => at.get(i) ?? null);
  }
  const world = worldOf(days, cash, names, (SET.cost * asked.trips) / asked.decisions.length);
  return { world, asked, calls: callsOf(world, asked.decisions, asked.span) };
}

export type Part = { over: string; before: Stat; after: Stat; halves: [number, number] };
export type Read = { id: Question; calls: number; counts: Record<string, number>; refused: Record<string, number>; cost: number; from: string; to: string; parts: Part[]; p: number };
/** The bench's answer against the opponents that judge the question. */
export function readOf(b: Bonds, q: Question, s: Stage): Read {
  const r = runCloses(s.world, s.calls), parts = JUDGES[q].map((over): Part => {
    const { before, after } = r.whole[over]; if (!before || !after) throw new Error(`${q}: no figure against ${over}`);
    const rows = r.calls.flatMap((c) => (c.state === "bought" && c[over] !== null ? [{ a: c.a as number, x: (c.after as number) - (c[over] as number) }] : [])).sort((x, y) => x.a - y.a), cut = Math.floor(rows.length / 2), m = (z: typeof rows) => statOf(z, 1)!.mean;
    return { over, before, after, halves: [m(rows.slice(0, cut)), m(rows.slice(cut))] };
  });
  return { id: q, calls: s.asked.decisions.length, counts: r.whole.counts, refused: r.whole.refused, cost: s.world.names[s.calls[0].name].cost, from: b.lines.days[s.asked.decisions[0].a], to: b.lines.days[s.asked.decisions.at(-1)!.a], parts, p: Math.max(...parts.map((x) => x.after.p ?? 1)) };
}
export type Verdict = "passed" | "cannot tell" | "did not pass";
export function judge(r: Read, real: Read, adjusted: number): { verdict: Verdict; fails: string[]; top: number; worst: string } {
  const fails: string[] = [], worst = r.parts.reduce((x, y) => ((y.after.t ?? -9) < (x.after.t ?? -9) ? y : x));
  if (r.parts.some((x) => !((x.after.t ?? 0) >= 2))) fails.push("not twice its error against every opponent");
  if (r.parts.some((x) => x.halves.some((h) => !(h > 0)))) fails.push("not ahead in both halves");
  if (real.parts.some((x) => !(x.after.mean > 0))) fails.push("not ahead on the real funds");
  if (!(adjusted <= 0.05)) fails.push("its p does not survive the correction");
  const top = worst.after.mean + 1.645 * (worst.after.error ?? Infinity);
  return { verdict: !fails.length ? "passed" : top >= SET.worthHaving ? "cannot tell" : "did not pass", fails, top, worst: worst.over };
}
