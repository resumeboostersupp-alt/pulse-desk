// Math audit round 2 (2026-12-08): one test per fix, each failing on the code before it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coinGap, entriesNote, lastUsableBar } from "./collector-rules.ts";
import { noteState } from "./collector-budget.ts";
import { fmt } from "./signals.ts";
import { baseHorizon, baseWords, whyLines, type WhyInput } from "./buying-windows-why.ts";
import { basisFuture, chicagoNoonUtc } from "./mars-cash.ts";
import { polyRateOf } from "./favourite-quote.ts";
import { kalshiOrderFee } from "./bets.ts";

test("entries: coins read before the source has the finished day's close wait; they are not a failed run", () => {
  // 00:05 UTC on 2026-12-08: Yahoo's newest bar with a close is the 6th (the 7th carries no close yet, no 8th bar).
  const days = ["2026-12-05", "2026-12-06"];
  assert.equal(lastUsableBar(days, "2026-12-07", true), -1);
  assert.equal(coinGap(days, "2026-12-07"), "not yet");
  assert.equal(coinGap([...days, "2026-12-08"], "2026-12-07"), "no close");
  const note = entriesNote({ rows: 0, asked: 12, loaded: 12, noClose: 0, notYet: 12, wantOthers: false, retry: null, coinDay: "2026-12-07" });
  assert.equal(note, "entries 0; 12 coins wait for the price source's 2026-12-07 close");
  assert.equal(noteState(note), "ok");
  // Before the fix the same run's note was the bare "entries 0", read as a failed run.
  assert.equal(noteState("entries 0"), "failed");
});

test("entries: a source that answered nothing still fails, with its reason; written rows keep their note", () => {
  const none = entriesNote({ rows: 0, asked: 30, loaded: 0, noClose: 0, notYet: 0, wantOthers: true, retry: null, coinDay: "2026-12-07" });
  assert.match(none, /did not load/);
  assert.equal(noteState(none), "failed");
  assert.equal(entriesNote({ rows: 840, asked: 30, loaded: 30, noClose: 0, notYet: 0, wantOthers: true, retry: null, coinDay: "2026-12-07" }), "entries 840");
  const skipped = entriesNote({ rows: 0, asked: 12, loaded: 12, noClose: 12, notYet: 0, wantOthers: false, retry: null, coinDay: "2026-12-05" });
  assert.equal(skipped, "entries 0; 12 coins skipped, the price source has no close for 2026-12-05");
  assert.equal(noteState(skipped), "degraded");
  const retry = entriesNote({ rows: 0, asked: 2, loaded: 2, noClose: 0, notYet: 0, wantOthers: false, retry: 2, coinDay: "2026-12-07" });
  assert.equal(noteState(retry), "ok");
});

test("prices under a tenth of a cent keep three significant figures (BONK read as 0.00)", () => {
  assert.equal(fmt(0.00000191), "0.00000191");
  assert.equal(fmt(0.00123), "0.0012", "from 0.001 up, as before");
  assert.equal(fmt(0.0505), "0.0505");
  assert.equal(fmt(46870.11), "46,870.11");
  assert.equal(fmt(0), "0.00");
});

const leg = (signalId: string, opened: string, endsOn: string) => ({
  signalId, opened, endsOn, zone: { anchor: 10, low: 9, top: 11, past: 12, move: 0.03 } as never, spark: Array.from({ length: 60 }, (_, k) => 10 + k * 0.01),
  last: 10.6, lastDay: opened, baseUp: 0.2, baseR: -0.01,
});

test("buying windows: base-rate stretches are named by the window's own horizon, not always 20 sessions", () => {
  // High tight flag: 60 sessions. 2026-12-07 + 60 NYSE sessions = 2027-03-05.
  const htf = leg("breakout-htf-stocks", "2026-12-07", "2027-03-05");
  assert.equal(baseHorizon(htf), 60);
  assert.match(baseWords(htf, "stock") ?? "", /of its 60-session stretches/);
  const input: WhyInput = { leg: htf as WhyInput["leg"], evidence: null, facts: null, today: "2026-12-08" };
  const against = whyLines(input).find((l) => l.key === "against")!;
  assert.match([against.text, ...against.details].join(" "), /of its 60-session stretches/);
  assert.doesNotMatch([against.text, ...against.details].join(" "), /20-session stretches/);
  // A 20-session Under $10 arm still says 20.
  assert.equal(baseHorizon(leg("cheap-arm-b", "2026-12-07", "2027-01-06")), 20);
});

test("livestock last trade ends at noon Central: 17:00 UTC in summer, 18:00 UTC in winter", () => {
  assert.equal(new Date(chicagoNoonUtc("2026-12-31")).toISOString(), "2026-12-31T18:00:00.000Z");
  assert.equal(new Date(chicagoNoonUtc("2027-06-30")).toISOString(), "2027-06-30T17:00:00.000Z");
  // June 2027 live cattle stops at noon CDT on 30 June; at 17:30 UTC it has expired and August is the nearest.
  const curve = { points: [{ price: 210, date: "2027-06-30", label: "Jun", month: "2027-06" }, { price: 212, date: "2027-06-30", label: "Aug", month: "2027-08" }] };
  const f = basisFuture("LE", curve, { price: null, asOf: null }, Date.parse("2027-06-30T17:30:00Z"));
  assert.equal(f?.label, "Aug 2027");
});

test("Polymarket: a listing whose fee curve has another exponent is not read at the p(1-p) rate", () => {
  assert.equal(polyRateOf({ feesEnabled: true, feeSchedule: { rate: 0.05, exponent: 1 } }), 0.05);
  assert.equal(polyRateOf({ feesEnabled: true, feeSchedule: { rate: 0.05 } }), 0.05);
  assert.equal(polyRateOf({ feesEnabled: true, feeSchedule: { rate: 0.25, exponent: 2 } }), null);
  assert.equal(polyRateOf({ feesEnabled: false }), 0);
});

test("Kalshi fee by hand: 100 contracts at 94 cents pay 40 cents, one pays a cent", () => {
  // 0.07 x 100 x 0.94 x 0.06 = $0.3948, rounded up to the cent.
  assert.equal(kalshiOrderFee(0.94, 100), 0.4);
  assert.equal(kalshiOrderFee(0.94, 1), 0.01);
  assert.equal(kalshiOrderFee(0.5, 1), 0.02);
  assert.equal(kalshiOrderFee(0.5, 100), 1.75);
});

test("likeliest winners: event and close times are New York time, labelled", async () => {
  const { etWhen } = await import("./favourite-quote.ts");
  assert.equal(etWhen("2027-01-08T15:00:00Z"), "Jan 8, 10:00 AM ET");
  assert.equal(etWhen("2026-12-13T21:00:00Z"), "Dec 13, 4:00 PM ET");
  assert.equal(etWhen(null), "–");
});

test("signed percents use the true minus and no sign on zero (Under $10, speeding-up path, feed panels)", async () => {
  const { pct } = await import("./cheap-context.ts");
  assert.equal(pct(-0.58), "−58%");
  assert.equal(pct(0.27), "+27%");
  assert.equal(pct(-0.0001), "0%");
  const { revenueAcceleration, yoySeries } = await import("./revenue-accel.ts");
  const ends = ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
  const a = revenueAcceleration(yoySeries([100, 100, 100, 100, 75, 99, 127].map((v, i) => ({ end: ends[i], revenue: { lo: v, hi: v } }))));
  assert.equal(a.text, "speeding up: −25% → −1% → 27%");
  // feed-panel.tsx is a component file; its pct is pinned by its source text.
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/feed-panel.tsx", import.meta.url), "utf8");
  assert.match(src, /return `\$\{x < 0 \? "−" : sign \? "\+" : ""\}\$\{text\}%`;/);
});
