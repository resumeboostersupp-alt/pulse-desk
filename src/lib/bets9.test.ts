// bets9: the betting tabs' round (research/bets9/audit.md). Pure checks; no database, no network, no clock of the day.
//   node --experimental-strip-types --test src/lib/bets9.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { buildCards, type CardBet } from "./bet-value.ts";
import { gameDayOf, gameState } from "./game-day.ts";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** Kalshi-shaped game rows: two sides per game, tickers dated today and up to five days back (New York days). */
function kalshiGames(n: number, now: number): CardBet[] {
  const rows: CardBet[] = [];
  for (let e = 0; e < n; e++) {
    const d = new Date(now - (e % 6) * 86400000);
    const ev = `KXGAME-${String(d.getUTCFullYear()).slice(2)}${MONTHS[d.getUTCMonth()]}${String(d.getUTCDate()).padStart(2, "0")}AAA${e}`;
    for (let k = 0; k < 2; k++)
      rows.push({ venue: "kalshi", id: `${ev}-${k}`, eventId: ev, event: `Alpha ${e} vs Beta ${e}`, outcome: `Side ${k}`, category: "Sports", price: 0.5, bid: 0.49, ask: 0.51, volumeDay: (e * 7) % 50, openInterest: 5, changeDay: null, changeHour: null, closesAt: new Date(now + 3 * 86400000).toISOString(), url: "", exclusive: true, matchKey: "", feeRate: null, seenAt: new Date(now).toISOString(), otherName: "" } as unknown as CardBet);
  }
  return rows;
}

test("item 0: the Kalshi cards keep the board's order (played games last, then money, then most traded, then key) and build in well under a second", () => {
  const now = Date.now();
  const rows = kalshiGames(8000, now);
  const at = performance.now();
  const cards = buildCards(rows, { venue: "kalshi", matched: new Set(), cells: [], rules: [], locks: [], now });
  const ms = performance.now() - at;
  assert.equal(cards.length, 8000);
  // The order the board had before bets9 (gameState in the comparator), worked out the slow way on the same cards.
  const played = (c: (typeof cards)[number]) => { const d = gameDayOf(c.venue, c.eventId, c.closesAt, c.title); return d != null && gameState(d, now) === "played" ? 1 : 0; };
  const want = [...cards].sort((a, b) => played(a) - played(b) || (b.money.length ? 1 : 0) - (a.money.length ? 1 : 0) || b.dollarsDay - a.dollarsDay || a.key.localeCompare(b.key));
  assert.deepEqual(cards.map((c) => c.key), want.map((c) => c.key));
  assert.ok(cards.some((c) => played(c) === 1) && cards.some((c) => played(c) === 0), "both played and still-to-play games in the sample");
  // 5.6 s on this shape before the fix on a laptop; the budget is loose so a slow CI runner cannot fail it by chance.
  assert.ok(ms < 2500, `buildCards took ${Math.round(ms)} ms`);
});

test("item 3: the report card has a row per exchange for every kind of BUY the boards write, each on its own record", async () => {
  const { CARDS, BET_KINDS, betBoardWords, rowOf } = await import("./learn/report-card.ts");
  const bets = CARDS.filter((c) => c.group === "Bets");
  assert.deepEqual(bets.map((c) => c.id), ["kalshi", "polymarket"].flatMap((v) => BET_KINDS.map((k) => `bets-${v}-${k}`)));
  assert.equal(CARDS.find((c) => c.id === "bets-kalshi-ladder")?.registerId, "2026-12-19-bets6-ladder-forward");
  assert.ok(!bets.some((c) => /history-v2/.test(c.id)), "the v2 record never collects: its backtest passed no band (judged 2026-12-21)");
  assert.equal(CARDS.find((c) => c.id === "bets-kalshi-ladder")?.showsChance, false, "a pair has no single price to calibrate");
  assert.ok(!bets.some((c) => /decay/.test(c.id)), "the time-decay record is shown on no page (its register entry)");
  // Too few: the count, no figure.
  const few = rowOf(CARDS.find((c) => c.id === "bets-kalshi-cross")!, [{ day: "2026-12-20", xs: [0.02, 0.01] }], new Date().toISOString());
  assert.equal(few.tooFew, true);
  assert.match(few.line, /^Too few graded yet: 1 close days, 2 names graded\.$/);
  // The words: never a plain BUY on a record that has not passed.
  assert.match(betBoardWords({ id: "bets-kalshi-fair", verdict: "running" }), /LEANS YES \/ LEANS NO · not a proven edge \(its record is still running\)/);
  assert.match(betBoardWords({ id: "bets-polymarket-cross", verdict: "did not pass" }), /not a proven edge \(its record: did not pass\)/);
  assert.match(betBoardWords({ id: "bets-kalshi-history", verdict: "running" }), /^On the boards: NO BET since 2026-12-20/);
  // tests1: the badge waits for the whole entry, so one row's pass is said as its record and never as the boards' words.
  assert.match(betBoardWords({ id: "bets-kalshi-ladder", verdict: "passed" }), /^On the boards: LEANS YES \/ LEANS NO · not a proven edge \(its record: passed\)\.$/);
});

test("item 4b: Kalshi depth reads in contracts, rounded, with its unit", async () => {
  const { contractsText } = await import("./bets-strategy.ts");
  assert.equal(`${contractsText(1390893.27)} / ${contractsText(1266823.31)} contracts`, "1.4M / 1.3M contracts");
  assert.deepEqual([contractsText(39539.7), contractsText(12.4), contractsText(0.11), contractsText(null)], ["39.5K", "12", "under 1", "–"]);
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/bets-strategy.tsx", import.meta.url), "utf8");
  assert.match(src, /contractsText\(r\.quality\.depthBid\)\} \/ \$\{contractsText\(r\.quality\.depthAsk\)\} contracts/);
  assert.doesNotMatch(src, /depthBid\?\.toLocaleString/);
});

test("item 5: an approval or generic-ballot question carries the kept poll average with its date and source; other questions none", async () => {
  const { pollAverageLines, pollLinesFor } = await import("./politics-groups.ts");
  const av = pollAverageLines([
    { day: "2026-12-14", type: "approval", subject: "Trump", choice: "Approve", pct: 41.5, polls: 10, newest: "2026-12-13" },
    { day: "2026-12-20", type: "approval", subject: "Trump", choice: "Approve", pct: 42.1, polls: 12, newest: "2026-12-19" },
    { day: "2026-12-20", type: "approval", subject: "Trump", choice: "Disapprove", pct: 54, polls: 12, newest: "2026-12-19" },
    { day: "2026-12-20", type: "generic-ballot", subject: "", choice: "Democratic", pct: 46, polls: 8, newest: "2026-12-18" },
  ]);
  const a = pollLinesFor("Trump approval rating on December 31?", av)!;
  assert.deepEqual(a.map((l) => l.text).sort(), ["Approve 42.1% on Dec 20 (41.5% on Dec 14), 12 polls, VoteHub", "Disapprove 54.0% on Dec 20, 12 polls, VoteHub"]);
  assert.deepEqual(pollLinesFor("Generic congressional ballot in January?", av)!.map((l) => l.text), ["Democratic 46.0% on Dec 20, 8 polls, VoteHub"]);
  assert.equal(pollLinesFor("Who wins the 2028 election?", av), null);
  assert.equal(pollLinesFor("Trump approval rating on December 31?", null), null);
});

test("item 4: each Politics group draws its first 25 questions until opened (the phone page was 39,493 px before any fold)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/politics-groups.tsx", import.meta.url), "utf8");
  assert.match(src, /const GROUP_FIRST = 25;/);
  assert.match(src, /opened\.has\(g\.group\) \? g\.fields : g\.fields\.slice\(0, GROUP_FIRST\)/);
  assert.match(src, /Show all \{g\.fields\.length\} questions/);
});
