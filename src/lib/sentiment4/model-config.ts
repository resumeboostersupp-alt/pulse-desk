// The stance model the scoring job runs and the rule that turns its probabilities into yes / no / neutral (sentiment4).
// One place for both the site and the check (scripts/sentiment4-select.mjs), so they can never apply different rules.
// Registered: research/register.json 2026-12-14-sentiment4-bet-stance-model.
import type { Stance } from "../bet-media/stance.ts";

/** [P(entail PRO), P(entail CON), P(contradict PRO) or null for a 2-way model]. */
export type NliRow = readonly [number, number, number | null];
export type Decision = { mode: "model" | "rules-first"; tau: number; margin: number };

/** The decision rule of the registered entry. A pair with no claim never reaches here: it is neutral. */
export function decide(row: NliRow, d: Decision, rules: Stance): Stance {
  if (d.mode === "rules-first" && rules !== "neutral") return rules;
  const [pro, con] = row;
  if (pro >= d.tau && pro - con >= d.margin) return "yes";
  if (con >= d.tau && con - pro >= d.margin) return "no";
  return "neutral";
}

/** The registered grid the dev half chooses from. */
export const GRID = Object.freeze({
  models: ["MoritzLaurer/deberta-v3-base-zeroshot-v2.0", "MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli", "cross-encoder/nli-deberta-v3-xsmall"],
  /** Smaller first: the tie rule prefers the earlier (smaller) model. */
  sizeOrder: ["cross-encoder/nli-deberta-v3-xsmall", "MoritzLaurer/deberta-v3-base-zeroshot-v2.0", "MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli"],
  modes: ["model", "rules-first"] as const,
  tau: [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95],
  margin: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
  licences: ["mit", "apache-2.0"],
});

/**
 * What the scoring job runs now. `approved` turns true only when the registered check passes (holdout AND held-out-2);
 * until then the scores are a shadow record and the cards' mood uses the rule reader. `decision` is the dev choice
 * once the check has run (chosenBy says so); before, a placeholder that decides nothing on any card.
 */
export const MODEL_CONFIG = Object.freeze({
  version: 1,
  model: "MoritzLaurer/deberta-v3-base-zeroshot-v2.0",
  /** The model revision (hash) the check measured; null until then (the job records the revision it ran). */
  revision: "8e7e5af5983a0ddb1a5b45a38b129ab69e2258e8" as string | null,
  claimVersion: 1,
  decision: { mode: "rules-first", tau: 0.5, margin: 0.6 } as Decision,
  /** The registered check did NOT pass (holdout accuracy 0.891 < 0.900, yes precision 0.706 < 0.80): a shadow record. */
  approved: false,
  chosenBy: "dev choice of 2026-12-14 (Actions run 49222781279; research/sentiment4-data/stance-check-1.json)",
});

/** The key written to sent_bet_stance.model: the model, its revision and the config version. */
export const modelKey = (revision: string | null = MODEL_CONFIG.revision): string => `${MODEL_CONFIG.model}@${(revision ?? "unpinned").slice(0, 12)}#c${MODEL_CONFIG.version}`;
