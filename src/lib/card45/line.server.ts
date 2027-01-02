// card45 and card46: the switch, and what the line on every page is told. OFF until switched on. Stored rows only: no exchange is asked,
// nothing is written but the switch, and no card, row, price or amount is changed. A question wakes the database at no minute of its own: it
// reads only beside a page's own first reads or in the minutes the site's steps keep it awake; else it gets what this server still holds.
import type { Sql } from "../db.ts";
import { readSwitch, setSwitch } from "../kpm156/reading.server.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { awake, lineCards, lineWords, type LineAnswer } from "./line.ts";

export const LINE_SWITCH_KEY = "card45-line";
const HELD_MS = 30 * 60_000;
let held: { at: number; view: CardsView | null } | null = null;
export const forgetLine = (): void => { held = null; };

export async function setLine(sql: Sql, on: boolean) { const s = await setSwitch(sql, LINE_SWITCH_KEY, on); forgetLine(); return s; }
/** The mark on the page's picture; as it came while the switch is off. */
export async function withLine(sql: Sql, view: CardsView): Promise<CardsView> {
  return (await readSwitch(sql, LINE_SWITCH_KEY)).on ? { ...view, line: true } : view;
}
const say = (view: CardsView | null, now: number): LineAnswer => ({ on: view?.line === true, now: new Date(now).toISOString(), cards: view?.line ? lineCards(view.cards, now) : [] });

/** `opening`: the page has just been opened, and its own reads have the database awake. */
export async function lineAnswer(sqlOf: () => Promise<Sql>, now: number, opening: boolean): Promise<LineAnswer> {
  if (opening || awake(now)) {
    const sql = await sqlOf();
    // Off costs one small read, not the cards'.
    if (!(await readSwitch(sql, LINE_SWITCH_KEY)).on) { held = { at: now, view: null }; return say(null, now); }
    const view = await (await import("../kpm157/store.server.ts")).cardsView(sql, now);
    held = { at: now, view };
    return say(view, now);
  }
  return held && now >= held.at && now - held.at < HELD_MS ? say(held.view, now) : { on: true, now: new Date(now).toISOString(), cards: null };
}

/** The switch, and what the line would say now, also while it is off. No result is read. */
export async function lineStatus(sql: Sql, now = Date.now()) {
  const on = await readSwitch(sql, LINE_SWITCH_KEY), view = await import("../kpm157/store.server.ts").then((m) => m.cardsView(sql, now)).catch(() => null), cards = lineCards(view?.cards ?? [], now);
  return { ok: true, ...on, cardsOn: view != null, open: cards.length, says: lineWords(cards) || null, note: "One line on the site's own pages. Nothing is sent to anybody, no exchange is asked, and no card, row, price or amount is changed. Whether a visitor closed it stays on the device." };
}
