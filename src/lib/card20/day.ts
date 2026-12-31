// card20: a visitor's own amounts, held to the limits for one bet, one event and one New York day even after a card is over. Before,
// only the cards open at that moment counted, so the limit for a day could be used again after each card. What was shown stays written
// down on this device; it is never sent. The rule for an amount is kpm157/card.ts's and is not changed here. Pure: the clock and the
// book are handed in.
import { nyDay } from "../card1/ids.ts";
import { amountOf, fullLeft, type Card, type Practice } from "../kpm157/card.ts";

/** A visitor's amounts shown so far, by card key: the event, the New York day it was first shown on, and the most it ever cost. */
export type DayBook = Record<string, { event: string; day: string; cost: number }>;
export const BOOK_KEY = "pd-bet-cards-shown";
/** As long as the step itself looks back for the limit of an event (kpm157/store.server.ts). */
const KEEP_DAYS = 9;
const EPS = 1e-9;

const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400_000;
/** The book as kept on the device; what cannot be read or is over nine days old is left out. */
export function readBook(text: string | null | undefined, now: number): DayBook {
  const out: DayBook = {}, today = nyDay(now);
  let raw: unknown = null;
  try { raw = JSON.parse(text ?? "null"); } catch { return out; }
  if (!raw || typeof raw !== "object") return out;
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    const x = v as { event?: unknown; day?: unknown; cost?: unknown } | null, cost = Number(x?.cost), day = String(x?.day ?? "");
    if (!x || !Number.isFinite(cost) || cost <= 0 || !/^\d{4}-\d\d-\d\d$/.test(day) || daysApart(day, today) > KEEP_DAYS) continue;
    out[key] = { event: String(x.event ?? ""), day, cost };
  }
  return out;
}
/** Two books as one (two open pages): for each card the higher cost, and the earlier day. */
export function mergeBooks(a: DayBook, b: DayBook): DayBook {
  const out = { ...a };
  for (const [k, x] of Object.entries(b)) { const y = out[k]; out[k] = y ? { event: y.event, day: x.day < y.day ? x.day : y.day, cost: Math.max(x.cost, y.cost) } : x; }
  return out;
}
/** What today's New York day carries: every amount first shown today, whether its card is still open or not. */
export const shownToday = (book: DayBook, now: number): number => Object.values(book).reduce((a, x) => (x.day === nyDay(now) ? a + x.cost : a), 0);

/**
 * The amounts for the open cards that say BET, and the book with them written in. A card shown before counts once, at the most it ever
 * said. One first shown on an earlier day says no more than it said then, since it does not count in today's sum.
 */
export function dayAmounts(cards: readonly Card[], budget: number, lossLimit: number | null, had: DayBook, now: number): { amounts: Map<string, Practice>; book: DayBook } {
  const amounts = new Map<string, Practice>(), book: DayBook = { ...had }, today = nyDay(now), full = fullLeft(budget > 0 ? budget : 0);
  for (const c of cards) {
    if (c.state !== "BET") continue;
    const own = book[c.key], others = Object.entries(book).filter(([k]) => k !== c.key).map(([, x]) => x);
    const event = others.reduce((a, x) => (x.event === c.eventKey ? a + x.cost : a), 0), day = others.reduce((a, x) => (x.day === today ? a + x.cost : a), 0);
    const carried = own && own.day !== today ? own.cost : Infinity;
    const left = { event: Math.min(full.event - event, carried), day: carried < Infinity ? carried : full.day - day, ...(lossLimit == null ? {} : { loss: carried < Infinity ? lossLimit : Math.max(0, lossLimit - day) }) };
    const a = amountOf(c, budget, left);
    amounts.set(c.key, a);
    if (a.cost > (own?.cost ?? 0) + EPS) book[c.key] = { event: c.eventKey, day: own?.day ?? today, cost: a.cost };
  }
  return { amounts, book };
}
