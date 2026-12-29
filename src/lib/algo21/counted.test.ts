// algo21 items 4 and 5: the expected day of a test read at a count, and the warning two weeks before a look nothing reads.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { migratedDb } from "../test-pglite.ts";
import { judgedBy } from "../algo11/judges.ts";
import { allLooks } from "../algo11/looks.server.ts";
import type { Entry } from "../algo10/calendar.ts";
import { looksOf } from "../algo10/calendar.ts";
import { COUNTED_LOOKS, expectedDay, NEVER } from "./counted.ts";
import { countedLooks, countedTallies, looksUnjudged, routeIds } from "./counted.server.ts";
import { judgeFinder, unjudged, warnItem, warnRule } from "./warn.ts";

const DAY = 86_400_000;
const AT = Date.now();
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Entry[] }).entries;
const BTC = "2026-12-26-bp4-btc15-exchange-quote-forward";

test("every entry on the list is in the register, once, with a count; its kinds hold no quote mark", () => {
  const ids = COUNTED_LOOKS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  const known = new Set(register.map((e) => e.id));
  assert.deepEqual([...ids, ...NEVER.map(([id]) => id)].filter((id) => !known.has(id)), []);
  for (const c of COUNTED_LOOKS) {
    assert.ok(c.needs > 0 && Boolean(c.rows) !== Boolean(c.tally), c.id);
    for (const k of c.rows?.kinds ?? []) assert.match(k, /^[a-z0-9-]+$/, c.id);
  }
});

test("the expected day: at the count today, past it at the pace so far, and none on too little", () => {
  const today = iso(AT), first = iso(AT - 10 * DAY);
  const t = { written: 100, graded: 100, due: 100, slots: 10, first, last: today, lagDays: 0 };
  assert.equal(expectedDay(100, t, today).date, today, "at the count");
  assert.equal(expectedDay(101, t, today).date, iso(AT + DAY), "one short is never today");
  assert.equal(expectedDay(500, t, today).date, iso(AT + 40 * DAY));
  assert.equal(expectedDay(500, { ...t, graded: 50 }, today).date, iso(AT + 90 * DAY), "half of the due rows graded: twice the wait");
  assert.equal(expectedDay(500, { ...t, lagDays: 5 }, today).date, iso(AT + 45 * DAY), "and the wait for the grade");
  assert.equal(expectedDay(100, t, today, 20, 10).date, iso(AT + 10 * DAY), "the rows are in, the sessions are not");
  assert.equal(expectedDay(500, { ...t, first: iso(AT - 2 * DAY) }, today).date, null, "under three days of rows says nothing");
  assert.equal(expectedDay(500, { ...t, last: iso(AT - 11 * DAY), first: iso(AT - 20 * DAY) }, today).date, null, "its writer has stopped");
  assert.equal(expectedDay(500, { ...t, graded: 0 }, today).date, iso(AT + 40 * DAY), "nothing graded yet says nothing about the share");
  assert.equal(expectedDay(500, { ...t, written: 0, graded: 0, first: null }, today).date, null);
});

test("the tallies count units, graded and due, and never select an outcome", async () => {
  const sql = await migratedDb();
  const made = (i: number) => new Date(AT - (12 - i) * DAY).toISOString();
  for (let i = 0; i < 12; i++)
    for (const s of ["A", "B"])
      await sql`insert into estimates (kind, subject, slot, made_at, due_at, detail, graded_at, hit)
        values ('explosive4-day', ${s}, ${`s${i}`}, ${made(i)}::timestamptz, ${made(i)}::timestamptz + interval '1 day', '{}'::jsonb, ${i < 8 ? made(i + 1) : null}::timestamptz, ${i < 8 ? i % 2 === 0 : null})`;
  const list = [{ id: `${iso(AT - 30 * DAY)}-x`, needs: 60, unit: "sessions", rows: { kinds: ["explosive4-day"], per: "slot" as const } }, { id: `${iso(AT - 5 * DAY)}-y`, needs: 60, unit: "rows", rows: { kinds: ["explosive4-day"], per: "row" as const } }];
  const asked: string[] = [];
  const spy = Object.assign(sql, {}) as typeof sql;
  const q = spy.query.bind(spy);
  spy.query = (async (text: string, args?: unknown[]) => (asked.push(text), q(text, args as never))) as typeof spy.query;
  const got = await countedTallies(spy, list);
  assert.deepEqual([got.get(list[0].id)!.written, got.get(list[0].id)!.graded, got.get(list[0].id)!.slots], [12, 8, 12]);
  assert.ok(got.get(list[1].id)!.written <= 10, "rows made before the entry's day do not count");
  assert.doesNotMatch(asked.join(" "), /\bhit\b|outcome|score/);
  // The whole list runs against the real schema.
  await countedTallies(sql);
});

test("the look route's names come from an empty store and are the names it gives over a real one", async () => {
  const sql = await migratedDb();
  const real = new Set((await allLooks(sql, AT, { dry: true })).entries.map((e) => e.registerId));
  assert.deepEqual([...(await routeIds(AT))].sort(), [...real].sort());
  assert.ok(real.has(BTC));
});

test("two weeks: 15 days is quiet, 14 and overdue are named, a judge that is off counts as none", () => {
  assert.equal(warnRule.days, 14);
  const today = iso(AT), at = (n: number) => iso(AT + n * DAY);
  const none = judgeFinder(new Set(["route", "sw"]), new Set(["sw"]), new Set(), new Set(["else"]));
  const looks = [["far", 15], ["near", 14], ["late", -3], ["route", 1], ["else", 1], ["sw", 2]].map(([id, n]) => ({ id: String(id), date: at(Number(n)), by: "date" as const }));
  assert.deepEqual(unjudged(looks, none, today).map((x) => [x.id, x.daysLeft, x.why]), [["late", -3, "no judge is built"], ["sw", 2, "its judge is built but switched off"], ["near", 14, "no judge is built"]]);
  const on = judgeFinder(new Set(["route", "sw"]), new Set(["sw"]), new Set(["sw"]), new Set(["else"]));
  assert.ok(!unjudged(looks, on, today).some((x) => x.id === "sw"));
  assert.equal(warnItem([]).level, "green");
  assert.equal(warnItem(null).level, "amber");
  assert.match(warnItem(unjudged(looks, none, today)).text, /^3 tests are due/);
});

test("a made-up test with a date and no judge is named two weeks ahead, not three; a closed one never", async () => {
  const sql = await migratedDb();
  const day = iso(AT + 13 * DAY);
  const e = { id: `${iso(AT - 9 * DAY)}-made-up`, registered: iso(AT - 9 * DAY), passRule: `Read once on ${day} with at least 300 graded contracts.` } as Entry;
  assert.equal(looksOf(e)[0]?.date, day, "the calendar reads the date");
  const ask = (now: number, open = true) => looksUnjudged(sql, now, { entries: [e], open: () => open });
  assert.deepEqual((await ask(AT)).map((x) => x.id), [e.id]);
  assert.deepEqual(await ask(AT - 8 * DAY), []);
  assert.deepEqual(await ask(AT, false), []);
});

test("the count list: only open entries, each with a judge, a round or neither, and by the date the entry itself names", async () => {
  const sql = await migratedDb();
  const all = await countedLooks(sql, AT, { entries: register, open: () => true });
  assert.equal(all.length, COUNTED_LOOKS.length);
  assert.deepEqual(await countedLooks(sql, AT, { entries: register, open: () => false }), []);
  assert.equal(all.find((x) => x.id === BTC)!.judge, "looks");
  // Every one without a judge has a named round, so none is forgotten; the one record that is never judged says so.
  const elsewhere = new Set(judgedBy.flatMap(([, , ids]) => ids));
  assert.deepEqual(all.filter((x) => !x.judge && !x.round && !elsewhere.has(x.id) && !/never judged/.test(x.why ?? "")).map((x) => x.id), []);
});
