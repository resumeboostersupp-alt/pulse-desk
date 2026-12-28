/**
 * The BUY rule's record for the Bollinger rows (register 2026-12-19-catboll-squeeze-volume-break-history), as signals1's
 * RuleRecord, read from its one stored run (bb-break-results.ts, Actions run 50512704260). Pure: no I/O.
 * Verdict NO EDGE: rows meeting the rule read NOT A BUY "tested rule with no edge after costs".
 */
import type { RuleRecord } from "../signals/asset-signal.ts";
import { BREAK_RULE_ID } from "../bb-squeeze.ts";
import { readWord } from "../verdict-words.ts";
import { bbBreakResults } from "./bb-break-results.ts";
import { sureWords } from "../buys13/sure.ts";

const pct = (x: number | null) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`);

export function breakRecord(): RuleRecord {
  const r = bbBreakResults;
  const word = readWord(r.verdict, "passNoEdgeTooFew");
  const h = r.judged.held.filtered;
  return {
    registerId: BREAK_RULE_ID,
    tested: word !== "TOO FEW",
    verdict: word === "PASS" ? "passed" : word === "NO EDGE" ? "no edge after costs" : "too few to tell",
    hit: h.hit,
    baseHit: null,
    cases: `${h.trades.toLocaleString("en-US")} held-out trades`,
    effect: `${pct(h.weeklyMean)} vs SPY per 10-day hold after costs, ${sureWords(h.t)}`,
    horizon: "10 trading days",
    judged: r.ranAt.slice(0, 10),
  };
}
