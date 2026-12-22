// outside1: each rung's registered record, as the ladder's display reads it. Pure (results files only).
//   a/b  the stored outside view: its forward test (2026-12-12-bet-outside-view-forward, judged 2027-06-30) and its
//        history test (2026-12-12-bet-outside-view-history, judged on or after 2026-12-31) have not passed, so context
//   c    the base rate: the history cell of its family (2026-12-22-outside1-ladder-history), once scored
//   d    the even split: never scored, a floor only
import type { Family, Rung } from "./ladder.ts";
import { FAMILY_WORD } from "./ladder.ts";
import { ladderHistory } from "./ladder-results.ts";
import { classHistory } from "../outside2/class-results.ts";

type Cell = { family: string; verdict: string; n: number; diff: number | null; brierMarket: number | null; brierRung: number | null };
const cells = ladderHistory.cells as unknown as ReadonlyArray<Cell>;
const status = ladderHistory.status as string;

/** The record line of one family's base-rate cell, in words, with its figures. */
export function baseRateRecord(family: Family): { passes: boolean; line: string } {
  if (status !== "scored") return { passes: false, line: "Not scored yet (history test 2026-12-22-outside1-ladder-history): context until it is." };
  const c = cells.find((x) => x.family === family);
  if (!c) return { passes: false, line: "No scored cell for this family: context." };
  const b = (x: number | null) => (x == null ? "–" : x.toFixed(4));
  const passes = c.verdict === "beats the market" || c.verdict === "matches the market";
  const word: Record<string, string> = { "beats the market": "beat the market", "matches the market": "matched the market", "does not match the market": "did not match the market", "too few to tell": "too few settled bets to tell" };
  if (c.verdict === "too few to tell") return { passes: false, line: `Record (${FAMILY_WORD[family]}): too few settled bets to tell (${c.n.toLocaleString("en-US")}; a verdict needs 300 from 50 questions), so it is context.` };
  return { passes, line: `Record (${FAMILY_WORD[family]}): the base rate ${word[c.verdict] ?? c.verdict} on ${c.n.toLocaleString("en-US")} settled bets (Brier ${b(c.brierRung)} against the market's ${b(c.brierMarket)}; lower is better)${passes ? "" : ", so it is context"}.` };
}

export function passesFor(rung: Rung["id"], family: Family): { passes: boolean; line: string } {
  if (rung === "c") return baseRateRecord(family);
  if (rung === "a" || rung === "b") return { passes: false, line: "Untested: the outside view's forward test is judged 2027-06-30 and its history test from 2026-12-31; context until one passes." };
  return { passes: false, line: "Never scored as a forecast: a floor only." };
}

type Paired = { n: number; a: number | null; b: number | null; verdict: string };

/**
 * outside2: the record line of the base rates the class test added (registered 2026-12-22-outside2-class-history): Q4
 * for sides priced under 2 or over 98 cents, Q5 for the pooled class. Context whatever the verdict (display rules c, d).
 */
export function addedRecordLine(level: "extreme" | "pooled"): string {
  if ((classHistory.status as string) !== "scored") return "Not scored yet (2026-12-22-outside2-class-history): context.";
  const c = (level === "extreme" ? classHistory.q4 : classHistory.q5) as unknown as Paired;
  const b = (x: number | null) => (x == null ? "–" : x.toFixed(4));
  const what = level === "extreme" ? "base rates of nearly decided bets" : "pooled base rates";
  return `Record: ${what} were scored on ${c.n.toLocaleString("en-US")} settled bets (Brier ${b(c.b)} against the market's ${b(c.a)}; lower is better): ${c.verdict === "beats the market" ? "they beat the market" : c.verdict === "too few to tell" ? "too few to tell" : level === "extreme" ? "no better than the market" : "worse than the market"}, so it is context.`;
}
