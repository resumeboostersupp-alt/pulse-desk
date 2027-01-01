// kpm189 (register 2027-01-01-kpm189-cents-missing) against an in-memory Postgres: what the card steps add, what the running records
// say, and that no final score, no switch and no card is touched. No real request is made.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { cardOf, type CardIn } from "../kpm157/card.ts";

aliasImports();
const { centsKey, centsStatus, countCents } = await import("./cents.server.ts");
const MIN = 60_000, NOW = Date.parse("2027-01-10T18:05:00Z"), iso = (min: number) => new Date(NOW + min * MIN).toISOString();

const game = "NHL|2027-01-09|BOS|FLA";
async function ready(): Promise<Sql> {
  const sql = await migratedDb();
  const score = (id: string, at: number, phase: string, kind: string, side: string, p: number, bid: number, ask: number, priceAt: number, home: number) => sql.query(
    `insert into score_chances (venue, id, at, version, league, game, starts_at, early, phase, kind, side, line, played, home, away, score_at, price_at, p, bid, ask) values ('kalshi',$1,$2,'score-v1','NHL',$3,$4,false,$5,$6,$7,1.5,0,$8,0,$9,$10,$11,$12,$13)`,
    [id, iso(at), game, iso(-120), phase, kind, side, home, phase === "before" ? null : iso(at), iso(priceAt), p, bid, ask]);
  // Before the start: two looks at one bet (the last counts), one on the away side, one of a kind that has no card.
  await score("S-FLA", -150, "before", "spread", "home", 0.9, 0.1, 0.12, -160, 0);
  await score("S-FLA", -125, "before", "spread", "home", 0.44, 0.39, 0.41, -130, 0);
  await score("S-BOS", -125, "before", "spread", "away", 0.2, 0.23, 0.25, -130, 0);
  await score("W-FLA", -125, "before", "winner", "home", 0.6, 0.5, 0.52, -130, 0);
  // During it: a goal at minute 40. The first price was read before it, the second after.
  for (const [at, home] of [[-100, 0], [-70, 1]] as const) await sql.query(`insert into game_states (game, source, read_at, phase, period, left_s, home, away) values ($1,'nhl',$2,'live',1,600,$3,0)`, [game, iso(at), home]);
  await score("W-FLA", -70, "during", "winner", "home", 0.75, 0.5, 0.52, -85, 1);
  await score("W-FLA", -60, "during", "winner", "home", 0.75, 0.72, 0.74, -62, 1);
  await sql.query(`insert into kv (key, value, at) values ('algo29-nhl-finals', $1::jsonb, now())`, [JSON.stringify({ next: null, games: [["1", "2027-01-08", "x", "FLA", "NYR", 9, 8], ["2", "2027-01-05", "x", "BOS", "NYR", 7, 6]] })]);
  await sql.query(`insert into coin_chances (venue, id, at, version, coin, source, settles_at, closes_at, early, price, price_at, p, low, high, bid, ask, quote_at, fee_rate) values ('kalshi','C',$1,'v','BTC','cf',$2,$2,false,50000,$1,0.03,0,0.06,0.05,0.07,$1,0.07)`, [iso(-5), iso(800)]);
  await sql.query(`insert into own_game_chances (version, venue, id, at, day, league, game, game_day, starts_at, kind, side, line, p, p_plain, bid, ask, price_at) values ('nba-v1','kalshi','N',$1,'2027-01-10','NBA','NBA|1','2027-01-10',$2,'total','over',224.5,0.5,0.5,0.55,0.57,$1), ('nfl-v2','kalshi','F',$1,'2027-01-10','NFL','NFL|1','2027-01-10',$2,'total','over',44.5,0.5,0.5,0.55,0.57,$1)`, [iso(-5), iso(100)]);
  await sql.query(`insert into weather_chances (version, station, day, city, at, forecast_at, misses_at, inputs, middle, width, plain_middle, plain_width, ranges) values ('wx','KNYC','2027-01-11','nyc',$1,$1,$1,'{}',40,3,40,3,$2::jsonb)`, [iso(-5), JSON.stringify([{ id: "X1", lo: 39, hi: 40, p: 0.3, q: 0.3, bid: 0.1, ask: 0.12, at: iso(-10) }, { id: "X2", lo: 41, hi: 42, p: 0.2, q: 0.2, bid: null, ask: 0.12, at: iso(-10) }])]);
  return sql;
}

test("the running records: each kind with the card's own range, hockey by rest and by goal, other leagues left out", async () => {
  const sql = await ready(), s = await centsStatus(sql, NOW), g = s.runningRecords.groups;
  assert.equal("notRead" in s, false, JSON.stringify(s));
  assert.deepEqual(Object.keys(g), ["coin-day|kalshi|fresh", "nba-total|kalshi|fresh", "nhl-spread-before|kalshi|fresh", "nhl-winner-live|kalshi|fresh", "wx-high|kalshi|fresh"]);
  const h = g["nhl-spread-before|kalshi|fresh"];
  assert.deepEqual([h.bets, h.events, h.parts.safetyRange, h.parts.lessOurLead, h.parts.halfTheGap, h.apartEitherWay, h.ourChanceOfYesLessThePrice], [2, 1, 8, 4, 1, 4, 0]);
  // Yes for the home team is 4 cents over the price, yes for the away team 4 under: both lean 4 cents to the home team, which played the day before.
  assert.deepEqual(s.runningRecords.causes["nhl-spread-before|kalshi|fresh: only the home team played the day before"], { bets: 2, events: 1, insideTheLimit: 0, missing: 8.5, towardHome: 4, apart: 4 });
  // The look that seems cheap is the one whose price was read before the goal.
  const live = (w: string) => { const c = s.runningRecords.causes[`nhl-winner-live|kalshi|fresh: ${w}`]; return [c.towardHome, c.insideTheLimit]; };
  assert.deepEqual([live("a goal since the price was read, or not known"), live("no goal since the price was read")], [[24, 1], [2, 0]]);
  // Our coin chance of 3 in 100 cannot go under nought: the range on that side is 8 points up, 3 down.
  assert.deepEqual([g["coin-day|kalshi|fresh"].bets, g["wx-high|kalshi|fresh"].leftOut.oneSided, g["wx-high|kalshi|fresh"].parts.safetyRange], [1, 1, 7]);
});

test("final scores are not read: with any other ones the answer is the same, and asking writes nothing", async () => {
  const sql = await ready(), rows = async () => JSON.stringify([await sql.query("select key, value from kv order by 1"), await sql.query("select * from score_chances order by 1, 2, 3")]), had = await rows(), one = JSON.stringify(await centsStatus(sql, NOW));
  assert.equal(await rows(), had);
  await sql.query("update score_chances set final_home = 7, final_away = 1");
  await sql.query("update own_game_chances set final_home = 99, final_away = 120");
  await sql.query("update kv set value = replace(replace(value::text, '9, 8', '1, 2'), '7, 6', '3, 4')::jsonb where key = 'algo29-nhl-finals'");
  assert.equal(JSON.stringify(await centsStatus(sql, NOW)), one);
});

test("a card step adds its look; nothing is written for an empty one, and a broken store stops nobody", async () => {
  const sql = await migratedDb(), x = { kind: "nhl-spread-before", venue: "kalshi", id: "A", eventKey: game, eventDay: "2027-01-10", event: "", what: { yes: "", no: "" }, pick: { yes: "", no: "" }, chance: 0.5, low: 0.42, high: 0.58, chanceAt: iso(-1), bid: 0.39, ask: 0.41, bidSize: null, askSize: null, feeRate: 0.07, priceAt: iso(-3), startsAt: iso(180), endsAt: iso(390) } satisfies CardIn;
  await countCents(sql, "hockey", [], cardOf, NOW);
  assert.equal(((await sql.query("select 1 from kv where key = $1", [centsKey("hockey")])) as unknown[]).length, 0);
  await countCents(sql, "hockey", [x], cardOf, NOW);
  await countCents(sql, "hockey", [x], cardOf, NOW + 30 * MIN);
  const s = await centsStatus(sql, NOW), day = (s.looksOfTheCardSteps.hockey as Record<string, Record<string, { bets: number; events: number; looks: number; missingCents: number }>>)["2027-01-10"]["nhl-spread-before|kalshi|fresh"];
  assert.deepEqual([day.bets, day.events, day.looks, day.missingCents], [2, 1, 2, 2.7]);
  assert.deepEqual([s.looksOfTheCardSteps.coins, s.runningRecords], [null, { groups: {}, causes: {} }]);
  await countCents({ query: async () => { throw new Error("no store"); } } as unknown as Sql, "coins", [x], cardOf, NOW);
});
