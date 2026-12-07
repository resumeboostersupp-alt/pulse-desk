// The markets tabs upgrade (2026-12-07): the leads over the price lists, the fund 5/20-day columns, Live's 20-session
// breadth, the radar's waiting note and the Futures year column. Pure helpers and fixed inputs; no network.
//   node --experimental-strip-types --test src/lib/tabs-markets.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bookLead, dayLead, moversOf, PEGGED } from "./markets-lead.ts";
import { fundTrend, newestDay, sparkDaily } from "./fund-trends.ts";
import { up20Of } from "./live-now.ts";
import { radarWaitNote } from "./board.server.ts";
import { changesFrom, type Close } from "./tab-extras.ts";

const DAY = 86400_000;

test("bookLead counts up and down, keeps the biggest each way and drops bad or stale rows", () => {
  const rows = [
    { id: "a", symbol: "A", price: 10, change: 0.02, asOf: 100 },
    { id: "b", symbol: "B", price: 10, change: -0.03, asOf: 100 },
    { id: "c", symbol: "C", price: 10, change: 0.05 - 1e-9, asOf: 100 },
    { id: "d", symbol: "D", price: 0, change: 0.5, asOf: 100 },
    { id: "e", symbol: "E", price: 10, change: 7, asOf: 100 },
    { id: "f", symbol: "F", price: 10, change: -0.01, asOf: 10 },
    { id: "g", symbol: "G", price: 10, change: 0, asOf: 100 },
  ];
  const all = bookLead(rows, 2);
  assert.equal(all.counted, 5);
  assert.equal(all.up, 2);
  assert.equal(all.down, 2);
  assert.deepEqual(all.top.map((r) => r.id), ["c", "a"]);
  assert.deepEqual(all.bottom.map((r) => r.id), ["b", "f"]);
  const fresh = bookLead(rows, 3, 50);
  assert.equal(fresh.counted, 4);
  assert.deepEqual(fresh.bottom.map((r) => r.id), ["b"]);
  assert.deepEqual(bookLead([], 3).top, []);
});

test("dayLead names the biggest rise and fall and leaves a side empty when nothing moved that way", () => {
  const d = dayLead([{ name: "Gold", d1: 0.01 }, { name: "Oil", d1: -0.02 }, { name: "Corn", d1: null }, { name: "Wheat", d1: 0.03 }]);
  assert.deepEqual(d, { up: 2, down: 1, top: { name: "Wheat", d1: 0.03 }, bottom: { name: "Oil", d1: -0.02 } });
  assert.equal(dayLead([{ name: "Gold", d1: 0.01 }]).bottom, null);
});

test("moversOf skips fixed-price coins and thin coins", () => {
  const rows = [
    { coin: "USDC", traded: 1e9, m: 0.001 },
    { coin: "BTC", traded: 5e9, m: 0.02 },
    { coin: "ETH", traded: 2e9, m: -0.04 },
    { coin: "TINY", traded: 1e3, m: 0.9 },
    { coin: "SOL", traded: 2e6, m: null },
  ];
  const r = moversOf(rows, (x) => x.m);
  assert.equal(r.up?.coin, "BTC");
  assert.equal(r.down?.coin, "ETH");
  assert.equal(r.counted, 2);
  assert.ok(PEGGED.has("USDT") && PEGGED.has("PAXG") && !PEGGED.has("BTC"));
});

test("sparkDaily and fundTrend give the 5- and 20-session changes the scan would", () => {
  const t0 = Date.parse("2026-10-01T20:00:00Z") / 1000;
  const closes = Array.from({ length: 30 }, (_, i) => 100 + i);
  const json = {
    spark: {
      result: [
        { symbol: "SPY", response: [{ timestamp: closes.map((_, i) => t0 + i * 86400), indicators: { quote: [{ close: closes }] } }] },
        { symbol: "BAD", response: [{ timestamp: [t0], indicators: { quote: [{ close: [null] }] } }] },
      ],
    },
  };
  const m = sparkDaily(json);
  assert.equal(m.size, 1);
  const f = fundTrend(m.get("SPY"));
  assert.ok(Math.abs((f.ret5 ?? 0) - (129 / 124 - 1)) < 1e-12);
  assert.ok(Math.abs((f.ret20 ?? 0) - (129 / 109 - 1)) < 1e-12);
  assert.equal(f.day, "2026-10-30");
  const short = fundTrend({ t: [1, 2, 3, 4, 5, 6], c: [1, 2, 3, 4, 5, 6] });
  assert.ok(short.ret5 != null);
  assert.equal(short.ret20, null);
  assert.deepEqual(fundTrend(null), { ret5: null, ret20: null, day: null });
  assert.equal(newestDay([f, { ret5: null, ret20: null, day: "2026-11-02" }, { ret5: null, ret20: null, day: null }]), "2026-11-02");
  assert.equal(sparkDaily({}).size, 0);
});

test("up20Of is the share of stocks up over 20 sessions, ignoring missing ones", () => {
  assert.deepEqual(up20Of([0.1, -0.2, null, 0.3, Number.NaN]), { up20: 2 / 3, counted20: 3 });
  assert.deepEqual(up20Of([]), { up20: null, counted20: 0 });
});

test("radarWaitNote says the read is under way, paused, or not started", () => {
  assert.match(radarWaitNote(null), /has not stored a session yet/);
  assert.match(radarWaitNote({ day: "2026-12-07", cursor: 1234 }), /still reading the 2026-12-07 session \(1,234 markets read so far\)/);
  assert.match(radarWaitNote(JSON.stringify({ day: "2026-12-07", cursor: 0 })), /\(starting\)/);
  assert.match(radarWaitNote({ day: "2026-12-07", cursor: 5, note: "refused with 429" }), /is paused: its price source refused with 429/);
});

test("Futures 1-year change needs a history reaching past a year: the reader asks Yahoo for two", () => {
  // Weekday closes the way Yahoo's range=1y answers: the first bar falls a day or two after the year cut.
  const weekdays = (days: number): Close[] => {
    const end = Date.parse("2026-12-04T21:00:00Z");
    const out: Close[] = [];
    for (let i = days; i >= 0; i--) {
      const t = end - i * DAY;
      const wd = new Date(t).getUTCDay();
      if (wd !== 0 && wd !== 6) out.push({ t, c: 100 + (days - i) * 0.1 });
    }
    return out;
  };
  assert.equal(changesFrom(weekdays(363)).y1, null);
  assert.notEqual(changesFrom(weekdays(730)).y1, null);
  const src = readFileSync(new URL("./tab-extras.server.ts", import.meta.url), "utf8");
  assert.match(src, /v8\/finance\/chart\/\$\{encodeURIComponent\(feed\)\}\?interval=1d&range=2y/);
});
