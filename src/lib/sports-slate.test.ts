// The Other sports tab's pure parts: the Kalshi game id, the exchanges' slate, the NHL week parser on a trimmed real
// schedule, the registered price matcher, and the forward record of 2026-12-07-sports-exchange-favourites-forward.
//   node --experimental-strip-types --test src/lib/sports-slate.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  bandFor, easternDay, exchangeSlate, favScore, favTally, favWrite, favouriteOf, inSeason, keepFinals, nhlFinal, nhlLive, nhlPrices, parseKalshiGame, parseNhlWeek,
  FAV_BAND_MIN, type FavRow, type SportsBetRow,
} from "./sports-slate.ts";

// Trimmed from https://api-web.nhle.com/v1/schedule/2026-12-06 read on 2026-12-07: two finals in overtime, one live
// game, one later that day and three on 2026-12-08 (broadcast and video fields dropped).
const week = () => parseNhlWeek(JSON.parse(readFileSync(new URL("./__fixtures__/nhl-schedule-2026-12-06.json", import.meta.url), "utf8")));
const NOW = Date.parse("2026-12-08T18:00:00Z");

const bet = (o: Partial<SportsBetRow>): SportsBetRow => ({
  venue: "kalshi", id: "", event_id: "", event: "", outcome: "", other: "", category: "Sports", price: 0.5, bid: null, ask: null, change_day: null, volume_day: 0,
  closes_at: null, seen_at: "2026-12-08 17:30:00+00", url: "https://example.test/m", ...o,
});

test("Kalshi game ids: league, US Eastern day, pair and side", () => {
  assert.deepEqual(parseKalshiGame("KXNBAGAME-26DEC07LALBOS-LAL"), { league: "NBA", day: "2026-12-07", pair: "LALBOS", code: "LAL" });
  assert.deepEqual(parseKalshiGame("KXNCAAMBGAME-26DEC09DUKEUNC-DUKE"), { league: "NCAAMB", day: "2026-12-09", pair: "DUKEUNC", code: "DUKE" });
  assert.equal(parseKalshiGame("KXNBASPREAD-26DEC07LALBOS-LAL5"), null);
  assert.equal(parseKalshiGame("KXNBAGAME-26XYZ07LALBOS-LAL"), null);
  assert.equal(easternDay(Date.parse("2026-12-09T00:30:00Z")), "2026-12-08");
});

test("the NHL week: teams, scores, states and overtime from a real schedule", () => {
  const games = week();
  assert.equal(games.length, 7);
  const pit = games.find((g) => g.id === "2026020476")!;
  assert.equal(pit.home.abbrev, "PIT");
  assert.equal(pit.home.common, "Penguins");
  assert.equal(pit.home.score, 3);
  assert.equal(pit.ending, "OT");
  assert.ok(nhlFinal(pit));
  const live = games.find((g) => g.state === "LIVE")!;
  assert.ok(nhlLive(live) && !nhlFinal(live));
  const fut = games.find((g) => g.id === "2026020488")!;
  assert.equal(fut.home.score, null);
  assert.equal(fut.day, "2026-12-08");
  assert.equal(fut.gameType, 2);
  assert.deepEqual(parseNhlWeek({ gameWeek: [{ date: "2026-12-08", games: [{ id: "x" }] }] }), []);
  assert.deepEqual(parseNhlWeek(null), []);
});

test("the matcher: Kalshi by id day, title and outcome; Polymarket by both names and a close near the start", () => {
  const games = week();
  const rows = [
    // Boston at Florida on 2026-12-08: Kalshi's home-side and away-side markets, and a Polymarket market.
    bet({ id: "KXNHLGAME-26DEC08BOSFLA-FLA", event_id: "KXNHLGAME-26DEC08BOSFLA", event: "Boston at Florida (BOS at FLA (Dec 8))", outcome: "Florida", price: 0.58, change_day: 0.03 }),
    bet({ id: "KXNHLGAME-26DEC08BOSFLA-BOS", event_id: "KXNHLGAME-26DEC08BOSFLA", event: "Boston at Florida (BOS at FLA (Dec 8))", outcome: "Boston", price: 0.43 }),
    bet({ venue: "polymarket", id: "p1", event_id: "e1", event: "Bruins vs. Panthers", outcome: "Bruins", other: "Panthers", price: 0.41, closes_at: "2026-12-09T00:00:00Z" }),
    // Same teams, wrong day in the id: not this game.
    bet({ id: "KXNHLGAME-26DEC10BOSFLA-FLA", event: "Boston at Florida", outcome: "Florida", price: 0.9 }),
    // A Polymarket market closing two days later: not this game.
    bet({ venue: "polymarket", id: "p2", event_id: "e2", event: "Bruins vs. Panthers", outcome: "Bruins", other: "Panthers", price: 0.99, closes_at: "2026-12-11T00:00:00Z" }),
    // A sub-market ("Panthers vs. Bruins: 1P Moneyline") is not the game winner.
    bet({ venue: "polymarket", id: "p3", event_id: "e3", event: "Bruins vs. Panthers: 1P Moneyline", outcome: "Bruins", other: "Panthers", price: 0.2, closes_at: "2026-12-09T00:00:00Z" }),
    // Vegas at Montreal: only an away-side Kalshi market.
    bet({ id: "KXNHLGAME-26DEC08VGKMTL-VGK", event: "Vegas at Montreal (VGK at MTL (Dec 8))", outcome: "Vegas", price: 0.6 }),
  ];
  const p = nhlPrices(rows, games);
  const bos = p["2026020488"];
  assert.equal(bos.kalshi!.home, 0.58, "the home side's own market is preferred");
  assert.equal(bos.kalshi!.changeDay, 0.03);
  assert.ok(Math.abs(bos.polymarket!.home - 0.59) < 1e-9, "a Polymarket price on the away side is flipped");
  const mtl = p["2026020486"];
  assert.ok(Math.abs(mtl.kalshi!.home - 0.4) < 1e-9);
  assert.equal(mtl.polymarket, null);
  assert.deepEqual(p["2026020487"], { kalshi: null, polymarket: null });
});

test("the slate: Kalshi game events grouped with the favourite; Polymarket games in the window; NFL and sub-markets left out", () => {
  const now = Date.parse("2026-12-07T15:00:00Z");
  const rows = [
    bet({ id: "KXNBAGAME-26DEC07LALBOS-LAL", event_id: "KXNBAGAME-26DEC07LALBOS", event: "Los Angeles L at Boston (LAL at BOS (Dec 7))", outcome: "Los Angeles L", price: 0.31 }),
    bet({ id: "KXNBAGAME-26DEC07LALBOS-BOS", event_id: "KXNBAGAME-26DEC07LALBOS", event: "Los Angeles L at Boston (LAL at BOS (Dec 7))", outcome: "Boston", price: 0.7 }),
    bet({ id: "KXEPLGAME-26DEC08ARSCHE-ARS", event_id: "KXEPLGAME-26DEC08ARSCHE", event: "Arsenal vs Chelsea", outcome: "Arsenal", price: 0.45 }),
    bet({ id: "KXEPLGAME-26DEC08ARSCHE-TIE", event_id: "KXEPLGAME-26DEC08ARSCHE", event: "Arsenal vs Chelsea", outcome: "Tie", price: 0.27 }),
    bet({ id: "KXEPLGAME-26DEC08ARSCHE-CHE", event_id: "KXEPLGAME-26DEC08ARSCHE", event: "Arsenal vs Chelsea", outcome: "Chelsea", price: 0.44 }),
    bet({ id: "KXNFLGAME-26DEC07DETATL-ATL", event_id: "KXNFLGAME-26DEC07DETATL", event: "Detroit at Atlanta", outcome: "Atlanta", price: 0.6 }),
    bet({ id: "KXNFLGAME-26DEC07DETATL-DET", event_id: "KXNFLGAME-26DEC07DETATL", event: "Detroit at Atlanta", outcome: "Detroit", price: 0.4 }),
    bet({ id: "KXNBAGAME-26DEC20LALBOS-BOS", event_id: "KXNBAGAME-26DEC20LALBOS", event: "Far ahead", outcome: "Boston", price: 0.7 }),
    bet({ venue: "polymarket", id: "p1", event_id: "e1", event: "Lakers vs. Celtics", outcome: "Lakers", other: "Celtics", price: 0.3, closes_at: "2026-12-08T00:30:00Z" }),
    bet({ venue: "polymarket", id: "p2", event_id: "e2", event: "Lakers vs. Celtics: O/U 225.5", outcome: "Over", other: "Under", price: 0.5, closes_at: "2026-12-08T00:30:00Z" }),
    bet({ venue: "polymarket", id: "p3", event_id: "e3", event: "NBA Champion 2027", outcome: "Yes", other: "No", price: 0.2, closes_at: "2026-12-08T00:30:00Z" }),
  ];
  const slate = exchangeSlate(rows, now);
  assert.deepEqual(slate.map((g) => g.key).sort(), ["kalshi:KXEPLGAME-26DEC08ARSCHE", "kalshi:KXNBAGAME-26DEC07LALBOS", "polymarket:e1:p1"]);
  const nba = slate.find((g) => g.league === "NBA")!;
  assert.equal(nba.title, "Los Angeles L at Boston");
  assert.equal(nba.favourite!.label, "Boston");
  const epl = slate.find((g) => g.league === "EPL")!;
  assert.equal(epl.favourite, null, "45 against 44 is too close to call");
  const poly = slate.find((g) => g.venue === "polymarket")!;
  assert.equal(poly.favourite!.label, "Celtics");
  assert.equal(poly.favourite!.price, 0.7);
  assert.equal(poly.day, "2026-12-07");
  assert.equal(favouriteOf([]), null);
});

test("season months give an off-season empty state", () => {
  assert.equal(inSeason("NHL", Date.parse("2026-12-07T15:00:00Z")), true);
  assert.equal(inSeason("MLB", Date.parse("2026-12-07T15:00:00Z")), false);
  assert.equal(inSeason("EPL", Date.parse("2026-12-07T15:00:00Z")), null);
});

test("the forward record: rows from 2026-12-08 within 36 hours, rewritten until the start, locked after, graded on the final", () => {
  const games = week();
  const prices = { "2026020488": { kalshi: { home: 0.58, seenAt: "a", url: "", changeDay: null }, polymarket: { home: 0.59, seenAt: "b", url: "", changeDay: null } }, "2026020486": { kalshi: { home: 0.4, seenAt: "c", url: "", changeDay: null }, polymarket: null } };
  const rows: Record<string, FavRow> = {};
  // Too early: more than 36 hours ahead.
  assert.equal(favWrite(rows, games, prices, Date.parse("2026-12-07T10:00:00Z")), 0);
  // Inside the window: both priced games; the unpriced one and the games before 2026-12-08 get no row.
  assert.equal(favWrite(rows, games, prices, NOW), 2);
  assert.deepEqual(Object.keys(rows).sort(), ["2026020486", "2026020488"]);
  assert.equal(rows["2026020488"].kalshi, 0.58);
  // A rewrite before the start takes the newer price; after the start nothing changes.
  favWrite(rows, games, { ...prices, "2026020488": { ...prices["2026020488"], kalshi: { home: 0.6, seenAt: "d", url: "", changeDay: null } } }, NOW + 3600_000);
  assert.equal(rows["2026020488"].kalshi, 0.6);
  assert.equal(favWrite(rows, games, { "2026020488": { kalshi: { home: 0.1, seenAt: "e", url: "", changeDay: null }, polymarket: null } }, Date.parse("2026-12-09T00:00:00Z")), 0);
  assert.equal(rows["2026020488"].kalshi, 0.6);

  // Grade: Florida (home) won; Montreal (home) lost.
  const finished = games.map((g) => g.id === "2026020488" ? { ...g, state: "OFF", home: { ...g.home, score: 4 }, away: { ...g.away, score: 2 } } : g.id === "2026020486" ? { ...g, state: "FINAL", home: { ...g.home, score: 1 }, away: { ...g.away, score: 3 } } : g);
  const finals: Record<string, { home: number; away: number }> = {};
  assert.equal(keepFinals(finals, rows, finished), 2);
  const t = favTally(rows, [], Date.parse("2026-12-10T00:00:00Z"), finals);
  assert.equal(t.graded, 2);
  assert.equal(t.both, 1);
  assert.equal(t.kalshi.n, 2);
  assert.equal(t.kalshi.favourites, 2);
  assert.equal(t.kalshi.favouriteWon, 2, "FLA at 60% won; VGK (away) at 60% won");
  assert.equal(t.polymarket.n, 1);
  assert.equal(t.homeWon, 1);
  assert.ok(Math.abs(t.kalshi.logLoss! - -Math.log(0.6)) < 1e-9);
  assert.ok(Math.abs(t.kalshi.brier! - 0.16) < 1e-9);
  assert.equal(t.status, "descriptive record");
  // A written game that never shows final is counted as dropped after a week.
  const late = favTally({ x: { ...rows["2026020486"], id: "x" } }, [], Date.parse("2026-12-20T00:00:00Z"));
  assert.equal(late.dropped, 1);
});

test("price bands are quoted only with enough graded games", () => {
  const many = Array.from({ length: FAV_BAND_MIN }, (_, i) => ({ p: 0.65, y: i % 3 === 0 ? 0 : 1 }));
  const s = favScore([...many, { p: 0.5, y: 1 }, { p: null, y: 1 }]);
  assert.equal(s.n, FAV_BAND_MIN + 1);
  assert.equal(s.favourites, FAV_BAND_MIN);
  const band = bandFor(s, 0.62)!;
  assert.equal(band.from, 0.6);
  assert.equal(band.n, FAV_BAND_MIN);
  assert.ok(Math.abs(band.won! - 2 / 3) < 1e-9);
  assert.equal(bandFor(s, 0.85), null);
  assert.equal(bandFor(favScore(many.slice(0, 5)), 0.65), null);
});
