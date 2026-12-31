// audit34, the second program for the same two readings, written apart from combination.ts from the words of the entries. It
// shares with the first only the marks themselves (the entry names that code) and the exchange's category names. It counts
// its own units, base rates, fees, errors, tail and correction. `rules` is there so a test can plant a mistake.
import type { Inputs } from "./combination.ts";
import { familyOf } from "../outside1/ladder.ts";

export type Rules = { /** the split day belongs to the earlier half */ splitDayEarlier: boolean; /** hours added to the base rate's cut-off */ baseCutHours: number; /** which half sets the weight */ weightFrom: "earlier" | "later"; /** take trades at the middle, without the spread */ atMiddle: boolean; /** upper bound of the first age group, hours */ firstAge: number; /** correct over this entry's own p values only */ ownOnly: boolean };
export const RIGHT: Rules = { splitDayEarlier: true, baseCutHours: 0, weightFrom: "earlier", atMiddle: false, firstAge: 6, ownOnly: false };
export type BOut = { events: number; both: [number, number]; splitDay: string; w: number | null; best: string | null; cells: Record<"C1" | "C2" | "C3", { n: number; mean: number | null; se: number | null; first: number | null; second: number | null; p: number | null; adjusted: number; verdict: string }>; match: { p: number | null; adjusted: number }; ages: number[]; ageMeans: Array<number | null>; ageErrors: Array<number | null> };

/** The normal upper tail by Simpson's rule on the density, far enough out for any z met here. */
function tail(z: number): number {
  if (z < 0) return 1 - tail(-z);
  if (z > 38) return 0;
  const n = 4000, h = 12 / n, f = (x: number) => Math.exp((-x * x) / 2);
  let s = f(z) + f(z + 12);
  for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(z + i * h);
  return (s * h) / 3 / Math.sqrt(2 * Math.PI);
}
/** A 100-contract order: Kalshi rounds the order's fee up to the next cent, Polymarket to five decimals of a dollar. */
function fee(venue: string, p: number, rate: number | null): number {
  if (!(p > 0 && p < 1)) return 0;
  if (venue === "kalshi") return Math.ceil(0.07 * 100 * p * (1 - p) * 100 - 1e-7) / 100 / 100;
  const at = (r: number) => Math.round(100 * r * p * (1 - p) * 100000 + 1e-6) / 100000 / 100;
  return rate != null && rate > 0.05 && rate < 1 ? at(rate) : at(0.05);
}
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);
const err2 = (p: number, y: number) => p * p - 2 * p * y + y;
const middle = (days: string[]) => { const d = days.slice().sort(); return d.length ? d[Math.ceil(d.length / 2) - 1]! : ""; };

export function scoreB(x: Inputs, others: readonly number[], rules: Rules = RIGHT): BOut {
  // 1. One mark an event: the first day it has one that qualifies, the dearest outcome of that day.
  const picked = new Map<string, { day: string; price: number; i: number }>();
  x.marks.forEach((m, i) => {
    const r = x.results.get(m.venue + "|" + m.outcomeId);
    if (m.version !== 1 || m.day > x.marksBy || !r || r.yes === null || r.at.slice(0, 10) > x.settledBy) return;
    if (m.n < 1 || m.weight < 0.4 || m.price === null || m.chance === null || m.price <= 0.02 || m.price >= 0.98) return;
    const k = m.venue + "|" + m.eventId, had = picked.get(k);
    if (!had || m.day < had.day || (m.day === had.day && m.price > had.price)) picked.set(k, { day: m.day, price: m.price, i });
  });
  const ages: Array<[string, number[]]> = [["a", []], ["b", []], ["c", []], ["d", []]];
  const tenth = (p: number) => (p < 0.02 - 1e-9 || p > 0.98 + 1e-9 ? -1 : Math.min(9, Math.floor(p * 10 + 1e-9)));
  const series = (venue: string, id: string) => (venue === "kalshi" && id.indexOf("-") > 0 ? id.split("-")[0]!.toUpperCase() : null);
  const past = x.settled.map((s) => ({ venue: s.venue, closed: Date.parse(s.closesAt), series: series(s.venue, s.id), family: familyOf(s.category), question: s.question, sides: [[tenth(s.price), s.yes], [tenth(1 - s.price), !s.yes]] as Array<[number, boolean]> }));
  const us = [...picked].map(([event, { i }]) => {
    const m = x.marks[i]!, y = x.results.get(m.venue + "|" + m.outcomeId)!.yes ? 1 : 0, price = m.price!;
    // 2. The base rate: sides of bets closed before that day began, same ten cents, same series or else same family.
    const cut = Date.parse(m.day + "T00:00:00Z") + rules.baseCutHours * 3600_000;
    const cat = x.categories.get(m.venue + "|" + m.outcomeId), mySeries = series(m.venue, m.outcomeId), t = tenth(price);
    const share = (same: (s: (typeof past)[number]) => boolean) => {
      let n = 0, won = 0;
      const asked = new Set<string>();
      for (const s of past) {
        if (s.venue !== m.venue || !(s.closed < cut) || !same(s)) continue;
        for (const [band, w] of s.sides) if (band === t && t >= 0) { n++; won += w ? 1 : 0; asked.add(s.question); }
      }
      return n >= 30 && asked.size >= 10 ? won / n : null;
    };
    let base = mySeries ? share((s) => s.series === mySeries) : null;
    if (base === null && cat) { const mine = familyOf(cat); base = share((s) => s.family === mine); }
    // 3. The newest source's age when its row was written.
    const from = [...x.refs.map((r) => ({ v: r.venue, id: r.id, d: r.day, s: r.family, at: r.at, of: r.sourceAsOf })), ...x.crowds.map((r) => ({ v: r.venue, id: r.id, d: r.day, s: r.source, at: r.at, of: r.sourceAsOf }))]
      .filter((r) => r.v === m.venue && r.id === m.outcomeId && r.d === m.day && m.sources.some((s) => s.source === r.s) && !Number.isNaN(Date.parse(r.of)))
      .map((r) => ({ of: Date.parse(r.of), h: Math.max(0, (Date.parse(r.at) - Date.parse(r.of)) / 3600_000) })).sort((p, q) => q.of - p.of || q.h - p.h)[0];
    ages[!from ? 3 : from.h <= rules.firstAge ? 0 : from.h <= 72 ? 1 : 2]![1].push(err2(price, y) - err2(m.chance!, y));
    return { event, day: m.day, m, y, price, a: m.chance!, c: base };
  });
  // 4. Halves by the middle day of every event; the weight from the earlier one.
  const splitDay = middle(us.map((u) => u.day));
  const inEarly = (d: string) => (rules.splitDayEarlier ? d <= splitDay : d < splitDay);
  const have = us.flatMap((u) => (u.c === null ? [] : [{ ...u, c: u.c }]));
  const early = have.filter((u) => inEarly(u.day)), late = have.filter((u) => !inEarly(u.day));
  const src = rules.weightFrom === "earlier" ? early : late;
  const ea = avg(src.map((u) => err2(u.a, u.y))), ec = avg(src.map((u) => err2(u.c, u.y)));
  // (1/Ba)/(1/Ba + 1/Bc) is Bc/(Ba + Bc).
  const w = ea === null || ec === null ? null : ea + ec === 0 ? 0.5 : ec / (ea + ec);
  const viewBest = ea !== null && ec !== null && ea <= ec;
  const scored = w === null ? [] : late.map((u) => ({ ...u, f: w * u.a + (1 - w) * u.c }));
  // 5. The trade.
  const trades = scored.flatMap((u) => {
    const ask = rules.atMiddle ? u.price : u.m.ask!, against = 1 - (rules.atMiddle ? u.price : u.m.bid!);
    const fy = fee(u.m.venue, ask, u.m.feeRate), fn = fee(u.m.venue, against, u.m.feeRate);
    if (u.f - ask > fy) return [{ day: u.day, v: u.y - ask - fy }];
    if (1 - against - u.f > fn) return [{ day: u.day, v: 1 - u.y - against - fn }];
    return [];
  });
  const look = (xs: Array<{ day: string; v: number }>) => {
    const m = avg(xs.map((r) => r.v)), n = xs.length, d = middle(xs.map((r) => r.day));
    // Every event is one row, so the clustered error is the plain one.
    const se = m === null || n < 2 ? null : Math.sqrt(sum(xs.map((r) => (r.v - m) ** 2)) / (n - 1) / n);
    return { n, mean: m, se, first: avg(xs.filter((r) => r.day <= d).map((r) => r.v)), second: avg(xs.filter((r) => r.day > d).map((r) => r.v)), p: m !== null && se ? tail(m / se) : null };
  };
  const one = look(scored.map((u) => ({ day: u.day, v: err2(u.price, u.y) - err2(u.f, u.y) })));
  const two = look(scored.map((u) => ({ day: u.day, v: err2(viewBest ? u.a : u.c, u.y) - err2(u.f, u.y) })));
  const three = look(trades);
  const pm = one.mean !== null && one.se ? tail((one.mean + 0.001) / one.se) : null;
  // 6. Benjamini-Hochberg: the smallest p * m / rank over every p at or above this one.
  const all = [...(rules.ownOnly ? [] : others), pm ?? 1, one.p ?? 1, two.p ?? 1, three.p ?? 1];
  const adjusted = (p: number) => Math.min(1, ...[...new Set(all)].filter((q) => q >= p).map((q) => (q * all.length) / all.filter((r) => r <= q).length));
  const [am, a1, a2, a3] = [adjusted(pm ?? 1), adjusted(one.p ?? 1), adjusted(two.p ?? 1), adjusted(three.p ?? 1)];
  const later = (c: typeof one) => c.second ?? -1;
  return {
    events: us.length, both: [early.length, late.length], splitDay, w, best: w === null ? null : viewBest ? "outside view" : "base rate",
    cells: {
      C1: { ...one, adjusted: a1, verdict: one.n < 300 ? "too few to tell" : a1 <= 0.05 && later(one) > 0 ? "beats the market" : am <= 0.05 && later(one) > -0.001 ? "matches the market" : "does not match the market" },
      C2: { ...two, adjusted: a2, verdict: two.n < 300 ? "too few to tell" : a2 <= 0.05 && later(two) > 0 ? "beats the best rung" : "does not beat the best rung" },
      C3: { ...three, adjusted: a3, verdict: three.n < 150 ? "too few to tell" : a3 <= 0.05 && (three.first ?? -1) > 0 && later(three) > 0 ? "edge found" : "no edge" },
    },
    match: { p: pm, adjusted: am },
    ages: ages.map(([, v]) => v.length), ageMeans: ages.map(([, v]) => avg(v)),
    ageErrors: ages.map(([, v]) => { const m = avg(v); return m === null || v.length < 2 ? null : Math.sqrt(sum(v.map((d) => (d - m) ** 2)) / (v.length - 1) / v.length); }),
  };
}
