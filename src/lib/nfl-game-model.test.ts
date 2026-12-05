import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ELO, calibrationFit, clustered, easternToUtc, eloChance, franchise, gamesFromRows, logLoss, marketChance, mlImplied, normalCdf, ols, parseGamesCsv,
  parseTeamWeekCsv, partA, partC, partD, payout, predict, reliability, seeded, shuffleWithinWeek, teamGamesFromRows, walk, weightedEpa,
  type EpaGame, type Game, type TestRow,
} from "./nfl-game-model.ts";
import { nflGameResults } from "./nfl-game-results.ts";

// Real rows trimmed from nflverse's files read on 2026-12-05: every 2026 game of weeks 10-14, team statistics weeks 10-13.
const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/nfl-game-${name}.csv`, import.meta.url), "utf8");

const game = (over: Partial<Game>): Game => ({
  id: "x", season: 2020, type: "REG", week: 1, day: "2020-09-13", kickoff: NaN, away: "A", home: "H", awayScore: null, homeScore: null, neutral: false,
  awayRest: 7, homeRest: 7, awayMl: null, homeMl: null, spread: null, total: null, awaySpreadOdds: null, homeSpreadOdds: null, roof: "outdoors",
  awayQb: null, homeQb: null, stadiumId: "", stadium: "", div: false, ...over,
});

test("the games file: fields, Eastern kickoff, starters, missing values", () => {
  const games = parseGamesCsv(fixture("games"));
  assert.equal(games.length, 72);
  const g = games.find((x) => x.id === "2026_13_DET_ATL")!;
  assert.equal(g.week, 13);
  assert.equal(g.away, "DET");
  assert.equal(g.home, "ATL");
  assert.equal(g.homeScore, null, "not yet played");
  assert.equal(g.kickoff, Date.parse("2026-12-06T18:00:00Z"), "13:00 Eastern in December is 18:00 UTC");
  assert.equal(g.homeMl, 250);
  assert.equal(g.awayMl, -312);
  assert.equal(g.spread, -6.5, "the away team is favoured by 6.5");
  assert.deepEqual(g.homeQb, { id: "00-0039917", name: "Michael Penix Jr." });
  assert.equal(g.stadiumId, "ATL97");
  const played = games.find((x) => x.id === "2026_13_KC_LA")!;
  assert.equal(played.awayScore, 17);
  assert.equal(played.homeScore, 10);
  assert.equal(easternToUtc("2026-07-04", "20:00"), Date.parse("2026-07-05T00:00:00Z"), "summer time");
  assert.deepEqual(gamesFromRows([["game_id", "season"], ["x", "2020"]]), [], "a file without the needed columns gives nothing");
  assert.deepEqual(parseGamesCsv(""), []);
});

test("team statistics: plays and EPA, sacks under either column name", () => {
  const stats = parseTeamWeekCsv(fixture("team-week"));
  assert.ok(stats.length > 80);
  const kc = stats.find((s) => s.team === "KC" && s.week === 13)!;
  assert.equal(kc.gameId, "2026_13_KC_LA");
  assert.ok(kc.passPlays > 20 && kc.rushPlays > 5);
  const old = teamGamesFromRows([["game_id", "season", "week", "team", "opponent_team", "attempts", "sacks", "carries", "passing_epa", "rushing_epa"], ["g", "2005", "1", "STL", "SF", "30", "2", "20", "3.5", "-1"]]);
  assert.equal(old[0].passPlays, 32);
  assert.equal(franchise(old[0].team), "LA");
  assert.deepEqual(teamGamesFromRows([["team"], ["KC"]]), []);
});

test("Elo: the fixed rule, a tie, the carry-over between seasons, franchise moves", () => {
  const g1 = game({ id: "g1", homeScore: 27, awayScore: 20, home: "STL", away: "SF" });
  const g2 = game({ id: "g2", day: "2020-09-20", homeScore: 10, awayScore: 10, home: "SF", away: "LA" });
  const g3 = game({ id: "g3", season: 2021, day: "2021-09-12", home: "LA", away: "SF" });
  const { rows, state } = walk([g3, g2, g1], []);
  assert.deepEqual(rows.map((r) => r.game.id), ["g1", "g2", "g3"], "walked in kickoff order");
  const exp = 1 / (1 + 10 ** (-ELO.home / 400));
  const mult = (Math.log(8) * 2.2) / (0.001 * ELO.home + 2.2);
  const shift = ELO.k * mult * (1 - exp);
  assert.ok(Math.abs(rows[1].f.eloAway - (1500 + shift)) < 1e-9, "STL's rating is carried by LA");
  // The tie: the home side was expected to win, so it loses a little.
  const gap = rows[1].f.eloGap + ELO.home;
  const tieShift = ELO.k * (0.5 - 1 / (1 + 10 ** (-gap / 400)));
  const laAfter = 1500 + shift - tieShift;
  assert.ok(Math.abs(rows[2].f.eloHome - (1500 + (2 / 3) * (laAfter - 1500))) < 1e-9, "a third of the way back to 1500 in the new season");
  assert.equal(state.eloTrail.get("LA")!.length, 2);
  assert.ok(Math.abs(eloChance({ eloGap: 0, home: 1 }) - exp) < 1e-12);
  assert.equal(eloChance({ eloGap: 0, home: 0 }), 0.5);
});

test("EPA: recent games weigh more, an older season counts half, too few games gives nothing", () => {
  const e = (season: number, off: number, def: number): EpaGame => ({ season, week: 1, gameId: "", off, def, passOff: null, rushOff: null, passDef: null, rushDef: null });
  assert.equal(weightedEpa([e(2026, 1, 0), e(2026, 1, 0)], 2026), null);
  const w = weightedEpa([e(2025, 0, 0), e(2026, 0, 0), e(2026, 1, 0)], 2026)!;
  const weights = [0.85 ** 2 * 0.5, 0.85, 1];
  assert.ok(Math.abs(w.off - 1 / weights.reduce((s, x) => s + x, 0)) < 1e-12);
  assert.equal(w.passOff, null);
  assert.equal(w.games, 3);
});

test("rest, travel and a change of quarterback come only from games before", () => {
  const qb = (id: string) => ({ id, name: id });
  const a = game({ id: "a", home: "KC", away: "DEN", homeScore: 20, awayScore: 10, homeQb: qb("k1"), awayQb: qb("d1"), stadiumId: "KAN00" });
  const b = game({ id: "b", day: "2020-09-20", home: "DEN", away: "KC", homeScore: 3, awayScore: 6, homeQb: qb("d2"), awayQb: qb("k1"), stadiumId: "DEN00", homeRest: 10, awayRest: 6 });
  const c = game({ id: "c", day: "2020-09-27", home: "KC", away: "DEN", homeQb: qb("k2"), awayQb: qb("d2"), stadiumId: "LON02", neutral: true });
  const d = game({ id: "d", day: "2020-10-04", home: "KC", away: "DEN", stadiumId: "NOWHERE" });
  const { rows } = walk([a, b, c, d], [], new Map([["c", { home: qb("k3") }]]));
  const [, rb, rc, rd] = rows;
  assert.equal(rb.f.qbChangeHome, 1, "DEN's starter changed from d1 to d2");
  assert.equal(rb.f.qbChangeAway, 0);
  assert.equal(rb.f.restGap, 4);
  assert.ok(rb.f.awayMiles! > 500 && rb.f.awayMiles! < 600, "Kansas City to Denver is about 560 miles");
  assert.equal(rc.f.qbChangeHome, 1, "the override (k3) is used for a game not yet played");
  assert.equal(rc.f.qbChangeAway, 0);
  assert.equal(rc.f.home, 0, "a neutral site has no home field");
  assert.ok(Math.abs(rc.f.travel - (rc.f.awayMiles! - rc.f.homeMiles!) / 1000) < 1e-12, "both sides travel to London");
  assert.equal(rd.f.missingStadium, true);
  assert.equal(rd.f.travel, 0);
});

test("the fit, the normal curve and the market's chance", () => {
  const rand = seeded(7);
  const X: number[][] = [];
  const y: number[] = [];
  for (let i = 0; i < 500; i++) {
    const x = [1, rand() * 10 - 5, rand() - 0.5];
    X.push(x);
    y.push(2 + 3 * x[1] - 4 * x[2] + (rand() - 0.5));
  }
  const fit = ols(X.map((x) => [x[0], x[1], x[2]]), y)!;
  assert.ok(Math.abs(fit.coef[0] - 2) < 0.1 && Math.abs(fit.coef[1] - 3) < 0.05 && Math.abs(fit.coef[2] + 4) < 0.2);
  assert.ok(Math.abs(fit.s - Math.sqrt(1 / 12)) < 0.03);
  assert.equal(ols([[1]], [1]), null, "too few rows");
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normalCdf(1.96) - 0.975) < 1e-4);
  assert.ok(Math.abs(normalCdf(-1) - 0.158655) < 1e-5);
  assert.equal(mlImplied(-150), 0.6);
  assert.equal(mlImplied(150), 0.4);
  assert.equal(mlImplied(50), null, "not an American price");
  assert.ok(Math.abs(marketChance(-150, 130)! - 0.6 / (0.6 + 100 / 230)) < 1e-12);
  assert.equal(marketChance(null, 130), null);
  assert.equal(payout(150), 1.5);
  assert.ok(Math.abs(payout(-110)! - 100 / 110) < 1e-12);
});

test("scores: clustered errors, calibration and the bands", () => {
  const c = clustered([{ v: 1, key: "a" }, { v: 1, key: "a" }, { v: -1, key: "b" }, { v: 3, key: "c" }]);
  assert.equal(c.mean, 1);
  assert.equal(c.clusters, 3);
  assert.ok(Math.abs(c.se - Math.sqrt(0 + 4 + 4) / 4) < 1e-12);
  const rand = seeded(3);
  const rows = Array.from({ length: 4000 }, () => {
    const p = 0.1 + 0.8 * rand();
    return { p, y: rand() < p ? 1 : 0 };
  });
  const cal = calibrationFit(rows)!;
  assert.ok(Math.abs(cal.slope - 1) < 0.15 && Math.abs(cal.intercept) < 0.1, "a true forecast is calibrated");
  const bands = reliability(rows);
  assert.equal(bands.length, 10);
  assert.equal(bands.reduce((s, b) => s + b.n, 0), 4000);
  assert.equal(bands[0].n, 0);
  assert.ok(logLoss(1, 1) < 1e-5 && Number.isFinite(logLoss(0, 1)));
});

test("the four parts on hand-made games", () => {
  const row = (i: number, p: number, q: number, y: number, extra: Partial<TestRow> = {}): TestRow => ({
    id: `g${i}`, season: i % 2 ? 2019 : 2023, week: 1 + (i % 17), key: `${i % 2 ? 2019 : 2023}-${1 + (i % 17)}`, p, q, elo: 0.5, y, margin: 0, result: y ? 3 : -3, spread: 0, homeMl: -110, awayMl: -110, homeSpreadOdds: -110, awaySpreadOdds: -110, ...extra,
  });
  // A model that knows the result beats a coin-flip market, in both halves.
  const sharp = Array.from({ length: 400 }, (_, i) => row(i, i % 3 ? 0.8 : 0.2, 0.5, i % 3 ? 1 : 0));
  assert.equal(partA(sharp).pass, true);
  const blunt = sharp.map((r) => ({ ...r, p: 0.5, q: r.y ? 0.8 : 0.2 }));
  assert.equal(partA(blunt).pass, false);
  const c = partC(sharp);
  assert.equal(c.picks, 400);
  assert.equal(c.wins, 400);
  assert.equal(c.pass, true);
  assert.equal(partC(sharp.slice(0, 100)).pass, false, "fewer than 300 picks never pass");
  const d = partD(sharp.map((r) => ({ ...r, margin: r.y ? 5 : -5, spread: 0, result: r.y ? 3 : 0 })));
  assert.ok(d.pushes > 0, "a result on the line is a push");
  assert.equal(d.wins + d.pushes, d.picks);
  const shuffled = shuffleWithinWeek(sharp, seeded(1));
  for (const key of new Set(sharp.map((r) => r.key))) {
    const before = sharp.filter((r) => r.key === key).map((r) => r.p).sort();
    const after = shuffled.filter((r) => r.key === key).map((r) => r.p).sort();
    assert.deepEqual(after, before, "only moved within the same week");
  }
});

test("the results file: written by the registered test, verdicts follow its own numbers", () => {
  const r = nflGameResults;
  const register = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> };
  assert.ok(register.entries.some((e) => e.id === r.registerId));
  assert.deepEqual(r.train, [2006, 2017]);
  assert.deepEqual(r.test, [2018, 2025]);
  assert.equal(r.fit.coef.length, 6);
  const a = r.parts.find((p) => p.id === "A")!;
  assert.equal(a.pass, r.partA.mean > 0 && r.partA.t >= 2 && r.partA.firstHalf > 0 && r.partA.secondHalf > 0 && r.partA.placeboPassShare <= 0.05);
  const b = r.parts.find((p) => p.id === "B")!;
  assert.equal(b.pass, r.partB.slope != null && r.partB.slope >= 0.85 && r.partB.slope <= 1.15 && Math.abs(r.partB.intercept ?? 9) <= 0.1);
  for (const id of ["C", "D"] as const) {
    const t = id === "C" ? r.partC : r.partD;
    assert.equal(r.parts.find((p) => p.id === id)!.pass, t.pass && t.placeboPassShare <= 0.05);
  }
  assert.equal(r.passed.length, r.parts.filter((p) => p.pass).length);
  if (!a.pass) assert.match(r.headline, /market's win chances were better/);
  // The live prediction uses exactly the frozen numbers.
  const { rows } = walk(parseGamesCsv(fixture("games")), parseTeamWeekCsv(fixture("team-week")));
  const p = predict(r.fit, rows[rows.length - 1].f);
  assert.ok(p.home > 0 && p.home < 1 && Number.isFinite(p.margin));
});
