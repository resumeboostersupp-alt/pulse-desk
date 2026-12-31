// The grader for the outside view against the market (betsmedia3 stage C, 2026-12-13). Pure.
//
// It scores the cells written down in research/register.json BEFORE any outcome was read:
//   2026-12-12-bet-outside-view-forward   marks from bet_view_marks (the daily forward record)
//   2026-12-12-bet-outside-view-history   marks rebuilt from stored point-in-time rows (view-history.ts)
// Both use the same three cells, one family:
//   V1  Brier(price) - Brier(outside view), per event, at its first qualifying mark; positive = the outside view was closer
//   V2  the same with blend = (price + outside view) / 2
//   V3  at the event's first "lean higher" or "lean lower" mark with a bid and an ask stored: buy the side the lean
//       points to at the stored quote, pay the taker fee, hold to settlement; return per share
// A cell PASSES when its mean is above zero by 2.4 standard errors (0.05 two-sided across three cells), is above zero
// in each half (events split at the median first-mark day), has at least the minimum number of events, and no one
// subject supplies more than 70% of them. Under the minimum: "too few to tell". Nothing here is tuned after a read.
import { feePerShare } from "../bet-value.ts";
import { isLateRow, type StartState } from "../game-start.ts";

export type GradeMark = {
  venue: string;
  eventId: string;
  /** UTC day, YYYY-MM-DD. */
  day: string;
  version: number;
  subject: string;
  outcomeId: string;
  /** The market's stored chance (the price), and its quote. */
  price: number | null;
  bid: number | null;
  ask: number | null;
  feeRate: number | null;
  /** The outside view. */
  chance: number | null;
  n: number;
  weight: number;
  gap: number | null;
  verdict: string;
  sources: Array<{ source: string; kind: string; weight: number }>;
  /** algo27: where its game stood when the mark was written; null or absent when the outcome is no game. */
  start?: StartState | null;
};
/** The settled result of one outcome: yes true/false, null when voided; `at` when it was known. */
export type GradeResult = { yes: boolean | null; at: string };

export const GRADE_RULE = Object.freeze({ z: 2.4, minBrier: 300, minTrade: 150, subjectShare: 0.7, minWeight: 0.4, priceLow: 0.02, priceHigh: 0.98 });
export type GradeOpts = { version: number; marksBy: string; settledBy: string; minBrier?: number; minTrade?: number; /** algo27: leave out the units on games not shown to be written over an hour before the start, after each event's mark is picked. */ withoutLateGames?: boolean };

export type Cell = {
  id: "V1" | "V2" | "V3";
  n: number;
  mean: number | null;
  se: number | null;
  z: number | null;
  halves: [number | null, number | null];
  topSubject: { subject: string; share: number } | null;
  verdict: "passes" | "does not pass" | "too few to tell";
  bySubject: Record<string, { n: number; mean: number }>;
  byVenue: Record<string, { n: number; mean: number }>;
  bySources: Record<"one" | "two or more", { n: number; mean: number }>;
  byKind: Record<string, { n: number; mean: number }>;
};

const isChance = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

function stats(xs: number[]): { mean: number | null; se: number | null } {
  if (!xs.length) return { mean: null, se: null };
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  if (xs.length < 2) return { mean, se: null };
  const v = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1);
  return { mean, se: Math.sqrt(v / xs.length) };
}

function groups<T>(items: T[], key: (t: T) => string, val: (t: T) => number): Record<string, { n: number; mean: number }> {
  const m = new Map<string, number[]>();
  for (const t of items) {
    const k = key(t);
    const l = m.get(k);
    if (l) l.push(val(t));
    else m.set(k, [val(t)]);
  }
  return Object.fromEntries([...m].sort((a, b) => a[0].localeCompare(b[0])).map(([k, xs]) => [k, { n: xs.length, mean: r4(xs.reduce((s, x) => s + x, 0) / xs.length) }]));
}

type Unit = { mark: GradeMark; value: number };

/** algo12: the entry names Kalshi's fee as 0.07 x c x (1 - c); a series' own rate stored beside the mark is not its fee. */
const entryRate = (m: GradeMark): number | null => (m.venue === "kalshi" ? null : m.feeRate);

function cell(id: Cell["id"], units: Unit[], min: number): Cell {
  const values = units.map((u) => u.value);
  const { mean, se } = stats(values);
  const days = units.map((u) => u.mark.day).sort();
  const median = days.length ? days[Math.floor((days.length - 1) / 2)] : "";
  const first = stats(units.filter((u) => u.mark.day <= median).map((u) => u.value)).mean;
  const second = stats(units.filter((u) => u.mark.day > median).map((u) => u.value)).mean;
  const subj = groups(units, (u) => u.mark.subject || "Other", (u) => u.value);
  const top = Object.entries(subj).sort((a, b) => b[1].n - a[1].n)[0];
  const topSubject = top && units.length ? { subject: top[0], share: r4(top[1].n / units.length) } : null;
  const z = mean != null && se != null && se > 0 ? mean / se : null;
  const verdict: Cell["verdict"] =
    units.length < min ? "too few to tell" : !(topSubject && topSubject.share > GRADE_RULE.subjectShare) && z != null && z > GRADE_RULE.z && (first ?? 0) > 0 && (second ?? 0) > 0 ? "passes" : "does not pass";
  const heaviest = (m: GradeMark) => [...m.sources].sort((a, b) => b.weight - a.weight)[0]?.kind ?? "none";
  return {
    id,
    n: units.length,
    mean: mean == null ? null : r4(mean),
    se: se == null ? null : r4(se),
    z: z == null ? null : Math.round(z * 100) / 100,
    halves: [first == null ? null : r4(first), second == null ? null : r4(second)],
    topSubject,
    verdict,
    bySubject: subj,
    byVenue: groups(units, (u) => u.mark.venue, (u) => u.value),
    bySources: groups(units, (u) => (u.mark.n >= 2 ? "two or more" : "one"), (u) => u.value) as Cell["bySources"],
    byKind: groups(units, (u) => heaviest(u.mark), (u) => u.value),
  };
}

/** What the grader counts: every event's first mark (by day) that qualifies for V1 and V2, and its first that leans. audit34 reads the same units. */
export function viewUnits(marks: readonly GradeMark[], results: ReadonlyMap<string, GradeResult>, o: GradeOpts) {
  const own = marks.filter((m) => m.version === o.version && m.day <= o.marksBy).sort((a, b) => a.day.localeCompare(b.day) || a.venue.localeCompare(b.venue) || a.eventId.localeCompare(b.eventId));
  const outcome = (m: GradeMark): 0 | 1 | null => {
    const r = results.get(`${m.venue}|${m.outcomeId}`);
    if (!r || r.yes == null || !(r.at.slice(0, 10) <= o.settledBy)) return null;
    return r.yes ? 1 : 0;
  };
  const first = (ok: (m: GradeMark) => boolean) => {
    const seen = new Map<string, GradeMark>();
    for (const m of own) {
      const k = `${m.venue}|${m.eventId}`;
      if (!seen.has(k) && ok(m)) seen.set(k, m);
    }
    // A late game's mark goes out only after it was picked: no later mark of the event takes its place.
    return [...seen.values()].filter((m) => !o.withoutLateGames || !isLateRow(m.start));
  };
  const brierOk = (m: GradeMark) => m.n >= 1 && m.weight >= GRADE_RULE.minWeight && isChance(m.chance) && isChance(m.price) && m.price > GRADE_RULE.priceLow && m.price < GRADE_RULE.priceHigh && outcome(m) != null;
  const leanOk = (m: GradeMark) => (m.verdict === "higher" || m.verdict === "lower") && isChance(m.bid) && isChance(m.ask) && m.bid! > 0 && m.ask! < 1 && outcome(m) != null;
  return { own, outcome, brier: first(brierOk), lean: first(leanOk) };
}

/**
 * Grade the marks. `results` is keyed "venue|outcomeId". Each event counts once per cell, at its FIRST mark (by day)
 * that qualifies for that cell.
 */
export function gradeViewMarks(marks: readonly GradeMark[], results: ReadonlyMap<string, GradeResult>, o: GradeOpts): { cells: Cell[]; marks: number; events: number; settledEvents: number; meanAbsGap: number | null; leanOnOneSource: number; leans: number } {
  const { own, outcome, brier, lean } = viewUnits(marks, results, o);
  const v1: Unit[] = brier.map((m) => {
    const y = outcome(m)!;
    return { mark: m, value: (m.price! - y) ** 2 - (m.chance! - y) ** 2 };
  });
  const v2: Unit[] = brier.map((m) => {
    const y = outcome(m)!;
    const blend = (m.price! + m.chance!) / 2;
    return { mark: m, value: (m.price! - y) ** 2 - (blend - y) ** 2 };
  });
  const v3: Unit[] = lean.map((m) => {
    const y = outcome(m)!;
    if (m.verdict === "higher") return { mark: m, value: y - m.ask! - feePerShare(m.venue, m.ask!, entryRate(m)) };
    const cost = 1 - m.bid!;
    return { mark: m, value: 1 - y - cost - feePerShare(m.venue, cost, entryRate(m)) };
  });
  const gaps = own.filter((m) => m.gap != null && Number.isFinite(m.gap)).map((m) => Math.abs(m.gap!));
  const leans = own.filter((m) => m.verdict === "higher" || m.verdict === "lower");
  return {
    cells: [cell("V1", v1, o.minBrier ?? GRADE_RULE.minBrier), cell("V2", v2, o.minBrier ?? GRADE_RULE.minBrier), cell("V3", v3, o.minTrade ?? GRADE_RULE.minTrade)],
    marks: own.length,
    events: new Set(own.map((m) => `${m.venue}|${m.eventId}`)).size,
    settledEvents: new Set(own.filter((m) => outcome(m) != null).map((m) => `${m.venue}|${m.eventId}`)).size,
    meanAbsGap: gaps.length ? r4(gaps.reduce((s, x) => s + x, 0) / gaps.length) : null,
    leanOnOneSource: leans.filter((m) => m.n === 1).length,
    leans: leans.length,
  };
}
