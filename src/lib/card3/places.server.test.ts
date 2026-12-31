// card3 (register 2026-12-31-card3-coin-bet-places) against an in-memory Postgres and made-up exchanges: with the switch on, the
// regular gap check sends the same requests and leaves every table, list and kept value as with the switch off; one value of its
// own is new, and the coin cards read it. No real request is made.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";

aliasImports();
const { watchGaps, betGaps } = await import("../bets.server.ts"), places = await import("./places.server.ts");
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
  await setCoinSwitch(sql, "record", true);
  await setCoinSwitch(sql, "show", true);
  return sql;
}

/** Made-up exchanges: every name asked for is open; what was asked is written down. */
function exchanges(refusePolymarket = false) {
  const sent: Array<{ what: string; names: string[] }> = [];
  const quote: Record<string, [number, number]> = { "PAIR-K": [0.4, 0.41], "900": [0.46, 0.47], "RUNG-90": [0.3, 0.32], "RUNG-100": [0.38, 0.4] };
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fake = async (input: unknown, init?: { body?: unknown }): Promise<Response> => {
    const url = new URL(String(input)), at = `${url.hostname}${url.pathname}`;
    if (url.searchParams.has("tickers")) {
      const names = url.searchParams.get("tickers")!.split(",");
      sent.push({ what: "kalshi list", names });
      return answer({ markets: names.map((ticker) => { const [bid, ask] = quote[ticker] ?? [0.5, 0.52]; return { ticker, status: "active", yes_bid_dollars: String(bid), yes_ask_dollars: String(ask), yes_bid_size_fp: "300", yes_ask_size_fp: "400", rules_primary: "It resolves to Yes if it happens by June.", close_time: "2027-06-30T00:00:00Z" }; }) });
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

async function run(on: boolean, now: number, opts: { refuse?: boolean; empty?: boolean; visitor?: boolean } = {}) {
  guard.forgetTurns(); guard.forgetRefusals();
  const sql = await ready(now), real = globalThis.fetch, { sent, fake } = exchanges(opts.refuse);
  if (opts.empty) await sql.query("delete from bets");
  if (on) await places.setPlacesSwitch(sql, true);
  globalThis.fetch = fake;
  try {
    const note = opts.visitor ? String((await betGaps(sql)).liveChecked) : await watchGaps(sql);
    return { sql, sent, note };
  } finally {
    globalThis.fetch = real;
    guard.forgetTurns(); guard.forgetRefusals();
  }
}
/** Every row of every table, moments left out (the ten-minute label of the request count too: it can turn between two runs), this part's own two values apart. */
async function everything(sql: Sql) {
  const out: Record<string, string> = {};
  for (const { t } of (await sql.query("select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")) as unknown as Array<{ t: string }>) {
    const rows = (await sql.query(`select * from "${t}" order by 1`)) as unknown as Array<Record<string, unknown>>;
    const kept = t === "kv" ? rows.filter((r) => ![places.PLACES_SWITCH_KEY, places.COIN_QUOTES_KEY].includes(String(r.key))) : rows;
    if (kept.length) out[t] = JSON.stringify(kept).replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|\+00)?/g, "T").replace(/"\d{13}":/g, '"T":').replace(/"(minutes|years|yearly|days|cash|age)":[\d.e-]+/g, '"$1":0');
  }
  return out;
}

test("on or off: the same requests in the same order, every table and kept value the same, and one value of its own", async () => {
  const now = Date.now();
  await run(false, now); // Kalshi's fee for the made-up series is asked once a process: here, before the two that are compared
  const off = await run(false, now), on = await run(true, now);
  assert.match(off.note, /^gaps: [1-9]\d* open/);
  assert.equal(on.note, off.note);
  assert.deepEqual(on.sent.map((x) => x.what), off.sent.map((x) => x.what), "not one request more");
  assert.deepEqual(off.sent.slice(0, 4).map((x) => [x.what, x.names.length]), [["kalshi list", 2], ["kalshi list", 1], ["polymarket list", 1], ["books", 1]]);
  for (const [i, x] of on.sent.entries()) {
    assert.ok(x.names.length <= 100 && x.names.length === new Set(x.names).size);
    assert.deepEqual(x.names.slice(0, off.sent[i].names.length), off.sent[i].names, "the check's own names first, all of them");
  }
  // 90 open coin bets on Kalshi: each asked once, in the ladder request; 60 on Polymarket, sizes from the books request.
  assert.deepEqual(on.sent.slice(0, 4).map((x) => x.names.length), [92, 1, 61, 61]);
  assert.ok(!on.sent.some((x) => x.names.includes("SOON") || x.names.includes("LATER")), "outside 8 to 24 hours: not asked");
  assert.deepEqual(await everything(on.sql), await everything(off.sql));
  assert.ok(Object.keys(await everything(on.sql)).includes("gap_log"), "the gap record was written, and alike");
  for (const read of [newestAll, newestReads]) assert.deepEqual([...(await read(on.sql)).keys()], [...(await read(off.sql)).keys()], "no list and no record sees the added prices");
  const status = await places.placesStatus(on.sql);
  assert.deepEqual([status.lastRun!.asked, status.lastRun!.prices, status.lastRun!.withBothSizes], [{ kalshi: 90, polymarket: 60 }, { kalshi: 90, polymarket: 60 }, 150]);
  assert.equal((await places.placesStatus(off.sql)).lastRun, null);
  const mine = await places.withCoinQuotes(on.sql, new Map());
  assert.deepEqual([mine.get("polymarket|1000")!.bid, mine.get("polymarket|1000")!.askSize, mine.has("kalshi|PAIR-K")], [0.5, 800, false]);
  await places.setPlacesSwitch(on.sql, false);
  assert.equal((await places.withCoinQuotes(on.sql, new Map())).size, 0, "off takes the prices away");
});

test("no request of the check, no coin bet read; a refusal ends it as before; a visitor's own check adds nothing", async () => {
  const now = Date.now(), none = await run(true, now, { empty: true });
  assert.deepEqual([none.sent.length, (await places.placesStatus(none.sql)).lastRun!.asked], [0, { kalshi: 0, polymarket: 0 }]);
  const off = await run(false, now, { refuse: true }), on = await run(true, now, { refuse: true });
  assert.deepEqual(on.sent.map((x) => x.what), off.sent.map((x) => x.what));
  assert.equal((await places.placesStatus(on.sql)).lastRun!.prices.polymarket, 0);
  const visitor = await run(true, now, { visitor: true });
  assert.ok(visitor.sent.every((x) => x.names.length <= 2));
});
