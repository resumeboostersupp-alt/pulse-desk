// cause2: a stock-day's numbers and the story clock, by hand and on made-up minutes whose start is known. No request.
import assert from "node:assert/strict";
import { test } from "node:test";
import { nyToUtc } from "../halts.ts";
import { idOf, lineOf, pathFor, shut, unitsFrom, windowFor } from "./minute-days.ts";
import { AFTER_PAPER, at, COLS, entryAt, minutesOf, NONE, numbersOf, pack, STATUS, tooThin, unpack, xOf, type Bar } from "./minute.ts";
import { spreadBy, spreadOf, fitFor } from "./story-clock.ts";

const FROM = "2026-10-14", TO = "2026-10-15", LN = (v: number) => Math.round(Math.log(v) * 10_000);
const ms = (day: string, hhmm: string) => Date.parse(nyToUtc(day, `${hhmm}:00`) as string);
const bar = (day: string, hhmm: string, p: number, v = 100, wide = 0): Bar => ({ t: ms(day, hhmm), o: p, h: p + wide, l: p - wide, c: p, v, vw: p });
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** Every minute from a to z at one price. */
const run = (day: string, a: number, z: number, p: number, v = 100) => Array.from({ length: z - a }, (_, i) => bar(day, clock(a + i), p, v));
const SPY = minutesOf([...run(FROM, 900, 960, 500), ...run(TO, 570, 960, 505)], FROM, TO);
const get = (r: number[]) => (c: string) => { assert.ok(c in at, c); return r[at[c]]; };

test("a paper at 7:00, the first trade after it at 7:02, a jump that stays", () => {
  const bars = [...run(FROM, 900, 960, 100), bar(FROM, "16:00", 100, 1_000_000), bar(TO, "06:40", 100), bar(TO, "07:02", 118), ...run(TO, 480, 570, 118), { ...bar(TO, "09:30", 119, 100, 1), o: 121 }, ...run(TO, 571, 960, 120)];
  const r = get(numbersOf(bars, SPY, FROM, TO, { results: ms(TO, "07:00") + 21_000, news: null }));
  assert.equal(r("status"), STATUS.ok); assert.equal(r("g"), LN(1.2)); assert.equal(r("prevX"), -481); assert.equal(r("openX"), 570); assert.equal(r("outX"), 959);
  assert.equal(r("g@20:00"), 0); assert.equal(r("g@7:00"), 0); assert.equal(r("g@8:00"), LN(1.18)); assert.equal(r("g@open"), LN(1.21), "the first price of the day, not its first minute's last"); assert.equal(r("g@+1"), LN(1.19)); assert.equal(r("g@+60"), LN(1.2));
  assert.equal(r("lastStart"), 422); assert.equal(r("beforeLast"), 400); assert.equal(r("firstHold"), 422);
  assert.equal(r("in@open"), LN(1.2)); assert.equal(r("inX@open"), 571); assert.equal(r("inX@7:00"), 422); assert.equal(r("spy@open"), 0); assert.equal(r("spy@7:00"), LN(505 / 500));
  assert.equal(r("resultsX"), 420); assert.equal(r("resultsBefore"), 0); assert.equal(r("resultsG+1"), 0, "nobody had traded by 7:01"); assert.equal(r("resultsG+5"), LN(1.18)); assert.equal(r("resultsInX+1"), 422); assert.equal(r("resultsInX+5"), 480, "before the open the first trade counts, however late"); assert.equal(r("newsX"), NONE);
  // the million shares of the closing auction are not in the day's money
  const all = 100 + 118 + 90 * 118 + 119 + 389 * 120; assert.equal(r("money@8:00"), Math.round(((100 + 118) / all) * 10_000));
});

test("a move given back and taken again: the last start is late, the first hold is early", () => {
  const r = get(numbersOf([...run(FROM, 900, 960, 100), ...run(TO, 570, 600, 85), ...run(TO, 600, 700, 99.9), ...run(TO, 700, 960, 80)], SPY, FROM, TO, { results: null, news: null }));
  assert.equal(r("g"), LN(0.8)); assert.equal(r("lastStart"), 700); assert.equal(r("beforeLast"), 699); assert.equal(r("firstHold"), 570); assert.equal(r("beforeFirst"), -481);
});
test("under 5% there is no start; one lone print is not a hold; a burst needs ten times the usual and $50,000", () => {
  const small = get(numbersOf([...run(FROM, 900, 960, 100), ...run(TO, 570, 960, 104.9)], SPY, FROM, TO, { results: null, news: null })); assert.equal(small("lastStart"), NONE); assert.equal(small("firstHold"), NONE);
  const lone = get(numbersOf([...run(FROM, 900, 960, 100), bar(TO, "05:00", 130), ...run(TO, 570, 700, 100), ...run(TO, 700, 960, 110)], SPY, FROM, TO, { results: null, news: null })); assert.equal(lone("firstHold"), 700); assert.equal(lone("lastStart"), 700);
  assert.equal(small("burst"), NONE, "five usual minutes are 500 shares; nothing here is ten times that");
  const loud = get(numbersOf([...run(FROM, 900, 960, 100), ...run(TO, 570, 960, 100).map((b, i) => (i === 40 ? { ...b, v: 6000 } : b))], SPY, FROM, TO, { results: null, news: null })); assert.equal(loud("burst"), 610);
});
test("no price before, none on the day, nothing at all; a stock that stops trading cannot be bought", () => {
  const p = { results: null, news: null };
  assert.equal(numbersOf([], SPY, FROM, TO, p)[0], STATUS.noBars); assert.equal(numbersOf(run(TO, 570, 600, 5), SPY, FROM, TO, p)[0], STATUS.noPriceBefore); assert.equal(numbersOf(run(FROM, 900, 960, 5), SPY, FROM, TO, p)[0], STATUS.noTradeThatDay);
  const m = minutesOf([...run(TO, 570, 575, 10), bar(TO, "10:30", 12), bar(TO, "15:59", 12)], FROM, TO);
  assert.equal(entryAt(m, 575, 960), null, "halted: nothing in the 15 minutes after"); assert.equal(entryAt(m, 616, 960)?.x, 630); assert.equal(entryAt(m, 958, 960)?.x, 959); assert.equal(entryAt(m, 959, 960), null);
  assert.ok(tooThin(59, TO)); assert.ok(!tooThin(60, TO)); assert.ok(!tooThin(30, "2026-11-27"), "a half day needs half");
});
test("a minute with a price missing or nought is no minute, never a fall of 100%", () => {
  const bars = [...run(FROM, 900, 960, 100), ...run(TO, 570, 960, 101)], p = { results: null, news: null }, clean = numbersOf(bars, SPY, FROM, TO, p);
  for (const none of [null, 0, NaN]) for (const k of ["o", "h", "l", "c"] as const) {
    const hurt = (i: number) => bars.map((b, j) => (j === i ? { ...b, [k]: none as unknown as number } : b)), r = get(numbersOf(hurt(100), SPY, FROM, TO, p)), first = get(numbersOf(hurt(60), SPY, FROM, TO, p));
    assert.equal(r("g"), clean[at.g]); assert.equal(r("lastStart"), NONE); assert.equal(r("regular"), 389); assert.equal(first("openX"), 571); assert.equal(first("g@open"), LN(1.01));
  }
});
test("the closed hours are one place, over a weekend and a change of the clock", () => {
  assert.equal(xOf(ms(FROM, "16:05"), FROM, TO), -475); assert.equal(xOf(ms(FROM, "20:00"), FROM, TO), 0); assert.equal(xOf(ms(TO, "03:59"), FROM, TO), 0); assert.equal(xOf(ms(TO, "04:00"), FROM, TO), 240);
  assert.equal(xOf(ms("2026-10-31", "12:00"), "2026-10-30", "2026-11-02"), 0); assert.equal(xOf(ms("2026-11-02", "09:30"), "2026-10-30", "2026-11-02"), 570); assert.equal(xOf(ms("2026-11-03", "09:30"), "2026-10-30", "2026-11-02"), null);
  assert.equal(xOf(ms("2026-11-27", "13:00"), "2026-11-27", "2026-11-30"), -660, "a half day closes at 13:00"); assert.equal(xOf(ms("2026-11-27", "17:00"), "2026-11-27", "2026-11-30"), 0);
});
test("the pack comes back as it went in and is small", () => {
  const r = numbersOf([...run(FROM, 900, 960, 100), ...run(TO, 570, 960, 120)], SPY, FROM, TO, { results: null, news: ms(FROM, "18:00") }), b = pack([r, r, r]);
  assert.deepEqual(unpack(b, 3), [r, r, r]); assert.equal(new Set(COLS).size, COLS.length); assert.equal(AFTER_PAPER.length, 4); assert.throws(() => unpack(b, 2));
});
test("what may be asked for: open years, no day after 1 December, whole lines only", () => {
  const u = { list: "seen" as const, from: FROM, to: TO, part: 0, symbols: ["ABC", "BRK.B"] }; assert.deepEqual(unitsFrom(`${lineOf(u)}\n`), [u]); assert.equal(idOf(u), "2:2026-10-15:0");
  assert.match(String(shut({ from: "2024-12-31", to: "2025-01-02" })), /closed/); assert.match(String(shut({ from: "2022-12-30", to: "2023-01-03" })), /closed/); assert.equal(shut({ from: "2025-01-02", to: "2025-01-03" }), null); assert.match(String(shut({ from: "2026-12-01", to: "2026-12-02" })), /last day/); assert.ok(shut({ from: "2026-10-01", to: "2026-10-15" }));
  for (const bad of ["seen 2026-10-14 2026-10-15 0 SPY", "seen 2026-10-14 2026-10-15 0 A,A", "seen 2026-10-14 2026-10-15 0", "other 2026-10-14 2026-10-15 0 A", "seen 2023-10-12 2023-10-13 0 A", `${lineOf(u)}\n${lineOf(u)}`]) assert.throws(() => unitsFrom(bad));
  assert.deepEqual(windowFor(u), { start: "2026-10-14T19:00:00Z", end: "2026-10-15T19:59:00Z", close: "2026-10-14T20:00:00Z" }); assert.deepEqual(windowFor({ from: "2026-11-25", to: "2026-11-27" }), { start: "2026-11-25T20:00:00Z", end: "2026-11-27T17:59:00Z", close: "2026-11-25T21:00:00Z" });
  const q = new URL(pathFor(u, "t"), "https://x.example").searchParams; assert.equal(q.get("symbols"), "SPY,ABC,BRK.B"); assert.equal(q.get("feed"), "sip"); assert.equal(q.get("adjustment"), "split"); assert.equal(q.get("asof"), "2026-12-24"); assert.equal(q.get("page_token"), "t");
});

test("the story clock: a batch gathers, an even spread does not, and lateness decides the use", () => {
  const T = Date.parse("2026-10-14T13:00:00Z"), batch = Array.from({ length: 300 }, (_, i) => T + (i % 40) * 30 * 60_000 + 91_000 + (i % 53) * 1000), even = Array.from({ length: 300 }, (_, i) => T + i * 60_000);
  const a = spreadOf(batch); assert.equal(a.reading, "a batch"); assert.equal(a.fullest?.share, 1); assert.equal(a.n, 300); assert.equal(spreadOf(even).reading, "not a batch"); assert.equal(spreadOf(even).fullest?.share, 0.167); assert.equal(spreadOf([]).reading, "too few to tell");
  const round = spreadOf([...Array(60)].flatMap(() => [T - 60_000, T, T + 60_000])); assert.equal(round.fullest?.share, 1, "the run goes round the end"); assert.deepEqual(Object.keys(spreadBy([...batch.map((t) => ({ t, s: "a" })), { t: T, s: "b" }], (r) => r.s, (r) => r.t)), ["a", "other"]);
  const p = (late: number, sameDay = true) => ({ late, sameDay }), many = (n: number, late: number) => Array.from({ length: n }, () => p(late));
  assert.equal(fitFor(many(60, 20), "a batch", false).use, "to the half hour"); assert.equal(fitFor(many(60, 1), "not a batch", true).use, "to the minute"); assert.equal(fitFor(many(60, 1), "a batch", true).use, "to the half hour", "a batch is never to the minute");
  assert.equal(fitFor(many(60, 200), "a batch", false).use, "to the day"); assert.equal(fitFor(Array.from({ length: 60 }, () => p(2000, false)), "a batch", false).use, "not at all"); assert.equal(fitFor(many(49, 1), "not a batch", true).use, "too few to tell"); assert.equal(fitFor([...many(50, 20), ...many(10, -30)], "a batch", false).use, "to the day", "stories before their release");
});
