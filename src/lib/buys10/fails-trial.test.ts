// buys10: the counts of the one fails-to-deliver file. node --experimental-strip-types --test src/lib/buys10/fails-trial.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import * as T from "./fails-trial.ts";

test("the newest half month whose file should be out: twenty days after it ends", () => {
  assert.deepEqual(T.newestHalf("2026-12-28"), { name: "cnsfails202611b", from: "2026-11-16", to: "2026-11-30" });
  assert.equal(T.newestHalf("2027-01-04").name, "cnsfails202612a");
  assert.equal(T.newestHalf("2027-01-19").name, "cnsfails202612a");
  assert.equal(T.newestHalf("2027-01-20").name, "cnsfails202612b");
});

const half = { name: "cnsfails202611b", from: "2026-11-16", to: "2026-11-30" };
const days = T.sessionsOf(half);
const row = (day: string, symbol: string, price: number | null, name = symbol) => ({ settle_day: day, symbol, cusip: symbol, quantity: 1, price, name });

test("a price belongs to the session before its settlement day, and the shares are counted by dollar volume", () => {
  assert.equal(days.length, 10, "Thanksgiving is not a session");
  const closes = new Map([["2026-11-13", 10], ...days.map((d, i): [string, number] => [d, 11 + i])]);
  const at = (i: number) => (i === 0 ? 10 : 10 + i); // the close of the session before days[i]
  const listed = [{ symbol: "BRK-B", closes, dollarVol: 5e6 }, { symbol: "TINY", closes, dollarVol: 1e5 }, { symbol: "NOVOL", closes, dollarVol: null }];
  const c = T.trialCounts(half, [...days.slice(0, 7).map((d, i) => row(d, "BRKB", at(i))), row(days[7], "BRKB", 99), row(days[0], "TINY", null), row(days[0], "FUNDX", 5)], listed, []);
  assert.deepEqual(c.rows, { all: 10, stock: 9, stockWithPrice: 0.8889 });
  assert.equal(c.joined, 8);
  assert.equal(c.within1pct, 0.875);
  assert.equal(c.liquidSessionsPriced, 0.8);
  assert.deepEqual(c.bands[0], { band: "under $1M a day", stocks: 1, sessionsPriced: 0, stocksWithNone: 1 });
  assert.deepEqual(c.bars, { agree: false, sessions: true, near: false });
  assert.equal(c.worthFullRead, false);
});

test("companies that left: matched by ticker and name, and the gap counted in sessions to the last close kept", () => {
  const gone = [
    { symbol: "AAA", name: "Alpha Corp", leftOn: "2026-11-20", lastDay: "2026-11-19", lastClose: 3 }, // priced on its last session
    { symbol: "BBB", name: "Beta Inc", leftOn: "2026-11-30", lastDay: "2026-11-27", lastClose: 2 }, // last priced 8 sessions before
    { symbol: "CCC", name: "Gamma Ltd", leftOn: "2026-11-18", lastDay: "2026-11-17", lastClose: 2 }, // the ticker is another company's
    { symbol: "OLD", name: "Old Co", leftOn: "2026-10-01", lastDay: "2026-09-30", lastClose: 2 }, // left long before: not a case
  ];
  const c = T.trialCounts(half, [row("2026-11-20", "AAA", 3, "ALPHA CORP"), row("2026-11-17", "BBB", 2, "BETA INC COM"), row("2026-11-18", "CCC", 2, "OTHER CO")], [], gone);
  assert.deepEqual(c.left, { companies: 3, priced: 0.6667, withinFiveSessions: 0.3333, medianGapSessions: 0, lastCloseItself: 0.3333, tickerNowAnotherName: 1 });
});
