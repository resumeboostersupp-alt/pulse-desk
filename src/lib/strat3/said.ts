// strat3: what the pages and the test ledger say about the interest in holding a currency. Every figure of ours is read from results.ts.
import type { PolicyRate, RateGap } from "../tab-extras.ts";
import type { Outcome } from "../test-ledger.ts";
import { strat3 } from "./results.ts";

const day = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const short = () => Math.abs(strat3.interest.mean).toFixed(1);
/** What the gap pays or costs someone who holds the first currency against the second for a year. No word on where the price goes. */
export function interestWords(gap: RateGap | null | undefined, rates: Partial<Record<string, Pick<PolicyRate, "rate" | "date">>>): string {
  if (!gap) return "We keep no central bank rates for this pair.";
  const b = rates[gap.base], q = rates[gap.quote];
  if (gap.gap === null || !b || !q) return `We have no current central bank rate for ${gap.missing.join(" or ") || "this pair"}, so we cannot say what holding it for a year pays or costs in interest.`;
  const x = Math.abs(gap.gap), what = x < 0.05 ? "neither earns nor pays much interest" : `${gap.gap > 0 ? "earns" : "pays"} about ${x.toFixed(1)}% of the amount in interest`;
  const beside = [gap.base, gap.quote].includes("USD") ? ` A broker's rates differ: from ${strat3.interest.from} to ${strat3.interest.to} the dollar fund UUP earned about ${short()} points a year less than such rates say, even after we add back its fee.` : " A broker's own rates differ.";
  return `At central bank rates, someone who holds ${gap.base} against ${gap.quote} for a year ${what} (${gap.base} ${b.rate.toFixed(2)}% as of ${day(b.date)}; ${gap.quote} ${q.rate.toFixed(2)}% as of ${day(q.date)}). The price can move by far more.${beside}`;
}
export function currencyLineOutcome(): Outcome {
  const s = strat3, i = s.interest;
  return { registerId: s.registerId, verdict: s.holds ? "passed" : "did not pass", said: `Month by month the line followed the dollar fund UUP closely over ${s.months} months (correlation ${s.fundCorr.toFixed(2)}), but two of the bars set beforehand were missed. The interest alone, year by year, was off by ${i.rms.toFixed(2)} points where ${i.bar.toFixed(2)} was allowed: the fund earned about ${short()} points a year less than central bank rates say. And the yen's prices matched a second record less well than asked (${s.yen.corr.toFixed(3)} against ${s.yen.bar}). So no currency strategy was tried. Two programs written apart agree on every day.` };
}
