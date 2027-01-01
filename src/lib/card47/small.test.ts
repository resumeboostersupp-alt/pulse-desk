// card47: the small faults a fresh reader of the code found, each with the case that showed it. Pure; all made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { atQuote, cardOf, laterState, type Card, type CardIn } from "../kpm157/card.ts";
import { hardWords, inTen } from "../kpm157/words.ts";
import { CANNOT_READ, dollars, lossLimit } from "./money.ts";

const T = Date.parse("2030-01-08T22:00:00Z"), MIN = 60_000, iso = (m: number) => new Date(T + m * MIN).toISOString();
const q = (start: number, now: number, ask = 0.4): CardIn => ({ kind: "nhl-spread-before", venue: "kalshi", id: "MADE-UP", eventKey: "NHL|d|A|B", eventDay: "2030-01-08", what: { yes: "q", no: "q" }, pick: { yes: "YES", no: "NO" }, event: "A at B", chance: 0.6, low: 0.52, high: 0.68, chanceAt: iso(now - 2), bid: ask - 0.01, ask, bidSize: 900, askSize: 900, feeRate: null, priceAt: iso(now - 5), startsAt: iso(start), endsAt: iso(start + 210) });
const made = (x: CardIn, now: number): Card => { const r = cardOf(x, T + now * MIN); assert.ok("card" in r, JSON.stringify(r)); return r.card; };

test("a game that starts later than first read is not called begun or over at its old times", () => {
  const c = made(q(60, 0), 0), at = (m: number, fresh: CardIn | null) => { const x = laterState(c, T + m * MIN, fresh, "2031-07-01", false, null); return [x.state, x.stateWhy]; };
  assert.deepEqual(at(52, q(190, 52, 0.6)), ["PASS", "The price is now too high."]);
  assert.equal(at(275, q(190, 275))[0], "PASS", "on the ice, not over");
  assert.equal(at(400, q(190, 400))[0], "DONE");
  assert.deepEqual([at(52, null), at(270, null)[0]], [["PASS", "Too late: the game is starting or has begun."], "DONE"], "with nothing newer, the times we hold");
});

test("a newer quote: too dear or nobody selling ends a card; an older one and a good price do not", () => {
  const c = made(q(600, 0), 0), no = { ...c, side: "no" as const };
  const say = (x: Card, o: { at: number; bid: number | null; ask: number | null }) => { const r = atQuote(x, { ...o, at: iso(o.at) }); return r.state === "PASS" ? r.stateWhy : null; };
  assert.deepEqual([say(c, { at: 1, bid: 0.39, ask: null }), say(no, { at: 1, bid: null, ask: 0.4 }), say(c, { at: 1, bid: null, ask: 0.4 }), say(c, { at: 1, bid: 0.6, ask: 0.61 }), say(c, { at: -6, bid: null, ask: null })],
    ["Nobody is offering a price on both sides.", "Nobody is offering a price on both sides.", null, "The price is now too high.", null]);
  assert.equal(atQuote(c, undefined), c);
});

test("a loss limit that cannot be read is never no limit", () => {
  assert.deepEqual(["", " ", "0", "$0", "50", "$1,000", "12.5", ".5", "5."].map(dollars), [null, null, 0, 0, 50, 1000, 12.5, 0.5, 5]);
  for (const x of ["-5", "50 dollars", "12,50", "0x10", "1e9", ".", "$-1", "Infinity"]) assert.deepEqual([dollars(x), lossLimit(x)], [undefined, 0], x);
  assert.deepEqual([lossLimit(""), lossLimit("25")], [null, 25]);
  assert.deepEqual(hardWords(CANNOT_READ), []);
});

test("a chance just under one half never reads as half", () => {
  assert.deepEqual([inTen(0.464, 0.36), inTen(0.4938, 0.4066), inTen(0.5, 0.36)], [{ a: 9, b: 8, of: 20 }, { a: 49, b: 41, of: 100 }, { a: 5, b: 4, of: 10 }]);
});
