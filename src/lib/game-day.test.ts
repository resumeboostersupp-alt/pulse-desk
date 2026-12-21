// node --experimental-strip-types --test src/lib/game-day.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { tickerDay, gameDayOf, gameState, nyToday, playedSql, dayWords } from "./game-day.ts";
import { gameWhenText } from "./plain/say-b.ts";

// The Events board read at 2026-12-14T01:38Z (8:38 PM on 13 December in New York).
const NOW = Date.parse("2026-12-14T01:38:51Z");

test("a Kalshi game's day comes from its ticker; a deadline in a ticker is not a game day", () => {
  assert.equal(tickerDay("KXNFLGAME-26DEC13BUFGB"), "2026-12-13");
  assert.equal(tickerDay("KXNFLGAME-26DEC13BUFGB-BUF"), "2026-12-13");
  assert.equal(tickerDay("KXNBAGAME-26FEB30LACSAS"), null, "no 30 February");
  assert.equal(tickerDay("0x12ab"), null);
  assert.equal(gameDayOf("kalshi", "KXNFLGAME-26DEC13BUFGB", "2026-12-16T01:20:00.000Z"), "2026-12-13");
  assert.equal(gameDayOf("kalshi", "KXTRUMPADMINLEAVE-28JAN01", "2028-01-01T04:59:00.000Z"), null, "closes on its own day: a deadline");
  assert.equal(gameDayOf("polymarket", "KXNFLGAME-26DEC13BUFGB", "2026-12-16T01:20:00.000Z"), null);
});

test("game today, played, ahead: by New York's date", () => {
  assert.equal(nyToday(NOW), "2026-12-13");
  assert.equal(gameState("2026-12-13", NOW), "today");
  assert.equal(gameState("2026-12-12", NOW), "played");
  assert.equal(gameState("2026-12-14", NOW), "ahead");
  assert.equal(dayWords("2026-12-13"), "Dec 13");
});

test("the list line names the game day, not a close two days after it (debug2 B3)", () => {
  const close = "2026-12-16T01:20:00.000Z";
  assert.equal(gameWhenText("kalshi", "e:KXNFLGAME-26DEC13BUFGB", close, NOW), "Game today (Dec 13); settles after the result");
  assert.equal(gameWhenText("kalshi", "e:KXNBAGAME-26DEC12LACSAS", "2026-12-15T00:00:00.000Z", NOW), "Played Dec 12; waiting for the official result");
  assert.equal(gameWhenText("kalshi", "e:KXNBAGAME-26DEC15LACSAS", "2026-12-18T00:00:00.000Z", NOW), "Game on Dec 15; settles after the result");
  assert.equal(gameWhenText("kalshi", "e:KXTRUMPADMINLEAVE-28JAN01", "2028-01-01T04:59:00.000Z", NOW), null);
});

test("the server's test reads the same ticker day", () => {
  const s = playedSql("venue", "key", "closes_at");
  assert.match(s, /JAN\|FEB\|MAR\|APR\|MAY\|JUN\|JUL\|AUG\|SEP\|OCT\|NOV\|DEC/);
  assert.match(s, /'YYYYMONDD'/);
  assert.match(s, /America\/New_York/);
  assert.match(s, /interval '2 days'/);
});

test("ops1: the played test runs in Postgres (PGlite) on real Kalshi keys, as the questions list runs it", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table q (venue text, key text, closes_at timestamptz)`);
  await pg.query(`insert into q values ('kalshi', 'e:KXNBAGAME-26NOV12LACSAS', '2026-11-15T00:00:00Z'), ('kalshi', 'e:KXNFLGAME-35DEC13BUFGB', '2035-12-14T00:00:00Z'), ('kalshi', 'e:KXFED-26DEC', '2026-12-20T00:00:00Z'), ('polymarket', 'p:nov-26', null)`);
  const rows = (await pg.query<{ key: string; played: boolean }>(`select key, ${playedSql("venue", "key", "closes_at")} as played from q order by key`)).rows;
  assert.deepEqual(rows.map((r) => [r.key, r.played]), [
    ["e:KXFED-26DEC", false],
    ["e:KXNBAGAME-26NOV12LACSAS", true],
    ["e:KXNFLGAME-35DEC13BUFGB", false],
    ["p:nov-26", false],
  ]);
  await pg.close();
});

// green1 (2026-12-19): run against Postgres, not only read as text. A capturing month group made substring() return
// the month and to_date fail ('invalid value "EC" for "YY"') on every list read.
test("playedSql runs in Postgres: a played game, a game ahead, a deadline, a non-day and a Polymarket id", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const rows = [
    ["kalshi", "KXNFLGAME-26DEC13BUFGB", "2026-12-16T01:20:00Z"],
    ["kalshi", "KXNFLGAME-99DEC13BUFGB", "2100-01-01T00:00:00Z"],
    ["kalshi", "KXTRUMPADMINLEAVE-28JAN01", "2028-01-01T04:59:00Z"],
    ["kalshi", "KXNBAGAME-26FEB30LACSAS", "2026-03-05T00:00:00Z"],
    ["polymarket", "0x12ab-26DEC13", "2026-12-20T00:00:00Z"],
    // tabs28: a look-alike before the real token ("12ABC34" names no month) does not hide it.
    ["kalshi", "KXFOO-12ABC34-26DEC13BUFGB", "2026-12-16T01:20:00Z"],
    ["kalshi", "KXFOO-12ABC34", "2026-12-16T01:20:00Z"],
  ];
  const values = rows.map((r) => `('${r[0]}', '${r[1]}', '${r[2]}'::timestamptz)`).join(", ");
  const res = await pg.query<{ key: string; played: boolean }>(`select key, ${playedSql("venue", "key", "closes_at")} as played from (values ${values}) as t(venue, key, closes_at)`);
  assert.deepEqual(res.rows.map((r) => r.played), [true, false, false, false, false, true, false]);
});
