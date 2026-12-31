// card29 and card31: the one list (order, mark, amounts, cards to leave alone, a page left open), and that the page is as it was while the switch is off.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { wxLater } from "../card13/cards.ts";
import { fourCards } from "../card20/made-up.ts";
import { cardOf, laterState, WHY, type Card, type CardIn } from "../kpm157/card.ts";
import { madeUp, madeUpLive, T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { closedCard, hardWords } from "../kpm157/words.ts";
import { amountWords, asOf, clockGap, elsewhereWords, endsWords, firstWords, lastLook, noneWords, oneWords, openByEnd, rowOf, titleOf, toLeave, WHY_NONE } from "./list.ts";
import { BEST_BETS_NAME, FOLD_FROM } from "./owner.ts";

tsxImports();
const { BetCardsPart } = await import("../../components/bet-cards.tsx");
const MIN = 60_000, iso = (m: number) => new Date(T0 + m * MIN).toISOString();
const made = (x: CardIn): Card => { const r = cardOf(x, T0); assert.ok("card" in r, JSON.stringify(r)); return r.card; };
const late = made(madeUp({ id: "A", eventKey: "a" })), soon = made(madeUpLive({ id: "B", eventKey: "b", event: "Seals at Crows" })), four = fourCards();
const bet: Card = { ...late, key: "bet", state: "BET", endsAt: iso(500) };
const dear: Card = { ...soon, key: "dear", state: "PASS", stateWhy: "The price is now too high." }, old: Card = { ...late, key: "old", state: "PASS", stateWhy: "The price we hold is too old." };
const look = { now: iso(0), when: "We look again at about 6:30 p.m. New York time, and then every half hour." };
const view = (o: Partial<CardsView> = {}): CardsView => ({ at: iso(0), cards: [], past: [], why: "We checked 4 hockey bets.", when: "We look again every half hour.", soFar: { cards: 3, games: 2, over: 1 }, look, ...o });
const draw = (v: CardsView, o: Record<string, unknown> = {}) => renderToStaticMarkup(h(BetCardsPart as unknown as ComponentType<Record<string, unknown>>, { now: T0, view: v, ...o }));

test("in the order the bets end; the state changes nothing, and the list given stays as it was", () => {
  const given = [bet, { ...late, key: "none", endsAt: null }, late, dear, soon];
  assert.deepEqual(openByEnd(given).map((c) => c.key), [soon.key, late.key, "bet", "none"]);
  assert.equal(given[0], bet);
});

test("the mark stands up to three hours and not a minute after, and the words never say the same on both sides of it", () => {
  const at = (m: number) => rowOf({ ...late, endsAt: iso(m) }, T0);
  assert.deepEqual([at(180).soon, at(181).soon], [true, false]);
  assert.deepEqual([22, 100, 150, 180].map((m) => at(m).ends.replace(/ \(.*/, "")), ["Ends soon: in about 20 minutes", "Ends soon: in about 100 minutes", "Ends soon: in about 2 and a half hours", "Ends soon: in about 3 hours"]);
  assert.deepEqual([181, 209, 215, 240].map((m) => at(m).ends.replace(/ \(.*/, "")), ["ends in a little over 3 hours", "ends in a little over 3 hours", "ends in about 3 and a half hours", "ends in about 4 hours"]);
  assert.equal(rowOf({ ...late, endsAt: null }, T0).soon, false);
});

test("the hour is New York's; another day there is named; midnight belongs to the day it ends", () => {
  assert.equal(endsWords(late, T0), "ends in about 4 hours (9:50 PM ET)");
  assert.equal(endsWords({ ...late, endsAt: "2030-01-11T05:00:00.000Z" }, T0), "ends in about 6 hours (midnight ET)");
  assert.equal(endsWords(four.coin, T0), "ends in about 23 hours (Friday 5 PM ET)");
});

test("a row says the card's own figures and no other; a BET says the visitor's amount only when there is one", () => {
  const r = rowOf(late, T0);
  assert.deepEqual(r, { state: "PRACTICE ONLY", soon: false, ends: "ends in about 4 hours (9:50 PM ET)", pick: "Pick YES on Kalshi: Will the Bears win by 2 goals or more?", pay: "Pay up to 54¢. Practice, buy nothing: $3.11 of a made-up $100.", note: null });
  assert.ok(closedCard(late).amount.includes("$3.11") && closedCard(late).pay.startsWith("54¢"));
  assert.equal(rowOf(soon, T0).note, "Only while the score is Bears 2, Foxes 1.");
  assert.match(rowOf(four.coin, T0).note!, /^Only while Bitcoin is above \$50,350\.$/);
  assert.deepEqual([amountWords(bet, null), amountWords(bet, { shares: 3, cost: 1.5, win: 1.5 }), amountWords(bet, { shares: 0, cost: 0, win: 0 })], ["Real money: type your budget below to see how much.", "Real money: $1.50 at most.", "Real money: $0, your limits leave no room."]);
  assert.match(amountWords(late, { shares: 3, cost: 9, win: 1 }), /^Practice, buy nothing: \$3\.11 /, "no real amount on a practice card, whatever is handed in");
});

test("a card that runs out before a new look is sure to come says so", () => {
  assert.equal(lastLook(late, T0), null);
  assert.match(lastLook({ ...late, startsAt: iso(39) }, T0)!, /the game may start before we look again/);
  assert.equal(lastLook({ ...late, startsAt: iso(41) }, T0), null);
  assert.match(lastLook({ ...soon, endsAt: iso(22) }, T0)!, /it may end before we look again/);
  assert.match(lastLook({ ...four.weather, startsAt: iso(20) }, T0)!, /time may run out/);
});

test("to leave alone: only for the price, its age or the score's, only while it could still be picked", () => {
  const other: Card = { ...late, key: "view", state: "PASS", stateWhy: "Our view has changed." }, over: Card = { ...dear, key: "over", endsAt: iso(-1) }, begun: Card = { ...old, key: "begun", startsAt: iso(5) };
  assert.deepEqual(toLeave([old, other, over, begun, dear, late], T0).map((c) => c.key), ["dear", "old"]);
  assert.equal(rowOf(dear, T0).note, "Do not pick it now: a share costs more than 54¢, the most to pay.");
  assert.deepEqual([rowOf(dear, T0).pay, rowOf(dear, T0).soon], [null, false]);
  // The reasons are the site's own sentences: a changed one would drop the row in silence.
  const after = (c: Card, m: number) => laterState(c, T0 + m * MIN, null, "2031-01-01", false, null).stateWhy!;
  for (const why of [after(late, 45), after(soon, 10), WHY.oldPrice, WHY.oldScore]) assert.equal(toLeave([{ ...late, state: "PASS", stateWhy: why }], T0).length, 1, why);
});

test("a page left open: an open card ends by itself, never comes back, and a weather card uses its own words", () => {
  assert.equal(asOf(late, T0), late);
  assert.deepEqual([asOf(late, T0 + 45 * MIN).stateWhy, asOf(soon, T0 + 10 * MIN).stateWhy, asOf(late, T0 + 300 * MIN).state], ["The price we hold is too old.", "The score may have changed since.", "DONE"]);
  assert.match(asOf(four.coin, Date.parse(four.coin.endsAt!)).stateWhy!, /January 8, 2028/, "each kind names its own day");
  assert.equal(asOf(dear, T0), dear);
  const wx = { ...four.weather, startsAt: iso(5) };
  assert.equal(asOf(wx, T0).stateWhy, wxLater(wx, T0, null, false, null).stateWhy);
  assert.deepEqual([clockGap(iso(0), T0 + 2 * MIN), clockGap(iso(0), T0 + 60 * MIN), clockGap("no", T0)], [0, -60 * MIN, 0]);
});

test("every sentence is in easy words", () => {
  const rows = [late, soon, bet, dear, old, four.coin, four.weather, { ...soon, endsAt: iso(22) }, { ...late, startsAt: iso(35) }].map((c) => rowOf(c, T0));
  for (const s of [firstWords([late]), firstWords([bet]), titleOf(3, 2), titleOf(1, 1), oneWords(soon, T0), noneWords(look), elsewhereWords(2, "Kalshi"), WHY_NONE, ...rows.flatMap((r) => [r.ends, r.pick, r.pay, r.note])]) if (s) assert.deepEqual(hardWords(s, ["Bears", "Foxes", "Bitcoin", "Lakeside Airport"]), [], s);
});

test("off: nothing of it is drawn; on: rows first, then the same cards, each word as it was", () => {
  const v = view({ cards: [late, soon], past: [dear] }), { look: _on, ...off } = v, was = draw(off as CardsView), now = draw(v);
  assert.doesNotMatch(was, /data-one-list|data-soon|Shown to|not to pick now/);
  const card = (html: string, key: string) => { const at = html.indexOf(`<li id="bet-card-${key.replace(/[^\w-]+/g, "-")}"`); return html.slice(at, html.indexOf("</dl>", at)); };
  for (const c of [late, soon]) assert.ok(card(now, c.key).length > 100 && card(now, c.key) === card(was, c.key));
  assert.equal(now.match(/<li><a /g)!.length, 3);
  assert.ok(wordsOf(now).includes("2 open now, the soonest to end first. Below them: 1 not to pick now"));
  assert.equal(now.match(/data-soon=""/g)!.length, 1);
  assert.ok(now.includes("1-800-697-3738") && now.includes("general maths"));
});

test("one card gets one sentence and no row; none gets one line with the next look, the reasons one tap away", () => {
  const one = draw(view({ cards: [late] })), none = draw(view({ past: [dear] }));
  assert.ok(wordsOf(one).includes("1 open now. It ends in about 4 hours (9:50 PM ET).") && !/<li><a /.test(one));
  assert.ok(wordsOf(none).includes(`Nothing to bet on right now. ${look.when}`) && !/<li><a |Which cards/.test(none));
  assert.ok(none.includes("We checked 4 hockey bets.") && none.indexOf("We checked") > none.indexOf(WHY_NONE));
  assert.ok(wordsOf(draw(view({ cards: [late] }), { venue: "polymarket" })).includes("There is 1 open bet on our Kalshi page."));
  assert.ok(wordsOf(draw(view({ cards: [late] }), { now: T0 + 50 * MIN })).includes("Nothing to bet on right now."), "it has run out on an open page");
});

test("what waits for the owner is off: no fold however many cards, the old heading; the fold works when asked for", () => {
  assert.deepEqual([FOLD_FROM, BEST_BETS_NAME], [Infinity, "Best bets right now"]);
  const v = view({ cards: [late, soon] });
  assert.doesNotMatch(draw(v), /The 2 cards/);
  const folded = draw(v, { foldFrom: 2 });
  assert.ok(folded.indexOf("The 2 cards") < folded.indexOf("data-bet-card=") && folded.includes("The 2 cards"));
});
