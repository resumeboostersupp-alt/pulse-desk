// card44: what is put down of "Show me more" is what the page draws, for every kind of card, every state and every switch; and what
// counts as a change of a card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fourCards } from "../card20/made-up.ts";
import type { Card } from "../kpm157/card.ts";
import { T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { standing, turnOf, type Turn } from "./keep.ts";
import { sectionsOf } from "./more.ts";

tsxImports();
const { CardMore } = await import("../../components/bet-cards.tsx");
const four = fourCards(), LINK = "How these cards are tested";
const line: Card = { ...four.hockey, key: "kalshi|MADE-UP-5|yes|line-winner", kind: "line-winner", part: "line-winner", line: { books: 5, said: four.hockey.priceAt, league: "NHL" } };
const cards = { ...four, line, long: { ...four.hockey, price: 0.1, fee: 0.01, limit: 0.12, part: "long-shot" as const } };
const so = (cardsN: number) => ({ cards: cardsN, games: cardsN, over: 1 });

const STATES: ReadonlyArray<Partial<Card>> = [{}, { state: "PASS", stateWhy: "The price is now too high." }, { state: "DONE", stateWhy: "Over. On July 1, 2027 we will show how these cards did." }];

test("the words put down are the words drawn, in their order, under every switch", () => {
  let seen = 0;
  for (let bits = 0; bits < 32; bits++) {
    const on = (i: number) => (bits >> i) % 2 === 1;
    const view: CardsView = { at: new Date(T0).toISOString(), cards: [], past: [], why: "", when: "", soFar: so(3), coinsSoFar: so(4), nbaSoFar: so(5), wxSoFar: so(6), linesSoFar: so(7), ...(on(0) ? { easy: true } : {}), ...(on(1) ? { ends: true } : {}), ...(on(2) ? { winter: true } : {}), ...(on(3) ? { know: true } : {}), ...(on(4) ? { rules: { "kalshi|MADE-UP-1": "A made-up rule. Overtime: it counts." } } : {}) };
    // Each card meets each state under ten or eleven of the 32 settings.
    for (const [i, c] of Object.values(cards).entries()) {
      const card: Card = { ...c, ...STATES[(bits + i) % 3] }, drawn = wordsOf(renderToStaticMarkup(h(CardMore as unknown as ComponentType<Record<string, unknown>>, { card, view, mine: null, now: T0 })));
      const kept = sectionsOf(card, view, T0).flatMap((p) => [p.group ?? "", ...p.lines.flatMap((m) => [m.label, m.text])]).join(" ").replace(/\s+/g, " ").trim();
      assert.ok(drawn.includes(LINK));
      assert.equal(kept, drawn.replace(LINK, "").replace(/\s+/g, " ").trim(), `${card.kind} ${card.state} ${bits}`);
      seen++;
    }
  }
  assert.equal(seen, 32 * 6);
});

test("a change: a new price or limit while open, taken back, open again, over; each once, and the same card again is none", () => {
  const first = { price: 0.5, limit: 0.54 }, at = (m: number) => new Date(T0 + m * 60_000).toISOString(), turns: Turn[] = [];
  const see = (m: number, c: { state: Card["state"]; stateWhy?: string | null; price?: number; limit?: number }) => { const t = turnOf(first, turns, { stateWhy: null, price: 0.5, limit: 0.54, ...c }, at(m)); if (t) turns.push(t); return t; };
  assert.equal(see(1, { state: "PRACTICE ONLY" }), null);
  assert.deepEqual(see(30, { state: "PRACTICE ONLY", price: 0.52 }), { at: at(30), is: "open", price: 0.52, limit: 0.54 });
  assert.equal(see(31, { state: "PRACTICE ONLY", price: 0.52 }), null);
  // A price after it was taken back is never put down.
  assert.deepEqual(see(60, { state: "PASS", stateWhy: "The price is now too high.", price: 0.6 }), { at: at(60), is: "back", why: "The price is now too high." });
  assert.equal(see(90, { state: "PASS", stateWhy: "The price we hold is too old." }), null);
  assert.equal(standing({ endsAt: at(600), turns }, T0 + 91 * 60_000), "back");
  assert.deepEqual(see(120, { state: "PRACTICE ONLY", price: 0.52 }), { at: at(120), is: "open", price: 0.52, limit: 0.54 });
  // Right or wrong, which a DONE card may say after its kind's day, is not put down.
  assert.deepEqual(see(600, { state: "DONE", stateWhy: "The pick was right." }), { at: at(600), is: "over" });
  assert.equal(see(630, { state: "DONE", stateWhy: "The pick was wrong." }), null);
  assert.deepEqual([standing({ endsAt: at(600), turns: [] }, T0), standing({ endsAt: at(600), turns: [] }, T0 + 600 * 60_000), standing({ endsAt: null, turns }, T0)], ["open", "over", "over"]);
});
