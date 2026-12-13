// Grading the two forward records of Potential shortages (shortages stage C, 2026-12-13). Pure: no clock, no database.
//
//   2026-12-12-shortage-tightness-forward   the daily tightness rows (kv "shortages:forward") against the Commodities
//       tab's logged front-future closes (kv "supply-shock-closes"), exactly as the register entry words it: entry =
//       the first logged close dated after the row's day; exit h = the h-th logged close after the entry, only when no
//       gap between consecutive closes in between is over 5 calendar days and the exit is dated before the grading day;
//       per day with at least 9 levelled rows, top third (HIGH) against bottom third (LOW) by score; DIRECTION spread =
//       mean R(HIGH) - mean R(LOW) - 0.004, SIZE spread = mean |R(HIGH)| - mean |R(LOW)|; days averaged within the ISO
//       week; a unit's t on the weekly spreads; judged once at 250 market-days with a 60-session return across 40
//       weeks, or on 2027-12-31.
//   2026-12-12-shortage-producers-forward   the producers' events (kv "shortages:producer-events") through the frozen
//       producerTally() in commodity-companies.ts; judged once at 30 events with a 60-session outcome, or on 2027-12-31.
//
// A judged verdict is kept as written (the step never re-grades a judged record); until then the state is "running"
// and every figure is a count of what has been graded so far, never a verdict.
import type { StoredClose } from "./supply-shock.ts";
import type { ForwardRow, Level } from "./shortages.ts";
import { JUDGE_BY, JUDGE_EVENTS, producerTally, eventOutcome, type ProducerEvent, type ProducerTally } from "./commodity-companies.ts";

export const MIN_LEVELLED = 9;
export const COST = 0.004;
export const MAX_GAP_DAYS = 5;
export const HORIZONS = [20, 60] as const;
export const JUDGE_MARKET_DAYS = 250;
export const JUDGE_WEEKS = 40;
export const MIN_UNIT_WEEKS = 30;
export const TIGHTNESS_JUDGE_BY = "2027-12-31";

type H = (typeof HORIZONS)[number];
export type UnitId = "direction-20" | "direction-60" | "size-20" | "size-60";
export type Unit = { id: UnitId; weeks: number; mean: number | null; t: number | null; firstHalf: number | null; secondHalf: number | null; verdict: "too few to tell" | "passed" | "did not pass" | null };
export type TightnessGrade = {
  registerId: "2026-12-12-shortage-tightness-forward";
  gradedOn: string;
  state: "running" | "judged";
  verdict: "passed" | "passed in part" | "did not pass" | null;
  rows: number;
  days: number;
  daysUsed: number;
  /** Market-days with a return, by horizon. */
  withReturn: Record<"20" | "60", number>;
  weeks60: number;
  units: Unit[];
  /** Reported only: mean return of rows at Tight or above against all other rows, by horizon. */
  tightVsRest: Record<"20" | "60", { tight: number | null; nTight: number; rest: number | null; nRest: number }>;
};
export type ProducersGrade = {
  registerId: "2026-12-12-shortage-producers-forward";
  gradedOn: string;
  state: "running" | "judged";
  verdict: "passed" | "passed in part" | "did not pass" | "too few to tell" | null;
  events: number;
  with60: number;
  tallies: ProducerTally[];
};
export type ShortageGrades = { at: string; tightness: TightnessGrade; producers: ProducersGrade };

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** ISO week key (YYYY-Www) of a day. */
export function isoWeek(day: string): string {
  const d = new Date(ms(day));
  const wd = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - wd);
  const y = d.getUTCFullYear();
  const w = Math.ceil(((d.getTime() - Date.UTC(y, 0, 1)) / DAY + 1) / 7);
  return `${y}-W${String(w).padStart(2, "0")}`;
}

/** R_h for a row, or null when its exit is not yet known or a gap breaks the window. */
export function rowReturn(day: string, closes: readonly StoredClose[] | undefined, h: H, gradingDay: string): number | null {
  if (!closes?.length) return null;
  const i0 = closes.findIndex((c) => c.d > day);
  if (i0 < 0 || i0 + h >= closes.length) return null;
  const exit = closes[i0 + h];
  if (!(exit.d < gradingDay)) return null;
  for (let i = i0 + 1; i <= i0 + h; i++) if ((ms(closes[i].d) - ms(closes[i - 1].d)) / DAY > MAX_GAP_DAYS) return null;
  const a = closes[i0].c, b = exit.c;
  return a > 0 && b > 0 ? b / a - 1 : null;
}

function unitOf(id: UnitId, weekly: Array<{ week: string; v: number }>): Unit {
  const xs = [...weekly].sort((a, b) => a.week.localeCompare(b.week)).map((x) => x.v);
  const n = xs.length;
  const mu = mean(xs);
  if (n < 2 || mu == null) return { id, weeks: n, mean: mu, t: null, firstHalf: null, secondHalf: null, verdict: null };
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mu) ** 2, 0) / (n - 1));
  const t = sd > 0 ? mu / (sd / Math.sqrt(n)) : null;
  const half = Math.floor(n / 2);
  return { id, weeks: n, mean: mu, t, firstHalf: mean(xs.slice(0, half)), secondHalf: mean(xs.slice(half)), verdict: null };
}

const judgeUnit = (u: Unit): Unit => ({
  ...u,
  verdict: u.weeks < MIN_UNIT_WEEKS ? "too few to tell" : u.mean != null && u.mean > 0 && u.t != null && u.t >= 2 && (u.firstHalf ?? 0) > 0 && (u.secondHalf ?? 0) > 0 ? "passed" : "did not pass",
});

const TIGHT: Array<Level | null> = ["Tight", "Shortage signals"];

/** The tightness record graded as of `gradingDay` (YYYY-MM-DD). Judged when the register's count or date is reached. */
export function gradeTightness(rows: readonly ForwardRow[], closes: Readonly<Record<string, StoredClose[]>>, gradingDay: string): TightnessGrade {
  const byDay = new Map<string, ForwardRow[]>();
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const weekly: Record<UnitId, Map<string, number[]>> = { "direction-20": new Map(), "direction-60": new Map(), "size-20": new Map(), "size-60": new Map() };
  const withReturn = { "20": 0, "60": 0 };
  const weeks60 = new Set<string>();
  const tv = { "20": { t: [] as number[], r: [] as number[] }, "60": { t: [] as number[], r: [] as number[] } };
  let daysUsed = 0;
  for (const [day, list] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const rets: Record<string, Partial<Record<H, number>>> = {};
    for (const r of list) {
      rets[r.id] = {};
      for (const h of HORIZONS) {
        const x = rowReturn(day, closes[r.id], h, gradingDay);
        if (x == null) continue;
        rets[r.id][h] = x;
        withReturn[String(h) as "20" | "60"]++;
        if (h === 60) weeks60.add(isoWeek(day));
        if (r.level) (TIGHT.includes(r.level) ? tv[String(h) as "20" | "60"].t : tv[String(h) as "20" | "60"].r).push(x);
      }
    }
    const levelled = list.filter((r) => r.level != null && r.score != null).sort((a, b) => b.score! - a.score! || a.id.localeCompare(b.id));
    if (levelled.length < MIN_LEVELLED) continue;
    const third = Math.floor(levelled.length / 3);
    const high = levelled.slice(0, third), low = levelled.slice(levelled.length - third);
    let used = false;
    for (const h of HORIZONS) {
      const rh = high.map((r) => rets[r.id]?.[h]).filter((x): x is number => x != null);
      const rl = low.map((r) => rets[r.id]?.[h]).filter((x): x is number => x != null);
      if (!rh.length || !rl.length) continue;
      used = true;
      const wk = isoWeek(day);
      const dir = mean(rh)! - mean(rl)! - COST;
      const size = mean(rh.map(Math.abs))! - mean(rl.map(Math.abs))!;
      const push = (u: UnitId, v: number) => weekly[u].set(wk, [...(weekly[u].get(wk) ?? []), v]);
      push(`direction-${h}`, dir);
      push(`size-${h}`, size);
    }
    if (used) daysUsed++;
  }
  const units = (Object.keys(weekly) as UnitId[]).map((id) => unitOf(id, [...weekly[id].entries()].map(([week, vs]) => ({ week, v: mean(vs)! }))));
  const due = (withReturn["60"] >= JUDGE_MARKET_DAYS && weeks60.size >= JUDGE_WEEKS) || gradingDay >= TIGHTNESS_JUDGE_BY;
  const judged = due ? units.map(judgeUnit) : units;
  const dirPass = judged.filter((u) => u.id.startsWith("direction") && u.verdict === "passed").length;
  const anyPass = judged.some((u) => u.verdict === "passed");
  const verdict = !due ? null : dirPass === 2 ? "passed" : anyPass ? "passed in part" : "did not pass";
  const tvOut = (k: "20" | "60") => ({ tight: mean(tv[k].t), nTight: tv[k].t.length, rest: mean(tv[k].r), nRest: tv[k].r.length });
  return {
    registerId: "2026-12-12-shortage-tightness-forward", gradedOn: gradingDay, state: due ? "judged" : "running", verdict,
    rows: rows.length, days: byDay.size, daysUsed, withReturn, weeks60: weeks60.size, units: judged, tightVsRest: { "20": tvOut("20"), "60": tvOut("60") },
  };
}

/** The producers' record graded as of `gradingDay`. */
export function gradeProducers(events: readonly ProducerEvent[], gradingDay: string): ProducersGrade {
  const tallies = [producerTally(events, 20), producerTally(events, 60)];
  const with60 = events.filter((e) => eventOutcome(e, 60) != null).length;
  const due = with60 >= JUDGE_EVENTS || gradingDay >= JUDGE_BY;
  const passes = tallies.filter((t) => t.verdict === "passed").length;
  const tooFew = tallies.every((t) => t.verdict === "too few to tell");
  const verdict = !due ? null : passes === 2 ? "passed" : passes === 1 ? "passed in part" : tooFew ? "too few to tell" : "did not pass";
  return { registerId: "2026-12-12-shortage-producers-forward", gradedOn: gradingDay, state: due ? "judged" : "running", verdict, events: events.length, with60, tallies };
}

/** The next stored grades: a judged record is kept exactly as it was first judged. */
export function nextGrades(prev: ShortageGrades | null, tightness: TightnessGrade, producers: ProducersGrade, at: string): ShortageGrades {
  return {
    at,
    tightness: prev?.tightness.state === "judged" ? prev.tightness : tightness,
    producers: prev?.producers.state === "judged" ? prev.producers : producers,
  };
}

const pct = (x: number | null) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`);

/** One plain line for each record (the Potential shortages trust line and How our calls are doing). */
export function tightnessLine(g: TightnessGrade | null): string {
  if (!g || g.rows === 0) return "No day has been written yet.";
  const graded = `${g.days} day${g.days === 1 ? "" : "s"} written (${g.rows} market-days); ${g.withReturn["20"]} have a 20-session return and ${g.withReturn["60"]} a 60-session return, over ${g.weeks60} week${g.weeks60 === 1 ? "" : "s"}`;
  if (g.state === "running") return `${graded}. Judged at ${JUDGE_MARKET_DAYS} market-days with a 60-session return over ${JUDGE_WEEKS} weeks, or on ${TIGHTNESS_JUDGE_BY}; not judged yet.`;
  const d20 = g.units.find((u) => u.id === "direction-20");
  return `${graded}. Judged ${g.gradedOn}: ${g.verdict}. Top third against bottom third over 20 sessions after costs ${pct(d20?.mean ?? null)} a week (t ${d20?.t?.toFixed(2) ?? "–"}).`;
}

export function producersLine(g: ProducersGrade | null): string {
  if (!g || g.events === 0) return "No commodity has crossed into Tight on a recorded day yet, so no event is written.";
  const t20 = g.tallies.find((t) => t.h === 20);
  const base = `${g.events} event${g.events === 1 ? "" : "s"} written; ${t20?.events ?? 0} with a 20-session outcome, ${g.with60} with a 60-session outcome`;
  if (g.state === "running") return `${base}. Judged at ${JUDGE_EVENTS} events with a 60-session outcome or on ${JUDGE_BY}; not judged yet.`;
  return `${base}. Judged ${g.gradedOn}: ${g.verdict}.`;
}
