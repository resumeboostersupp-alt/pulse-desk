// Politics "On both exchanges" from the stored lists (debugall A5, 2026-12-13). The page read the first 1,200 open
// Kalshi events of every category and Polymarket's top 40, so the big political events were rarely both in hand and
// the page's lead view said "No question is paired on both exchanges right now" while the bet drawers paired them.
//   node --experimental-strip-types --test src/lib/politics-stored.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fieldsFromRows, matchInputs, type StoredBetRow } from "./politics-stored.ts";
import { matchFields, type Field } from "./odds.ts";

const at = "2026-12-13T16:32:00.000Z";
const row = (venue: string, event_id: string, event: string, outcome: string, price: number, o: Partial<StoredBetRow> = {}): StoredBetRow => ({ venue, event_id, event, outcome, price, bid: null, ask: null, volume_day: 100, closes_at: "2028-11-07T00:00:00Z", seen_at: at, ...o });
const NAMES: Array<[string, number, number]> = [["Gavin Newsom", 0.21, 0.22], ["Jon Ossoff", 0.23, 0.236], ["Josh Shapiro", 0.08, 0.075], ["Pete Buttigieg", 0.05, 0.06]];

test("stored rows become one field per event, priced at the mid when the book is tight, newest read time kept", () => {
  const rows = [
    row("kalshi", "KXDEM-28", "2028 Democratic presidential nominee", "Jon Ossoff", 0.2, { bid: 0.22, ask: 0.24, seen_at: "2026-12-13T16:30:00.000Z" }),
    row("kalshi", "KXDEM-28", "2028 Democratic presidential nominee", "Gavin Newsom", 0.21),
    row("kalshi", "KXDEM-28", "2028 Democratic presidential nominee", "Nobody", 0, { volume_day: 5 }),
    row("kalshi", "KXGOV", "Governor of Ohio", "Wide book", 0.5, { bid: 0.1, ask: 0.9 }),
  ];
  const fields = fieldsFromRows(rows, "Kalshi");
  assert.equal(fields.length, 2);
  const dem = fields.find((f) => f.id === "KXDEM-28")!;
  assert.deepEqual(dem.outcomes.map((o) => [o.name, o.p]), [["Jon Ossoff", 0.23], ["Gavin Newsom", 0.21]], "mid of 22/24, then the last price; an unpriced name is left out; likeliest first");
  assert.equal(dem.storedAt, at);
  assert.equal(dem.volume, 205);
  assert.equal(fields.find((f) => f.id === "KXGOV")!.outcomes[0].p, 0.5, "a wide book falls back to the last price");
});

test("an event missing from the live sample is still paired from the store, and a live copy wins over a stored one", () => {
  const live: Field[] = [{ venue: "Kalshi", id: "KXOTHER", title: "Will the Senate pass the budget?", volume: 9, closes: null, outcomes: [{ name: "Yes", p: 0.4 }] }];
  const polyLive: Field[] = [{ venue: "Polymarket", id: "democratic-presidential-nominee-2028", title: "Democratic Presidential Nominee 2028", volume: 50, closes: null, outcomes: NAMES.map(([name, , p]) => ({ name, p })) }];
  const stored = fieldsFromRows(NAMES.map(([name, p]) => row("kalshi", "KXDEM-28", "2028 Democratic presidential nominee", name, p)), "Kalshi");
  assert.equal(matchFields(live, polyLive).length, 0, "the old read: nothing to pair");
  const k = matchInputs(live, stored);
  const pairs = matchFields(k, polyLive);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].kalshi.id, "KXDEM-28");
  assert.equal(pairs[0].kalshi.storedAt, at, "a stored price says so");
  const liveDem: Field = { ...stored[0], storedAt: undefined, outcomes: NAMES.map(([name, p]) => ({ name, p: p + 0.01 })) };
  const both = matchInputs([liveDem], stored);
  assert.equal(both.length, 1, "one copy per event");
  assert.equal(both[0].storedAt, undefined, "the live copy is kept");
  const sameTitle = matchInputs(polyLive, fieldsFromRows([row("polymarket", "123", "Democratic Presidential Nominee 2028", "Jon Ossoff", 0.2)], "Polymarket"));
  assert.equal(sameTitle.length, 1, "Polymarket's stored event id differs from the live slug: the title decides");
});

test("the stored read: the busiest open political events of each venue, every outcome, nothing closed or off-subject", async () => {
  const { migratedDb } = await import("./test-pglite.ts");
  const { storedPoliticsFields } = await import("./politics-stored.server.ts");
  const sql = await migratedDb();
  const soon = new Date(Date.now() + 30 * 86400e3).toISOString();
  const past = new Date(Date.now() - 86400e3).toISOString();
  const bet = (venue: string, id: string, ev: string, event: string, outcome: string, category: string, price: number, closes = soon) =>
    sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, volume_day, closes_at) values ($1, $2, $3, $4, $5, $6, $7, 10, $8)`, [venue, id, ev, event, outcome, category, price, closes]);
  for (const [i, [name, p]] of NAMES.entries()) await bet("kalshi", `KXDEM-${i}`, "KXDEM-28", "2028 Democratic presidential nominee", name, "Elections", p);
  await bet("kalshi", "KXNBA-1", "KXNBA", "NBA champion", "Lakers", "Sports", 0.2);
  await bet("kalshi", "KXOLD-1", "KXOLD", "Old election", "Someone", "Politics", 0.5, past);
  for (const [i, [name, , p]] of NAMES.entries()) await bet("polymarket", `${900 + i}`, "77", "Democratic Presidential Nominee 2028", name, "Politics", p);
  const got = await storedPoliticsFields(sql);
  assert.equal(got.failed, false);
  assert.deepEqual(got.kalshi.map((f) => f.id), ["KXDEM-28"]);
  assert.equal(got.kalshi[0].outcomes.length, 4);
  assert.ok(got.kalshi[0].storedAt);
  assert.equal(matchFields(got.kalshi, got.poly).length, 1, "the two stored copies pair");
});
