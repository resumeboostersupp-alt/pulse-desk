// Assets round 2 (2026-12-07): world listings, their exchange calendars, the coins added from Coinbase and Kraken,
// and the price audit's wider sample. Run: node --experimental-strip-types --test src/lib/world-exchanges.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { easter, exchangeOfListing, holidayKnown, listingCurrency, WORLD_EXCHANGES, worldHalfDay, worldHoliday, worldLastTradingMoment, worldOpen, worldPageNote } from "./world-exchanges.ts";
import { worldAuditSample, worldListingItems } from "./world-listings.ts";
import { WORLD_BUILD_NOTES, WORLD_LISTINGS, WORLD_REFUSED } from "./world-listings-data.ts";
import { priceAge } from "./feed-freshness.ts";
import { exchangeDelayed, rowStatus } from "./row-status.ts";
import { ADDED_COINS, CANADA_TSX, COINBASE_ONLY_COINS, isKrakenCoin, KRAKEN_PAIRS, MORE_COIN_ITEMS, ORIGINAL_COIN_IDS } from "./market-lists.ts";
import { KRAKEN_COINS, MORE_COINBASE_COINS } from "./more-coins-data.ts";
import { boardWatchList } from "./use-visible-ids.ts";
import { checkSessionLabel, wideAuditSample, type DirectoryTuple } from "./price-audit-wide.ts";

const at = (iso: string) => Date.parse(iso);

test("Easter Sunday by the Gregorian rule", () => {
  assert.equal(easter(2026), "2026-04-05");
  assert.equal(easter(2027), "2027-03-28");
  assert.equal(easter(2024), "2024-03-31");
});

test("computed holidays: London, Frankfurt, Zurich, Tokyo, Sydney, São Paulo", () => {
  // Christmas 2027 is a Saturday: London closes Monday 27 and (Boxing Day) Tuesday 28.
  assert.equal(worldHoliday("L", "2027-12-27"), true);
  assert.equal(worldHoliday("L", "2027-12-28"), true);
  assert.equal(worldHoliday("L", "2026-12-28"), true);
  assert.equal(worldHoliday("L", "2026-12-29"), false);
  assert.equal(worldHoliday("L", "2027-05-31"), true); // spring bank holiday, last Monday of May
  assert.equal(worldHoliday("DE", "2026-12-24"), true);
  assert.equal(worldHoliday("DE", "2026-12-31"), true);
  assert.equal(worldHoliday("SW", "2027-05-06"), true); // Ascension 2027
  assert.equal(worldHoliday("SW", "2027-08-02"), false);
  // Tokyo: the year-end closure, Coming of Age Day 2027, and the 2026 September citizens' holiday between two holidays.
  assert.equal(worldHoliday("T", "2026-12-31"), true);
  assert.equal(worldHoliday("T", "2027-01-04"), false);
  assert.equal(worldHoliday("T", "2027-01-11"), true);
  assert.equal(worldHoliday("T", "2026-09-22"), true);
  assert.equal(worldHoliday("T", "2027-03-21"), true); // vernal equinox 2027 (a Sunday) ...
  assert.equal(worldHoliday("T", "2027-03-22"), true); // ... moves to Monday
  assert.equal(worldHoliday("AX", "2027-01-26"), true);
  assert.equal(worldHoliday("AX", "2027-06-14"), true); // King's Birthday, second Monday of June
  assert.equal(worldHoliday("SA", "2027-02-08"), true); // Carnival Monday 2027
  assert.equal(worldHoliday("SA", "2027-02-09"), true);
  assert.equal(worldHoliday("SA", "2026-11-20"), true);
});

test("listed holidays: Hong Kong, Taipei and Mumbai only inside their lists' years", () => {
  assert.equal(worldHoliday("HK", "2026-12-25"), true);
  assert.equal(worldHoliday("HK", "2027-02-08"), true);
  assert.equal(worldHoliday("HK", "2026-12-23"), false);
  assert.equal(worldHoliday("TW", "2027-02-02"), true); // settlement only, no trading
  assert.equal(worldHoliday("TW", "2027-02-01"), false); // the last trading day before the new year is a session
  // fresh1 (2026-12-21): the builder reads TWSE's own 2026 page as well, so Taipei's Constitution Day is a holiday.
  assert.equal(worldHoliday("TW", "2026-12-25"), true);
  assert.equal(holidayKnown("TW", "2026-12-25"), true);
  assert.equal(worldHoliday("TW", "2025-12-25"), null); // before the list's years
  assert.equal(holidayKnown("TW", "2025-12-25"), false);
  assert.equal(worldHoliday("NS", "2026-12-25"), true);
  assert.equal(worldHoliday("NS", "2027-01-26"), null); // NSE's list read covers 2026 only
});

test("half days close early; B3 opens late on Ash Wednesday", () => {
  assert.equal(worldHalfDay("L", "2026-12-24"), 12 * 60 + 30);
  assert.equal(worldHalfDay("HK", "2026-12-24"), 12 * 60);
  assert.equal(worldHalfDay("HK", "2027-02-05"), 12 * 60); // Lunar New Year's Eve 2027 (Friday)
  assert.equal(worldHalfDay("L", "2026-12-23"), null);
  // London on Christmas Eve 2026: open at 12:00, shut at 13:00 local (UTC in winter).
  assert.equal(worldOpen("L", at("2026-12-24T12:00:00Z")), true);
  assert.equal(worldOpen("L", at("2026-12-24T13:00:00Z")), false);
  // B3 on Ash Wednesday 2027 (Feb 10): shut at 11:00, open at 14:00 São Paulo time (UTC-3).
  assert.equal(worldOpen("SA", at("2027-02-10T14:00:00Z")), false);
  assert.equal(worldOpen("SA", at("2027-02-10T17:00:00Z")), true);
});

test("sessions: hours, lunch breaks, weekends", () => {
  assert.equal(worldOpen("T", at("2026-12-08T01:00:00Z")), true); // 10:00 Tokyo, Tuesday
  assert.equal(worldOpen("T", at("2026-12-08T02:45:00Z")), false); // 11:45, lunch
  assert.equal(worldOpen("T", at("2026-12-08T06:35:00Z")), false); // 15:35, after the close
  assert.equal(worldOpen("HK", at("2026-12-08T04:30:00Z")), false); // 12:30 Hong Kong, lunch
  assert.equal(worldOpen("HK", at("2026-12-08T06:00:00Z")), true);
  assert.equal(worldOpen("DE", at("2026-12-12T10:00:00Z")), false); // Saturday
  assert.equal(worldOpen("NS", at("2026-12-08T04:00:00Z")), true); // 09:30 Mumbai
  // The last trading moment before Tokyo's Coming of Age Day 2027 is Friday's close, 15:30 JST = 06:30 UTC.
  assert.equal(worldLastTradingMoment("T", at("2027-01-11T02:00:00Z")), at("2027-01-08T06:30:00Z"));
});

test("a world listing reads closed on its exchange's holiday, and a 20-minute-old print in session is on time", () => {
  const friday = at("2027-01-08T06:20:00Z");
  assert.equal(priceAge(friday, "equity", at("2027-01-11T02:00:00Z"), "7203.T").state, "closed");
  assert.equal(priceAge(at("2026-12-08T00:40:00Z"), "equity", at("2026-12-08T01:00:00Z"), "7203.T").state, "recent");
  assert.equal(priceAge(at("2026-12-08T00:10:00Z"), "equity", at("2026-12-08T01:00:00Z"), "7203.T").state, "late");
  // Hong Kong on Christmas Day 2026: the last print from Christmas Eve's half day is "closed", not late.
  assert.equal(priceAge(at("2026-12-24T03:55:00Z"), "equity", at("2026-12-25T03:00:00Z"), "0700.HK").state, "closed");
  // The cash index of a holiday exchange skips the holiday too.
  assert.equal(priceAge(friday, "futures", at("2027-01-11T02:00:00Z"), "^N225").state, "closed");
  // US rows are judged as before.
  assert.equal(priceAge(at("2026-12-08T20:59:00Z"), "equity", at("2026-12-08T23:00:00Z"), "AAPL").state, "closed");
});

test("rows say what currency and what delay", () => {
  assert.equal(listingCurrency("BP.L"), "GBp");
  assert.equal(listingCurrency("RY.TO"), "CAD");
  assert.equal(listingCurrency("7203.T"), "JPY");
  assert.equal(listingCurrency("AAPL"), null);
  assert.equal(listingCurrency("BRK-B"), null);
  assert.equal(listingCurrency("^FTSE"), null);
  assert.equal(exchangeOfListing("ITUB4.SA")?.city, "São Paulo");
  assert.equal(exchangeDelayed("equity", "BP.L"), true);
  assert.equal(exchangeDelayed("equity", "RY.TO"), false);
  assert.equal(exchangeDelayed("equity", "AAPL"), false);
  const st = rowStatus({ asOf: at("2026-12-08T00:40:00Z"), kind: "equity", symbol: "7203.T", live: false, streamed: true, now: at("2026-12-08T01:00:00Z") });
  assert.match(st.text, /^Delayed by the exchange/);
  assert.match(worldPageNote("BP.L") ?? "", /pence/);
  assert.equal(worldPageNote("AAPL"), null);
});

test("the world list: every exchange read, every row unique and on a known exchange, refusals recorded", () => {
  const ids = WORLD_LISTINGS.map((r) => r[0]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [id, name, code] of WORLD_LISTINGS) {
    assert.ok(WORLD_EXCHANGES[code], `${id} exchange ${code}`);
    assert.ok(id.endsWith(`.${code}`), `${id} suffix`);
    assert.ok(name.trim().length > 1, `${id} name`);
  }
  for (const code of ["L", "DE", "SW", "T", "HK", "TW", "AX", "TO", "NS", "SA"]) {
    assert.ok(WORLD_LISTINGS.some((r) => r[2] === code), `listings for ${code}`);
    assert.ok(WORLD_BUILD_NOTES[code]?.kept > 0, `notes for ${code}`);
  }
  assert.match(WORLD_REFUSED.KS, /403/);
  assert.match(WORLD_REFUSED.PA, /encrypted/);
  const items = worldListingItems(new Set(CANADA_TSX.map((c) => c.symbol)));
  assert.ok(!items.some((i) => CANADA_TSX.some((c) => c.symbol === i.id)), "Toronto rows already on the board are not repeated");
  const bp = items.find((i) => i.id === "BP.L");
  if (bp) {
    assert.match(bp.name, /London, GBp/);
    assert.equal(bp.group, "United Kingdom: London (prices in GBp)");
  }
});

test("the audit's wider sample: one per world exchange and per US exchange, deterministic, at most 20", () => {
  const dir: DirectoryTuple[] = [["AAPL", "Apple", "Q", "s", 0], ["MSFT", "Microsoft", "Q", "s", 0], ["BRK.B", "Berkshire", "N", "s", 0], ["IBM", "IBM", "N", "s", 0], ["SPY", "SPDR S&P 500", "P", "f", 1], ["ABR$D", "Arbor pref", "N", "p", 0], ["CBOE", "Cboe", "Z", "s", 0]];
  const a = wideAuditSample("2026-12-08", dir);
  assert.deepEqual(a, wideAuditSample("2026-12-08", dir));
  assert.ok(a.length <= 20);
  assert.equal(worldAuditSample("2026-12-08").length, Object.keys(WORLD_EXCHANGES).length);
  assert.ok(a.includes("SPY"));
  assert.ok(!a.some((s) => s.includes("$")));
  assert.ok(a.some((s) => s === "BRK-B" || s === "IBM"));
  assert.notDeepEqual(worldAuditSample("2026-12-08"), worldAuditSample("2026-12-09"));
});

test("the audit's session check: late in session is a miss; a trade on a day the calendar calls shut is a calendar miss", () => {
  const now = at("2026-12-08T01:00:00Z");
  assert.equal(checkSessionLabel({ id: "7203.T", kind: "equity", price: 3400, prevClose: 3480, asOf: at("2026-12-08T00:40:00Z") }, now).ok, true);
  assert.equal(checkSessionLabel({ id: "7203.T", kind: "equity", price: 3400, prevClose: 3480, asOf: at("2026-12-07T06:20:00Z") }, now).ok, false);
  // Coming of Age Day 2027: a Tokyo trade at 10:30 that morning means the calendar is wrong.
  const miss = checkSessionLabel({ id: "7203.T", kind: "equity", price: 3400, prevClose: 3480, asOf: at("2027-01-11T01:30:00Z") }, at("2027-01-11T02:30:00Z"));
  assert.equal(miss.ok, false);
  assert.equal(miss.check, "calendar");
});

test("coins added from Coinbase and Kraken: none already on the board, no dollar or euro pegs, Kraken kept off the Coinbase socket", () => {
  const board = new Set([...ORIGINAL_COIN_IDS, ...ADDED_COINS.map((c) => c.symbol)]);
  for (const c of MORE_COIN_ITEMS) assert.ok(!board.has(c.symbol), `${c.symbol} was on the board already`);
  const ids = MORE_COIN_ITEMS.map((c) => c.symbol);
  assert.equal(new Set(ids).size, ids.length);
  for (const peg of ["USDC-USD", "USDT-USD", "USDG-USD", "EURC-USD", "PYUSD-USD", "DAI-USD"]) assert.ok(!ids.includes(peg), `${peg} is a pegged coin`);
  for (const [id] of MORE_COINBASE_COINS) assert.ok(COINBASE_ONLY_COINS.has(id), `${id} reads Coinbase's candles`);
  for (const [id] of KRAKEN_COINS) {
    assert.ok(isKrakenCoin(id));
    assert.ok(!COINBASE_ONLY_COINS.has(id));
    assert.ok(KRAKEN_PAIRS.get(id)?.pair);
  }
  assert.equal(isKrakenCoin("BTC-USD"), false);
  const kraken = KRAKEN_COINS[0]?.[0] ?? "XMR-USD";
  const list = boardWatchList([{ id: "BTC-USD", kind: "crypto" }, { id: kraken, kind: "crypto", venue: "kraken" }, { id: "AAPL", kind: "equity", feed: "AAPL" }]);
  // Kraken-only coins are watched too; the stream client routes them to Kraken's socket.
  assert.deepEqual(list.coins, ["BTC-USD", kraken]);
});
