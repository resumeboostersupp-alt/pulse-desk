// Stage b (betsread, owner 2026-12-14: "these are popular bets so they have news articles"): the search queue asks
// for the most traded events first, across both exchanges, one search per story.
// node --experimental-strip-types --test src/lib/bet-media/queue-popular.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { searchQueue, POPULAR_FIRST } from "./media.server.ts";

const read = (n: number, state = "coverage") => ({ state, n14: n, nWindow: n }) as never;
const ev = (venue: string, eventId: string, title: string, dollarsDay: number) => ({ venue, eventId, title, subject: "Sports", closesAt: null, outcomes: [], lead: [], dollarsDay });

test("the most traded events go first whatever their exchange; a thin popular event before a bare unpopular one", () => {
  // Board order puts every Kalshi event before Polymarket's; a Polymarket event trading $2M a day waited behind
  // 200 Kalshi side markets and was never searched (Polymarket's popular events: 8.3% with three or more articles).
  const events = [ev("kalshi", "k-small", "K small", 50), ev("kalshi", "k-big", "K big", 900_000), ev("polymarket", "p-big", "P big", 2_000_000), ev("polymarket", "p-thin", "P thin", 1_500_000)];
  const reads = [
    { venue: "kalshi", eventId: "k-small", read: read(0, "none") },
    { venue: "kalshi", eventId: "k-big", read: read(0, "none") },
    { venue: "polymarket", eventId: "p-big", read: read(0, "none") },
    { venue: "polymarket", eventId: "p-thin", read: read(1) },
  ];
  const q = searchQueue(events, reads, (e) => e.title);
  assert.deepEqual(q.map((x) => x.eventId), ["p-big", "p-thin", "k-big", "k-small"]);
  assert.equal(POPULAR_FIRST, 200);
});

test("events that share one search (a game's side markets) take one place, the busiest one's", () => {
  const events = [ev("kalshi", "KXNFLSPREAD-26DEC13BUFGB", "Bills Packers", 400_000), ev("kalshi", "KXNFLGAME-26DEC13BUFGB", "Bills Packers", 3_000_000), ev("polymarket", "p", "Other", 1_000_000)];
  const reads = events.map((e) => ({ venue: e.venue, eventId: e.eventId, read: read(0, "none") }));
  const q = searchQueue(events, reads, (e) => e.title);
  assert.deepEqual(q.map((x) => x.eventId), ["KXNFLGAME-26DEC13BUFGB", "p"]);
});
