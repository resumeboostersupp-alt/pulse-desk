// card46: the cards this browser page has read in the last moments, so that a page drawn twice, or one opened from the line, does not ask
// and wait again. In memory only, gone with the page. Pure: the clock is handed in.
import type { CardsView } from "../kpm157/store.server.ts";

/** `reuseMs`: a read this young is used again. `drawMs`: one this young is drawn at once while a new one is under way. */
export const HELD = { reuseMs: 20_000, drawMs: 3 * 60_000 } as const;
let last: { at: number; view: CardsView | null } | null = null, out: { at: number; p: Promise<CardsView | null> } | null = null;
export const forgetCards = (): void => { last = null; out = null; };

/** One read at a time. `fresh`: do not reuse a finished one (the page's timer). A failed read is handed on and not kept. */
export function readCards(read: () => Promise<CardsView | null>, now: number, fresh = false): Promise<CardsView | null> {
  if (out && now >= out.at && now - out.at < HELD.reuseMs) return out.p;
  if (!fresh && last && now >= last.at && now - last.at < HELD.reuseMs) return Promise.resolve(last.view);
  const mine = { at: now, p: read().then((view) => { if (out === mine) { last = { at: now, view }; out = null; } return view; }, (e: unknown) => { if (out === mine) out = null; throw e; }) };
  out = mine;
  return mine.p;
}
/** What may be drawn before the first answer; only while the line's switch is on. */
export const heldCards = (now: number): CardsView | null => (last?.view?.line && now >= last.at && now - last.at < HELD.drawMs ? last.view : null);
