// bets10 against an in-memory Postgres (PGLite) with every migration applied and a fake exchange. No network.
//   node --experimental-strip-types --test src/lib/bets10.server.test.ts
// Dates are relative to the test's own clock, so the file passes under scripts/clock-ahead.mjs too.
import test from "node:test";
import assert from "node:assert/strict";
import { aliasImports, migratedDb } from "./test-pglite.ts";
import { FRESH_OPEN, RECHECK_HOURS, recheckSql } from "./bets-guard.ts";

aliasImports();
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600000).toISOString();

test("item 1: an 'open' answer inside a day of the market's own close is asked again after two hours, not six", async () => {
  const sql = await migratedDb();
  const at = (verdict: string, closesHoursAgo: number | null) =>
    sql.query<{ h: number }>(`select extract(epoch from (${recheckSql("$1::text", closesHoursAgo == null ? "null::timestamptz" : "$2::timestamptz")})) / 3600 as h`, closesHoursAgo == null ? [verdict] : [verdict, hoursAgo(closesHoursAgo)]);
  assert.equal(Number((await at("open", 3))[0].h), FRESH_OPEN.recheck);
  assert.equal(Number((await at("open", FRESH_OPEN.hours + 5))[0].h), RECHECK_HOURS.open);
  assert.equal(Number((await at("open", null))[0].h), RECHECK_HOURS.open);
  assert.equal(Number((await at("pending", 3))[0].h), RECHECK_HOURS.pending);
  assert.equal(Number((await at("missing", 3))[0].h), 0);
  // Without the close column the rule reads as before (the health counts and old callers).
  assert.match(recheckSql("c.verdict"), /^case c\.verdict when 'pending' then interval '1 hours' when 'open' then interval '6 hours' else interval '0 hours' end$/);
});

test("item 1: gradeBets asks a freshly closed 'open' Polymarket market again after two hours, an older one only after six", async () => {
  const sql = await migratedDb();
  const server = await import("./bets.server.ts");
  const guard = await import("./bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  for (const [id, closed] of [["61", 5], ["62", 40]] as const) {
    await sql.query(`insert into bet_marks (venue, id, day, price, bid, ask, closes_at) values ('polymarket', $1, current_date - 1, 0.6, 0.59, 0.61, $2)`, [id, hoursAgo(closed)]);
    await sql.query(`insert into bet_grade_checks (venue, id, asked_at, verdict, closes_at) values ('polymarket', $1, $2, 'open', $3)`, [id, hoursAgo(3), hoursAgo(closed)]);
  }
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    if (url.includes("polymarket.com")) return Response.json([{ id: "61", closed: true, umaResolutionStatus: "resolved", outcomePrices: "[\"1\",\"0\"]" }, { id: "62", closed: true, umaResolutionStatus: "resolved", outcomePrices: "[\"0\",\"1\"]" }].filter((m) => url.includes(`id=${m.id}`)));
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
  try {
    assert.match(await server.gradeBets(sql, Date.now() + 20000), /^bets graded 1 of 1 closed/);
  } finally {
    globalThis.fetch = real;
  }
  assert.ok(asked.some((u) => u.includes("id=61")) && !asked.some((u) => u.includes("id=62")));
  const rows = await sql.query<{ id: string; yes: boolean }>(`select id, yes from bet_results order by id`);
  assert.deepEqual(rows.map((r) => [r.id, r.yes]), [["61", true]]);
});

test("item 1: the owner route splits closed, waiting verdicts by what the grading queue last heard and by hours since the close", async () => {
  const sql = await migratedDb();
  await sql.query(`insert into bet_verdicts (venue, id, kind, side, closes_at, price, fee, cost, edge) values
    ('polymarket', 'P1', 'history', 'yes', $1, 0.3, 0.01, 0.31, 0.03),
    ('polymarket', 'P2', 'history', 'no', $2, 0.3, 0.01, 0.31, 0.03),
    ('polymarket', 'P3', 'history', 'no', $3, 0.3, 0.01, 0.31, 0.03),
    ('polymarket', 'P4', 'history', 'yes', $1, 0.3, 0.01, 0.31, 0.03),
    ('polymarket', 'P5', 'history', 'yes', $4, 0.3, 0.01, 0.31, 0.03),
    ('kalshi', 'K1', 'history', 'yes', $2, 0.3, 0.01, 0.31, 0.03)`, [hoursAgo(3), hoursAgo(30), hoursAgo(200), hoursAgo(10)]);
  await sql.query(`insert into bet_grade_checks (venue, id, asked_at, verdict, closes_at, asks) values
    ('polymarket', 'P1', $1, 'open', $1, 1), ('polymarket', 'P2', $1, 'open', $1, 3), ('polymarket', 'P3', $1, 'missing', null, 9), ('kalshi', 'K1', $1, 'pending', null, 2)`, [hoursAgo(1)]);
  // P4: the live list now closes it next week (its end date moved); P5: never asked.
  await sql.query(`insert into bets (venue, id, event_id, event, outcome, closes_at, seen_at, url) values ('polymarket', 'P4', 'E1', 'E', 'Yes', $1, now(), 'u')`, [new Date(Date.now() + 7 * 86400000).toISOString()]);
  // A verdict whose result is in waits for nothing and is not listed.
  await sql.query(`insert into bet_verdicts (venue, id, kind, side, closes_at, price, fee, cost, edge) values ('polymarket', 'P6', 'history', 'yes', $1, 0.3, 0.01, 0.31, 0.03)`, [hoursAgo(30)]);
  await sql.query(`insert into bet_results (venue, id, yes) values ('polymarket', 'P6', true)`);
  const { ownerRead } = await import("./bets8.server.ts");
  const r = (await ownerRead(sql, { keys: [], full: false, breakdown: true })) as { waiting: Array<Record<string, unknown>> };
  const of = (venue: string, state: string) => r.waiting.find((x) => x.venue === venue && x.state === state);
  assert.deepEqual([of("polymarket", "open")?.n, of("polymarket", "open")?.under_6h, of("polymarket", "open")?.d1_3, of("polymarket", "open")?.mean_asks], [2, 1, 1, 2]);
  assert.deepEqual([of("polymarket", "missing")?.n, of("polymarket", "missing")?.over_7d, of("polymarket", "missing")?.oldest_ids], [1, 1, ["P3"]]);
  assert.equal(of("polymarket", "moved")?.n, 1);
  assert.equal(of("polymarket", "never asked")?.n, 1);
  assert.equal(of("kalshi", "pending")?.n, 1);
  assert.equal(r.waiting.reduce((s, x) => s + Number(x.n), 0), 6);
});

test("item 4: the cost to buy now is half the spread plus the one-contract taker fee, each side; null without a two-sided quote", async () => {
  const { costNow, LEARN6_MAX_EDGE } = await import("./bets-board.ts");
  const { takerFeeOne } = await import("./bets-strategy.ts");
  const c = costNow("polymarket", 0.4, 0.44, 0.02)!;
  assert.ok(Math.abs(c.yes - (0.02 + takerFeeOne("polymarket", 0.44, 0.02))) < 1e-12);
  assert.ok(Math.abs(c.no - (0.02 + takerFeeOne("polymarket", 0.6, 0.02))) < 1e-12);
  const k = costNow("kalshi", 0.3, 0.31, null)!;
  assert.ok(Math.abs(k.yes - (0.005 + takerFeeOne("kalshi", 0.31, null))) < 1e-12);
  assert.equal(costNow("polymarket", null, 0.4), null);
  assert.equal(costNow("polymarket", 0.5, 0.4), null);
  assert.equal(costNow("polymarket", 0, 0.4), null);
  // The study's widest price error, read from its stored results file (rounded up to the tenth of a cent).
  const { readFileSync } = await import("node:fs");
  const why = JSON.parse(readFileSync(new URL("../../research/learn6/bets-why.json", import.meta.url), "utf8")) as { byPrice: Array<{ edge: number }> };
  const widest = Math.max(...why.byPrice.map((b) => Math.abs(b.edge)));
  assert.equal(LEARN6_MAX_EDGE, Math.ceil(widest * 1000) / 1000);
});

test("item 5: the betting pages hold the place of what loads late, so what follows does not jump when it arrives", async () => {
  const { readFileSync } = await import("node:fs");
  const src = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");
  assert.match(src("bet-board.tsx"), /<div className="min-h-\[100dvh\]" data-board-held><Status kind="loading">Loading the stored \{name\} list…<\/Status><\/div>/);
  assert.match(src("bet-value.tsx"), /<div className="min-h-\[100dvh\]" data-board-held><Status kind="loading">Reading the stored list and the record…<\/Status><\/div>/);
  assert.match(src("rating-report-card.tsx"), /if \(!got && !bets\) return/);
  assert.match(src("rating-report-card.tsx"), /data-card-held=\{held\}/);
  assert.match(src("free-sweep.tsx"), /title="Polymarket trade tape"[^>]*hold="min-h-\[72rem\] sm:min-h-\[34rem\]"/);
  assert.match(src("feed-panel.tsx"), /feed === undefined && <p className=\{`text-sm text-muted \$\{hold \?\? ""\}`\}>Reading…<\/p>/);
  assert.match(src("desk.tsx"), /<div className="min-h-\[28rem\] sm:min-h-\[18rem\]"><NflDesk \/><\/div>/);
});

test("item 2: the closing-line line says so when most leaned games read unmoved, and only then", async () => {
  const { clvLine, clvSummary } = await import("./nfl-clv.ts");
  const rows = [1, 2, 3, 4].map((i) => ({ id: `g${i}`, season: 2026, week: 14 + (i % 2), market: 0.5, figure: 0.6 }));
  const still = clvSummary("model", rows, [{ id: "g1", close: 0.5 }, { id: "g2", close: 0.5 }, { id: "g3", close: 0.5 }, { id: "g4", close: 0.53 }]);
  assert.equal(still.unmoved, 3);
  assert.match(clvLine(still), /not at all in 3, .*\. Most read unmoved: nflverse's moneylines seldom change between the row's write and kickoff, so this says little yet\.$/);
  const moved = clvSummary("model", rows, [{ id: "g1", close: 0.52 }, { id: "g2", close: 0.48 }, { id: "g3", close: 0.5 }, { id: "g4", close: 0.53 }]);
  assert.doesNotMatch(clvLine(moved), /Most read unmoved/);
});
