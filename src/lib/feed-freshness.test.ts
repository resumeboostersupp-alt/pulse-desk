// Market hours, freshness states and keep lengths by kind. Pure.
//
//   node --experimental-strip-types --test src/lib/feed-freshness.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastTradingMoment, nyMoment, nyTime, priceAge, quoteKeepMs, sessionKeepMs, spanText, tradingNow } from "./feed-freshness.ts";

// 2026-12-04 is a Friday; New York is on standard time (UTC-5).
const at = (iso: string) => Date.parse(iso);
const FRI_1500_ET = at("2026-12-04T20:00:00Z");
const SAT_0840_ET = at("2026-12-05T13:40:00Z");

test("trading hours by kind: stocks in the session, currencies Sunday 17:00 to Friday 17:00, futures with a daily break", () => {
  assert.equal(tradingNow("equity", FRI_1500_ET), true);
  assert.equal(tradingNow("equity", at("2026-12-04T22:00:00Z")), false); // 17:00 ET
  assert.equal(tradingNow("equity", at("2026-12-25T16:00:00Z")), false); // Christmas
  assert.equal(tradingNow("crypto", SAT_0840_ET), true);
  assert.equal(tradingNow("fx", SAT_0840_ET), false);
  assert.equal(tradingNow("fx", at("2026-12-06T22:30:00Z")), true); // Sunday 17:30 ET
  assert.equal(tradingNow("fx", at("2026-12-04T21:59:00Z")), true); // Friday 16:59 ET
  assert.equal(tradingNow("futures", at("2026-12-06T22:30:00Z")), false); // Sunday 17:30 ET, before 18:00
  assert.equal(tradingNow("futures", at("2026-12-07T22:30:00Z")), false); // Monday 17:30 ET, the daily break
  assert.equal(tradingNow("futures", at("2026-12-07T23:30:00Z")), true);
});

test("the last trading moment: Friday's close for stocks on a Saturday, Friday 17:00 ET for currencies", () => {
  assert.equal(lastTradingMoment("equity", SAT_0840_ET), at("2026-12-04T21:00:00Z"));
  assert.equal(lastTradingMoment("fx", SAT_0840_ET), at("2026-12-04T22:00:00Z"));
  assert.equal(lastTradingMoment("crypto", SAT_0840_ET), SAT_0840_ET);
  // A half day (the day after Thanksgiving 2026 is November 27) closes at 13:00 ET.
  assert.equal(lastTradingMoment("equity", at("2026-11-27T20:00:00Z")), at("2026-11-27T18:00:00Z"));
  // Daylight saving: 9:30 ET in July is 13:30Z.
  assert.equal(nyMoment("2026-07-01", 9 * 60 + 30), at("2026-07-01T13:30:00Z"));
});

test("price age: live, recent, late while open; closed with the last print; late across a closed market; unknown", () => {
  assert.equal(priceAge(FRI_1500_ET - 60_000, "equity", FRI_1500_ET).state, "live");
  assert.equal(priceAge(FRI_1500_ET - 10 * 60_000, "equity", FRI_1500_ET).state, "recent");
  const late = priceAge(FRI_1500_ET - 45 * 60_000, "equity", FRI_1500_ET);
  assert.equal(late.state, "late");
  assert.match(late.text, /Last trade 45 minutes ago, later than the 20 minutes expected/);
  // Saturday: Friday's 16:00 print is the right one.
  assert.equal(priceAge(at("2026-12-04T21:00:00Z"), "equity", SAT_0840_ET).state, "closed");
  // Saturday: Thursday's print is not.
  assert.equal(priceAge(at("2026-12-03T21:00:00Z"), "equity", SAT_0840_ET).state, "late");
  // Futures are allowed their exchange delay.
  assert.equal(priceAge(FRI_1500_ET - 25 * 60_000, "futures", FRI_1500_ET).state, "recent");
  assert.equal(priceAge(null, "fx", FRI_1500_ET).state, "unknown");
  assert.equal(priceAge(0, "fx", FRI_1500_ET).state, "unknown");
  for (const a of [priceAge(null, "equity", FRI_1500_ET), late]) assert.doesNotMatch(a.text, /NaN|undefined|Invalid/);
});

test("keep lengths: a minute while the market trades, ten minutes while shut; session keeps follow the NYSE session", () => {
  assert.equal(quoteKeepMs("equity", FRI_1500_ET), 60_000);
  assert.equal(quoteKeepMs("equity", SAT_0840_ET), 600_000);
  assert.equal(quoteKeepMs("crypto", SAT_0840_ET), 60_000);
  assert.equal(sessionKeepMs(FRI_1500_ET, 1, 2), 1);
  assert.equal(sessionKeepMs(SAT_0840_ET, 1, 2), 2);
});

test("New York clock labels and spans", () => {
  assert.equal(nyTime(FRI_1500_ET, FRI_1500_ET + 60_000), "3:00 PM ET");
  assert.equal(nyTime(FRI_1500_ET, SAT_0840_ET), "Dec 4, 3:00 PM ET");
  assert.equal(nyTime(null), "–");
  assert.equal(nyTime(0), "–");
  assert.equal(spanText(30_000), "under a minute");
  assert.equal(spanText(3 * 3600_000), "3 hours");
  assert.equal(spanText(3 * 86400_000), "3 days");
});

test("world indexes are judged by their own exchange's session, not by US futures hours (2026-12-06 fix)", async () => {
  const { INDEX_SESSIONS, indexTradingNow } = await import("./feed-freshness.ts");
  const { WORLD_INDEXES } = await import("./market-lists.ts");
  const sat = Date.parse("2026-12-06T17:35:00Z"); // a Sunday
  // Every listed index has a session in the table, in the list's own time zone (the VIX is kept on New York's clock).
  for (const w of WORLD_INDEXES.filter((x) => x.id !== "^VIX")) assert.equal(INDEX_SESSIONS[w.id]?.tz, w.tz, w.id);
  assert.ok(INDEX_SESSIONS["^VIX"] && INDEX_SESSIONS["^TNX"]);
  // Corn's Friday close (13:20 Chicago = 19:20 UTC) read on Sunday is closed; it reopens Sunday 19:00 Chicago.
  assert.equal(priceAge(Date.parse("2026-12-04T19:20:00Z"), "futures", sat, "ZC=F").state, "closed");
  assert.equal(indexTradingNow(INDEX_SESSIONS["ZC=F"], Date.parse("2026-12-07T01:30:00Z")), true, "Sunday evening session");
  assert.equal(indexTradingNow(INDEX_SESSIONS["ZC=F"], Date.parse("2026-12-08T14:00:00Z")), false, "the 07:45 to 08:30 break");
  assert.equal(priceAge(Date.parse("2026-12-04T19:30:00Z"), "futures", sat, "CT=F").state, "closed");
  assert.equal(priceAge(Date.parse("2026-12-04T20:00:00Z"), "futures", sat, "^TNX").state, "closed");
  // Sunday 2026-12-06 17:35 UTC: Sydney's Friday close print (05:10 UTC Friday) and Amsterdam's (16:35 UTC Friday) are closed, not late.
  assert.equal(priceAge(Date.parse("2026-12-04T05:10:00Z"), "futures", sat, "^AXJO").state, "closed");
  assert.equal(priceAge(Date.parse("2026-12-04T16:35:00Z"), "futures", sat, "^AEX").state, "closed");
  // Without the symbol the old rule still applies (futures stop Friday 17:00 New York), so Sydney's print reads late.
  assert.equal(priceAge(Date.parse("2026-12-04T05:10:00Z"), "futures", sat).state, "late");
  // A weekday at 15:00 New York (20:00 UTC): Sydney's last print from its 05:10 UTC close is closed, not late.
  const wed = Date.parse("2026-12-09T20:00:00Z");
  assert.equal(priceAge(Date.parse("2026-12-09T05:10:00Z"), "futures", wed, "^AXJO").state, "closed");
  // A print from the day before the last session is still late.
  assert.equal(priceAge(Date.parse("2026-12-08T05:10:00Z"), "futures", wed, "^AXJO").state, "late");
  // In session, an hour-old print is late; Tokyo's lunch break is not trading.
  const amsOpen = Date.parse("2026-12-09T13:00:00Z");
  assert.equal(priceAge(amsOpen - 3600_000, "futures", amsOpen, "^AEX").state, "late");
  assert.equal(indexTradingNow(INDEX_SESSIONS["^N225"], Date.parse("2026-12-09T02:45:00Z")), false);
  assert.equal(indexTradingNow(INDEX_SESSIONS["^N225"], Date.parse("2026-12-09T01:00:00Z")), true);
});

test("thin currency pairs: any currency outside the liquid set", async () => {
  const { thinFxPair } = await import("./feed-freshness.ts");
  for (const s of ["EUR", "EUR/USD", "EURGBP", "USDMXN", "JPY=X", "CNH"]) assert.equal(thinFxPair(s), false, s);
  for (const s of ["AFN", "ALL", "USDAMD", "EUR/NGN", "KZT"]) assert.equal(thinFxPair(s), true, s);
  assert.equal(thinFxPair(""), false);
  assert.equal(thinFxPair(null), false);
});
