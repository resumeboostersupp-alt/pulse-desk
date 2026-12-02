import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bet } from "./bets.ts";
import {
  asOfFor, cleanBet, cleanBets, eventsRead, forgetRefusals, getJson, gradeRows, isMediaRead, isOutsideReads, kalshiResult, kalshiStep, keepOld, liveState,
  mayPrunePass, noteRefusal, openOnExchange, parseKept, parseKey, polymarketResult, refusalsNow, refusedSince, sharedFill, COOL_MS,
} from "./bets-guard.ts";

// Every exchange answer here is made up. No request leaves this machine: fetch is replaced for each test.
const realFetch = globalThis.fetch;
function fakeFetch(answer: (url: string) => Response | Promise<Response>) {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    asked.push(url);
    return answer(url);
  }) as typeof fetch;
  return asked;
}
const restore = () => {
  globalThis.fetch = realFetch;
  forgetRefusals();
};

test("a refusal is written down and the host is not asked again while it cools off", async (t) => {
  t.after(restore);
  const asked = fakeFetch(() => new Response("slow down", { status: 429 }));
  const first = await getJson("https://api.elections.kalshi.com/trade-api/v2/markets?tickers=A");
  assert.equal(first.status, 429);
  assert.ok(refusedSince("api.elections.kalshi.com") != null);
  const second = await getJson("https://api.elections.kalshi.com/trade-api/v2/markets?tickers=B");
  assert.equal(second.status, 429);
  assert.equal(second.skipped, true);
  assert.equal(asked.length, 1, "the second request must not be sent");
  // Another host is not affected.
  fakeFetch(() => Response.json([{ id: "1" }]));
  assert.equal((await getJson("https://gamma-api.polymarket.com/markets?id=1")).status, 200);
});

test("a refusal cools off after its time and is shared through refusalsNow", (t) => {
  t.after(restore);
  const at = Date.parse("2026-12-01T12:00:00Z");
  noteRefusal("api.elections.kalshi.com", at);
  assert.equal(refusedSince("api.elections.kalshi.com", at + COOL_MS - 1), at);
  assert.equal(refusedSince("api.elections.kalshi.com", at + COOL_MS), null);
  assert.deepEqual(Object.keys(refusalsNow(at + 1000)), ["api.elections.kalshi.com"]);
  assert.deepEqual(refusalsNow(at + COOL_MS + 1), {});
});

test("an HTML error page, an empty body and a dropped connection never throw", async (t) => {
  t.after(restore);
  fakeFetch(() => new Response("<html>Bad gateway</html>", { status: 200, headers: { "Content-Type": "text/html" } }));
  assert.deepEqual(await getJson("https://gamma-api.polymarket.com/events"), { status: 200, body: null });
  fakeFetch(() => new Response("", { status: 200 }));
  assert.deepEqual(await getJson("https://gamma-api.polymarket.com/events"), { status: 200, body: null });
  fakeFetch(() => new Response("<html>oops</html>", { status: 502 }));
  assert.deepEqual(await getJson("https://gamma-api.polymarket.com/events"), { status: 502, body: null });
  fakeFetch(() => Promise.reject(new DOMException("The operation timed out.", "TimeoutError")));
  assert.deepEqual(await getJson("https://gamma-api.polymarket.com/events"), { status: 0, body: null });
  assert.equal(refusedSince("gamma-api.polymarket.com"), null, "a failure is not a refusal");
});

const bet = (over: Partial<Bet> = {}): Bet => ({ venue: "kalshi", id: "KX-1", eventId: "KX", event: "Will it rain?", outcome: "Yes", category: "", price: 0.4, bid: 0.39, ask: 0.41, volumeDay: 10, volume: 100, closesAt: null, url: "", exclusive: false, other: "", matchKey: "", changeDay: 0.01, ...over });

test("a stored bet never carries a price outside 0 to 1, a crossed quote, an empty outcome or no id", () => {
  assert.equal(cleanBet(bet({ price: 1.4 }))?.price, null);
  assert.equal(cleanBet(bet({ price: -0.1 }))?.price, null);
  assert.equal(cleanBet(bet({ price: Number.NaN }))?.price, null);
  const crossed = cleanBet(bet({ bid: 0.6, ask: 0.4 }));
  assert.equal(crossed?.bid, null);
  assert.equal(crossed?.ask, null);
  assert.equal(cleanBet(bet({ bid: 0, ask: 1 }))?.bid, null);
  assert.equal(cleanBet(bet({ bid: 0, ask: 1 }))?.ask, null);
  assert.equal(cleanBet(bet({ outcome: "   " }))?.outcome, "Will it rain?");
  assert.equal(cleanBet(bet({ id: "" })), null);
  assert.equal(cleanBet(bet({ event: "" })), null);
  assert.equal(cleanBet(bet({ volumeDay: Number.POSITIVE_INFINITY }))?.volumeDay, 0);
  assert.equal(cleanBet(bet({ changeDay: 3 }))?.changeDay, null);
  // A good one passes unchanged.
  assert.deepEqual(cleanBet(bet()), bet());
});

test("a duplicated id is stored once, the last read", () => {
  const list = cleanBets([bet({ price: 0.3 }), bet({ venue: "polymarket", price: 0.5 }), bet({ price: 0.35 })]);
  assert.equal(list.length, 2);
  assert.equal(list.find((b) => b.venue === "kalshi")?.price, 0.35);
});

test("events read are listed per exchange, so only their missing bets are taken off", () => {
  const read = eventsRead([bet({ eventId: "A" }), bet({ eventId: "A", id: "2" }), bet({ venue: "polymarket", eventId: "9" })]);
  assert.deepEqual(read, { kalshi: ["A"], polymarket: ["9"] });
});

test("a pass of Kalshi's list prunes only when it ended cleanly and keeps more than it takes off", () => {
  assert.equal(mayPrunePass({ whole: true, refused: false, seenInPass: 5000, notSeen: 300 }), true);
  assert.equal(mayPrunePass({ whole: true, refused: false, seenInPass: 10, notSeen: 5000 }), false, "a short answer must not empty the list");
  assert.equal(mayPrunePass({ whole: true, refused: true, seenInPass: 5000, notSeen: 1 }), false);
  assert.equal(mayPrunePass({ whole: false, refused: false, seenInPass: 5000, notSeen: 1 }), false);
  assert.equal(mayPrunePass({ whole: true, refused: false, seenInPass: 0, notSeen: 0 }), false);
});

test("a Kalshi page that failed keeps the place; only a recognised empty answer starts again", () => {
  assert.deepEqual(kalshiStep(429, null), { kind: "refused" });
  assert.deepEqual(kalshiStep(403, null), { kind: "refused" });
  assert.deepEqual(kalshiStep(0, null), { kind: "failed" }, "a timeout must not throw away the place in the list");
  assert.deepEqual(kalshiStep(503, null), { kind: "failed" });
  assert.deepEqual(kalshiStep(200, null), { kind: "failed" }, "an HTML page read as no body");
  assert.deepEqual(kalshiStep(200, { error: "x" }), { kind: "restart" });
  assert.deepEqual(kalshiStep(400, null), { kind: "restart" });
  assert.deepEqual(kalshiStep(200, { events: [1], cursor: "abc" }), { kind: "page", events: [1], next: "abc" });
  assert.deepEqual(kalshiStep(200, { events: [1], cursor: "" }), { kind: "end", events: [1] });
});

test("the list's age is the exchange's own, and for both the older", () => {
  const latest = [{ venue: "kalshi", at: "2026-11-29 08:00" }, { venue: "polymarket", at: "2026-12-01 11:30" }];
  assert.equal(asOfFor(latest, "kalshi"), "2026-11-29 08:00");
  assert.equal(asOfFor(latest, "polymarket"), "2026-12-01 11:30");
  assert.equal(asOfFor(latest), "2026-11-29 08:00", "a list Kalshi stopped answering for is not dated by Polymarket");
  assert.equal(asOfFor([], "kalshi"), null);
});

test("grading never writes a result from a refusal or an unanswered request", () => {
  const due = [
    { venue: "kalshi", id: "K1", old: true },
    { venue: "kalshi", id: "K2", old: true },
    { venue: "polymarket", id: "P1", old: true },
    { venue: "polymarket", id: "P2", old: false },
    { venue: "polymarket", id: "P3", old: true },
  ];
  // Kalshi refused: nothing answered for K1 and K2. Polymarket answered for P1..P3; P1 settled yes, the others are not in the answer.
  const found = new Map([["polymarket|P1", true]]);
  const answered = new Set(["polymarket|P1", "polymarket|P2", "polymarket|P3"]);
  assert.deepEqual(gradeRows(due, found, answered), [
    { venue: "polymarket", id: "P1", yes: true },
    { venue: "polymarket", id: "P3", yes: null },
  ]);
  // A Kalshi answer that did say "no" is written even though it is old.
  assert.deepEqual(gradeRows([{ venue: "kalshi", id: "K1", old: true }], new Map([["kalshi|K1", false]]), new Set(["kalshi|K1"])), [{ venue: "kalshi", id: "K1", yes: false }]);
  // A bet listed twice is graded once.
  assert.equal(gradeRows([due[2], due[2]], found, answered).length, 1);
});

test("a settled result needs one side paid in full and no dispute", () => {
  assert.equal(polymarketResult({ closed: true, outcomePrices: '["1","0"]' }), true);
  assert.equal(polymarketResult({ closed: true, outcomePrices: ["0", "1"] }), false);
  assert.equal(polymarketResult({ closed: true, outcomePrices: '["0.5","0.5"]' }), null, "split or void");
  assert.equal(polymarketResult({ closed: false, outcomePrices: '["1","0"]' }), null);
  assert.equal(polymarketResult({ closed: true, outcomePrices: "not json" }), null);
  assert.equal(polymarketResult({ closed: true, outcomePrices: '["1","0"]', umaResolutionStatus: "disputed" }), null);
  assert.equal(polymarketResult({ closed: true, outcomePrices: '["1","0"]', umaResolutionStatus: "resolved" }), true);
  assert.equal(kalshiResult({ result: "yes" }), true);
  assert.equal(kalshiResult({ result: "no" }), false);
  assert.equal(kalshiResult({ result: "" }), null);
  assert.equal(kalshiResult({ result: "void" }), null);
});

test("a kept cache entry that is not JSON or not the right shape reads as missing", () => {
  assert.equal(parseKept("{not json", isOutsideReads), null);
  assert.equal(parseKept({ reads: "x", asked: 3, at: "t" }, isOutsideReads), null);
  assert.equal(parseKept(null, isOutsideReads), null);
  assert.deepEqual(parseKept('{"reads":[],"asked":3,"at":"t"}', isOutsideReads), { reads: [], asked: 3, at: "t" });
  assert.equal(parseKept({ found: 2, outlets: 1, days: 14, named: [], likely: 0, unlikely: 0 }, isMediaRead), null, "no headlines list");
});

test("stale while error: an empty fresh read does not replace a recent one that had something", () => {
  const empty = (x: { n: number }) => x.n === 0;
  assert.equal(keepOld({ n: 0 }, { n: 3 }, 2, empty), true);
  assert.equal(keepOld({ n: 0 }, { n: 3 }, 30, empty), false, "over a day old, the empty read stands");
  assert.equal(keepOld({ n: 1 }, { n: 3 }, 2, empty), false);
  assert.equal(keepOld({ n: 0 }, null, 2, empty), false);
});

test("two callers filling one key at once share one fill", async () => {
  const inflight = new Map<string, Promise<number>>();
  let fills = 0;
  const fill = () => new Promise<number>((resolve) => setTimeout(() => resolve(++fills), 10));
  const [a, b] = await Promise.all([sharedFill(inflight, "k", fill), sharedFill(inflight, "k", fill)]);
  assert.equal(a, 1);
  assert.equal(b, 1);
  assert.equal(inflight.size, 0);
  // A failed fill is not kept: the next caller tries again.
  await assert.rejects(sharedFill(inflight, "k", () => Promise.reject(new Error("down"))));
  assert.equal(await sharedFill(inflight, "k", fill), 2);
});

test("a question is live only when an outcome came back just now, and the rest are counted as stored", () => {
  assert.deepEqual(liveState([{ fresh: true }, { fresh: false }, {}]), { live: true, stale: 2 });
  assert.deepEqual(liveState([{ fresh: false }]), { live: false, stale: 1 });
  assert.deepEqual(liveState([]), { live: false, stale: 0 });
});

test("a market the exchange has closed is not treated as trading", () => {
  assert.equal(openOnExchange("kalshi", { status: "active" }), true);
  assert.equal(openOnExchange("kalshi", { status: "finalized" }), false);
  assert.equal(openOnExchange("kalshi", {}), false);
  assert.equal(openOnExchange("polymarket", { closed: true }), false);
  assert.equal(openOnExchange("polymarket", { active: false }), false);
  assert.equal(openOnExchange("polymarket", {}), true);
});

test("a malformed question key is not found, never an error", () => {
  assert.deepEqual(parseKey("e:KXFED-26DEC"), { field: true, id: "KXFED-26DEC" });
  assert.deepEqual(parseKey("b:512345"), { field: false, id: "512345" });
  assert.equal(parseKey("x:abc"), null);
  assert.equal(parseKey("e:"), null);
  assert.equal(parseKey("e:   "), null);
  assert.equal(parseKey(`b:${"x".repeat(121)}`), null);
  assert.equal(parseKey(undefined), null);
  assert.equal(parseKey(42), null);
});

import { PACE_MS, turnFor } from "./bets-guard.ts";

test("requests to Kalshi take turns a fixed gap apart; other hosts are not paced", () => {
  const turns = new Map<string, number>();
  const host = "api.elections.kalshi.com";
  const gap = PACE_MS[host];
  assert.ok(gap >= 250);
  assert.deepEqual(turnFor(host, 1000, turns), { at: 1000, wait: 0 });
  assert.deepEqual(turnFor(host, 1000, turns), { at: 1000 + gap, wait: gap });
  assert.deepEqual(turnFor(host, 1010, turns), { at: 1000 + 2 * gap, wait: 2 * gap - 10 });
  // After a quiet spell the next request goes at once.
  assert.deepEqual(turnFor(host, 1000 + 10 * gap, turns), { at: 1000 + 10 * gap, wait: 0 });
  assert.deepEqual(turnFor("gamma-api.polymarket.com", 1000, turns), { at: 1000, wait: 0 });
});
