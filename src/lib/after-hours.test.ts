//   node --experimental-strip-types --test src/lib/after-hours.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { easternToUtc } from "./outside/release-calendar.ts";
import {
  ARMS,
  armStats,
  backdropOf,
  bandOf,
  bh,
  chipText,
  clockAt,
  descriptive,
  extendedByDay,
  gapStats,
  impliedOpen,
  isThin,
  moverEvents,
  mulberry32,
  nIn100,
  placebo,
  readExtended,
  readsNow,
  rowOf,
  sortRows,
  sparkResults,
  thinText,
  usualMoves,
  usualOf,
  verdicts,
  type StockDay,
} from "./after-hours.ts";

const et = (day: string, h: number, m = 0) => easternToUtc(day, h, m);

test("the clock: phases, the session predicted and the snapshot due", () => {
  // Monday 2026-12-07 is a session; Saturday 12-12 and Sunday 12-13 are not.
  assert.deepEqual(clockAt(et("2026-12-07", 10)), { phase: "regular", day: "2026-12-07", minute: 600, p: "2026-12-07", d: "2026-12-08", slot: null });
  assert.equal(clockAt(et("2026-12-07", 17)).phase, "after");
  assert.equal(clockAt(et("2026-12-07", 17)).slot, null);
  assert.equal(clockAt(et("2026-12-07", 18, 5)).slot, "1800");
  const night = clockAt(et("2026-12-07", 21));
  assert.equal(night.phase, "overnight");
  assert.equal(night.slot, "2000");
  assert.equal(night.d, "2026-12-08");
  const early = clockAt(et("2026-12-08", 3));
  assert.deepEqual([early.phase, early.slot, early.p, early.d], ["overnight", "2000", "2026-12-07", "2026-12-08"]);
  assert.equal(clockAt(et("2026-12-08", 5)).slot, "0400");
  assert.equal(clockAt(et("2026-12-08", 8, 10)).slot, "0800");
  assert.equal(clockAt(et("2026-12-08", 9, 5)).slot, "0925");
  assert.equal(clockAt(et("2026-12-08", 9, 5)).phase, "pre");
  const sat = clockAt(et("2026-12-12", 12));
  assert.deepEqual([sat.phase, sat.slot, sat.p, sat.d], ["closed", "2000", "2026-12-11", "2026-12-14"]);
  // Summer time: 2026-07-01 at 17:30 New York is 21:30 UTC.
  assert.equal(clockAt(Date.parse("2026-07-01T21:30:00Z")).phase, "after");
  // Christmas 2026 (Friday) is a holiday: the evening of the 24th (a half day, close 13:00) is after hours from 13:00.
  assert.equal(clockAt(et("2026-12-24", 14)).phase, "after");
  assert.equal(clockAt(et("2026-12-24", 14)).d, "2026-12-28");
  assert.equal(readsNow(et("2026-12-07", 10)), false);
  assert.equal(readsNow(et("2026-12-07", 16, 30)), true);
  assert.equal(readsNow(et("2026-12-08", 6)), true);
});

function spark(p: string, d: string, bars: Array<[string, number, number, number | null]>, meta: Record<string, unknown>) {
  return { meta, timestamp: bars.map(([day, h, m]) => et(day, h, m) / 1000), indicators: { quote: [{ close: bars.map((b) => b[3]) }] } };
}

test("Yahoo's extended five-minute bars become one reading against the official close", () => {
  const p = "2026-12-07";
  const d = "2026-12-08";
  // Evening read: regular price is p's close.
  const ev = spark(p, d, [[p, 15, 55, 99], [p, 16, 0, 101], [p, 16, 5, null], [p, 19, 55, 104]], { regularMarketPrice: 100, regularMarketTime: et(p, 16) / 1000 + 1 });
  const x = readExtended("ABC", ev, p, d, et(p, 21))!;
  assert.deepEqual([x.ref, x.post, x.postBars, x.pre, x.preBars], [100, 104, 2, null, 0]);
  // Morning read: the series is d's; regularMarketTime still on p.
  const am = spark(p, d, [[d, 4, 0, 105], [d, 9, 20, 107]], { regularMarketPrice: 100, regularMarketTime: et(p, 16) / 1000, chartPreviousClose: 100 });
  const y = readExtended("ABC", am, p, d, et(d, 9, 26))!;
  assert.deepEqual([y.ref, y.pre, y.preBars], [100, 107, 2]);
  // Bars after now are not read; a series of neither day with no reference gives null.
  assert.equal(readExtended("ABC", am, p, d, et(d, 4, 1))!.preBars, 1);
  assert.equal(readExtended("ABC", spark(p, d, [], { regularMarketPrice: 50, regularMarketTime: et("2026-12-04", 16) / 1000 }), p, d, et(d, 5)), null);
  const res = sparkResults({ spark: { result: [{ symbol: "ABC", response: [ev] }, { symbol: "BAD" }] } });
  assert.deepEqual([...res.keys()], ["ABC"]);
});

test("rows, chips and the thin-data words", () => {
  const x = { symbol: "ABC", ref: 100, refDay: "2026-12-07", post: 106.2, postAt: et("2026-12-07", 19), postBars: 4, pre: null, preAt: null, preBars: 0 };
  const r = rowOf(x, 0.02, { v: 12000, n: 3 }, 1000, "earnings after close")!;
  assert.equal(r.leg, "post");
  assert.ok(Math.abs(r.move - 0.062) < 1e-9);
  assert.ok(Math.abs(r.mult! - Math.log(1.062) / 0.02) < 1e-9);
  assert.equal(chipText(r), "After hours +6.2% (3.0x usual move, 12x usual IEX volume) · earnings after close");
  assert.equal(thinText(r), "3 trades on IEX · 4 five-minute bars with a trade (Yahoo)");
  assert.equal(isThin(r), true);
  const pre = rowOf({ ...x, pre: 95, preAt: et("2026-12-08", 9), preBars: 10 }, null, null, null, null)!;
  assert.equal(pre.leg, "pre");
  assert.equal(pre.mult, null);
  assert.equal(chipText(pre), "Pre-market −5.0%");
  assert.equal(rowOf({ ...x, post: null, postAt: null }, 0.02, null, null, null), null);
  const sorted = sortRows([pre, r], "mult");
  assert.deepEqual(sorted.map((z) => z.s + z.leg), ["ABCpost", "ABCpre"]);
  assert.equal(usualOf([3, 1, 2]), 2);
  assert.equal(usualOf([]), null);
  const ev = moverEvents("2026-12-08", [r, pre]);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].id, "2026-12-08|after-hours|ABC");
  assert.match(ev[0].body, /not a forecast/);
});

test("the backdrop and the futures-implied open", () => {
  const p = "2026-12-07";
  const r = spark(p, "2026-12-08", [[p, 15, 50, 6000], [p, 15, 55, 6010], [p, 16, 0, 6012], [p, 21, 0, 6070]], {});
  const b = backdropOf("ES=F", "S&P 500 futures", "since 16:00", r, p, et(p, 22));
  assert.equal(b.ref, 6010);
  assert.equal(b.last, 6070);
  assert.ok(Math.abs(b.move! - (6070 / 6010 - 1)) < 1e-12);
  const day = backdropOf("^N225", "Nikkei", "day change", { meta: { regularMarketPrice: 101, previousClose: 100, regularMarketTime: 1 } }, p, et(p, 22));
  assert.ok(Math.abs(day.move! - 0.01) < 1e-12);
  const io = impliedOpen(600, 6010, 6070)!;
  assert.ok(Math.abs(io.price - 600 * (6070 / 6010)) < 1e-9);
  assert.equal(impliedOpen(null, 1, 1), null);
});

test("hourly bars per day and the usual move", () => {
  const bars = [
    { t: et("2026-12-07", 15, 30), o: 10, c: 10.1 },
    { t: et("2026-12-07", 16), o: 10.2, c: 10.3 },
    { t: et("2026-12-07", 19), o: 10.3, c: 10.4 },
    { t: et("2026-12-08", 4), o: 10.5, c: 10.6 },
    { t: et("2026-12-08", 9), o: 10.7, c: 10.8 },
    { t: et("2026-12-08", 9, 30), o: 11, c: 11 },
  ];
  const m = extendedByDay(bars);
  assert.deepEqual(m.get("2026-12-07"), { p20: 10.4, p0400: null, p0925: null });
  assert.deepEqual(m.get("2026-12-08"), { p20: null, p0400: 10.5, p0925: 10.8 });
  const closes = Array.from({ length: 70 }, (_, i) => 100 * Math.exp(0.01 * (i % 2 ? 1 : -1)));
  const u = usualMoves(closes);
  assert.equal(u[39], null);
  assert.ok(u[60]! > 0.019 && u[60]! < 0.021);
  assert.equal(bandOf(0.5), "quiet");
  assert.equal(bandOf(-1.5), "small");
  assert.equal(bandOf(3), "mid");
  assert.equal(bandOf(4), "large");
  assert.equal(bandOf(null), null);
});

function synthetic(effect: number, seed = 1): StockDay[] {
  const rnd = mulberry32(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const rows: StockDay[] = [];
  const days: string[] = [];
  for (let m = 0; m < 24; m++) for (let k = 1; k <= 20; k++) days.push(`${2024 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-${String(k).padStart(2, "0")}`);
  for (const d of days)
    for (let s = 0; s < 30; s++) {
      const u = 0.02;
      const ah = u * gauss() * 1.5;
      const ext = ah + u * 0.3 * gauss();
      const session = effect * Math.sign(ah) * (Math.abs(ah / u) >= 1 ? 1 : 0) + 0.01 * gauss();
      rows.push({ s: `S${s}`, d, ah, ext, u, gap: 0.8 * ah + 0.002 * gauss(), session, cost: 0.0004, earnings: s % 10 === 0 });
    }
  return rows;
}

test("a planted continuation passes its arms, the gap is carried, and the placebo does not pass", () => {
  const rows = synthetic(0.004);
  const stats = armStats(rows);
  assert.equal(stats.length, ARMS.length);
  const pl = placebo(rows, 200, 11);
  const v = verdicts(stats, pl);
  const small = v.find((a) => a.id === "ah-small")!;
  assert.equal(small.verdict, "continuation");
  assert.ok(small.e! > 0.003);
  assert.ok(pl.every((x) => x <= 0.1), JSON.stringify(pl));
  const g = gapStats(rows, "ah");
  assert.equal(g.carried, true);
  assert.ok(Math.abs(g.b! - 0.8) < 0.05);
  const d = descriptive(rows);
  assert.ok(d.find((x) => x.signal === "ah" && x.band === "small" && x.side === "up")!.sessionSame! > 0.6);
});

test("no planted effect: no arm passes; too few members reads too few to tell; a reversal after costs reads reversal", () => {
  const none = verdicts(armStats(synthetic(0, 3)), ARMS.map(() => 0));
  assert.ok(none.every((a) => a.verdict === "no edge" || a.verdict === "too few to tell"), JSON.stringify(none.map((a) => [a.id, a.verdict])));
  const few = verdicts(armStats(synthetic(0.004).slice(0, 2000)), ARMS.map(() => 0));
  assert.ok(few.every((a) => a.verdict === "too few to tell"));
  const rev = verdicts(armStats(synthetic(-0.004, 5)), ARMS.map(() => 0));
  assert.equal(rev.find((a) => a.id === "ah-mid")!.verdict, "reversal");
  // A placebo passing in more than 10% of draws voids the arm.
  const v = verdicts(armStats(synthetic(0.004)), ARMS.map(() => 0.2));
  assert.ok(v.every((a) => a.verdict === "void" || a.verdict === "too few to tell"));
  // Costs above the edge: the direction holds but the arm does not pass.
  const costly = synthetic(0.004).map((r) => ({ ...r, cost: 0.01 }));
  assert.equal(verdicts(armStats(costly), ARMS.map(() => 0)).find((a) => a.id === "ah-small")!.verdict, "no edge");
});

test("Benjamini-Hochberg and the N in 100 words", () => {
  const a = bh([0.01, 0.04, null, 0.03]);
  assert.ok(Math.abs(a[0]! - 0.03) < 1e-12);
  assert.ok(Math.abs(a[1]! - 0.04) < 1e-12);
  assert.equal(a[2], null);
  assert.equal(nIn100(0.623, 100), "62 in 100");
  assert.equal(nIn100(0.623, 10), "–");
});
