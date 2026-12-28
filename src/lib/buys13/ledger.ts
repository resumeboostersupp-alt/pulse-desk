// buys13: the test ledger's reading of the round's two descriptive entries. Every figure from results.ts; none typed here.
import { buys13Results as r } from "./results.ts";

export const buys13Split = r.split, buys13Steady = r.steady;

type Out = { registerId: string; verdict: "descriptive record"; said: string };
const pc = (x: number) => `${Math.round(x * 100)}%`;
const years = (months: number) => (months / 12).toFixed(1);
const WORD: Record<string, string> = { market: "market", sector: "sector", size: "company size", single: "single stocks" };

export function splitLedger(): Out {
  const s = r.split.lists.find((l: { id: string }) => l.id === "strict"), w = s.without[s.shortens], t = s.without.allTilts;
  return {
    registerId: r.split.registerId, verdict: "descriptive record",
    said: `The stock BUY's swing against SPY comes from single stocks (${pc(s.shares.single)}), company size (${pc(s.shares.size)}), sector (${pc(s.shares.sector)}) and market tilt (${pc(s.shares.market)}). To find a true gain of one point every 20 sessions its forward test needs about ${years(s.months.one)} years of lists. Taking out ${WORD[s.shortens]} shortens that most, to ${years(w.months.one)}; taking out all three tilts, to ${years(t.months.one)}. Only swings were read, never a gain or loss.`,
  };
}
export function steadyLedger(): Out {
  const s = r.steady;
  return {
    registerId: r.steady.registerId, verdict: "descriptive record",
    said: `A list with SPY's own sector, size and market tilts that leans towards the older BUY's stocks (about ${s.buys.median} of them; ${pc(s.active.median)} of its money differs from SPY's stand-in) swings ${(s.decidingNoise * 100).toFixed(2)} points a 20-session block against SPY. A true gain of half a point every 20 sessions would show in about ${Math.ceil(s.decidingMonths.half)} months, so ${s.forwardFollows ? "one forward test in shadow follows" : "no forward test follows"}. For that its BUYs would have to beat the companies they replace by ${(s.neededGainOfBuys * 100).toFixed(1)} points before costs, several times what past tests found for this BUY. Its past gain or loss was not read.`,
  };
}
