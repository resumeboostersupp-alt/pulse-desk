// node --experimental-strip-types --test src/lib/tab-freshness.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { TAB_SOURCES, judgeBlock, judgeTabs, kvKeys, sessionsMissed, sourceId } from "./tab-freshness.ts";
import { TAB_IDS } from "./nav.ts";
import { ruleFor } from "./feed-classes.ts";

const MIN = 60_000;
// Tuesday 2026-12-15, 15:00 New York (20:00 UTC).
const NOW = Date.parse("2026-12-15T20:00:00Z");

test("every mapped tab is a real tab, and every feed it names has a rule with a cadence", () => {
  for (const [tab, list] of Object.entries(TAB_SOURCES)) {
    assert.ok((TAB_IDS as readonly string[]).includes(tab), tab);
    for (const s of list ?? []) if (s.kind === "feed") assert.ok(ruleFor(s.key), `${tab}: ${s.key} has a feed rule`);
  }
  assert.ok(kvKeys().includes("board-today"));
});

test("a session store: fresh while it holds the last close, amber one close behind, red three behind; weekends are not late", () => {
  // Written Monday 2026-12-14 at 18:00 NY: covers Monday. At Tuesday 15:00 Tuesday has not closed: nothing missed.
  const monEvening = Date.parse("2026-12-14T23:00:00Z");
  assert.equal(sessionsMissed(monEvening, NOW), 0);
  // Friday evening's store read on Sunday: nothing missed.
  assert.equal(sessionsMissed(Date.parse("2026-12-11T23:00:00Z"), Date.parse("2026-12-13T18:00:00Z")), 0);
  const s = { label: "x", kind: "kv" as const, key: "x", cadence: "session" as const };
  const lvl = (at: number) => judgeBlock(s, { now: NOW, at: new Map([["kv:x", at]]) }).level;
  assert.equal(lvl(monEvening), "fresh");
  assert.equal(lvl(Date.parse("2026-12-11T23:00:00Z")), "amber", "Friday's store on Tuesday afternoon: Monday missed");
  assert.equal(lvl(Date.parse("2026-12-10T23:00:00Z")), "amber", "two closes behind (Friday, Monday)");
  assert.equal(lvl(Date.parse("2026-12-09T23:00:00Z")), "red", "three closes behind");
});

test("a timed store and a feed follow the one rule; an unread source is unknown, never red", () => {
  const book = { now: NOW, at: new Map<string, number | null>([["bets:kalshi", NOW - 20 * MIN], ["bets:polymarket", NOW - 45 * MIN]]) };
  assert.equal(judgeBlock({ label: "k", kind: "bets", venue: "kalshi", cadence: 30 * MIN }, book).level, "fresh");
  assert.equal(judgeBlock({ label: "p", kind: "bets", venue: "polymarket", cadence: 30 * MIN }, book).level, "amber");
  const f = { label: "f", kind: "feed" as const, key: "feed:nws-alerts" };
  assert.equal(judgeBlock(f, { now: NOW, at: new Map([[sourceId(f), NOW - 100 * MIN]]), feedEveryMs: new Map([["feed:nws-alerts", 30 * MIN]]) }).level, "red");
  assert.equal(judgeBlock(f, { now: NOW, at: new Map() }).level, "unknown");
});

test("a tab is as late as its latest block; the summary names amber and red tabs", () => {
  const at = new Map<string, number | null>();
  at.set("bets:kalshi", NOW - 10 * MIN);
  at.set("bets:polymarket", NOW - 100 * MIN);
  const out = judgeTabs({ now: NOW, at });
  const bets = out.tabs.find((t) => t.tab === "bets");
  assert.equal(bets?.level, "red");
  assert.equal(out.tabs.find((t) => t.tab === "kalshi")?.level, "fresh");
  assert.equal(out.tabs.find((t) => t.tab === "board")?.level, "unknown");
  assert.equal(out.level, "red");
  assert.match(out.text, /stale \(red\): .*bets/);
});
