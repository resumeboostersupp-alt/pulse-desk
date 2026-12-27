// buys3: the test ledger's reading of the round's four entries. Verdicts and figures from results.ts; none typed here.
import { buys3Base as base, buys3Cost as cost, buys3Failed as failed, buys3Hold as hold } from "./results.ts";
import { IDS3 } from "./study.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Out = { registerId: string; verdict: "passed" | "passed in part" | "did not pass" | "too few to tell" | "descriptive record" | "not yet run"; said: string };
const p2 = (x: number | null | undefined) => (x == null ? "not measured" : `${(x * 100).toFixed(2)}%`);
const signed = (x: number | null | undefined) => (x == null ? "not measured" : `${x >= 0 ? "+" : "-"}${Math.abs(x * 100).toFixed(2)}%`);
const pts = (x: number) => `${Math.abs(x * 100).toFixed(1)} points ${x >= 0 ? "ahead of" : "behind"}`;
const t1 = (x: number | null | undefined) => (x == null ? "none" : x.toFixed(1));
const waiting = (registerId: string, verdict: Out["verdict"] = "descriptive record"): Out => ({ registerId, verdict, said: "Written down in advance with its expected answer; not run yet." });

export function baseLedger(): Out {
  const r = base as any;
  if (!r) return waiting(IDS3.base);
  const s = r.stored.all, c = r.companies.all;
  return { registerId: IDS3.base, verdict: "descriptive record", said: `${r.membership.notCompanies.toLocaleString("en-US")} of ${r.membership.series.toLocaleString("en-US")} price series are funds or names not in the filings store. With them out of the BUYs and the comparison, the Signal card's BUY is ${signed(c.gap)} against any other company over 20 sessions (t ${t1(c.t)}, n=${c.names.toLocaleString("en-US")}, ${c.dates} dates), against ${signed(s.gap)} (t ${t1(s.t)}) before. ${r.differs.length ? `Readings that differ: ${r.differs.join("; ")}.` : "No verdict or wording changes."}` };
}
export function costLedger(): Out {
  const r = cost as any;
  if (!r) return waiting(IDS3.cost);
  const b = r.bands;
  return { registerId: IDS3.cost, verdict: "descriptive record", said: `Estimated from daily prices of ${r.data.stocks.toLocaleString("en-US")} stocks, ${r.data.from.slice(0, 7)} to ${r.data.to.slice(0, 7)}; no bid or offer is stored. Upper ends of the gap between buyers and sellers: ${p2(Math.max(b.large.ar.high, b.large.edge.high))} where $100M or more trades a day and ${p2(Math.max(b.mid.ar.high, b.mid.edge.high))} between $20M and $100M. With 0.10% for slippage that makes a round trip of ${p2(b.large.roundTrip)} and ${p2(b.mid.roundTrip)}, against the ${p2(r.inUse)} every stock test charges.` };
}
export function failedLedger(): Out {
  const r = failed as any;
  if (!r) return waiting(IDS3.failed);
  const g = (h: number) => r.horizons[h].groups.all;
  return { registerId: IDS3.failed, verdict: "descriptive record", said: `${p2(g(20).missing)} of filers have no price series. The share missing and gone within 20, 120 and 250 sessions is ${p2(g(20).gone)}, ${p2(g(120).gone)} and ${p2(g(250).gone)}: if every one of them had lost everything, results against SPY would be worse by about that many points. This is a bound: why a company stopped filing is not stored.` };
}
export function holdLedger(): Out {
  const r = hold as any;
  if (!r) return waiting(IDS3.hold, "not yet run");
  const cells = (r.cells as any[]).map((c) => `${c.arm} held ${c.h} sessions: ${pts(c.confirmation.d.mean)} SPY (t ${t1(c.confirmation.d.t)}) and ${pts(c.confirmation.g.mean)} other liquid companies (t ${t1(c.confirmation.g.t)}), n=${c.confirmation.buys.toLocaleString("en-US")}, ${c.confirmation.dates} dates in ${c.confirmation.d.blocks} separate stretches; ${c.verdict}`);
  return { registerId: IDS3.hold, verdict: r.verdict, said: `After a round trip of ${p2(r.roundTrip.large)} to ${p2(r.roundTrip.mid)}, dates from 2017. ${cells.join(". ")}. Today's listings only.` };
}
