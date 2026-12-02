import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSteamRead, gameKey, matchSteamQuestion, parseChart, parseCurrent, pickApp, titleThreshold } from "./steam-charts.ts";
import type { OutsideQuestion } from "./types.ts";

// From https://store.steampowered.com/api/storesearch/?term=Counter-Strike%202&cc=us&l=en (2026-12-02), images dropped.
const SEARCH = { total: 4, items: [
  { type: "app", name: "Counter-Strike 2", id: 730, metascore: "", platforms: { windows: true, mac: false, linux: true }, streamingvideo: false },
  { type: "app", name: "Counter-Strike 2 Soundtrack", id: 2678630, metascore: "", platforms: { windows: true, mac: false, linux: true }, streamingvideo: false },
  { type: "app", name: "CS2D", id: 666220, metascore: "", platforms: { windows: true, mac: false, linux: true }, streamingvideo: false },
  { type: "app", name: "Pure Farming 2018 - Gomselmash Palesse CS-200", id: 647631, price: { currency: "USD", initial: 199, final: 199 }, metascore: "", platforms: { windows: true, mac: false, linux: false }, streamingvideo: false },
] };
// From ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=730 (2026-12-02).
const CURRENT = { response: { player_count: 1200290, result: 1 } };
// From ISteamChartsService/GetGamesByConcurrentPlayers/v1 (2026-12-02): the first four ranks.
const CHART = { response: { last_update: 1796220005, ranks: [
  { rank: 1, appid: 730, concurrent_in_game: 1218339, peak_in_game: 1218339 },
  { rank: 2, appid: 578080, concurrent_in_game: 825775, peak_in_game: 825775 },
  { rank: 3, appid: 570, concurrent_in_game: 735575, peak_in_game: 769365 },
  { rank: 4, appid: 4262460, concurrent_in_game: 265564, peak_in_game: 415394 },
] } };

const NOW = Date.parse("2026-12-02T15:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Will Counter-Strike 2 hit 2 million concurrent players on Steam in 2026?", category: "Gaming", closesAt: "2026-12-31T23:59:00Z",
  rules: "Resolves Yes if Counter-Strike 2 records a peak of 2,000,000 or more concurrent players on Steam, per SteamDB.", outcomes: [{ label: "Yes", price: 0.1 }],
  ...over,
});

test("parsing: store search, players now, the chart", () => {
  assert.deepEqual(pickApp(SEARCH, "Counter-Strike 2"), { id: 730, name: "Counter-Strike 2" });
  assert.equal(pickApp(SEARCH, "Counter-Strike"), null);
  assert.equal(pickApp({ items: [] }, "Counter-Strike 2"), null);
  assert.equal(pickApp("<html>", "x"), null);
  assert.equal(parseCurrent(CURRENT), 1200290);
  assert.equal(parseCurrent({ response: { result: 42 } }), null);
  const chart = parseChart(CHART)!;
  assert.equal(chart.rows.length, 4);
  assert.deepEqual(chart.rows[2], { rank: 3, appid: 570, now: 735575, peakToday: 769365 });
  assert.equal(parseChart({}), null);
  assert.equal(gameKey("ELDEN RING™"), "elden ring");
});

test("matching: the usual title shapes name the game", () => {
  assert.deepEqual(matchSteamQuestion(q()), { game: "Counter-Strike 2" });
  assert.deepEqual(matchSteamQuestion({ title: "\"Deadlock\" peak Steam players on launch day?", rules: "" }), { game: "Deadlock" });
  assert.deepEqual(matchSteamQuestion({ title: "Marvel Rivals all-time peak concurrent players on Steam?", rules: "" }), { game: "Marvel Rivals" });
  assert.deepEqual(matchSteamQuestion({ title: "Will Dota 2 players on Steam exceed 1M this week?", rules: "" }), { game: "Dota 2" });
  assert.equal(titleThreshold(q().title), 2_000_000);
  assert.equal(titleThreshold("Will Dota 2 hit 1,000,000 players on Steam?"), 1_000_000);
  assert.equal(titleThreshold("Will Dota 2 top the chart in 2026?"), null);
});

test("read: players now, today's peak, the line; no chance", () => {
  const read = buildSteamRead(q(), { id: 730, name: "Counter-Strike 2" }, parseCurrent(CURRENT), parseChart(CHART), NOW)!;
  assert.equal(read.id, "steam-players");
  assert.equal(read.chance, undefined);
  assert.equal(read.value, "1,200,290 playing on Steam now; peak today 1,218,339 (#1 on Steam's Most Played chart)");
  assert.match(read.detail, /line of 2,000,000 is above the count now and above today's peak/);
  assert.match(read.detail, /SteamDB, which this reader does not read/);
  assert.equal(read.url, "https://store.steampowered.com/charts/mostplayed");
  // Not on the chart: the store page, and a note.
  const r2 = buildSteamRead(q(), { id: 999, name: "Small Game" }, 1234, parseChart(CHART), NOW)!;
  assert.match(r2.detail, /not in Steam's top 100/);
  assert.equal(r2.url, "https://store.steampowered.com/app/999/");
  assert.equal(buildSteamRead(q(), { id: 999, name: "Small Game" }, null, parseChart(CHART), NOW), null);
});

test("titles that must NOT match", () => {
  for (const over of [
    { title: "How many GTA VI units sold reported before 2027?", rules: "Per Take-Two." },
    { title: "Will Steam hit 45 million concurrent users in 2026?", rules: "Per Steam's stats page." },
    { title: "Steam Deck 2 announced by June?", rules: "Valve announces a Steam Deck successor." },
    { title: "Will Hollow Knight: Silksong release on Steam by December?", rules: "Steam store page." },
    { title: "Top Twitch streamer by peak viewers in December?", rules: "Per TwitchTracker; Steam not involved." },
    { title: "Will Counter-Strike 2 hit 2 million players?", rules: "Per the publisher's announcement." },
    { title: "Will Marvel Rivals have more than 100k reviews on Steam?", rules: "" },
    { title: "Will Deadlock have more players than Dota 2 on Steam?", rules: "" },
    { title: "Marvel Rivals vs Overwatch 2 peak players on Steam?", rules: "" },
  ]) assert.equal(matchSteamQuestion(over), null, over.title);
});
