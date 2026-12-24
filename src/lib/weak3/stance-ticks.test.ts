// weak3 (W2): the bet stories' markets in the free places of the strategy step's quote requests. Pure rule tests, then
// the step itself on an in-memory Postgres with every migration and fake exchange answers (no network): with the switch
// off nothing changes (same requests, same URLs); on, the story market rides in the same single Kalshi request and gets
// a tick; the dry count reads the same and writes nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { Got } from "../bets-guard.ts";
import { ENTRY_HOUR_MS, QUOTE_PLACES, STANCE_TICK_HOURS, STANCE_TICKS_ON, fillFreePlaces } from "./stance-ticks.ts";

aliasImports();
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;
const { collectStrategy, PAIRS_PER_RUN } = await import("../bets-strategy.server.ts");
const { stanceTicksDry } = await import("./stance-ticks.server.ts");
const { MODEL } = await import("../bets14/stance-edge.ts");

const H = 3_600_000;
const now = Date.now();
const m = (id: string, agoMin: number) => ({ venue: "kalshi", id, known: now - agoMin * 60_000 });

test("the switch is on since the owner's decision of 2026-12-24 (weak4)", () => {
  assert.equal(STANCE_TICKS_ON, true);
  assert.equal(QUOTE_PLACES, 100);
});

test("free places only, entry hour first, newest first, each id once, never displacing a pair or tracked market", () => {
  const existing = Array.from({ length: 97 }, (_, i) => `P${i}`);
  const got = fillFreePlaces(existing, [m("OLD", 20 * 60), m("NEW", 5), m("MID", 50), m("P3", 1), m("NEW", 7), m("bad id!", 1), m("STALE", (STANCE_TICK_HOURS + 1) * 60)], now);
  assert.deepEqual(got, ["NEW", "MID", "OLD"]);
  assert.deepEqual(fillFreePlaces(Array.from({ length: 100 }, (_, i) => `P${i}`), [m("NEW", 5)], now), []);
  assert.deepEqual(fillFreePlaces(Array.from({ length: 99 }, (_, i) => `P${i}`), [m("OLD", 120), m("NEW", 59)], now), ["NEW"]);
  assert.ok(ENTRY_HOUR_MS === 60 * 60_000);
});

async function seeded(withTracked = true) {
  const sql = await migratedDb();
  const iso = (ms: number) => new Date(ms).toISOString();
  const bet = (venue: string, id: string, closesH: number, bid: number, ask: number) =>
    sql.query(`insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key) values ($1, $2, $3, 'Q', 'Yes', 'Economics', 0.42, $5, $6, 100, 0, $4, 'https://x', false, '', '')`, [venue, id, `${id}-E`, iso(now + closesH * H), bid, ask]);
  // One market the day's tracked rule picks (a 5-cent spread), so the Kalshi quote request goes anyway; the story
  // markets have spreads too wide to be tracked.
  if (withTracked) await bet("kalshi", "KXTRACK-1", 72, 0.4, 0.45);
  await bet("kalshi", "KXSTORY-1", 72, 0.3, 0.5);
  await bet("kalshi", "KXCLOSED-1", -2, 0.3, 0.5);
  // A story seen 10 minutes ago names KXSTORY-1; an older story names a market that has closed.
  for (const [id, ago] of [["KXSTORY-1", 10 * 60_000], ["KXCLOSED-1", 3 * H]] as const) {
    await sql.query(`insert into sent_links (venue, event_id, news_id, first_seen) values ('kalshi', $1, 'n1', $2::timestamptz)`, [`${id}-E`, iso(now - ago)]);
    await sql.query(`insert into sent_bet_stance (venue, event_id, outcome_id, news_id, model, claim_version, stance, run_id, scored_at) values ('kalshi', $1, $2, 'n1', $3, 1, 'yes', 'r', $4::timestamptz)`, [`${id}-E`, id, MODEL, iso(now - ago + 60_000)]);
  }
  return sql;
}

function fakeDeps(seen: string[], stanceTicks?: boolean) {
  let t = Date.now();
  const kalshi: Got = { status: 200, body: { markets: [{ ticker: "KXTRACK-1", status: "active", yes_bid_dollars: "0.40", yes_ask_dollars: "0.45" }, { ticker: "KXSTORY-1", status: "active", yes_bid_dollars: "0.30", yes_ask_dollars: "0.50" }] } };
  return {
    get: async (url: string) => {
      seen.push(url);
      if (!url.includes("/markets?limit=100&tickers=")) return { status: 404, body: null };
      // Answers only the tickers asked for, as Kalshi does.
      const asked = new Set(decodeURIComponent(url.split("tickers=")[1] ?? "").split(","));
      return { status: 200, body: { markets: (kalshi.body as { markets: Array<{ ticker: string }> }).markets.filter((x) => asked.has(x.ticker)) } };
    },
    related: async () => ({ rows: [], note: "" }),
    now: () => (t += 1),
    ...(stanceTicks === undefined ? {} : { stanceTicks }),
  };
}

test("off (the flag false): the story market is not quoted and no request is added", async () => {
  const sql = await seeded();
  const seen: string[] = [];
  const note = await collectStrategy(sql, Date.now() + 60000, fakeDeps(seen, false));
  assert.doesNotMatch(note, /story markets/);
  assert.ok(!seen.some((u) => u.includes("KXSTORY-1")));
  assert.ok(seen.some((u) => u.includes("tickers=KXTRACK-1")));
  const ticks = (await sql.query(`select id from bet_ticks`)) as Array<{ id: string }>;
  assert.deepEqual(ticks.map((t) => t.id), ["KXTRACK-1"]);
});

test("on, with no pair and no tracked market: no request is made for story markets alone", async () => {
  const sql = await seeded(false);
  const seen: string[] = [];
  await collectStrategy(sql, Date.now() + 60000, fakeDeps(seen, true));
  assert.ok(!seen.some((u) => u.includes("/markets?limit=100&tickers=")));
});

test("on by default (no flag passed) quotes the story market in the same request count as off", async () => {
  const offSql = await seeded();
  const off: string[] = [];
  await collectStrategy(offSql, Date.now() + 60000, fakeDeps(off, false));
  const sql = await seeded();
  const seen: string[] = [];
  await collectStrategy(sql, Date.now() + 60000, fakeDeps(seen));
  assert.equal(seen.length, off.length, "zero requests added");
  assert.ok(seen.some((u) => u.includes("tickers=KXTRACK-1,KXSTORY-1")));
});

test("on: the story market rides in the same single Kalshi quote request and gets a tick; the closed one is left out", async () => {
  const offSql = await seeded();
  const off: string[] = [];
  await collectStrategy(offSql, Date.now() + 60000, fakeDeps(off, false));
  const sql = await seeded();
  const seen: string[] = [];
  const note = await collectStrategy(sql, Date.now() + 60000, fakeDeps(seen, true));
  assert.match(note, /1 story markets in free places/);
  const quoteRequests = seen.filter((u) => u.includes("/markets?limit=100&tickers="));
  assert.equal(quoteRequests.length, 1);
  assert.match(quoteRequests[0], /tickers=KXTRACK-1,KXSTORY-1/);
  assert.doesNotMatch(quoteRequests[0], /KXCLOSED-1/);
  assert.equal(seen.length, off.length, "no request added");
  assert.ok(!seen.some((u) => u.includes("/markets/trades") && u.includes("KXSTORY-1")), "no tape is read for a story market");
  const ticks = (await sql.query(`select id, bid, ask, pair from bet_ticks`)) as Array<{ id: string; bid: number; ask: number; pair: string }>;
  assert.deepEqual(ticks.map((t) => [t.id, Number(t.bid), Number(t.ask), t.pair]).sort(), [["KXSTORY-1", 0.3, 0.5, ""], ["KXTRACK-1", 0.4, 0.45, ""]]);
});

test("the dry count reads the same places and story markets, and writes nothing", async () => {
  const sql = await seeded();
  // The tracked list as the step keeps it (the dry count reads it and never chooses one).
  await sql.query(`insert into kv (key, value, at) values ('strategy-tracked', $1::jsonb, now())`, [JSON.stringify({ day: new Date(now).toISOString().slice(0, 10), kalshi: ["KXTRACK-1"], polymarket: [] })]);
  const before = ((await sql.query(`select count(*)::int as n from kv`)) as Array<{ n: number }>)[0].n;
  const r = await stanceTicksDry(sql, PAIRS_PER_RUN, now);
  assert.equal(r.on, STANCE_TICKS_ON);
  assert.match(r.note, /kalshi: 1 of 100 places used by pairs and tracked markets; 1 story markets in the last 26 h \(1 in their entry hour, 1 of them not yet quoted\); 1 would be added \(1 in their entry hour\)/);
  assert.match(r.note, /polymarket: 0 of 100 places used by pairs and tracked markets; 0 story markets in the last 26 h \(0 in their entry hour, 0 of them not yet quoted\); 0 would be added/);
  assert.equal(((await sql.query(`select count(*)::int as n from kv`)) as Array<{ n: number }>)[0].n, before);
  assert.equal(((await sql.query(`select count(*)::int as n from bet_ticks`)) as Array<{ n: number }>)[0].n, 0);
});

test("the route serves the dry count only, inside the window, behind the secret", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(new URL("../../routes/api/bets14.ts", import.meta.url), "utf8");
  assert.match(route, /mode === "stance-ticks" && url\.searchParams\.get\("dry"\) !== "1"/);
  assert.ok(route.indexOf("tickWindowOpen") < route.indexOf("stanceTicksDry"), "the window is checked first");
});
