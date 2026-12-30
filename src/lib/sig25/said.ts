// sig25: what the pages and the test ledger say about the old tests asked again. Every figure is read from results.ts.
import type { Outcome, Verdict } from "../test-ledger.ts";
import { sig25, type Sig25Cell } from "./results.ts";

export const SIG25_ID = "2026-12-30-sig25-faulty-ones-again";
export const cellOf = (id: string): Sig25Cell => sig25.cells.find((c) => c.id === id)!;
const pts = (x: number, d = 1) => `${Math.abs(100 * x).toFixed(d)} points`;
const pc = (x: number) => `${x < 0 ? "−" : ""}${Math.abs(100 * x).toFixed(1)}%`;
const side = (x: number, d = 1) => (Number(Math.abs(100 * x).toFixed(d)) === 0 ? "level with" : `${pts(x, d)} ${x > 0 ? "ahead of" : "behind"}`);
const YEARS = `${sig25.from.slice(0, 4) === "2012" ? "2013" : sig25.from.slice(0, 4)} to ${sig25.to.slice(0, 4)}`;
const n = (x: number) => x.toLocaleString("en-US");
/** Each said beside its old test. */
export function againLine(id: "STOP" | "MAX" | "BOUNCE" | "STRONG" | "AGE" | "VM1"): string {
  const c = cellOf(id), first = `Asked again on ${YEARS}, years the old test did not use`;
  if (id === "STOP") {
    const b = cellOf("BRACKET");
    return `${first}: ${n(c.calls)} trades in the stocks that swing most, kept 60 sessions. Selling at 15% under the buying price made ${pc(c.more["mean with it"])} a trade against ${pc(c.more["mean without"])} for keeping them; a stop at 20% with a sale at +50% made ${pc(b.more["mean with it"])}. Neither passed. Only companies that still trade today are in it, which is kind to keeping: a stop would have helped most in the ones that failed.`;
  }
  if (id === "MAX") return `${first}: over the next 21 sessions stocks like them did ${pts(c.lead, 2)} better than the ${n(c.calls)} that had just jumped, too little to tell from luck. Companies that later failed are missing, so this cannot say whether to stay away.`;
  if (id === "AGE") return `${sig25.from.slice(0, 4) === "2012" ? "On stocks, 2013" : "On stocks"} to ${sig25.to.slice(0, 4)}: those that had just turned up did ${pts(c.lead)} worse over the next 21 sessions than those seven or more months up. That is not clear of luck, so waiting for a fresh trend is not shown to help.`;
  if (id === "VM1") return `No. On single stocks, ${YEARS}, owning less after a wild month left ${pts(c.lead)} a month less than owning the usual amount, after costs. On large, middle and small US stocks as groups, since 1929, it did not pass either.`;
  return `${first}: ${n(c.calls)} trades ended ${side(c.lead)} SPY each, after costs. It did not pass.`;
}
export const cellVerdict = (id: string): Verdict => { const v = cellOf(id).verdict; return v === "cannot tell" ? "too few to tell" : v; };
export function sig25Outcome(): Outcome {
  const by = (v: Sig25Cell["verdict"]) => sig25.cells.filter((c) => c.verdict === v).length, passed = by("passed"), few = by("cannot tell");
  const verdict: Verdict = passed ? "passed in part" : few === sig25.cells.length ? "too few to tell" : "did not pass";
  return { registerId: sig25.registerId, verdict, said: `${passed} of ${sig25.cells.length} questions passed; ${by("did not pass")} did not and ${few} cannot be told (stocks that just jumped). A 15% stop left ${pts(cellOf("STOP").lead)} a trade less than keeping the stock, and a bounce setup ended ${pts(cellOf("BOUNCE").lead)} behind SPY. The correction counted ${n(sig25.tests)} tests. The new-against-old-uptrend question was scored ${sig25.ageScoredBefore.length + 1} times, to mend two slips a second program found; its answer did not change.` };
}
/** Each square's own verdict, for the strategy map. */
export function sig25CellVerdicts(): Record<string, Verdict> {
  const of = { VM: "VM1", EXT: "MAX", EXEC: "STOP", REV: "BOUNCE", XM: "STRONG", TR: "AGE" };
  return Object.fromEntries(Object.entries(of).flatMap(([f, id]) => ["L", "M", "S"].map((m) => [`${f} ${m}`, cellVerdict(id)])));
}
