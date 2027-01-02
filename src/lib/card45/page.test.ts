// card45: what is drawn. Off, the cards' part is as it was to the letter; on, one setting is added. The line has one link and two buttons.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fourCards } from "../card20/made-up.ts";
import { T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { anchorOf, lineCards, lineWords, SETTING } from "./line.ts";

tsxImports();
type Any = ComponentType<Record<string, unknown>>;
const { BetCardsPart } = await import("../../components/bet-cards.tsx") as unknown as Record<string, Any>, { CardLine, CardLineRow } = await import("../../components/card-line.tsx") as unknown as Record<string, Any>;
const draw = (c: Any, p: Record<string, unknown>) => renderToStaticMarkup(h(c, p)), none = () => undefined;
const four = fourCards(), view: CardsView = { at: new Date(T0).toISOString(), cards: [four.hockey, four.coin], past: [], why: "", when: "", soFar: { cards: 3, games: 3, over: 1 } };

test("off: not a letter of the cards differs; on: the setting and nothing else", () => {
  const off = draw(BetCardsPart, { view, now: T0 }), on = draw(BetCardsPart, { view: { ...view, line: true }, now: T0 }), a = on.indexOf('<div class="text-sm" data-line-setting'), b = on.indexOf("</p></div>", a) + 10;
  assert.ok(a > 0 && !off.includes(SETTING));
  assert.equal(on.slice(0, a) + on.slice(b), off);
});

test("the line: its words, a link to the card that stands on the page, two buttons, nothing red, no ring; empty before the first answer", () => {
  const cards = lineCards([four.hockey], T0), html = draw(CardLineRow, { cards, onSee: none, onClose: none, onOff: none });
  assert.ok(wordsOf(html).startsWith(`PRACTICE ONLY ${lineWords(cards)}`), wordsOf(html));
  assert.ok(draw(BetCardsPart, { view, now: T0 }).includes(`id="${anchorOf(cards[0])}"`));
  assert.match(html, new RegExp(`href="/\\?tab=buy&amp;v=bets#${anchorOf(cards[0])}"`));
  assert.equal(html.match(/<button/g)?.length, 2);
  assert.doesNotMatch(html, /text-down|text-warn|animate|https?:\/\/(?!www\.w3)|role="(alert|dialog)"|fixed/);
  assert.equal(draw(CardLine, {}), '<p role="status" class="sr-only"></p>');
});
