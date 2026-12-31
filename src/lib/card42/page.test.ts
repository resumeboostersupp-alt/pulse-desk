// card42: the part under the cards. Off, the page is as it was to the letter; on, the cards are untouched and the part stands below them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fourCards } from "../card20/made-up.ts";
import { T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { KINDS } from "./kinds.ts";
import { TITLE, whenView } from "./words.ts";

tsxImports();
const { BetCardsPart } = await import("../../components/bet-cards.tsx");
const four = fourCards(), today = "2027-01-20";
const on = Object.fromEntries(KINDS.map((k) => [k.id, k.id === "weather" ? null : "2027-01-01"]));
const whenKnow = whenView({ on, counts: { "winner-live": { cases: 12, days: 10, first: "2027-01-02" } } }, "2027-01-20T20:30:00Z", today);
const viewOf = (o: Partial<CardsView> = {}): CardsView => ({ at: new Date(T0).toISOString(), cards: [four.hockey, four.nba], past: [], why: "", when: "", soFar: { cards: 3, games: 3, over: 1 }, ...o });
const draw = (v: CardsView) => renderToStaticMarkup(h(BetCardsPart as unknown as ComponentType<Record<string, unknown>>, { view: v, now: T0 }));

test("off: not a letter differs; on: only the new part is added, below the cards", () => {
  const off = draw(viewOf()), shown = draw(viewOf({ whenKnow }));
  assert.ok(!off.includes(TITLE));
  const from = shown.indexOf("<section", shown.indexOf("</ul>")), start = shown.lastIndexOf("<section", shown.indexOf("data-when-know")), end = shown.indexOf("</section>", start) + "</section>".length;
  assert.ok(from > 0 && start > shown.lastIndexOf("data-bet-card="));
  assert.equal(shown.slice(0, start) + shown.slice(end), off);
});

test("it stands there on a day without a card too, names each kind once and holds no link, sum or share that won", () => {
  const html = draw(viewOf({ cards: [], whenKnow })), part = html.slice(html.indexOf("data-when-know"), html.indexOf("</section>", html.indexOf("data-when-know"))), words = wordsOf(`<p ${part}`);
  for (const k of KINDS.filter((x) => x.sort === "cards")) assert.equal(part.split(`data-when-kind="${k.id}"`).length, 2, k.id);
  assert.doesNotMatch(part, /<a |<button/);
  assert.match(words, /Hockey July 1, 2027/);
  assert.match(words, /has 12 games so far\./);
  assert.doesNotMatch(words, /%|\$[1-9]/);
});
