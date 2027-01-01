// sent7: the rules that were judged once on 200 titles and failed their bar (judged-results.ts). No page uses them; only
// scripts/sent7-judge.mjs does. In a server file, so their patterns never reach a browser; moved here unchanged after the judging.
import { stanceOf } from "../sentiment-core/stance.ts";
import { flat } from "./pieces.ts";

export type Topic = "rates" | "economy" | "banks" | "money" | "other";
export type Tone = "cautious" | "hopeful" | "neither";

// ------------------------------------------------------------------ what it is on

/** The class whose word stands first in the title (three phrases go before all others); no word, other. Written on 100 titles kept apart, before the judging. */
const WORDS: ReadonlyArray<readonly [Exclude<Topic, "other">, RegExp]> = [
  ["money", /\b(?:payments?|cash|banknotes?|coins?|stablecoins?|crypto\w*|token(?:s|i[sz]\w*)?(?! investment)|cbdcs?|digital (?:euro|pound|yen|franc|dollar|currenc(?:y|ies)|money|assets?))\b/i],
  ["rates", /\b(?:\w*inflation\w*|prices?|pricing|monetary|interest rates?(?! caps?)|policy rates?|rate (?:cuts?|hikes?|decision)|r-star|phillips curve|balance sheets?|reserves|central banking|rising (?:\w+ )?costs)\b|\br\*/i],
  ["banks", /\b(?:(?<!central )(?<!reserve )banks?|(?<!central )banking|bankers?|nonbanks?|nbfis?|lend(?:s|ers?|ing)?|loans?|borrow\w*|credit|liquidity|mortgages?|overdraft|bonds?|treasur(?:y|ies)|investment funds?|hedge funds?|financial (?:markets?|stability|system|sector|frontier|inclusion|regulat\w+|services)|supervis\w+|regulat\w+|stress test\w*|capital (?:requirements?|markets?)|insur\w+|defi|equity|interest rate caps?|fraud)\b/i],
  ["economy", /\b(?:econom(?:y|ies|ics?)|macroeconom\w+|growth|labou?r|jobs?|employment|unemployment|hiring|wages?|earnings|pay|workers?|workforce|productivity|trade|tariffs?|exports?|hous(?:e|ing|ehold|eholds)|consum\w+|spending|gdp|incomes?|fiscal|public debt|business(?:es)?|firms?|compan(?:y|ies)|industr\w+|k-shaped|communit(?:y|ies)|competitiveness|demograph\w+|living standards|inequality|outlook|model forecast)\b/i],
];
export function topicOf(title: string): Topic {
  if (/\br-star\b|\bset prices\b|\bpassing them on\b/i.test(flat(title))) return "rates";
  let best: Topic = "other", at = Infinity;
  for (const [topic, re] of WORDS) { const m = re.exec(flat(title)); if (m && m.index < at) { at = m.index; best = topic; } }
  return best;
}
/** The site's own word rules on the title alone, by the table for the market as a whole. Not changed for this use. */
export function toneOf(title: string): Tone {
  const s = stanceOf("index", title).stance;
  return s === "negative" ? "cautious" : s === "positive" ? "hopeful" : "neither";
}
