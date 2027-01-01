// card34 and card35: the switch for the first visit's three sentences and the small changes of looks that go with them. OFF until switched on.
// One read of the switch; no exchange is asked, no card, row, price or amount is changed.
import type { Sql } from "../db.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { FIRST, FIRST_TITLE } from "./first.ts";

export const FIRST_SWITCH_KEY = "card34-first";
export const setFirst = (sql: Sql, on: boolean) => setSwitch(sql, FIRST_SWITCH_KEY, on);
export async function withFirst(sql: Sql, view: CardsView): Promise<CardsView> {
  return (await readSwitch(sql, FIRST_SWITCH_KEY)).on ? { ...view, first: true } : view;
}
/** The switch, whether the part is on the page at all, and the words. */
export async function firstStatus(sql: Sql, now = Date.now()) {
  const on = await readSwitch(sql, FIRST_SWITCH_KEY), view = await import("../kpm157/store.server.ts").then((m) => m.cardsView(sql, now)).catch(() => null);
  return { ok: true, ...on, cardsOn: view != null, cards: view?.cards.length ?? 0, title: FIRST_TITLE, says: FIRST, note: "Words and looks only. No card, row, price, amount or limit is changed, and no exchange is asked. Whether a visitor closed it stays on the device." };
}
