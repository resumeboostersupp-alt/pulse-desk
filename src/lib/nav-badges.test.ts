import test from "node:test";
import assert from "node:assert/strict";
import { TAB_IDS } from "./nav.ts";
import { ALERT_TAB, alertBadges, changelogBadge, navBadges, nyDay } from "./nav-badges.ts";

test("the day is New York's, not UTC's", () => {
  assert.equal(nyDay(Date.parse("2026-12-12T03:30:00Z")), "2026-12-11");
  assert.equal(nyDay(Date.parse("2026-12-12T05:30:00Z")), "2026-12-12");
  assert.equal(nyDay(Date.parse("2026-07-01T03:59:00Z")), "2026-06-30");
  assert.equal(nyDay(Date.parse("2026-07-01T04:01:00Z")), "2026-07-01");
});

test("every kind of alert maps to a real tab", () => {
  for (const tab of Object.values(ALERT_TAB)) assert.ok((TAB_IDS as readonly string[]).includes(tab), tab);
});

test("alerts mark a tab only when their session is today", () => {
  const alerts = { day: "2026-12-11", kinds: ["board", "board", "move", "after-hours-mover", "squeeze-watch"] as const };
  assert.deepEqual(alertBadges({ day: alerts.day, kinds: [...alerts.kinds] }, "2026-12-12"), {}, "yesterday's list marks nothing");
  assert.deepEqual(alertBadges(null, "2026-12-12"), {});
  assert.deepEqual(alertBadges({ day: "2026-12-11", kinds: [] }, "2026-12-11"), {}, "no stored event, no mark");
  const marks = alertBadges({ day: alerts.day, kinds: [...alerts.kinds] }, "2026-12-11");
  assert.deepEqual(Object.keys(marks).sort(), ["board", "exploder", "live"]);
  assert.equal(marks.board?.count, 2);
  assert.equal(marks.live?.count, 2);
  assert.equal(marks.live?.why, "2 alerts today for names you watch: 1 big day move, 1 after-hours mover");
  assert.equal(marks.exploder?.why, "1 alert today for names you watch: 1 squeeze watch");
});

test("the changelog is marked only by entries dated today, and a tab with no fact gets no mark", () => {
  const releases = [{ date: "2026-12-12" }, { date: "2026-12-12" }, { date: "2026-12-08" }];
  assert.deepEqual(changelogBadge(releases, "2026-12-12"), { count: 2, why: "2 updates to the site dated today" });
  assert.equal(changelogBadge(releases, "2026-12-13"), null);
  assert.equal(changelogBadge(releases, ""), null);
  assert.deepEqual(Object.keys(navBadges({ today: "2026-12-12", alerts: null, releases })), ["changelog"]);
  assert.deepEqual(navBadges({ today: "2026-12-13", alerts: null, releases }), {});
});
