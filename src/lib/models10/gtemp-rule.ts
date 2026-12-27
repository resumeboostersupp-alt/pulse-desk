// models10 (prediction models round 10 of 50, 2026-12-27; focus G4, G1): gtemp-ytd-v2, register
// 2026-12-27-models10-gtemp-rule-line-forward. Kalshi sends its yearly "hottest year on record" contract with
// strike_type "greater" and floor_strike 0, where 0 is the margin over the old record. gtemp-ytd-v1 reads that as
// "above 0 C" and answers its clip whatever the year does. v2 measures the same year estimate against the line the
// rule text states. v1 is frozen and still written beside it. The exchange price is never read. Pure. Not advice.
import { normCdf } from "../harness.ts";
import { firstSource, GTEMP_V1, type GistempMonth, type GtempMarket, type GtempYear } from "../models9/gtemp-ytd.ts";

/** Frozen with the register entry; any change is a new version. */
export const GTEMP_V2 = Object.freeze({
  version: "gtemp-ytd-v2",
  /** NASA publishes the yearly figure to two decimals: "above 1.28" needs 1.29, so 1.285 or more before rounding. */
  halfStep: 0.005,
  /** A strike under this many degrees C is a margin or a flag, not a temperature. */
  minStrikeC: 0.5,
  clip: GTEMP_V1.clip,
});

export type Gtemp2From = "rule" | "record" | "strike";
export type Gtemp2Fields = { oursGtemp2: number; gtemp2Line: number; gtemp2From: Gtemp2From; gtemp2Version: string } | { oursGtemp2: null; gtemp2Why: string; gtemp2Version: string };

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

/** A year's kept twelve-month mean at two decimals, or null when a month is missing. */
export function keptYear(gistemp: readonly GistempMonth[], year: number): number | null {
  const months = new Map(gistemp.filter((r) => r.month.startsWith(`${year}-`) && Number.isFinite(r.value)).map((r) => [r.month.slice(0, 7), r.value]));
  return months.size === 12 ? r2([...months.values()].reduce((a, b) => a + b, 0) / 12) : null;
}

/** The line a contract is measured against (C, two decimals) and where it was read, or why there is none. */
export function ruleLine(m: GtempMarket, gistemp: readonly GistempMonth[], fig: Pick<GtempYear, "record">, P = GTEMP_V2): { side: "above" | "below"; line: number; from: Gtemp2From } | string {
  const text = [m.title, m.yes_sub_title, m.rules_primary].filter((x): x is string => typeof x === "string").join(" ");
  const said = text.match(/above the (\d{4}) value and (\d+(?:\.\d+)?)\s*degrees/i);
  if (said) {
    const named = keptYear(gistemp, Number(said[1]));
    if (named == null) return `the rule names ${said[1]}, which is not kept whole`;
    return { side: "above", line: r2(Math.max(Number(said[2]), named)), from: "rule" };
  }
  if (/\b(hottest|warmest)\b/i.test(text)) return fig.record ? { side: "above", line: r2(fig.record.value), from: "record" } : "no complete earlier year is kept";
  const strike = m.strike_type === "greater" ? m.floor_strike : m.strike_type === "less" ? m.cap_strike : null;
  if (typeof strike !== "number" || !Number.isFinite(strike)) return "neither a stated line, a record question nor a strike";
  if (strike < P.minStrikeC) return "the strike is not a temperature and the rule states no line";
  return { side: m.strike_type === "greater" ? "above" : "below", line: strike, from: "strike" };
}

/** One contract's ledger fields under gtemp-ytd-v2. `fig` is gtemp-ytd-v1's year estimate, unchanged. */
export function gtempRuleFields(m: GtempMarket, fig: GtempYear | string, gistemp: readonly GistempMonth[], P = GTEMP_V2): Gtemp2Fields {
  const silent = (why: string): Gtemp2Fields => ({ oursGtemp2: null, gtemp2Why: why, gtemp2Version: P.version });
  const source = firstSource(m);
  if (source !== "NASA") return silent(source == null ? "the rule names no settlement source" : `the rule names ${source} first; only NASA GISTEMP is kept`);
  if (typeof fig === "string") return silent(fig);
  const at = ruleLine(m, gistemp, fig, P);
  if (typeof at === "string") return silent(at);
  const z = at.side === "above" ? (fig.ytd - at.line - P.halfStep) / fig.sd : (at.line - P.halfStep - fig.ytd) / fig.sd;
  return { oursGtemp2: r4(Math.min(P.clip[1], Math.max(P.clip[0], normCdf(z)))), gtemp2Line: at.line, gtemp2From: at.from, gtemp2Version: P.version };
}
