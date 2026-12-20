// The guard library, part 1: unit and range rules by figure kind (pipeline4, owner 2026-12-20: "make sure all data is
// accurate and showing correctly"). Pure. Each kind says once what a plausible value of that kind is, in its stored
// unit, so a collector writing a share count, a yield or a chance checks it with the same rule as every other one.
//
// The kinds and their stored units:
//   price       dollars (or the quote currency) a unit, above 0, at most 10 million (BRK.A is about 0.7 million)
//   change      a fraction (0.05 = +5%); -1 is a total loss; above +10 (1,000%) in one step is a unit slip
//   percent     percent points (5 = 5%), -100 to 100,000
//   share-of    a fraction of a whole, 0 to 1 (a stake, a coverage share)
//   short-share short shares over shares out, a fraction; short interest can top 100% of the count, rarely, never 2x
//   share-count shares, a whole number, at least 10,000 (no US listing has fewer: FBYD's cover page read 10) and at most 1e12
//   yield       a fraction a year (0.05 = 5%), 0 to 2 (distribution funds pay over 100% a year; nothing pays 200%)
//   volume      shares or contracts, a whole number, 0 to 1e12
//   chance      odds as a probability, 0 to 1
//   day         YYYY-MM-DD, a real date, not after today (UTC)
//   time        an instant, not more than 10 minutes in the future (clock skew)
import type { FieldRule } from "../ingest/door.ts";
import { fieldProblem } from "../ingest/door.ts";

export type FigureKind = "price" | "change" | "percent" | "share-of" | "short-share" | "share-count" | "yield" | "volume" | "chance" | "day" | "time";

/** The smallest share count a US listing can have: listing rules ask for a million publicly held shares; 10,000 leaves room for a deep reverse split. */
export const MIN_SHARE_COUNT = 10_000;

/** Each kind's rule, in the door's own rule language (ingest/door.ts), so the door and the guards read one rule set. */
export const FIGURE_RULES: Readonly<Record<FigureKind, FieldRule>> = {
  price: { type: "number", above: 0, max: 10_000_000, unit: "dollars" },
  change: { type: "number", min: -1, max: 10, unit: "as a fraction" },
  percent: { type: "number", min: -100, max: 100_000, unit: "percent points" },
  "share-of": { type: "number", min: 0, max: 1, unit: "as a fraction" },
  "short-share": { type: "number", min: 0, max: 2, unit: "as a fraction of shares out" },
  "share-count": { type: "number", min: MIN_SHARE_COUNT, max: 1e12, unit: "shares" },
  yield: { type: "number", min: 0, max: 2, unit: "as a fraction a year" },
  volume: { type: "number", min: 0, max: 1e12, unit: "shares" },
  chance: { type: "number", min: 0, max: 1, unit: "as a chance" },
  day: { type: "day", notAfter: "today", earliest: "1800-01-01" },
  time: { type: "time", maxAheadMs: 10 * 60_000 },
};

/** Kinds whose values are whole numbers: a fractional share count is a parse or unit slip. */
const WHOLE: ReadonlySet<FigureKind> = new Set(["share-count", "volume"]);

export type FigureContext = { now: number };

/**
 * Why `value` is not a plausible `kind`, or null. A missing value is not a problem here (the door's `required` says
 * when one must be there); `name` starts the reason ("shares below 10000 shares").
 */
export function figureProblem(kind: FigureKind, value: unknown, ctx: FigureContext, name: string = kind): string | null {
  const p = fieldProblem(name, FIGURE_RULES[kind], value, { now: ctx.now });
  if (p) return p;
  if (WHOLE.has(kind) && value != null && value !== "" && !Number.isInteger(Number(value))) return `${name} not a whole number of ${FIGURE_RULES[kind].type === "number" ? (FIGURE_RULES[kind] as { unit: string }).unit : kind}`;
  return null;
}

/**
 * A fraction that was stored as percent points (5 for 5%): a share-of or a yield above 1.5 next to a figure it should
 * agree with is the usual slip. `expected` is the same figure worked another way (a yield from its payment and price).
 * Returns a reason when the stored value is about 100 times the expected one.
 */
export function percentForFraction(stored: number | null | undefined, expected: number | null | undefined, name = "figure"): string | null {
  if (stored == null || expected == null || !Number.isFinite(stored) || !Number.isFinite(expected) || expected === 0) return null;
  const r = stored / expected;
  return r > 80 && r < 125 ? `${name} stored in percent points, not as a fraction (${stored} where ${expected} was expected)` : null;
}
