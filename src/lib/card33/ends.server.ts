// card33: the switch for how a bet ends in plain words, and what it adds to the page's picture. OFF until switched on: then nothing
// beyond the switch is read. Stored rules only; no exchange is asked, no row is written, and no result is read here.
import type { Sql } from "../db.ts";
import { rulesOf } from "../card20/easy.server.ts";
import { asOf } from "../card29/list.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { doneNote, endMore, endOf, ruleMore } from "./ends.ts";

export const ENDS_SWITCH_KEY = "card33-ends";
export const setEnds = (sql: Sql, on: boolean) => setSwitch(sql, ENDS_SWITCH_KEY, on);
/** The page's picture with the plain ends and each card's rule; as it came while the switch is off. */
export async function withEnds(sql: Sql, view: CardsView): Promise<CardsView> {
  if (!(await readSwitch(sql, ENDS_SWITCH_KEY)).on) return view;
  const rules = view.rules ?? (await rulesOf(sql, [...view.cards, ...view.past]).then((r) => r.lines).catch(() => null));
  return { ...view, ends: true, ...(rules ? { rules } : {}) };
}
/** The switch, and what the cards on the page would say now, also while it is off. */
export async function endsStatus(sql: Sql, now = Date.now()) {
  const on = await readSwitch(sql, ENDS_SWITCH_KEY), view = await import("../kpm157/store.server.ts").then((m) => m.cardsView(sql, now)).catch(() => null);
  const cards = [...(view?.cards ?? []), ...(view?.past ?? [])].map((c) => asOf(c, now)), rules = view?.rules ?? (await rulesOf(sql, cards).then((r) => r.lines).catch(() => null));
  const states: Record<string, number> = {};
  for (const c of cards) states[c.state] = (states[c.state] ?? 0) + 1;
  return {
    ok: true, ...on, cardsOn: view != null, states,
    says: cards.map((c) => ({ kind: c.kind, state: c.state, end: endOf(c, now), note: doneNote(c, now) ?? c.stateWhy, first: endMore(c, now), rule: ruleMore(c, rules) })),
    note: "Words only. No card, row, price, amount or limit is changed, no exchange is asked, and a result is told only from the day of that kind's count.",
  };
}
