import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPostReads,
  findTracking,
  hourlyCounts,
  matchPostQuestion,
  parseCountRange,
  parsePostTimes,
  parseStats,
  parseUsers,
  rangeShares,
  rangesOf,
  rollingTotals,
  sameHourTotals,
} from "./post-counter.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from xtracker.polymarket.com/api/users (2026-12-02T02:21Z): two accounts, their open windows.
const USERS = {
  success: true,
  data: [
    {
      handle: "realDonaldTrump", name: "Donald J. Trump", platform: "TRUTH_SOCIAL", lastSync: "2026-12-02T02:20:35.887Z", lastSyncError: null, createdAt: "2026-01-21T16:44:31.437Z",
      trackings: [
        { id: "fa95cbc5-46f1-4121-9131-76f2e834d0c0", title: "Donald Trump # Truth Social posts December 1 - December 8, 2026?", startDate: "2026-12-01T17:00:00.000Z", endDate: "2026-12-08T16:59:59.000Z", isActive: true, postCount: 5 },
      ],
    },
    {
      handle: "elonmusk", name: "Elon Musk", platform: "X", lastSync: "2026-12-02T01:15:51.184Z", lastSyncError: "2026-12-02T02:20:45.929Z", createdAt: "2025-11-18T16:43:48.609Z",
      trackings: [
        { id: "94475ec5-452c-4520-998f-00e9d2d5f6a6", title: "Elon Musk # tweets in December 2026?", startDate: "2026-12-01T05:00:00.000Z", endDate: "2027-01-01T04:59:59.000Z", isActive: true, postCount: 40 },
        { id: "fb558ed7-ef07-49df-b14c-ccf5430a51f7", title: "Elon Musk # tweets December 4 - December 11, 2026?", startDate: "2026-12-04T17:00:00.000Z", endDate: "2026-12-11T16:59:59.000Z", isActive: true, postCount: 0 },
        { id: "1cdeb232-b713-4746-bbeb-f55432c80a64", title: "Elon Musk # tweets November 27 - December 4, 2026?", startDate: "2026-11-27T17:00:00.000Z", endDate: "2026-12-04T16:59:59.000Z", isActive: true, postCount: 249 },
        { id: "a7cb5849-064e-4474-91d7-f566be129a58", title: "Elon Musk # tweets November 30 - December 2, 2026?", startDate: "2026-11-30T17:00:00.000Z", endDate: "2026-12-02T16:59:59.000Z", isActive: true, postCount: 48 },
      ],
    },
  ],
};

// Trimmed from /api/trackings/1cdeb232-...?includeStats=true at the same time (hourly "daily" list cut to two rows).
const STATS = { success: true, data: { id: "1cdeb232-b713-4746-bbeb-f55432c80a64", stats: { total: 249, cumulative: 249, pace: 349, percentComplete: 71, daysElapsed: 5, daysRemaining: 3, daysTotal: 7, isComplete: false, daily: [{ date: "2026-11-27T17:00:00.000Z", count: 1, cumulative: 1 }, { date: "2026-11-27T18:00:00.000Z", count: 9, cumulative: 10 }] } } };

// @elonmusk's counted posts per hour over the 28 days to 2026-12-02T02:20Z, binned from
// /api/users/elonmusk/posts?startDate=2026-11-04T00:00:00.000Z&endDate=2026-12-02T03:00:00.000Z (1,178 posts).
const HOURLY: number[] = [0,0,0,3,0,4,1,0,0,0,0,0,10,0,1,5,3,0,1,0,0,0,0,0,0,0,0,1,0,6,0,0,0,0,0,0,1,0,8,1,0,6,2,0,0,0,0,0,0,0,2,3,15,1,5,2,0,0,1,0,0,12,0,1,0,7,5,3,1,8,3,5,0,1,1,0,4,4,4,0,0,0,0,0,0,0,8,4,6,1,0,2,0,0,0,0,0,0,0,4,0,0,0,0,0,0,5,2,0,3,3,1,0,0,0,1,0,1,2,0,5,3,0,0,5,1,1,9,4,0,0,3,6,13,0,0,0,0,0,2,0,0,0,1,9,2,0,0,0,0,1,1,3,0,0,0,0,0,1,0,0,1,2,1,0,1,0,0,0,0,0,0,0,0,5,0,0,0,0,0,0,0,2,1,5,0,1,1,0,0,0,2,0,1,5,7,1,0,2,0,0,0,0,0,0,1,1,0,0,0,1,0,1,0,0,0,0,0,0,14,0,0,0,1,0,0,0,4,4,4,0,0,5,5,1,1,0,3,0,4,2,1,0,1,18,1,0,0,0,0,0,6,7,7,6,2,0,3,2,2,5,8,8,0,3,0,0,0,0,13,1,1,0,0,0,0,0,0,0,0,4,0,4,0,3,6,2,10,7,3,2,1,4,1,0,0,0,0,0,0,2,0,0,0,4,2,2,3,0,3,5,12,0,0,4,6,5,5,0,0,0,0,7,0,0,2,6,3,5,0,0,2,0,0,0,6,3,8,0,6,0,0,1,4,3,3,0,0,0,0,0,0,0,0,7,0,0,0,13,5,4,0,2,6,0,7,6,0,0,0,0,0,0,0,6,2,0,0,0,0,0,2,0,0,3,0,0,0,0,0,1,1,5,1,0,0,0,6,7,4,5,0,0,0,0,0,0,0,0,0,0,0,4,5,11,5,0,0,0,0,0,0,0,0,5,0,3,1,5,6,0,4,7,0,0,0,0,1,0,0,4,17,1,0,0,0,0,0,0,2,6,11,3,1,4,4,0,0,1,0,0,0,0,0,0,0,0,0,8,1,0,5,7,1,0,0,0,2,1,0,0,0,0,0,0,0,0,1,2,0,0,0,0,7,0,0,0,0,0,0,2,3,0,4,1,0,6,5,4,0,3,4,0,0,3,7,7,0,2,0,5,0,0,0,0,2,0,0,0,4,0,1,0,4,11,0,0,0,0,0,0,0,0,0,2,2,0,2,0,0,1,0,0,1,1,2,2,1,0,0,0,0,0,0,0,0,0,5,7,4,8,12,1,0,7,6,1,1,5,1,6,0,0,0,0,4,0,0,0,0,6,2,1,0,3,5,8,0,0,0,0,1,3,0,7,8,13,0,0,0,0,0,0,4,2,21,4,2,10,1,1,7,2,1,4,1,2,0,4,4,0,0,0,0,0,0,0,3,4,0,0,0,0,0,1,1,4,0,0,0,1,6,4,0,0,0,0,0,0,4,8,0,0,6,0,0,1,6,0,0,3,2];
const NOW = Date.parse("2026-12-02T02:20:00Z");
const TIMES = HOURLY.flatMap((n, k) => Array.from({ length: n }, (_, j) => NOW - 28 * 86_400_000 + k * 3_600_000 + (j + 1) * 1000));

const RULES = "This market will resolve according to the number of times Elon Musk (@elonmusk), posts on X from November 27 12:00 PM ET to December 4, 2026 12:00 PM ET. For the purposes of this market, only main feed posts, quote posts and reposts will count. Replies will NOT count towards the total - however, replies on the main feed such as https://x.com/elonmusk/status/1786073478711353576 will be counted by the tracker. Deleted posts will count as long as they remain available long enough to be captured by the tracker (~5 minutes). The resolution source for this market is the 'Post Counter' figure for posts found at https://xtracker.polymarket.com. Individual posts can be viewed by clicking \"Export Data\".";
// Prices as listed at the same time (Polymarket's mid price for "yes").
const PRICES: Array<[string, number]> = [["240-259", 0.0005], ["260-279", 0.0025], ["280-299", 0.028], ["300-319", 0.104], ["320-339", 0.205], ["340-359", 0.237], ["360-379", 0.1805], ["380-399", 0.1075], ["400-419", 0.0655], ["420-439", 0.032], ["440-459", 0.0165], ["460-479", 0.0045], ["480-499", 0.0025], ["500-519", 0.0015], ["520-539", 0.0005], ["540-559", 0.0005], ["560-579", 0.0005], ["580+", 0.0005]];
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Elon Musk # tweets November 27 - December 4, 2026?", category: "Tweet Markets", closesAt: "2026-12-04T17:00:00.000Z", rules: RULES,
  outcomes: PRICES.map(([label, price]) => ({ label, price })), ...over,
});

test("ranges parse and order", () => {
  assert.deepEqual(parseCountRange("<20"), { lo: 0, hi: 19 });
  assert.deepEqual(parseCountRange("20-39"), { lo: 20, hi: 39 });
  assert.deepEqual(parseCountRange("1,400+"), { lo: 1400, hi: Infinity });
  assert.deepEqual(parseCountRange("40–64"), { lo: 40, hi: 64 });
  assert.equal(parseCountRange("Yes"), null);
  assert.equal(parseCountRange("39-20"), null);
  assert.equal(rangesOf(q())?.length, 18);
  assert.equal(rangesOf(q({ outcomes: [{ label: "Yes", price: 0.5 }, { label: "No", price: 0.5 }] })), null);
  assert.equal(rangesOf(q({ outcomes: [{ label: "0-20", price: 0.5 }, { label: "20-40", price: 0.5 }] })), null, "overlapping ranges are refused");
});

test("post-count questions match and find their tracker window", () => {
  assert.deepEqual(matchPostQuestion(q()), { handle: "elonmusk" });
  const trump = { title: "Donald Trump # Truth Social posts December 1 - December 8, 2026?", rules: "This market will resolve according to the number of times Donald Trump (@realDonaldTrump), posts on Truth Social between December 1, 12:00 PM ET and December 8, 2026, 12:00 PM ET. The resolution source for this market is the \"Post Counter\" figure for posts found at https://xtracker.polymarket.com." };
  assert.deepEqual(matchPostQuestion(trump), { handle: "realDonaldTrump" });
  const users = parseUsers(USERS);
  assert.equal(users.length, 2);
  assert.equal(findTracking(users, q(), "elonmusk")?.tracking.id, "1cdeb232-b713-4746-bbeb-f55432c80a64");
  // A retitled question still finds its window by its close, when only one window ends then.
  assert.equal(findTracking(users, q({ title: "How many Elon tweets Nov 27 to Dec 4?" }), "elonmusk")?.tracking.id, "1cdeb232-b713-4746-bbeb-f55432c80a64");
  assert.equal(findTracking(users, q({ title: "Something else", closesAt: "2026-12-20T17:00:00Z" }), "elonmusk"), null);
  assert.equal(findTracking(users, q(), "someoneelse"), null);
  assert.equal(parseStats(STATS)?.total, 249);
  assert.equal(parseStats({ success: false }), null);
  assert.deepEqual(parsePostTimes({ success: true, data: [{ createdAt: "2026-12-02T02:11:00.000Z" }, { createdAt: "bad" }] }), [Date.parse("2026-12-02T02:11:00.000Z")]);
  assert.equal(parsePostTimes({ error: "x" }), null);
});

test("questions that must not match", () => {
  for (const over of [
    { title: "Will Elon Musk tweet about Dogecoin in December?", rules: "Resolves Yes if @elonmusk posts about Dogecoin. Resolution source: X." },
    { title: "Elon Musk # tweets November 27 - December 4, 2026?", rules: "Resolves on X's own count for (@elonmusk)." },
    { title: "Elon Musk followers on December 31?", rules: "Resolves per the follower count shown for (@elonmusk) on xtracker.polymarket.com Post Counter." },
    { title: "What will Trump say in his Truth Social posts this week?", rules: "Resolves per the Post Counter at xtracker.polymarket.com for (@realDonaldTrump)." },
    { title: "Elon Musk # tweets November 27 - December 4, 2026?", rules: "The resolution source is the Post Counter at https://xtracker.polymarket.com." },
  ]) assert.equal(matchPostQuestion(q(over)), null, over.title + " / " + over.rules);
});

test("hourly bins and rolling totals", () => {
  const bins = hourlyCounts(TIMES, NOW);
  assert.equal(bins.length, 672);
  assert.deepEqual(bins, HOURLY);
  assert.deepEqual(rollingTotals([1, 2, 3, 4], 2), [3, 5, 7]);
  assert.deepEqual(rollingTotals([1, 2], 3), []);
  // 48 hourly bins: the 2-hour runs that start 24 and 48 hours before the end; only one 30-hour run fits.
  const two = Array.from({ length: 48 }, (_, i) => i);
  assert.deepEqual(sameHourTotals(two, 2), [24 + 25, 0 + 1]);
  assert.deepEqual(sameHourTotals(two, 30), [0 + 1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10 + 11 + 12 + 13 + 14 + 15 + 16 + 17 + 18 + 19 + 20 + 21 + 22 + 23 + 24 + 25 + 26 + 27 + 28 + 29]);
  assert.deepEqual(rangeShares(10, [0, 5, 10, 20], [{ lo: 0, hi: 14 }, { lo: 15, hi: 24 }, { lo: 25, hi: Infinity }]), [0.25, 0.5, 0.25]);
});

test("the read for the live week: count, pace and a base-rate chance", () => {
  const users = parseUsers(USERS);
  const found = findTracking(users, q(), "elonmusk")!;
  const reads = buildPostReads({ question: q(), user: found.user, tracking: found.tracking, count: 249, history: TIMES }, NOW);
  const head = reads[0];
  assert.equal(head.id, "xtracker-count");
  assert.equal(head.url, "https://xtracker.polymarket.com/user/elonmusk");
  assert.match(head.value, /^249 in 4\.4 days, about 57 a day; 2\.6 days left$/);
  assert.match(head.detail, /would end near 397, in the "380-399" range/);
  assert.match(head.detail, /most recent attempt to refresh failed/);
  assert.equal(head.chance, undefined);
  const chances = reads.filter((r) => r.chance != null);
  assert.ok(chances.length >= 3);
  for (const r of chances) {
    assert.equal(r.id, "xtracker-base-rate");
    assert.ok(PRICES.some(([l]) => l === r.chanceFor));
    assert.match(r.method!, /1,178 counted posts over the last 28 days, cut into runs of 63 consecutive hours that start at this same time of day \(26 runs/);
  }
  // The exchange's favourite range always gets a figure beside it.
  assert.ok(chances.some((r) => r.chanceFor === "340-359"));
  const total = rangesOf(q())!.map((r) => chances.find((c) => c.chanceFor === r.label)?.chance ?? 0).reduce((a, b) => a + b, 0);
  assert.ok(total <= 1.0001);
});

test("no chance near the close, on a stale count, with too much time left, or for a new account", () => {
  const users = parseUsers(USERS);
  const found = findTracking(users, q(), "elonmusk")!;
  const input = { question: q(), user: found.user, tracking: found.tracking, count: 249, history: TIMES };
  const near = Date.parse("2026-12-04T08:00:00Z");
  assert.equal(buildPostReads({ ...input, historyAt: near }, near).filter((r) => r.chance != null).length, 0, "under 12 hours left");
  const stale = { ...found.user, lastSync: NOW - 3 * 3_600_000 };
  assert.equal(buildPostReads({ ...input, user: stale }, NOW).filter((r) => r.chance != null).length, 0, "count not refreshed in 2 hours");
  const fresh = { ...found.user, createdAt: NOW - 10 * 86_400_000 };
  assert.equal(buildPostReads({ ...input, user: fresh }, NOW).filter((r) => r.chance != null).length, 0, "tracker newer than the history");
  assert.equal(buildPostReads({ ...input, history: null }, NOW).filter((r) => r.chance != null).length, 0);
  assert.equal(buildPostReads({ ...input, historyAt: NOW - 2 * 3_600_000 }, NOW).filter((r) => r.chance != null).length, 0, "history read too long ago");
  // A window with more than 3.5 days left is context only: here the 7-day window the day it opened, and the month.
  const week = { ...found.tracking, start: Date.parse("2026-12-01T17:00:00Z"), end: Date.parse("2026-12-08T16:59:59Z") };
  assert.equal(buildPostReads({ ...input, tracking: week, count: 5 }, NOW).filter((r) => r.chance != null).length, 0, "6.6 days left");
  const month = users[1].trackings[0];
  const monthQ = q({ title: month.title, closesAt: "2027-01-01T05:00:00Z", outcomes: [{ label: "<1000", price: 0.3 }, { label: "1000-1399", price: 0.3 }, { label: "1400+", price: 0.4 }] });
  const monthReads = buildPostReads({ ...input, question: monthQ, tracking: month, count: 40 }, NOW);
  assert.equal(monthReads.filter((r) => r.chance != null).length, 0);
  assert.match(monthReads[0].value, /^40 in /);
  // A window that has not opened yet says so.
  const later = users[1].trackings[1];
  assert.match(buildPostReads({ ...input, tracking: later, count: 0 }, NOW)[0].value, /has not started/);
});

test("review: a window that opens within two days gets no chance (its runs would start at the wrong hour)", () => {
  const users = parseUsers(USERS);
  const found = findTracking(users, q(), "elonmusk")!;
  // A 48-hour window opening 10 hours from now.
  const soon = { ...found.tracking, start: NOW + 10 * 3_600_000, end: NOW + 58 * 3_600_000 };
  const reads = buildPostReads({ question: q(), user: found.user, tracking: soon, count: 0, history: TIMES }, NOW);
  assert.equal(reads.filter((r) => r.chance != null).length, 0);
  assert.match(reads[0].value, /has not started \(it opens in 10 hours\)/);
});

test("review: more titles that must not match", () => {
  const xt = "Resolves per the Post Counter at https://xtracker.polymarket.com for Elon Musk (@elonmusk).";
  for (const title of [
    "# of Elon Musk tweets mentioning Tesla this week?",
    "How many tweets about Dogecoin will Elon post this week?",
    "Will Elon Musk tweet more than 300 times this week?",
    "Elon Musk # of X followers on December 31?",
    "How many views will Elon's next post get?",
  ]) assert.equal(matchPostQuestion({ title, rules: xt }), null, title);
  for (const title of ["Elon Musk # tweets December 4 - December 11, 2026?", "Elon Musk # of tweets in December 2026?", "How many posts will Elon Musk make December 4 - 11?"])
    assert.deepEqual(matchPostQuestion({ title, rules: xt }), { handle: "elonmusk" }, title);
});
