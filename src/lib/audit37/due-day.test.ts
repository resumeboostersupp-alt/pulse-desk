// audit37: the weekly stock ranges and the strict BUY record when the exchange is shut without warning on their last
// day. Made-up calendars and prices, two programs for the day, in-memory Postgres, no network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { addDays, isSession, nextSession } from "../nyse-calendar.ts";
import { gradeStockDay, STOCK_DAY_KIND, type Closes, type StockDayDetail, type StockDayOutcome, type StockRow } from "../range-record.ts";
import { STRICT_KIND, STRICT_KIND_20, type StrictDetail } from "../buys1/strict.ts";
import { dueDay, LIST_WAIT, noPricesNote, realSessionAfter } from "./due-day.ts";

aliasImports();
const { gradeStockDays, sessionsAfter } = await import("../range-record.server.ts");
const { gradeStrictRecords } = await import("../buys1/strict.server.ts");

/** The second program: it never asks for a next session. It lays out every day, keeps those with trading, and counts. */
function secondProgram(start: string, n: number, closed: ReadonlySet<string>): { planned: string; graded: string; realBetween: number } {
  const all = Array.from({ length: n * 2 + 40 }, (_, i) => addDays(start, i + 1)).filter((d) => isSession(d));
  const planned = all[n - 1], open = all.filter((d) => !closed.has(d)), graded = open.filter((d) => d >= planned)[0];
  return { planned, graded, realBetween: open.indexOf(graded) + 1 };
}

test("the day graded on: two programs agree on 3,000 made-up calendars, and a day with no closure never moves", () => {
  let seed = 37, moved = 0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 3000; k++) {
    let start = addDays("2026-12-14", Math.floor(rnd() * 1500));
    while (!isSession(start)) start = addDays(start, 1);
    const planned = sessionsAfter(start, 20), closed = new Set<string>();
    // Nothing shut, the planned day shut, the planned day and the next, or three days anywhere near.
    if (k % 4 === 1) closed.add(planned);
    if (k % 4 === 2) closed.add(planned).add(nextSession(planned));
    if (k % 4 === 3) for (let i = 0; i < 3; i++) closed.add(addDays(start, Math.floor(rnd() * 34)));
    const b = secondProgram(start, 20, closed), a = dueDay(planned, closed);
    assert.deepEqual([planned, a], [b.planned, b.graded], `${start} ${[...closed]}`);
    assert.equal(a !== planned, closed.has(planned));
    if (k % 4 === 1 || k % 4 === 2) assert.equal(b.realBetween, 20, "as many real sessions as on any other day");
    if (a !== planned) moved++;
  }
  assert.ok(moved > 1500);
});

const START = "2027-04-01"; // a made-up week's last session
const days = [START, ...Array.from({ length: 24 }, (_, i) => sessionsAfter(START, i + 1))];
const price = (k: number, i: number) => Math.round((20 + k / 10) * (1 + 0.004 * Math.sin(i * (1 + (k % 7)))) * 1e4) / 1e4;
const SYMS = Array.from({ length: 510 }, (_, k) => `T${String(k).padStart(3, "0")}`);

async function rangeStore(shut: readonly string[], upTo: number): Promise<Sql> {
  const sql = await migratedDb();
  const open = days.slice(0, upTo + 1).filter((d) => !shut.includes(d));
  const rows = SYMS.flatMap((s, k) => open.map((d) => ({ s, d, c: price(k, days.indexOf(d)) })));
  await sql`insert into closes_daily (symbol, day, close, source) select r.s, r.d::date, r.c, 'test' from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(s text, d text, c float8)`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${STOCK_DAY_KIND}, 'stocks', ${START}, ${`${days[20]}T22:30:00Z`}::timestamptz, 0.8, ${JSON.stringify(weekly())}::jsonb)`;
  return sql;
}
function weekly(): StockDayDetail {
  const rows = SYMS.map((s, k): StockRow => { const c = price(k, 0); return [s, c, "plain|calm", c * 0.995, c * 1.005, "plain|calm", c * 0.996, c * 1.004, -0.01, 0.01, 0.005, 0.3, 0.2]; });
  return { tests: [], day: START, tableThrough: { h5: null, h20: null }, conformal: true, rows, universe: rows.length, dropped: 0, note: null, writtenAt: "" };
}
const gradedRow = async (sql: Sql) => (await sql<{ outcome: StockDayOutcome | null }>`select outcome from estimates where kind = ${STOCK_DAY_KIND}`)[0].outcome;
const at = (d: string) => Date.parse(`${d}T23:59:00Z`);
/** What the code before audit37 stored: the grade on the planned days. */
const before = (shut: readonly string[]) => {
  const open = days.slice(0, 21).filter((d) => !shut.includes(d));
  return JSON.parse(JSON.stringify(gradeStockDay(JSON.parse(JSON.stringify(weekly())), new Map(SYMS.map((s, k): [string, Closes] => [s, { d: open, c: open.map((d) => price(k, days.indexOf(d))) }])), days[5], days[20]))) as StockDayOutcome;
};

test("weekly stock ranges: an ordinary month grades as before; shut on the last day, the row takes the next real session", async () => {
  const plain = await rangeStore([], 22);
  assert.match(await gradeStockDays(plain, at(days[22])), /^stock ranges: graded 1$/);
  assert.deepEqual(await gradedRow(plain), before([]));
  assert.equal(before([]).graded, 510);

  const last = days[20], shut = await rangeStore([last], 20), list = new Set([last]);
  assert.match(await gradeStockDays(shut, at(last), list), /graded 0, 1 waiting for closes$/, "the next session has no closes yet");
  const next = SYMS.map((s, k) => ({ s, c: price(k, 21) }));
  await shut`insert into closes_daily (symbol, day, close, source) select r.s, ${days[21]}::date, r.c, 'test' from jsonb_to_recordset(${JSON.stringify(next)}::jsonb) as r(s text, c float8)`;
  // Not on the list yet: it waits as before, and the note names the day.
  const note = await gradeStockDays(shut, at(days[21]), new Set());
  assert.ok(note.includes("graded 0, 1 waiting") && note.includes(noPricesNote(last)), note);
  assert.equal(await gradedRow(shut), null);
  assert.match(await gradeStockDays(shut, at(days[21]), list), /^stock ranges: graded 1$/);
  const o = (await gradedRow(shut))!;
  assert.deepEqual([o.out5, o.out20, o.graded, o.dropped], [days[5], days[21], 510, 0], "every stock, over 20 real sessions");
  assert.equal(o.conformal20.n, 510);
  assert.match(await gradeStockDays(shut, at(days[22]), new Set()), /graded 0$/, "a graded row is never graded again");
  assert.deepEqual(await gradedRow(shut), o);
});

test("weekly stock ranges: a closed day in the middle is not counted as a session, and no stock is dropped for it", async () => {
  // Shut on the 9th day, on the 3rd (inside the 5 too), on two days in a row, and on one in the middle and the last one.
  for (const [shut, out5, out20] of [[[9], 5, 21], [[3], 6, 21], [[8, 9], 5, 22], [[9, 20], 5, 22]] as const) {
    const list = new Set(shut.map((i) => days[i])), sql = await rangeStore([...list], out20);
    assert.deepEqual([gradeable(before([...list])), secondCount(5, list), secondCount(20, list)], [0, days[out5], days[out20]]);
    assert.match(await gradeStockDays(sql, at(days[out20]), list), /^stock ranges: graded 1$/);
    const o = (await gradedRow(sql))!;
    assert.deepEqual([o.out5, o.out20, o.graded, o.dropped], [days[out5], days[out20], 510, 0]);
    assert.match(await gradeStockDays(sql, at(days[24]), new Set()), /graded 0$/, "never graded again");
    assert.deepEqual(await gradedRow(sql), o);
  }
});
const gradeable = (o: StockDayOutcome) => o.graded;
/** The second count: lay out the days, strike the closed ones, take the nth left. */
const secondCount = (n: number, closed: ReadonlySet<string>) => days.slice(1).filter((d) => !closed.has(d))[n - 1];

test("weekly stock ranges: a middle day without prices that is not on the list yet: the row waits and names it, but not for ever", async () => {
  const mid = days[9], sql = await rangeStore([mid], 22), note = await gradeStockDays(sql, at(days[20]), new Set());
  assert.ok(note.includes("graded 0, 1 waiting") && note.includes(noPricesNote(mid)), note);
  assert.equal(await gradedRow(sql), null);
  assert.match(await gradeStockDays(sql, at(days[22]), new Set([mid])), /^stock ranges: graded 1$/, "typed in time, it is graded over 20 real sessions");
  assert.equal((await gradedRow(sql))!.graded, 510);
  // Nobody types it: after ten sessions it is graded as the code before did.
  const left = await rangeStore([mid], 22), day = (n: number) => at(sessionsAfter(days[20], n)) - 12 * 3_600_000;
  assert.match(await gradeStockDays(left, day(LIST_WAIT), new Set()), /1 waiting/);
  assert.match(await gradeStockDays(left, day(LIST_WAIT + 1), new Set()), /^stock ranges: graded 1$/);
  assert.deepEqual(await gradedRow(left), before([mid]));
});

test("real sessions: two programs agree on 3,000 made-up calendars; without a closed day inside, and with only the last one shut, as audit37 had it", () => {
  let seed = 185, moved = 0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 3000; k++) {
    let start = addDays("2026-12-14", Math.floor(rnd() * 1500));
    while (!isSession(start)) start = addDays(start, 1);
    const closed = new Set<string>(Array.from({ length: k % 4 }, () => addDays(start, Math.floor(rnd() * 40)))), n = k % 2 ? 20 : 5, planned = sessionsAfter(start, n);
    if (k % 7 === 0) { closed.clear(); closed.add(planned); }
    const open = Array.from({ length: 90 }, (_, i) => addDays(start, i + 1)).filter((d) => isSession(d) && !closed.has(d)), got = realSessionAfter(start, n, closed);
    assert.equal(got, open[n - 1], `${start} ${[...closed]}`);
    const inside = [...closed].filter((d) => isSession(d) && d > start && d <= planned);
    if (!inside.length) assert.equal(got, planned);
    if (inside.length === 1 && inside[0] === planned) assert.equal(got, dueDay(planned, closed));
    if (got !== planned) moved++;
  }
  assert.ok(moved > 1000);
});

test("strict BUY: an ordinary day grades on the planned session; shut on it, the next real one, for stocks and SPY alike", async () => {
  const detail: StrictDetail = { registerId: "x", version: "strict-v1", day: START, marketUp: true, names: [["A", 50], ["B", 20]], base: [["A", 50], ["B", 20], ["C", 9]], strong: 2, easy: 3, unread: 0 };
  const run = async (shut: readonly string[], closed: ReadonlySet<string> | undefined, stored: string, sqlIn?: Sql) => {
    const sql = sqlIn ?? (await migratedDb());
    if (!sqlIn) await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${STRICT_KIND}, 'stocks', ${START}, now(), 2, ${JSON.stringify(detail)}::jsonb)`;
    const c = (k: number, d: string) => (shut.includes(d) || !days.includes(d) ? null : price(k * 40, days.indexOf(d)));
    const g = await gradeStrictRecords(sql, {
      stored, until: Date.now() + 600_000, closed,
      closesFor: async (syms, a, b) => new Map(syms.map((s, k) => [s, [c(k, a), c(k, b)] as [number | null, number | null]])),
      spyFor: async (ds) => new Map(ds.flatMap((d) => { const x = c(9, d); return x == null ? [] : [[d, x] as [string, number]]; })),
    });
    const [o] = await sql<{ outcome: { horizonDay: string; spy: number; rule: { n: number; mean: number }; fromNextClose?: { from: string; rule: { n: number } } } }>`select outcome from estimates where kind = ${STRICT_KIND_20}`;
    return { sql, g, o: o?.outcome ?? null };
  };
  const last = days[20], list = new Set([last]);
  const plain = await run([], undefined, days[22]);
  assert.deepEqual(plain.g, { graded: 1, waiting: 0 });
  assert.equal(plain.o.horizonDay, last);
  for (const closed of [new Set<string>(), new Set([days[9]]), new Set([days[21]])]) assert.deepEqual((await run([], closed, days[22])).o, plain.o, "a closed day that is not the last one changes nothing");

  const waits = await run([last], new Set(), days[24]);
  assert.deepEqual([waits.g, waits.o], [{ graded: 0, waiting: 1, shut: [last] }, null], "not on the list: it waits, and the day is named");
  assert.deepEqual((await run([last], list, last)).g, { graded: 0, waiting: 1 }, "the next session is not stored yet");
  const moved = await run([last], list, days[21], waits.sql);
  assert.deepEqual(moved.g, { graded: 1, waiting: 0 });
  assert.deepEqual([moved.o.horizonDay, moved.o.rule.n, moved.o.fromNextClose!.from], [days[21], 2, days[1]]);
  assert.ok(Math.abs(moved.o.spy - (price(360, 21) / price(360, 0) - 1)) < 1e-12);
  assert.deepEqual((await run([last], list, days[24], waits.sql)).g, { graded: 0, waiting: 0 }, "once only");
});
