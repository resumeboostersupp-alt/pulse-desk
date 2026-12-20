// The guard library, part 4: named guards run over a batch before the write (pipeline4). Pure. A guard is a name and a
// check; a row that fails any guard is turned away with "guard <name>: <why>" as its reason, the same Sorted shape the
// door uses (ingest/door.ts), so guards.server.ts keeps it in ingest_quarantine and Data status counts it by guard.
// The rules here are the ones past bad rows needed (tabs17's by-hand list); each has a failing-first test built from
// the real row in guards.test.ts.
import type { Bad, Sorted } from "../ingest/door.ts";
import { figureProblem, type FigureKind } from "./figures.ts";
import { stepProblem, type SplitLike } from "./jumps.ts";

export type GuardContext = { now: number };
export type Guard<Row> = { id: string; check: (row: Row, ctx: GuardContext) => string | null };

export const GUARD_PREFIX = "guard ";

/** "guard share-count: shares below 10000 shares" → "share-count"; null for a reason no guard gave (the door's own). */
export function guardOf(reason: string): string | null {
  if (!reason.startsWith(GUARD_PREFIX)) return null;
  const i = reason.indexOf(":", GUARD_PREFIX.length);
  return i > 0 ? reason.slice(GUARD_PREFIX.length, i) : null;
}

/** The first failing guard of a row, as a reason, or null. Guards run in the order given. */
export function guardProblem<Row>(guards: ReadonlyArray<Guard<Row>>, row: Row, ctx: GuardContext): string | null {
  for (const g of guards) {
    const why = g.check(row, ctx);
    if (why) return `${GUARD_PREFIX}${g.id}: ${why}`;
  }
  return null;
}

/** Rows that pass every guard and rows turned away with their reason, in the given order. */
export function runGuards<Row>(guards: ReadonlyArray<Guard<Row>>, rows: readonly Row[], ctx: GuardContext): Sorted<Row> {
  const good: Row[] = [];
  const bad: Array<Bad<Row>> = [];
  for (const row of rows) {
    const reason = guardProblem(guards, row, ctx);
    if (reason) bad.push({ row, reason });
    else good.push(row);
  }
  return { good, bad };
}

/** Turned-away rows counted by guard, most first (Data status; reasons no guard gave count under "door"). */
export function countByGuard(reasons: ReadonlyArray<{ reason: string; n: number }>): Array<{ guard: string; n: number }> {
  const by = new Map<string, number>();
  for (const r of reasons) {
    const g = guardOf(r.reason) ?? "door";
    by.set(g, (by.get(g) ?? 0) + r.n);
  }
  return [...by].map(([guard, n]) => ({ guard, n })).sort((a, b) => b.n - a.n || a.guard.localeCompare(b.guard));
}

/** A guard over one field of a row by figure kind. */
export function figureGuard<Row>(id: string, kind: FigureKind, pick: (r: Row) => unknown, name?: string): Guard<Row> {
  return { id, check: (r, ctx) => figureProblem(kind, pick(r), ctx, name ?? kind) };
}

// ---------------------------------------------------------------- filed share counts (SEC company facts)

export type FiledShares = { symbol: string; value: number; asOf: string; basis?: string };

/**
 * A filed share count before it is kept: a plausible whole count (FBYD's cover page read 10 shares, and the squeeze
 * watch showed 26,529,560% short), and a step from the count kept before that a split explains, unless this read
 * confirms the count held last time.
 */
export function filedSharesGuards(prev: { value: number; asOf: string } | null, splits: readonly SplitLike[], held: number | null = null): Array<Guard<FiledShares>> {
  return [
    { id: "share-count", check: (r, ctx) => figureProblem("share-count", r.value, ctx, "shares") },
    { id: "share-step", check: (r) => stepProblem({ kind: "share-count", prev: prev ? { value: prev.value, day: prev.asOf } : null, next: { value: r.value, day: r.asOf }, splits, held, name: "shares" }) },
  ];
}

// ---------------------------------------------------------------- dividend rows (the Dividends table)

/** The fields of a Dividends row the guards read (dividends.ts DivRow). Yields are fractions; raisePct is a fraction. */
export type DividendFigures = { s: string; yT: number | null; yF: number | null; ttm: number; fwd: number | null; special: number; raisePct: number | null; lastAmt?: number | null };

/** A forward yield this high is where a misread special shows; below it, a doubled rate is a real (if rare) raise. */
export const DIV_HIGH_YIELD = 0.08;
/** The forward rate may not be more than this many times the past year's regular payments without a special read as regular. */
export const DIV_FWD_OVER_REGULAR = 2.5;
/** A "last raise" above this fraction (+500%) on a high forward yield is a special read as a regular payment. */
export const DIV_RAISE_MAX = 5;

/**
 * tabs17, RLI 2026-12-20: a $3.00 year-end special read as the regular payment made the forward rate 4 x $3.18 (20.9%
 * on a $60.85 close, against 5.8% on the past year) and "last raise +1,667%". Either sign alone is possible; on a
 * forward yield above 8% together with a forward rate 2.5x the year's regular payments, or a raise over +500%, the row
 * is held back until a read explains it.
 */
export const DIVIDEND_GUARDS: ReadonlyArray<Guard<DividendFigures>> = [
  { id: "yield", check: (r, ctx) => figureProblem("yield", r.yF, ctx, "forward yield") ?? figureProblem("yield", r.yT, ctx, "trailing yield") },
  {
    id: "special-as-regular",
    check: (r) => {
      if (r.yF == null || !(r.yF > DIV_HIGH_YIELD) || r.fwd == null) return null;
      const regular = r.ttm - (r.special ?? 0);
      // Stable words (the quarantine groups by reason); the figures are in the kept sample row.
      if (regular > 0 && r.fwd > DIV_FWD_OVER_REGULAR * regular) return `forward rate over ${DIV_FWD_OVER_REGULAR}x the past year's regular payments on a forward yield above ${DIV_HIGH_YIELD * 100}%: a special read as regular`;
      if (r.raisePct != null && r.raisePct > DIV_RAISE_MAX) return `last raise over +${DIV_RAISE_MAX * 100}% on a forward yield above ${DIV_HIGH_YIELD * 100}%: a special read as regular`;
      return null;
    },
  },
];
