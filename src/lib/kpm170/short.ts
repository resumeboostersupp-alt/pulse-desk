// kpm170: a row of Best bets while it is closed: the bet, where and at what price, the most to pay, and one word on how sure
// we are; and the lines above the list. The whole of it is one tap away (kpm164/words.ts). hardWords() is the rule for easy
// words. Pure.
import { agoEasy, cents, usd, VENUE } from "../kpm164/words.ts";
import type { Limit } from "../kpm164/one-row.ts";
import { MAX_COMPARE_AGE_MIN, quoteMinutes } from "../quote-age.ts";
import { isCheapYes } from "../algo23/cheap-line.ts";
import type { BestBet } from "../best-bets.ts";

export const LOSE_ALL = "Not proven yet. You can lose all you pay.";
export const ORDER_LINE = "First does not mean safe: a bet near the top can still cost too much. Sets that pay soon come first. Then come the widest gaps between the price and how likely the bet looks.";
export const SHARE_LINE = "A share pays $1 if the bet is right, and $0 if it is wrong.";
export const JUMP_LINE = "Bets on one question stand together, so the numbers can jump.";
export const looksSame = (rank?: number) => `Looks like ${rank ? `#${rank}` : "another row"}, but it is not the same bet.`;
export const CHEAP_SHORT = "Cheap Yes bets like this lost money in our test.";
export const HALF = "It fails if you can buy only one side.", PART = "It fails if you can buy only a part of it.";

const side = (x: "yes" | "no") => (x === "yes" ? "Yes" : "No");
const isOld = (at: string | null, now: number) => { const m = quoteMinutes(at, now); return m == null || m > MAX_COMPARE_AGE_MIN; };
const isSet = (r: BestBet) => r.setLegs.length > 0 || r.second != null;
const oldest = (r: BestBet, now: number) => isOld(r.leg.quoteAt, now) || (r.second != null && isOld(r.second.quoteAt, now));

function limitShort(l: Limit, old: boolean): { text: string; dear: boolean } {
  const say = (text: string, dear = false) => ({ text, dear });
  if (l.is === "upTo") return say(`Pay at most ${cents(l.most)} plus fee.${old ? "" : " The price is low enough now."}`);
  if (l.is === "doubt") return l.most == null ? say("No price is low enough for us. Leave it.", true) : say(`${old ? "It cost" : "Costs"} too much${old ? "" : " now"}. Leave it unless it falls to ${cents(l.most)} plus fee.`, true);
  if (l.is === "cheaper") return say(`No tip. It costs less here than on the other site, up to ${cents(l.most)} plus fee.`);
  if (l.is === "both") return say("Pay at most 99¢ for the two, with fees.");
  if (l.is === "bothGone") return say("Costs too much now. Nothing is left to win.", true);
  if (l.is === "set") return say(`Pay less than ${usd(l.pays)} for all of it, with fees.`);
  return say(l.why === "old figure" ? "We cannot say what to pay: our number is old." : l.why === "no chance of ours" ? "We cannot say what to pay: we have no number for this." : "We cannot say what to pay.");
}

export type Short = { pick: string; where: string; limit: string; dear: boolean; sure: "Not proven" | "Passed its test" | "Failed its test"; notes: string[] };
/** The closed row; null for a row of the older list. `rankOf` gives the place of the row that looks the same. */
export function shortOf(r: BestBet, now: number, rankOf?: ReadonlyMap<string, number>): Short | null {
  const one = r.one, l = r.leg, s = r.second, old = oldest(r, now);
  if (!one) return null;
  const on = r.outcome ? `${r.outcome}: ` : "", n = r.setLegs.length, cross = r.key.startsWith("lock-in:set:cross:");
  const pick = cross ? `${on}${one.yesOn ? `Yes on ${VENUE[one.yesOn]}, No on ${VENUE[one.yesOn === "kalshi" ? "polymarket" : "kalshi"]}` : "both sides, one on each exchange"}`
    : r.key.startsWith("lock-in:set:field-") ? `${side(r.key.startsWith("lock-in:set:field-no:") ? "no" : "yes")} on all ${n} answers`
    : n ? `${n === 2 ? "Two" : n} bets you buy together`
    : s ? `${on}${side(l.side)} on ${VENUE[l.venue]}, ${side(s.side)} on ${VENUE[s.venue]}`
    : `${side(l.side)}${r.outcome ? ` on ${r.outcome}` : ""}`;
  const first = s && (Date.parse(s.quoteAt ?? "") || 0) < (Date.parse(l.quoteAt ?? "") || 0) ? s : l, read = `read ${agoEasy(first.quoteAt, now)}`;
  const where = n ? `${cross ? "" : `${VENUE[l.venue]}, `}${usd(r.cost)} for all of it, with fees, ${read}` : s ? `${cents(r.cost)} for the two, with fees, ${read}` : `${VENUE[l.venue]}, ${cents(l.price)} a share plus fee, ${read}`;
  const limit = limitShort(one.limit, old);
  return {
    pick, where, limit: `${old ? `Old price: look on ${(n && !cross) || !(n || s) ? VENUE[l.venue] : "both sites"} first. ` : ""}${limit.text}`, dear: limit.dear,
    sure: r.tested.badge === "Passed" ? "Passed its test" : r.tested.badge === "Did not pass" ? "Failed its test" : "Not proven",
    notes: [...(isSet(r) ? [s || cross ? HALF : PART] : []), ...(one.apart?.length ? [looksSame(one.apart.map((a) => rankOf?.get(a.with ?? "")).find((x) => x != null))] : []), ...(!isSet(r) && isCheapYes(l.side, l.price) ? [CHEAP_SHORT] : [])],
  };
}

/** How many single bets have a price we call low enough, and what the others say; every row of the list is counted once. */
export function countLine(rows: readonly BestBet[], now: number): string | null {
  const all = rows.filter((r) => r.one), singles = all.filter((r) => !isSet(r)), sets = all.length - singles.length;
  if (!all.length) return null;
  const is = (r: BestBet) => { const l = r.one!.limit; return l.is === "upTo" ? (oldest(r, now) ? "old" : "good") : l.is === "doubt" ? "dear" : l.is === "cheaper" ? "cheaper" : "none"; };
  const n = (k: string) => singles.filter((r) => is(r) === k).length, [good, dear, none, old, cheaper] = ["good", "dear", "none", "old", "cheaper"].map(n);
  const out: string[] = [];
  if (!singles.length) out.push("There is no single bet in this list right now.");
  else out.push(good ? `Right now ${good} of the ${singles.length} single bets in this list ${good === 1 ? "has" : "have"} a price we call low enough.` : "Right now no single bet in this list has a price we call low enough.");
  if (dear) out.push(`${dear} cost${dear === 1 ? "s" : ""} too much.`);
  if (none) out.push(`For ${none} we cannot say what to pay.`);
  if (old) out.push(`For ${old} the price we hold is old.`);
  if (cheaper) out.push(`${cheaper} ${cheaper === 1 ? "is" : "are"} no tip, only a lower cost on one site.`);
  if (sets) out.push(`The other ${sets === 1 ? "row is a set" : `${sets} rows are sets`} of bets you buy together.`.replace("The other ", singles.length ? "The other " : "The "));
  return out.join(" ");
}
