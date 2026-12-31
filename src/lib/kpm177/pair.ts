// kpm177: two bets, one on each exchange, held together. If one of them is called off, what happens to the other? No exchange's rule
// speaks for the other's bet, so the line says what each stored rule holds, or that it holds nothing. Pure.
import { heldSentences, quoted, sayOf, type HeldRule } from "../card20/rules.ts";
import { VENUE_NAME } from "../card20/card-words.ts";
import { namesOf } from "../plain/rule-points.ts";

function oneSide(venue: string, h: HeldRule | undefined): string {
  const v = VENUE_NAME(venue), list = h ? heldSentences(h) : [];
  if (!list.length) return `We hold no rule from ${v} for this bet.`;
  const hits = list.filter((s) => namesOf(s).some((p) => p === "moved" || p === "off"));
  if (hits.length) return `${v}'s rule: ${hits.map((s) => sayOf(s) ?? quoted(s)).join(" ")}`;
  // terms.off is looked for in the whole text (kpm4), so its absence there is a real silence as far as our reading goes.
  return h!.terms && !h!.terms.cut ? `${v}'s rule: we read all that is shown with this bet and found nothing on it.` : `${v}'s rule: we have only the start, and that part does not say.`;
}
/** Sentences told of a set with more than two rules held. */
export const SAID_MOST = 3;
/**
 * kpm178: two or more bets on ONE exchange, held together. `held`: the rules looked up, one for each of `of` bets at most; `looked` false where
 * this list cannot tell which rule is theirs. The same sentence in two rules is said once.
 */
export function oneSiteLine(venue: string, of: number, held: ReadonlyArray<HeldRule | undefined>, looked = true): string {
  const v = VENUE_NAME(venue), has = held.filter((h): h is HeldRule => !!h && heldSentences(h).length > 0), all = has.length >= of;
  const said = [...new Set(has.flatMap((h) => heldSentences(h).filter((s) => namesOf(s).some((p) => p === "moved" || p === "off")).map((s) => sayOf(s) ?? quoted(s))))];
  const some = !all && has.length > 1, whose = all ? "Their rules" : some ? `The rules of ${has.length} of them` : "The rule of one of them";
  // kpm182: a large set can hold many sentences that differ by a name alone.
  const more = has.length > 2 ? said.length - SAID_MOST : 0, told = more > 0 ? `${said.slice(0, SAID_MOST).join(" ")} The rules we hold have ${more} more ${more === 1 ? "sentence" : "sentences"} on this.` : said.join(" ");
  const rule = !looked ? "We have not looked up their rules for this line." : !has.length ? `We hold no rule from ${v} for these bets.` : said.length ? `${whose}: ${told}` : has.every((h) => h.terms && !h.terms.cut) ? `${whose}: we read all that is shown with ${all ? "these bets" : some ? "those bets" : "that bet"} and found nothing on it.` : `${whose}: we have only the start, and that part does not say.`;
  return `These are ${of === 2 ? "two" : of} bets on ${v}, each with a rule of its own. ${rule} If the event is moved or called off, all of them together may pay back less than you paid. Read the full rules first.`;
}
export const pairLine = (sides: ReadonlyArray<{ venue: string; held: HeldRule | undefined }>): string =>
  `These are two bets. Each site pays by its own rule. ${sides.map((s) => oneSide(s.venue, s.held)).join(" ")} If the event is moved or called off, the two sites may pay in different ways. What the two pay may then add up to less than you paid. Read both full rules first.`;
