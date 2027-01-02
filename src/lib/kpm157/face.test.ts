// kpm159: what a visitor would be shown, drawn from made-up cards: the four lines and nothing technical on a closed card, no way to
// place a bet, an empty list that says why, and what a visitor types going nowhere.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { madeUp, madeUpLive, T0 } from "./made-up.ts";

tsxImports();
const { BetCards, BetCardsPart } = await import("../../components/bet-cards.tsx");
const { cardOf } = await import("./card.ts");
const { hardWords } = await import("./words.ts");
type Card = import("./card.ts").Card;
const made = (x: Parameters<typeof cardOf>[0]): Card => { const r = cardOf(x, T0); assert.ok("card" in r); return r.card; };
const html = (props: Record<string, unknown>) => renderToStaticMarkup(h(BetCardsPart as unknown as ComponentType<Record<string, unknown>>, { now: T0, ...props }));
const view = (cards: Card[], past: Card[] = []) => ({ at: new Date(T0).toISOString(), cards, past, why: "We checked 4 hockey bets. For most of them: the price is too high for what we think the chance is.", when: "We look again every half hour.", soFar: { cards: 3, games: 2, over: 1 } });
const one = made(madeUp()), two = made(madeUpLive({ id: "MADE-UP-2", eventKey: "NHL|2", venue: "polymarket" }));

test("closed cards: the state word, four lines, and no link or button that places a bet", () => {
  const page = html({ view: view([one, two]) }), said = wordsOf(page);
  assert.equal(page.match(/data-bet-card="PRACTICE ONLY"/g)?.length, 2);
  for (const w of ["What to bet on", "Pay up to", "How much", "Why", "not proven yet", "It is not advice for you", "You can lose what you bet", "1-800-697-3738"]) assert.ok(said.includes(w), w);
  for (const link of [...page.matchAll(/href="([^"]+)"/g)].map((m) => m[1])) assert.match(link, /ncpgambling\.org|^tel:|^#bet-card-/, link);
  assert.doesNotMatch(page, /kalshi\.com|polymarket\.com/i);
  assert.deepEqual([...page.matchAll(/<button[^>]*>([^<]*)</g)].map((m) => m[1]), ["All cards", "Big payouts"]);
});

test("one exchange's page shows its own cards and says where the others are; an empty list says why and when", () => {
  assert.equal(html({ view: view([one, two]), venue: "kalshi" }).match(/data-bet-card=/g)?.length, 1);
  assert.ok(wordsOf(html({ view: view([two]), venue: "kalshi" })).includes("No card here. There is 1 on Polymarket."));
  const none = wordsOf(html({ view: view([]) }));
  assert.ok(none.includes("Nothing to bet on right now") && none.includes("the price is too high") && none.includes("We look again every half hour."));
  assert.deepEqual(hardWords(none.slice(none.indexOf("Nothing"), none.indexOf("Your budget"))), []);
});

test("before it is known whether the switch is on nothing is drawn, and what a visitor types goes into no request", () => {
  assert.equal(renderToStaticMarkup(h(BetCards)), "");
  const src = readFileSync(new URL("../../components/bet-cards.tsx", import.meta.url), "utf8");
  // card46: the read goes through the page's own store, which calls it with nothing and keeps the answer in memory only.
  const held = readFileSync(new URL("../card45/held.ts", import.meta.url), "utf8");
  assert.match(src, /const get = \(fresh = false\) => readCards\(read, Date\.now\(\), fresh\)\.then/);
  assert.equal(src.match(/readCards\(/g)?.length, 1);
  assert.deepEqual(held.match(/\bread\([^)]*\)/g), ["read()"]);
  assert.doesNotMatch(held, /fetch\(|sendBeacon|XMLHttpRequest|localStorage|sessionStorage/);
  assert.equal(src.match(/useServerFn\(/g)?.length, 1);
  assert.doesNotMatch(src, /fetch\(|sendBeacon|XMLHttpRequest/);
});
