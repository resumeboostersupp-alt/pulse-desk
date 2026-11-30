// The recommendation field: one sentence on what the scored evidence supports,
// and the reasons, each with its number.
//
// Rules of the field:
//  - It only repeats what a script in this project has scored. If nothing
//    scored points anywhere, it says so.
//  - It is the same for everyone looking at the page. It knows nothing about
//    the reader, so it is not advice about whether they should own something.
//  - It never calls a direction, because nothing scored here predicts one.
import type { EntryClass, EntryLevel } from "./entry.ts";
import { entryVerdict } from "./entry.ts";
import type { TrendRow } from "./trend.ts";

export type Recommendation = {
  /** Two or three words for scanning a list: "Candidate", "Caution", "No signal". */
  headline: string;
  /** The sentence shown in the field. */
  text: string;
  /** "act" when the evidence favors doing something specific, "caution" for a risk flag, "none" when it favors nothing. */
  tone: "act" | "caution" | "none";
  why: string[];
};

const pc = (x: number, digits = 1) => `${(Math.abs(x) * 100).toFixed(digits)}%`;
const KIND: Record<string, string> = { equity: "stocks and funds", crypto: "coins", fx: "currencies", futures: "futures" };

export type AssetInput = {
  kind: string;
  symbol: string;
  /** Whether the price is above where it was twelve months ago. null when there is too little history. */
  up12: boolean | null;
  scored: EntryClass | undefined;
  levels: EntryLevel[];
  /** This class's scored result for the twelve-month trend rule. */
  trend: TrendRow | undefined;
  /** Where the stock sits among the past year's winners, when it is in the top tenth. */
  momentum?: { rank: number; of: number; gain: number } | null;
  /** The scored record of that rule: its edge per month in each half, how often it won, and whether it cleared the bar. */
  momentumRecord?: { first: number; second: number; winMonths: number; months: number; proven: boolean; worstFall: number; allWorstFall: number; caveat?: string } | null;
  /** Formats a price the way the page does. */
  price: (n: number) => string;
};

export function recommendAsset(input: AssetInput): Recommendation {
  const group = KIND[input.kind] ?? input.kind;
  const why: string[] = [];
  const half = input.scored?.rows.find((row) => row.odds === 0.5);
  const level = input.levels.find((l) => l.odds === 0.5);
  const verdict = half ? entryVerdict(half) : null;

  // 1. Direction: nothing here predicts it.
  why.push(`Direction: none of the scored methods (price patterns, five trend rules, thirteen macro states, four screens) told whether ${group} rise or fall next, so this field never says buy or sell.`);

  // 2. Timing an entry: this is scored, and it differs by asset class.
  let text: string;
  let tone: Recommendation["tone"] = "none";
  if (half && verdict === "costs") {
    text = `No call on direction. If you are buying ${input.symbol} anyway, buy at the market rather than waiting for a dip.`;
    tone = "act";
    why.push(`Timing: in ${group}, waiting at a level with a 50% chance of filling made the average entry ${pc(half.improvement, 2)} worse than buying at once, on ${half.fills.n.toLocaleString()} cases the levels were not built on. When the order missed, the price had usually moved up without it.`);
  } else if (half && verdict === "pays" && level) {
    text = `No call on direction. If you are buying ${input.symbol} anyway, a resting order near ${input.price(level.price)} has given a better average entry than buying at once.`;
    tone = "act";
    why.push(`Timing: in ${group}, waiting at the level with a 50% chance of filling improved the average entry by ${pc(half.improvement, 2)} (give or take ${pc(half.improvementSe, 2)}) on ${half.fills.n.toLocaleString()} cases. It filled ${pc(half.fills.hits / Math.max(1, half.fills.n), 0)} of the time, so about half the time you are left buying later instead. The margin is thin and comes from one stretch of history.`);
  } else {
    text = `No call on direction, and no edge in timing: for ${input.symbol}, buying now or waiting at a lower level has made no measurable difference.`;
    if (half) why.push(`Timing: in ${group}, waiting at the 50% level changed the average entry by ${half.improvement >= 0 ? "+" : "−"}${pc(half.improvement, 2)}, give or take ${pc(half.improvementSe, 2)}, which is no difference.`);
    else why.push("Timing: this asset class has no scored entry levels yet.");
  }

  // 3. Risk: the twelve-month trend is scored as a way to cut falls, not to pick direction.
  const t = input.trend;
  if (t && input.up12 != null) {
    const cut = Math.abs(t.always.worstFall) - Math.abs(t.trend.worstFall);
    const useful = cut >= 0.1 && t.trend.ratio >= t.always.ratio;
    if (!input.up12 && useful) {
      tone = "caution";
      text = `Caution: ${input.symbol} is below where it was twelve months ago. ${text.replace(/^No call on direction\. /, "")}`;
      why.push(`Risk: holding ${group} only while above their twelve-month level cut the worst fall from ${pc(t.always.worstFall, 0)} to ${pc(t.trend.worstFall, 0)} (${t.from} to ${t.to}), at a cost of ${pc(t.always.yearly - t.trend.yearly, 0)} a year in return. ${input.symbol} is currently below that level.`);
    } else if (useful) {
      why.push(`Risk: ${input.symbol} is above where it was twelve months ago, so the trend flag is off. That rule cut the worst fall in ${group} from ${pc(t.always.worstFall, 0)} to ${pc(t.trend.worstFall, 0)}; it does not predict the next month.`);
    } else {
      why.push(`Risk: the twelve-month trend rule did not improve return for the risk taken in ${group}, so it is not used as a flag here.`);
    }
  }
  // 4. The one lead on which stocks: the past year's winners.
  let headline = tone === "caution" ? "Caution" : "No signal";
  const m = input.momentum;
  const record = input.momentumRecord;
  if (m && record && tone !== "caution") {
    headline = record.proven ? "Candidate" : "Candidate, unproven";
    text = `Candidate: ${input.symbol} is among the past year's strongest stocks (rank ${m.rank.toLocaleString()} of ${m.of.toLocaleString()}). ${text.replace(/^No call on direction\. /, "").replace(/^No call on direction, and/, "There is")}`;
    why.unshift(`Why it is a candidate: it gained ${pc(m.gain, 0)} over the eleven months ending a month before the ranking. Stocks in that top tenth went on to beat the average stock in ${Math.round(record.winMonths * 100)}% of ${record.months} months, by ${pc(record.first, 1)} a month in the first half of that history and ${pc(record.second, 1)} in the second. ${record.proven ? "That cleared this site's bar in both halves." : "That is a real lead but it did not clear this site's bar in both halves, so it is not proven."}`);
    why.splice(1, 0, `What can go wrong: this is about the group, not this one stock, and the group lost in ${100 - Math.round(record.winMonths * 100)}% of months. Its worst fall was ${pc(record.worstFall, 0)}, against ${pc(record.allWorstFall, 0)} for every stock. The test also used only companies that are still large today, which flatters it.${record.caveat ? ` ${record.caveat}` : ""}`);
  }
  why.push("This is what the scored evidence supports for anyone looking at this page. It knows nothing about your situation.");
  return { headline, text, tone, why };
}

export type EventInput = {
  /** What is being priced, in a few words. */
  subject: string;
  crowdFavorite: { label: string; p: number } | null;
  oursFavorite: { label: string; p: number } | null;
  settled: boolean;
  /** Miss scores on settled contracts: lower is better. */
  crowdScore: number | null;
  oursScore: number | null;
  scoredOn: number;
};

/** For an event with a crowd price and a model beside it: which of the two to believe. */
export function recommendEvent(input: EventInput): Recommendation {
  const why: string[] = [];
  if (input.settled) {
    return { headline: "Decided", text: `Nothing to act on: ${input.subject} is all but decided.`, tone: "none", why: ["The crowd's top price is 90% or more. What is left is a price for certainty, not a forecast."] };
  }
  if (!input.crowdFavorite) return { headline: "No price", text: `Nothing to act on: no contract for ${input.subject} has a tight quote.`, tone: "none", why: ["A wide gap between the bid and the ask is not a price anyone agreed on."] };
  const crowdBetter = input.crowdScore != null && input.oursScore != null && input.crowdScore < input.oursScore;
  if (input.crowdScore != null && input.oursScore != null) {
    why.push(`On ${input.scoredOn.toLocaleString()} settled contracts the crowd's miss score was ${input.crowdScore.toFixed(3)} and this site's model scored ${input.oursScore.toFixed(3)} (lower is better; always saying 50% scores 0.250).`);
  }
  const agree = input.oursFavorite && input.oursFavorite.label === input.crowdFavorite.label;
  if (input.oursFavorite && !agree) why.push(`The model's favorite is “${input.oursFavorite.label}” at ${pc(input.oursFavorite.p, 0)}. Where the two have disagreed on settled contracts, the crowd has usually been right.`);
  if (agree) why.push("The model's favorite is the same.");
  why.push(`A price of ${pc(input.crowdFavorite.p, 0)} already pays out as if it happens ${pc(input.crowdFavorite.p, 0)} of the time, so agreeing with it is the best estimate, not an edge.`);
  return {
    headline: "Crowd's pick",
    text: crowdBetter || input.oursScore == null
      ? `Most likely: “${input.crowdFavorite.label}”, at the crowd's ${pc(input.crowdFavorite.p, 0)}. Take the crowd's price as the estimate; no edge here.`
      : `Most likely: “${input.crowdFavorite.label}”, at the crowd's ${pc(input.crowdFavorite.p, 0)}.`,
    tone: "none",
    why,
  };
}
