import { test } from "node:test";
import assert from "node:assert/strict";
import { isMensGame, lineChance, matchHoops, normSchool, parseSked, schoolOf, schoolForms, seasonOf, skedDate } from "./college-hoops.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed on 2026-12-02 from the T-Rank season file this site stopped reading on 2026-12-28: seven rows, each cut to its first
// 25 fields. The two 12/1 rows were played (their chances are already the result, 1 and 0); Bob Jones and Mitchell are
// non-Division I opponents shown at 100%.
const ROWS = JSON.parse(String.raw`[["Loyola MDDayton12-2","12/2/26","Pat at A10","355 Loyola MD at 115 Dayton","Dayton -20.3, 78-58 (96%)",19.391963909940813,0,0,"Loyola MD",93.78921925900322,115.1443724641352,0.08634724894468282,0.03637828599430091,58.07155206888032,"Dayton",110.24638688647491,101.79101295054419,0.7145636703544492,0.9636217140056991,78.41096185660342,66.26530345704509,"","",0,""],["Georgia TechMississippi St.12-2","12/2/26","ACC at SEC","149 Georgia Tech at 60 Mississippi St.","Mississippi St. -14.0, 86-72 (89%)",47.17444919019985,0,0,"Georgia Tech",107.33374248257864,109.78355238255729,0.43547973777976196,0.11438000144036972,72.09385365631384,"Mississippi St.",117.26143605487238,100.38314471110004,0.8565877855467994,0.8856199985596303,86.13777700074827,72.25494941422667,"Georgia Tech","",0,""],["StanfordTexas A&M12-2","12/2/26","ACC at SEC","97 Stanford at 27 Texas A&M","Texas A&M -12.1, 82-70 (86%)",57.64062702955732,0,0,"Stanford",109.01792694778962,103.29827371685434,0.6501626481654901,0.13751420996793462,69.88051143001607,"Texas A&M",120.87618327475094,97.63294115521333,0.9209878814862666,0.8624857900320654,81.97767278663049,70.89705785704002,"Stanford","",0,""],["Boston CollegeGeorgia12-1","12/1/26","ACC at SEC","96 Boston College at 58 Georgia","Georgia -8.3, 74-65 (80%)",52.89089822378064,0,0,"Boston College",111.35198324605842,106.1101739857575,0.6351813431802502,0,65.3162586907703,"Georgia",119.4359447365385,100.92967828047342,0.873922629551281,1,73.65403279203191,62.758258679346206,"Boston College","",1,"Georgia, 68-61"],["South CarolinaN.C. State12-1","12/1/26","SEC at ACC","71 South Carolina at 44 N.C. State","N.C. State -6.5, 76-70 (73%)",63.4987617266723,0,0,"South Carolina",112.51802444857334,102.31947888757288,0.7488810938698658,1,69.79516336557164,"N.C. State",124.44379158710588,103.58565942934926,0.8918458032415995,0,76.24917500220306,64.6651105747025,"South Carolina","",1,"South Carolina, 72-68"],["Bob JonesGardner Webb12-2","12/2/26","D2 at BSth","0 Bob Jones at 344 Gardner Webb","Gardner Webb (100%)",-15.150826099462599,99,0,"Bob Jones",76.986,125.612,0.00357537531493574,0.016799107277726242,56.35671853076857,"Gardner Webb",102.01694308366052,116.84457285887338,0.17355832681074645,0.9832008927222737,80.28396877040304,67.6537426207971,"","",0,""],["MitchellCentral Connecticut12-3","12/3/26","D2 at NEC","0 Mitchell at 345 Central Connecticut","Central Connecticut (100%)",-17.41861357000363,99,0,"Mitchell",76.986,125.612,0.00357537531493574,0.016969669520753915,50.65548858274882,"Central Connecticut",97.30784216688569,111.55065568329421,0.1720894135874194,0.983030330479246,72.09773120451698,63.69554468128925,"","",0,""]]`);
const games = parseSked(ROWS);
const NOW = Date.parse("2026-12-02T14:00:00Z");

// Polymarket's shape for a men's college game (2026-12-01 gamma events, slug cbb-...): school and nickname on both
// sides, the first side as the one outcome, rules starting "In the upcoming CBB game".
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Georgia Tech Yellow Jackets vs. Mississippi State Bulldogs", category: "Sports", closesAt: "2026-12-03T00:00:00Z",
  rules: "In the upcoming CBB game between Georgia Tech Yellow Jackets and Mississippi State Bulldogs, originally scheduled for Wednesday, December 2, 2026 at 7:00 PM ET (as of creation of the first market related to the event):\nIf the Georgia Tech Yellow Jackets win, the market will resolve to \"Georgia Tech Yellow Jackets\".",
  outcomes: [{ label: "Georgia Tech Yellow Jackets", price: 0.12 }], ...over,
});

test("the season file parses; played rows and rows whose line disagrees are refused at match time", () => {
  assert.equal(skedDate("12/2/26"), "2026-12-02");
  assert.equal(seasonOf(NOW), 2027);
  assert.equal(seasonOf(Date.parse("2027-03-20T00:00:00Z")), 2027);
  assert.deepEqual(lineChance("Dayton -20.3, 78-58 (96%)"), { team: "Dayton", chance: 0.96 });
  assert.deepEqual(lineChance("Gardner Webb (100%)"), { team: "Gardner Webb", chance: 1 });
  assert.equal(lineChance("nonsense"), null);
  const dayton = games.find((g) => g.team2 === "Dayton");
  assert.ok(dayton);
  assert.equal(dayton.date, "2026-12-02");
  assert.equal(dayton.home, "Dayton");
  assert.ok(Math.abs(dayton.p2 - 0.9636) < 0.001);
  assert.equal(dayton.played, false);
  // The played 12/1 rows carry 1 and 0, which disagree with their pre-game line, so they are not kept at all.
  assert.ok(!games.some((g) => g.date === "2026-12-01"));
  assert.deepEqual(parseSked({}), []);
  assert.deepEqual(parseSked([[1, 2, 3]]), []);
});

test("school names: nicknames dropped, St. read as State, the longest school wins", () => {
  const teams = ["North Carolina", "N.C. State", "Mississippi", "Mississippi St.", "Mississippi Valley St.", "St. John's", "Texas A&M", "Texas A&M Corpus Chris", "Connecticut", "Central Connecticut"];
  assert.equal(normSchool("Texas A&M"), "texas a m");
  assert.ok(schoolForms("Mississippi St.").includes("mississippi state"));
  assert.equal(schoolOf("North Carolina State Wolfpack", teams), "N.C. State");
  assert.equal(schoolOf("North Carolina Tar Heels", teams), "North Carolina");
  assert.equal(schoolOf("Mississippi State Bulldogs", teams), "Mississippi St.");
  assert.equal(schoolOf("Mississippi Valley State Delta Devils", teams), "Mississippi Valley St.");
  assert.equal(schoolOf("Ole Miss Rebels", teams), "Mississippi");
  assert.equal(schoolOf("St. John's Red Storm", teams), "St. John's");
  assert.equal(schoolOf("Texas A&M-Corpus Christi Islanders", teams), "Texas A&M Corpus Chris");
  assert.equal(schoolOf("Texas A&M Aggies", teams), "Texas A&M");
  assert.equal(schoolOf("Connecticut Huskies", teams), "Connecticut");
  assert.equal(schoolOf("UConn Huskies", teams), "Connecticut");
  assert.equal(schoolOf("Central Connecticut Blue Devils", teams), "Central Connecticut");
  assert.equal(schoolOf("Duke Blue Devils", teams), null);
});

test("a Polymarket or Kalshi college game is matched to its one game, and its words alone say it is one", () => {
  const hit = matchHoops(q(), games, NOW);
  assert.ok(hit);
  assert.equal(hit.game.team2, "Mississippi St.");
  assert.equal(hit.picks[0].team, "Georgia Tech");
  assert.equal(isMensGame(q()), true);
  // The home side's outcome, Kalshi-style title with "at".
  const kalshi = q({ venue: "kalshi", title: "Stanford at Texas A&M", rules: "If Texas A&M wins the Stanford at Texas A&M men's college basketball game on Dec 2, 2026, the market resolves to Yes.", closesAt: "2026-12-09T00:00:00Z", outcomes: [{ label: "Texas A&M", price: 0.85 }] });
  assert.equal(matchHoops(kalshi, games, NOW)?.picks[0].team, "Texas A&M");
  assert.equal(isMensGame(kalshi), true);
  assert.equal(isMensGame(q({ title: "Georgia Tech Yellow Jackets vs. Mississippi State Bulldogs: Spread -13.5" })), false);
  assert.equal(isMensGame(q({ rules: "In the upcoming women's college basketball game between Georgia Tech Yellow Jackets and Mississippi State Bulldogs" })), false);
  assert.equal(isMensGame(q({ title: "Lakers vs. Celtics", rules: "In the upcoming NBA game between the Lakers and the Celtics" })), false);
});

test("questions that must NOT match", () => {
  const none = (over: Partial<OutsideQuestion>, now = NOW) => assert.equal(matchHoops(q(over), games, now), null, over.title ?? JSON.stringify(over));
  none({ title: "Georgia Tech Yellow Jackets vs. Mississippi State Bulldogs: Spread -13.5" });
  none({ title: "Georgia Tech Yellow Jackets vs. Mississippi State Bulldogs: O/U 158.5" });
  // The women's game between the same schools, and a football game.
  none({ rules: "In the upcoming women's college basketball game between Georgia Tech Yellow Jackets and Mississippi State Bulldogs, December 2, 2026" });
  none({ rules: "In the upcoming college football game between Georgia Tech Yellow Jackets and Mississippi State Bulldogs, December 2, 2026" });
  // The wrong day, a pair that does not meet, and after the close (the game has begun).
  none({ rules: "In the upcoming CBB game between Georgia Tech Yellow Jackets and Mississippi State Bulldogs, originally scheduled for Thursday, December 3, 2026" });
  none({ title: "Georgia Tech Yellow Jackets vs. Dayton Flyers" });
  none({}, Date.parse("2026-12-03T00:05:00Z"));
  // A played game (12/1) is not read.
  none({ title: "Boston College Eagles vs. Georgia Bulldogs", rules: "In the upcoming CBB game between Boston College Eagles and Georgia Bulldogs, originally scheduled for Tuesday, December 1, 2026", closesAt: "2026-12-01T22:00:00Z", outcomes: [{ label: "Boston College Eagles", price: 0.2 }] }, Date.parse("2026-12-01T15:00:00Z"));
  // An outcome naming neither team.
  none({ outcomes: [{ label: "Yes", price: 0.5 }] });
});

test("review: a school's name is resolved against the whole season, not only that day's teams", () => {
  // Only North Carolina plays on the day; "North Carolina Central Eagles" must not become North Carolina.
  const teams = ["North Carolina", "North Carolina Central", "Texas", "Texas Southern"];
  assert.equal(schoolOf("North Carolina Central Eagles", teams), "North Carolina Central");
  // Even when the longer school is not on the list (bp15): no match, not the shorter one.
  assert.equal(schoolOf("North Carolina Central Eagles", ["North Carolina", "Duke"]), null);
  assert.equal(schoolOf("Kansas St.", ["Kansas", "Kansas State"]), "Kansas State");
  assert.equal(schoolOf("Kansas St.", ["Kansas"]), null);
  assert.equal(schoolOf("Texas Southern Tigers", teams), "Texas Southern");
});
