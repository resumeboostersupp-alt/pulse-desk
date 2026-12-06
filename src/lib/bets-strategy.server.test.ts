// The strategy collector step, the H10 spell log and the board, against an in-memory Postgres (PGLite) with every
// migration applied and fake exchange answers. No network.
//   node --experimental-strip-types --test src/lib/bets-strategy.server.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import type { Sql } from "./db.ts";
import type { Got } from "./bets-guard.ts";
import type { LockedRow } from "./mispriced.ts";

aliasImports();
const { collectStrategy, keepGapSpells, logRelated, h10, strategyBoard, forwardStatus, strategyFindings } = await import("./bets-strategy.server.ts");

const soon = (h: number) => new Date(Date.now() + h * 3600000).toISOString();

async function seeded(): Promise<Sql> {
  const sql = await migratedDb();
  const bet = (venue: string, id: string, event: string, outcome: string, bid: number, ask: number, vol: number, closesH: number, matchKey = "", extra: Record<string, unknown> = {}) =>
    sql.query(
      `insert into bets (venue, id, event_id, event, outcome, category, price, bid, ask, volume_day, volume, closes_at, url, exclusive, other, match_key, change_day, bid_size, ask_size, fee_rate, settles)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $11, 'https://x', false, '', $12, $13, $14, $15, $16, $17)`,
      [venue, id, `${id}-E`, event, outcome, extra.category ?? "Economics", (bid + ask) / 2, bid, ask, vol, soon(closesH), matchKey, extra.change ?? null, extra.bidSize ?? null, extra.askSize ?? null, extra.feeRate ?? null, extra.settles ?? ""],
    );
  await bet("kalshi", "KXFED-26DEC-T4", "Fed decision in December?", "Cut 25bps", 0.4, 0.45, 50000, 72, "cut december fed", { bidSize: 300, askSize: 120, settles: "Federal Reserve" });
  await bet("polymarket", "111", "Fed decision in December?", "Cut 25bps", 0.41, 0.44, 90000, 72, "cut december fed", { feeRate: 0.01, settles: "federalreserve.gov" });
  await bet("kalshi", "KXFED-27JAN-T4", "Fed decision in January?", "Cut 25bps", 0.2, 0.25, 20000, 900, "", { change: 0.12 });
  await bet("polymarket", "222", "Highest temperature in Chicago on Dec 7?", "40 or above", 0.3, 0.31, 2000, 30, "", { category: "Weather" });
  await bet("polymarket", "333", "Lakers vs Celtics", "Lakers", 0.5, 0.52, 99999, 30, "", { category: "Sports" });
  return sql;
}

function fakeDeps(answers: Record<string, Got>, seen: string[] = []) {
  let t = Date.now();
  return {
    get: async (url: string) => {
      seen.push(url);
      const key = Object.keys(answers).find((k) => url.includes(k));
      return key ? answers[key] : { status: 404, body: null };
    },
    related: async () => ({ rows: [{ key: "deadline|kalshi|A|B", kind: "deadline", venue: "kalshi", title: "X by March against X by June", legs: [], costPerSet: 0.97, paysPerSet: 1, sets: 10, outlay: 9.7, profit: 0.3, percent: 3, checkedAt: new Date().toISOString(), how: "live", closesAt: null, days: null, condition: null, url: "https://k" } as unknown as LockedRow], note: "" }),
    now: () => (t += 1),
  };
}

const KALSHI_MARKETS: Got = { status: 200, body: { markets: [
  { ticker: "KXFED-26DEC-T4", status: "active", yes_bid_dollars: "0.41", yes_ask_dollars: "0.44", yes_bid_size_fp: "200", yes_ask_size_fp: "90" },
  { ticker: "KXFED-27JAN-T4", status: "active", yes_bid_dollars: "0.21", yes_ask_dollars: "0.25" },
] } };
const GAMMA_MARKETS: Got = { status: 200, body: [
  { id: "111", conditionId: "0xabc", bestBid: "0.42", bestAsk: "0.43" },
  { id: "222", conditionId: "0xdef", bestBid: "0.3", bestAsk: "0.32" },
] };
const KALSHI_TRADES: Got = { status: 200, body: { trades: [{ trade_id: "kt1", ticker: "KXFED-26DEC-T4", yes_price_dollars: "0.40", count_fp: "5", taker_side: "no", created_time: new Date(Date.now() - 60000).toISOString() }] } };
const PM_TRADES: Got = { status: 200, body: { data: [{ side: "BUY", outcome: "Yes", outcome_index: 0, price: 0.43, size: 100, timestamp: Math.floor(Date.now() / 1000) - 30 }] } };

test("one run stores both legs of each strict pair at one moment, the tracked markets' tapes, and logs the related check", async () => {
  const sql = await seeded();
  const seen: string[] = [];
  const note = await collectStrategy(sql, Date.now() + 60000, fakeDeps({ "/markets?limit=100&tickers=": KALSHI_MARKETS, "gamma-api.polymarket.com/markets?": GAMMA_MARKETS, "/markets/trades?ticker=": KALSHI_TRADES, "data-api.polymarket.com/v2/trades": PM_TRADES }, seen));
  assert.match(note, /^strategy: \d+ quotes \(1 pairs\), \d+ trades; related check: 1 locked/);
  const ticks = (await sql.query(`select venue, id, pair, bid, ask, at from bet_ticks order by venue, id`)) as Array<{ venue: string; id: string; pair: string; bid: number; at: string }>;
  const paired = ticks.filter((t) => t.pair === "cut december fed");
  assert.equal(paired.length, 2);
  assert.equal(String(paired[0].at), String(paired[1].at), "both legs carry the run's one moment");
  // Games are never tracked; one-sided, far or tight markets are not either.
  assert.ok(!ticks.some((t) => t.id === "333"));
  const trades = (await sql.query(`select venue, id, taker_side, yes_price from bet_trades order by venue`)) as Array<{ venue: string; id: string; taker_side: string; yes_price: number }>;
  assert.deepEqual(trades.map((t) => [t.venue, t.taker_side]), [["kalshi", "no"], ["polymarket", "yes"]]);
  // The second run inside ten minutes does nothing.
  assert.equal(await collectStrategy(sql, Date.now() + 60000, fakeDeps({})), "strategy: ran recently");
  const table = await h10(sql);
  assert.equal(table.rows.find((r) => r.kind === "deadline")?.spells, 1);
});

test("a refusal pauses that host for a day and the step never asks another host instead", async () => {
  const sql = await seeded();
  const seen: string[] = [];
  const note = await collectStrategy(sql, Date.now() + 60000, fakeDeps({ "/markets?limit=100&tickers=": { status: 429, body: null }, "gamma-api.polymarket.com/markets?": GAMMA_MARKETS }, seen));
  assert.match(note, /api\.elections\.kalshi\.com answered 429; paused for a day/);
  // No Kalshi trade request followed the refusal.
  assert.ok(!seen.some((u) => u.includes("/markets/trades")));
  const [pause] = (await sql.query(`select value from kv where key = 'strategy-pause'`)) as Array<{ value: Record<string, number> }>;
  assert.ok(pause.value["api.elections.kalshi.com"] > Date.now() + 23 * 3600000);
  // Next run (forced past the turn marker): Kalshi is not asked at all.
  await sql.query(`update kv set at = now() - interval '1 hour' where key = 'strategy-run'`);
  const again: string[] = [];
  await collectStrategy(sql, Date.now() + 60000, fakeDeps({ "gamma-api.polymarket.com/markets?": GAMMA_MARKETS }, again));
  assert.ok(!again.some((u) => u.includes("kalshi.com")));
  assert.ok(again.some((u) => u.includes("gamma-api.polymarket.com")));
});

test("H10: every spell of the regular check is kept, and a new spell starts after fifty minutes", async () => {
  const sql = await migratedDb();
  await sql.query(`insert into gap_log (key, kind, label, profit, outlay, best_profit, first_seen, last_seen, checks) values ('cross|a|b', 'cross', 'A', 1, 50, 1, now() - interval '20 minutes', now(), 2)`);
  await sql.query(`insert into gap_checks (at, found, beat_cash) values (now(), 1, 0)`);
  await keepGapSpells(sql);
  await keepGapSpells(sql);
  let rows = (await sql.query(`select key, checks from arb_sightings`)) as Array<{ key: string; checks: number }>;
  assert.equal(rows.length, 1);
  // The same gap seen again after a pause: gap_log's row starts a new spell; the old one stays.
  await sql.query(`update gap_log set first_seen = now(), last_seen = now(), checks = 1`);
  await keepGapSpells(sql);
  rows = (await sql.query(`select key, checks from arb_sightings order by first_seen`)) as Array<{ key: string; checks: number }>;
  assert.equal(rows.length, 2);
  // Related rows: a sighting within fifty minutes extends the spell.
  const row = { key: "field-yes|polymarket|9", kind: "field-yes", title: "F", url: "", outlay: 10, profit: 0.2 } as unknown as LockedRow;
  await logRelated(sql, [row]);
  await logRelated(sql, [row]);
  await logRelated(sql, []);
  const rel = (await sql.query(`select checks from arb_sightings where key = 'related|field-yes|polymarket|9'`)) as Array<{ checks: number }>;
  assert.deepEqual(rel.map((r) => r.checks), [2]);
  const t = await h10(sql);
  assert.equal(t.checks, 4);
  assert.equal(t.checksWithAny, 3);
});

test("the board: quality columns and filter, warnings, untested edges, groups, a tab's topic", async () => {
  const sql = await seeded();
  const all = await strategyBoard(sql, {});
  const k = all.rows.find((r) => r.id === "KXFED-26DEC-T4")!;
  assert.equal(k.quality.spreadC, 5);
  assert.equal(k.quality.depthBid, 300);
  assert.equal(k.quality.settles, "Federal Reserve");
  assert.equal(k.quality.passes, true);
  assert.equal(k.edge.state, "untested");
  const jan = all.rows.find((r) => r.id === "KXFED-27JAN-T4")!;
  assert.ok(jan.flags.some((f) => f.kind === "jump"));
  assert.ok(all.groups.some((g) => g.label === "Federal Reserve decisions" && g.questions === 3));
  const filtered = await strategyBoard(sql, { quality: true });
  assert.ok(filtered.rows.every((r) => r.quality.passes));
  assert.equal(filtered.passing, filtered.rows.length);
  const weather = await strategyBoard(sql, { tab: "weather" });
  assert.deepEqual(weather.rows.map((r) => r.id), ["222"]);
  const kalshi = await strategyBoard(sql, { venue: "kalshi" });
  assert.ok(kalshi.rows.every((r) => r.venue === "kalshi"));
});

test("forward status: worked out from the stored ticks, tape and settlements", async () => {
  const sql = await migratedDb();
  const t0 = Date.parse("2026-12-06T12:00:00Z");
  for (let i = 0; i < 4; i++) await sql.query(`insert into bet_ticks (venue, id, at, bid, ask) values ('kalshi', 'M', $1, 0.4, 0.45)`, [new Date(t0 + i * 900000).toISOString()]);
  await sql.query(`insert into bet_trades (venue, id, trade_id, at, yes_price, size, taker_side) values ('kalshi', 'M', 't1', $1, 0.38, 2, 'no')`, [new Date(t0 + 60000).toISOString()]);
  await sql.query(`insert into bet_results (venue, id, yes) values ('kalshi', 'M', true)`);
  const s = await forwardStatus(sql, t0 + 86400000);
  assert.equal(s.mm.fills, 1);
  assert.equal(s.mm.settled, 1);
  assert.equal(s.mm.bySide.bought, 1);
  assert.equal(s.mm.state, "filling in");
  assert.equal(s.lead.intervals, 0);
});

test("the guide's findings quote each verdict from its own results file", async () => {
  const f = await strategyFindings();
  assert.deepEqual(f.map((x) => x.id), ["2026-12-02-kalshi-longshot-fills", "2026-11-30-likelier-side", "2026-12-02-archive-discover-confirm", "2026-12-02-archive-calibration-atlas", "2026-12-06-h9-maker-taker-split"]);
  assert.ok(f.every((x) => x.said && !/could not be read/.test(x.said)), JSON.stringify(f));
});
