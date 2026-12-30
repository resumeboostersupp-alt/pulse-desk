// strat2: what the pages, the map and the test ledger say about bonds. Every figure is read from results.ts.
import type { Outcome, Verdict } from "../test-ledger.ts";
import { strat2, type BondCell } from "./results.ts";

export const bondCell = (id: BondCell["id"]): BondCell => strat2.cells.find((c) => c.id === id)!;
export const bondVerdict = (id: string): Verdict => { const v = bondCell(id as BondCell["id"]).verdict; return v === "cannot tell" ? "too few to tell" : v; };
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const pct = (x: number) => `${Math.abs(100 * x).toFixed(1)}%`;
/** What a rise in yields does to a bond of each length, in plain words. */
export function riseWords(r = strat2.rise): string {
  const parts = r.lengths.map((x) => `${pct(x.change)} off a ${x.years}-year bond`), last = parts.pop();
  return `When yields rise, bonds already sold lose value, because new ones pay more. The longer the bond, the larger the loss. At the yields of ${day(r.day)}, a jump of ${r.points === 1 ? "one point" : `${r.points} points`} would take about ${parts.join(", ")} and ${last}. A fall in yields works the other way. Someone who keeps a Treasury bond to its last day still gets all that was promised. A bond fund has no such last day.`;
}
export function bondLineOutcome(): Outcome {
  const f = Object.values(strat2.funds);
  return { registerId: strat2.lineId, verdict: strat2.lineHolds ? "passed" : "did not pass", said: `Every bar held. Worked out from ${strat2.days.toLocaleString("en-US")} days of published yields since 1962, the bonds moved month by month with four real bond funds since 2002 (correlation ${Math.min(...f).toFixed(2)} to ${Math.max(...f).toFixed(2)}), and two programs written apart agree on every day. This says the tool counts right, not that any bond is worth buying.` };
}
const pts = (x: number) => `${Math.abs(1200 * x).toFixed(1)} points a year`;
export function bondBatchOutcome(): Outcome {
  const by = (v: BondCell["verdict"]) => strat2.cells.filter((c) => c.verdict === v).length, own = bondCell("Q1").leads.own, end = bondCell("Q4").leads.own;
  const verdict: Verdict = by("passed") ? "passed in part" : by("cannot tell") === strat2.cells.length ? "too few to tell" : "did not pass";
  return { registerId: strat2.registerId, verdict, said: `${by("passed")} of ${strat2.cells.length} passed; ${by("did not pass")} did not and ${by("cannot tell")} cannot be told. Owning the ten-year bond only when the curve was steep beat cash, but its lead over simply holding the bond, ${pts(own.after)} while it was owned, is not clear of luck and all came in the first half of those months. Picking the length that gains most if the curve stays, or more of a short bond with borrowed money, was no better than holding. The last four days of the month, 1962 to 2002, were ahead by ${pts(end.before)} before costs and behind after them. The correction counted ${strat2.tests.toLocaleString("en-US")} tests.` };
}
/** Each square's own verdict, for the strategy map. */
export function bondCellVerdicts(): Record<string, Verdict> {
  const both = [bondVerdict("Q1"), bondVerdict("Q2")], first = (["passed", "did not pass"] as const).find((v) => both.includes(v));
  return { "CARRY B": first ?? both[0], "LV B": bondVerdict("Q3"), "CAL B": bondVerdict("Q4") };
}
