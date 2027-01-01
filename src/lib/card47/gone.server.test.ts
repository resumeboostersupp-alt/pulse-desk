// card47: a hockey card that was shown never leaves the page without a word: not when its chance goes away, not when another card
// takes its game, and not because it was first shown days before. In-memory Postgres, everything made up; all
// times are counted from one reading of the clock, since the board itself asks the database for rows of the last 12 hours.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import type { KeptLines } from "../algo29/show.ts";
import { putAside, stillTold, type Card } from "../kpm157/card.ts";

aliasImports();
const store = await import("../kpm157/store.server.ts");
const MIN = 60_000, HOUR = 60 * MIN, NOW = Date.now(), START = NOW + 79 * HOUR, END = START + 3.5 * HOUR;
const iso = (t: number) => new Date(t).toISOString(), kv = (sql: Sql, key: string, value: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at", [key, JSON.stringify(value)]);
const DAY = new Date(START).toLocaleDateString("en-CA", { timeZone: "America/New_York" }), TICK = `${DAY.slice(2, 4)}${["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][Number(DAY.slice(5, 7)) - 1]}${DAY.slice(8, 10)}`;
const [ONE, TWO] = [`KXNHLSPREAD-${TICK}BOSFLA-FLA2`, `KXNHLSPREAD-${TICK}BOSFLA-FLA3`];
const G = { league: "NHL" as const, day: DAY, home: "FLA", away: "BOS", startsAt: iso(START) };
/** What our own step stored at `at`: a chance for each bet named, and prices as new. */
async function stored(sql: Sql, at: number, chances: Record<string, number>, asks: Record<string, number> = {}) {
  for (const id of [ONE, TWO]) await sql.query("update bets set seen_at = $2, ask = $3::float8, bid = $3::float8 - 0.01, price = $3::float8 where id = $1", [id, iso(at - 5 * MIN), asks[id] ?? 0.4]);
  await kv(sql, "algo29-lines", { at: iso(at - 2 * MIN), games: [{ g: G, pre: true, home: null, away: null, homeName: "Panthers", awayName: "Bruins", clock: "", scoreAt: null, why: null, passed: ["spread"] }], lines: Object.fromEntries(Object.entries(chances).map(([id, p]) => [`kalshi|${id}`, [0, "spread", p]])) } satisfies KeptLines);
}
async function ready(): Promise<Sql> {
  const sql = await migratedDb();
  for (const [id, line] of [[ONE, 1.5], [TWO, 2.5]] as const) await sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, exclusive, seen_at)
    values ('kalshi', $1, 'E1', 'Boston at Florida: Spread', $2, 'Sports', 0.4, 0.39, 0.4, 5000, 5000, $3, '', '', null, '', 900, 900, false, $4)`, [id, `Florida wins by over ${line} goals`, iso(START + 14 * 24 * HOUR), iso(NOW - 5 * MIN)]);
  await kv(sql, "algo29-switch", { record: true, show: true });
  await store.setCardSwitch(sql, true);
  return sql;
}
const told = async (sql: Sql, at: number) => { const v = (await store.cardsView(sql, at))!; return { open: v.cards.map((c) => c.id), past: v.past.map((c) => [c.id, c.state, c.stateWhy]) }; };

test("its chance went away: the card says PASS with a true reason, comes back with the chance, and is DONE after the game", async () => {
  const sql = await ready();
  await stored(sql, NOW, { [ONE]: 0.6 });
  await store.makeCards(sql, NOW);
  assert.deepEqual(await told(sql, NOW), { open: [ONE], past: [] });
  const t1 = NOW + 30 * MIN;
  await stored(sql, t1, {});
  await store.makeCards(sql, t1);
  assert.deepEqual(await told(sql, t1), { open: [], past: [[ONE, "PASS", "We could not check it again."]] });
  const t2 = t1 + 30 * MIN;
  await stored(sql, t2, { [ONE]: 0.6 });
  await store.makeCards(sql, t2);
  assert.deepEqual(await told(sql, t2), { open: [ONE], past: [] });
  // Three days after its first showing the game begins and ends: PASS, then DONE, for a day; then it goes.
  await stored(sql, START - 5 * MIN, { [ONE]: 0.6 });
  await store.makeCards(sql, START - 5 * MIN);
  assert.deepEqual((await told(sql, START - 5 * MIN)).past, [[ONE, "PASS", "Too late: the game is starting or has begun."]]);
  await stored(sql, END + HOUR, {});
  await store.makeCards(sql, END + HOUR);
  assert.deepEqual((await told(sql, END + HOUR)).past.map((x) => [x[0], x[1]]), [[ONE, "DONE"]]);
  await store.makeCards(sql, END + 25 * HOUR);
  assert.deepEqual((await told(sql, END + 25 * HOUR)).past, []);
});

test("another card on the same game: said so, and only when the bet was looked at again and held", async () => {
  const sql = await ready();
  await stored(sql, NOW, { [ONE]: 0.6 });
  await store.makeCards(sql, NOW);
  await stored(sql, NOW + 30 * MIN, { [ONE]: 0.6, [TWO]: 0.58 }, { [ONE]: 0.6 });
  await store.makeCards(sql, NOW + 30 * MIN);
  assert.deepEqual(await told(sql, NOW + 30 * MIN), { open: [TWO], past: [[ONE, "PASS", "The price is now too high."]] });
  await stored(sql, NOW + 60 * MIN, { [ONE]: 0.6, [TWO]: 0.7 });
  await store.makeCards(sql, NOW + 60 * MIN);
  assert.deepEqual(await told(sql, NOW + 60 * MIN), { open: [TWO], past: [[ONE, "PASS", "Another card took its place."]] });
});

test("the two helpers: a day after the end, and a finished card keeps its own words", () => {
  const c = { firstAt: iso(NOW), priceAt: iso(NOW), endsAt: iso(END), state: "PRACTICE ONLY", stateWhy: null } as Card;
  assert.deepEqual([stillTold(c, END + 24 * HOUR - 1), stillTold(c, END + 24 * HOUR), stillTold({ ...c, endsAt: null }, NOW + 36 * HOUR - 1), stillTold({ ...c, endsAt: null }, NOW + 36 * HOUR)], [true, false, true, false]);
  assert.deepEqual([putAside(c, true).stateWhy, putAside(c, false).stateWhy, putAside({ ...c, state: "DONE", stateWhy: "Over." }, false).stateWhy], ["Another card took its place.", "We could not check it again.", "Over."]);
});
