// node --experimental-strip-types --test src/lib/tab-freshness.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { TAB_SOURCES, judgeBlock, judgeTabs, lateSources, kvKeys, sessionsMissed, sourceId } from "./tab-freshness.ts";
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
  const book = { now: NOW, at: new Map<string, number | null>([["bets:kalshi", NOW - 20 * MIN], ["bets:polymarket", NOW - 50 * MIN]]) };
  assert.equal(judgeBlock({ label: "k", kind: "bets", venue: "kalshi", cadence: 30 * MIN }, book).level, "fresh");
  assert.equal(judgeBlock({ label: "p", kind: "bets", venue: "polymarket", cadence: 30 * MIN }, book).level, "amber");
  const f = { label: "f", kind: "feed" as const, key: "feed:nws-alerts" };
  assert.equal(judgeBlock(f, { now: NOW, at: new Map([[sourceId(f), NOW - 110 * MIN]]), feedEveryMs: new Map([["feed:nws-alerts", 30 * MIN]]) }).level, "red");
  assert.equal(judgeBlock(f, { now: NOW, at: new Map() }).level, "unknown");
});

test("a tab is as late as its latest block; the summary names amber and red tabs", () => {
  const at = new Map<string, number | null>();
  at.set("bets:kalshi", NOW - 10 * MIN);
  at.set("bets:polymarket", NOW - 110 * MIN);
  const out = judgeTabs({ now: NOW, at });
  const bets = out.tabs.find((t) => t.tab === "bets");
  assert.equal(bets?.level, "red");
  assert.equal(out.tabs.find((t) => t.tab === "kalshi")?.level, "fresh");
  assert.equal(out.tabs.find((t) => t.tab === "board")?.level, "unknown");
  assert.equal(out.level, "red");
  assert.match(out.text, /stale \(red\): .*bets/);
});

test("rt2: half a cadence of grace, and a closed market is never late", async () => {
  const { marketOpen, openMsBetween } = await import("./market-hours.ts");
  const k = { label: "k", kind: "bets" as const, venue: "kalshi" as const, cadence: 30 * MIN };
  const lvl = (age: number, now = NOW) => judgeBlock(k, { now, at: new Map([["bets:kalshi", now - age * MIN]]) }).level;
  assert.equal(lvl(33), "fresh", "a half-hourly list read 33 minutes after its write is not late");
  assert.equal(lvl(45), "fresh");
  assert.equal(lvl(46), "amber");
  assert.equal(lvl(105), "amber");
  assert.equal(lvl(106), "red");
  // The calendar: CME shut Saturday and Friday after 17:00 New York, open Sunday from 18:00 and Monday 12:00; the daily pause.
  const at = (iso: string) => Date.parse(iso);
  assert.equal(marketOpen("cme", at("2026-12-19T15:00:00Z")), false, "Saturday");
  assert.equal(marketOpen("cme", at("2026-12-20T22:00:00Z")), false, "Sunday 17:00 NY");
  assert.equal(marketOpen("cme", at("2026-12-20T23:30:00Z")), true, "Sunday 18:30 NY");
  assert.equal(marketOpen("cme", at("2026-12-21T22:30:00Z")), false, "Monday 17:30 NY: the daily pause");
  assert.equal(marketOpen("cme", at("2026-12-25T15:00:00Z")), false, "Christmas");
  assert.equal(marketOpen("fx", at("2026-12-20T22:30:00Z")), true, "Sunday 17:30 NY");
  assert.equal(marketOpen("fx", at("2026-12-18T22:30:00Z")), false, "Friday 17:30 NY");
  assert.equal(marketOpen("us-equity", at("2026-12-18T15:00:00Z")), true);
  assert.equal(marketOpen("us-equity", at("2026-12-19T15:00:00Z")), false);
  assert.equal(marketOpen("crypto", at("2026-12-19T15:00:00Z")), true);
  // Friday 16:00 NY to Sunday 19:00 NY: one hour (Friday 16:00 to 17:00) and one hour (Sunday 18:00 to 19:00) of CME time.
  assert.equal(openMsBetween("cme", at("2026-12-18T21:00:00Z"), at("2026-12-21T00:00:00Z")), 2 * 60 * MIN);
  // A futures curve written Friday 16:30 NY, read Saturday noon: 30 minutes of open time; fresh against a 2-hour cadence, and so is a much older one.
  const f = { label: "curve", kind: "feed" as const, key: "feed:macro-fin-curve", market: "cme" as const };
  const sat = at("2026-12-19T17:00:00Z");
  const book = (written: number) => ({ now: sat, at: new Map([[sourceId(f), written]]), feedEveryMs: new Map([["feed:macro-fin-curve", 2 * 60 * MIN]]) });
  const b = judgeBlock(f, book(at("2026-12-18T21:30:00Z")));
  assert.equal(b.level, "fresh");
  assert.match(b.text, /futures closed now/);
  // Written Friday 13:00 NY: it was already late when the market shut (four open hours against 2 h plus grace), and
  // the weekend neither adds to that nor hides it.
  assert.equal(judgeBlock(f, book(at("2026-12-18T18:00:00Z"))).level, "amber");
});

test("rt2: late sources are listed once with their tabs, and reach the health alert as one item each", async () => {
  const at = new Map<string, number | null>([["bets:kalshi", NOW - 50 * MIN], ["bets:polymarket", NOW - 200 * MIN]]);
  const late = lateSources(judgeTabs({ now: NOW, at }).tabs);
  const k = late.find((l) => l.id === "bets:kalshi")!;
  assert.equal(k.level, "amber");
  assert.ok(k.tabs.includes("kalshi") && k.tabs.includes("bets") && k.tabs.includes("weather"));
  assert.equal(late.find((l) => l.id === "bets:polymarket")!.level, "red");
  const { healthItems } = await import("./site-health.ts");
  const items = healthItems({ checks: [], tabFreshness: { lateSources: late } }).filter((i) => i.id.startsWith("fresh:"));
  assert.deepEqual(items.map((i) => [i.id, i.level]), [["fresh:bets:kalshi", "amber"], ["fresh:bets:polymarket", "red"]]);
  assert.match(items[0].text, /Shown on: .*kalshi/);
});

test("jobs1: the Options tab is judged by the table it leads with (Alpaca's), never by Nasdaq's stopped one", () => {
  const keys = (TAB_SOURCES.options ?? []).map((s) => ("key" in s ? s.key : null));
  assert.ok(keys.includes("options-big-today"));
  assert.ok(!keys.includes("options-flow-today"), "Nasdaq refused the site on 2026-12-08: that table is never rewritten");
});

test("tabs17: a price board copy no page has asked for since is not a late tab; the stored prices stand behind the price tabs", () => {
  // Sunday 2026-12-20 18:02 UTC, as /api/health read it: prices stored 15 minutes ago, the board's kv copy 2 hours old
  // (only a page view writes it; pages read the board live). Nine tabs read red on the copy's age.
  const now = Date.parse("2026-12-20T18:02:00Z");
  const at = new Map<string, number | null>([["prices", now - 15 * MIN], ["kv:board-quotes:v1:all", now - 120 * MIN]]);
  const out = judgeTabs({ now, at });
  for (const tab of ["today", "equity", "crypto", "futures", "fx", "live", "markets", "holdings", "desk"]) {
    const t = out.tabs.find((x) => x.tab === tab);
    assert.ok(t, tab);
    assert.ok(t!.blocks.every((b) => b.id !== "kv:board-quotes:v1:all"), `${tab} does not judge the board copy`);
    assert.ok(t!.blocks.some((b) => b.id === "prices"), `${tab} is judged on the stored prices`);
    assert.notEqual(t!.level, "red", tab);
  }
  assert.equal(lateSources(out.tabs).filter((l) => l.id === "kv:board-quotes:v1:all").length, 0);
  assert.ok(!kvKeys().includes("board-quotes:v1:all"));
  // Stored prices that really stop still turn those tabs late.
  const stale = judgeTabs({ now, at: new Map([["prices", now - 6 * 60 * MIN]]) });
  assert.equal(stale.tabs.find((x) => x.tab === "crypto")?.level, "red");
});
