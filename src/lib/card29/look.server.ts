// card29: the switch for today's bets in one list, and what it adds to the page's picture. OFF until switched on: then nothing beyond
// the switch is read. No exchange is asked, no row is read or written, and no card, price, limit or amount is changed.
import { nextLook } from "../card3/empty.ts";
import type { Sql } from "../db.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { asOf, isOpen, noneWords, openByEnd, rowOf, titleOf, toLeave } from "./list.ts";

export const LOOK_SWITCH_KEY = "card29-look";
export const setLook = (sql: Sql, on: boolean) => setSwitch(sql, LOOK_SWITCH_KEY, on);
const lookNow = (now: number, ats: ReadonlyArray<string | null | undefined>) => ({ now: new Date(now).toISOString(), when: nextLook(ats, now) });
/** The page's picture with the site's clock and the next look; as it came while the switch is off. */
export async function withLook(sql: Sql, view: CardsView, ats: ReadonlyArray<string | null | undefined>, now: number): Promise<CardsView> {
  return (await readSwitch(sql, LOOK_SWITCH_KEY)).on ? { ...view, look: lookNow(now, ats) } : view;
}

/** The switch, and the list as it would read now, also while it is off. No ending of a bet is read. */
export async function lookStatus(sql: Sql, now = Date.now()) {
  const on = await readSwitch(sql, LOOK_SWITCH_KEY), view = await import("../kpm157/store.server.ts").then((m) => m.cardsView(sql, now)).catch(() => null);
  const cards = (view?.cards ?? []).map((c) => asOf(c, now)), open = openByEnd(cards), leave = toLeave([...cards.filter((c) => !isOpen(c)), ...(view?.past ?? [])], now);
  return {
    ok: true, ...on, cardsOn: view != null, open: open.length, toLeave: leave.length,
    says: !view ? null : open.length ? { title: titleOf(open.length, leave.length), rows: [...open, ...leave].map((c) => rowOf(c, now)) } : noneWords(view.look ?? lookNow(now, [view.at])),
    note: "Words and their order only. No card, row, price, amount or limit is changed, and no exchange is asked.",
  };
}
