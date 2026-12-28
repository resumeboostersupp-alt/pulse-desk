// buys8: a delisted stock's closes, day and reason survive the stores that replace them.
//   node --experimental-strip-types --test src/lib/buys8/stopped.server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { writePacks } from "../screener-every.server.ts";
import { runSecBackfill } from "../history/sec-filings.server.ts";
import * as K from "./stopped.ts";
import { endingListsDue, keepStopped, keptCloses } from "./stopped.server.ts";

const LEFT = "2026-12-14";
const day = (n: number) => K.plusDays(LEFT, n);
const pack = (from: number, c: number[]) => ({ d: c.map((_, i) => day(from + i)), c, v: c.map(() => 1000) });
type Db = Awaited<ReturnType<typeof migratedDb>>;
const event = (sql: Db, on: string, symbol: string, ev: string, detail: Record<string, string>) => sql`insert into listing_events (day, symbol, event, detail) values (${on}::date, ${symbol}, ${ev}, ${JSON.stringify(detail)}::jsonb)`;
const row = async (sql: Db, symbol: string) => (await sql<Record<string, any>>`select *, last_day::text as last_day, stopped_on::text as stopped_on, back_on::text as back_on, left_on::text as left_on from stopped_listings where symbol = ${symbol}`)[0];
const store = (sql: Db, symbol: string, p: ReturnType<typeof pack>) => writePacks(sql, [{ symbol, pack: p as never, longRead: null, reseed: false }]);

async function seeded(): Promise<Db> {
  const sql = await migratedDb();
  await sql`insert into securities (security_id, kind, name, exchange, cik, active, first_seen, last_seen) values ('sec1', 's', 'Acme Inc.', 'N', '1234', false, '2026-12-01', ${day(-1)}::date)`;
  await sql`insert into security_ids (security_id, scheme, value, valid_from, valid_to, source) values ('sec1', 'ticker', 'ACM.B', '2026-12-01', ${LEFT}::date, 'test')`;
  await sql`insert into snapshots (dataset, key, known_at, body_hash, bytes, body) values ('listing-flags', 'flags', ${`${day(-5)}T12:00:00Z`}::timestamptz, 'h', 2, '{"FND":"D"}'::jsonb)`;
  await event(sql, LEFT, "ACM.B", "delisted", { name: "Acme Inc.", exchange: "N", kind: "s" });
  await event(sql, LEFT, "WRT", "delisted", { name: "Acme warrant", exchange: "N", kind: "w" });
  await event(sql, LEFT, "OLD", "ticker-change", { to: "NEW", name: "Moved Co", exchange: "N", kind: "s" });
  await event(sql, LEFT, "FND", "delisted", { name: "Fund", exchange: "P", kind: "f" });
  await store(sql, "ACM-B", pack(-4, [10, 11, 12, 13]));
  return sql;
}

test("a delisted stock gets one row with its last close; warrants and ticker changes do not", async () => {
  const sql = await seeded();
  assert.match(await keepStopped(sql, day(1)), /2 new, 2 watched, 2 written, 0 settled as stopped, 1 with no stored close/);
  const r = await row(sql, "ACM.B");
  assert.deepEqual([r.page_symbol, r.cik, r.last_day, r.last_close, r.stopped_on, r.settled, r.ending], ["ACM-B", "1234", day(-1), 13, null, false, "none"]);
  assert.equal((await row(sql, "FND")).flag, "D");
  assert.equal((await sql`select 1 from stopped_listings`).length, 2);
  assert.match(await keepStopped(sql, day(1)), /0 new, 2 watched, 0 written/, "a second run writes nothing");
});

test("the ticker is given to another company: the old closes stay and the stock is settled as stopped", async () => {
  const sql = await seeded();
  await keepStopped(sql, day(1));
  await store(sql, "ACM-B", pack(-4, [90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101]));
  await event(sql, day(5), "ACM.B", "listed", { name: "Another Corp", exchange: "Q", kind: "s" });
  await keepStopped(sql, day(8));
  const r = await row(sql, "ACM.B");
  assert.deepEqual([r.last_day, r.last_close, r.stopped_on, r.settled], [day(-1), 13, day(-1), true]);
  assert.deepEqual((await keptCloses(sql, ["ACM-B"], day(-3))).get("ACM-B")!.c, [10, 11, 12, 13]);
  assert.equal((await keptCloses(sql, ["ACM-B"], LEFT)).size, 0, "a list made after it left is not this company's");
});

test("still trading elsewhere: closes go on being copied, and it stops only after 45 quiet days", async () => {
  const sql = await seeded();
  await keepStopped(sql, day(1));
  await store(sql, "ACM-B", pack(-4, [10, 11, 12, 13, 2, 1.5, 1.2]));
  await keepStopped(sql, day(3));
  assert.deepEqual([(await row(sql, "ACM.B")).last_close, (await row(sql, "ACM.B")).stopped_on], [1.2, null]);
  await keepStopped(sql, day(60));
  assert.deepEqual([(await row(sql, "ACM.B")).stopped_on, (await row(sql, "ACM.B")).settled], [day(2), true]);
});

test("the SEC step reads a stopped company's list first, on its due days, and past the cap", async () => {
  const sql = await seeded();
  await keepStopped(sql, day(1));
  assert.deepEqual(await endingListsDue(sql, day(1), 10), []);
  assert.deepEqual(await endingListsDue(sql, day(2), 10), ["1234"]);
  const list = { filings: { recent: { form: ["8-K", "4"], filingDate: [LEFT, LEFT], items: ["2.01,3.01,5.01", ""], accessionNumber: ["0000000001-26-000001", "0000000001-26-000002"] } } };
  const asked: string[] = [];
  const run = (n: number, cap?: number) => runSecBackfill(sql, Date.now() + 60_000, { force: true, contact: true, now: Date.parse(`${day(n)}T12:00:00Z`), pace: async () => {}, cap, submissions: async (cik) => { asked.push(cik); return list; } });
  assert.match(await run(2), /1 lists of companies that left the exchanges read for why/);
  const r = await row(sql, "ACM.B");
  assert.deepEqual([r.ending, r.ending_form, r.filings_reads, r.filings.length], ["bought", "8-K 2.01,3.01,5.01", 1, 1]);
  assert.equal((await sql`select 1 from sec_filings`).length, 0, "its list does not go into the capped store");
  await run(3);
  assert.equal(asked.length, 1, "not asked again before the next due day");
  await run(15, 0);
  assert.equal(asked.length, 2, "asked past the cap");
  await keepStopped(sql, day(16));
  assert.equal((await row(sql, "ACM.B")).ending, "bought", "what the list said is kept");
});
