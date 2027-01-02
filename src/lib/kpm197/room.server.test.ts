// kpm197 (register 2027-01-02-kpm197-grading-room-for-game-bets) against an in-memory Postgres and a made-up Kalshi: the full queue of
// 2 January asks for no price of a coming game; with the switch on the same number of requests holds them, and every bet that waited is
// asked about in the next call. No real request is made.
//   node --experimental-strip-types --test src/lib/kpm197/room.server.test.ts
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { gradeBets } = await import("../bets.server.ts"), games = await import("../kpm186/places.server.ts"), places = await import("../kpm188/places.server.ts"), guard = await import("../bets-guard.ts");
const MIN = 60_000, HOUR = 60 * MIN, iso = (t: number) => new Date(t).toISOString();
const GAMES = Array.from({ length: 20 }, (_, i) => `KXNHLSPREAD-MADEUP-${i}`);

/** `due` closed bets Kalshi called pending 90 minutes ago (so none is late), and twenty names of games three hours ahead. */
async function run(opts: { room: boolean; due: number; calls: number; beforeCards?: boolean; refuse?: boolean }) {
  guard.forgetTurns(); guard.forgetRefusals();
  const sql = await migratedDb(), now = Date.now(), sent: string[][] = [], real = globalThis.fetch;
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) select 'kalshi', 'DUE-' || i, current_date - 2, 0.5, 0.49, 0.51, $2::timestamptz from generate_series(1, $1::int) i`, [opts.due, iso(now - 30 * HOUR)]);
  await sql.query(`insert into bet_grade_checks (venue, id, asked_at, verdict, asks) select 'kalshi', 'DUE-' || i, now() - interval '90 minutes' + i * interval '1 second', 'pending', 3 from generate_series(1, $1::int) i`, [opts.due]);
  await games.setGamePlaces(sql, true);
  await places.setGradingPlaces(sql, true);
  if (opts.room) await places.setGradingRoom(sql, true);
  await sql.query(`insert into kv (key, value, at) values ('kpm186-names-hockey', $1::jsonb, now())`, [JSON.stringify({ v: 1, at: iso(now), names: GAMES.map((id) => ["kalshi", id, now + 3 * HOUR, 0, 0.01]) })]);
  globalThis.fetch = (async (input: unknown) => {
    const names = new URL(String(input)).searchParams.get("tickers")?.split(",") ?? [];
    sent.push(names);
    if (opts.refuse) return Response.json({}, { status: 429 });
    return Response.json({ markets: names.map((ticker) => (ticker.startsWith("KXNHL") ? { ticker, status: "active", yes_bid_dollars: "0.3900", yes_ask_dollars: "0.4000", yes_bid_size_fp: "300", yes_ask_size_fp: "400" } : { ticker, status: "closed", result: "" })) });
  }) as typeof fetch;
  try {
    const notes: string[] = [];
    for (let i = 0; i < opts.calls; i++) notes.push(await gradeBets(sql, Date.now() + 60_000, { beforeCards: opts.beforeCards ?? true }));
    return { sql, sent, notes, status: await places.gradingPlacesStatus(sql), asked: (await sql.query(`select id from bet_grade_checks where asked_at > now() - interval '30 minutes'`)) as unknown as Array<{ id: string }> };
  } finally {
    globalThis.fetch = real;
    guard.forgetTurns(); guard.forgetRefusals();
  }
}
const withGames = (sent: string[][]) => sent.filter((x) => x.some((id) => id.startsWith("KXNHL"))).length;

test("2 January: three full calls ask for no game; with the switch on the same requests do, once, and whoever waited is asked next", async () => {
  const off = await run({ room: false, due: 940, calls: 3 }), on = await run({ room: true, due: 940, calls: 3 });
  assert.equal(withGames(off.sent), 0);
  assert.equal(off.status.lastRequest, null);
  assert.deepEqual([off.status.room.on, off.status.room.lastCall!.kalshiBetsDue, off.status.room.lastCall!.emptyPlaces], [false, 300, 0], "the status says that no place was empty");
  assert.equal(on.sent.length, off.sent.length, "not one request more");
  assert.ok(on.sent.every((x) => x.length <= 100 && new Set(x).size === x.length));
  assert.equal(withGames(on.sent), 1, "once a half hour");
  assert.deepEqual(on.sent[2].slice(-20).sort(), [...GAMES].sort(), "behind the bets of the first call's last request");
  assert.deepEqual([on.status.lastRequest!.asked, on.status.held.onBothSides, on.status.held.underTenMinutes], [20, 20, 20]);
  // The first call asked 280, the twenty that waited stood first in the second, and 880 were asked about in all.
  const first = new Set(on.sent.slice(0, 3).flat()), waited = off.sent.slice(0, 3).flat().filter((id) => !first.has(id));
  assert.equal(waited.length, 20);
  assert.ok(waited.every((id) => on.sent[3].includes(id)));
  assert.deepEqual([off.asked.length, on.asked.length], [900, 880]);
  assert.ok(!on.asked.some((x) => x.id.startsWith("KXNHL")));
  assert.deepEqual([on.notes[0], on.notes[1]], ["bets graded 0 of 280 closed", "bets graded 0 of 300 closed"]);
  assert.deepEqual(Object.values(on.status.room.days), [{ calls: 3, withRoom: 1, withNames: 1, asked: 20, waited: 20 }]);
});

test("not in a call after the cards, and nothing is asked again after a refusal", async () => {
  const later = await run({ room: true, due: 400, calls: 1, beforeCards: false });
  assert.deepEqual([withGames(later.sent), later.sent.flat().length], [0, 300]);
  const refused = await run({ room: true, due: 400, calls: 1, refuse: true });
  assert.equal(refused.sent.length, 1);
  assert.equal(refused.status.lastRequest, null);
});
