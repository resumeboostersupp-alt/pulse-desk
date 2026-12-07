// The Other sports loaders against an in-memory Postgres (PGLite) with every migration applied: the NHL week read
// once and kept, a refusal pausing the host for a day, stored exchange prices matched, and the favourites record
// written before the start and graded after. A fake fetch; no network.
//   node --experimental-strip-types --test src/lib/sports-slate.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();
const { loadSportsSlate, collectSportsSlate, FAV_KEY, NHL_FEED_KEY } = await import("./sports-slate.server.ts");

const SCHEDULE = JSON.parse(readFileSync(new URL("./__fixtures__/nhl-schedule-2026-12-06.json", import.meta.url), "utf8"));
const NOW = Date.parse("2026-12-08T18:00:00Z");

function fakeFetch(answer: () => { status: number; body: unknown }, seen: string[]) {
  return (async (input: string | URL | Request) => {
    seen.push(String(input instanceof Request ? input.url : input));
    const a = answer();
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
}

async function seeded() {
  const sql = await migratedDb();
  const bet = (venue: string, id: string, eventId: string, event: string, outcome: string, other: string, price: number, closes: string | null) =>
    sql.query(`insert into bets (venue, id, event_id, event, outcome, other, category, price, closes_at, url, seen_at) values ($1, $2, $3, $4, $5, $6, 'Sports', $7, $8, 'https://x', $9)`, [venue, id, eventId, event, outcome, other, price, closes, "2026-12-08T17:30:00Z"]);
  await bet("kalshi", "KXNHLGAME-26DEC08BOSFLA-FLA", "KXNHLGAME-26DEC08BOSFLA", "Boston at Florida (BOS at FLA (Dec 8))", "Florida", "", 0.58, "2026-12-22T00:00:00Z");
  await bet("kalshi", "KXNHLGAME-26DEC08BOSFLA-BOS", "KXNHLGAME-26DEC08BOSFLA", "Boston at Florida (BOS at FLA (Dec 8))", "Boston", "", 0.43, "2026-12-22T00:00:00Z");
  await bet("polymarket", "p1", "e1", "Bruins vs. Panthers", "Bruins", "Panthers", 0.41, "2026-12-09T00:00:00Z");
  await bet("kalshi", "KXNBAGAME-26DEC08LALBOS-BOS", "KXNBAGAME-26DEC08LALBOS", "Los Angeles L at Boston", "Boston", "", 0.7, "2026-12-22T00:00:00Z");
  await bet("kalshi", "KXNBAGAME-26DEC08LALBOS-LAL", "KXNBAGAME-26DEC08LALBOS", "Los Angeles L at Boston", "Los Angeles L", "", 0.31, "2026-12-22T00:00:00Z");
  return sql;
}

test("one NHL read is kept; prices are matched; the record is written before the start and graded after", async () => {
  const sql = await seeded();
  const seen: string[] = [];
  let body: unknown = SCHEDULE;
  const fetch = fakeFetch(() => ({ status: 200, body }), seen);
  const v = await loadSportsSlate(NOW, { sql, fetch });
  assert.equal(seen.length, 1);
  assert.equal(seen[0], "https://api-web.nhle.com/v1/schedule/2026-12-07");
  assert.equal(v.nhl.data!.games.length, 7);
  assert.equal(v.nhlPrices["2026020488"].kalshi!.home, 0.58);
  assert.ok(Math.abs(v.nhlPrices["2026020488"].polymarket!.home - 0.59) < 1e-9);
  assert.deepEqual(v.slate.map((g) => `${g.venue} ${g.league}`).sort(), ["kalshi NBA", "kalshi NHL", "polymarket "]);
  assert.equal(v.record!.written, 1);
  assert.equal(v.record!.graded, 0);

  // Within 30 minutes the kept copy is used: no second request.
  await loadSportsSlate(NOW + 10 * 60_000, { sql, fetch });
  assert.equal(seen.length, 1);

  // After the game: the schedule shows Florida won 4-2; the row is graded.
  body = JSON.parse(JSON.stringify(SCHEDULE));
  const g = (body as any).gameWeek[2].games.find((x: any) => x.id === 2026020488) ?? (body as any).gameWeek[2].games[2];
  g.gameState = "OFF";
  g.homeTeam.score = 4;
  g.awayTeam.score = 2;
  const after = await loadSportsSlate(Date.parse("2026-12-09T04:00:00Z"), { sql, fetch });
  assert.equal(seen.length, 2);
  assert.equal(after.record!.graded, 1);
  assert.equal(after.record!.kalshi.favouriteWon, 1);
  assert.equal(after.record!.polymarket.favouriteWon, 1);
  const [kept] = await sql<{ value: any }>`select value from kv where key = ${FAV_KEY}`;
  const store = typeof kept.value === "string" ? JSON.parse(kept.value) : kept.value;
  assert.deepEqual(store.finals["2026020488"], { home: 4, away: 2 });
  assert.equal(store.rows["2026020488"].kalshi, 0.58, "the row locked at the start keeps the price written before it");
});

test("a refusal pauses the NHL host for a day and the step's note says so; the slate still shows stored prices", async () => {
  const sql = await seeded();
  const seen: string[] = [];
  const fetch = fakeFetch(() => ({ status: 429, body: {} }), seen);
  const v = await loadSportsSlate(NOW, { sql, fetch });
  assert.equal(seen.length, 1);
  assert.match(v.nhl.note ?? "", /turned a request down/);
  assert.equal(v.nhl.data, null);
  assert.equal(v.slate.length, 3);
  await loadSportsSlate(NOW + 3 * 3600_000, { sql, fetch });
  assert.equal(seen.length, 1, "not asked again within the day");
  const [row] = await sql<{ value: any }>`select value from kv where key = ${NHL_FEED_KEY}`;
  assert.ok(row);
  // The collector's step never throws and its note carries no failure word for a pause.
  (globalThis as any).__testSql__ = sql;
  const note = await collectSportsSlate(sql, NOW + 4 * 3600_000);
  assert.match(note, /^sports slate: /);
  assert.match(note, /paused/);
});
