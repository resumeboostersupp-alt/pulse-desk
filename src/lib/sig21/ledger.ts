// sig21: what the test ledger and the strategy map say about the batch, read from its results file.
import type { Outcome, Verdict } from "../test-ledger.ts";
import { FAMILIES, MARKETS, type FamilyId, type MarketId } from "./axes.ts";
import { sig21Run, type Sig21Run } from "./results.ts";

const ID = "2026-12-29-sig21-empty-cells-batch";
export const cellName = (cell: string): string => { const [f, m] = cell.split(" ") as [FamilyId, MarketId]; return `${FAMILIES[f]} (${MARKETS[m].toLowerCase()})`; };

export function sig21BatchOutcome(run: Sig21Run | null = sig21Run): Outcome {
  if (!run) return { registerId: ID, verdict: "not yet run", said: "Written down in advance; not yet run." };
  const by = (v: string) => run.cells.filter((c) => c.verdict === v).map((c) => cellName(c.cell));
  const passed = by("passed"), failed = by("did not pass"), few = by("too few to tell");
  const verdict: Verdict = passed.length ? "passed in part" : failed.length ? "did not pass" : "too few to tell";
  const said = `${passed.length} of ${run.cells.length} rules passed on past data after costs, ${failed.length} did not and ${few.length} had too few cases. The correction counted ${run.family.m} tests across the register. ${passed.length ? "A pass on past data is not a BUY: a forward test decides." : "Nothing is shown from it."}`;
  return { registerId: ID, verdict, said, ...(passed.length ? { parts: { passed, not: [{ verdict: "did not pass", items: failed }, { verdict: "too few to tell", items: few }].filter((x) => x.items.length) } } : {}) };
}
/** Each cell's own verdict, for the map. */
export const sig21CellVerdicts = (run: Sig21Run | null = sig21Run): Record<string, Verdict> | null => (run ? Object.fromEntries(run.cells.map((c) => [c.cell, c.verdict])) : null);
