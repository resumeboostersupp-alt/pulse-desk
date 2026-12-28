// buys12: the test ledger's reading of the round's two descriptive entries. Every figure from results.ts; none typed here.
import { buys12Results as r } from "./results.ts";

export const buys12League = r.league, buys12Calls = r.calls;

type Out = { registerId: string; verdict: "descriptive record"; said: string };
const n0 = (x: number) => x.toLocaleString("en-US");
const pct = (x: number) => `${x >= 0 ? "+" : "-"}${Math.abs(x * 100).toFixed(2)}%`;
const share = (x: number) => `${Math.round(x * 100)}%`;

export function leagueLedger(): Out {
  const l = r.league, best = l.againstSpy.top[0];
  const left = l.survivors.length ? `${l.survivors.length} cleared the bar set beforehand` : "none cleared the bar set beforehand (a 95% chance of being above zero, after costs, on new dates, never later found fragile)";
  return {
    registerId: l.registerId, verdict: "descriptive record",
    said: `${n0(l.cells)} stored figures from ${l.entries} judged tests of ${l.ideas} stock and fund ideas, each pulled back for the number tried. Against SPY, ${left}. The nearest (${best.label}, ${share(best.above)}) was later broken by its own check. Against other stocks ${l.rankingLeads.length} figures cleared it: those only say which stocks did less badly than others. ${l.combinedCallFollows ? "One combined call may be tested forward." : "So no combined call was built or registered."}`,
  };
}
export function callsLedger(): Out {
  const rows = r.calls.rows, of = (s: string) => rows.filter((x) => x.sure === s);
  const test = rows.find((x) => x.id === "buy-test")!, every = rows.find((x) => x.id === "buy-all")!, year = rows.find((x) => x.id === "best-formula")!, earlier = rows.find((x) => x.id === "best-formula-earlier")!;
  return {
    registerId: r.calls.registerId, verdict: "descriptive record",
    said: `Against SPY after costs over 20 sessions the stock BUY stands at ${pct(test.net!)} in its test and ${pct(every.net!)} over every session since December 2012. Clearly behind: ${of("clearly behind").map((x) => x.call.replace("Swing setup: ", "")).join(", ")}. The Best buys formula was ahead in the one year it was tested (${pct(year.net!)}) and level on the earlier dates it had not seen (${pct(earlier.net!)}, t ${earlier.t!.toFixed(1)}). The value score, the Best buys list and the explosive list have no past figure against SPY.`,
  };
}
