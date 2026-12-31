// sent3 (2026-12-31; register 2026-12-31-sent3-who-says-what-and-why): what is read out of one headline for one asset.
// "none" is "not said"; "unsure" is "cannot be told" and is counted as no class.
export const SPEAKERS = ["analyst", "economist", "fund", "company", "official", "journalist"] as const;
export type Speaker = (typeof SPEAKERS)[number];
export const REASONS = ["results", "forecast", "price", "demand", "costs", "rates", "rules", "deal", "product", "supply", "war", "flows", "chart"] as const;
export type Reason = (typeof REASONS)[number];
export type Direction = "up" | "down" | "mixed" | "none";
export type Span = "short" | "middle" | "long" | "none";
export type Sure = "may" | "will" | "none";
export type Holds = "view" | "fact" | "other" | "unsure";
export type ViewRead = {
  holds: Holds;
  speaker: Speaker | "unsure";
  /** The house or person named, as the headline names it; null when none is ("analysts", "Wall Street"). */
  name: string | null;
  direction: Direction;
  reason: Reason | "none";
  span: Span;
  sure: Sure;
  /** A rating or a target was changed or given: news even from a speaker who said the same before. */
  action: boolean;
};
/** What a page counts: a view of the asset by somebody other than the company. */
export const isOutsideView = (r: ViewRead): boolean => r.holds === "view" && r.speaker !== "company";

/** One class judged on headlines kept apart: how often the reader was right when it said so, and whether that reached the bar. */
export type ClassScore = { n: number; right: number; low: number | null; passed: boolean; labelled: number; found: number };
