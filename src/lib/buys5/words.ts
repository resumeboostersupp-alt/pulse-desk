// buys5: the test ledger's reading of the filing-day study. Verdicts and figures from results.ts; none typed here.
import { buys5Results as r } from "./results.ts";
import { ID5 } from "./study.ts";

export const buys5FilingDay = r;

type Out = { registerId: string; verdict: "passed" | "passed in part" | "did not pass" | "too few to tell" | "not yet run"; said: string };
const pts = (x: number | null | undefined) => (x == null ? "not measured" : `${x >= 0 ? "+" : "-"}${Math.abs(x * 100).toFixed(2)}%`);
const t1 = (x: number | null | undefined) => (x == null ? "none" : x.toFixed(1));
/* eslint-disable @typescript-eslint/no-explicit-any */

export function filingDayLedger(): Out {
  if (!r) return { registerId: ID5, verdict: "not yet run", said: "Written down in advance with its expected answer (does not pass); not run yet." };
  const said = r.cells.map((c: any) => {
    // the stored block figures of the late side are turned round with the cost given back; here they are turned back
    const late = c.arm === "LATE", s = c.confirmation, k = late ? -1 : 1;
    const n = `${late ? "5 or more days later" : "5 or more days earlier"} than a year before, ${c.h} sessions: `;
    return `${n}${pts(k * s.d.mean)} against SPY ${late ? "before" : "after"} costs (t ${t1(k * s.d.t)}) and ${pts(k * s.g.mean)} against companies as easy to trade (t ${t1(k * s.g.t)}), ${s.events.toLocaleString("en-US")} reports from 2019 in ${s.g.blocks} separate stretches; ${c.verdict}.`;
  });
  return { registerId: ID5, verdict: r.verdict, said: said.join(" ") };
}
