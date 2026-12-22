// node --experimental-strip-types --test src/lib/session-axis.test.ts
// charts1 (owner 2026-12-22, CAL's 5D chart: "These charts not good ... Please make the charts really good"): the
// session axis, the bar-size rule, lines that never cross a hole, the indicators' minimum bars, and the summary's period.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BAR_RULE, NEEDS, aggregateBars, axisTicks, barRule, barWord, nearestIndex, needFor, sessionAxis, sessionCount, tipSide, withBreaks, type AxisBar } from "./session-axis.ts";
import { adx, anchoredVwap, atr, bollinger, donchian, ema, ichimoku, macd, obv, rsi, sma, stochRsi } from "./indicators.ts";
import { chartSummary } from "./chart-kit.ts";
import { chartRows } from "./chart-rows.ts";

const MIN = 60_000;
const TZ = "America/New_York";
// Five US sessions, Wednesday to the next Tuesday, around a weekend. 14:30Z is 9:30 ET in winter. Dates are built from
// a fixed past week: the axis has no clock in it, so the date never goes stale.
const DAYS = ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"];
const open = (d: string) => Date.parse(`${d}T14:30:00Z`);
/** A regular session of `barMin`-minute bars (9:30 to 16:00 ET), a gentle walk with a range and a volume. */
function session(d: string, barMin: number, from = 100, skip: readonly number[] = []): AxisBar[] {
  const out: AxisBar[] = [];
  const n = 390 / barMin;
  for (let i = 0; i < n; i++) {
    if (skip.includes(i)) continue;
    const c = from + Math.sin(i / 7) + i * 0.01;
    out.push({ t: open(d) + i * barMin * MIN, o: c - 0.05, h: c + 0.2, l: c - 0.2, c, v: 1000 + i, s: "regular" });
  }
  return out;
}
const fiveDay = (barMin = 5) => DAYS.flatMap((d, k) => session(d, barMin, 100 + k));

test("item 1: on a session axis a night or a weekend takes no room: each day's first bar is one slot after the day before's last", () => {
  const bars = fiveDay();
  const ax = sessionAxis(bars, { barMs: 5 * MIN, tz: TZ, weekdays: true });
  assert.equal(ax.holes.length, 0, "no empty slot anywhere: 5 full sessions");
  assert.equal(ax.xs.at(-1), bars.length - 1, "390 bars on 390 slots: closed time adds none");
  assert.equal(ax.sessions.length, 5);
  for (let k = 1; k < 5; k++) {
    const first = ax.sessions[k].x;
    assert.equal(ax.xs[ax.xs.indexOf(first) - 1], first - 1, `${DAYS[k]} opens one slot after the close before`);
  }
  // Friday 16:00 to Monday 9:30 (65.5 hours) sits inside one half slot.
  const friLast = bars.filter((b) => b.t < open("2026-12-21")).length - 1;
  const sat = Date.parse("2026-12-19T17:00:00Z");
  assert.ok(ax.xOf(sat) > ax.xs[friLast] && ax.xOf(sat) <= ax.xs[friLast] + 0.5, "the weekend is a separator, not a stretch");
  assert.equal(ax.xOf(bars[100].t), ax.xs[100], "a bar's own time is its place");
  assert.equal(ax.tAt(ax.xs[200] + 0.3), bars[200].t);
});

test("item 1: on the old time axis the same 5D chart gave closed time most of its width (the photo's flat lines)", () => {
  const bars = fiveDay();
  const total = bars.at(-1)!.t - bars[0].t;
  const open5 = bars.length * 5 * MIN;
  assert.ok(1 - open5 / total > 0.7, "over 70% of a time axis was nights and the weekend");
});

test("item 1: daily bars skip weekends and holidays; a missing session keeps one empty slot; days ahead count weekdays", () => {
  const days = ["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28"];
  const bars = days.map((d) => ({ t: Date.parse(`${d}T14:30:00Z`) }));
  const ax = sessionAxis(bars, { barMs: null, tz: "UTC", weekdays: true });
  assert.deepEqual(ax.xs, [0, 1, 2, 3, 4, 5, 6], "Friday to Monday and the Christmas holiday take no slot");
  const missing = days.map((_, i) => i === 3);
  const ax2 = sessionAxis(bars, { barMs: null, tz: "UTC", weekdays: true, missing });
  assert.deepEqual(ax2.xs, [0, 1, 2, 4, 5, 6, 7], "a session the read lacks keeps its slot");
  assert.deepEqual(ax2.holes, [3]);
  // Thursday Dec 31 is three weekdays after Monday Dec 28.
  assert.equal(ax.xOf(Date.parse("2026-12-31T12:00:00Z")), 6 + 3);
  assert.equal(ax.xOf(Date.parse("2026-12-19T12:00:00Z")), 1.5, "a Saturday catalyst sits between Friday and Monday");
  const coin = sessionAxis(bars, { barMs: null, tz: "UTC", weekdays: false });
  assert.equal(coin.xOf(Date.parse("2027-01-04T12:00:00Z")), 6 + 7, "a coin's days ahead are calendar days");
});

test("item 2: a hole inside a session breaks every line; the step from one session to the next does not", () => {
  const bars = [...session(DAYS[0], 5, 100, [30, 31, 32]), ...session(DAYS[1], 5, 101)];
  const ax = sessionAxis(bars, { barMs: 5 * MIN, tz: TZ, weekdays: true });
  assert.deepEqual(ax.holes, [30, 31, 32], "three missing 5-minute bars keep their three slots");
  const rows = chartRows(bars, bars.length);
  const plotted = withBreaks(rows, ax);
  const gaps = plotted.filter((r) => "gap" in r);
  assert.equal(gaps.length, 1, "one empty row at the hole, none at the night");
  assert.equal(gaps[0].x, 30);
  const g = gaps[0] as Record<string, unknown>;
  for (const k of ["c", "sma20", "sma50", "ema9", "vwap", "bbUpper", "rsi"]) assert.equal(g[k], undefined, `${k} is never filled at a hole`);
  // Every plotted price row keeps its own figures: the axis moves bars, never changes them.
  const priced = plotted.filter((r) => !("gap" in r)) as unknown as Array<{ t: number; c: number; sma20: unknown }>;
  assert.deepEqual(priced.map((r) => [r.t, r.c, r.sma20]), rows.map((r) => [r.t, r.c, r.sma20]));
  const xs = plotted.map((r) => r.x);
  assert.deepEqual([...xs].sort((a, b) => a - b), xs, "rows run left to right");
});

test("item 3: the bar-size rule, by span and by market hours, and the bars it gives on a full span", () => {
  assert.deepEqual(BAR_RULE, { "1D": { day: 5 * MIN, clock: 15 * MIN }, "5D": { day: 30 * MIN, clock: 60 * MIN }, "1M": { day: 60 * MIN, clock: 240 * MIN } });
  assert.equal(barRule("5D", "equity", 5 * MIN), 30 * MIN);
  assert.equal(barRule("1D", "crypto", MIN), 15 * MIN);
  assert.equal(barRule("1M", "crypto", 60 * MIN), 240 * MIN, "a coin's 1M read is hourly: 4-hour bars");
  assert.equal(barRule("1M", "equity", 30 * MIN), 60 * MIN);
  assert.equal(barRule("1D", "equity", 7 * MIN), 7 * MIN, "never a bar that is not a whole number of read bars");
  assert.equal(barWord(30 * MIN), "30-minute");
  assert.equal(barWord(4 * 60 * MIN), "4-hour");
  assert.equal(barWord(null), "daily");
  const five = aggregateBars(fiveDay(5), 30 * MIN, 5 * MIN, TZ);
  assert.equal(five.length, 65, "5D: 13 half-hour bars a session, 65 in all (was 390 five-minute bars)");
  const oneDay = aggregateBars(session(DAYS[4], 1), 5 * MIN, MIN, TZ);
  assert.equal(oneDay.length, 78);
  const month = aggregateBars(DAYS.flatMap((d) => session(d, 30)), 60 * MIN, 30 * MIN, TZ);
  assert.equal(month.length, 35, "an hour bar from 9:30 (6 full hours and 15:30-16:00): 7 a session");
  assert.equal(new Date(month[0].t).toISOString().slice(11, 16), "14:30", "anchored at the open, like the exchange's own hour bars");
  assert.equal(new Date(month[1].t).toISOString().slice(11, 16), "15:30");
});

test("item 3 and 10: an added-up bar is its read bars' open, high, low, close and volume, and never spans two days or session parts", () => {
  const raw = fiveDay(5);
  const agg = aggregateBars(raw, 30 * MIN, 5 * MIN, TZ);
  const first6 = raw.slice(0, 6);
  assert.deepEqual(
    { o: agg[0].o, h: agg[0].h, l: agg[0].l, c: agg[0].c, v: agg[0].v, n: agg[0].n },
    { o: first6[0].o, h: Math.max(...first6.map((b) => b.h!)), l: Math.min(...first6.map((b) => b.l!)), c: first6[5].c, v: first6.reduce((s, b) => s + b.v!, 0), n: 6 },
  );
  assert.equal(agg.at(-1)!.c, raw.at(-1)!.c, "the newest close is the read's newest close");
  assert.equal(agg.at(-1)!.lastT, raw.at(-1)!.t, "its as-of is the newest read bar");
  assert.equal(agg.reduce((s, b) => s + b.n, 0), raw.length, "every read bar is in exactly one drawn bar");
  assert.equal(Math.max(...agg.map((b) => b.h!)), Math.max(...raw.map((b) => b.h!)), "the span's high is unchanged");
  assert.equal(Math.min(...agg.map((b) => b.l!)), Math.min(...raw.map((b) => b.l!)), "the span's low is unchanged");
  // Pre-market, regular and after-hours 1-minute bars: no 5-minute bar mixes two parts.
  const d = DAYS[4];
  const mixed: AxisBar[] = [];
  for (let m = -330; m < 630; m++) {
    const t = open(d) + m * MIN;
    const s = m < 0 ? "pre" : m < 390 ? "regular" : "post";
    mixed.push({ t, o: 10, h: 10.1, l: 9.9, c: 10, v: 1, s });
  }
  const five = aggregateBars(mixed, 5 * MIN, MIN, TZ);
  assert.equal(five.length, 192);
  for (const b of five) assert.equal(b.n, 5, "the parts start on 5-minute boundaries");
  const hours = aggregateBars(mixed, 60 * MIN, MIN, TZ);
  const post = hours.filter((b) => b.s === "post");
  assert.equal(new Date(post[0].t).toISOString().slice(11, 16), "21:00", "after hours' first bar starts at 16:00 ET, not 15:30");
  assert.ok(hours.every((b, i) => i === 0 || b.t > hours[i - 1].t), "times rise");
});

test("item 4: each indicator's stated need is the bar its first value appears on", () => {
  const n = 400;
  const c = Array.from({ length: n }, (_, i) => 100 + Math.sin(i / 5) * 3 + i * 0.02);
  const h = c.map((x) => x + 1);
  const l = c.map((x) => x - 1);
  const v = c.map((_, i) => 1000 + (i % 7));
  const firstAt = (s: ReadonlyArray<number | null>) => s.findIndex((x) => x != null) + 1;
  const got: Record<string, number> = {
    sma20: firstAt(sma(c, 20)), sma50: firstAt(sma(c, 50)), sma100: firstAt(sma(c, 100)), sma200: firstAt(sma(c, 200)),
    ema9: firstAt(ema(c, 9)), ema21: firstAt(ema(c, 21)), ema50: firstAt(ema(c, 50)), ema200: firstAt(ema(c, 200)),
    bollinger: firstAt(bollinger(c, 20, 2).upper), donchian: firstAt(donchian(h, l, 20).upper), vwap: firstAt(anchoredVwap(h, l, c, v, 0)),
    rsi: firstAt(rsi(c, 14)), stochRsi: firstAt(stochRsi(c).d), macd: firstAt(macd(c, 12, 26, 9).signal), atr: firstAt(atr(h, l, c, 14)),
    adx: firstAt(adx(h, l, c, 14).adx), obv: firstAt(obv(c, v)), bbands: firstAt(bollinger(c, 20, 2).pctB),
  };
  for (const [id, need] of Object.entries(NEEDS)) {
    if (id === "ichimoku") continue;
    assert.equal(got[id], need, `${id}: first value on bar ${got[id]}`);
  }
  // Ichimoku's slowest line (the 52-bar span B, before its 26-bar shift) needs 52 bars of highs and lows.
  const ich = ichimoku(h, l, c, 9, 26, 52, 0);
  assert.equal(firstAt(ich.spanB), NEEDS.ichimoku);
  assert.equal(needFor("sma200"), 200);
  assert.equal(needFor("pivots"), null, "levels have no lookback to state");
});

test("item 4: SMA 200 cannot exist on 65 half-hour bars, so the chart says so; SMA 50 can", () => {
  const agg = aggregateBars(fiveDay(5), 30 * MIN, 5 * MIN, TZ);
  const rows = chartRows(agg, agg.length);
  assert.ok(rows.every((r) => r.sma200 == null), "no value to draw");
  assert.ok(agg.length < needFor("sma200")!);
  assert.ok(agg.length >= needFor("sma50")! && rows.some((r) => r.sma50 != null));
  assert.ok(agg.length >= needFor("macd")!, "MACD 12, 26, 9 has its 34 bars");
});

test("item 5: the 5D axis labels each session's start, not mid-session hours", () => {
  const raw = fiveDay(5);
  const agg = aggregateBars(raw, 30 * MIN, 5 * MIN, TZ);
  const ax = sessionAxis(agg, { barMs: 30 * MIN, tz: TZ, weekdays: true });
  const ticks = axisTicks(agg, ax, { span: "5D", tz: TZ, max: 8 });
  assert.equal(ticks.length, 5);
  assert.deepEqual(ticks.map((t) => t.x), ax.sessions.map((s) => s.x));
  assert.match(ticks[0].label, /Wed/);
  assert.match(ticks[0].label, /16/);
  for (const t of ticks) assert.doesNotMatch(t.label, /PM|AM/);
  const one = aggregateBars(session(DAYS[4], 1), 5 * MIN, MIN, TZ);
  const ax1 = sessionAxis(one, { barMs: 5 * MIN, tz: TZ, weekdays: true });
  const t1 = axisTicks(one, ax1, { span: "1D", tz: TZ, max: 8 });
  assert.deepEqual(t1.map((t) => t.label), ["10 AM", "11 AM", "12 PM", "1 PM", "2 PM", "3 PM"]);
  // Daily: a year of sessions is labelled by quarter or month, never 250 day labels.
  const daily: Array<{ t: number }> = [];
  for (let d = Date.parse("2025-12-22T14:30:00Z"); daily.length < 250; d += 86400_000) if (![0, 6].includes(new Date(d).getUTCDay())) daily.push({ t: d });
  const axd = sessionAxis(daily, { barMs: null, tz: "UTC", weekdays: true });
  const td = axisTicks(daily, axd, { span: "daily", tz: "UTC", max: 8 });
  assert.ok(td.length >= 2 && td.length <= 8, `${td.length} labels`);
  assert.ok(td.some((t) => t.label === "2026"), "the year is named where it turns");
});

test("item 10: the summary's period is the sessions shown (it read 'over 6 days' on five sessions); its figures are the read's", () => {
  const raw = fiveDay(5);
  const pts = raw.map((b) => ({ t: b.t, v: b.c }));
  const before = chartSummary(pts, { unit: "price", digits: 3, tz: TZ });
  assert.match(before ?? "", /over 6 days/, "the calendar time from Wednesday to Tuesday");
  const after = chartSummary(pts, { unit: "price", digits: 3, tz: TZ, sessions: sessionCount(raw, TZ) });
  assert.match(after ?? "", /over 5 sessions/);
  assert.equal(after?.replace("5 sessions", "6 days"), before, "only the period's words change: the move, the low and the high are the same");
});

test("item 8: the crosshair takes the nearest drawn bar (a hole is never a stop) and puts its read-out in the half away from the pointer", () => {
  const xs = [0, 1, 2, 6, 7];
  assert.equal(nearestIndex(xs, 1.4), 1);
  assert.equal(nearestIndex(xs, 3.9), 2, "inside a hole: the bar before it, the nearer one");
  assert.equal(nearestIndex(xs, 4.1), 3);
  assert.equal(nearestIndex(xs, -3), 0);
  assert.equal(nearestIndex(xs, 99), 4);
  assert.equal(nearestIndex([], 1), -1);
  assert.equal(tipSide(100, 0, 600), "right", "pointer on the left: the read-out on the right");
  assert.equal(tipSide(500, 0, 600), "left");
});
