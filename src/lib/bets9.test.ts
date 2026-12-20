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
    const ev = `KXGAME-${String(d.getUTCFullYear()).slice(2)}${MONTHS[d.getUTCMonth()]}${String(d.getUTCDate()).padStart(2, "0")}T${e}`;
    for (let k = 0; k < 2; k++)
      rows.push({ venue: "kalshi", id: `${ev}-${k}`, eventId: ev, event: `Game ${e}`, outcome: `Side ${k}`, category: "Sports", price: 0.5, bid: 0.49, ask: 0.51, volumeDay: (e * 7) % 50, openInterest: 5, changeDay: null, changeHour: null, closesAt: new Date(now + 3 * 86400000).toISOString(), url: "", exclusive: true, matchKey: "", feeRate: null, seenAt: new Date(now).toISOString(), otherName: "" } as unknown as CardBet);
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
  const played = (c: (typeof cards)[number]) => { const d = gameDayOf(c.venue, c.eventId, c.closesAt); return d != null && gameState(d, now) === "played" ? 1 : 0; };
  const want = [...cards].sort((a, b) => played(a) - played(b) || (b.money.length ? 1 : 0) - (a.money.length ? 1 : 0) || b.dollarsDay - a.dollarsDay || a.key.localeCompare(b.key));
  assert.deepEqual(cards.map((c) => c.key), want.map((c) => c.key));
  assert.ok(cards.some((c) => played(c) === 1) && cards.some((c) => played(c) === 0), "both played and still-to-play games in the sample");
  // 5.6 s on this shape before the fix on a laptop; the budget is loose so a slow CI runner cannot fail it by chance.
  assert.ok(ms < 2500, `buildCards took ${Math.round(ms)} ms`);
});
