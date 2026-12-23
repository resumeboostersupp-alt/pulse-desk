// media5: the shared Google News reader. Pure rules here; the database side in google-news.server.test.ts.
//   node --experimental-strip-types --test src/lib/outside/google-news.test.ts src/lib/outside/google-news.server.test.ts
import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFeed } from "../bet-media.ts";
import { parseGoogleEvent } from "../bet-media/search.server.ts";
import { GN_CAPS, GN_RESUME_FLOOR, GN_SHARES, afterRefusal, compactFeed, feedOf, gnPeriods, gnStatusLine, queryKey, resumesAt, searchUrl } from "./google-news.ts";

const RAW = `<?xml version="1.0"?><rss><channel>
<item><title>Fed holds rates &amp; signals patience - Example Wire</title><link>https://news.google.com/rss/articles/abc?oc=5&amp;x=1</link><pubDate>Mon, 14 Dec 2026 12:00:00 GMT</pubDate><source url="https://wire.example">Example Wire</source></item>
<item><title>No link here</title><pubDate>Mon, 14 Dec 2026 12:00:00 GMT</pubDate></item>
<item><title>Bills name a new starter - Sports Daily</title><link>https://news.google.com/rss/articles/def</link><pubDate>Mon, 14 Dec 2026 13:00:00 GMT</pubDate><source url="https://sports.example">Sports Daily</source></item>
</channel></rss>`;

test("the shares add up to the day's cap; the question box reads the cache only", () => {
  assert.equal(Object.values(GN_SHARES).reduce((a, b) => a + b, 0), GN_CAPS.perDay);
  assert.equal(GN_SHARES["bet-media"], 0);
  assert.ok(GN_CAPS.perHour * 24 >= GN_CAPS.perDay && GN_CAPS.perHour <= 60 / GN_CAPS.gapMinutes);
});

test("the pause is never earlier than the floor after the original 429, and each refusal lengthens it", () => {
  assert.equal(GN_RESUME_FLOOR, Date.parse("2026-12-15T00:00:00Z"));
  assert.equal(resumesAt(null), GN_RESUME_FLOOR);
  // A stored pause that ends before the floor does not shorten it.
  assert.equal(resumesAt({ pausedUntil: "2026-12-10T00:00:00Z" }), GN_RESUME_FLOOR);
  assert.equal(resumesAt({}, "2026-12-20T00:00:00.000Z"), Date.parse("2026-12-20T00:00:00Z"));
  const now = Date.parse("2026-12-16T10:00:00Z");
  const one = afterRefusal({}, now, 429, "answered 429");
  assert.equal(one.pausedUntil, "2026-12-23T10:00:00.000Z");
  assert.equal(one.refusals, 1);
  const two = afterRefusal(one, Date.parse("2026-12-24T10:00:00Z"), 429, "answered 429");
  assert.equal(two.pausedUntil, "2027-01-07T10:00:00.000Z");
  const three = afterRefusal(two, Date.parse("2027-01-08T10:00:00Z"), 403, "answered 403");
  const four = afterRefusal(three, Date.parse("2027-02-06T10:00:00Z"), 403, "answered 403");
  assert.equal(Date.parse(three.pausedUntil!) - Date.parse("2027-01-08T10:00:00Z"), 28 * 86_400_000);
  assert.equal(Date.parse(four.pausedUntil!) - Date.parse("2027-02-06T10:00:00Z"), 28 * 86_400_000, "the ladder stops at 28 days");
  // A refusal while a longer pause stands never shortens it.
  const long = afterRefusal({ pausedUntil: "2027-06-01T00:00:00Z" }, now, 429, "answered 429");
  assert.equal(long.pausedUntil, "2027-06-01T00:00:00.000Z");
});

test("one key per search whatever the spelling; the address is Google's RSS search", () => {
  assert.equal(queryKey("  Fed  Rates ", 14), queryKey("fed rates", 14));
  assert.notEqual(queryKey("fed rates", 14), queryKey("fed rates", 3));
  assert.equal(searchUrl("fed rates", 14), "https://news.google.com/rss/search?q=fed%20rates%20when%3A14d&hl=en-US&gl=US&ceid=US:en");
  assert.deepEqual(gnPeriods(Date.parse("2026-12-15T10:07:30Z")), { day: "2026-12-15", hour: "2026-12-15T10", slot: "2026-12-15T10:05" });
});

test("a kept copy reads the same through every caller's parser as the host's own feed", () => {
  const items = compactFeed(RAW);
  assert.deepEqual(items, [
    { t: "Fed holds rates & signals patience", u: "https://news.google.com/rss/articles/abc?oc=5&x=1", o: "Example Wire", p: "2026-12-14T12:00:00.000Z" },
    { t: "Bills name a new starter", u: "https://news.google.com/rss/articles/def", o: "Sports Daily", p: "2026-12-14T13:00:00.000Z" },
  ]);
  const copy = feedOf(items);
  assert.deepEqual(parseFeed(copy), parseFeed(RAW));
  const now = Date.parse("2026-12-14T15:00:00Z");
  assert.deepEqual(parseGoogleEvent(copy, now), parseGoogleEvent(RAW, now));
  assert.equal(compactFeed(RAW, 1).length, 1);
});

test("the Data status line says when it resumes, what was used of the caps and each caller's share", () => {
  const line = gnStatusLine({ resumesAt: "2026-12-15T00:00:00.000Z", paused: true, why: "answered 429 on 2026-12-08", refusals: 0, usedToday: 0, capDay: 48, usedHour: 0, capHour: 4, byCaller: [{ caller: "events", used: 0, share: 20 }, { caller: "nfl", used: 0, share: 14 }], lastAsk: null, lastStatus: null, lastOk: null, cached: 0 });
  assert.match(line, /^Paused until 2026-12-15 00:00 UTC \(answered 429 on 2026-12-08\)\. Used 0 of 48 today \(UTC\), 0 of 4 this hour/);
  assert.match(line, /bet questions 0 of 20, NFL role news 0 of 14/);
});
