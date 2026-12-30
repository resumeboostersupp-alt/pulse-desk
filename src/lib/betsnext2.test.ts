// betsnext2 (2026-12-14): the routed backlog (halted lead, unread Kalshi board groups, Polymarket's day-change basis),
// the one card layout's facts, and the hot refresh of the most traded bets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { shutLast } from "./bets.ts";

const row = (key: string, ids: Array<[string, number]>, exclusive = true) => ({ venue: "kalshi", key, exclusive, top: ids.map(([id, price]) => ({ id, outcome: id, price, bid: price - 0.01, ask: price + 0.01 })) });

test("a question whose shown leader the exchange says is not trading goes to the end of the page, in order, and is named", () => {
  const rows = [row("e:GAME1", [["GAME1-BOS", 0.77], ["GAME1-BKN", 0.23]]), row("e:FED", [["FED-H0", 0.9], ["FED-C25", 0.1]]), row("e:GAME2", [["GAME2-NYK", 0.6]]), row("b:CPI", [["CPI-3", 0.4]], false)];
  const out = shutLast(rows, new Set(["kalshi|GAME1-BOS", "kalshi|GAME1-BKN", "kalshi|CPI-3"]));
  assert.deepEqual(out.rows.map((r) => r.key), ["e:FED", "e:GAME2", "e:GAME1", "b:CPI"]);
  assert.deepEqual([...out.shut].sort(), ["kalshi|b:CPI", "kalshi|e:GAME1"]);
  // Only the leader decides: a runner-up that is shut does not move an open question.
  const runner = shutLast([row("e:X", [["X-A", 0.7], ["X-B", 0.3]])], new Set(["kalshi|X-B"]));
  assert.equal(runner.shut.size, 0);
  // Nothing shut: the same rows, in the same order.
  const same = shutLast(rows, new Set());
  assert.deepEqual(same.rows.map((r) => r.key), rows.map((r) => r.key));
  assert.equal(same.shut.size, 0);
});

test("the event board tells a Kalshi read that failed from one that found nothing, and names the groups it could not read", async () => {
  const { gatherReads, unreadNote } = await import("./board-reads.ts");
  const reads = await gatherReads(
    [
      { name: "Rates", read: async () => [{ id: 1 }] },
      { name: "Fuel", read: async () => [] },
      { name: "Jobs", read: async () => null },
      { name: "NBA", read: async () => { throw new Error("Upstream 503"); } },
    ],
  );
  assert.deepEqual(reads.got.get("Rates"), [{ id: 1 }]);
  assert.deepEqual(reads.got.get("Fuel"), []);
  assert.equal(reads.got.has("Jobs"), false);
  assert.deepEqual(reads.unread, ["Jobs", "NBA"]);
  assert.equal(unreadNote("Kalshi", reads.unread), "Kalshi could not be read for: Jobs, NBA");
  assert.equal(unreadNote("Kalshi", []), "");
});

test("one card layout: the day's move is written one way on every bet row, and Polymarket's is named as its own figure", async () => {
  const { moveWords } = await import("./bet-card.ts");
  assert.equal(moveWords("kalshi", null), null);
  assert.deepEqual({ ...moveWords("kalshi", 0.004)!, title: "" }, { text: "0", tone: "flat", title: "" });
  assert.equal(moveWords("kalshi", 0.034)!.text, "+3.4");
  assert.equal(moveWords("kalshi", 0.034)!.tone, "up");
  assert.equal(moveWords("kalshi", -0.12)!.text, "−12");
  assert.equal(moveWords("kalshi", -0.12)!.tone, "down");
  // Under a point is drawn uncoloured (a drift, not a move), whatever its sign.
  assert.equal(moveWords("polymarket", 0.007)!.tone, "flat");
  assert.equal(moveWords("polymarket", 0.007)!.text, "+0.7");
  assert.match(moveWords("polymarket", 0.05)!.title, /Polymarket's own day change/);
  assert.doesNotMatch(moveWords("kalshi", 0.05)!.title, /Polymarket/);
});

test("one card layout: trading in the last day in the same words on both exchanges, Kalshi contracts beside their dollars", async () => {
  const { volumeWords } = await import("./bet-card.ts");
  assert.equal(volumeWords("polymarket", 12345, 0.4), "$12K in 24h");
  assert.equal(volumeWords("kalshi", 4100, 0.5), "4.1K contracts (about $2.1K) in 24h");
  assert.equal(volumeWords("kalshi", 4100, null), "4.1K contracts in 24h");
  assert.equal(volumeWords("kalshi", 0, 0.5), "no trading in 24h");
  assert.equal(volumeWords("polymarket", Number.NaN, 0.5), "no trading in 24h");
});

test("one card layout: how old the shown price is, and the state of a market past its closing time", async () => {
  const { freshWords, stateWords } = await import("./bet-card.ts");
  const now = Date.parse("2026-12-14T12:00:00Z");
  assert.equal(freshWords(null, now), null);
  assert.equal(freshWords("2026-12-14T11:59:40Z", now), "read just now");
  assert.equal(freshWords("2026-12-14T11:48:00Z", now), "read 12 min ago");
  assert.equal(freshWords("2026-12-14T09:00:00Z", now), "read 3 h ago");
  assert.equal(freshWords("2026-12-11T09:00:00Z", now), "read Dec 11");
  // The stored list's own "YYYY-MM-DD HH:MM" (UTC) form reads the same.
  assert.equal(freshWords("2026-12-14 11:48", now), "read 12 min ago");
  assert.equal(freshWords("2026-12-14T11:48:00Z", now, true), "live");
  assert.equal(stateWords("polymarket", "2026-12-13T00:00:00Z", now), "Past its end date; Polymarket has not resolved it yet");
  assert.equal(stateWords("kalshi", "2026-12-14T11:00:00Z", now), "Past its closing time; waiting to settle");
  assert.equal(stateWords("kalshi", "2026-12-15T11:00:00Z", now), null);
  assert.equal(stateWords("kalshi", null, now), null);
});

test("one card layout: a stored stamp with seconds and no zone is read as UTC", async () => {
  const { freshWords } = await import("./bet-card.ts");
  const now = Date.parse("2026-12-14T12:00:00Z");
  assert.equal(freshWords("2026-12-14 11:30:05", now), "read 30 min ago");
  assert.equal(freshWords("2026-12-14T11:30:05.123", now), "read 30 min ago");
  assert.equal(freshWords("not a time", now), null);
});

test("the Kalshi and Polymarket tabs' figure row is built from the board already loaded: counts, the top mover, the most traded, the list's age", async () => {
  const { betKpis } = await import("./bet-card.ts");
  const now = Date.parse("2026-12-14T12:00:00Z");
  const mk = (id: string, event: string, outcome: string, changeDay: number | null, dollarsDay: number) => ({ venue: "kalshi", id, event, outcome, changeDay, dollarsDay });
  const board = {
    venue: "kalshi",
    asOf: "2026-12-14T11:40:00Z",
    subjects: [
      { subject: "Sports", n: 900, filters: { closing: 40, tight: 1, traded: 1, matched: 12, model: 0 } },
      { subject: "Politics", n: 100, filters: { closing: 2, tight: 1, traded: 1, matched: 30, model: 0 } },
    ],
    lead: { movers: [mk("A", "Fed decision in January?", "Cut 25bps", -0.123, 5000)], fresh: [], closing: [], volume: [mk("B", "Lakers vs Celtics", "Lakers", 0.01, 2_400_000)] },
  };
  const k = betKpis(board, now);
  assert.deepEqual(k.map((x) => x.key), ["open", "closing", "both", "mover", "volume", "age"]);
  assert.equal(k[0].value, "1,000");
  assert.equal(k[1].value, "42");
  assert.equal(k[2].value, "42");
  assert.equal(k[3].value, "−12 pts");
  assert.equal(k[3].sub, "Fed decision in January?: Cut 25bps");
  assert.equal(k[4].value, "$2.4M");
  assert.equal(k[4].sub, "Lakers vs Celtics: Lakers");
  assert.equal(k[5].value, "20 min ago");
  // An empty board still draws the counts, with "–" where a list is empty, and no age when the list was never read.
  const empty = betKpis({ venue: "polymarket", asOf: null, subjects: [], lead: { movers: [], volume: [] } }, now);
  assert.equal(empty.find((x) => x.key === "mover")!.value, "–");
  assert.equal(empty.find((x) => x.key === "age")!.value, "–");
  assert.equal(empty[0].value, "0");
});

test("stage E: a newer read of a most-traded bet replaces the shown quote and its read time; an older or empty one does not", async () => {
  const { withHot } = await import("./bets-board.ts");
  const rows = [
    { venue: "kalshi", id: "A", price: 0.4, bid: 0.39, ask: 0.41, seenAt: "2026-12-14T09:00:00.000Z", x: 1 },
    { venue: "kalshi", id: "B", price: 0.5, bid: 0.49, ask: 0.51, seenAt: "2026-12-14T12:01:00.000Z", x: 2 },
    { venue: "polymarket", id: "C", price: 0.2, bid: 0.19, ask: 0.21, seenAt: null, x: 3 },
    { venue: "polymarket", id: "D", price: 0.7, bid: 0.69, ask: 0.71, seenAt: "2026-12-14T09:00:00.000Z", x: 4 },
  ];
  const hot = new Map([
    ["kalshi|A", { at: "2026-12-14T12:02:10.000Z", price: 0.47, bid: 0.46, ask: 0.48 }],
    ["kalshi|B", { at: "2026-12-14T11:32:00.000Z", price: 0.9, bid: 0.89, ask: 0.91 }],
    ["polymarket|C", { at: "2026-12-14T12:02:00.000Z", price: 0.25, bid: null, ask: 0.26 }],
    ["polymarket|D", { at: "2026-12-14T12:02:00.000Z", price: null, bid: null, ask: null }],
  ]);
  const out = withHot(rows, hot);
  // storedPrice (kpm2): the price the list's own day move belongs to.
  assert.deepEqual(out[0], { venue: "kalshi", id: "A", storedPrice: 0.4, price: 0.47, bid: 0.46, ask: 0.48, seenAt: "2026-12-14T12:02:10.000Z", x: 1 });
  // The stored read is newer than the hot one: kept.
  assert.equal(out[1], rows[1]);
  // A row with no read time takes the hot read whole (bid and all).
  assert.deepEqual({ p: out[2].price, b: out[2].bid, a: out[2].ask, s: out[2].seenAt }, { p: 0.25, b: null, a: 0.26, s: "2026-12-14T12:02:00.000Z" });
  // A hot read with no price is not a quote.
  assert.equal(out[3], rows[3]);
  // The input is never edited.
  assert.equal(rows[0].price, 0.4);
  assert.equal(withHot(rows, new Map()), rows);
});

test("stage E: the hot job asks only for the most traded open bets with a price, per exchange, and writes only priced quotes", async () => {
  const { HOT_PICK_SQL, HOT_PER_VENUE, hotSnapRows } = await import("./bets-board.ts");
  // bets4 widened the pick to 150 most traded + 50 closing within a day (bets4.test.ts C).
  assert.equal(HOT_PER_VENUE, 200);
  assert.match(HOT_PICK_SQL, /where venue = \$1/);
  assert.match(HOT_PICK_SQL, /closes_at is null or closes_at > now\(\)/);
  assert.match(HOT_PICK_SQL, /order by volume_day desc limit 150/);
  const rows = hotSnapRows({ "kalshi|A": { price: 0.4, bid: 0.39, ask: 0.41 }, "polymarket|9": { price: null, bid: null, ask: 0.3 }, "bad": { price: 0.5, bid: null, ask: null } });
  assert.deepEqual(rows, [{ venue: "kalshi", id: "A", price: 0.4, bid: 0.39, ask: 0.41 }]);
});
