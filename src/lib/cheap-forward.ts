// The forward record for the "Under $10" section (register 2026-12-02-cheap-stock-jump).
//
// Pure: no network, no database. cheap-forward.server.ts writes each session's
// flagged stocks and the whole cheap group before any outcome exists, grades them
// once 20 later sessions are known, and hands the graded rows here to be counted.
//
// The forward test is decided at 300 flagged stock-days over at least 60 sessions,
// or on 2027-06-30, whichever comes first; VOID under 100. Same outcome, base rate
// and bar as the history test: the jump rate must beat the base by 2.3 standard
// errors from month blocks, and the average 20-session return must not trail the
// base's by more than one standard error. It is judged once.
//
// STOCKS THAT STOP TRADING (fixed 2026-12-05, before any forward row was old enough to grade):
// cheap stocks are the ones that get delisted, so leaving them out flatters the record
// (survivorship). The same two cases as the exploder forward test's gradeMember:
// - "s", stopped: the price series carries the flag day but ends early. Once the market has had
//   20 sessions after the flag day and the stock's last bar is STOP_GAP or more sessions behind
//   the market's, it is graded on the closes it has: a jump or a fall if any of them reached
//   +30% or -30%, and the return to its last close. Applies to flags and to the base alike.
// - "n", vanished: no price series at all, still, when the row is given up (GIVE_UP_DAYS). A
//   flag in that state is counted as a 30% fall with a -100% return instead of being dropped.
//   (A base member with no series is still counted as missing: the base is graded at 20
//   sessions, when a missing series may be a failed request, and counting those as falls would
//   be wrong in the other direction. This can only make the flags look worse than the base.)
import { CHEAP_RULE, compareCells, monthCells, mulberry32, outcomeFrom, type ArmId, type Cell, type Comparison, type Obs, type Outcome } from "./cheap-screen.ts";
import { sessionsBetween } from "./nyse-calendar.ts";

export const FORWARD_KINDS: Record<ArmId, string> = { A: "cheap-a", B: "cheap-b" };
export const BASE_KIND = "cheap-base";
/** Seed for the forward bootstrap, fixed with the register entry. */
export const FORWARD_SEED = 20261202;
/** Twenty sessions fit in 35 calendar days with weekends and holidays. */
export const DUE_DAYS = 35;
/** A row still without 20 later closes this long after its day is closed as "no price". */
export const GIVE_UP_DAYS = 120;

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** When a row written on `day` is first worth grading. */
export const dueAtFor = (day: string): string => `${addDays(day, DUE_DAYS)}T21:30:00.000Z`;

/** True once a row has waited long enough that a missing price will not come. */
export const givenUp = (day: string, now: Date): boolean => now.getTime() > Date.parse(`${addDays(day, GIVE_UP_DAYS)}T00:00:00Z`);

/** The closes strictly after `day`, from a dated series. */
export function closesAfter(series: { days: string[]; closes: number[] } | undefined, day: string): number[] {
  if (!series) return [];
  const out: number[] = [];
  series.days.forEach((d, k) => {
    if (d > day) out.push(series.closes[k]);
  });
  return out;
}

/**
 * The flag-day close to grade against, taken from the same series as the later
 * closes. Yahoo re-adjusts a whole series after a split, and cheap stocks
 * reverse-split often: a 1-for-10 split after the flag would make the stored
 * close look 90% lower than the later closes and record a false jump. So the
 * stored close is used only to show the row; grading uses the series' own close
 * on that day, and waits (null) when the series does not carry that day.
 */
export function closeOn(series: { days: string[]; closes: number[] } | undefined, day: string): number | null {
  if (!series) return null;
  const k = series.days.indexOf(day);
  return k >= 0 ? series.closes[k] : null;
}

/** An outcome, with how it was reached when the stock did not trade all 20 sessions: s = stopped trading, graded on its last close; n = vanished, counted as a fall. */
export type ForwardOutcome = Outcome & { status?: "s" | "n" };

/** A stock whose last bar is this many sessions or more behind the market's is read as having stopped trading. */
export const STOP_GAP = 5;

/**
 * The outcome from one dated series, or null to wait. With 20 later closes it is the ordinary
 * outcome. With fewer, it is graded as stopped ("s") once `marketLast` (the newest session the
 * market has closed) is 20 or more sessions after `day` and the series ends STOP_GAP or more
 * sessions before it; otherwise the stock may only be lagging or halted, and it waits.
 */
export function gradeSeries(series: { days: string[]; closes: number[] } | undefined, day: string, marketLast: string | null = null): ForwardOutcome | null {
  const own = closeOn(series, day);
  if (own == null || !series || !(own > 0)) return null;
  const after = closesAfter(series, day);
  const full = outcomeFrom(own, after);
  if (full) return full;
  if (!marketLast || sessionsBetween(day, marketLast) < CHEAP_RULE.horizon) return null;
  const lastDay = series.days[series.days.length - 1];
  if (sessionsBetween(lastDay, marketLast) < STOP_GAP) return null;
  let jump = false;
  let drop = false;
  for (const c of after) {
    if (c >= own * (1 + CHEAP_RULE.jump)) jump = true;
    if (c <= own * (1 - CHEAP_RULE.drop)) drop = true;
  }
  return { jump, drop, ret: (after.at(-1) ?? own) / own - 1, status: "s" };
}

/** A flag whose stock has no price series at all when it is given up: counted as a fall to nothing. */
export const VANISHED: ForwardOutcome = { jump: false, drop: true, ret: -1, status: "n" };

/** One flagged stock's outcome, or null to wait. `close` is the stored flag-day close, kept for the record only. `marketLast` is the newest closed session, for grading a stock that stopped trading. */
export function gradeFlag(day: string, close: number, series: { days: string[]; closes: number[] } | undefined, marketLast: string | null = null): ForwardOutcome | null {
  void close;
  return gradeSeries(series, day, marketLast);
}

export type BaseAggregate = { n: number; jumps: number; drops: number; sum: number; rets: number[]; missing: number; /** Members graded on their last close because they stopped trading. Absent on rows graded before 2026-12-05. */ stopped?: number };

/**
 * The whole cheap group on one day, graded: null until the market has had 20
 * sessions after `day` (judged by the longest series among the members).
 * Members with no later prices are counted as missing, not as outcomes.
 */
export function gradeBase(day: string, members: Array<[symbol: string, close: number]>, series: Map<string, { days: string[]; closes: number[] }>, marketLast: string | null = null): BaseAggregate | null {
  let longest = 0;
  for (const [symbol] of members) longest = Math.max(longest, closesAfter(series.get(symbol), day).length);
  if (longest < CHEAP_RULE.horizon) return null;
  // The market's newest session: the caller's, or else the newest bar among the members.
  let newest = marketLast;
  if (!newest) for (const [symbol] of members) {
    const d = series.get(symbol)?.days.at(-1);
    if (d && (!newest || d > newest)) newest = d;
  }
  // Same split-safe flag-day close as gradeFlag; a member that stopped trading is graded on its last close.
  const outs = members.map(([symbol]) => gradeSeries(series.get(symbol), day, newest));
  const agg: BaseAggregate = { n: 0, jumps: 0, drops: 0, sum: 0, rets: [], missing: 0, stopped: 0 };
  for (const o of outs) {
    if (!o) {
      agg.missing += 1;
      continue;
    }
    if (o.status === "s") agg.stopped! += 1;
    agg.n += 1;
    if (o.jump) agg.jumps += 1;
    if (o.drop) agg.drops += 1;
    agg.sum += o.ret;
    agg.rets.push(Math.round(o.ret * 1e4) / 1e4);
  }
  return agg;
}

export type FlagRecord = { arm: ArmId; symbol: string; day: string; outcome: ForwardOutcome | null; noPrice?: boolean };
export type BaseRecord = { day: string; agg: BaseAggregate | null };

export type ArmTally = {
  id: ArmId;
  /** Every stock-day written down, graded or not. */
  written: number;
  sessions: number;
  graded: number;
  pending: number;
  noPrice: number;
  /** Graded flags whose stock stopped trading inside the 20 sessions, graded on its last close. */
  stopped: number;
  /** Graded flags whose stock vanished from the price feed, counted as a 30% fall. */
  vanished: number;
  jumps: number;
  drops: number;
  jumpRate: number | null;
  dropRate: number | null;
  avg: number | null;
  median: number | null;
  stocks: number;
  comparison: Comparison | null;
  status: "collecting" | "PASS" | "NO EDGE" | "VOID";
  statusNote: string;
};

export type BaseTally = { days: number; graded: number; n: number; jumps: number; drops: number; jumpRate: number | null; dropRate: number | null; avg: number | null; median: number | null; missing: number; stopped: number };

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function baseTally(base: BaseRecord[]): BaseTally {
  const graded = base.filter((b) => b.agg);
  const n = graded.reduce((s, b) => s + b.agg!.n, 0);
  const jumps = graded.reduce((s, b) => s + b.agg!.jumps, 0);
  const drops = graded.reduce((s, b) => s + b.agg!.drops, 0);
  const sum = graded.reduce((s, b) => s + b.agg!.sum, 0);
  return {
    days: base.length,
    graded: graded.length,
    n,
    jumps,
    drops,
    jumpRate: n ? jumps / n : null,
    dropRate: n ? drops / n : null,
    avg: n ? sum / n : null,
    median: median(graded.flatMap((b) => b.agg!.rets)),
    missing: graded.reduce((s, b) => s + b.agg!.missing, 0),
    stopped: graded.reduce((s, b) => s + (b.agg!.stopped ?? 0), 0),
  };
}

/** Base aggregates summed by calendar month, in the shape the bootstrap reads. */
export function baseCells(base: BaseRecord[]): Map<string, Cell> {
  const out = new Map<string, Cell>();
  for (const b of base) {
    if (!b.agg) continue;
    const m = b.day.slice(0, 7);
    const c = out.get(m) ?? { n: 0, jumps: 0, drops: 0, sum: 0 };
    c.n += b.agg.n;
    c.jumps += b.agg.jumps;
    c.drops += b.agg.drops;
    c.sum += b.agg.sum;
    out.set(m, c);
  }
  return out;
}

/** Whether the forward test is due to be judged, and how. */
export function forwardDecision(graded: number, sessions: number, today: string): { due: boolean; void: boolean; note: string } {
  const R = CHEAP_RULE;
  if (graded >= R.forwardTarget && sessions >= R.forwardMinSessions) return { due: true, void: false, note: `${graded} graded flags over ${sessions} sessions` };
  if (today >= R.forwardDeadline) {
    if (graded < R.forwardVoidUnder) return { due: true, void: true, note: `only ${graded} graded flags by ${R.forwardDeadline}` };
    return { due: true, void: false, note: `deadline ${R.forwardDeadline} reached with ${graded} graded flags` };
  }
  return { due: false, void: false, note: `${graded} of ${R.forwardTarget} graded flags; ${sessions} of ${R.forwardMinSessions} sessions; decided by ${R.forwardDeadline} at the latest` };
}

/**
 * The last flag day the forward test is judged on, so it is judged once and the
 * verdict does not drift as later flags are graded. The first flag day by which
 * 300 graded flags over 60 sessions exist; failing that, once the deadline has
 * passed, the last flag day whose grading was due by the deadline. Null while
 * neither has happened.
 */
export function decisionEnd(obs: Array<{ day: string }>, today: string): string | null {
  const R = CHEAP_RULE;
  const perDay = new Map<string, number>();
  for (const o of obs) perDay.set(o.day, (perDay.get(o.day) ?? 0) + 1);
  let total = 0;
  let sessions = 0;
  const lastDue = addDays(R.forwardDeadline, -DUE_DAYS);
  for (const day of [...perDay.keys()].sort()) {
    if (day > lastDue) break;
    total += perDay.get(day)!;
    sessions += 1;
    if (total >= R.forwardTarget && sessions >= R.forwardMinSessions) return day;
  }
  return today >= R.forwardDeadline ? lastDue : null;
}

/** One arm's forward record against the forward base. */
export function armTally(arm: ArmId, flags: FlagRecord[], base: BaseRecord[], today: string, draws: number = CHEAP_RULE.bootDraws): ArmTally {
  const mine = flags.filter((f) => f.arm === arm);
  const graded = mine.filter((f) => f.outcome);
  const obs: Obs[] = graded.map((f) => ({ symbol: f.symbol, day: f.day, ...f.outcome! }));
  const n = obs.length;
  const jumps = obs.filter((o) => o.jump).length;
  const drops = obs.filter((o) => o.drop).length;
  const sessions = new Set(mine.map((f) => f.day)).size;
  // The test is judged once, on the flags and base days up to the decision day; the tally above keeps counting.
  const end = decisionEnd(obs, today);
  const judged = end ? obs.filter((o) => o.day <= end) : obs;
  const judgedBase = end ? base.filter((b) => b.day <= end) : base;
  const decision = end
    ? forwardDecision(judged.length, new Set(judged.map((o) => o.day)).size, today >= CHEAP_RULE.forwardDeadline ? today : end)
    : forwardDecision(n, new Set(obs.map((o) => o.day)).size, today);
  let comparison: Comparison | null = null;
  let status: ArmTally["status"] = "collecting";
  if (judged.length) comparison = compareCells(monthCells(judged), baseCells(judgedBase), mulberry32(FORWARD_SEED + (arm === "A" ? 1 : 2)), draws);
  if (decision.due) {
    if (decision.void) status = "VOID";
    else {
      const c = comparison;
      const jumpOk = c?.z != null && c.z >= CHEAP_RULE.seBar;
      const returnOk = c?.avg != null && c.baseAvg != null && c.retSe != null && c.avg - c.baseAvg >= -CHEAP_RULE.returnSeSlack * c.retSe;
      status = jumpOk && returnOk ? "PASS" : "NO EDGE";
    }
  }
  return {
    id: arm,
    written: mine.length,
    sessions,
    graded: n,
    pending: mine.filter((f) => !f.outcome && !f.noPrice).length,
    noPrice: mine.filter((f) => f.noPrice).length,
    stopped: graded.filter((f) => f.outcome?.status === "s").length,
    vanished: graded.filter((f) => f.outcome?.status === "n").length,
    jumps,
    drops,
    jumpRate: n ? jumps / n : null,
    dropRate: n ? drops / n : null,
    avg: n ? obs.reduce((s, o) => s + o.ret, 0) / n : null,
    median: median(obs.map((o) => o.ret)),
    // Every stock written down, graded or not, so it counts the same flags as `written` and `sessions`.
    stocks: new Set(mine.map((f) => f.symbol)).size,
    comparison,
    status,
    statusNote: decision.note,
  };
}

/** The candidates worth a volume lookup: any close from $1 to under $10 in the last `window` closes. */
export function cheapCandidates(closes: Map<string, number[]>, window = 45): string[] {
  const out: string[] = [];
  for (const [symbol, list] of closes) {
    const tail = list.slice(-window);
    if (tail.some((c) => c >= CHEAP_RULE.minPrice && c < CHEAP_RULE.maxPrice)) out.push(symbol);
  }
  return out.sort();
}
