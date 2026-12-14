import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PREFS,
  atomFeed,
  betLine,
  cleanPrefs,
  cleanSymbols,
  cleanTrackedBet,
  inQuiet,
  minutesIn,
  nextEventsFor,
  outboxRows,
  rangeBreakEvents,
  releasable,
  settledEvents,
} from "./rules.ts";

test("defaults: only range breaks and settled bets go out at once; quiet 22:00-07:00 New York", () => {
  assert.deepEqual(DEFAULT_PREFS.immediate, ["range-break", "bet-settled"]);
  assert.equal(DEFAULT_PREFS.quietFrom, 22 * 60);
  assert.equal(DEFAULT_PREFS.quietTo, 7 * 60);
  assert.equal(DEFAULT_PREFS.tz, "America/New_York");
});

test("quiet hours wrap midnight and follow New York time, daylight saving included", () => {
  // 2026-12-14 03:30Z = 22:30 EST (inside); 12:30Z = 07:30 EST (outside); 11:59Z = 06:59 EST (inside).
  assert.equal(minutesIn("America/New_York", Date.parse("2026-12-14T03:30:00Z")), 22 * 60 + 30);
  assert.equal(inQuiet(DEFAULT_PREFS, Date.parse("2026-12-14T03:30:00Z")), true);
  assert.equal(inQuiet(DEFAULT_PREFS, Date.parse("2026-12-14T12:30:00Z")), false);
  assert.equal(inQuiet(DEFAULT_PREFS, Date.parse("2026-12-14T11:59:00Z")), true);
  // July: EDT, 11:30Z = 07:30 EDT (outside).
  assert.equal(inQuiet(DEFAULT_PREFS, Date.parse("2026-07-14T11:30:00Z")), false);
  // A window that does not wrap, and an empty one (from == to: never quiet).
  assert.equal(inQuiet({ ...DEFAULT_PREFS, quietFrom: 60, quietTo: 120 }, Date.parse("2026-12-14T06:30:00Z")), true);
  assert.equal(inQuiet({ ...DEFAULT_PREFS, quietFrom: 300, quietTo: 300 }, Date.parse("2026-12-14T10:00:00Z")), false);
});

test("settings are cleaned, never guessed", () => {
  assert.deepEqual(cleanPrefs({ immediate: ["range-break", "board", "nonsense"], quietFrom: 1300, quietTo: 400, tz: "America/Chicago" }), { immediate: ["range-break", "board"], quietFrom: 1300, quietTo: 400, tz: "America/Chicago" });
  assert.deepEqual(cleanPrefs({ quietFrom: 5000, tz: "Mars/Olympus" }), DEFAULT_PREFS);
  assert.deepEqual(cleanPrefs(null), DEFAULT_PREFS);
  assert.deepEqual(cleanPrefs({ immediate: [] }).immediate, []);
});

test("symbols: upper case, unique, shaped like a ticker, at most 300", () => {
  assert.deepEqual(cleanSymbols(["aapl", "AAPL", " msft ", "BTC-USD", "<script>", "", 5, "ES=F", "^GSPC"]), ["AAPL", "MSFT", "BTC-USD", "ES=F", "^GSPC"]);
  assert.equal(cleanSymbols(Array.from({ length: 400 }, (_, i) => `S${i}`)).length, 300);
  assert.deepEqual(cleanSymbols("AAPL"), []);
});

test("a tracked bet: known venue, safe id, a side, own price 0-1, no order fields", () => {
  assert.deepEqual(cleanTrackedBet({ venue: "kalshi", id: "KXFED-26DEC-T4.25", side: "no", paid: 0.42, contracts: 10, note: " fed hold " }), { venue: "kalshi", id: "KXFED-26DEC-T4.25", side: "no", paid: 0.42, contracts: 10, note: "fed hold" });
  assert.deepEqual(cleanTrackedBet({ venue: "polymarket", id: "123456", side: "yes" }), { venue: "polymarket", id: "123456", side: "yes", paid: null, contracts: null, note: "" });
  assert.equal(cleanTrackedBet({ venue: "betfair", id: "1", side: "yes" }), null);
  assert.equal(cleanTrackedBet({ venue: "kalshi", id: "a b;drop", side: "yes" }), null);
  assert.equal(cleanTrackedBet({ venue: "kalshi", id: "X", side: "maybe" }), null);
  assert.equal(cleanTrackedBet({ venue: "kalshi", id: "X", side: "yes", paid: 42 }), null);
  assert.equal(cleanTrackedBet({ venue: "kalshi", id: "X", side: "yes", contracts: -1 }), null);
});

const row = (symbol: string, lo5: number | null, hi5: number | null, lo20: number | null, hi20: number | null) => ({ symbol, lo5, hi5, lo20, hi20 });

test("range breaks: the last close against the passed 5-session range, then the 20-session range, never after", () => {
  const base = { slot: "2026-12-11", h5End: "2026-12-18", h20End: "2027-01-12", rows: [row("AAPL", 190, 210, 180, 220), row("MSFT", 400, 440, 380, 460), row("NVDA", null, null, null, null)] };
  const closes = new Map([
    ["AAPL", { day: "2026-12-15", close: 212.5 }],
    ["MSFT", { day: "2026-12-15", close: 420 }],
    ["NVDA", { day: "2026-12-15", close: 1 }],
  ]);
  const ev = rangeBreakEvents({ ...base, closes });
  assert.equal(ev.length, 1);
  assert.equal(ev[0].id, "range|2026-12-11|5|AAPL|above");
  assert.equal(ev[0].kind, "range-break");
  assert.equal(ev[0].symbol, "AAPL");
  assert.match(ev[0].title, /AAPL closed above its 5-session range/);
  assert.match(ev[0].body, /80 in 100/);
  assert.match(ev[0].body, /not advice/i);
  // Inside the 20-session part: compared with the 20-session band only.
  const later = rangeBreakEvents({ ...base, closes: new Map([["AAPL", { day: "2026-12-22", close: 212.5 }], ["MSFT", { day: "2026-12-22", close: 379 }]]) });
  assert.deepEqual(later.map((e) => e.id), ["range|2026-12-11|20|MSFT|below"]);
  // A close not after the range's day, or past its 20 sessions, says nothing.
  assert.deepEqual(rangeBreakEvents({ ...base, closes: new Map([["AAPL", { day: "2026-12-11", close: 500 }]]) }), []);
  assert.deepEqual(rangeBreakEvents({ ...base, closes: new Map([["AAPL", { day: "2027-01-13", close: 500 }]]) }), []);
});

test("settled bets: one event per tracked bet once its result is stored; a void says so", () => {
  const tracked = [
    { venue: "kalshi", id: "A", side: "yes" as const, event: "Fed in December", outcome: "Hold", paid: 0.6 },
    { venue: "polymarket", id: "B", side: "no" as const, event: "Snow in NYC", outcome: "Yes", paid: null },
    { venue: "kalshi", id: "C", side: "yes" as const, event: "Open", outcome: "x", paid: null },
  ];
  const results = new Map<string, boolean | null>([["kalshi|A", true], ["polymarket|B", null]]);
  const ev = settledEvents(tracked, results);
  assert.deepEqual(ev.map((e) => e.id), ["settled|kalshi|A|yes", "settled|polymarket|B|no"]);
  assert.match(ev[0].title, /settled YES/);
  assert.match(ev[0].body, /you hold YES/i);
  assert.match(ev[1].title, /voided/);
  assert.equal(ev[0].kind, "bet-settled");
});

test("outbox rows take 'immediate' from the person's settings when written", () => {
  const events = [
    { id: "a", kind: "range-break", symbol: "AAPL", title: "t", body: "b" },
    { id: "b", kind: "board", symbol: "AAPL", title: "t", body: "b" },
  ];
  const rows = outboxRows("pat", events, DEFAULT_PREFS);
  assert.deepEqual(rows.map((r) => [r.id, r.immediate]), [["a", true], ["b", false]]);
  assert.equal(rows[0].person, "pat");
});

test("release: immediate rows not yet released, only outside quiet hours", () => {
  const pending = [
    { person: "pat", id: "a", immediate: true, released_at: null },
    { person: "pat", id: "b", immediate: false, released_at: null },
    { person: "pat", id: "c", immediate: true, released_at: "2026-12-14T10:00:00Z" },
  ];
  assert.deepEqual(releasable(pending, DEFAULT_PREFS, Date.parse("2026-12-14T15:00:00Z")).map((r) => r.id), ["a"]);
  assert.deepEqual(releasable(pending, DEFAULT_PREFS, Date.parse("2026-12-14T04:00:00Z")), []);
});

test("Atom feed: escaped, ordered newest first, no token in it", () => {
  const xml = atomFeed({
    id: "urn:pulse-desk:alerts:abc",
    updated: "2026-12-14T15:00:00.000Z",
    link: "https://example.test/?tab=today",
    entries: [
      { id: "x1", title: "AAPL <closed> above & beyond", body: "b1", made_at: "2026-12-14T14:00:00.000Z", kind: "range-break" },
      { id: "x2", title: "later", body: "b2", made_at: "2026-12-14T15:00:00.000Z", kind: "board" },
    ],
  });
  assert.match(xml, /^<\?xml version="1.0" encoding="utf-8"\?>/);
  assert.match(xml, /<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/);
  assert.match(xml, /AAPL &lt;closed&gt; above &amp; beyond/);
  assert.ok(xml.indexOf("later") < xml.indexOf("AAPL"));
  assert.doesNotMatch(xml, /[?&]k=/);
});

test("next events in 7 days from the stored company calendar", () => {
  const ev = nextEventsFor({ e: ["2026-12-17", "a", 1], x: "2026-12-30", s: ["2026-12-16", "2-for-1"] }, "2026-12-14", 7);
  assert.deepEqual(ev.map((e) => [e.kind, e.date]), [["split", "2026-12-16"], ["earnings", "2026-12-17"]]);
  assert.match(ev[1].words, /after the close/);
  assert.match(ev[1].words, /confirmed/);
  assert.deepEqual(nextEventsFor(undefined, "2026-12-14", 7), []);
});

test("bet line: the held side's price, its change since the last daily mark, and the result once settled", () => {
  const open = betLine({ side: "no", paid: 0.3, contracts: 10 }, { price: 0.62, bid: 0.6, ask: 0.64 }, 0.55, undefined);
  assert.equal(open.state, "open");
  assert.ok(Math.abs(open.now! - 0.38) < 1e-9);
  assert.ok(Math.abs(open.change! - -0.07) < 1e-9);
  assert.ok(Math.abs(open.perContract! - 0.08) < 1e-9);
  const won = betLine({ side: "yes", paid: 0.6, contracts: null }, null, null, true);
  assert.equal(won.state, "won");
  assert.ok(Math.abs(won.perContract! - 0.4) < 1e-9);
  assert.equal(betLine({ side: "no", paid: 0.6, contracts: null }, null, null, true).state, "lost");
  assert.equal(betLine({ side: "no", paid: null, contracts: null }, null, null, null).state, "void");
  assert.equal(betLine({ side: "yes", paid: null, contracts: null }, null, null, undefined).state, "unknown");
});

test("tracked bets join the bets-grade job's queue, so a bet a person tracks gets a result (no new grading step)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../bets.server.ts", import.meta.url), "utf8");
  const queue = src.slice(src.indexOf("export async function gradeBets"), src.indexOf("if (!due.length) return \"no closed bets to grade\""));
  assert.ok(queue.includes("union all select venue, id, closes_at from tracked_bets where closes_at > now() - interval '200 days'"));
});
