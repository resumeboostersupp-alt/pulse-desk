// dataaudit3 stage B (2026-12-14): fixes from the per-tab sweep (research/dataaudit3-findings.md). Written before
// the fixes; each failed first.
//
//   node --experimental-strip-types --test src/lib/dataaudit3-b.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addHolding } from "./holdings.ts";
import { fromKalshi } from "./bets.ts";
import { releaseText } from "./live-now.ts";
import { realizedVol } from "./macro-markets.ts";
import { RSI_FLAT } from "./rsi-flat.ts";
import { rsiFrom } from "./screen-all.ts";
import { analyze } from "./signals.ts";

test("B1 holdings: a coin bought below a hundredth of a cent keeps its price (SHIB at $0.00001234 was stored as 0)", () => {
  const m = { id: "SHIB-USD", symbol: "SHIB", name: "Shiba Inu", kind: "crypto" };
  assert.equal(addHolding([], m, 0.00001234, "2026-12-14").list[0].paid, 0.00001234);
  assert.equal(addHolding([], m, 0.00034, "2026-12-14").list[0].paid, 0.00034);
  assert.equal(addHolding([], m, 123.456789, "2026-12-14").list[0].paid, 123.46);
});

test("B2 Kalshi day change: a quote whose spread is too wide to give a mid shows no change (was last trade minus yesterday's mid)", () => {
  const event = { event_ticker: "KXT-1", series_ticker: "KXT", title: "Will it?", category: "Economics", mutually_exclusive: false, markets: [] as unknown[] };
  const market = (bid: string, ask: string, last: string) => ({ ticker: "KXT-1-A", yes_sub_title: "Yes", status: "active", yes_bid_dollars: bid, yes_ask_dollars: ask, last_price_dollars: last, previous_yes_bid_dollars: "0.40", previous_yes_ask_dollars: "0.44", close_time: "2027-01-01T00:00:00Z" });
  const wide = fromKalshi({ ...event, markets: [market("0.30", "0.60", "0.50")] } as never);
  assert.equal(wide[0]?.changeDay ?? null, null);
  const tight = fromKalshi({ ...event, markets: [market("0.45", "0.47", "0.46")] } as never);
  assert.ok(tight[0] && Math.abs((tight[0].changeDay ?? NaN) - 0.04) < 1e-9);
});

test("B3 releases: a higher unemployment rate or claims count than expected is not toned as good", () => {
  assert.equal(releaseText("Unemployment rate", 4.3, 4.1).tone, "down");
  assert.equal(releaseText("Initial jobless claims", 250, 230).tone, "down");
  assert.equal(releaseText("Nonfarm payrolls", 250, 230).tone, "up");
});

test("B4 volatility: a currency's year is 260 trading days, as indicators.ts uses", () => {
  const bars = Array.from({ length: 21 }, (_, i) => ({ t: Date.UTC(2026, 0, 1 + i), c: 100 * Math.exp((i % 2 ? 0.005 : -0.005) * (i ? 1 : 0)) }));
  const v252 = realizedVol(bars, 20)!;
  const v260 = realizedVol(bars, 20, "fx")!;
  assert.ok(Math.abs(v260 / v252 - Math.sqrt(260 / 252)) < 1e-3);
});

test("B5 RSI on flat closes is 50 wherever a display shows it (owner default; one switch)", () => {
  assert.equal(RSI_FLAT, 50);
  assert.equal(rsiFrom(0, 0), 50);
  assert.equal(rsiFrom(0.5, 0), 100);
  // The chart-patterns chip (signals.ts): 20 flat closes at the end of a moving series read 100 before.
  const closes = [...Array.from({ length: 240 }, (_, i) => 100 + Math.sin(i) * 2), ...Array(20).fill(101)];
  const a = analyze(closes.map((c, i) => ({ t: Date.UTC(2026, 0, 1) + i * 86400_000, o: c, h: c * 1.01, l: c * 0.99, c, v: 1000 })));
  // A fully flat 14-session tail also has no typical move, so the chart-patterns reading is not drawn at all; where it is,
  // a flat RSI window reads 50.
  assert.ok(a == null || a.rsi === 50, `${a?.rsi}`);
});

test("B7 crowd-vs-ours miss score: a one-winner field priced above 100 in all is scaled to 100 first; ladders are not", async () => {
  const { pickRecord } = await import("./pick-record.ts");
  const row = (label: string, crowd: number, hit: boolean, oneWinner = true) => ({ group: "Weather", title: "High in NYC", slot: "2026-12-10", label, crowd, ours: 0.25, hit, oneWinner });
  const field = [row("40° or below", 0.27, true), row("41° to 42°", 0.27, false), row("43° to 44°", 0.27, false), row("45° or above", 0.27, false)];
  const t = pickRecord(field).find((x) => x.group === "Weather")!;
  // Normalised to 0.25 each: (0.75² + 3 x 0.25²) / 4 = 0.1875, the same as ours.
  assert.ok(t.crowdMiss != null && Math.abs(t.crowdMiss - 0.1875) < 1e-9, `${t.crowdMiss}`);
  const ladder = [row("Above 40°", 0.6, true, false), row("Above 42°", 0.5, true, false)];
  const l = pickRecord(ladder).find((x) => x.group === "Weather")!;
  assert.ok(l.crowdMiss != null && Math.abs(l.crowdMiss - (0.4 ** 2 + 0.5 ** 2) / 2) < 1e-9, `${l.crowdMiss}`);
});
