// kpm188 (register 2027-01-01-kpm188-grading-places) against an in-memory Postgres and made-up exchanges: with its switch on, a grading
// call sends the same requests, grades the same bets and leaves every table as with the switch off; only the cards on games then see a
// younger price. And the coin reason: no card made or lost. No real request is made.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";
import type { CardIn } from "../kpm157/card.ts";

aliasImports();
const { gradeBets, watchGaps } = await import("../bets.server.ts"), games = await import("../kpm186/places.server.ts"), mine = await import("./places.server.ts");
const store = await import("../kpm157/store.server.ts"), guard = await import("../bets-guard.ts"), coins = await import("../card3/places.server.ts");
const { newestAll, newestReads } = await import("../bets-board.server.ts"), { coinPlaces } = await import("../card3/places.ts");
const HOUR = 3600_000, MIN = 60_000, iso = (t: number) => new Date(t).toISOString();

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** Hockey spreads on a game three hours ahead, their Kalshi price a hundred minutes old; `due` closed Kalshi bets and one on Polymarket. */
async function ready(now: number, due: number) {
  const sql = await migratedDb(), startsAt = iso(now + 3 * HOUR), day = new Date(startsAt).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const code = `KXNHLSPREAD-${day.slice(2, 4)}${MONTHS[Number(day.slice(5, 7)) - 1]}${day.slice(8)}BOSFLA`, ids = [`${code}-FLA1`, `${code}-BOS1`];
  for (const [id, name] of [[ids[0], "Florida"], [ids[1], "Boston"]]) await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, seen_at, other) values ('kalshi',$1,'NHL-E','Boston at Florida: Spread',$2,'Sports',0.395,0.39,0.4,5000,9000,$3,'https://example.invalid/x','',0.07,$4,'')`,
    [id, `${name} wins by over 1.5 goals`, iso(now + 480 * HOUR), iso(now - 100 * MIN)]);
  const g = { league: "NHL" as const, day, home: "FLA", away: "BOS", startsAt, homeNames: { place: "Florida", common: "Panthers", abbrev: "FLA" }, awayNames: { place: "Boston", common: "Bruins", abbrev: "BOS" } };
  await sql.query("insert into kv (key, value, at) values ('algo29-switch', '{\"record\":true,\"show\":true}'::jsonb, now()), ('algo29-lines', $1::jsonb, now())", [JSON.stringify({ at: iso(now), games: [{ g, pre: true, home: null, away: null, homeName: "Panthers", awayName: "Bruins", clock: "", scoreAt: null, why: null, passed: ["spread"] }], lines: { [`kalshi|${ids[0]}`]: [0, "spread", 0.6], [`kalshi|${ids[1]}`]: [0, "spread", 0.2] } })]);
  await store.setCardSwitch(sql, true);
  const closed = (venue: string, id: string) => sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ($1, $2, current_date - 2, 0.5, 0.49, 0.51, $3)`, [venue, id, iso(now - 30 * HOUR)]);
  for (let i = 0; i < due; i += 1) await closed("kalshi", `DUE-${String(i).padStart(3, "0")}`);
  await closed("polymarket", "71");
  for (let i = 0; i < 70; i += 1) await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', $1, true, $2)`, [`STORED-${i}`, iso(now - 24.2 * HOUR)]);
  return { sql, ids };
}

/** Every name asked for answers. The game bets trade unless `over`; the closed bets ended. */
function exchange(opts: { refuse?: boolean; over?: string; oneSided?: string } = {}) {
  const sent: Array<{ what: string; names: string[] }> = [];
  const fake = async (input: unknown): Promise<Response> => {
    const url = new URL(String(input)), json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url.searchParams.has("tickers")) {
      const names = url.searchParams.get("tickers")!.split(",");
      sent.push({ what: "kalshi", names });
      if (opts.refuse) return json({}, 403);
      return json({ markets: names.map((ticker) => (ticker.startsWith("KXNHL") && ticker !== opts.over ? { ticker, status: "active", yes_bid_dollars: "0.3900", yes_ask_dollars: ticker === opts.oneSided ? "1.0000" : "0.4000", yes_bid_size_fp: "300", yes_ask_size_fp: "400" } : { ticker, status: "finalized", result: "yes", settlement_value_dollars: "1.0000" })) });
    }
    sent.push({ what: url.hostname, names: url.searchParams.getAll("id") });
    return json(url.searchParams.getAll("id").map((id) => ({ id, closed: true, umaResolutionStatus: "resolved", outcomePrices: "[\"1\",\"0\"]" })));
  };
  return { sent, fake: fake as unknown as typeof fetch };
}
type Opts = Parameters<typeof exchange>[0] & { gamesOff?: boolean; calls?: number };
async function run(on: boolean, now: number, due: number, opts: Opts = {}) {
  guard.forgetTurns(); guard.forgetRefusals();
  const { sql, ids } = await ready(now, due), real = globalThis.fetch, x = exchange({ ...opts, over: opts.over && ids[0], oneSided: opts.oneSided && ids[0] });
  if (!opts.gamesOff) await games.setGamePlaces(sql, true);
  if (on) await mine.setGradingPlaces(sql, true);
  const first = (await store.makeCards(sql, now)).counts!;
  globalThis.fetch = x.fake;
  try {
    const notes: string[] = [];
    for (let i = 0; i < (opts.calls ?? 1); i += 1) notes.push(await gradeBets(sql, Date.now() + 60_000));
    return { sql, ids, sent: x.sent, notes, first };
  } finally {
    globalThis.fetch = real;
    guard.forgetTurns(); guard.forgetRefusals();
  }
}
const OURS = [mine.GRADING_SWITCH, mine.REASON_SWITCH, mine.GRADING_KEY, mine.SAID_KEY, mine.AGES_KEY, mine.CALLS_KEY, "kpm189-cents-hockey"];
/** Every row of every table, moments left out, this part's own values and the count of requests by half hour (`sent` holds those) apart. */
async function everything(sql: Sql) {
  const out: Record<string, string> = {};
  for (const { t } of (await sql.query("select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")) as unknown as Array<{ t: string }>) {
    const rows = (await sql.query(`select * from "${t}"`)) as unknown as Array<Record<string, unknown>>, kept = (t === "kv" ? rows.filter((r) => !OURS.includes(String(r.key)) && !String(r.key).startsWith("exchange-requests:")) : rows).map((r) => JSON.stringify(r).replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|\+00)?/g, "T").replace(/"(minutes|age|years|yearly)":[\d.e-]+/g, '"$1":0')).sort();
    if (kept.length) out[t] = kept.join("\n");
  }
  return out;
}

test("on or off: the same requests, the bets to be graded and the second looks first, every table the same; then the cards see a price minutes old", async () => {
  const now = Date.now(), off = await run(false, now, 130), on = await run(true, now, 130);
  assert.deepEqual(on.notes, off.notes);
  assert.match(on.notes[0], /^bets graded 131 of 131 closed/);
  assert.deepEqual(on.sent.map((x) => x.what), off.sent.map((x) => x.what), "not one request more");
  assert.equal(on.sent.filter((x) => x.what === "kalshi").length, 2);
  const extra: string[] = [];
  for (const [i, x] of on.sent.entries()) {
    const n = off.sent[i].names.length, kind = (id: string) => id.split("-")[0];
    assert.ok(x.names.length <= 100 && new Set(x.names).size === x.names.length);
    assert.deepEqual(x.names.slice(0, n).map(kind), off.sent[i].names.map(kind), "the older names first, as many as before");
    extra.push(...x.names.slice(n));
  }
  assert.deepEqual([...extra].sort(), [...on.ids].sort());
  assert.deepEqual(await everything(on.sql), await everything(off.sql));
  for (const read of [newestAll, newestReads]) assert.deepEqual([...(await read(on.sql))], [...(await read(off.sql))], "no list and no record sees these prices");

  const later = Date.now() + 2 * MIN, x = (await store.makeCards(off.sql, later)).counts!, y = (await store.makeCards(on.sql, later)).counts!;
  assert.deepEqual([x.cards, x.none["nhl-spread-before"].oldPrice], [{}, 2]);
  assert.deepEqual([y.cards, y.none["nhl-spread-before"]?.oldPrice, y.programsDiffer], [{ "nhl-spread-before": 1 }, undefined, 0]);
  const s = await mine.gradingPlacesStatus(on.sql, later), ages = Object.values(s.priceAge.days).reduce((m, d) => ({ ...m, ...d }), {});
  assert.deepEqual([s.on, s.alsoNeeds.gamePlacesOn, s.lastRequest!.emptyPlaces, s.lastRequest!.asked, s.lastRequest!.answeredAndOpen, s.held.onBothSides], [true, true, 20, 2, 2, 2]);
  assert.ok(ages["nhl-spread-before|kalshi|on"].bins[0] === 2 && ages["nhl-spread-before|kalshi|on"].looks === 2);
  // Off again: the prices are gone, and the card step is back to the stored one.
  await mine.setGradingPlaces(on.sql, false);
  assert.equal((await on.sql.query("select 1 from kv where key = $1", [mine.GRADING_KEY])).length, 0);
  assert.equal((await games.withGameAnswers(on.sql, [{ venue: "kalshi", id: on.ids[0], bid: 0.1, ask: 0.2, bidSize: null, askSize: null, priceAt: iso(now) } as unknown as CardIn], later))[0].bid, 0.1);
});

test("no place left, no grading request, a refusal, or the older switch off: nothing is asked for", async () => {
  const now = Date.now(), none = (r: Awaited<ReturnType<typeof run>>) => r.sent.every((x) => !x.names.some((n) => n.startsWith("KXNHL")));
  assert.ok(none(await run(true, now, 100)), "a full request");
  assert.ok(none(await run(true, now, 80)), "the second looks take what is left");
  const empty = await run(true, now, 0);
  assert.ok(none(empty) && !empty.sent.some((x) => x.what === "kalshi"));
  assert.ok(none(await run(true, now, 5, { gamesOff: true })));
  const refused = await run(true, now, 5, { refuse: true });
  assert.equal(refused.sent.filter((x) => x.what === "kalshi").length, 1);
  assert.equal((await mine.gradingPlacesStatus(refused.sql)).lastRequest, null);
});

test("a game bet that is over is passed over and written nowhere; one that nobody sells has no card", async () => {
  const now = Date.now(), over = await run(true, now, 5, { over: "x" });
  const s = await mine.gradingPlacesStatus(over.sql);
  assert.deepEqual([s.lastRequest!.asked, s.lastRequest!.answeredAndOpen], [2, 1]);
  assert.equal((await over.sql.query("select 1 from bet_results where id like 'KXNHL%' union all select 1 from bet_grade_checks where id like 'KXNHL%'")).length, 0);
  const kept = JSON.stringify(await over.sql.query("select value from kv where key = $1", [mine.GRADING_KEY]));
  assert.ok(!/finalized|settle|result|yes_/.test(kept));
  const one = await run(true, now, 5, { oneSided: "x" }), c = (await store.makeCards(one.sql, Date.now() + 2 * MIN)).counts!;
  assert.deepEqual([c.cards, c.none["nhl-spread-before"].noPrice], [{ "nhl-spread-before": 1 }, 1], "the other bet on the game has the card");
});

test("the coin reason listens and changes nothing; off, the older rule itself is used", async () => {
  const sql = await migratedDb(), places = coinPlaces({ kalshi: ["A", "B"], polymarket: [] });
  assert.equal(await mine.listenCoins(sql, places), null);
  const make = () => ({ why: "oldPrice" as const });
  assert.equal(await mine.coinReason(sql, make), make);
  await mine.setCoinReason(sql, true);
  const l = (await mine.listenCoins(sql, places))!;
  assert.deepEqual(l.places.fill("kalshi", ["OWN"]), ["A", "B"]);
  l.places.hear("kalshi", "A", { bid: 0.4, ask: null, bidSize: 5, askSize: null });
  l.places.hear("kalshi", "B", { bid: null, ask: 0.4, bidSize: null, askSize: 5 });
  l.places.hear("kalshi", "B", { bid: 0.3, ask: 0.4, bidSize: 5, askSize: 5 });
  l.places.hear("kalshi", "OWN", { bid: null, ask: null, bidSize: null, askSize: null });
  await l.keep();
  assert.deepEqual([Object.keys(places.quotes), places.asked.kalshi], [["kalshi|B"], 2], "the coin places keep what they always did");
  const x = (id: string) => ({ venue: "kalshi", id, priceAt: null }) as never, say = await mine.coinReason(sql, make), now = Date.now();
  assert.deepEqual([say(x("A"), now), say(x("B"), now), say(x("OWN"), now)], [{ why: "noPrice" }, { why: "oldPrice" }, { why: "oldPrice" }]);
  assert.equal((await mine.gradingPlacesStatus(sql)).coinReason.lastRun!.noPriceOnBothSides, 1);
  await mine.setCoinReason(sql, false);
  assert.equal((await sql.query("select 1 from kv where key = $1", [mine.SAID_KEY])).length, 0);
});

/** The regular gap check with one pair and three coin bets, one of which nobody sells. */
async function check(on: boolean, now: number) {
  guard.forgetTurns(); guard.forgetRefusals();
  const sql = await migratedDb(), key = "will it happen by june|yes", real = globalThis.fetch, sent: string[] = [];
  for (const [venue, id, bid] of [["kalshi", "PAIR-K", 0.4], ["polymarket", "900", 0.46]] as const) await sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, seen_at) values ($1,$2,$2,'Will it happen by June?','Yes','Politics',$3,$3,$4,5000,9000,$5,'https://example.invalid/x',$6,0.07,$7)`, [venue, id, bid, bid + 0.01, iso(now + 1440 * HOUR), key, iso(now - 20 * MIN)]);
  const rows = Object.fromEntries(["A", "B", "C"].map((c) => [`kalshi|COIN-${c}`, [0.5, 0.4, 0.6, now + 12 * HOUR]]));
  await sql.query("insert into kv (key, value, at) values ('kpm158-coins', $1::jsonb, now()), ('cash-rate', '{\"rate\":0.04,\"asOf\":\"2026-11-30\"}'::jsonb, now())", [JSON.stringify({ at: iso(now), version: "coins-own-v1", coins: {}, rows, waiting: [], missed: 0, counts: {} })]);
  const { setCoinSwitch } = await import("../kpm158/live.server.ts");
  await coins.setPlacesSwitch(sql, true);
  await setCoinSwitch(sql, "record", true);
  await setCoinSwitch(sql, "show", true);
  if (on) await mine.setCoinReason(sql, true);
  globalThis.fetch = (async (input: unknown) => {
    const url = new URL(String(input)), names = url.searchParams.get("tickers")?.split(",") ?? [];
    sent.push(`${url.hostname} ${names.join(" ")}`);
    return Response.json(names.length ? { markets: names.map((ticker) => ({ ticker, status: "active", yes_bid_dollars: "0.4000", yes_ask_dollars: ticker === "COIN-B" ? "" : "0.4100", yes_bid_size_fp: "300", yes_ask_size_fp: "400", close_time: "2027-06-30T00:00:00Z" })) } : []);
  }) as typeof fetch;
  try { await watchGaps(sql); } finally { globalThis.fetch = real; guard.forgetTurns(); guard.forgetRefusals(); }
  return { sql, sent };
}
test("the gap check with the coin reason on or off: the same requests and tables; the bet nobody sells is known as that", async () => {
  const now = Date.now();
  await check(false, now); // the made-up series' fee is asked once a process
  const off = await check(false, now), on = await check(true, now);
  assert.ok(on.sent.some((x) => x.includes("COIN-B")));
  assert.deepEqual(on.sent, off.sent);
  assert.deepEqual(await everything(on.sql), await everything(off.sql));
  assert.equal((await mine.gradingPlacesStatus(on.sql)).coinReason.lastRun!.noPriceOnBothSides, 1);
});
