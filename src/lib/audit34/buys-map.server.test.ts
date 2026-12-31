// audit34: made-up BUYs go into the store and come out as kpm151's map reads them; the price after a BUY is the first one 1 to
// 60 minutes later; held contracts stay out and are counted; a kind is read once.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Entry } from "../algo10/calendar.ts";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { mapB } from "../kpm151/map-b.ts";
import type { MapOut } from "../kpm151/row.ts";

aliasImports();
const { buysMap, fills, readBuys } = await import("./buys-map.server.ts");
const { keepGot } = await import("./got.server.ts");
const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Entry[] }).entries;
const iso = (t: number) => new Date(t).toISOString(), T = Date.parse("2027-03-01T12:00:00Z"), MIN = 60_000, DAY = 86_400_000;
const db = async () => (await migratedDb()) as unknown as Sql;

type V = { venue?: string; id: string; kind: string; side?: string; at: number; closes: number; price: number; event?: string; subject?: string; other?: [venue: string, id: string, side: string, cost: number]; edge?: number };
const put = (sql: Sql, rows: V[]) => sql.query(
  `insert into bet_verdicts (venue, id, kind, side, at, event_id, subject, closes_at, price, fee, cost, edge, other_venue, other_id, other_side, other_cost, quote_at) select x.venue, x.id, x.kind, x.side, x.at::timestamptz, x.event, x.subject, x.closes::timestamptz, x.price, 0.02, x.price + 0.02, x.edge, x.ov, x.oid, x.os, x.oc, x.at::timestamptz - interval '12 minutes'
   from jsonb_to_recordset($1::jsonb) as x(venue text, id text, kind text, side text, at text, event text, subject text, closes text, price float8, edge float8, ov text, oid text, os text, oc float8)`,
  [JSON.stringify(rows.map((r) => ({ venue: r.venue ?? "kalshi", id: r.id, kind: r.kind, side: r.side ?? "yes", at: iso(r.at), event: r.event ?? "", subject: r.subject ?? "Economy", closes: iso(r.closes), price: r.price, edge: r.edge ?? 0.05, ov: r.other?.[0] ?? null, oid: r.other?.[1] ?? null, os: r.other?.[2] ?? null, oc: r.other?.[3] ?? null })))]);
const quote = (sql: Sql, id: string, at: number, bid: number, ask: number, venue = "kalshi") => sql.query(`insert into bet_snaps (venue, id, at, price, bid, ask) values ($1, $2, $3::timestamptz, $4, $4, $5)`, [venue, id, iso(at), bid, ask]);
const ledger = (sql: Sql, kind: string, subject: string, at: number, due: number, detail: object) => sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, detail) values ($1, $2, $3::text, $3::text::timestamptz, $4::timestamptz, $5::jsonb)`, [kind, subject, iso(at), iso(due), JSON.stringify(detail)]);

test("the price after a BUY: the first one 1 to 60 minutes later, for both sides of a pair, once", async () => {
  const sql = await db(), at = T - 90 * MIN;
  await put(sql, [
    { id: "KXA-1", kind: "fair", at, closes: T + DAY, price: 0.4 }, { id: "KXB-1", kind: "fair", at, closes: T + DAY, price: 0.4 }, { id: "KXC-1", kind: "fair", at: T - 30 * MIN, closes: T + DAY, price: 0.4 },
    { id: "KXD-1", kind: "cross", at, closes: T + DAY, price: 0.4, other: ["polymarket", "77", "no", 0.5] },
  ]);
  await quote(sql, "KXA-1", at + 0.5 * MIN, 0.1, 0.11); await quote(sql, "KXA-1", at + 5 * MIN, 0.41, 0.43); await quote(sql, "KXA-1", at + 30 * MIN, 0.6, 0.62);
  await quote(sql, "KXB-1", at + 61 * MIN, 0.41, 0.43);
  await quote(sql, "KXC-1", T - 20 * MIN, 0.41, 0.43);
  await quote(sql, "KXD-1", at + 9 * MIN, 0.38, 0.39); await quote(sql, "77", at + 9 * MIN, 0.45, 0.47, "polymarket");
  assert.equal(await keepGot(sql, T), 3);
  assert.equal(await keepGot(sql, T), 0, "kept once");
  assert.deepEqual((await sql.query(`select id, bid, ask from bet_got order by id`)) as unknown[], [{ id: "77", bid: 0.45, ask: 0.47 }, { id: "KXA-1", bid: 0.41, ask: 0.43 }, { id: "KXD-1", bid: 0.38, ask: 0.39 }]);
  const { buys } = await readBuys(sql, T + DAY), of = (id: string) => buys.find((b) => b.legs[0]?.id === id)!;
  assert.ok(Math.abs(of("KXA-1").costGot! - (0.43 + 0.0172)) < 2e-3 && of("KXB-1").costGot === null, String(of("KXA-1").costGot));
  assert.ok(Math.abs(of("KXD-1").costWritten - 0.92) < 1e-9 && of("KXD-1").costGot! > 0.39 + 0.55 && of("KXD-1").chance === null);
  assert.ok(Math.abs(of("KXA-1").chance! - 0.47) < 1e-9 && of("KXA-1").ageMin === 12);
});

test("every kind comes out as it was written; one question on two exchanges is one unit; the first row stands", async () => {
  const sql = await db(), closes = T + 5 * DAY;
  await put(sql, [
    { id: "KXFED-27MAR-A", kind: "history", at: T, closes, price: 0.3, event: "KXFED-27MAR" }, { id: "KXFED-27MAR-B", kind: "cross", at: T, closes, price: 0.3, event: "KXFED-27MAR", other: ["polymarket", "9", "no", 0.6] },
    { venue: "polymarket", id: "9", kind: "history", at: T, closes, price: 0.7, side: "no", event: "p-fed" }, { id: "KXZ-1", kind: "decay", at: T, closes, price: 0.3 },
  ]);
  const leg = (id: string, price: number) => ({ venue: "kalshi", id, side: "yes", price, fee: 0.01, cost: price + 0.01, quoteAt: iso(T - 5 * MIN) });
  await ledger(sql, "best-bet", "best:x", T, closes, { reason: "outside-view", gradable: true, legs: [leg("KXCPI-1", 0.2)], cost: 0.21, implied: 0.33, name: "CPI", closesAt: iso(closes) });
  await ledger(sql, "best-bet", "best:x", T + DAY, closes, { reason: "outside-view", gradable: true, legs: [leg("KXCPI-1", 0.9)], cost: 0.91, implied: 0.95, name: "CPI", closesAt: iso(closes) });
  await ledger(sql, "best-bet", "best:set", T, closes, { reason: "lock-in", gradable: false, legs: [leg("KXCPI-2", 0.2)], cost: 0.21, implied: null, name: "CPI", closesAt: iso(closes) });
  await ledger(sql, "pick", "bets:kalshi:KXU3-1", T, closes, { venue: "kalshi", id: "KXU3-1", eventId: "KXU3", side: "no", price: 0.6, cost: 0.62, chance: 0.7, family: "econ", title: "Jobs", quoteAt: iso(T - 50 * MIN) });
  await ledger(sql, "crowd", "KXNFLREC-27MAR01BUFNE-X", T, closes, { group: "Props", feesSide: "no", feesCost: 0.42, bid: 0.6, ask: 0.64, ours: 0.4, priceAt: iso(T - MIN), kickoffAt: iso(T + 30 * MIN) });
  await ledger(sql, "crowd", "KXHIGHNY-27MAR02-B40", T, closes, { group: "Weather", feesSide: "yes", feesCost: 0.32, bid: 0.28, ask: 0.3, ours: 0.4 });
  const { buys } = await readBuys(sql, T + 2 * DAY), row = (id: string) => buys.filter((b) => b.legs[0]?.id === id);
  assert.deepEqual(buys.map((b) => b.kind).sort(), ["best-outside-view", "cross", "history", "history", "own", "own", "picks"]);
  assert.deepEqual([row("KXCPI-1").length, row("KXCPI-1")[0]?.price, row("KXCPI-1")[0]?.chance, row("KXCPI-1")[0]?.ageMin], [1, 0.2, 0.33, 5]);
  assert.equal(row("9")[0]?.unit, row("KXFED-27MAR-A")[0]?.unit);
  assert.notEqual(row("KXU3-1")[0]?.unit, row("9")[0]?.unit);
  const prop = row("KXNFLREC-27MAR01BUFNE-X")[0]!, wx = row("KXHIGHNY-27MAR02-B40")[0]!;
  assert.deepEqual([prop.price, prop.chance, prop.subject, prop.start, prop.sorts, wx.start, wx.sorts], [0.4, 0.6, "Sports", "within the hour before", ["props"], "not a game", ["weather"]]);
});

/** BUYs on many events and days, all priced at 50 cents; one in ten wins. */
async function many(events: number, days: number): Promise<Sql> {
  const sql = await db(), rows: V[] = Array.from({ length: events }, (_, i) => ({ id: `KXFED-E${i}-A`, event: `KXFED-E${i}`, kind: "fair", at: T, closes: T + (1 + (i % days)) * DAY, price: 0.5, subject: i % 2 ? "Economy" : "Politics" }));
  await put(sql, rows);
  await sql.query(`insert into bet_got (venue, id, buy_at, got_at, bid, ask) select venue, id, at, at + interval '5 minutes', 0.48, 0.5 from bet_verdicts`);
  await sql.query(`insert into bet_results (venue, id, yes) select venue, id, id ~ '7-A$' from bet_verdicts`);
  return sql;
}
const NOW = Date.parse("2028-08-01T12:00:00Z");
const words = (x: unknown) => x as Record<string, any>;

test("held contracts stay out and are counted, their endings are not asked for; then one reading, for good", async () => {
  const sql = await many(200, 40), asked: string[] = [];
  const spy = Object.assign((...a: unknown[]) => (sql as unknown as (...x: unknown[]) => unknown)(...a), { query: (q: string, v?: unknown[]) => { asked.push(q); return sql.query(q, v as never); } }) as unknown as Sql;
  const early = words(await buysMap(sql, { now: Date.parse("2027-01-05T00:00:00Z"), register, open: () => false, go: true }));
  assert.ok(!early.ok && early.wait.length === 11);
  const held = words(await buysMap(spy, { now: NOW, register, open: () => true })), no = words(await buysMap(spy, { now: NOW, register, open: () => true, go: true }));
  const fair = held.kinds.find((k: { kind: string }) => k.kind === "fair");
  assert.deepEqual([fair.buys, fair.held, fair.settled, fair.ready], [200, 200, 0, false]);
  assert.ok(!no.ok && /No ending was read/.test(no.refused) && !asked.some((q) => /r\.yes/.test(q)));
  const wrong = words(await buysMap(sql, { now: NOW, register, open: () => false, go: true, second: (rows): MapOut => mapB(rows.map((r, i) => (i ? r : { ...r, paid: 1 - r.paid }))) }));
  assert.ok(!wrong.ok && wrong.differ.length > 0, "one ending turned round and the two programs part");
  const one = words(await buysMap(sql, { now: NOW, register, open: () => false, go: true }));
  assert.deepEqual([one.ok, one.stored.kinds, one.stored.map.kinds[0].units, one.stored.map.faults.length > 0], [true, ["fair"], 200, true]);
  const two = words(await buysMap(sql, { now: NOW + 9 * DAY, register, open: () => false, go: true }));
  assert.ok(!two.ok && !two.kinds?.some((k: { kind: string }) => k.kind === "fair"), "fair is never read again");
});

test("the floors: a kind partly held is read only when its free BUYs fill them", () => {
  const b = (n: number, days: number) => Array.from({ length: n }, (_, i) => ({ unit: `u${i}`, closeAt: T + (i % days) * DAY, costGot: 0.5 }));
  assert.deepEqual([fills(b(90, 30)), fills(b(89, 30)), fills(b(300, 29)), fills(b(90, 30).map((x, i) => (i ? x : { ...x, costGot: null as unknown as number }))), fills([])], [true, false, false, false, false]);
});
