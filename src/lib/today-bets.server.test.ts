// tabs12: Today's "biggest day moves" read (todayMovers) lists exactly the movers the Kalshi and Polymarket boards lead
// with, whether the server instance holds the stored list or reads only the rows that can be movers. PGLite, every
// migration applied; no network.
//   node --experimental-strip-types --test src/lib/today-bets.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";

aliasImports();
const { marketBoard, todayMovers, MOVER_SQL } = await import("./bets-board.server.ts");

const soon = (h: number) => new Date(Date.now() + h * 3600000).toISOString();

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  const bet = (venue: string, id: string, o: Record<string, unknown> = {}) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, change_day, settles)
       values ($1, $2, $3, $4, 'Yes', 'Economics', $5, $6, $7, $8, 0, $9, 'https://x', false, '', '', $10, '')`,
      [venue, id, `E-${id}`, `Question ${id}?`, o.price ?? 0.5, o.bid ?? 0.49, o.ask ?? 0.51, o.vol ?? 5000, o.closes ?? soon(72), o.change ?? null],
    );
  // Kalshi: eight movers of different sizes (the board keeps six), one too thin, one all but decided, one wide, one closed.
  for (let i = 0; i < 8; i++) await bet("kalshi", `K${i}`, { change: (i % 2 ? -1 : 1) * (0.03 + i * 0.01), vol: 4000 + i });
  await bet("kalshi", "K-THIN", { change: 0.2, vol: 100 });
  await bet("kalshi", "K-DONE", { change: 0.2, price: 0.99, bid: 0.98, ask: 0.99 });
  await bet("kalshi", "K-WIDE", { change: 0.2, bid: 0.3, ask: 0.6 });
  await bet("kalshi", "K-SHUT", { change: 0.3, closes: soon(-1) });
  await bet("kalshi", "K-STILL", { change: 0.005 });
  // Polymarket: two movers, one under the line; the hot quote moves one mover's price out of the band.
  await bet("polymarket", "P1", { change: -0.05, vol: 9000 });
  await bet("polymarket", "P2", { change: 0.04, vol: 8000 });
  await bet("polymarket", "P3", { change: 0.01, vol: 7000 });
  await sql.query(`update bets set seen_at = now() - interval '1 hour' where id = 'P2'`);
  await sql.query(`insert into bet_snaps (venue, id, at, price, bid, ask, src) values ('polymarket', 'P2', now() - interval '5 minutes', 0.985, 0.98, 0.99, 'hot')`);
  return sql;
}

const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id);

test("Today's movers are the boards' movers, read cold (only the rows that can move) and warm (the stored list)", async () => {
  const sql = await seeded();
  // Nothing has read the board on this database yet: the cold path.
  const cold = await todayMovers(sql);
  const [k, p] = [await marketBoard(sql, { venue: "kalshi" }), await marketBoard(sql, { venue: "polymarket" })];
  assert.deepEqual(ids(k.lead.movers), ["K7", "K6", "K5", "K4", "K3", "K2"], "the board keeps the six largest moves");
  assert.deepEqual(ids(p.lead.movers), ["P1"], "the hot quote put P2 past 97¢: not a mover");
  assert.deepEqual(ids(cold.kalshi.movers), ids(k.lead.movers));
  assert.deepEqual(ids(cold.polymarket.movers), ids(p.lead.movers));
  const warm = await todayMovers(sql);
  assert.deepEqual(ids(warm.kalshi.movers), ids(k.lead.movers));
  assert.deepEqual(ids(warm.polymarket.movers), ids(p.lead.movers));
  for (const side of [cold.kalshi, cold.polymarket, warm.kalshi]) assert.ok(side.asOf && Date.now() - Date.parse(side.asOf) < 3600_000, "each side says when its board was read");
  assert.equal(cold.kalshi.asOf, k.asOf);
  const one = cold.kalshi.movers[0];
  assert.deepEqual(Object.keys(one).sort(), ["changeDay", "event", "id", "outcome", "price", "seenAt", "url", "venue"], "display fields only");
  assert.equal(one.changeDay, k.lead.movers[0].changeDay);
});

test("the movers read is one query on the board's own window and cap, and Today asks it once", async () => {
  assert.match(MOVER_SQL, /seen_at > now\(\) - interval '12 hours'/);
  assert.match(MOVER_SQL, /abs\(change_day\) >= /);
  const digest = readFileSync(new URL("../components/today-digest.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(digest, /loadMarketBoard/, "Today no longer reads two full market boards");
  assert.match(digest, /readWithin\(fetchBets\(\), "The market boards"\)/);
});

test("What holds up (Today's second slowest read) is a stored answer kept only with the scorecard in it, warmed by the collector", async () => {
  const fns = readFileSync(new URL("./holds-up.functions.ts", import.meta.url), "utf8");
  assert.match(fns, /storedAnswer\(holdsUpAnswer\)/);
  const { holdsUpAnswer } = await import("./holds-up.functions.ts");
  assert.equal(holdsUpAnswer.refreshMs, 10 * 60_000, "the scorecard's own ten minutes");
  assert.equal(holdsUpAnswer.keep({ full: false }), false, "a read without the scorecard is never kept");
  assert.ok(holdsUpAnswer.maxServeMs <= 6 * 3600_000);
  const warm = readFileSync(new URL("./page-answers.server.ts", import.meta.url), "utf8");
  assert.match(warm, /h\.holdsUpAnswer/);
});
