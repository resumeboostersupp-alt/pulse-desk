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
export const pairLine = (sides: ReadonlyArray<{ venue: string; held: HeldRule | undefined }>): string =>
  `These are two bets. Each site pays by its own rule. ${sides.map((s) => oneSide(s.venue, s.held)).join(" ")} If the event is moved or called off, the two sites may pay in different ways. What the two pay may then add up to less than you paid. Read both full rules first.`;
