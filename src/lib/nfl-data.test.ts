import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseGamesCsv, parseTeamWeekCsv } from "./nfl-game-model.ts";
import {
  buildCore, csvSink, depthOrder, depthSink, exchangePrices, forwardTally, forwardWrite, injurySink, latestInjuries, parseKalshiGameId, parseWeather, qbFor, rowsOfText,
  weatherTargets, weatherUrl, FORWARD_LOCK_MS, type BetRow, type DepthChart, type ForwardRow, type Injury, type NflCore,
} from "./nfl-data.ts";
import { allowedTable, buildPropsContext } from "./nfl-props-context.ts";
import { nflGameResults } from "./nfl-game-results.ts";
import type { UsageSummary } from "./outside/nflverse-usage.ts";

// Real rows trimmed from nflverse's files read on 2026-12-05 (games weeks 10-14, team statistics weeks 10-13, the week-13
// injury report for six teams plus three week-12 rows, and the newest depth-chart snapshot for four teams followed by
// three rows of the day before).
const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/nfl-game-${name}.csv`, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-05T21:00:00Z");

function inputs() {
  const injuries: Injury[] = [];
  rowsOfText(fixture("injuries"), injurySink(injuries));
  const depth: DepthChart = { at: "", rows: [] };
  rowsOfText(fixture("depth"), depthSink(depth));
  return { games: parseGamesCsv(fixture("games")), stats: parseTeamWeekCsv(fixture("team-week")), injuries, depth };
}
const core = (now = NOW, firstSpread: Record<string, number> = {}): NflCore => {
  const i = inputs();
  return buildCore({ ...i, fit: nflGameResults.fit, now, firstSpread })!;
};

test("the injury report keeps each team's latest week", () => {
  const { injuries } = inputs();
  assert.ok(injuries.some((r) => r.week === 12));
  const latest = latestInjuries(injuries);
  assert.ok(latest.every((r) => r.week === 13));
  const shough = latest.find((r) => r.name === "Tyler Shough")!;
  assert.equal(shough.status, "Out");
  assert.equal(shough.injury, "Shoulder");
});

test("the depth chart: only the newest snapshot, and the read stops at the older one, in any chunking", () => {
  const text = fixture("depth");
  for (const size of [7, 100, 5000]) {
    const chart: DepthChart = { at: "", rows: [] };
    const s = csvSink(depthSink(chart));
    let stopped = false;
    for (let i = 0; i < text.length && !stopped; i += size) stopped = s.push(text.slice(i, i + size));
    assert.equal(stopped, true, `stopped early in chunks of ${size}`);
    assert.equal(chart.at, "2026-12-05T07:00:59Z");
    assert.ok(chart.rows.every((r) => ["QB", "RB", "WR", "TE"].includes(r.pos)), "defenders are not kept");
  }
  const { depth } = inputs();
  assert.deepEqual(depthOrder(depth, "NO", "QB").map((p) => p.name), ["Tyler Shough", "Spencer Rattler", "Zach Wilson"]);
  assert.deepEqual(depthOrder(null, "NO", "QB"), []);
});

test("the starting quarterback: the games file first, else the depth chart skipping anyone out", () => {
  const { depth, injuries } = inputs();
  const latest = latestInjuries(injuries);
  const named = qbFor({ id: "00-0039376", name: "Spencer Rattler" }, "NO", depth, latest);
  assert.equal(named.source, "games file");
  assert.equal(named.qb?.name, "Spencer Rattler");
  const chart = qbFor(null, "NO", depth, latest);
  assert.equal(chart.source, "depth chart");
  assert.equal(chart.qb?.name, "Spencer Rattler", "Shough is listed out, so the next quarterback on the chart");
  assert.match(chart.note ?? "", /Tyler Shough.*out/);
  const ari = qbFor(null, "ARI", depth, latest);
  assert.equal(ari.qb?.name, "Kedon Slovis", "Carson Beck is out");
  const hurt = qbFor({ id: "00-0040743", name: "Tyler Shough" }, "NO", depth, latest);
  assert.equal(hurt.source, "games file", "the registered rule keeps the games file's starter");
  assert.match(hurt.note ?? "", /listed as out/);
  assert.equal(qbFor(null, "NO", null, latest).source, "unknown");
});

test("the board: this week, every game, the model beside the market, ranks and what moved", () => {
  const c = core();
  assert.equal(c.season, 2026);
  assert.equal(c.week, 13, "week 13 still has games to play on 2026-12-05");
  assert.equal(c.lastPlayedWeek, 13);
  assert.equal(c.matchups.length, 14);
  const det = c.matchups.find((m) => m.id === "2026_13_DET_ATL")!;
  assert.equal(det.played, false);
  assert.ok(det.model && det.model.home > 0 && det.model.home < 1);
  assert.ok(det.market.home! > 0.2 && det.market.home! < 0.35, "ATL +250 is about a 27% chance");
  assert.equal(det.firstSpread, -6.5, "the first spread seen is kept");
  const no = c.matchups.find((m) => m.id === "2026_13_GB_NO")!;
  assert.equal(no.home.qbChange, true, "Rattler after Shough");
  assert.ok(no.home.out.some((i) => i.name === "Tyler Shough"));
  assert.ok(c.moved.qb.some((q) => q.team === "NO"));
  const kc = c.teams.find((t) => t.team === "KC")!;
  assert.equal(kc.depth.QB[0], "Patrick Mahomes");
  const nets = c.teams.map((t) => t.ranks.net).filter((x): x is number => x != null).sort((a, b) => a - b);
  assert.deepEqual(nets, nets.map((_, i) => i + 1), "ranks run 1, 2, 3 … with no gaps");
  assert.equal(c.moved.elo.length > 0, true);
  assert.ok(c.results.every((r) => r.week <= 13));
  // A later read with a moved line reports the move against the first spread kept.
  const games = parseGamesCsv(fixture("games"));
  const moved = buildCore({ ...inputs(), games: games.map((g) => (g.id === "2026_13_DET_ATL" ? { ...g, spread: -8 } : g)), fit: nflGameResults.fit, now: NOW, firstSpread: c.firstSpread })!;
  assert.ok(moved.moved.lines.some((l) => l.id === "2026_13_DET_ATL" && /DET by 6.5 → DET by 8/.test(l.text)));
  assert.equal(buildCore({ ...inputs(), games: [], fit: nflGameResults.fit, now: NOW }), null);
});

test("Kalshi ids and stored exchange prices, matched to the right game and side", () => {
  assert.deepEqual(parseKalshiGameId("KXNFLGAME-26DEC06DETATL-DET"), { day: "2026-12-06", pair: "DETATL", team: "DET" });
  assert.deepEqual(parseKalshiGameId("KXNFLGAME-26DEC14PITJAC-JAC"), { day: "2026-12-14", pair: "PITJAC", team: "JAX" });
  assert.equal(parseKalshiGameId("KXNFLGAME-26XYZ06DETATL-DET"), null);
  assert.equal(parseKalshiGameId("KXNBAGAME-26DEC06DETATL-DET"), null);
  const c = core();
  const row = (over: Partial<BetRow>): BetRow => ({ venue: "kalshi", id: "", event: "", outcome: "", other: "", price: null, bid: null, ask: null, change_day: null, closes_at: null, seen_at: "2026-12-05T20:00:00Z", url: "", ...over });
  const rows: BetRow[] = [
    row({ id: "KXNFLGAME-26DEC06DETATL-DET", price: 0.74, bid: 0.73, ask: 0.75, change_day: 0.04 }),
    row({ id: "KXNFLGAME-26DEC06DETATL-ATL", price: 0.27 }),
    row({ id: "KXNFLGAME-26DEC13DETATL-ATL", price: 0.9 }),
    row({ venue: "polymarket", id: "p1", event: "Lions vs. Falcons", outcome: "Lions", other: "Falcons", price: 0.72, closes_at: "2026-12-06T18:00:00Z" }),
    row({ venue: "polymarket", id: "p2", event: "Lions vs. Falcons: Spread", outcome: "Lions", other: "Falcons", price: 0.5 }),
    row({ venue: "polymarket", id: "p3", event: "Bills vs. Patriots", outcome: "Patriots", other: "Bills", price: 0.2, closes_at: "2027-01-20T00:00:00Z" }),
  ];
  const prices = exchangePrices(rows, c.matchups);
  const det = prices["2026_13_DET_ATL"];
  assert.equal(det.kalshi?.side, "ATL", "the home side's own market is preferred");
  assert.equal(det.kalshi?.home, 0.27);
  assert.ok(Math.abs(det.polymarket!.home - 0.28) < 1e-9, "Lions 72% means Falcons 28%");
  assert.equal(prices["2026_13_BUF_NE"].polymarket, null, "a closing time weeks after kickoff is another market");
  assert.equal(prices["2026_13_CIN_CLE"].kalshi, null);
});

test("weather: outdoor games only, one request for all, the hour of kickoff", () => {
  const c = core();
  const targets = weatherTargets(c.matchups, NOW);
  assert.ok(targets.length > 0);
  assert.ok(!targets.some((m) => m.id === "2026_13_GB_NO"), "New Orleans plays in a dome");
  assert.ok(targets.some((m) => m.id === "2026_13_DET_ATL"), "a retractable roof with no decision yet still gets a forecast");
  assert.ok(targets.some((m) => m.id === "2026_13_JAX_CHI"));
  const url = weatherUrl(targets)!;
  assert.ok(url.startsWith("https://api.open-meteo.com/v1/forecast?latitude="));
  assert.equal(url.split("latitude=")[1].split("&")[0].split(",").length, targets.length);
  assert.equal(weatherUrl([]), null);
  const hourly = (temp: number) => ({ hourly: { time: ["2026-12-06T17:00", "2026-12-06T18:00", "2026-12-06T19:00"], temperature_2m: [30, temp, 32], wind_speed_10m: [5, 12, 9], wind_gusts_10m: [9, 20, 15], precipitation_probability: [10, 40, null], precipitation: [0, 0.02, 0] } });
  const chi = targets.findIndex((m) => m.id === "2026_13_JAX_CHI");
  const body = targets.map((_, i) => (i === chi ? hourly(31) : { hourly: { time: [] } }));
  const w = parseWeather(body, targets);
  assert.deepEqual(w["2026_13_JAX_CHI"], { tempF: 31, windMph: 12, gustMph: 20, precipChance: 40, precipIn: 0.02, hour: "2026-12-06T18:00Z" });
  assert.equal(Object.keys(w).length, 1);
  assert.deepEqual(parseWeather(hourly(31), [targets[chi]])["2026_13_JAX_CHI"].tempF, 31, "a single location comes back as one object");
  assert.deepEqual(parseWeather("<html>", targets), {});
});

test("the forward record: from week 14 only, rewritable until an hour before kickoff, then locked; graded on the final", () => {
  const c = core();
  const rows: Record<string, ForwardRow> = {};
  assert.equal(forwardWrite(rows, c.matchups, {}, NOW), 0, "week 13 is before the registered start");
  const wk14 = buildCore({ ...inputs(), games: parseGamesCsv(fixture("games")).map((g) => (g.week === 13 && g.homeScore == null ? { ...g, homeScore: 21, awayScore: 20 } : g)), fit: nflGameResults.fit, now: NOW })!;
  assert.equal(wk14.week, 14);
  const WED = Date.parse("2026-12-09T12:00:00Z");
  assert.equal(forwardWrite({}, wk14.matchups, {}, NOW), 1, "on Saturday only Thursday's game is within 7 days");
  const n = forwardWrite(rows, wk14.matchups, { "2026_14_MIN_NE": { kalshi: { home: 0.3, price: 0.3, side: "NE", bid: null, ask: null, changeDay: null, homeChangeDay: null, seenAt: null, url: "" }, polymarket: null } }, WED);
  assert.equal(n, wk14.matchups.length, "every week-14 game is within 7 days");
  assert.equal(rows["2026_14_MIN_NE"].kalshi, 0.3);
  const kick = rows["2026_14_MIN_NE"].kickoff;
  const first = rows["2026_14_MIN_NE"].writtenAt;
  forwardWrite(rows, wk14.matchups, {}, kick - FORWARD_LOCK_MS + 1);
  assert.equal(rows["2026_14_MIN_NE"].writtenAt, first, "locked from an hour before kickoff");
  forwardWrite(rows, wk14.matchups, {}, kick - FORWARD_LOCK_MS - 60_000);
  assert.notEqual(rows["2026_14_MIN_NE"].writtenAt, first, "rewritten before the lock");
  const tally = forwardTally(rows, [{ id: "2026_14_MIN_NE", week: 14, home: "NE", away: "MIN", homeScore: 10, awayScore: 24 }, { id: "2026_14_TB_BAL", week: 14, home: "BAL", away: "TB", homeScore: 17, awayScore: 17 }]);
  assert.equal(tally.graded, 1);
  assert.equal(tally.ties, 1);
  assert.equal(tally.withMarket, 1);
  assert.equal(tally.status, "filling in");
  assert.ok(tally.modelLogLoss! > 0 && tally.marketLogLoss! > 0);
});

test("props context: usage leaders beside the opponent's defense, ESPN codes turned into nflverse's", () => {
  const c = core();
  const sums = new Map([["LAR|WR", { sum: 300, n: 10 }], ["ATL|WR", { sum: 200, n: 10 }], ["WSH|RB", { sum: 100, n: 10 }]]);
  const table = allowedTable(sums, { RB: 10, WR: 25, TE: 8 }, 12);
  assert.equal(table.cells.LA?.WR?.rank, 1);
  assert.equal(table.cells.ATL?.WR?.rank, 2);
  assert.ok(Math.abs(table.cells.LA!.WR!.ratio - 1.2) < 1e-12);
  assert.equal(table.cells.WAS?.RB?.perGame, 10);
  const line = { snaps: 50, snapPct: 0.8, targets: 7, targetShare: 0.25, carries: 0, airYards: 70, receptions: 5, recYards: 60, rushYards: 0, tds: 0, passAtt: 0, passYards: 0, passTds: 0 };
  const usage: UsageSummary = { season: 2026, week: 13, teamsInWeek: 2, snapWeek: 13, leftOut: [], players: [
    { id: "a", name: "Receiver A", team: "DET", pos: "WR", week: line, season: { ...line, games: 12, targets: 84 }, prevWeek: 12, prevSnapPct: 0.7, snapChange: 0.1 },
    { id: "b", name: "Lineman", team: "DET", pos: "QB", week: line, season: { ...line, games: 12 }, prevWeek: null, prevSnapPct: null, snapChange: null },
  ] };
  const ctx = buildPropsContext(c, usage, table);
  const det = ctx.games.find((g) => g.id === "2026_13_DET_ATL")!;
  assert.equal(det.away.team, "DET");
  assert.equal(det.away.opp, "ATL");
  assert.equal(det.away.oppAllowed.WR?.rank, 2);
  assert.deepEqual(det.away.players.map((p) => p.name), ["Receiver A"], "quarterbacks are left out");
  assert.equal(det.away.players[0].targetsPerGame, 7);
  assert.ok(!ctx.games.some((g) => g.id === "2026_13_KC_LA"), "played games are left out");
  assert.equal(buildPropsContext(c, null, null).games[0].home.players.length, 0);
});

test("the day's move beside the home chance is the home side's move, flipped when the stored market is the away side's", () => {
  const c = core();
  const row = (over: Partial<BetRow>): BetRow => ({ venue: "kalshi", id: "", event: "", outcome: "", other: "", price: null, bid: null, ask: null, change_day: null, closes_at: null, seen_at: "2026-12-05T20:00:00Z", url: "", ...over });
  const prices = exchangePrices(
    [
      // Only the away side's (Detroit's) Kalshi market is stored: Detroit up 3 points means Atlanta (home) down 3.
      row({ id: "KXNFLGAME-26DEC06DETATL-DET", price: 0.74, change_day: 0.03 }),
      // Polymarket's outcome is the Lions (away): up 5 points for them is down 5 for the Falcons.
      row({ venue: "polymarket", id: "p1", event: "Lions vs. Falcons", outcome: "Lions", other: "Falcons", price: 0.72, change_day: 0.05, closes_at: "2026-12-06T18:00:00Z" }),
    ],
    c.matchups,
  );
  const det = prices["2026_13_DET_ATL"];
  assert.equal(det.kalshi?.side, "DET");
  assert.ok(Math.abs(det.kalshi!.home - 0.26) < 1e-9);
  assert.equal(det.kalshi?.homeChangeDay, -0.03);
  assert.equal(det.polymarket?.homeChangeDay, -0.05);
  assert.equal(det.kalshi?.changeDay, 0.03, "the stored side's own move is kept for lists that name the side");
});
