// card13 against an in-memory Postgres with every migration: nothing while off, one row a city and evening, what leaves a city without
// a chance, the cards with their own ceiling, the running weather rows left alone, and the judges on their day. All made up; no request.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import { readOnce } from "../algo11/once.server.ts";

aliasImports({ "@/lib/db": DB_STUB });
const live = await import("./live.server.ts"), cards = await import("./cards.server.ts"), store = await import("../kpm157/store.server.ts");
const { weatherJudge } = await import("./judge.server.ts"), { cardJudges } = await import("../kpm157/judge.server.ts"), { LIVE, RECORD_ID, SOURCE_RECORD_ID, WX_CARDS_ID } = await import("./ids.ts"), { CITIES, eventOf } = await import("./wx.ts");

const MIN = 60_000, HOUR = 60 * MIN, DAY = "2027-02-10", NOW = Date.parse(`${DAY}T01:35:00Z`), iso = (t: number) => new Date(t).toISOString();
const PLACE: Record<string, string> = { AUS: "Austin Bergstrom", CHI: "Chicago Midway, IL", DEN: "Denver, CO", LAX: "Los Angeles Airport, CA", MIA: "Miami International Airport", NY: "Central Park, New York", PHIL: "Philadelphia International Airport" };
const MISSES = [1, 0, 2, 1, -1, 1, 0, 2, 1, 1, 0, 1, 2, 0, 1, 1];
/** What the board keeps for a city: three forecasts of about 45, misses of about one degree. */
const keptOf = (now: number, o: { forecastAt?: number; missesAt?: number; n?: number; voicesAt?: number } = {}) => ({ forecast: { at: o.forecastAt ?? now - 30 * MIN, value: { [DAY]: [44, 45, 46] } }, misses: { at: o.missesAt ?? now - 3 * HOUR, value: MISSES.slice(0, o.n ?? 16) }, missVoices: { at: o.voicesAt ?? o.missesAt ?? now - 3 * HOUR, value: { n: 16, logGap: 0.9, apart: [-0.5, 0, 0.5] } }, nws: { [DAY]: { at: now - 20 * MIN, value: 47 } } });
const put = (sql: Sql, key: string, value: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value", [key, JSON.stringify(value)]);
async function keep(sql: Sql, now = NOW, over: Record<string, Parameters<typeof keptOf>[1]> = {}) {
  for (const [key, of] of [["weather-board-inputs", "board"], ["src7-wx-more-inputs", "more"]] as const) await put(sql, key, { cool: {}, cities: Object.fromEntries(CITIES.filter((c) => c.kept === of).map((c) => [c.series, keptOf(now, over[c.city])])) });
}
async function bet(sql: Sql, city: string, lo: number, bid: number, ask: number, o: { place?: string; min?: number; twc?: boolean } = {}) {
  const c = CITIES.find((x) => x.city === city)!, event = eventOf(c, DAY), id = `${event}-B${lo}.5`;
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, other, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, settles, bid_size, ask_size, exclusive, seen_at)
    values ('kalshi', $1, $2, $3, $4, '', 'Climate and Weather', $5, $6, $5, 5000, 5000, $7, '', '', null, '', 5000, 5000, true, $8)`, [id, event, `Highest temperature in ${c.name}?`, `${lo}° to ${lo + 1}°`, ask, bid, `${DAY}T23:59:00Z`, iso(NOW - (o.min ?? 5) * MIN)]);
  await sql.query("insert into bet_rules (venue, id, rule, at) values ('kalshi', $1, $2, now())", [id, o.twc ? `If the maximum temperature recorded at ${o.place ?? c.said} for Feb 10, 2027, is between ${lo}-${lo + 1}° fahrenheit according to The Weather Company, then the market resolves to Yes.` : `If the highest temperature recorded in ${o.place ?? PLACE[city]} for February 10, 2027 as reported by the National Weather Service's Climatological Report (Daily), is between ${lo}-${lo + 1}°, then the market resolves to Yes.`]);
  return id;
}
async function ready() {
  const sql = await migratedDb();
  await keep(sql);
  // Chicago: 45 to 46 is sold at 12 cents, far under our sum. New York: the best pick costs 22 cents. Miami: fair prices.
  await bet(sql, "CHI", 43, 0.24, 0.26); await bet(sql, "CHI", 45, 0.1, 0.12); await bet(sql, "CHI", 47, 0.6, 0.62);
  await bet(sql, "NY", 45, 0.2, 0.22); await bet(sql, "NY", 47, 0.3, 0.31);
  await bet(sql, "MIA", 45, 0.36, 0.38);
  await bet(sql, "AUS", 45, 0.1, 0.12, { place: "Camp Mabry, Austin" });
  return sql;
}
const on = async (sql: Sql) => { assert.equal((await live.setRecord(sql, true)).ok, true); assert.equal((await cards.setWxCards(sql, true)).ok, true); await store.setCardSwitch(sql, true); };
const rowsOf = async (sql: Sql) => (await sql.query("select *, day::text as d from weather_chances order by city")) as unknown as Array<Record<string, any>>;
const shown = async (sql: Sql) => (await sql.query("select *, held_until::text as held, unit_day::text as ud from bet_shown order by id")) as unknown as Array<Record<string, any>>;

test("off: nothing is written or shown, and a dry run still counts", async () => {
  const sql = await ready();
  assert.deepEqual(await live.makeWx(sql, NOW), { ok: true, on: false, note: "off: nothing is written or shown" });
  await store.setCardSwitch(sql, true);
  const v = (await store.cardsView(sql, NOW))!;
  assert.deepEqual([v.cards.length, "wxSoFar" in v, /weather/i.test(v.why)], [0, false, false]);
  const dry = await live.makeWx(sql, NOW, { dry: true }), counts = (dry.cards as Awaited<ReturnType<typeof cards.makeWxCards>>).counts!;
  assert.deepEqual([dry.ok, counts.citiesWithChance, counts.cards, counts.boardBuys, (await rowsOf(sql)).length, (await shown(sql)).length], [true, 3, 1, 0, 0, 0], JSON.stringify(dry));
  assert.equal(await live.wxCheck(sql, NOW), null);
});

test("on: one row a city that stands as first written, the older weather rows and kept inputs untouched, each silent city with its reason", async () => {
  const sql = await ready();
  await on(sql);
  await sql.query("insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('crowd', 'KXHIGHCHI-X', '2027-02-09', now(), 0.5, '{\"group\":\"Weather\"}')");
  const others = async () => JSON.stringify([await sql.query("select * from estimates"), await sql.query("select key, value from kv where key in ('weather-board-inputs', 'src7-wx-more-inputs')"), await sql.query("select * from bets order by id")]), was = await others();
  const run = await live.makeWx(sql, NOW);
  assert.deepEqual([run.ok, run.day, run.record], [true, DAY, { written: 3 }], JSON.stringify(run));
  assert.deepEqual(run.cities!.map((c) => [c.city, c.why]), [["Austin", "no question on the day could be read for sure"], ["Chicago", null], ["Denver", "no open question on the day is stored"], ["Los Angeles", "no open question on the day is stored"], ["Miami", null], ["New York", null], ["Philadelphia", "no open question on the day is stored"]]);
  assert.match(run.cities![0].ruleSays!, /Camp Mabry/);
  const rows = await rowsOf(sql), chi = rows[0];
  assert.deepEqual([chi.city, chi.d, chi.version, chi.ranges.length, chi.ranges[1].bid, chi.ranges[1].lo, chi.inputs.nws], ["CHI", DAY, "wx-card-v1", 3, 0.1, 45, 47]);
  assert.ok(chi.ranges.every((r: { p: number; q: number }) => r.p > 0 && r.p < 1 && r.q > 0 && r.q < 1) && chi.width >= 1);
  await sql.query("update bets set bid = 0.5, ask = 0.52, price = 0.52, seen_at = $1", [iso(NOW + 25 * MIN)]);
  assert.deepEqual((await live.makeWx(sql, NOW + 30 * MIN)).record, { written: 0 });
  assert.deepEqual(await rowsOf(sql), rows);
  await sql.query("update bets b set bid = 0.24, ask = 0.26 where false");
  assert.equal(JSON.stringify(JSON.parse(await others()).slice(0, 2)), JSON.stringify(JSON.parse(was).slice(0, 2)));
  // At noon nothing is written, and the next day is the one looked at.
  const noon = await live.makeWx(sql, NOW + 11 * HOUR);
  assert.deepEqual([noon.record, noon.inItsHours, noon.day], [{ written: 0 }, false, "2027-02-11"]);
  assert.deepEqual([(await live.wxCheck(sql, NOW + 20 * HOUR))?.level, (await live.wxCheck(sql, NOW + 40 * HOUR))?.level], ["green", "amber"]);
  const s = await live.wxStatus(sql, NOW);
  assert.ok(Array.isArray(s.rows) && s.rows.length === 3 && !/came|won|verdict/i.test(JSON.stringify(s.rows)));
});

test("an old or thin input gives no chance, with its own reason", async () => {
  const sql = await ready();
  await keep(sql, NOW, { CHI: { forecastAt: NOW - 4 * HOUR }, NY: { missesAt: NOW - 13 * HOUR }, MIA: { n: 9 }, AUS: { voicesAt: NOW - 9 * HOUR } });
  const why = Object.fromEntries((await live.makeWx(sql, NOW, { dry: true })).cities!.map((c) => [c.city, c.why]));
  assert.deepEqual([why.Chicago, why["New York"], why.Miami, why.Austin], ["the forecasts we hold are too old", "the recent misses we hold are too old", "too few recent days with a reading", "how the three forecasts differed lately is not kept"]);
});

test("cards: the city's best pick only when it is cheap, written first, apart from the others' counts; none while a switch is off", async () => {
  const sql = await ready();
  await live.setRecord(sql, true);
  await store.setCardSwitch(sql, true);
  await live.makeWx(sql, NOW);
  assert.deepEqual([(await shown(sql)).length, await cards.wxView(sql, NOW)], [0, null]);
  await cards.setWxCards(sql, true);
  const c = (await live.makeWx(sql, NOW)).cards as Awaited<ReturnType<typeof cards.makeWxCards>>, [row, ...more] = await shown(sql);
  assert.deepEqual([more.length, c.counts!.written, c.counts!.programsDiffer, c.counts!.none.notCheap, row.id, row.side, row.unit, row.rule, row.subject, row.held, row.ud, row.words.part], [0, 1, 0, 1, "KXHIGHCHI-27FEB10-B45.5", "yes", "WX|KMDW|2027-02-10", WX_CARDS_ID, "Weather", "2027-12-31", DAY, "wx-long-shot"], JSON.stringify(c.counts));
  assert.ok(Math.abs(row.limit_price - 0.13) < 1e-9 && row.cost <= 1);
  assert.deepEqual([await store.soFar(sql, NOW), await store.soFar(sql, NOW, "weather"), (await store.shownBefore(sql, NOW)).length], [{ cards: 0, games: 0, over: 0 }, { cards: 1, games: 1, over: 0 }, 0]);
  const v = (await store.cardsView(sql, NOW + 3 * MIN))!;
  assert.deepEqual([v.cards.length, v.cards[0].state, v.cards[0].weather?.nws, v.wxSoFar], [1, "PRACTICE ONLY", 47, { cards: 1, games: 1, over: 0 }]);
  // The price rises past the most to pay: off, and the city's next best takes no place.
  await sql.query("update bets set bid = 0.2, ask = 0.22, price = 0.22 where id = 'KXHIGHCHI-27FEB10-B45.5'");
  await sql.query("update bets set seen_at = $1", [iso(NOW + 25 * MIN)]);
  await sql.query("update bets set bid = 0.08, ask = 0.1, price = 0.1 where id = 'KXHIGHCHI-27FEB10-B43.5'");
  await live.makeWx(sql, NOW + 30 * MIN);
  const next = (await cards.wxView(sql, NOW + 31 * MIN))!;
  assert.deepEqual([next.cards.length, next.past.length, next.past[0].state, (await shown(sql)).length], [0, 1, "PASS", 1]);
  await live.makeWx(sql, Date.parse(`${DAY}T05:05:00Z`));
  assert.equal((await cards.wxView(sql, Date.parse(`${DAY}T05:06:00Z`)))!.past[0].stateWhy, "Too late: this card was only for the evening before that day.");
  await live.makeWx(sql, Date.parse("2027-02-11T06:05:00Z"));
  assert.equal((await cards.wxView(sql, Date.parse("2027-02-11T06:06:00Z")))!.past[0].stateWhy, "Over. On January 8, 2028 we will show how these cards did.");
  const status = (await store.cardsStatus(sql, NOW)).weather as Awaited<ReturnType<typeof cards.wxCardStatus>>;
  assert.equal(status.on, true);
});

test("the ceiling of ten cards a day: what does not fit is counted and not shown", async () => {
  const sql = await ready();
  await on(sql);
  await sql.query("insert into bet_shown (what, venue, id, side, kind, rule, day, first_at, last_at, unit, unit_day, price, fee, cost, shares, words) select 'card', 'kalshi', 'X' || n, 'yes', 'wx-high', '', '2027-02-09', $1::timestamptz, $1::timestamptz, 'u' || n, '2027-02-10', 0.1, 0.01, 0, 0, '{}' from generate_series(1, $2::int) n", [iso(NOW - HOUR), LIVE.cardRowsPerDay]);
  const c = (await live.makeWx(sql, NOW)).cards as Awaited<ReturnType<typeof cards.makeWxCards>>;
  assert.deepEqual([c.counts!.written, c.counts!.notWritten, (await cards.wxView(sql, NOW))!.cards.length], [0, 1, 0]);
});

test("the judges: counts only until 8 January 2028, then once; no other part counts a weather card", async () => {
  const sql = await ready();
  await on(sql);
  await live.makeWx(sql, NOW);
  await sql.query("insert into bet_results (venue, id, yes, reason, checked_at) select 'kalshi', id, id like '%45.5', '', '2027-02-11T18:00:00Z' from bets");
  const read = (at: string) => readOnce(sql, [...weatherJudge(sql, 0), ...cardJudges(sql, 0)], Date.parse(at)), of = (xs: Awaited<ReturnType<typeof read>>, id: string) => xs.filter((e) => e.registerId === id);
  const early = await read("2028-01-07T12:00:00Z");
  assert.deepEqual([RECORD_ID, WX_CARDS_ID].map((id) => of(early, id).map((e) => [e.look, e.counts.units, e.counts.graded])), [[[null, 3, 3]], [[null, 1, 1]]]);
  assert.ok(early.filter((e) => ![RECORD_ID, WX_CARDS_ID].includes(e.registerId)).every((e) => e.counts.units === 0));
  const due = await read("2028-01-08T12:00:00Z");
  assert.ok([RECORD_ID, WX_CARDS_ID].every((id) => of(due, id)[0].look?.cell.own?.verdict === "TOO FEW TO TELL"), JSON.stringify(of(due, RECORD_ID)));
  // Kept until 90 days after that day.
  await live.makeWx(sql, Date.parse("2028-04-06T12:05:00Z"));
  assert.deepEqual([(await rowsOf(sql)).length, (await shown(sql)).length], [3, 1]);
  await live.makeWx(sql, Date.parse("2028-04-08T12:05:00Z"));
  assert.deepEqual([(await rowsOf(sql)).length, (await shown(sql)).length], [0, 0]);
});

test("The Weather Company's words: the same chance under the new entry's own rows, both sources in one day give none, and the status counts them", async () => {
  const sql = await migratedDb(), old = await ready();
  await keep(sql);
  await bet(sql, "CHI", 43, 0.24, 0.26, { twc: true }); await bet(sql, "CHI", 45, 0.1, 0.12, { twc: true }); await bet(sql, "CHI", 47, 0.6, 0.62, { twc: true, place: "Chicago (CLIORD)" });
  await bet(sql, "NY", 45, 0.2, 0.22);
  await bet(sql, "MIA", 45, 0.36, 0.38); await bet(sql, "MIA", 47, 0.3, 0.31, { twc: true });
  await on(sql); await on(old);
  assert.deepEqual((await live.makeWx(old, NOW)).record, { written: 3 });
  const run = await live.makeWx(sql, NOW), of = (name: string) => run.cities!.find((c) => c.city === name)!;
  assert.deepEqual([run.ok, run.record], [true, { written: 2 }], JSON.stringify(run));
  assert.deepEqual(of("Chicago").questions, { "The Weather Company": { read: 2, refused: 1, why: { "the rule names another place": 1 } } });
  assert.match(of("Chicago").ruleSays!, /CLIORD/);
  assert.deepEqual([of("Miami").why, of("Miami").chance, of("Miami").questions], ["the questions of the day name two different sources", false, { "National Weather Service": { read: 1, refused: 0, why: {} }, "The Weather Company": { read: 1, refused: 0, why: {} } }]);
  const [chi, ny] = await rowsOf(sql), was = (await rowsOf(old))[0];
  assert.deepEqual([chi.version, chi.inputs.decides, ny.version, "decides" in ny.inputs], ["wx-card-v1-twc", "The Weather Company", "wx-card-v1", false]);
  // Only the reader is new: the same middle, width and chances as under the older words.
  assert.deepEqual([chi.middle, chi.width, chi.ranges], [was.middle, was.width, was.ranges.slice(0, 2)]);
  const card = (await cards.wxView(sql, NOW + MIN))!.cards[0];
  assert.deepEqual([card.id, card.weather?.by, card.state], ["KXHIGHCHI-27FEB10-B45.5", "twc", "PRACTICE ONLY"]);
  // The words change during the evening: the city's day keeps its one row.
  await sql.query("update bet_rules set rule = $1 where id = 'KXHIGHNY-27FEB10-B45.5'", ["If the maximum temperature recorded at New York City (CLINYC) for Feb 10, 2027, is between 45-46° fahrenheit according to The Weather Company, then the market resolves to Yes."]);
  assert.deepEqual((await live.makeWx(sql, NOW + 30 * MIN)).record, { written: 0 });
  assert.equal((await live.wxCheck(sql, NOW + HOUR))?.level, "green");
  const s = await live.wxStatus(sql, NOW);
  assert.deepEqual((s.rows as unknown as Array<{ city: string; version: string }>).map((r) => [r.city, r.version]), [["CHI", "wx-card-v1-twc"], ["NY", "wx-card-v1"]]);
  // Each entry is read from its own rows, on the same day; the new one also looks at the official readings the site keeps.
  await sql.query("insert into bet_results (venue, id, yes, reason, checked_at) select 'kalshi', id, id like '%45.5', '', '2027-02-11T18:00:00Z' from bets");
  await sql.query("insert into climate_acis (station, day, high, low, read_at) values ('KMDW', $1, 45, 30, '2027-02-14T12:00:00Z')", [DAY]);
  const read = async (at: string) => (await readOnce(sql, weatherJudge(sql, 0), Date.parse(at))).map((e) => ({ id: e.registerId, units: e.counts.units, verdict: e.look?.cell.own?.verdict ?? null, same: (e.look?.also as { sameReading?: { cityDays: number; same: number } } | undefined)?.sameReading }));
  assert.deepEqual((await read("2028-01-07T12:00:00Z")).map((e) => [e.id, e.units, e.verdict]), [[RECORD_ID, 1, null], [SOURCE_RECORD_ID, 1, null]]);
  const [a, b] = await read("2028-01-08T12:00:00Z");
  assert.deepEqual([a.verdict, a.same, b.verdict, b.same?.cityDays, b.same?.same], ["TOO FEW TO TELL", undefined, "TOO FEW TO TELL", 1, 1]);
});
