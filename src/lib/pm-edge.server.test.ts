// "Do we have an edge?" and the Both-exchanges board against an in-memory Postgres (PGLite) with every migration
// applied: verdicts read through the ledger, the forward test reading only its own rows, and the board's search,
// order and "both" view. No network.
//   node --experimental-strip-types --test src/lib/pm-edge.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();
const { pmEdge, FORWARD_SQL } = await import("./pm-edge.server.ts");
const { marketBoard } = await import("./bets-board.server.ts");
const { PM_TESTS } = await import("./pm-edge.ts");

const entries = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries;
const register = async () => entries;
const iso = (t: number) => new Date(t).toISOString();

test("the edge table: every listed test with a ledger verdict, and the forward test reads only its own window", async () => {
  const sql = await migratedDb();
  const close = Date.parse("2026-12-10T20:00:00Z");
  const obs = (id: string, source: string, at: number, chance: number, o: { bid?: number | null; ask?: number | null; closes?: number } = {}) =>
    sql.query(
      `insert into outside_observations (venue, id, source, day, at, event_id, event, outcome, kind, how, chance, bid, ask, closes_at)
       values ('kalshi', $1, $2, ($3::timestamptz)::date, $3::timestamptz, $1, 'Q', 'Yes', 'chance', 'stated', $4, $5, $6, $7::timestamptz)`,
      [id, source, iso(at), chance, o.bid === undefined ? 0.4 : o.bid, o.ask === undefined ? 0.45 : o.ask, iso(o.closes ?? close)],
    );
  await obs("A", "jobless-claims", close - 24 * 3600e3, 0.7); // in the window
  // 48 h before: outside the 12-36 h window. A whole day before the 24-hour row, so the two never share the key's
  // (venue, id, source, day) in any time zone: at 40 h they fell on one day in UTC and CI failed (debugall A2).
  await obs("A", "jobless-claims", close - 48 * 3600e3, 0.6, { closes: close });
  await obs("B", "cboe-vix1d", close - 20 * 3600e3, 0.2);
  await obs("OLD", "fed-futures", Date.parse("2026-12-07T12:00:00Z"), 0.9, { closes: Date.parse("2026-12-08T12:00:00Z") }); // before the start
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'A', true), ('kalshi', 'OLD', true)`);
  const view = await pmEdge(sql, Date.parse("2026-12-11T00:00:00Z"), { register });
  assert.equal(view.rows.length, PM_TESTS.length, "every listed test is registered, so every one has a row");
  for (const r of view.rows) assert.notEqual(r.verdict, "see results file", `${r.id} could not be read through the ledger`);
  const ladder = view.rows.find((r) => r.id === "2026-12-07-pm-price-ladder-history")!;
  assert.ok(["failed", "passed", "passed in part", "too few to tell", "void"].includes(ladder.word));
  assert.equal(view.rows.find((r) => r.id === "2026-12-07-pm-source-vs-mid-forward")!.word, "still collecting");
  assert.equal(view.forward.failed, null);
  assert.equal(view.forward.rows, 2, "the 48-hour row and the row from before 2026-12-08 are not read");
  const jobless = view.forward.families.find((f) => f.family === "jobless")!;
  assert.equal(jobless.settled, 1);
  assert.equal(jobless.verdict, "filling in");
  assert.equal(view.forward.families.find((f) => f.family === "cboe")!.settled, 0);
  assert.ok(view.pairs.length > 5);
  assert.equal(Object.values(view.counts).reduce((a, b) => a + b, 0), view.rows.length);
  assert.ok(view.outside, "the 2 December record's per-source tallies are read");
  assert.match(FORWARD_SQL, /o\.at >= \$1::timestamptz/);
});

test("the board: search, closes-within, volume floor, gap order and the Both-exchanges view", async () => {
  const sql = await migratedDb();
  const soon = (h: number) => iso(Date.now() + h * 3600e3);
  const bet = (venue: string, id: string, event: string, outcome: string, o: Record<string, unknown> = {}) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, fee_rate, settles)
       values ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, 'https://x', false, '', $11, null, '')`,
      [venue, id, event, outcome, o.category ?? "Economics", o.price ?? 0.5, o.bid ?? 0.49, o.ask ?? 0.51, o.vol ?? 1000, o.closes ?? soon(72), o.key ?? ""],
    );
  await bet("kalshi", "K1", "Fed decision in December?", "Cut 25bps", { price: 0.4, bid: 0.39, ask: 0.41, vol: 50000, key: "fed dec cut", closes: soon(10) });
  await bet("polymarket", "P1", "Fed decision in December?", "Cut 25bps", { price: 0.5, bid: 0.49, ask: 0.5, vol: 90000, key: "fed dec cut" });
  await bet("kalshi", "K2", "Bitcoin price on Dec 9?", "$100,000 or above", { category: "Crypto", vol: 2000, closes: soon(30) });
  await bet("kalshi", "K3", "Super Bowl winner", "Kansas City", { category: "Sports", vol: 100, key: "sb kc" });
  await bet("polymarket", "P3", "Super Bowl winner", "Kansas City", { category: "Sports", price: 0.5, bid: 0.48, ask: 0.52, vol: 100, key: "sb kc" });
  const k = await marketBoard(sql, { venue: "kalshi", q: "bitcoin" });
  assert.deepEqual(k.rows.map((r) => r.id), ["K2"]);
  assert.equal(k.total, 1);
  assert.equal(k.query.q, "bitcoin");
  assert.equal(k.pageSize, 30);
  assert.deepEqual((await marketBoard(sql, { venue: "kalshi", within: 24 })).rows.map((r) => r.id), ["K1"]);
  assert.deepEqual((await marketBoard(sql, { venue: "kalshi", minDollars: 10000 })).rows.map((r) => r.id), ["K1"]);
  const both = await marketBoard(sql, { venue: "both" });
  assert.equal(both.venue, "both");
  assert.equal(both.query.sort, "gap", "the Both view orders by the gap after fees by default");
  assert.deepEqual(both.rows.map((r) => r.id).sort(), ["K1", "K3"]);
  assert.ok(both.rows.every((r) => r.other != null));
  const gaps = both.rows.map((r) => r.other!.afterFees ?? -Infinity);
  assert.ok(gaps[0] >= gaps[1], "widest gap first");
  assert.deepEqual(both.picks.rows, []);
  const tests = (await marketBoard(sql, { venue: "kalshi" })).picks.tests.map((t) => t.id);
  assert.ok(tests.includes("2026-12-07-pm-price-ladder-history") && tests.includes("2026-12-07-pm-source-vs-mid-forward"));
});
