// kpm193: made-up chances of every kind go into the site's own tables; the first price after each is kept once, with no ending in it;
// the judge counts until its day, waits for older tests, and then finds a known w.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readOnce } from "../algo11/once.server.ts";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { PARTS, SHARE_ID } from "./ids.ts";
import { dice, madeUp } from "./made-up.ts";

aliasImports();
const { keepShare, setShare, shareStatus } = await import("./record.server.ts");
const { shareJudges, stillHeld } = await import("./judge.server.ts");
const iso = (t: number) => new Date(t).toISOString(), T = Date.parse("2027-02-05T02:00:00Z"), MIN = 60_000, DAY = 86_400_000;
const db = async () => (await migratedDb()) as unknown as Sql;
const snap = (sql: Sql, id: string, at: number, bid: number, ask: number, venue = "kalshi") => sql.query(`insert into bet_snaps (venue, id, at, price, bid, ask) values ($1, $2, $3::timestamptz, $4, $4, $5)`, [venue, id, iso(at), bid, ask]);
const est = (sql: Sql, kind: string, subject: string, at: number, detail: object, due = T + 2 * DAY) => sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, detail) values ($1, $2, $3::text, $3::text::timestamptz, $4::timestamptz, $5::jsonb)`, [kind, subject, iso(at), iso(due), JSON.stringify(detail)]);
const ROWS = `select kind, id, unit, day::text as day, p::float8 as p, bid::float8 as bid, late_bid::float8 as late, asks is not null as asks, final_home as home from share_rows order by kind, id`;

test("every kind, picked or not: the first price after the chance, once; off until switched on", async () => {
  const sql = await db(), at = T - 90 * MIN, quote = { bid: 0.4, ask: 0.42, priceAt: iso(at - 5 * MIN) };
  await est(sql, "crowd", "KXHIGHNY-27FEB05-B40.5", at, { group: "Weather", ours: 0.3, ...quote });
  await est(sql, "wx-more", "KXHIGHTSEA-27FEB05-T50", at, { ours: 0.6, ...quote });
  await est(sql, "wx-morning", "KXHIGHNY-27FEB05-B40.5", at, { oursMorning: 0.35, ...quote });
  await est(sql, "crowd", "KXNFLRECYDS-27FEB04X-P-50", at, { group: "Props", title: "A at B", ours: 0.55, kickoffAt: iso(at + 20 * MIN), ...quote });
  await est(sql, "crowd", "KXNFLRECYDS-27FEB07X-P-50", at, { group: "Props", title: "C at D", ours: 0.55, kickoffAt: "2027-02-08T00:30:00Z", ...quote });
  await est(sql, "crowd", "KXFED-27MAR-T4", at, { group: "Economy", ours: 0.5, ...quote });
  await est(sql, "crowd", "KXHIGHNY-27FEB05-B42.5", T - 30 * MIN, { group: "Weather", ours: 0.3, ...quote });
  await sql.query(`insert into weather_chances (version, station, day, city, at, forecast_at, misses_at, inputs, middle, width, plain_middle, plain_width, ranges) values ('wx-card-v1-twc', 'KNYC', '2027-02-05', 'NY', $1, $1, $1, '{}', 1, 1, 1, 1, $2::jsonb)`, [iso(at), JSON.stringify([{ id: "KXHIGHNY-27FEB05-B40.5", p: 0.31, q: 0.3, bid: 0.4, ask: 0.42, at: iso(at) }, { id: "KXHIGHNY-27FEB05-B44.5", p: 0.1, q: 0.1, bid: null, ask: 0.1, at: null }])]);
  await sql.query(`insert into coin_chances (venue, id, at, version, coin, source, settles_at, closes_at, early, price, price_at, p, low, high, bid, ask, quote_at) values ('polymarket', '77', $1::timestamptz, 'coins-own-v1', 'BTC', 'binance', '2027-02-05T17:00Z', '2027-02-05T17:00Z', false, 1, $1::timestamptz, 0.5, 0.4, 0.6, 0.44, 0.45, $1::timestamptz)`, [iso(at)]);
  await sql.query(`insert into score_chances (venue, id, at, version, league, game, starts_at, early, phase, kind, side, line, played, home, away, p, p_plain, bid, ask, price_at) select 'kalshi', 'NHL-' || ph, $1::timestamptz, 'score-v1', 'NHL', 'NHL|2027-02-04|BOS|FLA', $2::timestamptz, false, ph, 'winner', 'home', 0, 0, 0, 0, 0.5, 0.5, 0.44, 0.45, $1::timestamptz from unnest(array['before', 'during']) ph`, [iso(at), iso(at + 30 * MIN)]);
  await sql.query(`insert into own_game_chances (version, venue, id, at, day, league, game, game_day, starts_at, kind, side, line, p, p_plain, bid, ask, price_at) values ('nba-v1', 'kalshi', 'NBA-1', $1::timestamptz, '2027-02-04', 'NBA', 'NBA|2027-02-04|BOS|MIA', '2027-02-04', $2::timestamptz, 'total', 'over', 210.5, 0.5, 0.5, 0.44, 0.45, $1::timestamptz)`, [iso(at), iso(at + 2 * 60 * MIN)]);
  for (const id of ["KXHIGHNY-27FEB05-B40.5", "KXHIGHTSEA-27FEB05-T50", "KXNFLRECYDS-27FEB04X-P-50", "KXNFLRECYDS-27FEB07X-P-50", "KXFED-27MAR-T4", "KXHIGHNY-27FEB05-B42.5", "KXHIGHNY-27FEB05-B44.5", "NHL-during", "NHL-before", "NBA-1"]) { await snap(sql, id, at + 0.5 * MIN, 0.1, 0.11); await snap(sql, id, at + 25 * MIN, 0.45, 0.47); await snap(sql, id, at + 50 * MIN, 0.7, 0.72); }
  await snap(sql, "77", at + 40 * MIN, 0.5, 0.52, "polymarket");
  assert.equal(await keepShare(sql, T), "", "off"); assert.equal((await sql.query("select 1 from share_rows")).length, 0);
  assert.equal((await setShare(sql, true)).ok, true);
  assert.match(await keepShare(sql, T), /^, 9 prices after a chance of ours$/); assert.equal(await keepShare(sql, T), "", "kept once");
  const rows = (await sql.query(ROWS)) as Array<Record<string, unknown>>;
  assert.deepEqual(rows.map((r) => [r.kind, r.id, r.unit, r.day]), [
    ["coins", "77", "BTC|2027-02-05T17:00", "2027-02-05"], ["hockey", "NHL-before", "NHL|2027-02-04|BOS|FLA", "2027-02-04"], ["nba", "NBA-1", "NBA|2027-02-04|BOS|MIA", "2027-02-04"],
    ["props", "KXNFLRECYDS-27FEB07X-P-50", "C at D|2027-02-07", "2027-02-07"], ["weather-board", "KXHIGHNY-27FEB05-B40.5", "KXHIGHNY-27FEB05", "2027-02-05"], ["weather-board", "KXHIGHTSEA-27FEB05-T50", "KXHIGHTSEA-27FEB05", "2027-02-05"],
    ["weather-evening-twc", "KXHIGHNY-27FEB05-B40.5", "KNYC|2027-02-05", "2027-02-05"], ["weather-evening-twc", "KXHIGHNY-27FEB05-B44.5", "KNYC|2027-02-05", "2027-02-05"], ["weather-morning", "KXHIGHNY-27FEB05-B40.5", "KXHIGHNY-27FEB05", "2027-02-05"]]);
  assert.ok(rows.every((r) => Math.abs(Number(r.late) - (r.id === "77" ? 0.5 : 0.45)) < 1e-6), "not the one before a minute, not a later one, and never one after a start");
  // A question whose first chance had no usable price takes the next one that has; after that nothing moves it.
  await est(sql, "crowd", "KXHIGHNY-27FEB05-B44.5", at, { group: "Weather", ours: 0.1, bid: 0.01, ask: 0.3, priceAt: iso(at) }); await keepShare(sql, T);
  await est(sql, "crowd", "KXHIGHNY-27FEB05-B44.5", at + 20 * MIN, { group: "Weather", ours: 0.2, ...quote }); await keepShare(sql, T + 30 * MIN);
  await est(sql, "crowd", "KXHIGHNY-27FEB05-B44.5", at + 24 * MIN, { group: "Weather", ours: 0.9, ...quote }); await keepShare(sql, T + 30 * MIN);
  assert.ok(Math.abs(Number(((await sql.query(`select p::float8 as p from share_rows where kind = 'weather-board' and id = 'KXHIGHNY-27FEB05-B44.5'`)) as Array<{ p: number }>)[0].p) - 0.2) < 1e-6);
  // The final score is kept when its record has it; the counts show that it is there, never what it was.
  await sql.query(`update score_chances set final_home = 3, final_away = 2`); await keepShare(sql, T);
  const said = async () => JSON.stringify(((await shareStatus(sql, T)) as { rows: unknown }).rows), before = await said();
  assert.ok(/"final_known":1/.test(before)); await sql.query(`update share_rows set final_home = 1, final_away = 5 where kind = 'hockey'`); assert.equal(await said(), before);
});

test("the judge: counts until the day, waits for older tests, then finds the w put in; the programs agree", async () => {
  const sql = await db(), d = dice(5), first = Date.parse("2027-01-05");
  const made = (days: number, w: number) => madeUp({ days, units: 12, bets: 5, apart: 0.12, w, together: 0.05, gap: 0.01, moves: 0.02 }, d).map((r, i) => ({ id: `X-${i}`, unit: r.unit, day: iso(first + Number(r.day) * DAY).slice(0, 10), p: r.p, b: Math.max(0.005, r.early - 0.01), a: r.early + 0.01, lb: Math.max(0.005, r.late - 0.01), la: r.late + 0.01, yes: r.yes }));
  const put = async (kind: string, rows: ReturnType<typeof made>) => {
    await sql.query(`insert into share_rows (kind, venue, id, unit, day, at, p, plain, bid, ask, late_bid, late_ask, late_at, asks, final_home, final_away) select $1, 'kalshi', $1 || id, unit, day::date, day::timestamptz, p, null, b, a, lb, la, day::timestamptz, case when $1 = 'nba' then '{"kind":"winner","side":"home","line":0}'::jsonb end, case when $1 = 'nba' then case when yes then 2 else 1 end end, case when $1 = 'nba' then case when yes then 1 else 2 end end from jsonb_to_recordset($2::jsonb) as x(id text, unit text, day text, p float8, b float8, a float8, lb float8, la float8, yes boolean)`, [kind, JSON.stringify(rows)]);
    if (kind === "coins") await sql.query(`insert into bet_results (venue, id, yes) select 'kalshi', $1 || id, yes from jsonb_to_recordset($2::jsonb) as x(id text, yes boolean)`, [kind, JSON.stringify(rows)]);
  };
  await put("coins", made(60, 0.5)); await put("nba", made(150, 0)); await put("hockey", made(5, 0.5));
  const at = (day: string, held: (p: { part: string }) => Promise<string | null> = async () => null) => readOnce(sql, shareJudges(sql, 0, held), Date.parse(`${day}T12:00:00Z`));
  const early = await at("2028-01-09"); assert.ok(early.length === PARTS.length && early.every((e) => e.registerId === SHARE_ID && !e.gate.open && e.look == null)); assert.ok(early.find((e) => e.part === "coins")!.counts.graded > 300);
  assert.equal((await at("2028-01-10", async () => "waits for an older test")).find((e) => e.part === "coins")!.look, null);
  const due = await at("2028-07-10"), look = (part: string) => due.find((e) => e.part === part)!.look!, also = look("coins").also as { share: { w: number }; leftOut: { noEnding: number } };
  assert.equal(look("coins").cell.own!.verdict, "PART IS REAL"); assert.ok(Math.abs(look("coins").cell.meanD! - 0.5) < 0.2 && also.share.w === look("coins").cell.meanD && also.leftOut.noEnding === 0);
  assert.equal(look("nba").cell.own!.verdict, "NOTHING WE CAN USE"); assert.equal(look("hockey").cell.own!.verdict, "TOO FEW TO TELL"); assert.equal(look("props").cell.own!.verdict, "TOO FEW TO TELL");
});
test("older tests of the same contracts are waited for; a test entered later, and this one, are not", async () => {
  const entry = (id: string, registered: string) => ({ id, registered, passRule: "x", judgeOn: "2029-01-01" }), wx = PARTS[0];
  assert.match((await stillHeld(wx, [entry("2026-12-31-card13-weather-high-forward", "2026-12-31"), entry(SHARE_ID, "2027-01-01")]))!, /^waits for 1 older tests/);
  assert.equal(await stillHeld(wx, [entry("2027-03-01-kpm999-weather-x-forward", "2027-03-01"), entry(SHARE_ID, "2027-01-01")]), null);
});
