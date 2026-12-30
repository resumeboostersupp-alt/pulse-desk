// What sources outside the two exchanges say about a question. Each source lives in its own file in this folder
// and exports one reader. A reader decides for itself whether it has anything to say about a question and
// returns nothing when it does not. Nothing here is this site's forecast: every read is context, shown beside the
// exchange's price with its source named, and none changes the prediction unless a registered test says it may.

import type { StartFacts } from "../game-start.ts";

/** The question as the exchange lists it. */
export type OutsideQuestion = {
  venue: string;
  title: string;
  category: string;
  /** ISO time the question closes, when known. */
  closesAt: string | null;
  rules: string;
  /** Its outcomes, likeliest first, with the exchange's price for "yes" on each (0 to 1) when known. */
  outcomes: Array<{ label: string; price: number | null }>;
  /** algo27: what the bet itself shows of its game's start (one outcome's id is enough), so that the other of two games on one day is never taken for it. */
  start?: StartFacts;
};

/** One thing one outside source says. */
export type OutsideRead = {
  /** Stable id of the reader, e.g. "cboe-vix1d". */
  id: string;
  /** The source's name as a reader would know it, e.g. "Cboe (options market)". */
  source: string;
  /** A page a person can open to see the figure, never an API endpoint that returns raw data. */
  url: string;
  /** One short line saying what the figure is, e.g. "Expected S&P 500 move by tomorrow's close". */
  label: string;
  /** The figure in plain words, e.g. "about ±0.8%". */
  value: string;
  /** One or two plain sentences: what it means for this question, and its limits. No jargon without a gloss. */
  detail: string;
  /**
   * Only when the source itself implies a chance for one named outcome of THIS question: that chance (0 to 1) and
   * which outcome it is for. Leave both out when the source says something related but not a chance for an outcome.
   */
  chance?: number;
  chanceFor?: string;
  /** How the chance was arrived at, when it is a calculation and not a figure the source publishes. */
  method?: string;
  /** algo26: when the game this figure is for starts, as the source states it (ISO). Kept with the stored mark (game-start.ts). */
  startsAt?: string;
  /** ISO time the source's figure is from. */
  asOf: string;
};

/** A reader: returns its reads for a question, or an empty list when it has nothing to say. It must never throw. */
export type OutsideReader = (question: OutsideQuestion, now: number) => Promise<OutsideRead[]>;
