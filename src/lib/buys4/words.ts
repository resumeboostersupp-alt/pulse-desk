// buys4: the test ledger's reading of the two history studies. Verdicts and figures from results.ts; none typed here.
import { buys4Results as r } from "./results.ts";
import { IDS_B4 } from "./study.ts";

/** One export per register entry, for the ledger and its "all figures" fold. */
export const buys4Veto = r?.veto ?? null;
export const buys4NoCall = r?.noCall ?? null;

type Out = { registerId: string; verdict: "passed" | "did not pass" | "too few to tell" | "not yet run"; said: string };
const pts = (x: number | null | undefined) => (x == null ? "not measured" : `${x >= 0 ? "+" : "-"}${Math.abs(x * 100).toFixed(2)}%`);
const t1 = (x: number | null | undefined) => (x == null ? "none" : x.toFixed(1));
const n0 = (x: number) => x.toLocaleString("en-US");
const waiting = (registerId: string): Out => ({ registerId, verdict: "not yet run", said: "Written down in advance; not run yet." });
/* eslint-disable @typescript-eslint/no-explicit-any */

export function vetoLedger(): Out {
  if (!buys4Veto) return waiting(IDS_B4.veto);
  const cells = buys4Veto.cells.map((c: any) => {
    const s = c.confirmation;
    return `Without the lowest ${Math.round(c.q * 100)}% of all stocks by the model's 120-session chance (${n0(s.leftOut)} of ${n0(s.buys)} BUYs left out, ${s.dates} dates from April 2020 in ${s.gain.blocks} separate stretches): ${pts(s.gain.mean)} a BUY over 120 sessions (t ${t1(s.gain.t)}), and the BUYs kept came to ${pts(s.spy.mean)} against SPY after costs (t ${t1(s.spy.t)}). ${c.verdict === "passed" ? "It passed" : "Why not"}: ${c.why}.`;
  });
  return { registerId: IDS_B4.veto, verdict: buys4Veto.verdict, said: cells.join(" ") };
}

export const NO_CALL_WORDS: Record<string, string> = {
  SPY200: "SPY is at or under its 200-day average", SPY63: "SPY is no higher than 63 sessions before", WILD: "SPY's volatility is 20% a year or more",
  TREND: "under half of stocks have their 50-day average over their 200-day", BREADTH: "under 40% of stocks are over their 50-day average",
  FEW: "far fewer stocks than usual read BUY", OWNANY: "its last twelve finished rounds trailed other stocks", OWNSPY: "its last twelve finished rounds trailed SPY",
};
export function noCallLedger(): Out {
  const x = buys4NoCall;
  if (!x) return waiting(IDS_B4.noCall);
  if (!x.confirmation) return { registerId: IDS_B4.noCall, verdict: x.verdict, said: `None of 8 rules for making no call qualified on the dates to 2019, so no later date was read: ${x.why}.` };
  const c = x.confirmation;
  return { registerId: IDS_B4.noCall, verdict: x.verdict, said: `Chosen of 8 on dates to 2019: no BUY when ${NO_CALL_WORDS[x.chosen]}. Scored once on ${c.dates} dates from April 2020: silent on ${c.silent} of them in ${c.spells} spells. BUYs came to ${pts(c.quiet.mean)} against SPY after costs on silent dates and ${pts(c.spoken.mean)} (t ${t1(c.spoken.t)}) on the others, a difference of ${pts(c.D)} (t ${t1(c.t)}). ${x.verdict === "passed" ? "It passed" : "Why not"}: ${x.why}.` };
}
