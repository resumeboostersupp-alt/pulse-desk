// kpm191 (register 2027-01-01-kpm191-pairs-funnel) against an in-memory Postgres: what the count reads, and what it must not.
//   node --experimental-strip-types --test src/lib/kpm191/funnel.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { putWholeRules } from "../test-whole-rules.ts";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { pairsFunnel } = await import("./funnel.server.ts");
const NOW = Date.now(), day = (n: number) => new Date(NOW + n * 86400_000).toISOString();
const put = (sql: Sql, venue: string, id: string, eventId: string, event: string, outcome: string, key: string, bid: number, ask: number, settles = "AP") =>
  sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, match_key, fee_rate, settles, bid_size, ask_size, exclusive, seen_at)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 900, 0, $10, $11, 0, $12, $13, $13, true, $14)`, [venue, id, eventId, event, outcome, /vs/.test(event) ? "Sports" : "Culture", (bid + ask) / 2, bid, ask, day(60), key, settles, venue === "kalshi" ? 40 : null, new Date(NOW - 60_000).toISOString()]);

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  await put(sql, "kalshi", "K1", "KE1", "Who leads?", "Ann", "leads | ann", 0.38, 0.4);
  await put(sql, "polymarket", "P1", "PE1", "Who leads?", "Ann", "leads | ann", 0.45, 0.47);
  await putWholeRules(sql, "Ann", "K1", "P1");
  await put(sql, "kalshi", "K2", "KE2", "Oscar Winner: Best Picture (In 2027)", "The Odyssey", "a", 0.5, 0.52, "");
  await put(sql, "polymarket", "P2", "PE2", "Oscars 2027: Best Picture Winner", "The Odyssey", "b", 0.55, 0.56, "");
  await put(sql, "kalshi", "K3", "KE3", "Washington vs New York Islanders (WSH vs NYI (Dec 30))", "New York Islanders", "", 0.5, 0.52);
  await put(sql, "polymarket", "P3", "PE3", "Washington Capitals vs. New York Islanders", "New York Islanders", "", 0.3, 0.31);
  await sql.query(`insert into bet_rules (venue, id, rule) values ('polymarket', 'P3', 'This market will resolve to "New York Islanders" if New York Islanders wins the game by 2 or more goals.')`);
  await sql.query(`insert into kv (key, value, at) values ('cash-rate', '{"rate":0.04,"asOf":"2026-12-31"}'::jsonb, now() - interval '9 days')`);
  return sql;
}

test("the site's pair and the wider one are counted apart, step by step, and nothing is written", async () => {
  const sql = await seeded();
  const sizes = async () => JSON.stringify(await sql.query(`select (select count(*) from kv)::int as kv, (select count(*) from bets)::int as bets, (select count(*) from arb_sightings)::int as gaps`));
  const before = await sizes(), r = await pairsFunnel(sql, NOW);
  assert.equal(await sizes(), before);
  assert.deepEqual(r.notRead, []);
  assert.deepEqual(r.possible, { kalshi: { questions: 3, outcomes: 3 }, polymarket: { questions: 3, outcomes: 3 } });
  assert.equal(r.site.pairs, 1);
  assert.deepEqual(r.site.steps.inOrder, { joined: 1, bothSides: 1, freshTogether: 1, underBeforeFees: 1, underAfterFees: 1, sizeKnownBothSides: 0, accepted: 0 }, "Polymarket's list gives no size");
  assert.equal(r.site.steps.alone.accepted, 1);
  assert.deepEqual(r.site.acceptedQuestions, { "Who leads?": 1 });
  assert.equal(r.wider.pairs, 1, "the spread kept under the game's own name is left out");
  assert.equal(r.leftOutAsPointSpread, 1);
  assert.deepEqual(r.wider.refusedBecause, { "rules not comparable": 1 });
  assert.deepEqual(Object.keys(r.wider.byKind), ["Culture"]);
  const [top] = r.site.underNow.largest;
  assert.deepEqual([top.centsLeft, top.pairs, top.dollars, top.days], [5, 40, 2, 60]);
  assert.equal(r.billsPct, 4, "the stored rate is read however old; nobody is asked for a new one");
});

test("the file names no ending and no sealed record, and asks nobody", () => {
  const code = readFileSync(new URL("./funnel.server.ts", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(code, /estimates|bet_results|fetch\(|getJson|cashRate\(|insert |update |delete /);
});
