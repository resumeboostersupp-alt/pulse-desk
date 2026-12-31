// buys1: the test ledger's reading of the three history studies. Verdicts and figures from results.ts; none typed here.
import { buys1Results as r } from "./results.ts";
import { IDS_B1 } from "./study.ts";
import { buys11Results } from "../buys11/results.ts";
import { NOT_CLEAR } from "../sig24/reread.ts";
import { STRICT_TRADED } from "../tests3/traded.ts";

/** One export per register entry, for the ledger and its "all figures" fold. */
export const buys1Why = r?.why ?? null;
export const buys1Attack = r?.attack ?? null;
export const buys1Strict = r?.strict ?? null;

type Out = { registerId: string; verdict: "passed" | "did not pass" | "too few to tell" | "void" | "descriptive record" | "not yet run"; said: string };
const pct = (x: number | null | undefined) => (x == null ? "not measured" : `${x >= 0 ? "+" : "-"}${Math.abs(x * 100).toFixed(2)}%`);
const t1 = (x: number | null | undefined) => (x == null ? "none" : x.toFixed(1));
const waiting = (registerId: string): Out => ({ registerId, verdict: "not yet run", said: "Written down in advance; not run yet." });

export function whyLedger(): Out {
  const w = r?.why;
  if (!w) return waiting(IDS_B1.why);
  const all = w.cells.find((c: { id: string }) => c.id === "all").confirmation;
  const few = w.cells.filter((c: { verdict: string }) => c.verdict === "too few").length;
  return { registerId: IDS_B1.why, verdict: w.helps.length ? "passed" : "did not pass", said: `${w.helps.length} of ${w.cells.length} splits helped in both periods, ${w.hurts.length} hurt, ${few} too few dates. Every BUY on the later dates (n=${all.names.toLocaleString("en-US")}, ${all.dates} dates): ${pct(all.gap)} against any stock (t ${t1(all.t)}), ${pct(all.net)} against SPY after costs.` };
}
export function attackLedger(): Out {
  const a = r?.attack;
  if (!a) return waiting(IDS_B1.attack);
  const o = a.otherYears.formula;
  // It only tries to break a past result, so it has no pass: the formula's own forward test decides.
  return { registerId: IDS_B1.attack, verdict: "descriptive record", said: `The formula's past gain is ${a.verdict}: ${a.broke.length} of ${a.checks.length} break rules broke it (${a.broke.join(", ")}). On the years it never saw: ${pct(o.mean)} over SPY after costs, t ${t1(o.t)}, ${o.n} dates, against ${pct(a.base.mean)}, t ${t1(a.base.t)}, on its ${a.base.n} report dates.` };
}
export function strictLedger(): Out {
  const s = r?.strict;
  if (!s) return waiting(IDS_B1.strict);
  const c = s.confirmation;
  return { registerId: IDS_B1.strict, verdict: s.verdict, said: `Chosen on dates to 2019: ${s.chosen}. Scored once on ${c.dates} later dates (n=${c.names.toLocaleString("en-US")}): ${pct(c.spy.mean)} over SPY after costs (t ${t1(c.spy.t)}), ${pct(c.any.mean)} over any stock as easy to trade (t ${t1(c.any.t)}). ${NOT_CLEAR}. ${STRICT_TRADED} ${s.verdict === "passed" ? "It passed" : "Why not"}: ${s.why}. A later count of every session since December ${buys11Results.bad.data.from.slice(0, 4)}: ${pct(buys11Results.bad.all.mean)} over SPY after costs.` };
}
