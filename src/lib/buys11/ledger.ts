// buys11: the test ledger's reading of the round's three descriptive entries. Every figure from results.ts; none typed here.
import { buys11Results as r } from "./results.ts";
import { IDS_B11 } from "./study.ts";

/** The three entries of the one reading, each with its own register id. */
export const buys11Bad = r.bad, buys11Crowd = r.crowd, buys11Flips = r.flips;

type Out = { registerId: string; verdict: "descriptive record"; said: string };
const pts = (x: number) => `${Math.abs(x * 100).toFixed(1)} points ${x < 0 ? "behind" : "ahead of"}`;
const pc = (x: number) => `${Math.round(x * 100)}%`;
const n0 = (x: number) => x.toLocaleString("en-US");
const out = (registerId: string, said: string): Out => ({ registerId, verdict: "descriptive record", said });

export function badLedger(): Out {
  const b = r.bad, a = b.againstSpy, own = b.ownReturn, fell = own.circumstances.find((c: { id: string }) => c.id === "spy-fell");
  return out(IDS_B11.bad, `${n0(b.data.counted)} sessions, ${b.data.from} to ${b.data.to}. The worst tenth ended ${pts(a.mean)} SPY over 20 sessions, in ${a.stretches.length} separate stretches. ${a.named.length ? "" : "None of the ten circumstances met the rule for being named as how it loses to SPY. "}In money lost, SPY fell 3% or more in ${fell.stretches} of the ${fell.ofStretches} worst stretches: seen only afterwards, so not a warning sign. Companies that stopped trading are almost all missing from the prices, so the worst was probably worse.`);
}
export function crowdLedger(): Out {
  const c = r.crowd.all, w = c.withoutSpy;
  return out(IDS_B11.crowd, `On the middle session of ${n0(c.sessions)} the list held ${c.names.median} stocks that had moved like ${c.bets.median.toFixed(1)} separate ones over 60 sessions; as many other easily traded stocks, like ${c.drawBets.median.toFixed(1)}. With SPY's own moves taken off: ${w.bets.median.toFixed(1)} against ${w.drawBets.median.toFixed(1)}. One sector held 30% or more of the list on ${pc(c.sector30)} of sessions. No return was read.`);
}
export function flipsLedger(): Out {
  const f = r.flips, y = f.stockYears, c = f.cells.first10DaysBack;
  return out(IDS_B11.flips, `From ${y.from}, SPY crossed its 200-day average ${y.flips} times in ${y.stretches} separate stretches; ${y.offBackWithin10} of the ${y.offsFinished} times the list went off, it was back within 10 sessions. BUYs given in the first 10 sessions of a return ended ${pts(c.gap)} other easily traded stocks over 20 sessions (${c.stretches} stretches), so waiting longer has no support and no forward test was started.`);
}
