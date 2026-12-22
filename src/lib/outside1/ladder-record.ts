// outside1: each rung's registered record, as the ladder's display reads it. Pure (results files only).
//   a/b  the stored outside view: its forward test (2026-12-12-bet-outside-view-forward, judged 2027-06-30) and its
//        history test (2026-12-12-bet-outside-view-history, judged on or after 2026-12-31) have not passed, so context
//   c    the base rate: the history cell of its family (2026-12-22-outside1-ladder-history), once scored
//   d    the even split: never scored, a floor only
import type { Family, Rung } from "./ladder.ts";
import { FAMILY_WORD } from "./ladder.ts";
import { ladderHistory } from "./ladder-results.ts";

type Cell = { family: string; verdict: string; n: number; diff: number | null; brierMarket: number | null; brierRung: number | null };
const cells = ladderHistory.cells as unknown as ReadonlyArray<Cell>;
const status = ladderHistory.status as string;

/** The record line of one family's base-rate cell, in words, with its figures. */
export function baseRateRecord(family: Family): { passes: boolean; line: string } {
  if (status !== "scored") return { passes: false, line: "Not scored yet (history test 2026-12-22-outside1-ladder-history): context until it is." };
  const c = cells.find((x) => x.family === family);
  if (!c) return { passes: false, line: "No scored cell for this family: context." };
  const b = (x: number | null) => (x == null ? "–" : x.toFixed(3));
  const passes = c.verdict === "beats the market" || c.verdict === "matches the market";
  return { passes, line: `${FAMILY_WORD[family]}: base rate ${c.verdict} on ${c.n.toLocaleString("en-US")} settled bets (Brier ${b(c.brierRung)} against the market's ${b(c.brierMarket)}, lower is better)${passes ? "" : ": shown as context"}.` };
}

export function passesFor(rung: Rung["id"], family: Family): { passes: boolean; line: string } {
  if (rung === "c") return baseRateRecord(family);
  if (rung === "a" || rung === "b") return { passes: false, line: "Untested: the outside view's forward test is judged 2027-06-30 and its history test from 2026-12-31; context until one passes." };
  return { passes: false, line: "Never scored as a forecast: a floor only." };
}
