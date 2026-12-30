// The forward record of "Best bets right now" (bestbets stage B, owner 2026-12-12: "We need the best bets and the
// reason why"): what is written down each day, how a written row is graded when its bet settles, and what each reason's
// record may say. Pure: no database, no network. The rules here are the ones registered in research/register.json
// (family bestbets-2026-12-12, five entries, one per reason) BEFORE any row was written; a changed rule is a new entry.
//
//   written    once per UTC day, the list's top BEST_TOP_N rows as shown (estimates kind "best-bet"; never edited);
//   unit       a row's FIRST appearance (the same outcome, side and reason listed again on a later day is written but
//              not counted again);
//   graded     from bet_results once every leg has a stored result; a leg with no result 30 days after the close voids
//              the row (left out and counted);
//   result     per share after fees, by reason:
//                lock-in        what the two legs paid together less what the pair cost; a "hit" paid at least $1;
//                outside-view,
//                model-flag,
//                divergence     (1 if the listed side won, else 0) less its cost with the fee; a "hit" won;
//                price-saving   what the cheaper listing returned less what the dearer one returned: the saving when
//                               the two settled the same way; a "hit" is the two settling the same way;
//   Brier      where the reason implies a chance (outside view, model flag): the implied chance against the outcome,
//              beside the same score for the price paid.
import type { BestBet, BestBetsPart, ReasonType, VenueId } from "./best-bets.ts";
import { BEST_BETS_RULE, REASON_LABEL } from "./best-bets.ts";
import { bhPass, groupedMean, pAbove } from "./bet-value.ts";
import { isLateRow, type StartState } from "./game-start.ts";

export const BEST_KIND = "best-bet";
/** The first UTC day a row may be written. Registered 2026-12-12; the recorder ships after the entries. */
export const BEST_RECORD_FROM = "2026-12-13";
export const BEST_TOP_N = 20;
export const BEST_SNAPSHOT_HOUR_UTC = 14;
export const BEST_JUDGE_ON = "2027-06-30";
/** Rows count toward the verdict when their bets closed by this day. */
export const BEST_CLOSED_BY = "2027-06-15";
export const BEST_DONE_KEY = "best-bets-done";
export const BEST_FAMILY = "bestbets-2026-12-12";

export const BEST_TESTS: Record<ReasonType, string> = Object.freeze({
  "lock-in": "2026-12-12-bestbets-lockin-forward",
  "outside-view": "2026-12-12-bestbets-outside-forward",
  "model-flag": "2026-12-12-bestbets-model-forward",
  "price-saving": "2026-12-12-bestbets-saving-forward",
  divergence: "2026-12-12-bestbets-divergence-forward",
});

/** The bars, fixed with the register entries. "arithmetic" reasons claim no forecast; "forecast" reasons do. */
export const BEST_BARS = Object.freeze({
  /** Lock-ins and price savings: the share of graded first rows that held has a Wilson 95% lower bound at or above this. */
  arithmetic: { minGraded: 30, wilsonLow: 0.9 },
  /** Outside-view gaps, model flags, divergences: mean result per share above zero by this many grouped standard errors, overall and in each half. */
  forecast: { minGraded: 200, minDatesPerHalf: 30, t: 2, bhQ: 0.1 },
});
const FORECAST: readonly ReasonType[] = ["outside-view", "model-flag", "divergence"];
export const isForecast = (t: ReasonType) => FORECAST.includes(t);

export type PickLeg = { venue: VenueId; id: string; side: "yes" | "no"; price: number; fee: number; cost: number; /** algo28: when this price was read; absent in rows written before it. */ quoteAt?: string | null };
export type BestPickDetail = {
  v: 1;
  testId: string;
  reason: ReasonType;
  /** A model lean (the reference's own range reaches the price): written and reported, never part of the model-flag verdict. */
  lean: boolean;
  rank: number;
  name: string;
  legs: PickLeg[];
  /** What the row costs per share (both legs for a lock-in), fees included. */
  cost: number;
  /** The listed side's chance according to the reason, where it implies one. */
  implied: number | null;
  /** The same side's listing on the other exchange, for a price saving. */
  other: { venue: VenueId; id: string; cost: number; quoteAt?: string | null } | null;
  /** False for a row with no single listing to settle (a kept set on one exchange): written, never graded. */
  gradable: boolean;
  stale: boolean;
  closesAt: string | null;
  sentence: string;
  /** Which order the list was made under (best-bets.ts BEST_ORDER, register 2026-12-30-kpm5-cheap-yes-below); absent: the first order. */
  order?: number;
};
export type BestPickInsert = { subject: string; slot: string; due: string; quoted: number | null; detail: BestPickDetail };

const legOf = (l: BestBet["leg"]): PickLeg => ({ venue: l.venue, id: l.id, side: l.side, price: l.price, fee: l.fee, cost: l.cost, quoteAt: l.quoteAt });

/** The UTC day to write, or null: on or after the start day, at or after 14:00 UTC, and not already written. */
export function bestSnapshotDue(now: number, doneDay: string | null): string | null {
  const d = new Date(now);
  const day = d.toISOString().slice(0, 10);
  if (day < BEST_RECORD_FROM || doneDay === day || d.getUTCHours() < BEST_SNAPSHOT_HOUR_UTC) return null;
  return day;
}

/** The rows to write for a day: the list's top rows exactly as shown, in its order. */
export function bestPickRows(part: BestBetsPart, day: string, now: number): BestPickInsert[] {
  return part.rows.slice(0, BEST_TOP_N).map((r) => {
    const legs = [legOf(r.leg), ...(r.second ? [legOf(r.second)] : [])];
    const gradable = legs.every((l) => l.id !== "") && (r.reason.type !== "price-saving" || !!r.other?.id);
    const where = gradable ? legs.map((l) => `${l.venue}:${l.id}:${l.side}`).join("+") : `set:${r.key}`;
    return {
      subject: `best:${r.reason.type}${r.lean ? ":lean" : ""}:${where}`,
      slot: day,
      due: r.closesAt ?? new Date(now + 30 * 86400_000).toISOString(),
      // A kept set's leg carries the set's whole outlay in dollars (25137.9 was written here): the price column holds a
      // one-share price only, so a set row writes none; its cost stays in detail.cost (dataaudit2 W7, debug2 B5).
      quoted: gradable && r.leg.price > 0 && r.leg.price < 1 ? r.leg.price : null,
      detail: { v: 1, testId: BEST_TESTS[r.reason.type], reason: r.reason.type, lean: !!r.lean, rank: r.rank, name: r.name, legs, cost: r.cost, implied: r.implied ?? null, other: r.other?.id ? { venue: r.other.venue, id: r.other.id, cost: r.other.cost, quoteAt: r.other.quoteAt ?? null } : null, gradable, stale: r.stale, closesAt: r.closesAt, sentence: r.reason.sentence, ...(part.order ? { order: part.order } : {}) },
    };
  });
}

/** The listings whose results a written row needs. */
export function legsToGrade(d: BestPickDetail): Array<{ venue: VenueId; id: string }> {
  if (!d.gradable) return [];
  return [...d.legs.map((l) => ({ venue: l.venue, id: l.id })), ...(d.reason === "price-saving" && d.other ? [{ venue: d.other.venue, id: d.other.id }] : [])];
}

export type BestOutcome = { hit: boolean; result: number; paid: number; won?: boolean; same?: boolean; brier?: number | null; brierPrice?: number | null };
export type Graded = { state: "wait" } | { state: "void"; reason: string } | { state: "graded"; outcome: BestOutcome };

/**
 * One written row against the stored results. `yes(venue, id)` is true or false once the listing settled, null when the
 * exchange voided it, undefined while no result is stored. `late` is 30 days past the close with a leg still unanswered.
 */
export function gradeBestPick(d: BestPickDetail, yes: (venue: VenueId, id: string) => boolean | null | undefined, late: boolean): Graded {
  if (!d.gradable) return late ? { state: "void", reason: "a set with no single listing to settle" } : { state: "wait" };
  const need = legsToGrade(d).map((l) => yes(l.venue, l.id));
  if (need.some((x) => x === null)) return { state: "void", reason: "a leg was voided by its exchange" };
  if (need.some((x) => x === undefined)) return late ? { state: "void", reason: "no result stored 30 days after the close" } : { state: "wait" };
  const won = (l: { venue: VenueId; id: string; side: "yes" | "no" }) => (l.side === "yes") === (yes(l.venue, l.id) === true);
  const first = d.legs[0];
  if (d.reason === "lock-in") {
    const paid = d.legs.reduce((s, l) => s + (won(l) ? 1 : 0), 0);
    return { state: "graded", outcome: { hit: paid >= 1, result: paid - d.cost, paid } };
  }
  if (d.reason === "price-saving" && d.other) {
    const mine = won(first) ? 1 : 0;
    const theirs = won({ venue: d.other.venue, id: d.other.id, side: first.side }) ? 1 : 0;
    return { state: "graded", outcome: { hit: mine === theirs, same: mine === theirs, won: mine === 1, result: mine - d.cost - (theirs - d.other.cost), paid: mine } };
  }
  const w = won(first);
  const o = w ? 1 : 0;
  return { state: "graded", outcome: { hit: w, won: w, result: o - d.cost, paid: o, brier: d.implied == null ? null : (d.implied - o) ** 2, brierPrice: (first.price - o) ** 2 } };
}

// ------------------------------------------------------------------ the record

export type BestRecordRow = { subject: string; slot: string; detail: BestPickDetail; first: boolean; graded: boolean; void: boolean; outcome: BestOutcome | null; /** The UTC day the row was graded (dataaudit9 stage B); null before grading or when not read. */ gradedOn?: string | null; /** algo27: where the row's games stood when it was written; null when none of its bets is a game. */ start?: StartState | null };
export type ReasonRecord = {
  type: ReasonType;
  testId: string;
  /** collecting until the judge date; then the registered verdict. */
  state: "collecting" | "passed" | "no edge" | "too few";
  judgeOn: string;
  written: number;
  first: number;
  graded: number;
  voided: number;
  hits: number;
  hitRate: number | null;
  /** Mean result per share after fees over graded first rows, with its standard error grouped by close date. */
  mean: number | null;
  se: number | null;
  closeDates: number;
  /** Mean Brier score of the reason's implied chance, and of the price paid, on the same rows. */
  brier: number | null;
  brierPrice: number | null;
  brierN: number;
  /** Model leans, reported beside the flags and never in their verdict. */
  leans: { first: number; graded: number; hits: number; mean: number | null } | null;
  /** Rows written since cheap Yes bets went last in their reason, kept apart from the rest; null while there are none. */
  reordered: { first: number; graded: number; mean: number | null; meanBefore: number | null; gradedBefore: number } | null;
  /** algo27: first rows on games not shown to be written over an hour before the start; once judged, the same reading without them. It decides nothing. */
  late?: { first: number; without: { state: ReasonRecord["state"]; graded: number; mean: number | null } | null };
  /** "Bets listed for this reason have so far…" */
  line: string;
};

const wilsonLow = (k: number, n: number, z = 1.96): number => {
  if (!n) return 0;
  const p = k / n;
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
};
const c1 = (x: number) => `${x < 0 ? "−" : "+"}${(Math.abs(x) * 100).toFixed(1)}¢`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const day10 = (iso: string | null) => (iso ?? "").slice(0, 10) || "no close";
const HIT_WORD: Record<ReasonType, string> = { "lock-in": "paid at least $1", "outside-view": "won", "model-flag": "won", "price-saving": "settled the same way on both exchanges", divergence: "won" };

type Unit = { v: number; q: string; hit: boolean; o: BestOutcome };
/** Graded on or before the judge day. A row read without its grading day is kept only when it was graded (older callers). */
export const gradedByJudgeDay = (r: Pick<BestRecordRow, "graded" | "gradedOn">): boolean => r.graded && (r.gradedOn == null ? true : r.gradedOn <= BEST_JUDGE_ON);
const unitsOf = (rows: readonly BestRecordRow[]): Unit[] => rows.filter((r) => r.first && r.graded && !r.void && r.outcome).map((r) => ({ v: (r.outcome as BestOutcome).result, q: day10(r.detail.closesAt), hit: (r.outcome as BestOutcome).hit, o: r.outcome as BestOutcome }));

/** The registered verdict of one reason on its graded first rows. Forecast reasons also need the family's BH step (reasonRecords applies it). */
export function judgeReason(type: ReasonType, units: ReadonlyArray<{ v: number; q: string; hit: boolean }>): { state: "passed" | "no edge" | "too few"; p: number } {
  const n = units.length;
  if (!isForecast(type)) {
    if (n < BEST_BARS.arithmetic.minGraded) return { state: "too few", p: 1 };
    const mean = units.reduce((s, u) => s + u.v, 0) / n;
    return { state: wilsonLow(units.filter((u) => u.hit).length, n) >= BEST_BARS.arithmetic.wilsonLow && mean > 0 ? "passed" : "no edge", p: 1 };
  }
  const bar = BEST_BARS.forecast;
  const dates = [...new Set(units.map((u) => u.q))].sort();
  const mid = dates[Math.floor(dates.length / 2)];
  const early = units.filter((u) => u.q < mid);
  const late = units.filter((u) => u.q >= mid);
  if (n < bar.minGraded || new Set(early.map((u) => u.q)).size < bar.minDatesPerHalf || new Set(late.map((u) => u.q)).size < bar.minDatesPerHalf) return { state: "too few", p: 1 };
  const t = (xs: ReadonlyArray<{ v: number; q: string }>) => {
    const g = groupedMean(xs.map((x) => ({ v: x.v, q: x.q })));
    return g.se > 0 ? g.mean / g.se : 0;
  };
  const all = t(units);
  return { state: all >= bar.t && t(early) >= bar.t && t(late) >= bar.t ? "passed" : "no edge", p: pAbove(all) };
}

/** Each reason's record from the written rows. `today` (YYYY-MM-DD, UTC) decides whether the verdict is due. */
export function reasonRecords(rows: readonly BestRecordRow[], today: string): ReasonRecord[] {
  const due = today >= BEST_JUDGE_ON;
  const out = BEST_BETS_RULE.order.map((type): ReasonRecord & { p: number } => {
    const mine = rows.filter((r) => r.detail.reason === type && r.slot >= BEST_RECORD_FROM);
    const main = mine.filter((r) => !r.detail.lean);
    const leanRows = mine.filter((r) => r.detail.lean);
    const units = unitsOf(main);
    const g = groupedMean(units.map((u) => ({ v: u.v, q: u.q })));
    const hits = units.filter((u) => u.hit).length;
    const br = units.filter((u) => u.o.brier != null && u.o.brierPrice != null);
    const leanUnits = unitsOf(leanRows);
    const current = main.filter((r) => (r.detail.order ?? 1) >= 2);
    const [after, before] = [unitsOf(current), unitsOf(main.filter((r) => (r.detail.order ?? 1) < 2))];
    const meanOf = (xs: readonly Unit[]) => (xs.length ? xs.reduce((s, u) => s + u.v, 0) / xs.length : null);
    // dataaudit9 stage B: "first rows whose bets closed by 2027-06-15 and were graded by the judge date". A row graded after
    // BEST_JUDGE_ON (results can arrive up to 30 days late) no longer joins a verdict already due.
    const judged = due ? judgeReason(type, unitsOf(main.filter((r) => day10(r.detail.closesAt) <= BEST_CLOSED_BY && gradedByJudgeDay(r)))) : null;
    const rec = {
      type,
      testId: BEST_TESTS[type],
      state: judged?.state ?? ("collecting" as const),
      p: judged?.p ?? 1,
      judgeOn: BEST_JUDGE_ON,
      written: main.length,
      first: main.filter((r) => r.first).length,
      graded: units.length,
      voided: main.filter((r) => r.first && r.void).length,
      hits,
      hitRate: units.length ? hits / units.length : null,
      mean: units.length ? g.mean : null,
      se: units.length && g.groups >= 2 ? g.se : null,
      closeDates: g.groups,
      brier: br.length ? br.reduce((s, u) => s + (u.o.brier as number), 0) / br.length : null,
      brierPrice: br.length ? br.reduce((s, u) => s + (u.o.brierPrice as number), 0) / br.length : null,
      brierN: br.length,
      leans: type === "model-flag" ? { first: leanRows.filter((r) => r.first).length, graded: leanUnits.length, hits: leanUnits.filter((u) => u.hit).length, mean: leanUnits.length ? leanUnits.reduce((s, u) => s + u.v, 0) / leanUnits.length : null } : null,
      reordered: current.length ? { first: current.filter((r) => r.first).length, graded: after.length, mean: meanOf(after), meanBefore: meanOf(before), gradedBefore: before.length } : null,
      line: "",
    };
    return rec;
  });
  // The family's multiple-testing step: a forecast reason passes only if its p also survives Benjamini-Hochberg across the three.
  if (due) {
    const fc = out.filter((r) => isForecast(r.type));
    const keep = bhPass(fc.map((r) => (r.state === "too few" ? 1 : r.p)), BEST_BARS.forecast.bhQ);
    fc.forEach((r, i) => {
      if (r.state === "passed" && !keep[i]) r.state = "no edge";
    });
  }
  // algo27 (register 2026-12-30-algo27-prices-during-games, rule 6): the verdicts above are on every row, as registered. Beside
  // them, once judged, the whole reading is made once more without the late games' rows; a later listing never takes a first one's place.
  const again = due && rows.some((r) => isLateRow(r.start)) ? new Map(reasonRecords(rows.filter((r) => !isLateRow(r.start)), today).map((r) => [r.type, r])) : null;
  return out.map(({ p: _p, ...r }) => {
    const first = rows.filter((x) => x.first && !x.detail.lean && x.detail.reason === r.type && x.slot >= BEST_RECORD_FROM && isLateRow(x.start)).length;
    const w = again?.get(r.type);
    const rec = first ? { ...r, late: { first, without: w ? { state: w.state, graded: w.graded, mean: w.mean } : null } } : r;
    return { ...rec, line: recordLine(rec) + lateLine(rec.late) };
  });
}

const STATE_WORDS: Record<ReasonRecord["state"], string> = { collecting: "still collecting", passed: "it passes", "no edge": "it does not pass", "too few": "too few to tell" };
function lateLine(l: ReasonRecord["late"]): string {
  if (!l) return "";
  const head = ` ${l.first} of the first listings ${l.first === 1 ? "is" : "are"} on games and not shown to be written over an hour before the start.`;
  return l.without ? `${head} Read again without ${l.first === 1 ? "it" : "them"}, which decides nothing: ${STATE_WORDS[l.without.state]}${l.without.graded && l.without.mean != null ? `, ${c1(l.without.mean)} a share on ${l.without.graded} settled` : ""}.` : head;
}

/** The sentence a row and the page carry: what rows listed for this reason have done so far, and when it is judged. */
export function recordLine(r: Omit<ReasonRecord, "line">): string {
  const what = REASON_LABEL[r.type].toLowerCase();
  const judged = r.state === "collecting" ? `Judged once on ${r.judgeOn}; until then this is a description, not a verdict.` : r.state === "passed" ? `Its registered test passed on ${r.judgeOn}.` : r.state === "no edge" ? `Its registered test did not pass on ${r.judgeOn}.` : `Too few settled by ${r.judgeOn} to tell.`;
  const lean = r.leans && r.leans.first > 0 ? ` Model leans, kept apart: ${r.leans.first} written, ${r.leans.graded} settled${r.leans.graded ? `, ${r.leans.hits} won, ${c1(r.leans.mean as number)} a share` : ""}.` : "";
  if (r.first === 0) return `No row listed for this reason (${what}) has been written down yet; the daily record starts ${BEST_RECORD_FROM}.${lean} ${judged}`;
  // The two orders are never pooled without saying so (register 2026-12-30-kpm5-cheap-yes-below).
  const o = r.reordered;
  const part = (n: number, mean: number | null) => `${n} settled${n && mean != null ? `, ${c1(mean)} a share` : ""}`;
  const orders = o ? ` These figures pool two orders of the list. Since cheap Yes bets go last: ${o.first} written down, ${part(o.graded, o.mean)}. Before: ${r.first - o.first} written down, ${part(o.gradedBefore, o.meanBefore)}.` : "";
  const head = `Bets listed for this reason have so far: ${r.first} written down (first listings; ${r.written} with repeats)`;
  if (r.graded === 0) return `${head}, none settled yet${r.voided ? `, ${r.voided} voided` : ""}.${orders}${lean} ${judged}`;
  const se = r.se != null ? ` (± ${(r.se * 100).toFixed(1)}¢ standard error over ${r.closeDates} close dates)` : " (too few close dates for a standard error)";
  const brier = r.brierN > 0 ? ` Brier score of the implied chance ${(r.brier as number).toFixed(3)} against ${(r.brierPrice as number).toFixed(3)} for the price paid, on ${r.brierN} (lower is better).` : "";
  return `${head}, ${r.graded} settled${r.voided ? `, ${r.voided} voided` : ""}: ${r.hits} ${HIT_WORD[r.type]} (${pct(r.hitRate as number)}), ${c1(r.mean as number)} a share after fees${se}.${brier}${orders}${lean} ${judged}`;
}

/** The badge a row may carry for its reason's record. */
export function badgeOf(state: ReasonRecord["state"]): "Untested" | "Passed" | "Did not pass" | "Too few to tell" {
  return state === "passed" ? "Passed" : state === "no edge" ? "Did not pass" : state === "too few" ? "Too few to tell" : "Untested";
}
