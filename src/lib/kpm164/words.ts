// kpm164: a row of Best bets in words for somebody who never made a bet: the bet, where, the most to pay, why, and
// how sure we are. kpm157/words.ts hardWords() is the rule for easy words; words.test.ts holds every row to it. Pure.
import { MAX_COMPARE_AGE_MIN, quoteMinutes } from "../quote-age.ts";
import type { BestBet } from "../best-bets.ts";
import { sideChance } from "../kpm170/newer.ts";
import type { Limit } from "./one-row.ts";

export const RECORD_LINE = "We also write a list down each day, to check later if it was right. That list is our older one. Its rows and prices can differ from these.";
export const cents = (p: number) => { const c = Math.round(p * 1000) / 10; return `${Number.isInteger(c) ? c : c.toFixed(1)}¢`; };
export const usd = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const VENUE = { kalshi: "Kalshi", polymarket: "Polymarket" } as const;
const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** "6 minutes ago". */
export function agoEasy(at: string | null | undefined, now: number): string {
  const m = quoteMinutes(at, now);
  return m == null ? "at a time we do not know" : m < 1 ? "just now" : m < 120 ? `${some(Math.round(m), "minute")} ago` : m < 2880 ? `${some(Math.round(m / 60), "hour")} ago` : `${some(Math.round(m / 1440), "day")} ago`;
}
const old = (at: string | null | undefined, now: number) => { const m = quoteMinutes(at, now); return m == null || m > MAX_COMPARE_AGE_MIN; };
const inHundred = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))} times in 100`;

function limitWords(l: Limit, price: number, then: boolean): string {
  const costs = then ? `It cost ${cents(price)} when we looked` : `It costs ${cents(price)} now`;
  if (l.is === "upTo") return `Good up to ${cents(l.most)} a share, before the fee. ${costs}, so ${then ? "it was" : "it is"} low enough. Above ${cents(l.most)}, leave it.`;
  if (l.is === "doubt") return l.most == null ? "No price is low enough for us. At today's price our doubt is bigger than the gap, so leave it." : `Good up to ${cents(l.most)} a share, before the fee. ${costs}, and that is too much. Our numbers can be wrong by a few points. So at today's price our doubt is bigger than the gap. Leave it unless the price falls.`;
  if (l.is === "cheaper") return `Only if you want this bet anyway. Then it is good up to ${cents(l.most)} a share here, before the fee. Above that, the other exchange is cheaper.`;
  if (l.is === "both") return "Good up to 99¢ for the two together, with the fees. At $1 there is nothing left to win.";
  if (l.is === "bothGone") return "Not at today's prices. The two now cost $1 or more together, so there is nothing left to win.";
  if (l.is === "set") return `Good only while all of it costs less than ${usd(l.pays)}, with the fees.`;
  if (l.why === "old figure") return "We cannot say what to pay at most. The number we compare with is much older than the price, so it may miss some news.";
  return l.why === "no chance of ours" ? "We cannot say what to pay at most. We have no number for how likely this is." : "We cannot say what to pay at most. We could not work one out.";
}

export type Line = { label: string; text: string };
export type Face = { lines: Line[]; /** Why a row that looks the same stands apart. */ apart: string[] };
export function faceOf(r: BestBet, now: number): Face | null {
  const one = r.one, l = r.leg, s = r.second, why = r.reason.type;
  if (!one) return null;
  const side = (x: "yes" | "no") => (x === "yes" ? "Yes" : "No"), pick = `${side(l.side)}${r.outcome ? ` on ${r.outcome}` : ""}`;
  const warn = (at: string | null) => (old(at, now) ? " That is old, so look at the price there first." : "");
  const lines: Line[] = [];
  const cross = r.key.startsWith("lock-in:set:cross:");
  if (r.setLegs.length) {
    lines.push({ label: "The bet", text: cross ? one.yesOn ? `Two bets: Yes on ${VENUE[one.yesOn]} and No on ${VENUE[one.yesOn === "kalshi" ? "polymarket" : "kalshi"]}.` : "Both sides of one question, one side on each exchange." : r.key.startsWith("lock-in:set:field-") ? `${r.key.startsWith("lock-in:set:field-no:") ? "No" : "Yes"} on every one of the ${r.setLegs.length} answers to this question. You need them all.` : r.setLegs.length === 2 ? "Two bets on one exchange: Yes on the first and No on the second. Both are named below." : `${r.setLegs.length} bets that go together. You need them all.` });
    lines.push({ label: "Where", text: `${cross ? "Kalshi and Polymarket." : `${VENUE[l.venue]}.`} All of it costs ${usd(r.cost)} with the fees, and pays back ${usd(r.cost + (r.payoff.perShare ?? 0))}. We read these prices ${agoEasy(l.quoteAt, now)}.${warn(l.quoteAt)}` });
  } else if (s) {
    lines.push({ label: "The bet", text: `Two bets: ${side(l.side)} on ${VENUE[l.venue]} and ${side(s.side)} on ${VENUE[s.venue]}${r.outcome ? `, both on ${r.outcome}` : ""}.` });
    lines.push({ label: "Where", text: `${VENUE[l.venue]}: ${side(l.side)} costs ${cents(l.price)} a share, read ${agoEasy(l.quoteAt, now)}. ${VENUE[s.venue]}: ${side(s.side)} costs ${cents(s.price)} a share, read ${agoEasy(s.quoteAt, now)}. The two cost ${cents(r.cost)} with both fees.` });
  } else {
    const o = one.other;
    lines.push({ label: "The bet", text: `${pick}.` });
    lines.push({ label: "Where", text: `${VENUE[l.venue]}. A share of ${side(l.side)} costs ${cents(l.price)} before the fee, ${cents(l.cost)} with it. We read this price ${agoEasy(l.quoteAt, now)}.${warn(l.quoteAt)}${o ? one.otherOld ? ` ${VENUE[o.venue]} had it for ${cents(o.cost)} with its fee. But that price was read ${agoEasy(o.quoteAt, now)}, so we do not use it.` : ` The same bet on ${VENUE[o.venue]} costs ${cents(o.cost)} with its fee, read ${agoEasy(o.quoteAt, now)}.` : ""}` });
  }
  lines.push({ label: "Pay at most", text: limitWords(one.limit, l.price, old(l.quoteAt, now)) });
  const chance = r.implied == null ? null : inHundred(r.implied);
  lines.push({ label: "Why", text: why === "lock-in" && r.setLegs.length && !cross ? "However it ends, the set should pay back more than it costs. That holds only if you get every bet in it."
    : why === "lock-in" ? "Buy the same number of shares on each side. One side should then pay $1 a share. As far as our check shows, both are paid by the same rules."
    : why === "price-saving" ? `It is the same bet on both exchanges, and it costs less here. We do not say that ${side(l.side)} is right, so this is not a tip.`
    : why === "divergence" ? `${/^The price moved/.test(r.reason.sentence) ? "The price moved a lot in one day, and we found no news that explains it." : "The news leans one way now, and the price has not moved."}${one.spare ? ` ${one.spare.from === "ours" ? "Our own number says" : "Other sources say"} ${side(l.side)} is right about ${inHundred(sideChance(one.spare, l.side))}.${one.spare.from === "ours" ? " We made it from past coin prices, and it is not proven." : " They can be wrong too."} At this cost ${side(l.side)} must be right about ${inHundred(r.cost)} to get your money back.` : ""}`
    : one.newer ? `Our own number says ${side(l.side)} is right about ${inHundred(sideChance(one.newer, l.side))}. We made it from past coin prices, and it is not proven. The number from other sources is too old to use. At this cost ${side(l.side)} must be right about ${inHundred(r.cost)} to get your money back.`
    : chance == null ? "Our number and the price do not agree."
    : `${why === "model-flag" ? "Our own numbers say" : r.noFresh ? "Some time ago, other sources said" : r.outside?.n === 1 ? "One other source says" : "Other sources say"} ${side(l.side)} is right ${r.orMore && /^\d/.test(chance) ? "at least" : "about"} ${chance}. At this cost it must be right about ${inHundred(r.cost)} to get your money back.` });
  lines.push({ label: "How sure", text: r.tested.badge === "Passed" ? "This kind of bet passed its test. It can still lose." : why === "lock-in" && r.setLegs.length && !cross ? "Not proven yet. It fails if you get only a part of the set."
    : why === "lock-in" ? "Not proven yet. It fails if you get only one side, or if the two are paid by different rules." : r.tested.badge === "Did not pass" ? "This kind of bet failed its test. You can lose all you pay." : `Not proven yet.${r.outside?.unsure ? ` We could not check that ${r.outside.n === 1 ? "the other source asks" : "the other sources all ask"} the very same question.` : ""} You can lose all you pay.` });
  return { lines, apart: [...new Set((one.apart ?? []).map((a) => a.easy))] };
}
