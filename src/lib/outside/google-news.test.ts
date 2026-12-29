// media5: the shared Google News reader. Pure rules here; the database side in google-news.server.test.ts.
//   node --experimental-strip-types --test src/lib/outside/google-news.test.ts src/lib/outside/google-news.server.test.ts
import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFeed } from "../bet-media.ts";
import { parseGoogleEvent } from "../bet-media/search.server.ts";
import { GN_CAPS, GN_FEWER, GN_OFF_UNTIL, GN_RESUME_FLOOR, GN_SHARES, afterRefusal, capsNow, compactFeed, feedOf, gnKind, gnPeriods, gnStatusLine, queryKey, resumesAt, searchUrl } from "./google-news.ts";

const RAW = `<?xml version="1.0"?><rss><channel>
<item><title>Fed holds rates &amp; signals patience - Example Wire</title><link>https://news.google.com/rss/articles/abc?oc=5&amp;x=1</link><pubDate>Mon, 14 Dec 2026 12:00:00 GMT</pubDate><source url="https://wire.example">Example Wire</source></item>
<item><title>No link here</title><pubDate>Mon, 14 Dec 2026 12:00:00 GMT</pubDate></item>
<item><title>Bills name a new starter - Sports Daily</title><link>https://news.google.com/rss/articles/def</link><pubDate>Mon, 14 Dec 2026 13:00:00 GMT</pubDate><source url="https://sports.example">Sports Daily</source></item>
</channel></rss>`;

test("the shares add up to the day's cap; the question box reads the cache only", () => {
  assert.equal(Object.values(GN_SHARES).reduce((a, b) => a + b, 0), GN_CAPS.perDay);
  assert.equal(GN_SHARES["bet-media"], 0);
  assert.equal(GN_SHARES.events, 0, "bet questions have three other search readers");
  assert.ok(GN_CAPS.perDay <= 12 && GN_CAPS.perHour === 1, "never more than before the refusal of 2026-12-22 (48 a day, 4 an hour)");
  for (const c of [GN_CAPS, GN_FEWER]) assert.equal((24 * 60) / c.gapMinutes, c.perDay, "the slots spread the day's searches");
});

const HOUR = 3_600_000;
const D = 86_400_000;
const at = (iso: string) => Date.parse(iso);
const rate = { status: 429, why: "answered 429", kind: "rate" as const };

test("the pause is never earlier than the floor, and a stored pause keeps its own end", () => {
  assert.equal(GN_RESUME_FLOOR, at("2026-12-15T00:00:00Z"));
  assert.equal(resumesAt(null), GN_RESUME_FLOOR);
  assert.equal(resumesAt({ pausedUntil: "2026-12-10T00:00:00Z" }), GN_RESUME_FLOOR);
  assert.equal(resumesAt({}, "2026-12-20T00:00:00.000Z"), at("2026-12-20T00:00:00Z"));
  // The pause running when weak48 was written: nothing here shortens it.
  assert.equal(resumesAt({ pausedUntil: "2027-01-05T19:07:23.533Z", refusals: 2 }), at("2027-01-05T19:07:23.533Z"));
  assert.equal(afterRefusal({ pausedUntil: "2027-06-01T00:00:00Z" }, at("2026-12-16T10:00:00Z"), rate).pausedUntil, "2027-06-01T00:00:00.000Z");
});

test("a plain rate limit waits what the host asks, else an hour, doubling to a day; then half the searches for a week", () => {
  let now = at("2027-01-06T10:00:00Z");
  let s = afterRefusal({ refusals: 2 }, now, rate);
  assert.equal(at(s.pausedUntil!) - now, HOUR);
  assert.equal(at(s.fewerUntil!) - at(s.pausedUntil!), 7 * D);
  for (const h of [2, 4, 8, 16, 24, 24]) {
    now = at(s.pausedUntil!) + 1;
    s = afterRefusal(s, now, rate);
    assert.equal(at(s.pausedUntil!) - now, h * HOUR);
  }
  assert.equal(at(afterRefusal({}, now, { ...rate, retryAfterMs: 90_000 }).pausedUntil!) - now, 90_000, "what it asks");
  assert.equal(at(afterRefusal({ rateRun: 2 }, now, { ...rate, retryAfterMs: 90_000 }).pausedUntil!) - now, 4 * HOUR, "a third in a row is not answered with 90 seconds");
  assert.equal(at(afterRefusal({}, now, { ...rate, retryAfterMs: 3 * D }).pausedUntil!) - now, 3 * D, "a longer wait is obeyed too");
  assert.equal(capsNow(s, now).caps, GN_FEWER);
  assert.deepEqual((["events", "supply-shock", "nfl", "bet-media"] as const).map(capsNow(s, now).share), [0, 3, 3, 0]);
  assert.equal(capsNow(s, at(s.fewerUntil!)).caps, GN_CAPS);
});

test("a bot check or a 451 turns the host off, whatever its status, and no date brings it back; other refusals keep 7, 14, 28 days", () => {
  assert.equal(gnKind({ status: 429, body: "Too many requests" }), "rate");
  assert.equal(gnKind({ status: 429, body: "Our systems have detected unusual traffic from your computer network" }), "bot");
  assert.equal(gnKind({ status: 302, location: "https://www.google.com/sorry/index?continue=x" }), "bot");
  assert.equal(gnKind({ status: 403, challenge: true }), "bot");
  assert.equal(gnKind({ status: 451 }), "bot");
  assert.equal(gnKind({ status: 403, body: "Forbidden" }), "other");
  const now = at("2027-01-06T10:00:00Z");
  const off = afterRefusal({}, now, { status: 429, why: "answered 429, a bot check", kind: "bot", retryAfterMs: 1000 });
  assert.equal(off.off, true);
  assert.equal(resumesAt(off), GN_OFF_UNTIL);
  assert.equal(resumesAt(afterRefusal(off, now, rate)), GN_OFF_UNTIL, "a later rate limit does not lift it");
  const other = { status: 403, why: "answered 403", kind: "other" as const };
  assert.deepEqual([0, 1, 2, 3].map((refusals) => (at(afterRefusal({ refusals }, now, other).pausedUntil!) - now) / D), [7, 14, 28, 28]);
});

test("one key per search whatever the spelling; the address is Google's RSS search", () => {
  assert.equal(queryKey("  Fed  Rates ", 14), queryKey("fed rates", 14));
  assert.notEqual(queryKey("fed rates", 14), queryKey("fed rates", 3));
  assert.equal(searchUrl("fed rates", 14), "https://news.google.com/rss/search?q=fed%20rates%20when%3A14d&hl=en-US&gl=US&ceid=US:en");
  assert.deepEqual(gnPeriods(Date.parse("2026-12-15T11:07:30Z")), { day: "2026-12-15", hour: "2026-12-15T11", slot: "2026-12-15T10:00" });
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
  const line = gnStatusLine({ resumesAt: "2026-12-15T00:00:00.000Z", paused: true, why: "answered 429 on 2026-12-08", refusals: 0, usedToday: 0, capDay: 48, usedHour: 0, capHour: 4, byCaller: [{ caller: "events", used: 0, share: 0 }, { caller: "nfl", used: 0, share: 14 }], lastAsk: null, lastStatus: null, lastOk: null, cached: 0 });
  assert.match(line, /^Paused until 2026-12-15 00:00 UTC \(answered 429 on 2026-12-08\)\. Used 0 of 48 today \(UTC\), 0 of 4 this hour/);
  assert.match(line, /bet questions \(cache only\) 0 of 0, NFL role news 0 of 14/);
  assert.match(gnStatusLine({ resumesAt: "9999-01-01T00:00:00.000Z", paused: true, off: true, why: "answered 429, a bot check", refusals: 1, usedToday: 0, capDay: 12, usedHour: 0, capHour: 1, byCaller: [], lastAsk: null, lastStatus: null, lastOk: null, cached: 0 }), /^Off until the integrator lifts it \(answered 429, a bot check\)\./);
});
