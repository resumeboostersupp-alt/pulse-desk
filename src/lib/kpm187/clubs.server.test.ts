// kpm187 against an in-memory Postgres with every migration: from when the hockey records read Kalshi's two-letter clubs, and that the
// step then writes their rows while every other row comes out as before. Made-up games; no request.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { KeptLines } from "../algo29/show.ts";
import { FINALS, LINES, runScoreStep, scoreStatus, setScoreSwitch } from "../algo29/live.server.ts";
import type { BoardBet } from "../bets-board.ts";
import type { Sql } from "../db.ts";
import { gamesWithBuy, questionsOf } from "../kpm157/questions.ts";
import { readKept } from "../kpm185/spreads.server.ts";
import { keptClubs, readsClubs } from "./clubs.server.ts";

aliasImports();
const MIN = 60_000, NOW = Date.parse("2027-01-05T23:30:00Z"), FIRST = Date.parse("2027-01-08T00:00:00Z"), START = NOW + 30 * MIN, iso = (t: number) => new Date(t).toISOString();
const team = (abbrev: string, place: string, common: string) => ({ abbrev, place, common, score: null });
const game = (id: string, away: object, home: object) => ({ id, day: "2027-01-05", start: iso(START), state: "FUT", scheduleState: "OK", gameType: 2, home, away, ending: null, venue: "" });
const games = [game("2026020700", team("BOS", "Boston", "Bruins"), team("FLA", "Florida", "Panthers")), game("2026020701", team("NJD", "New Jersey", "Devils"), team("SJS", "San Jose", "Sharks"))];
const bet = (id: string, event: string, outcome: string): BoardBet => ({ venue: "kalshi", id, eventId: id, event, outcome, category: "Sports", price: 0.5, bid: 0.49, ask: 0.51, bidSize: 5000, askSize: 5000, volumeDay: 1, openInterest: 1, changeDay: null, changeHour: null, closesAt: null, listedAt: null, url: "", settles: "", feeRate: null, matchKey: "", exclusive: false, seenAt: iso(NOW - 2 * MIN) });
const old = [bet("KXNHLGAME-27JAN05BOSFLA-FLA", "Boston vs Florida (BOS vs FLA (Jan 5))", "Florida"), bet("KXNHLSPREAD-27JAN05BOSFLA-BOS2", "Boston vs Florida: Spread (BOS vs FLA (Jan 5))", "Boston wins by over 1.5 goals")];
const four = [bet("KXNHLGAME-27JAN05NJSJ-SJ", "New Jersey vs San Jose (NJ vs SJ (Jan 5))", "San Jose"), bet("KXNHLSPREAD-27JAN05NJSJ-NJ2", "New Jersey vs San Jose: Spread (NJ vs SJ (Jan 5))", "New Jersey wins by over 1.5 goals"), bet("KXNHLTOTAL-27JAN05NJSJ-6", "New Jersey vs San Jose: Total Goals (NJ vs SJ (Jan 5))", "Over 5.5 goals scored")];
const planted = bet("KXNHLGAME-27JAN05NJSJ-NJ", "New Jersey vs Anaheim (NJ vs ANA (Jan 5))", "New Jersey");
const noNet = async () => { throw new Error("no request here"); };
const judged = (sql: Sql, early: boolean) => sql.query(`insert into score_chances (venue, id, at, version, league, game, starts_at, early, phase, kind, side, line, played, home, away, p) values ('kalshi', $1, now(), 'score-v1', 'NHL', 'NHL|2027-01-01|BOS|NYR', now(), $2, 'before', 'winner', 'home', 0, 0, 0, 0, 0.5)`, [`held-${early}`, early]);
async function run(rows: BoardBet[], now = NOW, before?: (sql: Sql) => Promise<unknown>) {
  const sql = await migratedDb();
  for (const [k, v] of [["feed:sports-nhl", { data: { games } }], [FINALS, { next: null, games: [] }]] as const) await sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now())", [k, JSON.stringify(v)]);
  await setScoreSwitch(sql, "record", true);
  await before?.(sql);
  const said = await runScoreStep(sql, rows, now, noNet), [kept] = (await sql.query("select value from kv where key = $1", [LINES])) as Array<{ value: KeptLines }>;
  return { sql, said, kept: kept.value, rows: (await sql.query("select * from score_chances where id not like 'held%' order by venue, id")) as Array<Record<string, any>> };
}

test("the step writes the bets on these clubs with the right side; every other row is the same to the last character", async () => {
  const before = await run(old), after = await run([...old, ...four, planted]), isNew = (r: Record<string, any>) => r.id.includes("NJSJ");
  assert.equal(before.rows.length, 2);
  assert.equal(JSON.stringify(after.rows.filter((r) => !isNew(r))), JSON.stringify(before.rows));
  assert.deepEqual(after.rows.filter(isNew).map((r) => [r.id.slice(5, 9), r.kind, r.side, r.line, r.game]), [["GAME", "winner", "home", 0, "NHL|2027-01-05|NJD|SJS"], ["SPRE", "spread", "away", 1.5, "NHL|2027-01-05|NJD|SJS"], ["TOTA", "total", "over", 5.5, "NHL|2027-01-05|NJD|SJS"]]);
  assert.match(after.said.note, /; 3 of 4 Kalshi bets on Los Angeles, New Jersey, San Jose and Tampa Bay read$/);
  const s = (await scoreStatus(after.sql)) as any;
  assert.deepEqual([s.kalshiFourClubs.from.nhl.takes, s.kalshiFourClubs.lastRun.leftOut, s.kalshiFourClubs.rows.map((r: any) => [r.phase, r.bets, r.games])], [true, { "its names do not fit its letters": 1 }, [["before", 3, 1]]]);
  assert.doesNotMatch(JSON.stringify(s.kalshiFourClubs), /"p"|final|"edge"/);
  // The cards' questions on them, only when that record reads them too.
  const row = four[1], ids = (clubs: boolean) => questionsOf([...old, ...four], after.kept, undefined, clubs).list.map((x) => x.id);
  assert.deepEqual([after.kept.clubs, ids(false).includes(row.id), ids(true).includes(row.id)], [true, false, true]);
  assert.match(questionsOf([row], after.kept, undefined, true).list[0].what.yes, /^Will the Devils beat the Sharks by 2 goals or more\?$/);
  const key = new Set([`kalshi|${row.id}`]);
  assert.deepEqual([[...gamesWithBuy([row], key, after.kept)], [...gamesWithBuy([row], key, after.kept, true)]], [[], ["NHL|2027-01-05|NJD|SJS"]]);
});

test("a record that holds a judged row, or first runs on its first judged day, never reads them; the moment is written once", async () => {
  const held = await run([...old, ...four], NOW, (sql) => judged(sql, false)), late = await migratedDb();
  assert.equal(held.rows.length, 2);
  assert.deepEqual([(await keptClubs(held.sql)).nhl!.why, held.kept.clubs, (await keptClubs(held.sql)).lastGames], ["it held a row that will be judged", undefined, undefined]);
  assert.deepEqual([await readsClubs(late, "nhl", FIRST, true), await readsClubs(late, "nhlCards", FIRST, true)], [false, true]);
  const sql = await migratedDb();
  await judged(sql, true);
  assert.deepEqual([await readsClubs(sql, "nhl", NOW, false), await keptClubs(sql)], [true, {}], "a dry run keeps nothing");
  assert.equal(await readsClubs(sql, "nhl", NOW, true), true);
  await judged(sql, false);
  assert.deepEqual([await readsClubs(sql, "nhl", FIRST + MIN, true), (await keptClubs(sql)).nhl!.at, await readKept(sql)], [true, iso(NOW), {}], "it stands, and kpm185's own moments are not touched");
});

test("where the moment cannot be read, these bets are left out of that run", async () => {
  const sql = await migratedDb();
  await sql.query("drop table kv cascade");
  assert.equal(await readsClubs(sql, "nhl", NOW, true), false);
});
