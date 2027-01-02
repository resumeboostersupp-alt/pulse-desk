// fund2: from the stored packs to the lists, on a made-up store: the job as it runs in GitHub Actions, with its second program.
// The point: nothing is posted unless both programs agree, one quarter is enough for two lists, no stock number leaves, the
// step is off with the reader's switch, and closed years cannot be asked for.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { setSwitch } from "../history/switches.ts";
import { migratedDb } from "../test-pglite.ts";
import * as C from "./changes.server.ts";
import type { Holder } from "./pack.ts";
import { unpackHolders } from "./pack.ts";
import { madeStore } from "./made-store.ts";
import * as F from "./store.server.ts";

const script = (name: string) => import(new URL(`../../../scripts/${name}`, import.meta.url).href);
const { run, second } = await script("fund-changes.mjs");
const Q = "2026-09-30", B = "2026-06-30", NUMBER = /ZZ0\d{5}\d/;

/** The job against the store. */
async function job(sql: Sql, other: unknown = second) {
  const said: string[] = [], bodies: string[] = [], posted: string[] = [];
  const body = async (what: string, a: { quarter?: string; after?: string }) => {
    if (what === "changes") return C.due(sql);
    if (what === "refs") return { ok: true, rows: await C.refs(sql, a.quarter!) };
    if (what === "splits") return { ok: true, rows: await C.splitsBetween(sql, B, Q) };
    return JSON.parse(gunzipSync(await F.part(sql, a.quarter!, a.after!)).toString("utf8"));
  };
  await run({ now: () => 60_000, sleep: async () => undefined, say: (t: string) => said.push(t), other,
    get: async (what: string, a: { quarter?: string; after?: string }) => { const r = await body(what, a); bodies.push(JSON.stringify(r)); return r; },
    post: async (what: string, quarter: string, b: Buffer) => { posted.push(what); const x = JSON.parse(gunzipSync(b).toString("utf8")); return what === "lists" ? C.storeLists(sql, quarter, x) : { ok: true, stored: what === "changes" ? await C.storeChanges(sql, quarter, x) : await C.storeTurned(sql, quarter, x) }; } });
  return { said, bodies, posted };
}

test("off with the reader's switch; nothing to do before a quarter is usable", async () => {
  const sql = await migratedDb(); assert.match(JSON.stringify(await C.due(sql)), /off/); await setSwitch(sql, "fund-holdings", true); assert.match(JSON.stringify(await C.due(sql)), /no quarter is stored and usable/); assert.equal(await C.readLists(sql), null);
  await assert.rejects(C.storeChanges(sql, Q, []), /not the quarter whose changes are due/); await assert.rejects(C.storeTurned(sql, "2024-06-30", []), /not the quarter/);
});

test("one quarter: most widely held and biggest bets, holders by name, and no change told, not even a zero", async () => {
  const { sql } = await madeStore({ only: 1 }), r = await job(sql, () => assert.fail("nothing to compare")); assert.deepEqual([...new Set(r.posted)], ["changes", "lists"]);
  const l = (await C.readLists(sql))!; assert.equal(l.quarter, Q); assert.equal(l.before, null); assert.equal(l.changes, null); assert.deepEqual(Object.keys(l.lists.stocks).sort(), ["biggestBets", "widelyHeld"]); assert.ok(l.lists.stocks.widelyHeld!.length > 5);
  for (const x of l.lists.stocks.widelyHeld!) assert.deepEqual([x.was, x.buyers, x.sellers, x.opened, x.closed, x.net], [null, null, null, null, null, null]);
  const [n] = await sql<{ told: number; top: number }>`select count(*) filter (where buyers is not null or bought is not null)::int as told, count(top)::int as top from fund_stock_quarters`; assert.equal(Number(n.told), 0); assert.ok(Number(n.top) > 50);
  assert.match((await job(sql)).said[0], /the lists for 2026-09-30 are made/);
});

test("two quarters: both programs agree on the packs, and the store says what they said", async () => {
  const { sql, market } = await madeStore({}), r = await job(sql), end = JSON.parse(r.said.at(-1)!); assert.equal(end.twoProgramsAgree, true); assert.ok(end.changes > 100); assert.equal(end.splits, 2); assert.equal(end.renamed, 1);
  const l = (await C.readLists(sql))!; assert.equal(l.before, B); for (const k of ["mostBought", "mostSold", "newPositions", "closedPositions", "widelyHeld", "biggestBets"] as const) assert.ok(l.lists.stocks[k]!.length > 3, k);
  assert.ok(l.lists.stocks.mostBought!.every((x, i, all) => x.net! > 0 && (!i || all[i - 1].net! >= x.net!))); assert.ok(l.lists.stocks.mostSold!.every((x) => x.net! < 0));
  // a stock's line and the names behind it, against the reports as made up
  const no = new Map((await sql<{ s: number; cusip: string }>`select s, cusip from fund_stocks`).map((x) => [x.cusip, Number(x.s)])), top = l.lists.stocks.widelyHeld![0], [row] = await sql<{ top: string; holders: number }>`select encode(top, 'base64') as top, holders from fund_stock_quarters where quarter = ${Q}::date and s = ${top.s}`;
  const people: Holder[] = unpackHolders(Buffer.from(row.top, "base64")); assert.equal(Number(row.holders), top.holders); assert.ok(people.every((h, i) => !i || people[i - 1].now >= h.now));
  for (const h of people.filter((x) => x.now)) { const m = market.sets[1].find((x) => x.cik === h.cik && x.form === "13F-HR" && x.quarter === Q)!; assert.equal(m.rows.filter((x) => !x.pc && !x.prn && no.get(x.n) === top.s).reduce((n, x) => n + x.sh, 0), h.now); }
  const [t] = await sql<{ n: number; bad: number }>`select count(turnover)::int as n, count(*) filter (where turnover < 0 or turnover > 1.01)::int as bad from fund_reports where quarter = ${Q}::date`; assert.ok(Number(t.n) > 40); assert.equal(Number(t.bad), 0);
  const eye = await C.listsByEye(sql); assert.ok("lists" in eye); assert.equal(eye.lists!.length, 12); assert.equal(eye.splits!.length, 2); assert.equal(eye.numbers!.length, 1); assert.match(eye.lists![0].rows[0].name, /MADE UP \d+ INC/); assert.ok(eye.lists![0].rows[0].price! > 0);
  for (const x of [...r.said, ...r.bodies, JSON.stringify(eye), JSON.stringify(l), JSON.stringify(await C.changesStatus(sql))]) assert.doesNotMatch(x, NUMBER);
  // done is done; a split the site learns of later makes it due again
  assert.equal((await C.due(sql)).go, false); const [{ s }] = await sql<{ s: number }>`select s from fund_stock_quarters where quarter = ${Q}::date and holders between 3 and 8 and bets is not null order by s limit 1`;
  await sql`insert into securities (security_id, kind, name, first_seen, last_seen) values ('US-A', 's', 'A', '2026-01-01', '2027-01-01')`; await sql`insert into security_ids (security_id, scheme, value, valid_from) values ('US-A', 'yahoo', 'AA-B', '2026-01-01')`; await sql`update fund_stocks set security_id = 'US-A' where s = ${s}`;
  await sql`insert into marketstack_splits (symbol, day, factor) values ('AA.B', '2026-06-30', 7), ('AA.B', '2026-08-03', 2), ('AA.B', '2026-09-30', 1.5), ('AA.B', '2026-10-01', 9)`; assert.deepEqual(await C.splitsBetween(sql, B, Q), [[s, 3]], "after the first quarter's end, up to and with the second's");
  assert.equal((await C.due(sql)).go, true); assert.equal(JSON.parse((await job(sql)).said.at(-1)!).splitsStored, 1); assert.deepEqual((await C.readLists(sql))!.basis.factor.find(([x]) => x === s), [s, 3]);
});

test("the two programs differ, or the packs do not give back the stored holders: nothing is posted", async () => {
  const { sql } = await madeStore({});
  for (const spoil of [(x: { stocks: Record<string, { buyers: number }> }) => { Object.values(x.stocks)[3].buyers++; }, (x: { lists: { mostSold: number[] } }) => { x.lists.mostSold.reverse(); }, (x: { unfit: { now: string[] } }) => { x.unfit.now.push("1"); }, (x: { funds: Record<string, number[]> }) => { Object.values(x.funds)[0][0]++; }]) {
    await assert.rejects(job(sql, async (dir: string, what: string) => { const x = await second(dir, what); if (what === "packs") spoil(x); return x; }), /the two programs do not agree/); assert.equal(await C.readLists(sql), null);
  }
  // a second program that sees no split: those stocks are unclear, and in this small store they are too much of the value
  await assert.rejects(job(sql, async (dir: string, what: string) => { const x = await second(dir, what); if (what === "see") x.split = {}; return x; }), /do not pass the last look: .*stocks left unclear hold/);
  await sql`update fund_stock_quarters set holders = holders + 1 where quarter = ${Q}::date and s = (select min(s) from fund_stock_quarters where quarter = ${Q}::date)`; await assert.rejects(job(sql), /1 stocks have other holders/);
  const [n] = await sql<{ n: number }>`select count(top)::int as n from fund_stock_quarters`; assert.equal(Number(n.n), 0);
});

test("lists of a job that began before the store moved on are refused; closed years have no lines to give", async () => {
  const { sql } = await madeStore({}); const blob = { quarter: Q, before: null, v: 1 } as never; assert.equal((await C.storeLists(sql, Q, { print: "x", rows: 0, blob })).ok, false); assert.deepEqual(await C.refs(sql, "2024-06-30"), []);
});
