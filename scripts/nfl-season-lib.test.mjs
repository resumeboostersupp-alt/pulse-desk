// nfl2 (2026-12-20): the season file is built from nflverse, not ESPN (which refuses this site, so the old build stopped
// at its first request and the NFL tab stayed at week 12).
//   node --test scripts/nfl-season-lib.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { everywhereHosts } from "./refused-guard.mjs";
import { buildSeason, diffSeason, easternToUtc, parseCsv, pickCsv, redZoneFrom, seasonTeam } from "./nfl-season-lib.mjs";

test("the build script asks no host on the refused list (it read ESPN until 2026-12-20)", () => {
  const text = readFileSync(new URL("./nfl-build.mjs", import.meta.url), "utf8");
  const hosts = [...text.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase());
  assert.ok(hosts.length > 0);
  const refused = everywhereHosts();
  const hit = hosts.filter((h) => refused.some((r) => h === r || h.endsWith(`.${r}`)));
  assert.deepEqual(hit, []);
  assert.ok(hosts.every((h) => h === "github.com"), `only github.com (nflverse release files): ${hosts.join(", ")}`);
});

test("kickoffs in US Eastern become the right UTC instant on both sides of the clock change", () => {
  // 2026: daylight time ends 2026-11-01. A Thursday 20:15 game in September is 00:15 UTC the next day; in December 01:15.
  assert.equal(new Date(easternToUtc("2026-09-10", "20:20")).toISOString(), "2026-09-11T00:20:00.000Z");
  assert.equal(new Date(easternToUtc("2026-12-03", "20:15")).toISOString(), "2026-12-04T01:15:00.000Z");
  assert.equal(new Date(easternToUtc("2026-11-01", "13:00")).toISOString(), "2026-11-01T18:00:00.000Z");
  assert.equal(easternToUtc("bad", "x"), null);
});

test("CSV cells with quotes, commas and doubled quotes are read whole", () => {
  assert.deepEqual(parseCsv('a,b\n"x, y","say ""hi"""\n'), [["a", "b"], ["x, y", 'say "hi"']]);
  const rows = pickCsv('n,desc,k\n1,"a, ""b""\nnext",x\n2,plain,y\n', ["k", "n"], "t");
  assert.deepEqual(rows, [{ n: "1", k: "x" }, { n: "2", k: "y" }]);
  assert.throws(() => pickCsv("a,b\n1,2\n", ["c"], "t"), /missing column/);
});

const H = {
  games: "game_id,season,game_type,week,gameday,weekday,gametime,away_team,away_score,home_team,home_score,spread_line,total_line,roof,espn",
  stats: "player_id,player_display_name,team,game_id,week,season_type,carries,rushing_yards,rushing_tds,targets,receptions,receiving_yards,receiving_tds,attempts",
  roster: "season,team,position,status,full_name,gsis_id,espn_id,week",
};
const schedule = [
  H.games,
  "2026_13_KC_LA,2026,REG,13,2026-12-03,Thursday,20:15,KC,17,LA,10,2.5,47.5,dome,401873100",
  "2026_13_WAS_TEN,2026,REG,13,2026-12-06,Sunday,13:00,WAS,20,TEN,27,-3,41.5,outdoors,",
  "2026_15_CIN_CAR,2026,REG,15,2026-12-20,Sunday,13:00,CIN,,CAR,,1,44,outdoors,401873200",
  "2025_13_KC_LA,2025,REG,13,2025-12-03,Thursday,20:15,KC,1,LA,2,0,40,dome,1",
].join("\n");
const stats = [
  H.stats,
  "00-001,Patrick Mahomes,KC,2026_13_KC_LA,13,REG,4,22,0,0,0,0,0,38",
  "00-002,Backup QB,KC,2026_13_KC_LA,13,REG,0,0,0,0,0,0,0,2",
  "00-003,Travis Kelce,KC,2026_13_KC_LA,13,REG,0,0,0,9,7,80,1,0",
  "00-004,Kyren Williams,LA,2026_13_KC_LA,13,REG,18,90,1,3,2,11,0,0",
  "00-009,Long Snapper,LA,2026_13_KC_LA,13,REG,0,0,0,0,0,0,0,0",
  "00-005,Terry McLaurin,WAS,2026_13_WAS_TEN,13,REG,0,0,0,8,5,70,0,0",
  "00-006,Tony Pollard,TEN,2026_13_WAS_TEN,13,REG,20,100,2,1,1,5,0,0",
].join("\n");
const roster = [
  H.roster,
  "2026,KC,TE,ACT,Travis Kelce,00-003,15847,15",
  "2026,LA,RB,ACT,Kyren Williams,00-004,4430737,15",
  "2026,WAS,WR,RES,Terry McLaurin,00-005,3121422,15",
  "2026,TEN,RB,ACT,Tony Pollard,00-006,NA,14",
  "2026,TEN,RB,CUT,Tony Pollard,00-006,NA,13",
].join("\n");
const pbp = [
  { game_id: "2026_13_KC_LA", play_type: "run", yardline_100: "5", rusher_player_id: "00-004", receiver_player_id: "NA", touchdown: "1", td_player_id: "00-004", two_point_attempt: "0", interception: "0" },
  { game_id: "2026_13_KC_LA", play_type: "pass", yardline_100: "18", rusher_player_id: "NA", receiver_player_id: "00-003", touchdown: "0", td_player_id: "NA", two_point_attempt: "0", interception: "0" },
  { game_id: "2026_13_KC_LA", play_type: "pass", yardline_100: "2", rusher_player_id: "NA", receiver_player_id: "00-003", touchdown: "0", td_player_id: "NA", two_point_attempt: "1", interception: "0" },
  { game_id: "2026_13_KC_LA", play_type: "pass", yardline_100: "12", rusher_player_id: "NA", receiver_player_id: "00-003", touchdown: "0", td_player_id: "NA", two_point_attempt: "0", interception: "1" },
  { game_id: "2026_13_KC_LA", play_type: "no_play", yardline_100: "3", rusher_player_id: "00-004", receiver_player_id: "NA", touchdown: "0", td_player_id: "NA", two_point_attempt: "0", interception: "0" },
  { game_id: "2026_13_KC_LA", play_type: "run", yardline_100: "35", rusher_player_id: "00-004", receiver_player_id: "NA", touchdown: "0", td_player_id: "NA", two_point_attempt: "0", interception: "0" },
];

test("red-zone looks: runs and passes from inside the 20, not two-point tries, interceptions or no-plays", () => {
  const rz = redZoneFrom(pbp);
  assert.deepEqual(rz.get("2026_13_KC_LA|00-004"), { rz: 1, rztd: 1 });
  assert.deepEqual(rz.get("2026_13_KC_LA|00-003"), { rz: 1, rztd: 0 });
});

test("a built season keeps ESPN's ids, the file's team abbreviations, the closing line's sign and the passer with the most attempts", () => {
  const s = buildSeason({ season: 2026, scheduleText: schedule, statsText: stats, rosterText: roster, pbpRows: pbp, builtAt: "2026-12-20T11:20:00.000Z" });
  assert.equal(s.games.length, 2, "two finished 2026 games; the unplayed one and last season's are left out");
  const kc = s.games.find((g) => g.gameId === "2026_13_KC_LA");
  assert.equal(kc.id, "401873100", "ESPN's game id from the schedule's espn column");
  assert.equal(kc.home, "LAR");
  assert.equal(kc.away, "KC");
  assert.equal(kc.date, "2026-12-04", "UTC date of a Thursday-night kickoff");
  assert.equal(kc.kickoff, "2026-12-04T01:15:00.000Z");
  assert.equal(kc.homeSpread, -2.5, "nflverse's +2.5 (home favoured) is the file's -2.5");
  assert.equal(kc.total, 47.5);
  assert.equal(kc.indoor, true);
  assert.deepEqual(kc.qb.away, { pid: "00-001", name: "Patrick Mahomes", gsis: "00-001" }, "no ESPN id on the roster file: the nflverse id");
  assert.ok(!kc.lines.some((l) => l.name === "Long Snapper"), "a player with no carry, target or catch has no line");
  const kelce = kc.lines.find((l) => l.name === "Travis Kelce");
  assert.equal(kelce.pid, "15847", "ESPN's player id, so rows built before keep joining");
  assert.deepEqual([kelce.tgt, kelce.rec, kelce.recy, kelce.rectd, kelce.rz, kelce.rztd], [9, 7, 80, 1, 1, 0]);
  const was = s.games.find((g) => g.gameId === "2026_13_WAS_TEN");
  assert.equal(was.id, "2026_13_WAS_TEN", "no ESPN id: the nflverse game id");
  assert.equal(was.away, "WSH");
  assert.equal(was.homeSpread, 3, "nflverse's -3 (away favoured) is the file's +3");
  assert.equal(was.indoor, false);
  assert.equal(s.throughWeek, 13);
  assert.equal(s.newestKickoff, "2026-12-06T18:00:00.000Z");
  assert.equal(s.rosterWeek, 15);
  assert.deepEqual(s.rosterTeam, { 15847: "KC", 4430737: "LAR" }, "active in the newest roster week only; Pollard's newest row is week 14");
  assert.deepEqual(s.reserve, { 3121422: { team: "WSH", name: "Terry McLaurin" } });
  assert.equal(s.pos["00-006"], "RB");
});

test("a renamed nflverse column stops the build instead of writing zeros", () => {
  assert.throws(() => buildSeason({ season: 2026, scheduleText: schedule.replace("spread_line", "spread"), statsText: stats, rosterText: roster, pbpRows: [], builtAt: "x" }), /missing column\(s\) spread_line/);
});

test("the diff names new games and stored games whose score changed", () => {
  const next = { games: [{ id: "1", week: 1, home: "A", away: "B", homePts: 3, awayPts: 0 }, { id: "2", week: 2, home: "A", away: "B", homePts: 7, awayPts: 0 }] };
  const prior = { games: [{ id: "1", week: 1, home: "A", away: "B", homePts: 3, awayPts: 7 }, { id: "9", week: 1, home: "C", away: "D", homePts: 1, awayPts: 0 }] };
  assert.deepEqual(diffSeason(prior, next), { added: ["2"], changed: ["1"], dropped: ["9"] });
  assert.equal(seasonTeam("WAS"), "WSH");
  assert.equal(seasonTeam("JAX"), "JAX");
});

test("the committed season file is built from nflverse and has every week through its throughWeek", async () => {
  const text = readFileSync(new URL("../src/lib/nfl-season.ts", import.meta.url), "utf8");
  const mark = "export const nflSeason: NflSeason = ";
  const season = JSON.parse(text.slice(text.indexOf(mark) + mark.length).trim().replace(/;$/, ""));
  assert.match(season.source ?? "", /nflverse/);
  const weeks = new Set(season.games.map((g) => g.week));
  for (let w = 1; w <= season.throughWeek; w++) assert.ok(weeks.has(w), `week ${w}`);
  assert.ok(season.throughWeek >= 15, "built after week 15 started");
  assert.ok(season.games.every((g) => g.gameId), "every game carries its nflverse id");
});

test("nfl2-qb: a side's quarterback is the passer with the most attempts in play-by-play, ties to the first dropback", async () => {
  const { startersFrom } = await import("./nfl-season-lib.mjs");
  const play = (passer, kind) => ({ game_id: "G", posteam: "NE", passer_player_id: passer, pass_attempt: kind === "sack" || kind === "pass" || kind === "two" ? "1" : "0", sack: kind === "sack" ? "1" : "0", two_point_attempt: kind === "two" ? "1" : "0" });
  // B's first dropback (a sack) comes before A's first pass; each then throws twice: B wins the tie.
  const rows = [play("B", "sack"), play("A", "pass"), play("A", "pass"), play("B", "pass"), play("B", "pass"), play("A", "two"), play("A", "sack")];
  assert.deepEqual(startersFrom(rows).get("G|NE"), { gsis: "B", attempts: 2 });
  assert.deepEqual(startersFrom([...rows, play("A", "pass")]).get("G|NE"), { gsis: "A", attempts: 3 });
  assert.equal(startersFrom([play("C", "sack")]).get("G|NE"), undefined, "a side with only sacks has no passer");
});

test("nfl2-qb: the committed season file names the play-by-play quarterback with his gsis id (2026_12_NE_LAC: DeVito, not the schedule's Maye)", () => {
  const text = readFileSync(new URL("../src/lib/nfl-season.ts", import.meta.url), "utf8");
  const mark = "export const nflSeason: NflSeason = ";
  const s = JSON.parse(text.slice(text.indexOf(mark) + mark.length).trim().replace(/;$/, ""));
  const g = s.games.find((x) => x.gameId === "2026_12_NE_LAC");
  assert.equal(g.qb.away.gsis, "00-0038476");
  assert.match(g.qb.away.name, /DeVito/);
  assert.ok(s.games.every((x) => !x.qb.home || x.qb.home.gsis), "every side with a passer carries a gsis id");
});
