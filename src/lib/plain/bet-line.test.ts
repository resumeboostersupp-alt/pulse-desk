// Stage c (betsread, owner 2026-12-14: "we need each kalshi and poly market bet to be easy to read"): one plain line
// per card, and what a dollar pays. node --experimental-strip-types --test src/lib/plain/bet-line.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { betHeadline, perDollar, chanceInHundred } from "./bet-line.ts";

test("chance in 100 never reads 0 or 100 for an open question", () => {
  assert.equal(chanceInHundred(0.505), "51 in 100");
  assert.equal(chanceInHundred(0.999), "over 99 in 100");
  assert.equal(chanceInHundred(0.004), "under 1 in 100");
  assert.equal(chanceInHundred(Number.NaN), null);
});

test("one headline line: who the market favours, how likely, and when it is decided", () => {
  // A one-winner field (Polymarket "Democratic Presidential Nominee 2028").
  assert.equal(betHeadline({ label: "Jon Ossoff", line: null, side: "yes", chance: 0.227 }, { exclusive: true, when: "closes Nov 7, 2028" }), "The market gives Jon Ossoff a 23 in 100 chance of being the one; closes Nov 7, 2028.");
  // A game with two named sides (Kalshi "Buffalo vs Green Bay").
  assert.equal(betHeadline({ label: "Buffalo", line: null, side: "yes", chance: 0.505 }, { exclusive: false, when: "game today (Dec 13)" }), "The market gives Buffalo a 51 in 100 chance; game today (Dec 13).");
  // A ladder line picked on No: say it the way round a newcomer reads it ("No ↓ 35,000 90%" before).
  assert.equal(betHeadline({ label: "No", line: "↓ 35,000", side: "no", chance: 0.902 }, { exclusive: false, when: "closes Jan 1" }), "The market gives \"↓ 35,000\" a 10 in 100 chance, so No is at 90 in 100; closes Jan 1.");
  assert.equal(betHeadline({ label: "Yes", line: "Above $3.00", side: "yes", chance: 0.6 }, { exclusive: false, when: "closes Feb 1" }), "The market gives \"Above $3.00\" a 60 in 100 chance; closes Feb 1.");
  // A single yes-or-no question.
  assert.equal(betHeadline({ label: "No", line: null, side: "no", chance: 0.992 }, { exclusive: false, when: "closes Jan 1, 2027" }), "The market gives this an under 1 in 100 chance of happening; closes Jan 1, 2027.");
  assert.equal(betHeadline({ label: "Yes", line: null, side: "yes", chance: 0.928 }, { exclusive: false, when: "closes Jan 1, 2027" }), "The market gives this a 93 in 100 chance of happening; closes Jan 1, 2027.");
});

test("what $1 pays: at the ask, after the exchange's fee, only when it is right", () => {
  // Kalshi 23¢ ask + 1.24¢ fee (the drawer's "Costs 23.0¢ plus a 1.2¢ fee").
  assert.equal(perDollar(0.23, 0.0124), "$1 on it pays back $4.13 if right (a $3.13 gain), nothing if wrong, at 23¢ plus a 1.2¢ fee a share.");
  assert.equal(perDollar(0.99, 0.0007), "$1 on it pays back $1.01 if right (a $0.01 gain), nothing if wrong, at 99¢ plus a 0.1¢ fee a share.");
  assert.equal(perDollar(null, null), null, "no ask, no line");
  assert.equal(perDollar(1, 0), null, "nothing to gain");
});
