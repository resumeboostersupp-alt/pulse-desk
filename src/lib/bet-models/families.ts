// Which outside sources may set a reference for which kind of question, and how their chances become one reference
// with a range. The recipes are frozen in research/register.json (2026-12-08-bm-flags-*-forward): changing one is a
// new register entry, never an edit here. Sources from hosts that refused this site (ESPN, Binance, Wikipedia,
// Metaculus) are in no list. Pure.
import { subjectOf } from "../bets-board.ts";
import { clamp01, NO_REFERENCE, SPECS, type Arm, type Family, type Reference, type RefInput } from "./types.ts";

/** The family an outside read's id feeds, or null when it sets no reference. Coin options are handled in crypto.ts. */
export function familyOfSource(id: string): Family | null {
  if (id === "fed-futures") return "fed";
  if (/^cleveland-/.test(id)) return "econ";
  if (id === "open-meteo-corrected" || id === "open-meteo-ensemble") return "weather";
  if (id === "the-odds-api" || id === "football-data-pinnacle" || id === "football-data-average" || id === "bovada-moneyline") return "sports";
  return null;
}

/** A second crowd: people forecasting or trading the same question somewhere else. Context only, never a reference. */
export const CROWDS: Record<string, string> = {
  manifold: "Manifold (play money)",
  predictit: "PredictIt",
  smarkets: "Smarkets",
  "hyperliquid-outcomes": "Hyperliquid outcomes",
  "votehub-polls": "Polling average (VoteHub)",
};
export const isCrowd = (id: string) => id in CROWDS;

const NAMES: Record<string, string> = {
  "fed-futures": "Fed funds futures",
  "open-meteo-corrected": "Three weather models, corrected for the station",
  "open-meteo-ensemble": "Share of ensemble runs in the range",
  "the-odds-api": "Bookmakers' average (several books)",
  "football-data-pinnacle": "Pinnacle's line",
  "football-data-average": "Bookmakers' average line",
  "bovada-moneyline": "Bovada's line (one book)",
};
export const sourceName = (id: string) => NAMES[id] ?? (/^cleveland-/.test(id) ? "Cleveland Fed inflation nowcast" : id);

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 || x > 0.9 ? 1 : 0)}%`;

/**
 * One family's reference from the arms written for a bet (each arm the newest read of its source). Null when no arm
 * of the family is present. Centre and range exactly as registered:
 *   fed, econ   the single source; range = centre ± the family's floor
 *   weather     the plain average of the corrected-model arm and the ensemble arm; range covers both arms and ± floor
 *   sports      the several-book average if present, else the soccer lines averaged, else the one book; range covers
 *               every arm present and ± floor (0.05 instead of 0.03 when one book is all there is)
 */
export function combine(family: Exclude<Family, "crypto">, arms: Arm[]): Pick<Reference, "p" | "low" | "high" | "arms" | "inputs" | "asOf"> | null {
  const mine = arms.filter((a) => familyOfSource(a.id) === family && a.chance >= 0 && a.chance <= 1);
  if (!mine.length) return null;
  const spec = SPECS[family];
  let p: number;
  let floor = spec.floor;
  if (family === "weather") p = mean(mine.map((a) => a.chance));
  else if (family === "sports") {
    const api = mine.find((a) => a.id === "the-odds-api");
    const fd = mine.filter((a) => a.id.startsWith("football-data-"));
    if (api) p = api.chance;
    else if (fd.length) p = mean(fd.map((a) => a.chance));
    else {
      p = mine[0].chance;
      floor = 0.05;
    }
  } else p = mine[0].chance;
  const cs = mine.map((a) => a.chance);
  const inputs: RefInput[] = mine.slice(0, 3).map((a) => ({ name: a.source || sourceName(a.id), value: pct(a.chance) }));
  const asOf = mine.map((a) => a.asOf).filter(Boolean).sort()[0] ?? "";
  return { p: clamp01(p), low: clamp01(Math.min(...cs, p - floor)), high: clamp01(Math.max(...cs, p + floor)), arms: mine, inputs, asOf: asOf || null };
}

/** The kind of question by the exchange's category and title, for the plain "no independent reference" answer. */
export function familyOfQuestion(category: string, title: string): Family | null {
  const s = subjectOf(category, title);
  const t = (title ?? "").toLowerCase();
  if (s === "Weather") return "weather";
  if (s === "Crypto") return /\b(bitcoin|btc|ethereum|ether|eth)\b/.test(t) ? "crypto" : null;
  if (s === "Sports") return "sports";
  if (/\b(fed|fomc|federal reserve|rate cut|rate hike|interest rate)\b/.test(t)) return "fed";
  if (/\b(cpi|inflation|pce)\b/.test(t)) return "econ";
  return null;
}

/** The answer when nothing is stored for a bet: which family it would belong to and why there is no figure. */
export function emptyReference(category: string, title: string): Reference {
  const family = familyOfQuestion(category, title);
  const spec = family ? SPECS[family] : null;
  return {
    family,
    independent: false,
    p: null,
    low: null,
    high: null,
    method: spec ? spec.method : "",
    inputs: [],
    arms: [],
    asOf: null,
    testId: spec ? spec.testId : null,
    skillTestId: spec ? spec.skillTestId : null,
    status: "none",
    record: null,
    note: spec ? `No reference stored for this bet yet: the source has not covered it (${spec.label.toLowerCase()} are read for the most traded questions closing soon).` : NO_REFERENCE,
  };
}
