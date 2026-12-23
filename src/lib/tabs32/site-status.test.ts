// tabs32: the header's three chips and the Site status panel (Tests › Health) read one split of the health items, so
// "Health: N red" counts what the Health alert fails on; each item says how long, in its own words, and what fixes it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { healthItems } from "../site-health.ts";
import { chipLabel, dailyGroups, feedFix, sinceWords, statusGroups } from "../site-status.ts";

// Shaped like the live /api/health?chip=1 answer of 2026-12-23 04:00 UTC (texts as the site wrote them).
const body = {
  checks: [{ id: "collector", ok: true, text: "The collector last ran 9 minutes ago (limit 50)." }, { id: "steps", ok: false, text: "2 steps failed in its last run for a new reason: crowd, props-book. The Record tab shows the notes." }],
  findings: {
    daily: [{ id: "kind-analyst-insider", level: "red", text: "analyst-insider: newest row 14 days old (should be under 4 days)." }],
    sources: [
      { id: "pyth-pro", text: "Pyth Pro (real-time stocks, currencies, yields) has refused requests for 9 days. It last answered 2026-12-14 11:43 UTC." },
      { id: "eia", text: "US Energy Information Administration has refused requests for 4 days. It last answered 2026-12-18 14:28 UTC." },
      { id: "ecb", text: "European Central Bank data was in trouble on 14 of its 20 checks over the last day, without staying down for a whole day at a time." },
    ],
  },
  actions: { failed: [{ id: "failed:watch", level: "red", text: "Watch failed 3 times in the last 24 hours on main (newest 9:08 PM ET)." }] },
  liveCheck: { level: "amber", text: "Last live check of build 75d4d67, 49 minutes ago: nothing broken on 522 page loads; 273 things to look at." },
  feeds: { text: "", counts: { ok: 170, late: 3 }, problems: [{ key: "macro-extra:eia", state: "late", text: "macro-extra:eia: last read 4 days ago, past twice its 3 hours cadence." }, { key: "feed:coin-tape:BGSC", state: "failing", cls: "on-view", text: "feed:coin-tape:BGSC: its last 42 reads (on a page view) failed." }] },
};
const acks = { items: [{ id: "sources:pyth-pro", reason: "Owner decision: renew the Pyth Pro plan or drop the source.", expires: "2027-01-02" }, { id: "sources:eia", reason: "An expired decision, so EIA counts as red again.", expires: "2026-12-01" }, { id: "check:steps", reason: "The site's own checks are never acknowledged.", expires: "2027-01-02" }] };

test("an acknowledged red item waits on the owner and is not counted as red; an expired one and the site's own checks are", () => {
  const items = healthItems(body, 503);
  const g = statusGroups(items, acks, "2026-12-23");
  assert.deepEqual(g.waiting.map((r) => r.id), ["sources:pyth-pro"]);
  assert.equal(g.waiting[0].ack?.expires, "2027-01-02");
  assert.deepEqual(g.toFix.map((r) => r.id).sort(), ["actions:failed:watch", "check:steps", "daily:kind-analyst-insider", "sources:ecb", "sources:eia"]);
  assert.deepEqual(g.amber.map((r) => r.id), ["live-check"]);
  assert.deepEqual(g.expiredAcks.map((a) => a.id), ["sources:eia"]);
  // Every red item the panel lists carries what fixes it.
  for (const r of g.toFix) assert.ok(r.todo.length > 20, r.id);
  // Without the file every red item is red, as before.
  assert.equal(statusGroups(items, null, "2026-12-23").toFix.length, 6);
});

test("how long is quoted from the item's own words, never worked out; a window is not a duration", () => {
  assert.equal(sinceWords("Pyth Pro has refused requests for 9 days. It last answered 2026-12-14 11:43 UTC."), "for 9 days");
  assert.equal(sinceWords("analyst-insider: newest row 14 days old (should be under 4 days)."), "newest row 14 days old");
  assert.equal(sinceWords("Watch failed 3 times in the last 24 hours on main (newest 9:08 PM ET)."), "newest 9:08 PM ET");
  assert.equal(sinceWords("76 closed bets on Kalshi wait on this site's grading, the oldest closed 20 days ago; 1,110 wait."), "the oldest closed 20 days ago");
  assert.equal(sinceWords("Options activity: written 23 h ago, expected each close; 1 close missed."), "written 23 h ago");
  assert.equal(sinceWords("European Central Bank data was in trouble on 14 of its 20 checks over the last day."), null);
  assert.equal(sinceWords(""), null);
});

test("a late feed whose source refuses says so; other feeds say who re-reads them", () => {
  const items = healthItems(body, 503);
  const late = feedFix(body.feeds.problems[0], items);
  assert.equal(late.source?.id, "sources:eia");
  assert.match(late.fix, /^Its source is refusing the site \(US Energy Information Administration has refused requests for 4 days/);
  assert.match(feedFix({ key: "macro-extra:claims", state: "late" }, items).fix, /^The collector re-reads it on its own/);
  assert.match(feedFix(body.feeds.problems[1], items).fix, /^Read when a page asks for it/);
});

test("the feed chip names late feeds beside a failing check; the daily check's acknowledged items wait on the owner", () => {
  assert.equal(chipLabel("1 check failing", 3), "1 check failing · 3 late");
  assert.equal(chipLabel("3 feeds late", 3), "3 feeds late");
  assert.equal(chipLabel("Feeds 170 on time", 0), "Feeds 170 on time");
  const daily = [{ id: "kind-analyst-insider", level: "red" }, { id: "pause-catalysts-refusal", level: "red" }, { id: "x", level: "green" }, { id: "y", level: "amber" }];
  const d = dailyGroups(daily, { items: [{ id: "daily:pause-catalysts-refusal", reason: "Nasdaq refused; standing owner decision.", expires: "2027-01-14" }] }, "2026-12-23");
  assert.deepEqual([d.toFix.map((i) => i.id), d.waiting.map((i) => i.id), d.amber.map((i) => i.id)], [["kind-analyst-insider"], ["pause-catalysts-refusal"], ["y"]]);
});

test("the three header chips link to the Site status panel, which is on Tests › Health", () => {
  const read = (f: string) => readFileSync(new URL(`../../components/${f}`, import.meta.url), "utf8");
  assert.match(read("health-pill.tsx"), /statusGroups\(items, ACK_FILE/);
  assert.match(read("health-pill.tsx"), /anchor: SITE_STATUS_ANCHOR/);
  assert.match(read("health-dot.tsx"), /dailyGroups\(items, ACK_FILE/);
  assert.match(read("health-dot.tsx"), /anchor: SITE_STATUS_ANCHOR/);
  assert.match(read("app-shell.tsx"), /anchor: "site-status"/);
  assert.match(read("app-shell.tsx"), /chipLabel\(chip\.label, lateFeeds\)/);
  const desk = read("desk.tsx");
  assert.match(desk.slice(desk.indexOf('<View k="health"')), /^<View k="health" className="space-y-4">\s*<SiteStatusPanel \/>\s*<HealthPanel \/>/);
  assert.match(read("site-status.tsx"), /import ackFile from "\.\.\/\.\.\/scripts\/health-alert-ack\.json"/);
});
