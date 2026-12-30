// The decision page against an in-memory Postgres (PGLite) with every migration applied: the bets run's copy into
// bet_snaps and bet_late, the record and forward tests from the marks, and the page itself, which must never ask an
// exchange anything.
//   node --experimental-strip-types --test src/lib/bet-value.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import { holdClockBefore } from "./test-clock.ts";

// These tests read open records before their judge date.
holdClockBefore("2027-04-15");

aliasImports();
const { writeValueSnaps, computeValueRecord, valueBoard, keptLocks, readKeptBoard, keepBoard, keptIsStale, isPlainQuery, valueKeptKey, VALUE_KEPT_MS } = await import("./bet-value.server.ts");
const { compareVenues } = await import("./bet-value.ts");

const soon = (h: number) => new Date(Date.now() + h * 3600000).toISOString();

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  const bet = (venue: string, id: string, eventId: string, event: string, outcome: string, o: Record<string, unknown> = {}) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, change_day, change_hour, fee_rate, seen_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $11, 'https://x', $12, $13, $14, null, $15, $16, $17)`,
      [venue, id, eventId, event, outcome, o.category ?? "Economics", o.price ?? 0.5, o.bid ?? 0.49, o.ask ?? 0.51, o.vol ?? 1000, o.closes ?? soon(72), o.exclusive ?? false, o.other ?? "", o.key ?? "", o.hour ?? null, o.fee ?? null, o.seen ?? new Date().toISOString()],
    );
  await bet("kalshi", "KXFED-T4", "KXFED", "Fed decision in December?", "Cut 25bps", { price: 0.7, bid: 0.69, ask: 0.71, vol: 50000, key: "fed cut", closes: soon(24) });
  await bet("polymarket", "111", "PE1", "Fed decision in December?", "Cut 25bps", { price: 0.71, bid: 0.705, ask: 0.715, vol: 90000, key: "fed cut", fee: 0, category: "Economy", hour: 0.06 });
  await bet("kalshi", "KXHIGH-A", "KXHIGH", "Highest temperature in Chicago?", "40-41", { category: "Climate and Weather", price: 0.6, bid: 0.58, ask: 0.6, exclusive: true, closes: soon(10) });
  await bet("kalshi", "KXHIGH-B", "KXHIGH", "Highest temperature in Chicago?", "42-43", { category: "Climate and Weather", price: 0.4, bid: 0.38, ask: 0.4, exclusive: true, closes: soon(10) });
  await bet("polymarket", "222", "GAME", "Lakers vs Celtics", "Lakers", { category: "Sports", price: 0.35, bid: 0.34, ask: 0.36, other: "Celtics", fee: 0, closes: soon(30) });
  // Settled history for the record: 40 Kalshi Economics bets marked at 70, 32 of which came true.
  for (let i = 0; i < 40; i++) {
    await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at) values ('kalshi', $1, date '2026-11-20', 0.7, 0.69, 0.71, 'Economics', timestamptz '2026-11-25T00:00:00Z')`, [`H${i}`]);
    await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', $1, $2)`, [`H${i}`, i % 5 !== 0]);
  }
  return sql;
}

/** Fails any request to the outside: the page and the writer must not make one. */
function noFetch(): { calls: string[]; restore: () => void } {
  const real = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls.push(String(input instanceof Request ? input.url : input));
    throw new Error("no network in this test");
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = real) };
}

test("the bets run's copy: price points for the most traded, late entries a day out, exits 1 to 4 hours before the same close", async () => {
  const sql = await seeded();
  const net = noFetch();
  try {
    const note = await writeValueSnaps(sql);
    assert.match(note, /5 price points, 1 late entries, 0 late exits/);
    // Run again without a new read: nothing is written twice.
    assert.match(await writeValueSnaps(sql), /0 price points, 0 late entries/);
    const [late] = (await sql.query(`select id, entry_ask, exit_at from bet_late`)) as Array<{ id: string; entry_ask: number; exit_at: unknown }>;
    assert.equal(late.id, "KXFED-T4");
    assert.equal(Number(late.entry_ask), 0.71);
    assert.equal(late.exit_at, null);
    // Twenty-one hours later the same bet is re-read three hours before its close.
    await sql.query(`update bet_late set closes_at = now() + interval '3 hours'`);
    await sql.query(`update bets set closes_at = (select closes_at from bet_late), seen_at = now(), bid = 0.8, ask = 0.82, price = 0.81 where id = 'KXFED-T4'`);
    assert.match(await writeValueSnaps(sql), /1 late exits/);
    const [exit] = (await sql.query(`select exit_bid from bet_late`)) as Array<{ exit_bid: number }>;
    assert.equal(Number(exit.exit_bid), 0.8);
    // graderfix 2026-12-09: a later read in the window with no bid (0, or nothing stored) is no exit price and never
    // replaces the quote. Before, the 0 was copied over the 0.80 and the bet scored as sold for nothing.
    await sql.query(`update bets set seen_at = now() + interval '10 minutes', bid = 0, ask = 0.99 where id = 'KXFED-T4'`);
    assert.match(await writeValueSnaps(sql), /0 late exits/);
    await sql.query(`update bets set seen_at = now() + interval '20 minutes', bid = null, ask = null where id = 'KXFED-T4'`);
    assert.match(await writeValueSnaps(sql), /0 late exits/);
    assert.equal(Number(((await sql.query(`select exit_bid from bet_late`)) as Array<{ exit_bid: number }>)[0].exit_bid), 0.8);
    // A later two-sided read does replace it: the exit is the last stored quote.
    await sql.query(`update bets set seen_at = now() + interval '30 minutes', bid = 0.84, ask = 0.86 where id = 'KXFED-T4'`);
    assert.match(await writeValueSnaps(sql), /1 late exits/);
    assert.equal(Number(((await sql.query(`select exit_bid from bet_late`)) as Array<{ exit_bid: number }>)[0].exit_bid), 0.84);
    assert.equal(net.calls.length, 0);
  } finally {
    net.restore();
  }
});

test("the record and the forward tests from the database: descriptive cells, test (a) and (c) collecting", async () => {
  const sql = await seeded();
  const rec = await computeValueRecord(sql);
  assert.equal(rec.settled, 40);
  const cell = rec.cells.find((c) => c.venue === "kalshi" && c.subject === "Economy" && c.band === 3)!;
  assert.equal(cell.n, 40);
  assert.equal(cell.won, 0.8);
  assert.equal(rec.a.state, "collecting");
  assert.equal(rec.a.questions, 0, "marks before 2026-12-09 are not part of test (a)");
  assert.equal(rec.c.state, "collecting");
});

test("the page: cards with the market's pick, the record, no site pick, the money and the tests, and no exchange request", async () => {
  const sql = await seeded();
  await writeValueSnaps(sql);
  await sql.query(`insert into kv (key, value, at) values ('related-gaps:all', $1::jsonb, now())`, [JSON.stringify({ rows: [{ key: "k1", kind: "field-yes", venue: "kalshi", title: "Highest temperature in Chicago?", rule: 2, legs: [{ event: "Highest temperature in Chicago?", label: "40-41", url: "u" }, { event: "Highest temperature in Chicago?", label: "Other", url: "u" }], profit: 1.5, outlay: 40, checkedAt: new Date().toISOString(), url: "u" }] })]);
  const net = noFetch();
  try {
    assert.equal((await keptLocks(sql)).length, 1);
    const b = await valueBoard(sql, { venue: "kalshi" });
    assert.equal(b.venue, "kalshi");
    assert.equal(b.anyPick, false);
    assert.deepEqual(b.cards.map((c) => c.eventId), ["KXHIGH", "KXFED"], "money on the table first");
    const weather = b.cards[0];
    assert.equal(weather.pick?.label, "40-41");
    assert.equal(weather.money[0].kind, "lock-in set");
    const fed = b.cards[1];
    assert.equal(fed.pick?.label, "Yes");
    assert.equal(fed.pick?.line, "Cut 25bps");
    assert.equal(fed.onBoth, true);
    const v = compareVenues(fed.pick, "kalshi", Date.now());
    assert.equal(v.state === "cheaper" && v.venue, "polymarket", "Polymarket's 71.5¢ with no fee beats Kalshi's 71¢ plus its 1.44¢ fee");
    assert.equal(fed.record?.cell.n, 40);
    assert.deepEqual(fed.site, { state: "none" });
    assert.ok(b.paths["kalshi|KXFED-T4"]?.length === 1, "the card's price path from the site's own points");
    assert.deepEqual(b.tests.map((t) => t.state), ["collecting", "collecting", "collecting"]);
    assert.ok(b.opportunities.some((o) => o.kind === "lock-in set"));
    const poly = await valueBoard(sql, { venue: "polymarket" });
    const game = poly.cards.find((c) => c.eventId === "GAME")!;
    assert.equal(game.pick?.label, "Celtics");
    assert.ok(poly.opportunities.some((o) => o.kind === "moved in the hour" && /Fed/.test(o.title)));
    // betsmedia4: the coverage filter reads each event's stored count (no row: none).
    await sql.query(`insert into bet_media (venue, event_id, at, read) values ('kalshi', 'KXFED', now(), $1::jsonb)`, [JSON.stringify({ state: "coverage", n14: 2, nWindow: 4 })]);
    const enough = await valueBoard(sql, { venue: "kalshi", coverage: "enough" });
    assert.deepEqual(enough.cards.map((c) => c.eventId), ["KXFED"]);
    assert.deepEqual(enough.coverageCounts, { few: 1, enough: 1 });
    assert.equal(enough.filter.coverage, "enough");
    const few = await valueBoard(sql, { venue: "kalshi", coverage: "few" });
    assert.deepEqual(few.cards.map((c) => c.eventId), ["KXHIGH"]);
    assert.equal((await valueBoard(sql, { venue: "kalshi", coverage: "nonsense" })).coverageCounts, null);
    assert.equal(net.calls.length, 0, "a page view never asks an exchange");
  } finally {
    net.restore();
  }
});

test("tabs16: the plain board is kept with its timings, read back in one kv row, and stale once the stored list is newer", async () => {
  const sql = await seeded();
  await writeValueSnaps(sql);
  const net = noFetch();
  try {
    const timings: Record<string, number> = {};
    const b = await valueBoard(sql, { venue: "kalshi" }, Date.now(), timings);
    for (const step of ["stored list", "record", "lock-in sets", "outside views", "verdict context", "hour-ago prices", "price paths", "card readings", "total"]) assert.ok(Number.isFinite(timings[step]), `timed: ${step}`);
    assert.equal(await readKeptBoard(sql, "kalshi"), null, "nothing kept yet");
    await keepBoard(sql, "kalshi", b, timings);
    const kept = await readKeptBoard(sql, "kalshi");
    assert.ok(kept);
    assert.equal(kept.stale, false);
    assert.deepEqual(kept.board.cards.map((c) => c.eventId), b.cards.map((c) => c.eventId));
    assert.equal(kept.timings?.total, timings.total);
    assert.equal(await readKeptBoard(sql, "polymarket"), null, "each exchange has its own copy");
    // A bets run after the copy (its note written later) makes the copy stale.
    await sql.query(`insert into kv (key, value, at) values ('bets-notes', '[]'::jsonb, now() + interval '1 second')`);
    assert.equal((await readKeptBoard(sql, "kalshi"))?.stale, true);
    assert.equal(net.calls.length, 0);
  } finally {
    net.restore();
  }
});

test("tabs16: only the board a page opens with is kept; age and a newer basis make it stale", () => {
  assert.equal(isPlainQuery({ venue: "kalshi" }), true);
  assert.equal(isPlainQuery({ venue: "kalshi", offset: 0, sort: "default", coverage: "" }), true);
  for (const q of [{ offset: 12 }, { subject: "Sports" }, { sort: "gap" }, { hasView: true }, { hasMedia: true }, { beyond: true }, { bets: true }, { coverage: "few" }]) assert.equal(isPlainQuery({ venue: "kalshi", ...q }), false, JSON.stringify(q));
  const now = Date.now();
  assert.equal(keptIsStale(now - 60_000, null, now), false);
  assert.equal(keptIsStale(now - VALUE_KEPT_MS - 1, null, now), true);
  assert.equal(keptIsStale(now - 60_000, now - 120_000, now), false, "basis older than the copy");
  assert.equal(keptIsStale(now - 60_000, now - 30_000, now), true, "basis newer than the copy");
  assert.equal(keptIsStale(Number.NaN, null, now), true);
});

test("kpm2: a lock-in set kept before the rule changed, or checked too long ago, is not served, from any kept copy", async () => {
  const sql = await seeded();
  const set = (more: Record<string, unknown>) => ({ key: "k", kind: "field-yes", venue: "kalshi", title: "Highest temperature in Chicago?", legs: [{ event: "Highest temperature in Chicago?", label: "Other", url: "u" }], profit: 54.36, outlay: 16.64, checkedAt: new Date().toISOString(), url: "u", ...more });
  const keep = (key: string, value: unknown) => sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = now()`, [key, JSON.stringify(value)]);
  const shown = async () => (await valueBoard(sql, { venue: "kalshi" })).opportunities.filter((o) => o.kind === "lock-in set").length;
  await keep("related-gaps:all", { rows: [set({})] });
  assert.equal(await shown(), 0, "no rule number: kept by the old code");
  await keep("related-gaps:all", { rows: [set({ rule: 2, checkedAt: new Date(Date.now() - 50 * 60_000).toISOString() })] });
  assert.equal(await shown(), 0, "checked 50 minutes ago");
  await keep("related-gaps:all", { rows: [set({ rule: 2 })] });
  assert.equal(await shown(), 1);
  // The whole page is kept too: a copy under the old name is never read, and a set in the new one goes when it is old.
  const board = { cards: [], opportunities: [{ kind: "lock-in set", at: new Date(Date.now() - 50 * 60_000).toISOString() }, { kind: "cross gap", at: null }] };
  await keep("value-board:kalshi", { board });
  assert.equal(await readKeptBoard(sql, "kalshi"), null);
  await keep(valueKeptKey("kalshi"), { board });
  assert.deepEqual((await readKeptBoard(sql, "kalshi"))?.board.opportunities.map((o) => o.kind), ["cross gap"]);
});
