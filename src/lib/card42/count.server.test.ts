// card42 against an in-memory Postgres with every migration: off means nothing, the counts are those the judges count, no statement
// names a result, turning every ending round changes nothing, and a page load counts nothing. All rows are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "../db.ts";
import { joinsSettlement, spied, withoutCounts } from "../algo11/made-up.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { KINDS } from "./kinds.ts";

aliasImports();
const when = await import("./count.server.ts");
const { cardJudges } = await import("../kpm157/judge.server.ts"), { nflJudge } = await import("../card8/judge.server.ts"), { mlbJudge } = await import("../card10/judge.server.ts"), { buysCounts } = await import("../card5/judge.server.ts");
const NOW = Date.parse("2027-02-20T15:00:00Z");
const kv = (sql: Sql, key: string, value: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value", [key, JSON.stringify(value)]);
const CARD_KIND: Record<string, string> = { "spread-before": "nhl-spread-before", "winner-live": "nhl-winner-live", "total-live": "nhl-total-live", "long-shot": "nhl-winner-live", "coin-day": "coin-day", "coin-long-shot": "coin-day", "wx-long-shot": "wx-high", "nba-winner": "nba-winner", "nba-spread": "nba-spread", "nba-total": "nba-total", "nba-long-shot": "nba-winner", "line-winner": "line-winner", "line-long-shot": "line-winner" };

/** Each part gets its own number of cases on its own number of days, one row too late and one that another test still holds. */
async function seeded(): Promise<{ sql: Sql; want: Record<string, [number, number]> }> {
  const sql = await migratedDb(), want: Record<string, [number, number]> = {};
  let n = 2;
  const shown = (what: string, kind: string, part: string, i: number, unit: string, day: string, held: string) => sql.query(
    `insert into bet_shown (what, venue, id, side, kind, rule, day, first_at, last_at, unit, unit_day, held_until, price, fee, words) values ($1, 'kalshi', $2, 'yes', $3, '', '2027-01-10', '2027-01-10T12:00:00Z', '2027-01-10T12:00:00Z', $4, $5::date, $6::date, 0.4, 0.02, $7::jsonb)`,
    [what, `${part}-${i}`, kind, unit, day, held, JSON.stringify({ part })]);
  for (const k of KINDS) for (const p of k.parts) {
    const cases = n++, days = Math.max(1, Math.floor(cases / 2));
    want[p.part] = [cases, days];
    const day = (i: number) => new Date(Date.UTC(2027, 0, 12 + (i % days))).toISOString().slice(0, 10);
    if (k.id === "btc15") {
      for (let i = 0; i < cases + 2; i++) await sql.query(`insert into btc15_buys (version, ticker, starts_at, ends_at, made_at, p, first_at, side, price) values ('btc15-buys-v1', $1, $2::timestamptz, $2::timestamptz + interval '15 minutes', $2::timestamptz, 0.5, $2::timestamptz, 'yes', $3)`, [`T${i}`, `${day(i)}T${String(i % 24).padStart(2, "0")}:00:00Z`, i < cases ? 0.4 : null]);
    } else if (k.sort === "closed") {
      for (const venue of ["question", "kalshi"]) for (let i = 0; i < cases; i++) await sql.query(`insert into own_game_chances (version, venue, id, at, day, league, game, game_day, starts_at, kind, side, line, p, p_plain) values ($1, $2, $3, '2027-01-11T12:00:00Z', '2027-01-11', $4, $5, $6::date, '2027-01-12T18:00:00Z', $7, 'home', 0, 0.5, 0.5)`, [k.id === "nfl" ? "nfl-v2" : "mlb-v1", venue, `${p.part}-${i}`, k.id.toUpperCase(), `G${i}`, day(i), p.part.split("-")[1]]);
    } else {
      const what = k.id === "buys" ? "buy" : k.id === "leans" ? "lean" : "card", kind = what === "card" ? CARD_KIND[p.part] : p.part, free = "2027-01-31";
      for (let i = 0; i < cases; i++) await shown(what, kind, p.part, i, `${p.part}|u${i}`, day(i), free);
      if (p.part === "spread-before") await shown(what, kind, p.part, 900, `${p.part}|u0`, day(0), free); // a second card on the same game
      await shown(what, kind, p.part, 901, `${p.part}|late`, "2030-01-01", free);
      await shown(what, kind, p.part, 902, `${p.part}|held`, day(0), "2031-01-01");
    }
  }
  return { sql, want };
}
const asNumbers = (c: Record<string, { cases: number; days: number }>) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, [v.cases, v.days]]));

test("the counts are the judges' own, no statement names a result, and turning every ending round changes nothing", async () => {
  const { sql, want } = await seeded(), { spy, asked } = spied(sql);
  const counts = await when.countRows(spy);
  assert.deepEqual(asNumbers(counts), want);
  assert.equal(counts["coin-day"].first, "2027-01-10");
  for (const j of [...cardJudges(sql, NOW), ...nflJudge(sql, NOW), ...mlbJudge(sql, NOW)]) {
    const league = j.id.includes("card8") ? "nfl-" : j.id.includes("card10") ? "mlb-" : "";
    assert.equal((await j.counts()).units, want[`${league}${j.part}`]?.[0], `${j.id} ${j.part}`);
  }
  assert.equal((await buysCounts(sql)).units, want.btc15[0]);
  const before = await when.whenStatus(spy, NOW);
  for (const q of asked) {
    assert.equal(joinsSettlement(withoutCounts(q)), false, q);
    assert.doesNotMatch(q, /bet_results|\byes\b|final_home|final_away|got_price|got_at|chance\b|later_/, q);
  }
  for (const ends of [true, false]) {
    await sql.query(`insert into bet_results (venue, id, yes, checked_at) select distinct venue, id, $1::boolean, now() from bet_shown on conflict (venue, id) do update set yes = excluded.yes`, [ends]);
    await sql.query("update own_game_chances set final_home = $1::int, final_away = 3", [ends ? 5 : 1]);
    await sql.query("update bet_shown set got_price = $1::float8, got_at = now()", [ends ? 0.9 : 0.1]);
    assert.deepEqual(await when.whenStatus(sql, NOW), before);
  }
});

test("off: nothing is counted, kept or shown; on: counted once, and a page load reads one kept value", async () => {
  const { sql } = await seeded();
  assert.deepEqual([await when.refreshWhen(sql, NOW), await when.whenForPage(sql, NOW)], [{ on: false, counted: false }, null]);
  assert.equal(((await sql.query("select 1 from kv where key = $1", [when.WHEN_KEY])) as unknown[]).length, 0);
  await kv(sql, "kpm157-switch", { on: true, since: "2027-01-01T12:00:00Z" });
  await kv(sql, "algo29-switch", { record: true, show: true });
  assert.deepEqual(await when.setWhen(sql, true, NOW), { on: true, counted: true });
  assert.equal((await when.refreshWhen(sql, NOW + 3_600_000)).counted, false);
  const { spy, asked } = spied(sql), view = (await when.whenForPage(spy, NOW + 3_600_000))!;
  assert.ok(asked.length === 2 && asked.every((q) => /from kv where key/.test(q)), asked.join("\n"));
  assert.match(view.cards[0].text, /^4 bet types, .* The one with the largest count has 5 games so far\./);
  assert.match(view.cards.find((l) => l.id === "weather")!.text, /Switched off for now/);
  assert.match((await when.whenForPage(sql, NOW + 40 * 3_600_000))!.cards[0].text, /no fresh count/);
  assert.equal((await when.refreshWhen(sql, NOW + 4 * 3_600_000)).counted, true);
  await when.setWhen(sql, false, NOW);
  assert.equal(await when.whenForPage(sql, NOW), null);
});

test("the switches: a kind has cards only while its record, its own switch and the switch for all cards are on", async () => {
  const sql = await migratedDb(), on = (since: string) => ({ on: true, since });
  await kv(sql, "card13-weather-record-switch", on("2026-12-31T09:00:00Z"));
  await kv(sql, "card13-weather-cards-switch", on("2027-01-05T09:00:00Z"));
  assert.deepEqual((await when.switches(sql)).weather, { record: true, cards: false, since: null });
  await kv(sql, "kpm157-switch", on("2026-12-31T03:30:00Z"));
  const s = await when.switches(sql);
  assert.deepEqual(s.weather, { record: true, cards: true, since: "2027-01-05" });
  assert.deepEqual([s.hockey.record, s.hockey.cards, s.hockey.since, s.nfl], [false, true, null, { record: false, cards: null, since: null }]);
  const { table, lookHere } = await when.whenStatus(sql, Date.parse("2027-01-06T12:00:00Z"));
  assert.equal(table.length, KINDS.reduce((n, k) => n + k.parts.length, 0));
  assert.deepEqual(table.find((r) => r.kind === "Weather long shots")!.pace, { is: "none", days: 2 });
  assert.ok(lookHere.some((r) => r.kind === "Hockey" && r.why === "off"));
});
