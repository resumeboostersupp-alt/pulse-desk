import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeBets, listFresh, statusLine, sinceWords, venueOfHost, whenWords, worst, CLOCK_WITHIN_MIN, STALE_BROKEN_MIN, STALE_WATCH_MIN, type BetsPicture, type VenuePicture, type Venue } from "./bets-health.ts";

const venue = (v: Venue, over: Partial<VenuePicture> = {}): VenuePicture => ({
  venue: v,
  open: 1000,
  questions: 400,
  newestSeen: "2026-12-02T11:56:00Z",
  oldestSeen: "2026-12-02T09:30:00Z",
  newestAgeMin: 4,
  oldestAgeMin: 150,
  seen30: 300,
  seen120: 800,
  seen1440: 1000,
  twoSided: 700,
  bidAboveAsk: 0,
  outsideUnit: 0,
  emptyOutcome: 0,
  closedListed: 3,
  refusedAt: null,
  refusedAgeMin: null,
  coolingUntil: null,
  gradedDay: 40,
  voidDay: 1,
  waiting: 12,
  waitingOverDay: 0,
  oldestWaitHours: 5,
  marksToday: 900,
  lastMarkDay: "2026-12-02",
  askedToday: 60,
  missedOnce: 2,
  missedTwice: 0,
  ...over,
});

const healthy = (): BetsPicture => ({
  at: "2026-12-02T12:00:00Z",
  today: "2026-12-02",
  hoursIntoDay: 12,
  error: null,
  venues: { kalshi: venue("kalshi"), polymarket: venue("polymarket") },
  refresh: { lastStoredAt: "2026-12-02T11:56:00Z", lastStoredAgeMin: 4, lastTriedAt: "2026-12-02T11:56:00Z", lastTriedAgeMin: 4, cover: { kalshiWhole: false, kalshiPages: 20, polymarketEvents: 600, refused: false }, kalshiMidPass: true, kalshiPassStartedAt: null },
  gaps: { lastCheckAt: "2026-12-02T11:50:00Z", lastCheckAgeMin: 10, checksDay: 90 },
  forward: { rows: [{ source: "metaculus", rev: 2, today: 30, all: 500, settled: 120 }], today: 30, all: 500, settled: 120, rev2All: 500, lastAt: "2026-12-02T11:40:00Z", lastAgeMin: 20 },
  observations: { rows: [{ source: "metaculus", today: 50, all: 900 }], today: 50, all: 900, lastAgeMin: 20 },
  notes: [],
  notesKept: false,
});

const empty = (): BetsPicture => ({
  ...healthy(),
  venues: {
    kalshi: venue("kalshi", { open: 0, questions: 0, newestSeen: null, oldestSeen: null, newestAgeMin: null, oldestAgeMin: null, seen30: 0, seen120: 0, seen1440: 0, twoSided: 0, closedListed: 0, gradedDay: 0, voidDay: 0, waiting: 0, oldestWaitHours: null, marksToday: 0, lastMarkDay: null, askedToday: 0, missedOnce: 0 }),
    polymarket: venue("polymarket", { open: 0, questions: 0, newestSeen: null, oldestSeen: null, newestAgeMin: null, oldestAgeMin: null, seen30: 0, seen120: 0, seen1440: 0, twoSided: 0, closedListed: 0, gradedDay: 0, voidDay: 0, waiting: 0, oldestWaitHours: null, marksToday: 0, lastMarkDay: null, askedToday: 0, missedOnce: 0 }),
  },
  gaps: { lastCheckAt: null, lastCheckAgeMin: null, checksDay: 0 },
  forward: { rows: [], today: 0, all: 0, settled: 0, rev2All: 0, lastAt: null, lastAgeMin: null },
  observations: { rows: [], today: 0, all: 0, lastAgeMin: null },
});

test("everything healthy: every finding ok and the one-line summary", () => {
  const p = healthy();
  const findings = judgeBets(p);
  assert.deepEqual(findings.filter((f) => f.level !== "ok"), []);
  assert.equal(worst(findings), "ok");
  assert.ok(listFresh(p, "kalshi") && listFresh(p, "polymarket"));
  const line = statusLine(p, "kalshi");
  assert.equal(line.level, "ok");
  assert.equal(line.line, "Kalshi prices refreshed 4 minutes ago · graded in the last day · forward record filling");
  assert.ok(findings.some((f) => f.id === "polymarket-list" && /Polymarket is refreshing normally/.test(f.text)));
});

test("an empty database: both lists broken, the record not filling, never fresh", () => {
  const p = empty();
  const findings = judgeBets(p);
  assert.equal(findings.find((f) => f.id === "kalshi-list")?.level, "broken");
  assert.equal(findings.find((f) => f.id === "polymarket-list")?.level, "broken");
  assert.equal(findings.find((f) => f.id === "forward")?.level, "broken");
  assert.match(findings.find((f) => f.id === "forward")!.text, /No outside mark has been written today: the forward record is not filling/);
  assert.equal(findings.find((f) => f.id === "gaps")?.level, "watch");
  assert.equal(listFresh(p, "kalshi"), false);
  // No division by zero on an empty list: no "stored" or "quotes" finding is made from nothing.
  assert.ok(!findings.some((f) => /NaN|Infinity/.test(f.text)));
  assert.ok(!findings.some((f) => f.id === "kalshi-quotes" || f.id === "kalshi-stored"));
  // Early in the day, an empty forward record is not yet a fault.
  assert.equal(judgeBets({ ...p, hoursIntoDay: 1 }).find((f) => f.id === "forward")?.level, "ok");
});

test("one dead exchange is named, and the other keeps its own tab green", () => {
  const p = healthy();
  p.venues.kalshi = venue("kalshi", { newestAgeMin: 7 * 60, newestSeen: "2026-12-02T05:00:00Z", refusedAt: "2026-12-02T09:14:00Z", refusedAgeMin: 166, seen30: 0, seen120: 0, seen1440: 300 });
  const findings = judgeBets(p);
  const list = findings.find((f) => f.id === "kalshi-list")!;
  assert.equal(list.level, "broken");
  assert.equal(list.figure, 420);
  assert.match(list.text, /^Kalshi's list has not been refreshed for 7 hours; it last refused this site's requests at 09:14 UTC\. Its prices on this site are stored ones/);
  assert.equal(findings.find((f) => f.id === "kalshi-stored")?.level, "watch");
  assert.equal(listFresh(p, "kalshi"), false);
  assert.equal(listFresh(p, "polymarket"), true);
  assert.equal(statusLine(p, "kalshi").level, "broken");
  assert.equal(statusLine(p, "polymarket").level, "ok");
  // Exactly at the limit is still fresh; one minute past is not.
  p.venues.kalshi.newestAgeMin = STALE_BROKEN_MIN;
  assert.equal(listFresh(p, "kalshi"), true);
  p.venues.kalshi.newestAgeMin = STALE_BROKEN_MIN + 1;
  assert.equal(listFresh(p, "kalshi"), false);
});

test("an exchange dead for a week: no bets left (stored ones go after two days), named with its old refusal, never by a bare clock time", () => {
  const p = healthy();
  // Kalshi's rows were deleted after two days; its last refusal was six days ago, Polymarket is fresh.
  p.venues.kalshi = venue("kalshi", { open: 0, questions: 0, newestSeen: null, oldestSeen: null, newestAgeMin: null, oldestAgeMin: null, seen30: 0, seen120: 0, seen1440: 0, twoSided: 0, closedListed: 0, refusedAt: "2026-11-26T09:14:00Z", refusedAgeMin: 6 * 24 * 60, marksToday: 0, lastMarkDay: "2026-11-26" });
  const findings = judgeBets(p);
  const list = findings.find((f) => f.id === "kalshi-list")!;
  assert.equal(list.level, "broken");
  assert.equal(list.venue, "kalshi");
  assert.match(list.text, /^No open Kalshi bets are stored: its list has not been read in the last two days, or it was emptied; it last refused this site's requests 6 days ago\.$/);
  assert.ok(!/09:14/.test(list.text), "a six-day-old refusal is not said as a clock time");
  // No Polymarket finding mentions Kalshi, and no Kalshi finding mentions Polymarket.
  assert.ok(findings.filter((f) => f.venue === "polymarket").every((f) => !/Kalshi/.test(f.text)));
  assert.ok(findings.filter((f) => f.venue === "kalshi").every((f) => !/Polymarket/.test(f.text)));
  assert.equal(listFresh(p, "kalshi"), false);
  assert.equal(listFresh(p, "polymarket"), true);
  assert.equal(statusLine(p, "kalshi").line, list.text);
  assert.equal(statusLine(p, "polymarket").level, "ok");
  // A list stale for a day and a half says its age, not a clock time that would read as today's.
  p.venues.kalshi = venue("kalshi", { newestAgeMin: 36 * 60, newestSeen: "2026-12-01T00:00:00Z", refusedAt: null, refusedAgeMin: null });
  const stale = judgeBets(p).find((f) => f.id === "kalshi-list")!;
  assert.match(stale.text, /^Kalshi's list has not been refreshed for 36 hours\. Its prices on this site are stored ones, last read 36 hours ago\.$/);
});

test("threshold edges: the watch and broken lines for a list's age", () => {
  const level = (age: number) => {
    const p = healthy();
    p.venues.polymarket.newestAgeMin = age;
    return judgeBets(p).find((f) => f.id === "polymarket-list")!.level;
  };
  assert.equal(level(STALE_WATCH_MIN), "ok");
  assert.equal(level(STALE_WATCH_MIN + 0.5), "watch");
  assert.equal(level(STALE_BROKEN_MIN), "watch");
  assert.equal(level(STALE_BROKEN_MIN + 0.5), "broken");
  assert.equal(whenWords("2026-12-02T09:14:00Z", CLOCK_WITHIN_MIN), "at 09:14 UTC");
  assert.equal(whenWords("2026-12-02T09:14:00Z", CLOCK_WITHIN_MIN + 60), "13 hours ago");
});

test("a refusal still cooling off is a watch with the time it is asked again", () => {
  const p = healthy();
  p.venues.polymarket = venue("polymarket", { refusedAt: "2026-12-02T11:50:00Z", refusedAgeMin: 10, coolingUntil: "2026-12-02T12:20:00Z" });
  const f = judgeBets(p).find((x) => x.id === "polymarket-refused")!;
  assert.equal(f.level, "watch");
  assert.match(f.text, /refused this site's requests at 11:50 UTC; it is not asked again until 12:20 UTC/);
  assert.equal(statusLine(p, "polymarket").line, f.text);
});

test("grading: a backlog over a day is a watch, a wait past the void window is broken", () => {
  const p = healthy();
  p.venues.kalshi.waiting = 400;
  p.venues.kalshi.waitingOverDay = 312;
  p.venues.kalshi.oldestWaitHours = 60;
  p.venues.kalshi.gradedDay = 0;
  const watch = judgeBets(p).find((f) => f.id === "kalshi-grading")!;
  assert.equal(watch.level, "watch");
  assert.equal(watch.figure, 312);
  assert.match(watch.text, /^312 closed bets on Kalshi have waited more than a day to be graded; none was graded in the last day\.$/);
  p.venues.kalshi.oldestWaitHours = 16 * 24;
  assert.equal(judgeBets(p).find((f) => f.id === "kalshi-grading")?.level, "broken");
});

test("quotes the store should refuse are broken; thin quotes and closed listings are a watch", () => {
  const p = healthy();
  p.venues.polymarket = venue("polymarket", { bidAboveAsk: 2, outsideUnit: 1, emptyOutcome: 5, twoSided: 100, closedListed: 120 });
  p.venues.kalshi = venue("kalshi", { closedListed: 120 });
  const by = Object.fromEntries(judgeBets(p).map((f) => [f.id, f]));
  assert.equal(by["polymarket-crossed"].level, "broken");
  assert.equal(by["polymarket-unit"].level, "broken");
  assert.equal(by["polymarket-label"].level, "watch");
  assert.equal(by["polymarket-quotes"].level, "watch");
  assert.equal(by["kalshi-closed"].level, "watch");
  // Polymarket keeps a market open past its end date until it is resolved: listed, not a watch (actionsgreen).
  assert.equal(by["polymarket-closed"].level, "ok");
  assert.match(by["polymarket-closed"].text, /^120 bets on Polymarket are past their scheduled end date and still open on Polymarket/);
  assert.equal(by["polymarket-crossed"].text, "2 stored bets for Polymarket show a bid above the ask, which the store is meant to refuse.");
  // One of each reads in the singular.
  p.venues.polymarket = venue("polymarket", { bidAboveAsk: 1, outsideUnit: 1, emptyOutcome: 1, closedListed: 60, open: 1000, seen1440: 0 });
  const one = Object.fromEntries(judgeBets(p).map((f) => [f.id, f.text]));
  assert.equal(one["polymarket-crossed"], "1 stored bet for Polymarket shows a bid above the ask, which the store is meant to refuse.");
  assert.equal(one["polymarket-unit"], "1 stored bet for Polymarket carries a price outside 0 to 1, which the store is meant to refuse.");
  assert.equal(one["polymarket-label"], "1 stored bet for Polymarket has no outcome name.");
  assert.match(one["polymarket-stored"], /^None of the 1,000 open bets stored for Polymarket were read in the last day/);
});

test("no daily marks after the grace hours, and questions that never answered live", () => {
  const p = healthy();
  p.venues.kalshi.marksToday = 0;
  p.venues.kalshi.lastMarkDay = "2026-12-01";
  p.venues.kalshi.askedToday = 0;
  p.venues.kalshi.missedOnce = 98;
  const by = Object.fromEntries(judgeBets(p).map((f) => [f.id, f]));
  assert.equal(by["kalshi-marks"].level, "watch");
  assert.match(by["kalshi-marks"].text, /the last was on 2026-12-01/);
  assert.equal(by["kalshi-live"].level, "watch");
  assert.equal(by["kalshi-live"].figure, 98);
  assert.equal(judgeBets({ ...p, hoursIntoDay: 1 }).some((f) => f.id === "kalshi-marks"), false);
});

test("a database that cannot be read is one broken finding and never fresh", () => {
  const p = { ...healthy(), error: "The database did not answer." };
  const findings = judgeBets(p);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].level, "broken");
  assert.equal(findings[0].text, "The database did not answer. Nothing can be said about the exchanges until it can.");
  assert.equal(listFresh(p, "kalshi"), false);
});

test("ages read naturally", () => {
  assert.equal(sinceWords(1), "1 minute");
  assert.equal(sinceWords(45), "45 minutes");
  assert.equal(sinceWords(420), "7 hours");
  assert.equal(sinceWords(60 * 72), "3 days");
});

test("a refused host is put down to its exchange", () => {
  assert.equal(venueOfHost("api.elections.kalshi.com"), "kalshi");
  assert.equal(venueOfHost("gamma-api.polymarket.com"), "polymarket");
  assert.equal(venueOfHost("clob.polymarket.com"), "polymarket");
  assert.equal(venueOfHost("notkalshi.com.example.org"), null);
  assert.equal(venueOfHost("api.metaculus.com"), null);
});
