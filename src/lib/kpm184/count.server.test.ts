// kpm184 against an in-memory Postgres with every migration: the counts of made-up rows, a planted wrong side, no write, no result read.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spied } from "../algo11/made-up.ts";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";

aliasImports();
const { polySpreads, priceSays } = await import("./count.server.ts"), { put, GAMES_KEY, RESULTS_KEY } = await import("../card7/live.server.ts"), { FINALS } = await import("../algo29/live.server.ts");
const HOUR = 3_600_000, NOW = Date.parse("2027-02-10T22:05:00Z"), iso = (t: number) => new Date(t).toISOString();
const bet = async (sql: Sql, venue: string, id: string, event: string, outcome: string, other: string, url: string, bid: number, size: number | null = null, rule?: string) => {
  await sql.query("insert into bets (venue, id, event_id, event, outcome, other, category, url, price, bid, ask, bid_size, ask_size, closes_at, seen_at) values ($1, $2, $3, $4, $5, $6, 'Sports', $7, $8, $8, $9, $10, $10, $11, $12)", [venue, id, `e-${url}`, event, outcome, other, url, bid, bid + 0.01, size, iso(NOW + 30 * HOUR), iso(NOW - 5 * 60_000)]);
  if (rule) await sql.query("insert into bet_rules (venue, id, rule) values ($1, $2, $3)", [venue, id, rule]);
};
const says = (team: string, by: number, unit = "points") => `This market will resolve to "${team}" if the ${team} win the game by ${by} or more ${unit}.`;
const side = (abbrev: string, place: string, common: string) => ({ abbrev, place, common, score: null });

async function ready() {
  const sql = await migratedDb(), nba = "https://polymarket.com/event/nba-bos-mia-2027-02-10", nhl = "https://polymarket.com/event/nhl-bos-fla-2027-02-10", start = NOW + 2 * HOUR;
  await put(sql, GAMES_KEY, { at: iso(NOW - HOUR), games: [{ id: "G1", day: "2027-02-10", start, home: "MIA", away: "BOS" }] });
  await put(sql, RESULTS_KEY, { at: iso(NOW - HOUR), games: Array.from({ length: 10 }, (_, i) => { const t = NOW - (2 * (10 - i) + 1) * 24 * HOUR; return [`r${i}`, iso(t - 8 * HOUR).slice(0, 10), t, "MIA", "BOS", 100, 112]; }), credits: { month: "2027-02", n: 0 }, holes: 0, missed: {} });
  await put(sql, "feed:sports-nhl", { data: { games: [{ id: "2026020900", day: "2027-02-10", start: iso(start), state: "FUT", scheduleState: "OK", gameType: 2, home: side("FLA", "Florida", "Panthers"), away: side("BOS", "Boston", "Bruins"), ending: null, venue: "" }] } });
  await put(sql, FINALS, { next: null, games: [] });
  await bet(sql, "polymarket", "w", "Celtics vs. Heat", "Celtics", "Heat", nba, 0.6);
  await bet(sql, "polymarket", "s1", "Celtics vs. Heat: Spread -5.5", "Celtics", "Heat", nba, 0.2, null, says("Celtics", 6));
  await bet(sql, "polymarket", "s2", "Celtics vs. Heat: Spread -9.5", "Celtics", "Heat", nba, 0.15, 9000, says("Celtics", 10));
  // Planted: the rule names the second side, so the price 0.7 is that of the Celtics losing by 3 or less, or winning.
  await bet(sql, "polymarket", "s3", "Celtics vs. Heat: Spread -3.5", "Celtics", "Heat", nba, 0.7, null, says("Heat", 4));
  await bet(sql, "polymarket", "s4", "Celtics vs. Heat: Spread -2.5", "Celtics", "Heat", nba, 0.5);
  await bet(sql, "polymarket", "t", "Celtics vs. Heat: O/U 220.5", "Over", "Under", nba, 0.5);
  await bet(sql, "polymarket", "h", "Celtics vs. Heat: 1H O/U 110.5", "Over", "Under", nba, 0.5);
  await bet(sql, "polymarket", "n", "Boston Bruins vs. Florida Panthers: Spread -1.5", "Florida Panthers", "Boston Bruins", nhl, 0.3, null, says("Florida Panthers", 2, "goals"));
  await bet(sql, "kalshi", "KXNBASPREAD-27FEB10BOSMIA-BOS6", "Boston vs Miami: Spread", "Boston wins by over 5.5 points", "", "", 0.21, 500);
  await bet(sql, "kalshi", "KXNBASPREAD-27FEB10BOSMIA-MIA4", "Boston vs Miami: Spread", "Miami wins by over 3.5 points", "", "", 0.28, 500);
  return sql;
}

test("an empty store gives noughts", async () => {
  const r = await polySpreads(await migratedDb(), NOW);
  assert.deepEqual([r.rowsLookedAt, r.written, r.leagues.NBA.spreads.onAComingGame], [0, {}, 0]);
});

test("forms, sides, the older readers, chances and cards; nothing written, no result read", async () => {
  const { spy, asked } = spied(await ready()), r = await polySpreads(spy, NOW), { NBA, NHL } = r.leagues;
  assert.deepEqual(r.written.NBA, { winner: 1, "spread, no team named": 4, total: 1, "part of the game": 1 });
  assert.deepEqual(r.spreadsWithoutATeam.NBA, { spreads: 4, named: 3, leftOut: { noRule: 1 }, firstSideGives: 2, programsDiffer: 0 });
  assert.deepEqual(NBA.takes, { winner: { bets: 1, readByTheOlderReader: 1 }, "spread, no team named": { bets: 4, readByTheOlderReader: 0 }, total: { bets: 1, readByTheOlderReader: 1 }, "part of the game": { bets: 1, readByTheOlderReader: 0 } });
  assert.deepEqual([NBA.spreads.onAComingGame, NBA.spreads.games, NBA.spreads.theOlderSumDiffers, NBA.spreads.alsoOnKalshi, NBA.spreads.withAChanceOfOurs], [3, 1, 0, 2, 3], JSON.stringify(NBA));
  // The planted bet is set beside Kalshi's Miami by over 3.5: 0.295 there, 0.285 here. Read the wrong way round it would be 0.705.
  assert.deepEqual(NBA.check, { againstKalshisPrice: { "this way": 2 }, againstTheWinnersPrice: { fits: 3 } });
  assert.equal(NBA.spreads.noSizeStored, 2);
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  assert.deepEqual([sum(NBA.spreads.cards), sum(NBA.spreads.cardsIfSizesWereKnown), NBA.spreads.cardsIfSizesWereKnown.thin ?? 0], [3, 3, 0]);
  assert.ok((NBA.spreads.cardsIfSizesWereKnown.passes ?? 0) > (NBA.spreads.cards.passes ?? 0), JSON.stringify(NBA.spreads));
  assert.deepEqual([NHL.spreads.onAComingGame, NHL.spreads.withAChanceOfOurs, sum(NHL.spreads.cards)], [1, 1, 1], JSON.stringify(NHL));
  assert.ok(asked.length > 0);
  for (const q of asked) assert.doesNotMatch(String(q), /bet_results|\binsert\b|\bupdate\b|\bdelete\b/i);
});

test("the price check sees a side read the wrong way round, and says when it cannot tell", () => {
  assert.deepEqual([priceSays(0.2, 0.22), priceSays(0.8, 0.22), priceSays(0.48, 0.3)], ["this way", "the other way", "cannot tell"]);
});

test("the readers of the running tests do not use the new one", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["card7/bets.ts", "card7/live.server.ts", "card7/cards.server.ts", "algo29/state.ts", "algo29/live.server.ts", "card8/live.server.ts", "card10/bets.ts", "card10/live.server.ts", "kpm157/questions.ts"]) assert.ok(!readFileSync(new URL(`../${f}`, import.meta.url), "utf8").includes("kpm184"), f);
});
