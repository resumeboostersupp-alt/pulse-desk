// kpm186 (register 2027-01-01-kpm186-game-bet-places) against an in-memory Postgres and made-up exchanges: with its switch on, and the
// older places on in both runs, the regular gap check sends the same requests and leaves every table, list and kept value as with
// the switch off; the hockey cards then get a size. No real request is made.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";

aliasImports();
const { watchGaps, betGaps } = await import("../bets.server.ts"), places = await import("./places.server.ts"), coins = await import("../card3/places.server.ts");
const store = await import("../kpm157/store.server.ts"), { cardFunnel } = await import("./funnel.server.ts");
const { setCoinSwitch } = await import("../kpm158/live.server.ts"), guard = await import("../bets-guard.ts");
const { newestAll, newestReads } = await import("../bets-board.server.ts");
const HOUR = 3600_000, iso = (t: number) => new Date(t).toISOString();

async function ready(now: number) {
  const sql = await migratedDb();
  const bet = (venue: string, id: string, event: string, outcome: string, bid: number, ask: number, key: string, hours: number, ev = id) => sql.query(
    `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, match_key, fee_rate, seen_at) values ($1,$2,$3,$4,$5,'Politics',$6,$7,$8,5000,9000,$9,'https://example.invalid/x',$10,0.07,$11)`,
    [venue, id, ev, event, outcome, (bid + ask) / 2, bid, ask, iso(now + hours * HOUR), key, iso(now - 20 * 60_000)]);
  await bet("kalshi", "PAIR-K", "Will it happen by June?", "Yes", 0.4, 0.41, "will it happen by june|yes", 24 * 60);
  await bet("polymarket", "900", "Will it happen by June?", "Yes", 0.46, 0.47, "will it happen by june|yes", 24 * 60);
  await bet("kalshi", "RUNG-90", "How high?", "Above 90", 0.3, 0.32, "", 24 * 60, "HIGH");
  await bet("kalshi", "RUNG-100", "How high?", "Above 100", 0.38, 0.4, "", 24 * 60, "HIGH");
  // Coin bets: our own chance covers them; the lists read them three hours ago, Polymarket's with no size.
  const rows: Record<string, number[]> = {};
  for (let i = 0; i < 90; i += 1) rows[`kalshi|COIN-${i}`] = [0.05 + i / 100, 0, 1, now + 12 * HOUR];
  for (let i = 0; i < 60; i += 1) rows[`polymarket|${1000 + i}`] = [0.2 + i / 100, 0, 1, now + 12 * HOUR];
  rows["kalshi|SOON"] = [0.5, 0.4, 0.6, now + 6 * HOUR];
  rows["kalshi|LATER"] = [0.5, 0.4, 0.6, now + 30 * HOUR];
  await sql.query("insert into kv (key, value, at) values ('kpm158-coins', $1::jsonb, now()), ('cash-rate', '{\"rate\":0.04,\"asOf\":\"2026-11-30\"}'::jsonb, now())", [JSON.stringify({ at: iso(now), version: "coins-own-v1", coins: {}, rows, waiting: [], missed: 0, counts: {} })]);
  // Hockey: spreads on both exchanges on a game three hours ahead; Polymarket's listing has no size, Kalshi's price is old.
  const startsAt = iso(now + 3 * HOUR), day = new Date(startsAt).toLocaleDateString("en-CA", { timeZone: "America/New_York" }), month = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][Number(day.slice(5, 7)) - 1];
  const kalshiId = `KXNHLSPREAD-${day.slice(2, 4)}${month}${day.slice(8)}BOSFLA-FLA1`;
  await bet("kalshi", kalshiId, "Boston at Florida: Spread", "Florida wins by over 1.5 goals", 0.39, 0.4, "", 480, "NHL-E");
  await bet("polymarket", "7001", "Bruins vs. Panthers: Spread: Panthers (-1.5)", "Panthers", 0.39, 0.4, "", 480, "NHL-P");
  await sql.query(`update bets set category = 'Sports', other = case venue when 'polymarket' then 'Bruins' else '' end, url = case venue when 'polymarket' then $2 else url end, seen_at = case venue when 'kalshi' then $3::timestamptz else seen_at end where id = any($1::text[])`, [[kalshiId, "7001"], `https://example.invalid/event/nhl-bos-fla-${day}`, iso(now - 100 * 60_000)]);
  const g = { league: "NHL" as const, day, home: "FLA", away: "BOS", startsAt, homeNames: { place: "Florida", common: "Panthers", abbrev: "FLA" }, awayNames: { place: "Boston", common: "Bruins", abbrev: "BOS" } };
  await sql.query("insert into kv (key, value, at) values ('algo29-switch', '{\"record\":true,\"show\":true}'::jsonb, now()), ('algo29-lines', $1::jsonb, now())", [JSON.stringify({ at: iso(now), games: [{ g, pre: true, home: null, away: null, homeName: "Panthers", awayName: "Bruins", clock: "", scoreAt: null, why: null, passed: ["spread"] }], lines: { [`kalshi|${kalshiId}`]: [0, "spread", 0.6], "polymarket|7001": [0, "spread", 0.6] } })]);
  await store.setCardSwitch(sql, true);
  await coins.setPlacesSwitch(sql, true);
  await setCoinSwitch(sql, "record", true);
  await setCoinSwitch(sql, "show", true);
  return sql;
}

/** Made-up exchanges: every name asked for is open; what was asked is written down. */
function exchanges(refusePolymarket = false) {
  const sent: Array<{ what: string; names: string[] }> = [];
  const quote: Record<string, [number, number]> = { "PAIR-K": [0.4, 0.41], "900": [0.46, 0.47], "RUNG-90": [0.3, 0.32], "RUNG-100": [0.38, 0.4], "7001": [0.39, 0.4] };
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fake = async (input: unknown, init?: { body?: unknown }): Promise<Response> => {
    const url = new URL(String(input)), at = `${url.hostname}${url.pathname}`;
    if (url.searchParams.has("tickers")) {
      const names = url.searchParams.get("tickers")!.split(",");
      sent.push({ what: "kalshi list", names });
      return answer({ markets: names.map((ticker) => { const [bid, ask] = quote[ticker] ?? (ticker.startsWith("KXNHL") ? [0.39, 0.4] : [0.5, 0.52]); return { ticker, status: "active", yes_bid_dollars: String(bid), yes_ask_dollars: String(ask), yes_bid_size_fp: "300", yes_ask_size_fp: "400", rules_primary: "It resolves to Yes if it happens by June.", close_time: "2027-06-30T00:00:00Z" }; }) });
    }
    if (url.searchParams.has("id")) {
      const names = url.searchParams.getAll("id");
      sent.push({ what: "polymarket list", names });
      if (refusePolymarket) return answer({}, 403);
      return answer(names.map((id) => { const [bid, ask] = quote[id] ?? [0.5, 0.52]; return { id, active: true, closed: false, bestBid: bid, bestAsk: ask, clobTokenIds: JSON.stringify([`T${id}`, `N${id}`]), description: "It resolves to Yes if it happens by June.", endDate: "2027-06-30T00:00:00Z", feesEnabled: false }; }));
    }
    if (at.endsWith("/books")) {
      const names = (JSON.parse(String(init?.body)) as Array<{ token_id: string }>).map((x) => x.token_id);
      sent.push({ what: "books", names });
      return answer(names.map((t) => { const [bid, ask] = quote[t.slice(1)] ?? [0.5, 0.52]; return { asset_id: t, bids: [{ price: String(bid), size: "700" }], asks: [{ price: String(ask), size: "800" }] }; }));
    }
    sent.push({ what: at.replace(/PAIR-K.*/, "PAIR-K"), names: [] });
    return answer({});
  };
  return { sent, fake: fake as unknown as typeof fetch };
}

/** `on`: this part's switch, on before the card step that keeps the names, half an hour before the check as on the site. */
async function run(on: boolean, now: number, opts: { refuse?: boolean; empty?: boolean; visitor?: boolean } = {}) {
  guard.forgetTurns(); guard.forgetRefusals();
  const sql = await ready(now), real = globalThis.fetch, { sent, fake } = exchanges(opts.refuse);
  if (on) await places.setGamePlaces(sql, true);
  const first = (await store.makeCards(sql, now)).counts!;
  if (opts.empty) await sql.query("delete from bets");
  globalThis.fetch = fake;
  try {
    const note = opts.visitor ? String((await betGaps(sql)).liveChecked) : await watchGaps(sql);
    return { sql, sent, note, first };
  } finally {
    globalThis.fetch = real;
    guard.forgetTurns(); guard.forgetRefusals();
  }
}
const MINE = ["kpm186-game-places-switch", "kpm186-game-quotes", "kpm186-names-hockey", "kpm186-names-basketball", "kpm186-names-odds"];
/** Every row of every table, moments left out, this part's own values apart. */
async function everything(sql: Sql) {
  const out: Record<string, string> = {};
  for (const { t } of (await sql.query("select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")) as unknown as Array<{ t: string }>) {
    const rows = (await sql.query(`select * from "${t}" order by 1`)) as unknown as Array<Record<string, unknown>>, kept = t === "kv" ? rows.filter((r) => !MINE.includes(String(r.key))) : rows;
    if (kept.length) out[t] = JSON.stringify(kept).replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|\+00)?/g, "T").replace(/"\d{13}":/g, '"T":').replace(/"(minutes|years|yearly|days|cash|age)":[\d.e-]+/g, '"$1":0');
  }
  return out;
}

test("on or off: the same requests in the same order, the older names first, every table and list the same; then the cards have a size", async () => {
  const now = Date.now();
  await run(false, now); // Kalshi's fee for the made-up series is asked once a process: here, before the two that are compared
  const off = await run(false, now), on = await run(true, now);
  assert.match(off.note, /^gaps: [1-9]\d* open/);
  assert.equal(on.note, off.note);
  assert.deepEqual(on.sent.map((x) => x.what), off.sent.map((x) => x.what), "not one request more");
  let more = 0;
  for (const [i, x] of on.sent.entries()) {
    assert.ok(x.names.length <= 100 && x.names.length === new Set(x.names).size);
    const older = off.sent[i].names;
    assert.deepEqual(x.names.slice(0, older.length), older, "the older names first, all of them");
    more += x.names.length - older.length;
  }
  assert.equal(more, 3, "one Kalshi name, one Polymarket name and its book");
  assert.deepEqual(await everything(on.sql), await everything(off.sql));
  for (const read of [newestAll, newestReads]) assert.deepEqual([...(await read(on.sql))], [...(await read(off.sql))].map(([k, v]) => [k, v]), "no list and no record sees the added prices");
  const status = await places.gamePlacesStatus(on.sql);
  // The age is counted from the real clock: a slow machine may be minutes into this test, so only that it is a whole number is checked.
  assert.ok(Number.isInteger(status.names.hockey!.minutesOld) && status.names.hockey!.minutesOld! >= 0);
  assert.deepEqual([{ ...status.names.hockey, minutesOld: null }, status.lastRun!.asked, status.lastRun!.prices, status.lastRun!.withBothSizes].map((x) => JSON.stringify(x)), [JSON.stringify({ minutesOld: null, kalshi: 1, polymarket: 1, aCardButForSizeOrAge: 2 }), '{"kalshi":1,"polymarket":1}', '{"kalshi":1,"polymarket":1}', "2"]);
  assert.equal((await places.gamePlacesStatus(off.sql)).lastRun, null);

  // The next card step: off, both fall out (too few shares known, old price); on, one card for the one game.
  const later = Date.now() + 27 * 60_000, a = (await store.makeCards(off.sql, later)).counts!, b = (await store.makeCards(on.sql, later)).counts!;
  assert.deepEqual([on.first.cards, on.first.none["nhl-spread-before"].thin, on.first.none["nhl-spread-before"].oldPrice], [{}, 1, 1]);
  assert.deepEqual([a.cards, b.cards, b.programsDiffer, b.written], [{}, { "nhl-spread-before": 1 }, 0, { card: 1 }]);
  const view = (await store.cardsView(on.sql, later))!;
  assert.deepEqual(view.cards.map((c) => c.state), ["PRACTICE ONLY"]);
  // Off again: every value of this part but the switch is gone.
  await places.setGamePlaces(on.sql, false);
  assert.deepEqual(((await on.sql.query("select key from kv where key like 'kpm186%'")) as unknown as Array<{ key: string }>).map((r) => r.key), [places.GAME_SWITCH]);
});

test("no request of the check, no game bet read; a refusal ends it as before; a visitor's own check adds nothing", async () => {
  const now = Date.now(), none = await run(true, now, { empty: true });
  assert.deepEqual([none.sent.length, (await places.gamePlacesStatus(none.sql)).lastRun!.asked], [0, { kalshi: 0, polymarket: 0 }]);
  const off = await run(false, now, { refuse: true }), on = await run(true, now, { refuse: true });
  assert.deepEqual(on.sent.map((x) => x.what), off.sent.map((x) => x.what));
  assert.equal((await places.gamePlacesStatus(on.sql)).lastRun!.prices.polymarket, 0);
  const visitor = await run(true, now, { visitor: true });
  assert.ok(visitor.sent.every((x) => !x.names.some((n) => n.includes("7001") || n.startsWith("KXNHL"))));
});

test("the funnel: counts for one look, and nothing is written", async () => {
  const now = Date.now(), sql = await ready(now), before = await everything(sql), f = await cardFunnel(sql, now);
  assert.deepEqual(await everything(sql), before);
  const row = (venue: string) => f.look.find((r) => r.venue === venue && r.kind === "hockey, before the game")!;
  assert.deepEqual([row("polymarket").listed, row("polymarket").read, row("polymarket").chances, row("polymarket").priceFresh, row("polymarket").sizeKnown, row("polymarket").butForTheSize], [1, 1, 1, 1, 0, 1]);
  assert.deepEqual([row("kalshi").listed, row("kalshi").priceOnBothSides, row("kalshi").priceFresh, row("kalshi").butForTheAge], [1, 1, 0, 1]);
  assert.ok(f.look.some((r) => r.kind.startsWith("Bitcoin")) && f.days.length === 0);
});
