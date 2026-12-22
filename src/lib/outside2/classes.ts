// outside2 (owner 2026-12-22: "Can we come up with a better way to come up with logical and accurate outside views and
// display them", then "Do two more outside view rounds"). Pure: no database.
//
// The registered history test 2026-12-22-outside2-class-history (research/register.json), written before any outcome of
// it was read. outside1 scored one base rate (LADDER_VERSION 1: ten-cent band, Kalshi series else exchange and family)
// against the market and it lost everywhere with enough bets. This file asks, on the same stored rows, whether
//   Q1  a FINER class (the same class split by days to close and/or by how many outcomes the field lists, shrunk toward
//       the coarse class by a fixed rule), the class rule chosen on the EARLIER half only, beats the coarse class on the
//       later half;
//   Q2  that chosen class matches or beats the market (by family);
//   Q3  the market's own longer-run behaviour is the better anchor: the price corrected by how prices like it settled
//       (the class's own favourite-longshot lean, shrunk toward no correction), which counts only if it BEATS the market;
//   Q4  a base rate for sides priced under 2 or over 98 cents (today "all but decided": no figure) beats the market;
//   Q5  a pooled class (both exchanges, or every family) where the coarse class has too few settled sides;
//   Q6  a week-old table loses to a fresh one (an outside view's age).
// Every rule below is the registered one; none is tuned on the scoring rows.
import { FAMILIES, LADDER_RULE, bandOf, bhAdjust, clustered, familyOf, scoreCells, seriesOf, upperTail, type Family, type LadderCell, type Unit } from "../outside1/ladder.ts";

export const CLASS_IDS = Object.freeze({ history: "2026-12-22-outside2-class-history" });

export const CLASS_RULE = Object.freeze({
  /** Earlier half: graded-mark days up to and including this day; later half: every day after it. */
  splitDay: "2026-12-10",
  /** Shrinkage strength (pseudo-sides) toward the parent figure, fixed first: the coarse class's own bar. */
  k: 30,
  /** Q6: the stale table holds only bets that closed this many days before the unit's mark day. */
  staleDays: 7,
  /** Q3 and Q4: chances are kept inside this range. */
  clampLow: 0.01,
  clampHigh: 0.99,
});

/** Days to close, in three buckets: the graded day (0 or 1 day before the last mark day a bet can have), 2-6, 7 or more. */
export type Horizon = "h1" | "h2" | "h3";
export const horizonOf = (daysBeforeLast: number): Horizon => (daysBeforeLast <= 1 ? "h1" : daysBeforeLast <= 6 ? "h2" : "h3");
/** How many outcomes the field listed that day (distinct stored ids under the same question): 1, 2-4, 5 or more. */
export type Field = "f1" | "f2" | "f5";
export const fieldOf = (n: number): Field => (n <= 1 ? "f1" : n <= 4 ? "f2" : "f5");

export const CANDIDATES = ["coarse", "horizon", "field", "horizon+field"] as const;
export type Candidate = (typeof CANDIDATES)[number];

/** One settled bet's stored marks, as the score script assembles them from bet_marks, bet_results and bet_mark_events. */
export type SettledBet = { venue: string; id: string; question: string; category: string; closesAt: string; yes: boolean; marks: ReadonlyArray<{ day: string; price: number; field: number; /** outside3: carried to the unit unread (the edge check's quote); changes no figure. */ ref?: unknown }> };

const DAY = 86400_000;
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY);
/** The last mark day a bet's graded mark may have (outside1: a day before its close's day). */
export const lastMarkDay = (closesAt: string) => new Date(Date.parse(closesAt) - DAY).toISOString().slice(0, 10);

type Cell = { n: number; won: number; sumP: number; qs: Set<string> };
/** Sides counted per class key: n, won, the sum of the sides' prices, the questions. */
class Acc {
  m = new Map<string, Cell>();
  put(k: string, price: number, won: boolean, q: string) {
    const c = this.m.get(k) ?? { n: 0, won: 0, sumP: 0, qs: new Set<string>() };
    c.n++;
    if (won) c.won++;
    c.sumP += price;
    c.qs.add(q);
    this.m.set(k, c);
  }
  get(k: string): Cell | undefined {
    return this.m.get(k);
  }
}
const enough = (c: Cell | undefined): c is Cell => !!c && c.n >= LADDER_RULE.minSides && c.qs.size >= LADDER_RULE.minQuestions;

/** Both sides of a mark: Yes at p, No at 1 - p. */
const sidesOf = (p: number, yes: boolean) => [
  { price: p, won: yes },
  { price: 1 - p, won: !yes },
];
/** The extreme bands: a side priced under 2 cents is "lo", over 98 cents "hi". */
const extremeOf = (p: number): "lo" | "hi" | null => (p < LADDER_RULE.priceLow - 1e-9 ? "lo" : p > LADDER_RULE.priceHigh + 1e-9 ? "hi" : null);

type Mark = { venue: string; series: string | null; family: Family; question: string; price: number; yes: boolean; h: Horizon; f: Field };

/** The tables one walk-forward step needs. `graded` holds each settled bet once at its graded mark; `fine` its bucket marks. */
class Tables {
  graded = new Acc();
  fine = new Acc();
  addGraded(m: Mark) {
    for (const s of sidesOf(m.price, m.yes)) {
      const b = bandOf(s.price);
      if (b >= 0) {
        if (m.series) this.graded.put(`${m.venue}|s|${m.series}|${b}`, s.price, s.won, m.question);
        this.graded.put(`${m.venue}|f|${m.family}|${b}`, s.price, s.won, m.question);
        this.graded.put(`*|f|${m.family}|${b}`, s.price, s.won, m.question);
        this.graded.put(`${m.venue}|a|${b}`, s.price, s.won, m.question);
      } else {
        const x = extremeOf(s.price)!;
        if (m.series) this.graded.put(`${m.venue}|s|${m.series}|${x}`, s.price, s.won, m.question);
        this.graded.put(`${m.venue}|f|${m.family}|${x}`, s.price, s.won, m.question);
      }
    }
  }
  addFine(m: Mark) {
    for (const s of sidesOf(m.price, m.yes)) {
      const b = bandOf(s.price);
      if (b < 0) continue;
      for (const lv of m.series ? [`s|${m.series}`, `f|${m.family}`] : [`f|${m.family}`]) {
        const head = `${m.venue}|${lv}|${b}`;
        this.fine.put(head, s.price, s.won, m.question);
        this.fine.put(`${head}|h|${m.h}`, s.price, s.won, m.question);
        this.fine.put(`${head}|f|${m.f}`, s.price, s.won, m.question);
        this.fine.put(`${head}|hf|${m.h}|${m.f}`, s.price, s.won, m.question);
      }
    }
  }
}

/** The coarse class (LADDER_VERSION 1, exactly as the board): the series class at the bar, else the family class at the bar. */
function coarse(t: Tables, m: Pick<Mark, "venue" | "series" | "family">, p: number): Cell | null {
  const b = bandOf(p);
  if (b < 0) return null;
  const s = m.series ? t.graded.get(`${m.venue}|s|${m.series}|${b}`) : undefined;
  if (enough(s)) return s;
  const f = t.graded.get(`${m.venue}|f|${m.family}|${b}`);
  return enough(f) ? f : null;
}

const rate = (c: Cell) => c.won / c.n;
const shrink = (won: number, n: number, parent: number) => (won + CLASS_RULE.k * parent) / (n + CLASS_RULE.k);
const biasOf = (c: Cell | undefined, parentBias: number) => (c ? (c.won - c.sumP + CLASS_RULE.k * parentBias) / (c.n + CLASS_RULE.k) : parentBias);
const clamp = (p: number) => Math.min(CLASS_RULE.clampHigh, Math.max(CLASS_RULE.clampLow, p));

/** Every candidate's figure and corrected price for one side, from one set of tables; null when the coarse class has no figure. */
function figures(t: Tables, m: Mark, p: number): { base: Record<Candidate, number>; adj: Record<Candidate, number> } | null {
  const c0 = coarse(t, m, p);
  if (!c0) return null;
  const parent = rate(c0);
  const parentBias = biasOf(c0, 0);
  const b = bandOf(p);
  // The level of the fine classes: the series when its class (all horizons and fields) holds the bar, else the family.
  const sHead = m.series ? `${m.venue}|s|${m.series}|${b}` : null;
  const head = sHead && enough(t.fine.get(sHead)) ? sHead : `${m.venue}|f|${m.family}|${b}`;
  const keys: Record<Exclude<Candidate, "coarse">, string> = { horizon: `${head}|h|${m.h}`, field: `${head}|f|${m.f}`, "horizon+field": `${head}|hf|${m.h}|${m.f}` };
  const base = { coarse: parent } as Record<Candidate, number>;
  const adj = { coarse: clamp(p + parentBias) } as Record<Candidate, number>;
  for (const k of Object.keys(keys) as Array<keyof typeof keys>) {
    const c = t.fine.get(keys[k]);
    base[k] = c ? shrink(c.won, c.n, parent) : parent;
    adj[k] = clamp(p + biasOf(c, parentBias));
  }
  return { base, adj };
}

/** Q4: the base rate of an extreme side (under 2 or over 98 cents): the series class at the bar, else the family's. */
function extreme(t: Tables, m: Mark, p: number): number | null {
  const x = extremeOf(p);
  if (!x) return null;
  const s = m.series ? t.graded.get(`${m.venue}|s|${m.series}|${x}`) : undefined;
  if (enough(s)) return rate(s);
  const f = t.graded.get(`${m.venue}|f|${m.family}|${x}`);
  return enough(f) ? rate(f) : null;
}

/** Q5: where the coarse class is under the bar, both exchanges' family class, else the exchange's every-family class. */
function pooled(t: Tables, m: Mark, p: number): number | null {
  const b = bandOf(p);
  if (b < 0 || coarse(t, m, p)) return null;
  const a = t.graded.get(`*|f|${m.family}|${b}`);
  if (enough(a)) return rate(a);
  const v = t.graded.get(`${m.venue}|a|${b}`);
  return enough(v) ? rate(v) : null;
}

/** One scored unit: a settled bet at one horizon's latest mark, its Yes side. */
export type ClassUnit = {
  family: Family;
  question: string;
  day: string;
  h: Horizon;
  market: number;
  y: 0 | 1;
  base: Record<Candidate, number> | null;
  adj: Record<Candidate, number> | null;
  stale: Record<Candidate, number> | null;
  extreme: number | null;
  pooled: number | null;
  /** outside3: the mark's own ref, passed through unread. */
  ref?: unknown;
};

/**
 * Walk-forward units. Each settled bet gives up to three units, one per horizon bucket, at its latest mark in the bucket
 * (days counted back from the last day a graded mark may have). A unit's tables hold only bets that closed before its
 * mark's UTC day began (the stale tables: before that day less staleDays). Field = distinct stored ids under the same
 * question that day, counted over every stored mark (settled or not), passed in on each mark.
 */
export function classUnits(bets: readonly SettledBet[]): { units: ClassUnit[]; counts: { bets: number; marks: number; units: number; noFigure: number } } {
  type Prepared = { closeMs: number; graded: Mark | null; fine: Array<{ day: string; mark: Mark; ref?: unknown }> };
  const prep: Prepared[] = [];
  let marks = 0;
  for (const b of bets) {
    const closeMs = Date.parse(b.closesAt);
    if (!Number.isFinite(closeMs)) continue;
    const last = lastMarkDay(b.closesAt);
    const series = seriesOf(b.venue, b.id);
    const family = familyOf(b.category);
    const ok = [...b.marks].filter((m) => m.day <= last && Number.isFinite(m.price)).sort((x, y) => y.day.localeCompare(x.day));
    marks += ok.length;
    const mk = (m: (typeof ok)[number]): Mark => ({ venue: b.venue, series, family, question: b.question, price: m.price, yes: b.yes, h: horizonOf(dayNo(last) - dayNo(m.day)), f: fieldOf(m.field) });
    const fine: Prepared["fine"] = [];
    const seen = new Set<Horizon>();
    for (const m of ok) {
      const x = mk(m);
      if (seen.has(x.h)) continue;
      seen.add(x.h);
      fine.push({ day: m.day, mark: x, ref: m.ref });
    }
    prep.push({ closeMs, graded: ok[0] ? mk(ok[0]) : null, fine });
  }
  const byClose = [...prep].sort((a, b) => a.closeMs - b.closeMs);
  const todo = prep.flatMap((p) => p.fine).sort((a, b) => a.day.localeCompare(b.day) || a.mark.venue.localeCompare(b.mark.venue) || a.mark.question.localeCompare(b.mark.question) || a.mark.h.localeCompare(b.mark.h) || a.mark.price - b.mark.price);
  const fresh = new Tables();
  const stale = new Tables();
  let j = 0;
  let k = 0;
  const add = (t: Tables, p: Prepared) => {
    if (p.graded) t.addGraded(p.graded);
    for (const f of p.fine) t.addFine(f.mark);
  };
  const units: ClassUnit[] = [];
  let noFigure = 0;
  for (const u of todo) {
    const cut = Date.parse(`${u.day}T00:00:00Z`);
    while (j < byClose.length && byClose[j].closeMs < cut) add(fresh, byClose[j++]);
    while (k < byClose.length && byClose[k].closeMs < cut - CLASS_RULE.staleDays * DAY) add(stale, byClose[k++]);
    const m = u.mark;
    const f = figures(fresh, m, m.price);
    const s = figures(stale, m, m.price);
    const unit: ClassUnit = { family: m.family, question: m.question, day: u.day, h: m.h, market: m.price, y: m.yes ? 1 : 0, base: f?.base ?? null, adj: f?.adj ?? null, stale: s?.base ?? null, extreme: extreme(fresh, m, m.price), pooled: pooled(fresh, m, m.price), ...(u.ref !== undefined ? { ref: u.ref } : {}) };
    if (!unit.base && unit.extreme == null && unit.pooled == null) noFigure++;
    units.push(unit);
  }
  return { units, counts: { bets: prep.length, marks, units: units.length, noFigure } };
}

const brier = (p: number, y: number) => (p - y) ** 2;

/** The earlier half's choice: the candidate with the lowest mean Brier on earlier-half units; ties (1e-9) go to the coarser. */
export function chooseCandidate(units: readonly ClassUnit[]): { chosen: Candidate; earlier: Record<Candidate, number | null>; n: number } {
  const early = units.filter((u) => u.base && u.day <= CLASS_RULE.splitDay);
  const earlier = {} as Record<Candidate, number | null>;
  for (const c of CANDIDATES) earlier[c] = early.length ? early.reduce((s, u) => s + brier(u.base![c], u.y), 0) / early.length : null;
  let chosen: Candidate = "coarse";
  for (const c of CANDIDATES) if (earlier[c] != null && earlier[chosen] != null && earlier[c]! < earlier[chosen]! - 1e-9) chosen = c;
  return { chosen, earlier, n: early.length };
}

/** A paired comparison of two forecasts on the same units: D = Brier(a) - Brier(b), positive when b was closer. */
export type Paired = { n: number; questions: number; a: number | null; b: number | null; diff: number | null; se: number | null; p: number | null; bh: number | null; halves: [number | null, number | null]; verdict: string };

const r6 = (x: number | null) => (x == null ? null : Math.round(x * 1e6) / 1e6);

export function paired(xs: ReadonlyArray<{ a: number; b: number; y: number; question: string; day: string }>): Paired {
  const d = clustered(xs.map((x) => ({ v: brier(x.a, x.y) - brier(x.b, x.y), q: x.question })));
  const days = xs.map((x) => x.day).sort();
  const median = days.length ? days[Math.floor((days.length - 1) / 2)] : "";
  const half = (ys: typeof xs) => (ys.length ? ys.reduce((s, x) => s + brier(x.a, x.y) - brier(x.b, x.y), 0) / ys.length : null);
  const mean = (f: (x: (typeof xs)[number]) => number) => (xs.length ? xs.reduce((s, x) => s + f(x), 0) / xs.length : null);
  return { n: xs.length, questions: d.groups, a: r6(mean((x) => brier(x.a, x.y))), b: r6(mean((x) => brier(x.b, x.y))), diff: r6(d.mean), se: r6(d.se), p: d.mean != null && d.se != null && d.se > 0 ? upperTail(d.mean / d.se) : null, bh: null, halves: [r6(half(xs.filter((x) => x.day <= median))), r6(half(xs.filter((x) => x.day > median)))], verdict: "" };
}

const big = (c: { n: number; questions: number }) => c.n >= LADDER_RULE.minBets && c.questions >= LADDER_RULE.minCellQuestions;

/** "beats" only: H0 diff <= 0, BH at q, the later sub-half positive, 300 units from 50 questions. */
function beatVerdict(c: Paired, yes: string, no: string): string {
  if (!big(c) || c.diff == null) return "too few to tell";
  return c.bh != null && c.bh <= LADDER_RULE.q && (c.halves[1] ?? -1) > 0 ? yes : no;
}

export type ClassResults = {
  chosen: Candidate;
  earlier: Record<Candidate, number | null>;
  earlierUnits: number;
  laterUnits: number;
  q1: Paired & { candidate: Candidate };
  q2: LadderCell[];
  q3: Array<Paired & { family: Family | "all" }>;
  q4: Paired;
  q5: { match: number | null; beat: number | null; bhMatch: number | null; bhBeat: number | null; verdict: string } & Paired;
  q6: Paired;
  byHorizon: Array<{ h: Horizon; n: number; brierMarket: number | null; brierCoarse: number | null; brierChosen: number | null }>;
  pCount: number;
};

/**
 * The registered scoring, once. `others` are the rest of the register's p values for the whole-register Benjamini-Hochberg
 * step (every other cell, outside1's 18 at their stored values). This entry's 32 p values: Q1 1, Q2 18, Q3 9, Q4 1, Q5 2, Q6 1.
 */
export function scoreClasses(units: readonly ClassUnit[], others: readonly number[]): ClassResults {
  const { chosen, earlier, n: earlierUnits } = chooseCandidate(units);
  const later = units.filter((u) => u.day > CLASS_RULE.splitDay);
  const withBase = later.filter((u) => u.base);
  const q1 = { ...paired(withBase.map((u) => ({ a: u.base!.coarse, b: u.base![chosen], y: u.y, question: u.question, day: u.day }))), candidate: chosen };
  if (chosen === "coarse") q1.p = 1;
  const q3: ClassResults["q3"] = (["all", ...FAMILIES] as const).map((f) => ({ ...paired(withBase.filter((u) => f === "all" || u.family === f).map((u) => ({ a: u.market, b: u.adj![chosen], y: u.y, question: u.question, day: u.day }))), family: f }));
  const ext = later.filter((u) => u.extreme != null);
  const q4 = paired(ext.map((u) => ({ a: u.market, b: u.extreme!, y: u.y, question: u.question, day: u.day })));
  const pool = later.filter((u) => u.pooled != null);
  const q5p = paired(pool.map((u) => ({ a: u.market, b: u.pooled!, y: u.y, question: u.question, day: u.day })));
  const q5match = q5p.diff != null && q5p.se != null && q5p.se > 0 ? upperTail((q5p.diff + LADDER_RULE.delta) / q5p.se) : null;
  const st = withBase.filter((u) => u.stale);
  // Q6: D = Brier(stale) - Brier(fresh); positive when the week-old table lost.
  const q6 = paired(st.map((u) => ({ a: u.stale![chosen], b: u.base![chosen], y: u.y, question: u.question, day: u.day })));
  const mine = [q1.p ?? 1, ...q3.map((c) => c.p ?? 1), q4.p ?? 1, q5match ?? 1, q5p.p ?? 1, q6.p ?? 1];
  const q2units: Unit[] = withBase.map((u) => ({ family: u.family, question: u.question, day: u.day, market: u.market, rung: u.base![chosen], y: u.y }));
  const q2 = scoreCells(q2units, [...others, ...mine]);
  const adj = bhAdjust([...others, ...mine, ...q2.flatMap((c) => [c.pMatch ?? 1, c.pBeat ?? 1])]).slice(others.length, others.length + mine.length);
  q1.bh = r6(adj[0]);
  q3.forEach((c, i) => (c.bh = r6(adj[1 + i])));
  q4.bh = r6(adj[10]);
  const q5 = { ...q5p, match: q5match, beat: q5p.p, bhMatch: r6(adj[11]), bhBeat: r6(adj[12]), verdict: "" };
  q6.bh = r6(adj[13]);
  q1.verdict = chosen === "coarse" ? "the earlier half kept the coarse class: no finer class to test" : beatVerdict(q1, "the finer class beats the coarse one", "the finer class does not beat the coarse one");
  for (const c of q3) c.verdict = beatVerdict(c, "beats the market", "does not beat the market");
  q4.verdict = beatVerdict(q4, "beats the market", "does not beat the market");
  // Q5's match uses the same bar as outside1 (later sub-half above -delta); beat as above.
  q5.verdict = !big(q5) || q5.diff == null ? "too few to tell" : q5.bhBeat! <= LADDER_RULE.q && (q5.halves[1] ?? -1) > 0 ? "beats the market" : q5.bhMatch! <= LADDER_RULE.q && (q5.halves[1] ?? -1) > -LADDER_RULE.delta ? "matches the market" : "does not match the market";
  q6.verdict = beatVerdict(q6, "a week-old table loses its accuracy", "a week-old table does not measurably lose");
  const byHorizon = (["h1", "h2", "h3"] as const).map((h) => {
    const xs = withBase.filter((u) => u.h === h);
    const m = (f: (u: ClassUnit) => number) => (xs.length ? r6(xs.reduce((s, u) => s + f(u), 0) / xs.length) : null);
    return { h, n: xs.length, brierMarket: m((u) => brier(u.market, u.y)), brierCoarse: m((u) => brier(u.base!.coarse, u.y)), brierChosen: m((u) => brier(u.base![chosen], u.y)) };
  });
  return { chosen, earlier, earlierUnits, laterUnits: later.length, q1, q2, q3, q4, q5, q6, byHorizon, pCount: mine.length + q2.length * 2 };
}
