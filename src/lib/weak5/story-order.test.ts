// weak5 W2: inside the entry hour, a story market with no two-sided quote yet goes before one already quoted (a fast
// entry needs only the first quote). Pure order, then the store read on an in-memory Postgres (no network).
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { STANCE_TICK_HOURS, fillFreePlaces, placesNote } from "../weak3/stance-ticks.ts";

aliasImports();
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;
const { readStanceMarkets } = await import("../weak3/stance-ticks.server.ts");
const { MODEL } = await import("../bets14/stance-edge.ts");

const H = 3_600_000;
const now = Date.now();
const m = (id: string, agoMin: number, ticked?: boolean) => ({ venue: "kalshi", id, known: now - agoMin * 60_000, ...(ticked === undefined ? {} : { ticked }) });

test("before (weak4's order) and after: with two free places, the quoted entry-hour market waits for the unquoted one", () => {
  const existing = Array.from({ length: 98 }, (_, i) => `P${i}`);
  const cands = [m("NEW-QUOTED", 5, true), m("MID-QUOTED", 20, true), m("OLDER-NONE", 50, false)];
  // weak4 took the two newest (both already quoted); now the unquoted one rides first, then the newest quoted one.
  assert.deepEqual(fillFreePlaces(existing, cands, now), ["OLDER-NONE", "NEW-QUOTED"]);
  // With no `ticked` known (an older reader), the order is weak4's exactly: newest first.
  assert.deepEqual(fillFreePlaces(existing, cands.map(({ venue, id, known }) => ({ venue, id, known })), now), ["NEW-QUOTED", "MID-QUOTED"]);
});

test("past the entry hour: a market with no quote yet rides first (weak6), then the quoted ones, entry hour first", () => {
  const existing = Array.from({ length: 97 }, (_, i) => `P${i}`);
  const got = fillFreePlaces(existing, [m("HOLD-NONE", 300, false), m("HOLD-QUOTED", 120, true), m("ENTRY-QUOTED", 30, true)], now);
  // weak6 (needOf): HOLD-NONE, 5 h old with no quote since its story, can still give bets14 its entry, so it rides
  // before the two markets already quoted (weak5's order was ENTRY-QUOTED, HOLD-QUOTED, HOLD-NONE).
  assert.deepEqual(got, ["HOLD-NONE", "ENTRY-QUOTED", "HOLD-QUOTED"]);
  assert.deepEqual(fillFreePlaces(existing, [m("STALE", (STANCE_TICK_HOURS + 1) * 60, false)], now), []);
});

test("the dry note counts the entry-hour markets not yet quoted", () => {
  const note = placesNote("kalshi", 70, [m("A", 5, true), m("B", 10, false), m("C", 300, false)], ["B"], now);
  assert.match(note, /3 story markets in the last 26 h \(2 in their entry hour, 1 of them not yet quoted\); 1 would be added \(1 in their entry hour\)/);
});

test("the store read marks a market quoted only by a two-sided tick at or after its newest story", async () => {
  const sql = await migratedDb();
  const iso = (ms: number) => new Date(ms).toISOString();
  const story = async (id: string, agoMs: number) => {
    await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key) values ('kalshi', $1, $2, 'Q', 'Yes', 'Economics', 0.42, 0.3, 0.5, 100, 0, $3, 'https://x', false, '', '')`, [id, `${id}-E`, iso(now + 72 * H)]);
    await sql.query(`insert into sent_links (venue, event_id, news_id, first_seen) values ('kalshi', $1, 'n1', $2::timestamptz)`, [`${id}-E`, iso(now - agoMs)]);
    await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at) values ('kalshi', $1, $2, 'n1', $3, 1, 'yes', 'r', $4::timestamptz)`, [`${id}-E`, id, MODEL, iso(now - agoMs)]);
  };
  const tick = (id: string, agoMs: number, bid: number | null, ask: number | null) =>
    sql.query(`insert into bet_ticks (venue, id, at, bid, ask, bid_size, ask_size) values ('kalshi', $1, $2::timestamptz, $3, $4, 1, 1)`, [id, iso(now - agoMs), bid, ask]);
  await story("K-QUOTED", 30 * 60_000);
  await tick("K-QUOTED", 20 * 60_000, 0.3, 0.5);
  await story("K-BEFORE", 30 * 60_000);
  await tick("K-BEFORE", 40 * 60_000, 0.3, 0.5); // before the story: does not count
  await story("K-ONESIDED", 30 * 60_000);
  await tick("K-ONESIDED", 10 * 60_000, null, 0.5); // one side only: does not count
  await story("K-NONE", 30 * 60_000);
  const read = await readStanceMarkets(sql, now);
  const byId = Object.fromEntries(read.kalshi.map((c) => [c.id, c.ticked]));
  assert.deepEqual(byId, { "K-QUOTED": true, "K-BEFORE": false, "K-ONESIDED": false, "K-NONE": false });
  assert.equal(((await sql.query(`select count(*)::int as n from bet_ticks`)) as Array<{ n: number }>)[0].n, 3, "the read writes nothing");
});
