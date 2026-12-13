// Where a reading sits against what is usual, as one of five fixed phrases and a place on a bar. A scale word is
// only ever given when the card holds a yardstick (a usual level, or a stored low and high). Without one the answer
// is "no usual level stored": never a guessed threshold. The cut points below are the only ones, shown on the
// Glossary page.
import { NO_YARDSTICK } from "./config.ts";

export type ScaleWord = "much lower than usual" | "lower than usual" | "about usual" | "higher than usual" | "much higher than usual";
export const SCALE_WORDS: readonly ScaleWord[] = ["much lower than usual", "lower than usual", "about usual", "higher than usual", "much higher than usual"];

/** Against a usual level: under half, under four fifths, up to a quarter more, up to double, more than double. */
export const RATIO_CUTS = [0.5, 0.8, 1.25, 2] as const;
/** Between a stored low and high: the bottom tenth, up to 35%, up to 65%, up to 90%, the top tenth. */
export const RANGE_CUTS = [0.1, 0.35, 0.65, 0.9] as const;

export type Scale = {
  /** Null when no yardstick is stored. */
  word: ScaleWord | null;
  /** 0 to 1 along the bar, or null when there is nothing to place it against. */
  pos: number | null;
  /** Where the usual level sits on the same bar (ratio scales), else null. */
  usualPos: number | null;
  /** What the bar's ends and the comparison are, in words. */
  basis: string;
};

const fin = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const pick = (x: number, cuts: readonly number[]): ScaleWord => SCALE_WORDS[cuts.filter((c) => x > c).length] ?? "about usual";

export const NO_SCALE: Scale = { word: null, pos: null, usualPos: null, basis: NO_YARDSTICK };

/** A reading against its own usual level (volume against its average, days to cover against its past). */
export function scaleAgainstUsual(value: number | null | undefined, usual: number | null | undefined, basis: string): Scale {
  if (!fin(value) || !fin(usual) || usual <= 0 || value < 0) return NO_SCALE;
  const ratio = value / usual;
  // The bar runs from zero to four times usual, so "usual" sits a quarter of the way along.
  return { word: pick(ratio, RATIO_CUTS), pos: clamp01(ratio / 4), usualPos: 0.25, basis };
}

/** A reading between a stored low and high (a year's range, a 0 to 100 rank among past readings). */
export function scaleInRange(value: number | null | undefined, low: number | null | undefined, high: number | null | undefined, basis: string): Scale {
  if (!fin(value) || !fin(low) || !fin(high) || high <= low) return NO_SCALE;
  const pos = clamp01((value - low) / (high - low));
  return { word: pick(pos, RANGE_CUTS), pos, usualPos: null, basis };
}

/** A place on a bar with no "usual" word: a chance on 0 to 100, a score on its own scale. */
export function placeOnly(value: number | null | undefined, low: number, high: number, basis: string, usual?: number | null): Scale {
  if (!fin(value) || high <= low) return NO_SCALE;
  return { word: null, pos: clamp01((value - low) / (high - low)), usualPos: fin(usual) ? clamp01((usual - low) / (high - low)) : null, basis };
}

export type ChanceWord = "very unlikely" | "unlikely" | "about even" | "likely" | "very likely";
/** Everyday words for a chance from 0 to 1: under 10 in 100, under 35, up to 65, up to 90, above. */
export function chanceWord(p: number | null | undefined): ChanceWord | null {
  if (!fin(p) || p < 0 || p > 1) return null;
  return p < 0.1 ? "very unlikely" : p < 0.35 ? "unlikely" : p <= 0.65 ? "about even" : p <= 0.9 ? "likely" : "very likely";
}

/** "79 in 100" for a chance from 0 to 1. */
export const inHundredWords = (p: number | null | undefined): string | null => (fin(p) && p >= 0 && p <= 1 ? `${Math.round(p * 100)} in 100` : null);
