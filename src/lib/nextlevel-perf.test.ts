// nextlevel bet 6 (integrator go 2026-12-14): the worst offenders of the performance budget. A tab's cards in a
// sub-tab not yet opened are not built (nor do they ask for their data) until that sub-tab is first shown, or the
// reader asks for "Everything"; then they stay built.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardShownIn, cardsBuiltOn, nextBuilt } from "./page-views.ts";

const EXPLODER = ["today", "explodenext", "justhappened", "bigmove", "bigmoveassets", "assets", "week", "board", "drivers", "squeeze", "radar", "trials", "whatmoves", "research"];
const CHEAP = ["sentiment", "today", "lists", "bigmove", "drivers", "squeeze", "wide", "sweep", "trials"];
const OPTIONS = ["unusual", "explorer", "bigcalls", "chain", "activity", "research", "sentiment", "gauges", "sweep", "sweep2"];

test("Explosive opens on Most likely to move: only that sub-tab's cards (and the ones on every sub-tab) are built", () => {
  // tabs7-b: What moves stocks most moved to Research (it was on every sub-tab).
  assert.deepEqual(cardsBuiltOn("exploder", EXPLODER, "top"), ["today", "explodenext", "justhappened", "bigmove"]);
});

test("Under $10 opens on Today's 10: one card built of nine (was nine)", () => {
  assert.deepEqual(cardsBuiltOn("cheap", CHEAP, "today"), ["today"]);
  assert.deepEqual(cardsBuiltOn("cheap", CHEAP, "news"), ["sentiment", "lists"]);
});

test("Options opens on Unusual: two cards of ten", () => {
  assert.deepEqual(cardsBuiltOn("options", OPTIONS, "unusual"), ["unusual", "bigcalls"]);
});

test("Everything builds every card; a page without sub-tabs builds all", () => {
  assert.deepEqual(cardsBuiltOn("exploder", EXPLODER, "all"), EXPLODER);
  assert.deepEqual(cardsBuiltOn("desk", ["a", "b"], "all"), ["a", "b"]);
  assert.equal(cardShownIn("glossary", "x", "glossary", []), true);
  assert.equal(cardShownIn("exploder", "squeeze", "exploder", ["top", "squeeze"], "top"), false);
  assert.equal(cardShownIn("exploder", "squeeze", "exploder", ["top", "squeeze"], "squeeze"), true);
  assert.equal(cardShownIn("exploder", "squeeze", "cheap", ["today"], "today"), true, "a card shown on another page (My desk) is its own page");
});

test("once built, a card stays built when its sub-tab closes (no refetch, no lost state); a wanted card builds", () => {
  assert.equal(nextBuilt(false, false, false), false);
  assert.equal(nextBuilt(false, true, false), true);
  assert.equal(nextBuilt(true, false, false), true);
  assert.equal(nextBuilt(false, false, true), true, "a search or old link naming something inside builds it");
});
