// The market board, event view and resolved list against an in-memory Postgres (PGLite) with every migration applied,
// the refresh storing the new columns, and the query plans on the existing indexes. Fake exchange answers; no network.
//   node --experimental-strip-types --test src/lib/bets-board.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";

aliasImports();
const { marketBoard, eventView, resolvedRecent, marketExtras, polymarketClosed, polymarketBigTrades, BOARD_SQL, EVENT_SQL, RESOLVED_SQL, MODELLED_SQL } = await import("./bets-board.server.ts");
const { refreshBets } = await import("./bets.server.ts");
const { forgetRefusals, forgetTurns } = await import("./bets-guard.ts");

const soon = (h: number) => new Date(Date.now() + h * 3600000).toISOString();

type Answer = { status: number; body: unknown };
/** Replaces fetch for the length of one test: the first key found in the URL answers; anything else is a 404. */
function fakeFetch(answers: Record<string, Answer>, seen: string[] = []) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    const key = Object.keys(answers).find((k) => url.includes(k));
    const a = key ? answers[key] : { status: 404, body: null };
    return new Response(a.body == null ? "" : JSON.stringify(a.body), { status: a.status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return () => {
    globalThis.fetch = real;
  };
}

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  const bet = (venue: string, id: string, eventId: string, event: string, outcome: string, o: Record<string, unknown> = {}) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, change_day, change_hour, listed_at, open_interest, bid_size, ask_size, fee_rate, settles)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $11, 'https://x', $12, '', $13, $14, $15, $16, $17, $18, $19, $20, '')`,
      [venue, id, eventId, event, outcome, o.category ?? "Economics", o.price ?? 0.5, o.bid ?? 0.49, o.ask ?? 0.51, o.vol ?? 1000, o.closes ?? soon(72), o.exclusive ?? false, o.key ?? "", o.change ?? null, o.hour ?? null, o.listed ?? null, o.oi ?? null, o.bidSize ?? null, o.askSize ?? null, o.fee ?? null],
    );
  await bet("kalshi", "KXFED-26DEC-T4", "KXFED-26DEC", "Fed decision in December?", "Cut 25bps", { price: 0.41, bid: 0.4, ask: 0.42, vol: 50000, key: "cut december fed", change: -0.08, oi: 12000, listed: soon(-10) });
  await bet("polymarket", "111", "PE1", "Fed decision in December?", "Cut 25bps", { price: 0.48, bid: 0.47, ask: 0.49, vol: 90000, key: "cut december fed", fee: 0, category: "Economy", hour: 0.01 });
  await bet("kalshi", "KXHIGH-A", "KXHIGH-7", "Highest temperature in Chicago on Dec 7?", "40-41", { category: "Climate and Weather", price: 0.5, bid: 0.48, ask: 0.5, exclusive: true, closes: soon(10), vol: 300 });
  await bet("kalshi", "KXHIGH-B", "KXHIGH-7", "Highest temperature in Chicago on Dec 7?", "42-43", { category: "Climate and Weather", price: 0.3, bid: 0.28, ask: 0.3, exclusive: true, closes: soon(10), vol: 300 });
  await bet("kalshi", "KXHIGH-C", "KXHIGH-7", "Highest temperature in Chicago on Dec 7?", "44 or above", { category: "Climate and Weather", price: 0.1, bid: 0.08, ask: 0.1, exclusive: true, closes: soon(10), vol: 300 });
  await bet("kalshi", "KXOLD", "KXOLD-E", "Closed already?", "Yes", { closes: soon(-2) });
  return sql;
}

test("the board leads with movers, new, closing and most traded; subjects count; the matched market and its gap after fees ride along", async () => {
  const sql = await seeded();
  const b = await marketBoard(sql, { venue: "kalshi" });
  assert.equal(b.venue, "kalshi");
  assert.deepEqual(b.lead.movers.map((r) => r.id), ["KXFED-26DEC-T4"]);
  assert.deepEqual(b.lead.fresh.map((r) => r.id), ["KXFED-26DEC-T4"]);
  assert.deepEqual(b.lead.closing.map((r) => r.id).sort(), ["KXHIGH-A", "KXHIGH-B", "KXHIGH-C"]);
  assert.ok(!b.rows.some((r) => r.id === "KXOLD"), "a market past its close is not on the board");
  assert.equal(b.subjects.find((s) => s.subject === "Weather")?.n, 3);
  assert.equal(b.subjects.find((s) => s.subject === "Economy")?.filters.matched, 1);
  const fed = b.rows.find((r) => r.id === "KXFED-26DEC-T4")!;
  assert.equal(fed.other?.venue, "polymarket");
  assert.ok(fed.other?.afterFees != null);
  assert.equal(fed.openInterest, 12000);
  assert.ok(fed.cal, "a Kalshi price of 41¢ has an atlas band");
  assert.match(fed.cal!.source, /archive atlas/);
  assert.ok(fed.spreadAfterFees != null && fed.spreadAfterFees > (fed.spread as number));
  assert.equal(b.picks.rows.length, 0, "no test has passed, so nothing is picked");
  assert.ok(b.picks.tests.length >= 2);
  const weather = await marketBoard(sql, { venue: "kalshi", subject: "Weather", filter: "closing" });
  assert.equal(weather.total, 3);
  const poly = await marketBoard(sql, { venue: "polymarket" });
  assert.equal(poly.rows[0].changeHour, 0.01);
  assert.match(poly.rows[0].cal?.source ?? "", /accuracy-audit/);
});

test("an event shows every market, a stacked bar and the sum check with its time", async () => {
  const sql = await seeded();
  const v = (await eventView(sql, "kalshi", "KXHIGH-7"))!;
  assert.equal(v.outcomes.length, 3);
  assert.equal(v.exclusive, true);
  assert.equal(v.stack.length, 3);
  // asks 50 + 30 + 10 = 90¢; fees 2 + 2 + 1 = 5¢.
  assert.equal(v.sum?.under, true);
  assert.ok(v.seenAt);
  assert.equal(await eventView(sql, "kalshi", "nope"), null);
  const single = (await eventView(sql, "kalshi", "KXFED-26DEC"))!;
  assert.equal(single.sum, null, "a lone market has no sum check");
});

test("resolved recently: the last mark at least a day before close against the result, with a Brier", async () => {
  const sql = await seeded();
  await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, category, closes_at) values
    ('kalshi', 'R1', current_date - 5, 0.8, 0.79, 0.81, '', now() - interval '2 days'),
    ('kalshi', 'R1', current_date - 3, 0.9, 0.89, 0.91, '', now() - interval '2 days'),
    ('kalshi', 'R1', current_date - 2, 0.99, 0.98, 1, '', now() - interval '2 days'),
    ('kalshi', 'R2', current_date - 4, 0.3, 0.29, 0.31, '', now() - interval '1 day'),
    ('kalshi', 'R3', current_date - 40, 0.3, 0.29, 0.31, '', now() - interval '30 days')`);
  await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', 'R1', true, now() - interval '1 day'), ('kalshi', 'R2', false, now()), ('kalshi', 'R3', true, now() - interval '20 days')`);
  const v = await resolvedRecent(sql, "kalshi", Date.now());
  assert.deepEqual(v.site.map((r) => [r.id, r.before, r.yes]).sort(), [["R1", 0.9, true], ["R2", 0.3, false]]);
  assert.equal(v.siteBrier.n, 2);
  assert.ok(Math.abs((v.siteBrier.score as number) - (0.01 + 0.09) / 2) < 1e-9);
  assert.deepEqual(v.exchange, []);
});

test("Polymarket's closed markets and largest trades go through the feed loader, two price reads at a time", async () => {
  const sql = await migratedDb();
  const now = Date.now();
  const closed = new Date(now - 3600000).toISOString();
  const seen: string[] = [];
  const restore = fakeFetch({
    "gamma-api.polymarket.com/markets?closed=true": { status: 200, body: [{ id: "5", question: "Will it?", closed: true, outcomes: '["Yes","No"]', outcomePrices: '["1","0"]', closedTime: closed, startDate: new Date(now - 10 * 86400000).toISOString(), clobTokenIds: '["5555555","6"]' }] },
    "prices-history": { status: 200, body: { history: [{ t: Math.floor((now - 3600000) / 1000) - 86400, p: 0.7 }] } },
    "data-api.polymarket.com/v2/trades": { status: 200, body: { data: [{ side: "BUY", size: 20000, price: 0.5, timestamp: Math.floor(now / 1000) - 60, title: "T", outcome: "Yes" }], pagination: { has_more: false } } },
  }, seen);
  try {
    const c = await polymarketClosed(sql, { now });
    assert.deepEqual(c.data?.map((r) => [r.id, r.before, r.yes]), [["5", 0.7, true]]);
    const again = await polymarketClosed(sql, { now: now + 60000 });
    assert.equal(again.data?.length, 1);
    assert.equal(seen.filter((u) => u.includes("closed=true")).length, 1, "kept an hour in kv");
    const t = await polymarketBigTrades(sql, { now });
    assert.equal(t.data?.trades[0].usd, 10000);
  } finally {
    restore();
  }
});

test("opening a Kalshi market reads the book, the series and the candles through the paced reader, and keeps it five minutes", async () => {
  const sql = await seeded();
  forgetRefusals();
  forgetTurns();
  const seen: string[] = [];
  const restore = fakeFetch({
    "/markets/KXFED-26DEC-T4/orderbook": { status: 200, body: { orderbook_fp: { yes_dollars: [["0.40", "100"]], no_dollars: [["0.58", "50"]] } } },
    "/candlesticks": { status: 200, body: { candlesticks: [{ end_period_ts: 1, yes_bid: { close_dollars: "0.40" }, yes_ask: { close_dollars: "0.42" } }, { end_period_ts: 2, yes_bid: { close_dollars: "0.41" }, yes_ask: { close_dollars: "0.43" } }] } },
    "/markets/KXFED-26DEC-T4": { status: 200, body: { market: { ticker: "KXFED-26DEC-T4", rules_primary: "Resolves Yes if the Fed cuts.", open_interest_fp: "15000" } } },
    "/series/KXFED": { status: 200, body: { series: { settlement_sources: [{ name: "Federal Reserve", url: "https://www.federalreserve.gov" }] } } },
    "status=settled": { status: 200, body: { markets: [{ ticker: "KXFED-25NOV-T4", title: "Fed in November", result: "no", close_time: "2026-11-07T19:00:00Z", last_price_dollars: "0.02" }] } },
  }, seen);
  try {
    const x = await marketExtras(sql, "kalshi", "KXFED-26DEC-T4");
    assert.equal(x.openInterest, 15000);
    assert.equal(x.rules, "Resolves Yes if the Fed cuts.");
    assert.deepEqual(x.depth?.asks.map((l) => l.price), [0.42]);
    assert.deepEqual(x.feeCents?.[0], { contracts: 1, cents: 2 });
    assert.equal(x.series[0].result, "no");
    assert.equal(x.sources[0].name, "Federal Reserve");
    assert.ok(x.history.length >= 1);
    const n = seen.length;
    await marketExtras(sql, "kalshi", "KXFED-26DEC-T4");
    assert.equal(seen.length, n, "a second opening inside five minutes asks nothing");
  } finally {
    restore();
  }
});

test("the refresh stores the opening time, the hour's move and the open interest", async () => {
  const sql = await migratedDb();
  forgetRefusals();
  forgetTurns();
  const restore = fakeFetch({
    "api.elections.kalshi.com/trade-api/v2/events": { status: 200, body: { cursor: "", events: [{ event_ticker: "KXA-1", series_ticker: "KXA", title: "A?", markets: [{ ticker: "KXA-1-Y", status: "active", yes_bid_dollars: "0.40", yes_ask_dollars: "0.42", volume_fp: "10", volume_24h_fp: "5", open_time: "2026-12-05T15:00:00Z", open_interest_fp: "77" }] }] } },
    "gamma-api.polymarket.com/events?closed=false&active=true&limit=50&offset=0": { status: 200, body: [{ id: 1, slug: "x", title: "Will X?", markets: [{ id: "9", question: "Will X?", outcomes: '["Yes","No"]', outcomePrices: '["0.3","0.7"]', bestBid: 0.29, bestAsk: 0.31, volumeNum: 5, startDate: "2026-12-06T00:00:00Z", oneHourPriceChange: 0.02 }] }] },
    "gamma-api.polymarket.com/events": { status: 200, body: [] },
  });
  try {
    await refreshBets(sql, true, Date.now() + 60000);
    const rows = (await sql.query(`select venue, id, listed_at, change_hour, open_interest from bets order by venue`)) as unknown as Array<{ venue: string; id: string; listed_at: Date | string; change_hour: number | null; open_interest: number | null }>;
    assert.equal(rows.length, 2);
    assert.equal(new Date(rows[0].listed_at).toISOString(), "2026-12-05T15:00:00.000Z");
    assert.equal(Number(rows[0].open_interest), 77);
    assert.equal(Number(rows[1].change_hour), 0.02);
  } finally {
    restore();
  }
});

test("the board, event and resolved queries run on existing indexes", async () => {
  const sql = await seeded();
  await sql.query("set enable_seqscan = off");
  const plan = async (text: string, params: unknown[] = []) => ((await sql.query(`explain ${text}`, params)) as unknown as Array<{ "QUERY PLAN": string }>).map((r) => r["QUERY PLAN"]).join("\n");
  assert.match(await plan(BOARD_SQL), /bets_volume|bets_seen/);
  assert.match(await plan(EVENT_SQL, ["kalshi", "KXHIGH-7"]), /bets_event|bets_pkey/);
  const resolved = await plan(RESOLVED_SQL, ["kalshi"]);
  assert.match(resolved, /bet_results_checked|bet_results_pkey/);
  assert.match(resolved, /bet_marks_pkey/);
  assert.match(await plan(MODELLED_SQL), /outside_marks_at/);
  for (const p of [await plan(BOARD_SQL), await plan(EVENT_SQL, ["kalshi", "KXHIGH-7"]), resolved]) assert.doesNotMatch(p, /Seq Scan on bets\b|Seq Scan on bet_marks|Seq Scan on bet_results/);
});
