// kpm171: the list refresh run against a made-up exchange with the log off and on. First of all: the stored list is the same either way.
// In-memory Postgres with every migration; times are relative to the test's own clock. No network.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Sql } from "../db.ts";

aliasImports();
const { refreshBets } = await import("../bets.server.ts");
const { forgetRefusals, forgetTurns } = await import("../bets-guard.ts");
const { countRun, goneCheck, goneCounts, goneFacts, setGone, LOG_SWITCH, RUNS_KEY } = await import("./gone.server.ts");
const { coinCounts } = await import("./coins.server.ts");
const { gameCounts } = await import("./games.server.ts");
const H = 3600_000, ago = (h: number) => new Date(Date.now() - h * H).toISOString();
const later = (h: number) => ago(-h);

const market = (ticker: string, status = "active") => ({ ticker, status, yes_sub_title: ticker, yes_bid_dollars: "0.40", yes_ask_dollars: "0.42", last_price_dollars: "0.41", volume_fp: "900", volume_24h_fp: "50", close_time: later(100) });
const poly = (id: string) => ({ id, question: id, outcomes: '["Yes","No"]', outcomePrices: '["0.41","0.59"]', bestBid: 0.4, bestAsk: 0.42, volumeNum: 900, volume24hr: 50, endDate: later(100), closed: false, active: true });
async function refresh(sql: Sql) {
  const real = globalThis.fetch, asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url.replace(/id=\d+/g, "id="));
    const body = url.includes("/events?status=open") ? { cursor: "", events: [{ event_ticker: "KA", series_ticker: "KA", title: "Who wins A", category: "Politics", markets: [market("KA-1"), market("KA-2"), market("KA-3", "finalized")] }] }
      : url.includes("gamma-api.polymarket.com/events") ? (url.includes("offset=0") ? [{ id: "70", title: "Who wins P", tags: [{ label: "Politics" }], markets: [poly("701")] }] : [])
        : url.includes("gamma-api.polymarket.com/markets") ? [{ id: "801", closed: true, active: true }, { id: "802", closed: false, active: true }] : null;
    return body ? Response.json(body) : new Response("no", { status: 404 });
  }) as typeof fetch;
  forgetRefusals();
  forgetTurns();
  try { return { note: await refreshBets(sql, true, Date.now() + 60_000), asked }; } finally { globalThis.fetch = real; }
}
const put = (sql: Sql, venue: string, id: string, event: string, category: string, seen: number, closes: number, traded = 50) =>
  sql.query("insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, seen_at) values ($1, $2, $3, $3, $2, $4, 0.41, 0.4, 0.42, $5, 900, $6, $7)", [venue, id, event, category, traded, later(closes), ago(seen)]);
async function stored(): Promise<Sql> {
  const sql = await migratedDb();
  await put(sql, "kalshi", "KA-3", "KA", "Politics", 1.2, 100);
  await put(sql, "kalshi", "KB-1", "KB", "Weather", 5, 100);
  await put(sql, "polymarket", "702", "70", "Culture", 1.2, 100);
  await put(sql, "polymarket", "703", "70", "Culture", 1.2, 100, 0);
  await put(sql, "polymarket", "801", "80", "Sports", 5, -40);
  await put(sql, "polymarket", "802", "80", "Sports", 5, -40);
  await put(sql, "polymarket", "901", "90", "Economy", 50, 100);
  for (const [v, id] of [["kalshi", "KA-3"], ["polymarket", "702"], ["polymarket", "701"]]) await sql.query("insert into bet_snaps (venue, id, at, price, bid, ask) values ($1, $2, $3, 0.41, 0.4, 0.42)", [v, id, ago(1.2)]);
  return sql;
}
const listed = async (sql: Sql) => ((await sql.query("select venue || '|' || id as k from bets order by 1")) as Array<{ k: string }>).map((r) => r.k);

test("the refresh takes off the same listings and asks the same requests with the log off and on; on, each has its door", async () => {
  const off = await stored(), a = await refresh(off);
  assert.deepEqual(await off.query("select * from listings_gone"), [], "off: nothing is written down");
  assert.equal(await goneCheck(off), null);
  const on = await stored();
  assert.equal((await setGone(on, "controls", true)).ok, false, "the log first");
  assert.equal((await setGone(on, "log", true)).ok, true);
  const b = await refresh(on);
  assert.deepEqual(await listed(on), await listed(off));
  assert.deepEqual(await listed(on), ["kalshi|KA-1", "kalshi|KA-2", "polymarket|701", "polymarket|802"]);
  assert.deepEqual(b.asked, a.asked, "no request added");
  const taken = (s: string) => /(\d+) closed bets taken off/.exec(s)?.[1];
  assert.equal(taken(b.note), taken(a.note));
  const rows = (await on.query("select id, door, subject, times from listings_gone order by id")) as Array<Record<string, unknown>>;
  // 703 had no trade in the last day, so it is not written down.
  assert.deepEqual(rows.map((r) => [r.id, r.door, r.subject, r.times]), [["702", "event read again", "Culture", 1], ["801", "exchange says closed", "Sports", 1], ["901", "two days unread", "Economy", 1], ["KA-3", "event read again", "Politics", 1], ["KB-1", "end of a pass", "Weather", 1]]);
  const [k] = (await on.query("select value from kv where key = $1", [RUNS_KEY])) as Array<{ value: unknown }>, runs = typeof k.value === "string" ? JSON.parse(k.value) : k.value;
  assert.equal(runs.length, 1);
  assert.deepEqual([runs[0].shares.kalshi.gone, runs[0].shares.polymarket], [1, { read: 2, gone: 1, ahead: 2, early: 1, noLog: 0 }]);
  assert.equal((await goneCheck(on))!.ok, true, "far too few listings to judge");
});

test("a listing that comes back is counted, leaving again raises its count, and old rows go", async () => {
  const sql = await stored();
  await setGone(sql, "log", true);
  await refresh(sql);
  await put(sql, "polymarket", "702", "70", "Culture", 0.1, 100);
  const c = await goneCounts(sql);
  assert.deepEqual("back" in c ? c.back : null, { logged: 5, back: 1 });
  await sql.query("update bets set seen_at = $1 where id = '702'", [ago(1)]);
  await refresh(sql);
  assert.deepEqual(await sql.query("select times from listings_gone where id = '702'"), [{ times: 2 }]);
  await sql.query("update listings_gone set left_at = $1 where id = '901'", [ago(80)]);
  await countRun(sql, { on: true, since: ago(90) });
  assert.deepEqual(await sql.query("select id from listings_gone where id = '901'"), []);
});

test("the alarm on 300 made-up listings, and a missing log row counts against us", async () => {
  const sql = await migratedDb();
  await setGone(sql, "log", true);
  await sql.query("update kv set value = $1::jsonb where key = $2", [JSON.stringify({ on: true, since: ago(9) }), LOG_SWITCH]);
  await sql.query("insert into bet_snaps (venue, id, at, price, bid, ask) select 'kalshi', 'X-' || n, $1::timestamptz, 0.4, 0.39, 0.41 from generate_series(1, 300) n", [ago(1.2)]);
  await sql.query("insert into bets (venue, id, event_id, event, outcome, category, closes_at, seen_at) select 'kalshi', 'X-' || n, 'X', 'X', '', 'Politics', $1::timestamptz, $2::timestamptz from generate_series(1, 285) n", [later(50), ago(1.2)]);
  await countRun(sql, { on: true, since: ago(9) });
  assert.equal((await goneCheck(sql))!.level, "green", "15 of 300 is the limit itself");
  await sql.query("delete from bets where id = 'X-1'");
  await countRun(sql, { on: true, since: ago(9) });
  const c = await goneCheck(sql);
  assert.deepEqual([c!.ok, c!.level], [false, "amber"]);
  assert.match(c!.text, /of Kalshi's left before their close/);
  assert.equal((await goneCheck(sql, Date.now() + 4 * H))!.ok, false, "a count that stopped is amber too");
  assert.deepEqual((await goneCounts(sql)).goneAfter, [{ hours: 1, venue: "kalshi", read: 300, gone: 16 }]);
});

test("the log's facts are handed out only while the second switch is on", async () => {
  const sql = await stored();
  await setGone(sql, "log", true);
  await refresh(sql);
  assert.equal(await goneFacts(sql), null);
  assert.equal((await setGone(sql, "controls", true)).ok, true);
  const f = (await (await goneFacts(sql))!("polymarket", ["702", "701", "KB-1"]));
  assert.deepEqual([...f.keys()], ["702"]);
  assert.deepEqual([f.get("702")!.event, f.get("702")!.subject], ["70", "Culture"]);
});

test("coins: hours, ages by store and what is written, with no price given out", async () => {
  const sql = await migratedDb(), now = Date.now(), end = now + 13 * H, far = now + 18 * H;
  assert.deepEqual(await coinCounts(sql, now), { note: "the coin step has kept nothing yet" });
  const rows = { "kalshi|A": [0.4371, 0.4, 0.5, end], "kalshi|B": [0.4371, 0.4, 0.5, end], "kalshi|C": [0.4371, 0.4, 0.5, end], "kalshi|GONE": [0.4371, 0.4, 0.5, end], "kalshi|LATER": [0.4371, 0.4, 0.5, far], "polymarket|9": [0.4371, 0.4, 0.5, now - H] };
  await sql.query("insert into kv (key, value, at) values ('kpm158-coins', $1::jsonb, now())", [JSON.stringify({ at: ago(0.2), missed: 7, rows })]);
  await put(sql, "kalshi", "A", "E", "Crypto", 0.2, 13);
  await put(sql, "kalshi", "B", "E", "Crypto", 3, 13);
  await put(sql, "kalshi", "C", "E", "Crypto", 3, 13);
  await sql.query("insert into kv (key, value, at) values ('card3-coin-quotes', $1::jsonb, now())", [JSON.stringify({ v: 1, at: ago(0.3), wanted: {}, asked: {}, quotes: { "kalshi|B": { at: ago(0.3), price: 0.4242, bid: 0.41, ask: 0.43 } } })]);
  const c = await coinCounts(sql, now) as unknown as Record<string, { now: unknown; hours: unknown }>;
  assert.deepEqual(c.kalshi.now, { questions: 4, written: 0, priceYoungEnough: 1, onlyAnotherStoreHasOne: 1, tooOldEverywhere: 1, notListed: 1 });
  assert.deepEqual(c.kalshi.hours, { "before its hours": 1, "in its hours": 4, "after its hours": 0, settled: 0 });
  assert.doesNotMatch(JSON.stringify(c), /0\.4371|0\.4242|0\.41/);
});

test("games: the league and the day come from the ticker; a miss is no read", async () => {
  const sql = await migratedDb(), now = Date.parse("2027-01-12T12:00:00Z");
  for (const e of ["KXNHLGAME-27JAN10BOSNYR", "KXNBAGAME-27JAN11BOSNYK", "KXNBAGAME-27JAN13LALDEN", "KXNBAGAME-27JAN09LALDEN#miss1", "KXCPI-27JAN"]) await sql.query("insert into outside_seen (venue, event_id, day) values ('kalshi', $1, '2027-01-12')", [e]);
  const g = await gameCounts(sql, now);
  assert.deepEqual(g.byDay, { "2027-01-12": { questions: 4, games: 3, over: 1 } });
  assert.equal(g.kalshiQuestionsAskedInSevenDays.NHL.over, 1);
  assert.equal(g.kalshiQuestionsAskedInSevenDays.NBA["still to come"], 1);
});
