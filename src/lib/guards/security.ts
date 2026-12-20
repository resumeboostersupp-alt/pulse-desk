// The guard library, part 3: what kind of security a listing is (pipeline4). Pure. A company's SEC figures are per
// COMMON share; a preferred, warrant, unit, right or note priced against them reads absurd values (tabs17, FCNCP: First
// Citizens' depositary preferred ranked 24th on Undervalued with a P/E of 0.1). The exchanges' symbol file
// (listed-directory-data.ts kind codes) decides when it has the listing; otherwise the listing's name, then (Nasdaq's
// fifth-letter convention, five-letter symbols only) its symbol suggests, and a suggestion says so.

export type SecurityKind = "common" | "adr" | "fund" | "preferred" | "warrant" | "unit" | "right" | "note" | "unknown";

/** The symbol file's kind codes (Nasdaq Trader): s stock, a ADR, f fund, p preferred, w warrant, u unit, r right, n note. */
export const KIND_CODES: Readonly<Record<string, SecurityKind>> = { s: "common", a: "adr", f: "fund", p: "preferred", w: "warrant", u: "unit", r: "right", n: "note" };

/** Name patterns, checked in order: the first that matches decides. */
const NAME_RULES: ReadonlyArray<[RegExp, SecurityKind]> = [
  [/\bwarrants?\b/i, "warrant"],
  [/\brights?\b(?! (?:reserved|holdings?))/i, "right"],
  [/\bunits?\b(?=\s*(?:$|[-,(]|each|consisting))/i, "unit"],
  // A fund that holds preferreds or notes is a fund (an ETF named "Preferred Securities and Income").
  [/\bETF\b|\bfund\b|\bincome opportunities\b|\bsecurities (?:and|&) income\b|\bincome (?:and|&) /i, "fund"],
  [/\bpreferred\b|\bpref(?:erence)?\b|depositary shares?,? each representing|\bseries [a-z]\b.*\bcumulative\b|\bcumulative\b.*\bseries\b/i, "preferred"],
  [/\b(?:senior |subordinated |fixed[- ]rate )?notes? due\b|\bdebentures?\b|\bbaby bonds?\b|\bexchange[- ]traded notes?\b|\bETNs?\b|\d%.*\bnotes?\b|\bmortgage bonds?\b|\bdue (?:[a-z]+ \d{1,2}, )?(?:19|20)\d\d\b/i, "note"],
  [/\d%.*\b(?:fixed[- ]to[- ]floating|fixed[- ]rate reset|perpetual|non[- ]?cumulative)\b/i, "preferred"],
];

/** Nasdaq's fifth letter on a five-letter symbol: P preferred, W warrant, U unit, R right (Q, a bankruptcy mark, is left alone). */
const FIFTH_LETTER: Readonly<Record<string, SecurityKind>> = { P: "preferred", W: "warrant", U: "unit", R: "right" };

export type KindRead = { kind: SecurityKind; by: "symbol file" | "name" | "symbol form" | "none" };

/**
 * The listing's kind: the symbol file's code when `code` is given, else its name, else a five-letter Nasdaq-style
 * symbol's fifth letter when `nasdaq` is not false, else "unknown". Never guesses common from nothing.
 */
export function securityKind(symbol: string, opts: { code?: string | null; name?: string | null; nasdaq?: boolean } = {}): KindRead {
  const byCode = opts.code ? KIND_CODES[opts.code] : undefined;
  if (byCode) return { kind: byCode, by: "symbol file" };
  const name = opts.name ?? "";
  for (const [re, kind] of NAME_RULES) if (re.test(name)) return { kind, by: "name" };
  // Class shares and dotted or dashed forms (BRK.B, BF-B, PSA-PH) are not five-letter Nasdaq symbols.
  const s = String(symbol ?? "").toUpperCase();
  if (opts.nasdaq !== false && /^[A-Z]{5}$/.test(s) && FIFTH_LETTER[s[4]]) return { kind: FIFTH_LETTER[s[4]], by: "symbol form" };
  if (/^[A-Z]{1,5}(?:[-.](?:P[A-Z]?|PR[A-Z]?)|\$[A-Z]?)$/.test(s)) return { kind: "preferred", by: "symbol form" };
  if (/^[A-Z]{1,5}[.](?:R|RT)$/.test(s)) return { kind: "right", by: "symbol form" };
  if (/^[A-Z]{1,5}[-.](?:WS|W|WT)$/.test(s)) return { kind: "warrant", by: "symbol form" };
  if (/^[A-Z]{1,5}[-.]U$/.test(s)) return { kind: "unit", by: "symbol form" };
  return name ? { kind: "common", by: "name" } : { kind: "unknown", by: "none" };
}

/** Kinds valued on the company's per-common-share figures: a common share, an ADR (a common share abroad). */
export const PER_COMMON: ReadonlySet<SecurityKind> = new Set(["common", "adr"]);

/**
 * Why a listing may not be ranked or valued as a common stock, or null. "unknown" passes (no evidence it is not one); a
 * fund passes only when `funds` is true (a fund is a fine row in a price list, not in a per-share valuation).
 */
export function notCommonProblem(read: KindRead, opts: { funds?: boolean } = {}): string | null {
  if (read.kind === "unknown" || PER_COMMON.has(read.kind)) return null;
  if (read.kind === "fund" && opts.funds) return null;
  return `a ${read.kind}, not a common share (by its ${read.by}): the company's figures are per common share`;
}
