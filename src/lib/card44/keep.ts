// card44: what is put down when a card changes after its first showing, and where an old card stands now. A later price is put down only
// while the card was open, as the card itself said it; never after it was taken back, never a score, never right or wrong. Pure.
import type { Card, Side } from "../kpm157/card.ts";
import type { CardKind, Part } from "../kpm157/kinds.ts";
import type { Section } from "./more.ts";

/** The four lines and the figures of the first showing. */
export type First = { state: string; note: string | null; what: string; pay: string; amount: string; why: string; part: Part | null; price: number; limit: number; shares: number; cost: number; win: number; priceAt: string | null };
export type Turn = { at: string; is: "open"; price: number; limit: number } | { at: string; is: "back"; why: string } | { at: string; is: "over" };
/** `exact`: put down from the card as it was first shown; else from a slightly later look at the same card. */
export type Kept = { exact: boolean; on: string[]; parts: Section[] };
export type Old = { venue: string; id: string; side: Side; kind: CardKind; firstAt: string; unitDay: string | null; endsAt: string | null; first: First; more: Kept | null; turns: Turn[] };

const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const isOpen = (s: string) => s === "BET" || s === "PRACTICE ONLY";
/** What is new about a card since it was last put down; null when nothing is. */
export function turnOf(first: Pick<First, "price" | "limit">, turns: readonly Turn[], c: Pick<Card, "state" | "stateWhy" | "price" | "limit">, at: string): Turn | null {
  const last = turns.at(-1), was = last?.is ?? "open";
  if (c.state === "DONE") return was === "over" ? null : { at, is: "over" };
  if (c.state === "PASS") return was === "back" ? null : { at, is: "back", why: c.stateWhy ?? "We could not check it again." };
  if (!isOpen(c.state)) return null;
  const p = [...turns].reverse().find((t) => t.is === "open") ?? first;
  return was === "open" && same(p.price, c.price) && same(p.limit, c.limit) ? null : { at, is: "open", price: c.price, limit: c.limit };
}
/** At most this many changes a card; the first ones are kept. */
export const MOST_TURNS = 60;

export type Standing = "open" | "back" | "over";
export function standing(x: Pick<Old, "endsAt" | "turns">, now: number): Standing {
  const end = Date.parse(x.endsAt ?? "");
  return (Number.isFinite(end) && now >= end) || x.turns.at(-1)?.is === "over" ? "over" : x.turns.at(-1)?.is === "back" ? "back" : "open";
}
