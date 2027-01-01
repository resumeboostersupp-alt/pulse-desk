// card12 against an in-memory Postgres with every migration: the counts of made-up rows, no write, no result read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spied } from "../algo11/made-up.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { K_RULE, NOW, P_RULE, slate } from "./made-up.ts";

aliasImports();
const { twinsStatus } = await import("./twins.server.ts");
const iso = (t: number) => new Date(t).toISOString();

test("an empty store gives noughts", async () => {
  const got = await twinsStatus(await migratedDb(), NOW);
  assert.deepEqual([got.rowsLookedAt, got.onBoth.pairs, got.cards.written, got.sentences.length], [0, 0, 0, 0]);
});

test("pairs, the rules that decide them, and the cards that had a twin", async () => {
  const sql = await migratedDb();
  for (const r of slate()) {
    await sql.query("insert into bets (venue, id, event_id, event, outcome, category, url, bid, ask, closes_at, seen_at) values ($1, $2, $2, $3, $4, 'Sports', '', $5, $6, $7, $8)", [r.q.venue, r.q.id, r.q.event, r.q.outcome, r.bid, r.ask, r.q.closes, r.seenAt]);
    // The spread has one wording on both exchanges, which no real pair we hold has; the rest as the two exchanges write them.
    const rule = /SPREAD|^p2$/.test(r.q.id) ? P_RULE : r.q.venue === "kalshi" ? K_RULE : P_RULE;
    await sql.query("insert into bet_rules (venue, id, rule, at) values ($1, $2, $3, $4)", [r.q.venue, r.q.id, rule, iso(NOW)]);
  }
  const card = (id: string, at: number) => sql.query("insert into bet_shown (what, venue, id, side, kind, rule, day, first_at, last_at, unit, price, fee) values ('card', 'kalshi', $1, 'yes', 'nba-spread', 'r', $2::date, $2, $2, $1, 0.5, 0.02)", [id, iso(at)]);
  await card("KXNBASPREAD-27FEB10PHIPHX-PHX4", NOW - 3600_000);
  await card("KXNBAGAME-27FEB10PHIPHX-PHX", NOW - 3600_000);
  await card("KXNBAGAME-27JAN10PHIPHX-PHX", NOW - 9 * 86400_000);
  const { spy, asked } = spied(sql), got = await twinsStatus(spy, NOW);
  assert.deepEqual([got.onBoth.games, got.onBoth.pairs, got.onBoth.oneBet, got.severalOnOneSide, got.cutShort], [2, 4, 1, 0, false]);
  assert.deepEqual(got.whyNotOneBet, { "moved: waits two weeks on Kalshi, waits on Polymarket": 3, "called off: fair price on Kalshi, 50-50 on Polymarket": 3 });
  assert.deepEqual(got.cards, { days: 7, written: 2, byKind: { "nba-spread": 2 }, stillOpen: 2, listedOnBoth: 2, oneBetOnBoth: 1 });
  assert.ok(got.sentences.some((s) => s.off === "fair price" && s.listings === 3));
  assert.ok(asked.length > 0);
  for (const q of asked) assert.doesNotMatch(String(q), /bet_results|\binsert\b|\bupdate\b|\bdelete\b/i);
});
