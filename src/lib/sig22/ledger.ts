// sig22: what the test ledger says about following the pages' BUY over past prices, read from its results file.
import type { Outcome, Verdict } from "../test-ledger.ts";
import { IDS, type Market } from "./pages-rule.ts";
import { sig22Pages, type Sig22Cell } from "./results.ts";

const CALMER: Record<string, string> = { two: "leaving only when two conditions fail", weekly: "deciding once a week", band: "leaving only well under the 50-day average" };
const NAMES: Record<Market, string> = { coins: "28 coins still listed today", commodities: "eight futures, paid in the funds that hold them", currencies: "23 pairs" };
const pc = (x: number) => `${(x * 100).toFixed(1).replace("-", "−")}%`;

export function pagesOutcome(market: Market, cells: readonly Sig22Cell[] = sig22Pages.cells): Outcome {
  const mine = cells.filter((c) => c.market === market), shown = mine.find((c) => c.rule === "shown")!, calm = mine.filter((c) => c.rule !== "shown" && c.verdict === "passed").map((c) => CALMER[c.rule]);
  const verdict: Verdict = shown.verdict === "passed" ? "passed" : calm.length ? "passed in part" : shown.verdict;
  const g = shown.grows, idle = market === "currencies" ? "keeping cash is the zero line, interest left out" : `cash ${pc(g.cash)}`;
  const said = `${shown.from} to ${shown.to}, ${NAMES[market]}: following the BUY made ${pc(g.follow)} a year after costs; holding them all ${pc(g.hold)}; ${idle}. Against cash that is ${(Math.abs(shown.cash.whole.t)).toFixed(1)} standard errors ${shown.cash.whole.aYear > 0 ? "ahead" : "behind"}, and 2 ahead were needed. ${calm.length ? `Of three calmer versions, passed: ${calm.join(", ")}.` : "None of three calmer versions passed either."}`;
  return { registerId: IDS[market], verdict, said, ...(verdict === "passed in part" ? { parts: { passed: calm, not: [{ verdict: "did not pass", items: ["the BUY as shown"] }] } } : {}) };
}
