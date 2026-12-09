//   node --experimental-strip-types --test src/lib/feed-chip.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { feedChip } from "./feed-chip.ts";

const live = {
  ok: true,
  checks: [{ id: "collector", ok: true, text: "The collector last ran 1 minutes ago (limit 50)." }],
  feeds: { text: "Of 217 kept feeds: 0 on time, 217 with no cadence recorded yet.", counts: { ok: 0, late: 0, paused: 0, failing: 0, empty: 0, unknown: 217 }, problems: [] },
};

test("the live answer of 2026-12-08 (every feed 'unknown') is grey and counted, not an alarm", () => {
  const c = feedChip(live);
  assert.equal(c.tone, "muted");
  assert.equal(c.label, "Feeds 217");
  assert.match(c.title, /217 feeds have no refresh time recorded yet/);
  assert.deepEqual(c.lines, []);
});

test("all judged and on time is green", () => {
  const c = feedChip({ ...live, feeds: { text: "Of 3 kept feeds: 3 on time.", counts: { ok: 3 }, problems: [] } });
  assert.equal(c.tone, "up");
  assert.equal(c.label, "Feeds 3 on time");
});

test("late is amber, failing or empty is red, and each problem is listed", () => {
  const late = feedChip({ ...live, feeds: { text: "x", counts: { ok: 5, late: 2, unknown: 4 }, problems: [{ key: "feed:a", state: "late", text: "feed:a: last read 3 h ago" }, { key: "feed:b", state: "late", text: "feed:b: last read 9 h ago" }] } });
  assert.equal(late.tone, "warn");
  assert.equal(late.label, "2 feeds late");
  assert.equal(late.lines.length, 2);
  const bad = feedChip({ ...live, feeds: { text: "x", counts: { ok: 5, late: 1, failing: 1, empty: 1 }, problems: [{ key: "feed:a", state: "failing", text: "a" }] } });
  assert.equal(bad.tone, "down");
  assert.equal(bad.label, "2 feeds failing");
  assert.equal(bad.lines[0].tone, "down");
});

test("paused feeds (a refusal, waited out by design) never raise the chip", () => {
  const c = feedChip({ ...live, feeds: { text: "x", counts: { ok: 4, paused: 2 }, problems: [] } });
  assert.equal(c.tone, "up");
  assert.match(c.title, /2 feeds are paused/);
});

test("a failing site check outranks the feeds and is listed with its own words", () => {
  const c = feedChip({ ok: false, checks: [{ id: "prices", ok: false, text: "The newest stored price is 200 minutes old (limit 90)." }], feeds: live.feeds });
  assert.equal(c.tone, "down");
  assert.equal(c.label, "1 check failing");
  assert.equal(c.lines[0].text, "The newest stored price is 200 minutes old (limit 90).");
});

test("not answered yet, and a failed read, are grey with a reason", () => {
  assert.equal(feedChip(null).label, "Feeds …");
  const gone = feedChip(undefined);
  assert.equal(gone.tone, "muted");
  assert.match(gone.title, /did not answer/);
  assert.equal(feedChip({ ok: true, checks: [] }).label, "Feeds –", "no feeds block (an older server) shows a dash, not a count");
});

test("steps held by a standing refusal are an amber line, never a failing check (bug sweep 3)", () => {
  const c = feedChip({ ok: true, checks: [{ id: "steps", ok: true, text: "Its last run finished every step it may run." }, { id: "standing-refusals", ok: true, text: "4 steps are held by a standing refusal (api.nasdaq.com)." }], feeds: { text: "Of 3 kept feeds: 3 on time.", counts: { ok: 3 }, problems: [] } });
  assert.equal(c.tone, "up");
  assert.equal(c.label, "Feeds 3 on time");
  assert.deepEqual(c.lines, [{ tone: "warn", text: "4 steps are held by a standing refusal (api.nasdaq.com)." }]);
});
