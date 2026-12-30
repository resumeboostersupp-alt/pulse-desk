// strat3: three questions on currencies (2026-12-30-strat3-currency-batch), one setting each. The rules, step by step: research/strat3/batch-rules.md.
// This file turns stored rates, the VIX and futures positions into decisions; the closes bench prices them. Pure.
import { runCloses, type ClosesCall, type ClosesWorld } from "../buytest/closes.ts";
import { statOf } from "../buytest/bench.ts";
import { judge as judged, monthEnds, SPAN, type Read as BondRead, type Verdict } from "../strat2/batch.ts";
import { dayNumber } from "../strat2/line.ts";
import { gainOver, gainsOf, SEVEN, type Chart, type Currency, type Prices, type Rates } from "./line.ts";

export const BATCH_ID = "2026-12-30-strat3-currency-batch";
export const SET = { cost: 0.0005, broker: 0.005, owned: 3, back: 156, stale: 21, high: 0.9, low: 0.1, first: "1999-02", last: "2026-09", second: "2007-01", near: 0.05 } as const;
export const QUESTIONS = ["Q1", "Q2", "Q3"] as const;
export type Question = (typeof QUESTIONS)[number];
/** One week of leveraged funds: the report's date, the first moment it could be read, longs less shorts as a share of open contracts. */
export type Week = { day: string; known: number; net: number };
export type World = { prices: Prices; policy: Rates; vix: Chart; weeks: Record<Currency, readonly Week[]>; yahoo: Record<Currency, Chart> };

/** Weeks the CFTC published late because the government was shut: older than its own time stamps. [first, last, known from] */
export const LATE = [["2013-10-01", "2013-10-29", "2013-11-09"], ["2018-12-24", "2019-03-05", "2019-03-09"]] as const;
export const BULK = Date.parse("2022-09-14T00:00:00Z");
export function knownFrom(day: string, created: string, updated: string): number {
  const t = Math.max(Date.parse(created), Date.parse(updated)); if (t > BULK) return t;
  const late = LATE.find(([a, b]) => day >= a && day <= b);
  return late ? Date.parse(`${late[2]}T00:00:00Z`) : Date.parse(`${day}T00:00:00Z`) + 7 * 86_400_000;
}
export const moment = (d: string) => Date.parse(`${d}T22:00:00Z`);
const mean = (x: readonly number[]) => x.reduce((a, b) => a + b, 0) / x.length;
export type Decision = { a: number; name: string; hold: number };
export type Asked = { decisions: Decision[]; span?: [number, number] };
type End = { a: number; hold: number; month: string };
export function ends(days: readonly string[], from: string = SET.first): End[] { const M = monthEnds(days); return M.slice(0, -1).map((a, i) => ({ a, hold: M[i + 1] - a, month: days[a].slice(0, 7) })).filter((x) => x.month >= from && x.month <= SET.last); }
export function askDollar(w: World): Asked {
  return { decisions: ends(w.prices.days).map(({ a, hold, month }) => ({ a, hold, name: w.policy("USD", month) > mean(SEVEN.map((c) => w.policy(c, month))) + 1e-9 ? "dollar" : "others" })) };
}
/** The three currencies with the highest and the lowest policy rate at a month's end. */
export function sets(w: World, month: string): { owned: Currency[]; owed: Currency[] } {
  const r = SEVEN.slice().sort((x, y) => w.policy(y, month) - w.policy(x, month) || SEVEN.indexOf(x) - SEVEN.indexOf(y));
  return { owned: r.slice(0, SET.owned), owed: r.slice(-SET.owned) };
}
export function calm(vix: Chart, day: string): boolean {
  const by = new Map<string, number[]>(); for (const [d, v] of vix) if (d <= day) { const m = d.slice(0, 7), x = by.get(m); if (x) x.push(v); else by.set(m, [v]); }
  const now = by.get(day.slice(0, 7)); by.delete(day.slice(0, 7)); if (!now) throw new Error(`no VIX in ${day.slice(0, 7)}`);
  return mean(now) < mean([...by.values()].map(mean));
}
export function askCalm(w: World, from: string = SET.first): Asked {
  const E = ends(w.prices.days, from); return { decisions: E.filter((e) => calm(w.vix, w.prices.days[e.a])).map(({ a, hold }) => ({ a, hold, name: "carry" })), span: [E[0].a, E[E.length - 1].a] };
}
/** Where the newest known week stands among the 156 before it, or null when it cannot be said. */
export function place(weeks: readonly Week[], day: string): number | null {
  const now = moment(day), k = weeks.filter((x) => x.known <= now), w = k.at(-1);
  if (!w || k.length <= SET.back || dayNumber(day) - dayNumber(w.day) > SET.stale) return null;
  return k.slice(-SET.back - 1, -1).filter((x) => x.net < w.net).length / SET.back;
}
export function askCrowd(w: World, from: string = SET.first): Asked {
  const decisions: Decision[] = [], could: number[] = [];
  for (const { a, hold } of ends(w.prices.days, from)) {
    const at = SEVEN.map((c) => [c, place(w.weeks[c], w.prices.days[a])] as const); if (at.some((x) => x[1] !== null)) could.push(a);
    for (const [c, p] of at) if (p !== null && (p >= SET.high || p <= SET.low)) decisions.push({ a, hold, name: `${c}${p >= SET.high ? "-" : "+"}` });
  }
  return { decisions, span: [could[0], could[could.length - 1]] };
}
/** Unbroken runs of the same name on neighbouring month ends. */
export function trips(w: World, d: readonly Decision[]): number {
  const at = new Map(monthEnds(w.prices.days).map((e, i) => [e, i])), held = new Set(d.map((x) => `${at.get(x.a)} ${x.name}`));
  return d.filter((x) => !held.has(`${(at.get(x.a) as number) - 1} ${x.name}`)).length;
}

export type Level = Array<[number, number]>;
export type Source = { at: number[]; gain: Record<Currency, number[]>; days: number[] };
/** The Fed's rates: a gain on every published day from February 1999. */
export function fedSource(w: World): Source {
  const g = gainsOf(w.prices, w.policy), n = w.prices.days.map(dayNumber), first = g.EUR.findIndex((x) => x !== null) - 1, at = n.map((_, i) => i).slice(first);
  return { at, days: at.map((i, k) => (k ? n[i] - n[at[k - 1]] : 0)), gain: Object.fromEntries(SEVEN.map((c) => [c, at.map((i, k) => (k ? (g[c][i] as number) : 0))])) as Source["gain"] };
}
/** Yahoo's closes on the published days on which all seven are there and near the Fed's rate. */
export function yahooSource(w: World): Source {
  const D = w.prices.days, y = Object.fromEntries(SEVEN.map((c) => [c, new Map(w.yahoo[c])])) as Record<Currency, Map<string, number>>;
  const at = D.map((_, i) => i).filter((i) => SEVEN.every((c) => { const v = y[c].get(D[i]); return v !== undefined && Math.abs(v / w.prices.price[c][i] - 1) <= SET.near; }));
  return { at, days: at.map((i, k) => (k ? dayNumber(D[i]) - dayNumber(D[at[k - 1]]) : 0)), gain: Object.fromEntries(SEVEN.map((c) => [c, at.map((i, k) => (k ? gainOver(w.policy, c, D[at[k - 1]], D[i], y[c].get(D[at[k - 1]]) as number, y[c].get(D[i]) as number) : 0))])) as Source["gain"] };
}
/** Every line the questions name, broker's part taken off. */
export function linesOf(w: World, s: Source): Record<string, Level> {
  const fee = s.days.map((d) => (SET.broker * d) / 365), of = (f: (k: number) => number, from = 0): Level => { let v = 100; return s.at.slice(from).map((i, j) => { if (j) v *= 1 + f(j + from) - fee[j + from]; return [i, v]; }); };
  const all = (k: number) => mean(SEVEN.map((c) => s.gain[c][k])), out: Record<string, Level> = { others: of(all), dollar: of((k) => -all(k)) };
  for (const c of SEVEN) { out[`${c}+`] = of((k) => s.gain[c][k]); out[`${c}-`] = of((k) => -s.gain[c][k]); }
  const E = monthEnds(w.prices.days), set = E.map((e) => sets(w, w.prices.days[e].slice(0, 7))), weight = (x: ReturnType<typeof sets> | null, c: Currency) => (x ? (x.owned.includes(c) ? 1 : x.owed.includes(c) ? -1 : 0) / SET.owned : 0);
  let j = -1, had: ReturnType<typeof sets> | null = null;
  const start = s.at.findIndex((i) => i >= E[0] + 1);
  out.carry = of((k) => {
    while (j + 1 < E.length && E[j + 1] + 2 <= s.at[k]) j++;
    const x = set[j], cost = x === had ? 0 : (SET.cost / 2) * SEVEN.reduce((t, c) => t + Math.abs(weight(x, c) - weight(had, c)), 0); had = x;
    return mean(x.owned.map((c) => s.gain[c][k])) - mean(x.owed.map((c) => s.gain[c][k])) - cost;
  }, start);
  return out;
}
export type Stage = { world: ClosesWorld; asked: Asked; calls: ClosesCall[]; cost: number };
export function stage(w: World, q: Question, lines: Record<string, Level>, from: string = SET.first): Stage {
  const asked = q === "Q1" ? { decisions: askDollar(w).decisions.filter((d) => w.prices.days[d.a].slice(0, 7) >= from) } : q === "Q2" ? askCalm(w, from) : askCrowd(w, from), d = asked.decisions, cost = (SET.cost * trips(w, d)) / d.length;
  const days = w.prices.days.map(moment), names = Object.fromEntries([...new Set(d.map((x) => x.name))].map((n) => [n, { cost, ended: false, rows: lines[n], doubts: [] }]));
  return { world: { kind: "currency", days, asOf: days.length - 1, cash: null, names }, asked, calls: callsFor(days, d, asked.span), cost };
}
export const callsFor = (days: readonly number[], d: readonly Decision[], span?: readonly number[]): ClosesCall[] => [...d, ...(span ?? []).map((a) => ({ a, name: SPAN, hold: 1 }))].map((x) => ({ id: `${x.a} ${x.name}`, name: x.name, hold: x.hold, seenAt: days[x.a] }));

export const JUDGES = ["own", "cash"] as const;
export type Read = Omit<BondRead, "id"> & { id: Question };
export function readOf(w: World, q: Question, s: Stage): Read {
  const r = runCloses(s.world, s.calls), parts = JUDGES.map((over) => {
    const { before, after } = r.whole[over]; if (!before || !after) throw new Error(`${q}: no figure against ${over}`);
    const rows = r.calls.flatMap((c) => (c.state === "bought" && c[over] !== null ? [{ a: c.a as number, x: (c.after as number) - (c[over] as number) }] : [])).sort((x, y) => x.a - y.a);
    // halves of the decision days: calls of one day stay together, and a day counts once
    const by = [...new Set(rows.map((z) => z.a))], cut = by[Math.floor(by.length / 2)], m = (z: typeof rows) => statOf(z, 1)!.mean;
    return { over, before, after, halves: [m(rows.filter((z) => z.a < cut)), m(rows.filter((z) => z.a >= cut))] as [number, number] };
  });
  const D = w.prices.days, d = s.asked.decisions;
  return { id: q, calls: d.length, counts: r.whole.counts, refused: r.whole.refused, cost: s.cost, from: D[d[0].a], to: D[d[d.length - 1].a], parts, p: Math.max(...parts.map((x) => x.after.p ?? 1)) };
}
export function judge(r: Read, second: Read, adjusted: number): { verdict: Verdict; fails: string[]; top: number; worst: string } {
  const v = judged(r, second, adjusted); return { ...v, fails: v.fails.map((f) => f.replace("on the real funds", "on the second prices")) };
}
