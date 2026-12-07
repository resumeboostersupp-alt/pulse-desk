// Revenue acceleration in the Under $10 group, fixed by register entry 2026-12-07-cheap-accel-forward (written
// before any row of it). Pure: the collector and grader are in cheap-growth.server.ts beside the growth record they
// share a calendar, a cheap group and a price reader with. The growth record's own rules (2026-12-02-cheap-growth-
// forward) are not touched: this record only reads the same stored figures.
//
// Arm ACC: the year-on-year revenue growth rate rose in each of the last two consecutive quarters over the whole
// range the rounded figures allow (revenue-accel.ts), and the newest quarter's lowest possible growth is above 0.
// Arm ACCP ("ACC+"): ACC with no cash burn in the latest quarter and the share count up less than 10% in a year
// (known; a reverse split or a count not read is unknown and not in the arm).
// Outcomes at 20 and 60 sessions: JUMP at +30% from the flag-day close; falls at −30% shown with equal weight.
import { closeOn, closesAfter } from "./cheap-forward.ts";
import { computeFacts, usable, type Figures, type GrowthBaseAggregate, type Judgement } from "./cheap-growth.ts";
import type { Outcome } from "./cheap-screen.ts";
import { revenueAcceleration, yoySeries, type Accel } from "./revenue-accel.ts";

export const ACCEL_RULE = {
  registerId: "2026-12-07-cheap-accel-forward",
  /** Two quarters in a row of rising year-on-year growth (revenue-accel.ts ACCEL_STEPS). */
  steps: 2,
  /** The newest quarter's lowest possible year-on-year growth must be above this. */
  minYoyLo: 0,
  /** ACC+: share count change under this, known. */
  maxDilution: 0.1,
  horizons: [20, 60] as const,
  primary: 60 as const,
  jump: 0.3,
  drop: 0.3,
  /** A stock counts once per arm per this many sessions. */
  block: 60,
  target: 200,
  minSessions: 120,
  deadline: "2028-06-30",
  voidUnder: 80,
  seed: 20261207,
} as const;

export type AccelArm = "ACC" | "ACCP";
export type Horizon = 20 | 60;
export const ACCEL_ARMS: Array<{ id: AccelArm; label: string; blurb: string }> = [
  { id: "ACC", label: "Revenue speeding up", blurb: "Year-on-year revenue growth rose two quarters in a row, over the whole range the rounded figures allow, and the latest quarter grew." },
  { id: "ACCP", label: "Speeding up, no cash burn, little dilution", blurb: "The same, with no cash used by operations in the latest quarter and shares outstanding up less than 10% in a year." },
];
export const ACCEL_KINDS: Record<AccelArm, string> = { ACC: "cheap-accel-acc", ACCP: "cheap-accel-accp" };
export const ACCEL_BASE_KIND = "cheap-accel-base";

/** Calendar days by which H sessions have surely passed, and after which a row without prices is closed. */
export const DUE_DAYS: Record<Horizon, number> = { 20: 32, 60: 95 };
export const GIVE_UP_DAYS = 220;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const accelDueAt = (day: string, h: Horizon): string => `${addDays(day, DUE_DAYS[h])}T21:30:00.000Z`;
export const accelGivenUp = (day: string, now: Date): boolean => now.getTime() > Date.parse(`${addDays(day, GIVE_UP_DAYS)}T00:00:00Z`);

export type AccelCheck = { inAcc: boolean; inAccp: boolean; accel: Accel; usable: boolean; undecided: boolean; dilutionKnown: boolean };

/** One company on day D, from its stored figures and its share-count change (null when unknown). */
export function accelCheck(figs: Figures | null | undefined, day: string, shareGrowth: number | null): AccelCheck {
  const quarters = (figs?.quarters ?? []).filter((q) => q.end <= day);
  const accel = revenueAcceleration(yoySeries(quarters, 12));
  const facts = figs ? computeFacts(figs, day) : null;
  const ok = usable(facts, figs ?? null);
  const pts = yoySeries(quarters, 12);
  const newest = pts[pts.length - 1];
  const grew = !!newest && typeof newest.yoyLo === "number" && Number.isFinite(newest.yoyLo) && newest.yoyLo > ACCEL_RULE.minYoyLo;
  // The newest quarter the acceleration rests on must be the facts' latest quarter (no older run stands in).
  const current = !!facts && accel.end === facts.latestEnd;
  const inAcc = ok && current && accel.state === "speeding up" && accel.run >= ACCEL_RULE.steps && grew;
  const dilutionKnown = typeof shareGrowth === "number" && Number.isFinite(shareGrowth);
  const inAccp = inAcc && !!facts?.noBurn && dilutionKnown && (shareGrowth as number) < ACCEL_RULE.maxDilution;
  return { inAcc, inAccp, accel, usable: ok, undecided: ok && accel.state === "unclear", dilutionKnown };
}

const pos = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/** JUMP / fall within H closes and the Hth close's return; null until H closes exist. */
export function outcomeN(close: number, after: number[], h: Horizon): Outcome | null {
  if (!pos(close) || after.length < h) return null;
  let jump = false;
  let drop = false;
  for (let k = 0; k < h; k++) {
    if (!pos(after[k])) return null;
    if (after[k] >= close * (1 + ACCEL_RULE.jump)) jump = true;
    if (after[k] <= close * (1 - ACCEL_RULE.drop)) drop = true;
  }
  return { jump, drop, ret: after[h - 1] / close - 1 };
}

type Dated = { days: string[]; closes: number[] };

export function gradeFlagN(day: string, series: Dated | undefined, h: Horizon): Outcome | null {
  const own = closeOn(series, day);
  return own == null ? null : outcomeN(own, closesAfter(series, day), h);
}

/** The whole cheap group on one day at horizon H, with each member's outcome kept for placebo draws. */
export function gradeBaseN(day: string, members: Array<[string, number]>, series: Map<string, Dated>, h: Horizon): GrowthBaseAggregate | null {
  let longest = 0;
  const outs = members.map(([symbol]) => {
    const s = series.get(symbol);
    longest = Math.max(longest, closesAfter(s, day).length);
    return [symbol, gradeFlagN(day, s, h)] as const;
  });
  if (longest < h) return null;
  const agg: GrowthBaseAggregate = { n: 0, jumps: 0, drops: 0, sum: 0, rets: [], missing: 0, o: [] };
  for (const [symbol, o] of outs) {
    if (!o) {
      agg.missing += 1;
      continue;
    }
    const r = Math.round(o.ret * 1e4) / 1e4;
    agg.n += 1;
    if (o.jump) agg.jumps += 1;
    if (o.drop) agg.drops += 1;
    agg.sum += o.ret;
    agg.rets.push(r);
    agg.o.push([symbol, o.jump ? 1 : 0, o.drop ? 1 : 0, r]);
  }
  return agg;
}

/** The last flag day an arm is judged on at horizon H (as growthDecisionEnd, with this record's numbers). */
export function accelDecisionEnd(gradedFlagDays: string[], baseDays: string[], today: string, h: Horizon): string | null {
  const R = ACCEL_RULE;
  const perDay = new Map<string, number>();
  for (const d of gradedFlagDays) perDay.set(d, (perDay.get(d) ?? 0) + 1);
  const lastDue = addDays(R.deadline, -DUE_DAYS[h]);
  let total = 0;
  let sessions = 0;
  for (const day of [...new Set(baseDays)].sort()) {
    if (day > lastDue) break;
    sessions += 1;
    total += perDay.get(day) ?? 0;
    if (total >= R.target && sessions >= R.minSessions) return day;
  }
  return today >= R.deadline ? lastDue : null;
}

/** What a horizon's record says so far, for the strip on the page. */
export type AccelHorizonTally = {
  h: Horizon;
  graded: number;
  jumps: number;
  drops: number;
  jumpRate: number | null;
  dropRate: number | null;
  avg: number | null;
  baseJumpRate: number | null;
  baseDropRate: number | null;
  baseAvg: number | null;
  baseN: number;
  judgement: Judgement | null;
};

export type AccelTally = { id: AccelArm; label: string; written: number; stocks: number; sessions: number; horizons: AccelHorizonTally[]; verdictLabel: string };

export type AccelStoredOutcome = { h20?: Outcome | { noPrice: true }; h60?: Outcome | { noPrice: true } };

const isOutcome = (o: unknown): o is Outcome => !!o && typeof o === "object" && typeof (o as Outcome).ret === "number";

/** A horizon's numbers from the stored flags and base rows. */
export function horizonTally(h: Horizon, flags: Array<{ outcome: AccelStoredOutcome | null }>, base: Array<{ agg: GrowthBaseAggregate | null }>, judgement: Judgement | null): AccelHorizonTally {
  const key = h === 20 ? "h20" : "h60";
  const outs = flags.map((f) => f.outcome?.[key]).filter(isOutcome);
  const n = outs.length;
  const jumps = outs.filter((o) => o.jump).length;
  const drops = outs.filter((o) => o.drop).length;
  let bn = 0;
  let bj = 0;
  let bd = 0;
  let bs = 0;
  for (const b of base) {
    if (!b.agg) continue;
    bn += b.agg.n;
    bj += b.agg.jumps;
    bd += b.agg.drops;
    bs += b.agg.sum;
  }
  return {
    h,
    graded: n,
    jumps,
    drops,
    jumpRate: n ? jumps / n : null,
    dropRate: n ? drops / n : null,
    avg: n ? outs.reduce((s, o) => s + o.ret, 0) / n : null,
    baseJumpRate: bn ? bj / bn : null,
    baseDropRate: bn ? bd / bn : null,
    baseAvg: bn ? bs / bn : null,
    baseN: bn,
    judgement,
  };
}

const VERDICT_WORDS: Record<Judgement["verdict"], string> = { PASS: "passed", "NO EDGE": "no edge", VOID: "void" };

/** "Too few to tell (12 of 200 graded at 60 sessions)" until judged; then the judged words for each horizon. */
export function accelVerdictLabel(horizons: AccelHorizonTally[]): string {
  const p = horizons.find((x) => x.h === ACCEL_RULE.primary);
  const s = horizons.find((x) => x.h !== ACCEL_RULE.primary);
  const part = (t: AccelHorizonTally | undefined) => (!t ? "–" : t.judgement ? `${VERDICT_WORDS[t.judgement.verdict]} at ${t.h} sessions` : `too few to tell (${t.graded} of ${ACCEL_RULE.target} graded at ${t.h} sessions)`);
  return `${part(p)}; ${part(s)}`;
}
