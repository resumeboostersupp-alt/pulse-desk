// nextlevel bet 5 part 1 (integrator go 2026-12-14): the tab-open counter. Counts only: a page id, its sub-tab, a
// New York day and a number. No person, no address beyond the page id, nothing typed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addOpen, cleanBatch, countsHere, dueToSend, openDay, OPENS_KEEP_DAYS, readPending, SEND_EVERY_MS, summarizeOpens } from "./tab-opens.ts";

const NOW = Date.parse("2026-12-14T15:00:00Z"); // 10:00 New York

test("a day is the New York day; one open adds one", () => {
  assert.equal(openDay(Date.parse("2026-12-15T03:00:00Z")), "2026-12-14", "22:00 New York is still the 14th");
  let p = addOpen({}, "exploder", "top", NOW);
  p = addOpen(p, "exploder", "top", NOW);
  p = addOpen(p, "cheap", null, NOW);
  assert.deepEqual(p, { "2026-12-14|exploder|top": 2, "2026-12-14|cheap|": 1 });
});

test("only real page ids and their own sub-tabs are counted; anything else is dropped", () => {
  assert.deepEqual(addOpen({}, "not-a-page", null, NOW), {});
  assert.deepEqual(addOpen({}, "exploder", "nope", NOW), { "2026-12-14|exploder|": 1 }, "an unknown sub-tab counts the page only");
  assert.deepEqual(addOpen({}, "exploder", "all", NOW), { "2026-12-14|exploder|all": 1 });
});

test("the stored queue is read defensively", () => {
  assert.deepEqual(readPending(null), {});
  assert.deepEqual(readPending("not json"), {});
  assert.deepEqual(readPending(JSON.stringify({ "2026-12-14|cheap|": 3, "x|y": "a", "2026-12-14|cheap|today": -1 })), { "2026-12-14|cheap|": 3 });
});

test("sent at most every ten minutes, and only with something to send", () => {
  assert.equal(SEND_EVERY_MS, 10 * 60_000);
  assert.equal(dueToSend({}, 0, NOW), false);
  assert.equal(dueToSend({ "2026-12-14|cheap|": 1 }, NOW - 9 * 60_000, NOW), false);
  assert.equal(dueToSend({ "2026-12-14|cheap|": 1 }, NOW - 11 * 60_000, NOW), true);
});

test("the server cleans a batch: known pages, recent days, sane numbers, at most 300 rows", () => {
  const rows = cleanBatch(
    {
      "2026-12-14|cheap|": 3,
      "2026-12-14|exploder|top": 2,
      "2026-12-20|cheap|": 1, // future
      "2026-10-01|cheap|": 1, // older than the keep window
      "2026-12-14|evil'; drop|": 4,
      "2026-12-14|cheap|today": 9999, // capped
      "2026-12-14|cheap|nope": 1,
    },
    NOW,
  );
  assert.deepEqual(rows, [
    { day: "2026-12-14", tab: "cheap", view: "", n: 3 },
    { day: "2026-12-14", tab: "exploder", view: "top", n: 2 },
    { day: "2026-12-14", tab: "cheap", view: "today", n: 500 },
  ]);
  assert.equal(OPENS_KEEP_DAYS, 28);
  const many: Record<string, number> = {};
  for (let i = 0; i < 400; i++) many[`2026-12-14|cheap|${i}`] = 1;
  assert.ok(cleanBatch(many, NOW).length <= 300);
  assert.deepEqual(cleanBatch("nope", NOW), []);
});

test("the summary ranks pages by opens over 7 and 28 days, and lists the pages never opened", () => {
  const s = summarizeOpens(
    [
      { day: "2026-12-14", tab: "exploder", view: "top", n: 5 },
      { day: "2026-12-14", tab: "exploder", view: "squeeze", n: 2 },
      { day: "2026-11-25", tab: "cheap", view: "", n: 4 },
    ],
    NOW,
  );
  assert.deepEqual(s.pages.slice(0, 2), [
    { tab: "exploder", last7: 7, last28: 7, views: [{ view: "top", n: 5 }, { view: "squeeze", n: 2 }] },
    { tab: "cheap", last7: 0, last28: 4, views: [] },
  ]);
  assert.equal(s.total28, 11);
  assert.ok(s.never.includes("glossary"));
  assert.ok(!s.never.includes("cheap"));
  assert.equal(s.since, "2026-11-17");
});

test("the table holds counts only (no person, address or text column), and is additive", () => {
  const sql = readFileSync(new URL("../../migrations/0130_tab_opens.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql, /\b(drop|delete|truncate|alter table)\b/i);
  const cols = [...sql.matchAll(/^\s+([a-z_]+)\s+(date|text|integer|timestamptz)/gm)].map((m) => m[1]);
  assert.deepEqual(cols, ["day", "tab", "view", "opens"]);
  assert.match(sql, /revoke all on tab_opens from public/);
});

test("pages loaded by a program (the live check's headless browser) are not counted", () => {
  assert.equal(countsHere({ webdriver: true }), false);
  assert.equal(countsHere({ webdriver: false }), true);
  assert.equal(countsHere({}), true);
  assert.equal(countsHere(null), false);
});
