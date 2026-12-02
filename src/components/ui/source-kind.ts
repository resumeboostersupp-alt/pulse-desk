// What kind of figure an outside reader gives, by its id: a price someone stands behind, a model, a base rate, or
// background. Display only; the forward record's own allow-list (admitMark in outside-ledger.ts) is what decides
// which figures are scored there, and this never changes it.

export type SourceKind = "market" | "model" | "base rate" | "background";

export const KIND_MEANING: Record<SourceKind, string> = {
  market: "a price people trade at (options, futures, bookmakers, other betting sites).",
  model: "a forecast or rating model's figure.",
  "base rate": "how often something like this happened before.",
  background: "context with no chance of its own.",
};

const RULES: Array<[RegExp, SourceKind]> = [
  [/^(deribit|cboe|fed-futures|ois|boe-ois|predictit|smarkets|manifold|espn-moneyline|nflverse-line)/, "market"],
  [/^(espn-predictor|clubelo|tennis-elo|moneypuck|hockey|dratings|open-meteo|weather|nws-forecast|cleveland|gdpnow|lmarena|basketball|baseball|mma)/, "model"],
  [/(base-rate|climatology|^acis|^usgs|^nhc|^launch-library|^tsa|^treasury|^freddie-mac|^mortgage|^xtracker-count|^sec-8k-count)/, "base rate"],
];

/** The kind for a reader id; anything not listed is background. */
export function kindOf(id: string): SourceKind {
  const s = String(id ?? "").toLowerCase();
  for (const [re, kind] of RULES) if (re.test(s)) return kind;
  return "background";
}
