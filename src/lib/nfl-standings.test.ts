import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseGamesCsv, parseTeamWeekCsv } from "./nfl-game-model.ts";
import { buildCore, depthSink, injurySink, rowsOfText, TEAMS, type DepthChart, type Injury, type TeamGameLine, type TeamView } from "./nfl-data.ts";
import { nflGameResults } from "./nfl-game-results.ts";
import { byDay, byeTeams, conferenceOf, DIVISIONS, divisionOf, favouriteRecord, marketTrack, orderTeams, plainAnswer, playoffPicture, recText, standings, weekFavourites, type MarketBand } from "./nfl-standings.ts";

const line = (week: number, opp: string, pts: number | null, oppPts: number | null, spread: number | null = null, type = "REG"): TeamGameLine => ({ gameId: `2026_${week}_${opp}`, week, type, opp, home: true, pts, oppPts, spread, eloAfter: null });
const team = (abbr: string, games: TeamGameLine[]): TeamView => ({
  team: abbr, name: abbr, elo: 1500, eloRank: 1, eloBefore: null, epa: null,
  ranks: { off: null, def: null, net: null, passOff: null, rushOff: null, passDef: null, rushDef: null },
  netRankBefore: null, record: { w: 0, l: 0, t: 0 }, games, lastQb: null, injuries: [], depth: { QB: [], RB: [], WR: [], TE: [] },
});

test("every team is in exactly one division of four, and conferences split 16-16", () => {
  const all = Object.values(DIVISIONS).flat();
  assert.equal(all.length, 32);
  assert.equal(new Set(all).size, 32);
  assert.deepEqual([...all].sort(), TEAMS.map((t) => t.abbr).sort());
  assert.equal(all.filter((t) => conferenceOf(t) === "AFC").length, 16);
  assert.equal(divisionOf("LA"), "NFC West");
  assert.equal(divisionOf("XYZ"), null);
});

test("standings count only regular-season finals: division, conference, points, streak, last five, against the spread", () => {
  const buf = team("BUF", [
    line(1, "MIA", 30, 10, 3), // W, covers (won by 20 > 3)
    line(2, "KC", 20, 24, -2), // L, fails (lost by 4 when +2 underdog... -4 - -2 = -2)
    line(3, "NYJ", 17, 14, 3), // W, push (3 - 3 = 0)
    line(4, "DAL", 21, 21), // T, no line
    line(5, "NE", 28, 7, 7), // W, covers
    line(6, "PIT", null, null, 2), // still to play
    line(19, "DEN", 31, 3, 5, "WC"), // playoffs: ignored
  ]);
  const [r] = standings([buf]);
  assert.equal(recText(r.overall), "3-1-1");
  assert.equal(recText(r.div), "3-0");
  assert.equal(recText(r.conf), "3-1");
  assert.equal(r.pointsFor, 116);
  assert.equal(r.pointsAgainst, 76);
  assert.equal(r.streak, "W1");
  assert.deepEqual(r.last5, ["W", "L", "W", "T", "W"]);
  assert.deepEqual(r.ats, { w: 2, l: 1, t: 1 });
  assert.equal(r.left, 1);
  assert.equal(r.pct, 3.5 / 5);
});

test("ties: head-to-head first when the tied teams met, then division record, conference record, point differential", () => {
  // DAL and PHI both 2-1; DAL beat PHI, so DAL is ahead despite a worse point differential.
  const dal = team("DAL", [line(1, "PHI", 20, 17), line(2, "NYG", 10, 30), line(3, "SF", 14, 13)]);
  const phi = team("PHI", [line(1, "DAL", 17, 20), line(2, "WAS", 40, 0), line(3, "SEA", 40, 0)]);
  const ordered = orderTeams(standings([phi, dal]), [phi, dal]);
  assert.deepEqual(ordered.map((r) => r.team), ["DAL", "PHI"]);
  assert.ok(ordered.every((r) => r.tieNote));
  // Never met, different divisions, same conference record: point differential decides.
  const det = team("DET", [line(1, "GB", 30, 0), line(2, "MIN", 0, 7)]);
  const atl = team("ATL", [line(1, "NO", 14, 10), line(2, "TB", 0, 7)]);
  assert.deepEqual(orderTeams(standings([atl, det]), [atl, det]).map((r) => r.team), ["DET", "ATL"]);
});

test("the playoff picture seeds four division leaders then three wild cards per conference, with games back", () => {
  // Synthetic: each AFC team's wins = its index; NFC mirrors it.
  const teams = Object.entries(DIVISIONS).flatMap(([, list], d) => list.map((abbr, i) => {
    const wins = (d % 4) * 4 + i; // 0..15 within a conference
    const games = Array.from({ length: 16 }, (_, k) => line(k + 1, "XXX", k < wins ? 10 : 0, k < wins ? 0 : 10));
    return team(abbr, games);
  }));
  const pic = playoffPicture(teams);
  assert.deepEqual(pic.map((p) => p.conference), ["AFC", "NFC"]);
  const afc = pic[0];
  assert.equal(afc.seeds.length, 7);
  assert.deepEqual(afc.seeds.slice(0, 4).map((s) => s.how), Array(4).fill("division leader"));
  // AFC West's last team (LV) has 15 wins, the best; then the other division winners (last of each division).
  assert.equal(afc.seeds[0].team, "LV");
  assert.deepEqual(afc.seeds.slice(0, 4).map((s) => s.team), ["LV", "TEN", "PIT", "NYJ"]);
  assert.deepEqual(afc.seeds.slice(4).map((s) => s.team), ["LAC", "KC", "DEN"]);
  assert.deepEqual(afc.seeds.map((s) => s.seed), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(afc.hunt[0].team, "JAX");
  assert.equal(afc.hunt[0].gamesBack, 2); // JAX 10-6 against DEN 12-4
});

test("plain answer: the market's favourite, how strongly, and the market's own tested record at that price", () => {
  const bands: MarketBand[] = [
    { from: 0.2, to: 0.3, n: 100, said: 0.25, happened: 0.27 },
    { from: 0.6, to: 0.7, n: 200, said: 0.65, happened: 0.66 },
  ];
  const m = (home: number | null) => ({ home: { team: "ATL" }, away: { team: "DET" }, market: { home, spread: null, total: null, homeMl: null, awayMl: null }, played: false, homeScore: null, awayScore: null }) as never;
  const a = plainAnswer(m(0.64), bands);
  assert.equal(a.favourite, "ATL");
  assert.equal(a.headline, "ATL is likely to win");
  assert.equal(a.strength, "favourite");
  assert.deepEqual(a.track, { from: 0.6, to: 0.7, games: 200, favouriteWon: 0.66 });
  const b = plainAnswer(m(0.25), bands);
  assert.equal(b.favourite, "DET");
  assert.equal(b.chance, 0.75);
  assert.equal(b.strength, "strong");
  assert.equal(b.track!.from, 0.7);
  assert.ok(Math.abs(b.track!.favouriteWon! - 0.73) < 1e-9);
  assert.equal(plainAnswer(m(0.505), bands).headline, "Too close to call");
  assert.equal(plainAnswer(m(null), bands).headline, "No betting line yet");
  assert.equal(marketTrack(0.95, bands), null);
});

test("the tested history: every band is read, and the market's favourite record comes out of it", () => {
  const bands = nflGameResults.reliability.market;
  assert.ok(bands.length >= 5);
  const rec = favouriteRecord(bands);
  assert.equal(rec.games, bands.reduce((s, b) => s + b.n, 0));
  assert.ok(rec.won > rec.games / 2, "the market's favourite won more often than not");
  for (const p of [0.05, 0.35, 0.5, 0.65, 0.95]) assert.ok(marketTrack(p, bands) == null || marketTrack(p, bands)!.games > 0);
});

test("on real nflverse rows: standings from the season read, byes, and the week grouped by day", () => {
  const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/nfl-game-${name}.csv`, import.meta.url), "utf8");
  const injuries: Injury[] = [];
  rowsOfText(fixture("injuries"), injurySink(injuries));
  const depth: DepthChart = { at: "", rows: [] };
  rowsOfText(fixture("depth"), depthSink(depth));
  const core = buildCore({ games: parseGamesCsv(fixture("games")), stats: parseTeamWeekCsv(fixture("team-week")), injuries, depth, fit: nflGameResults.fit, now: Date.parse("2026-12-05T21:00:00Z") })!;
  const rows = standings(core.teams);
  assert.equal(rows.length, 32);
  for (const r of rows) {
    const t = core.teams.find((x) => x.team === r.team)!;
    const regFinals = t.games.filter((g) => g.type === "REG" && g.pts != null).length;
    assert.equal(r.overall.w + r.overall.l + r.overall.t, regFinals);
  }
  const byes = byeTeams(core);
  const playing = new Set(core.matchups.flatMap((m) => [m.home.team, m.away.team]));
  assert.ok(byes.every((t) => !playing.has(t)));
  assert.equal(byes.length + playing.size, 32);
  const days = byDay(core.matchups, (ms) => new Date(ms).toISOString().slice(0, 10));
  assert.equal(days.reduce((s, d) => s + d.games.length, 0), core.matchups.length);
  assert.equal(playoffPicture(core.teams).every((p) => p.seeds.length === 7), true);
});

test("the week so far: favourites' wins among finished games with a favourite; toss-ups and unplayed games kept apart (2026-12-07)", () => {
  const g = (home: string, away: string, p: number | null, hs: number | null, as: number | null) => ({ home: { team: home }, away: { team: away }, market: { home: p, spread: null, total: null, homeMl: null, awayMl: null }, played: hs != null, homeScore: hs, awayScore: as }) as never;
  const w = weekFavourites([
    g("CLE", "CIN", 0.25, 27, 10), // CIN favoured at 75%, CLE won: an upset
    g("ATL", "DET", 0.27, 12, 20), // DET favoured, DET won
    g("LA", "KC", 0.505, 10, 17), // no clear favourite: not counted
    g("SEA", "DAL", 0.7, null, null), // still to play
  ], []);
  assert.equal(w.games, 2);
  assert.equal(w.won, 1);
  assert.deepEqual(w.upsets, [{ winner: "CLE", favourite: "CIN", chance: 0.75 }]);
  assert.equal(w.toPlay, 1);
});
