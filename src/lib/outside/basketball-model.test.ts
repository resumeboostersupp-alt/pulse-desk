import { test } from "node:test";
import assert from "node:assert/strict";
import basketballModelReader, { NBA_TEAMS, buildTeamModelRead, findTeamGame, isNbaGame, leagueTeam, loadDRatingsDay, monthDayYear, pageTeam, parseDRatings, questionDay } from "./basketball-model.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://www.dratings.com/predictor/nba-basketball-predictions/ (2026-12-01, US evening): the
// upcoming table (two games), one game in progress, one finished; icons, tooltips and table heads dropped.
const DAY1 = `<h2 class="heading-3 mb--08">Upcoming Games for December 1, 2026</h2><table class="table tablesaw tablesaw-swipe mb--16" data-tablesaw-minimap="" data-tablesaw-mode="swipe"><tbody class="table-body"><tr><td class="ta--left"><a class="d--b" href="/predictor/nba-basketball-predictions/cd1e42a8-8b15-5840-92d9-57aea7b2e3b3"><time class="time-long" datetime="2026-12-02T03:10:00Z"><span class="tc--blackT ts--down1">12/02/2026</span><br>03:10 AM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/330-utah-jazz">Utah Jazz</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(4-17)</span></span><br /><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/316-golden-state-warriors">Golden State Warriors</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(11-9)</span></span></td><td class="table-division"><span class="tc--red">33.9%</span><br /><span class="tc--green">66.1%</span></td><td><div class="offshore-sportsbook">+161<br />-180</div><div class="vegas-sportsbook">+165<br />-180</div></td><td><div class="offshore-sportsbook">+4½-110<br />-4½-108</div><div class="vegas-sportsbook">+4½-110<br />-4-110</div></td><td class="table-division">106.3<br />111.4</td><td>217.7</td><td><div class="offshore-sportsbook">o216½-110<br />u217-110</div><div class="vegas-sportsbook">o216½-110<br />u216½-110</div></td><td class="table-division"><div class="offshore-sportsbook"></div><div class="vegas-sportsbook"></div></td><td><a class="d--b" href="/predictor/nba-basketball-predictions/cd1e42a8-8b15-5840-92d9-57aea7b2e3b3"></a></td></tr><tr><td class="ta--left"><a class="d--b" href="/predictor/nba-basketball-predictions/93877b24-e4df-5d6a-a31f-dfaf118ee828"><time class="time-long" datetime="2026-12-02T04:10:00Z"><span class="tc--blackT ts--down1">12/02/2026</span><br>04:10 AM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/327-minnesota-timberwolves">Minnesota Timberwolves</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(15-6)</span></span><br /><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/329-portland-trail-blazers">Portland Trail Blazers</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(14-6)</span></span></td><td class="table-division"><span class="tc--red">44.6%</span><br /><span class="tc--green">55.4%</span></td><td><div class="offshore-sportsbook">+151<br />-140</div><div class="vegas-sportsbook">+150<br />-170</div></td><td><div class="offshore-sportsbook">+4-107<br />-2½-110</div><div class="vegas-sportsbook">+4-110<br />-4-110</div></td><td class="table-division">108.9<br />111.0</td><td>219.9</td><td><div class="offshore-sportsbook">o217½-110<br />u220½-115</div><div class="vegas-sportsbook">o219-110<br />u219½-110</div></td><td class="table-division"><div class="offshore-sportsbook"><div class="check check--volatility check--volatility--3"><span class="srt">Volatility Bet Value Active</span></div></div><div class="vegas-sportsbook"></div></td><td><a class="d--b" href="/predictor/nba-basketball-predictions/93877b24-e4df-5d6a-a31f-dfaf118ee828"></a></td></tr></tbody></table><div class="grid"><div class="grid-box grid-box--S--6 mb--16"><div class="button button--icon button--icon--reverse button--disabled"><span class="button-content">Games for Nov 30, 2026</span><span class="button-icon"></span></div></div><div class="grid-box grid-box--S--6 mb--16"><a class="button button--icon" href="/predictor/nba-basketball-predictions/upcoming/2#scroll-upcoming"><span class="button-content">Games for Dec 2, 2026</span><span class="button-icon"></span></a></div></div></div><div class="mb--36" id="scroll-in-progress"><h2 class="heading-3 mb--08">Games In Progress</h2><table class="table tablesaw tablesaw-swipe mb--16" data-tablesaw-minimap="" data-tablesaw-mode="swipe"><tbody class="table-body"><tr><td class="ta--left"><a href="/predictor/nba-basketball-predictions/344c0d01-f9f7-5dca-a904-def58f890ed0"><time class="time-long" datetime="2026-12-02T00:10:00Z"><span class="tc--blackT ts--down1">12/02/2026</span><br>12:10 AM</time></a></td><td class="ta--left tf--body"><span class="d--ib lh--12">Indiana Pacers <span class="t--nowrap tc--blackT tf--mono ts--down1">(6-14)</span></span><br /><span class="d--ib lh--12">Cleveland Cavaliers <span class="t--nowrap tc--blackT tf--mono ts--down1">(9-11)</span></span></td><td class="table-division"><span class="tc--red">46.2%</span><br /><span class="tc--green">53.8%</span></td><td><div class="offshore-sportsbook">+105<br />-120</div><div class="vegas-sportsbook">+110<br />-120</div></td><td><div class="offshore-sportsbook">+2-105<br />-1½-105</div><div class="vegas-sportsbook">+1½-105<br />-1½-110</div></td><td class="table-division">234.2</td><td><div class="offshore-sportsbook">o235-110<br />u235½-110</div><div class="vegas-sportsbook">o235-110<br />u235½-110</div></td><td class="table-division">4th Q <br /><span class="t--nowrap tc--blackT tf--mono ts--down1">00:29</span></td><td>124<br />107</td></tr></tbody></table></div><div class="mb--36" id="scroll-completed"><h2 class="heading-3 mb--08">Completed Games</h2><table class="table tablesaw tablesaw-swipe mb--16" data-tablesaw-minimap="" data-tablesaw-mode="swipe"><tbody class="table-body"><tr><td class="ta--left"><a href="/predictor/nba-basketball-predictions/2f270237-9f47-53ea-952f-27110315b708"><time class="time-long" datetime="2026-12-01T03:10:00Z"><span class="tc--blackT ts--down1">12/01/2026</span><br>03:10 AM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/324-new-orleans-pelicans">New Orleans Pelicans</a></span><br /><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/320-sacramento-kings">Sacramento Kings</a></span></td><td class="table-division"><span class="tc--green">55.1%</span><br /><span class="tc--red">44.9%</span></td><td><div class="offshore-sportsbook">-125<br />+105</div><div class="vegas-sportsbook">-125<br />+110</div></td><td><div class="offshore-sportsbook">-1½-110<br />+2-115</div><div class="vegas-sportsbook">-2-105<br />+2-110</div></td><td>113<br />105</td><td class="table-division"><span class="offshore-sportsbook">-0.63023</span><span class="vegas-sportsbook">-0.61904</span></td><td>-0.59539</td></tr></tbody></table><a class="button" href="/predictor/nba-basketball-predictions/completed/2#scroll-completed">Load More Games</a></div><div class="layout-space" id="scroll-season"><div class="heading heading--stack mb--2">`;
// Trimmed from https://www.dratings.com/predictor/nba-basketball-predictions/upcoming/2 (2026-12-01): four of the
// eleven upcoming games.
const DAY2 = `<h2 class="heading-3 mb--08">Upcoming Games for December 2, 2026</h2><table class="table tablesaw tablesaw-swipe mb--16" data-tablesaw-minimap="" data-tablesaw-mode="swipe"><tbody class="table-body"><tr><td class="ta--left"><a class="d--b" href="/predictor/nba-basketball-predictions/d5263b38-3bd0-5476-a023-79600146c7ca"><time class="time-long" datetime="2026-12-03T00:10:00Z"><span class="tc--blackT ts--down1">12/03/2026</span><br>12:10 AM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/326-denver-nuggets">Denver Nuggets</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(11-8)</span></span><br /><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/304-philadelphia-76ers">Philadelphia 76ers</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(16-5)</span></span></td><td class="table-division"><span class="tc--green">58.4%</span><br /><span class="tc--red">41.6%</span></td><td><div class="offshore-sportsbook"><br /></div><div class="vegas-sportsbook"><br /></div></td><td><div class="offshore-sportsbook"><br /></div><div class="vegas-sportsbook"><br /></div></td><td class="table-division">115.2<br />112.3</td><td>227.5</td><td><div class="offshore-sportsbook"><br /></div><div class="vegas-sportsbook"><br /></div></td><td class="table-division"><div class="offshore-sportsbook"></div><div class="vegas-sportsbook"></div></td><td><a class="d--b" href="/predictor/nba-basketball-predictions/d5263b38-3bd0-5476-a023-79600146c7ca"></a></td></tr><tr><td class="ta--left"><a class="d--b" href="/predictor/nba-basketball-predictions/bf57d24a-5510-5bee-8821-dee64d8d0a4c"><time class="time-long" datetime="2026-12-03T00:40:00Z"><span class="tc--blackT ts--down1">12/03/2026</span><br>12:40 AM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/312-charlotte-hornets">Charlotte Hornets</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(5-14)</span></span><br /><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/301-boston-celtics">Boston Celtics</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(13-8)</span></span></td><td class="table-division"><span class="tc--red">15.4%</span><br /><span class="tc--green">84.6%</span></td><td><div class="offshore-sportsbook">+450<br />-650</div><div class="vegas-sportsbook"><br /></div></td><td><div class="offshore-sportsbook">+13-110<br />-12½-110</div><div class="vegas-sportsbook"><br /></div></td><td class="table-division">99.6<br />110.2</td><td>209.8</td><td><div class="offshore-sportsbook">o206½-110<br />u206½-110</div><div class="vegas-sportsbook"><br /></div></td><td class="table-division"><div class="offshore-sportsbook"></div><div class="vegas-sportsbook"></div></td><td><a class="d--b" href="/predictor/nba-basketball-predictions/bf57d24a-5510-5bee-8821-dee64d8d0a4c"></a></td></tr><tr><td class="ta--left"><a class="d--b" href="/predictor/nba-basketball-predictions/5fb22e5e-515b-52d6-80a4-83cf8547ea89"><time class="time-long" datetime="2026-12-03T01:10:00Z"><span class="tc--blackT ts--down1">12/03/2026</span><br>01:10 AM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/318-los-angeles-lakers">Los Angeles Lakers</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(16-5)</span></span><br /><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/324-new-orleans-pelicans">New Orleans Pelicans</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(7-15)</span></span></td><td class="table-division"><span class="tc--green">75.7%</span><br /><span class="tc--red">24.3%</span></td><td><div class="offshore-sportsbook"><br /></div><div class="vegas-sportsbook"><br /></div></td><td><div class="offshore-sportsbook"><br /></div><div class="vegas-sportsbook"><br /></div></td><td class="table-division">119.8<br />111.9</td><td>231.7</td><td><div class="offshore-sportsbook"><br /></div><div class="vegas-sportsbook"><br /></div></td><td class="table-division"><div class="offshore-sportsbook"></div><div class="vegas-sportsbook"></div></td><td><a class="d--b" href="/predictor/nba-basketball-predictions/5fb22e5e-515b-52d6-80a4-83cf8547ea89"></a></td></tr><tr><td class="ta--left"><a class="d--b" href="/predictor/nba-basketball-predictions/0ff24b04-0c69-5173-9fe7-ec7ad337fb7e"><time class="time-long" datetime="2026-12-03T03:40:00Z"><span class="tc--blackT ts--down1">12/03/2026</span><br>03:40 AM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/327-minnesota-timberwolves">Minnesota Timberwolves</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(15-6)</span></span><br /><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/317-los-angeles-clippers">Los Angeles Clippers</a> <span class="t--nowrap tc--blackT tf--mono ts--down1">(4-15)</span></span></td><td class="table-division"><span class="tc--green">71.3%</span><br /><span class="tc--red">28.7%</span></td><td><div class="offshore-sportsbook"><br /></div><div class="vegas-sportsbook"><br /></div></td><td><div class="offshore-sportsbook"><br /></div><div class="vegas-sportsbook"><br /></div></td><td class="table-division">114.2<br />107.8</td><td>222.0</td><td><div class="offshore-sportsbook"><br /></div><div class="vegas-sportsbook"><br /></div></td><td class="table-division"><div class="offshore-sportsbook"></div><div class="vegas-sportsbook"></div></td><td><a class="d--b" href="/predictor/nba-basketball-predictions/0ff24b04-0c69-5173-9fe7-ec7ad337fb7e"></a></td></tr></tbody></table><div class="grid"><div class="grid-box grid-box--S--6 mb--16"><a class="button button--icon button--icon--reverse" href="/predictor/nba-basketball-predictions/#scroll-upcoming"><span class="button-content">Games for Dec 1, 2026</span><span class="button-icon button-icon--disabled"></span></a></div><div class="grid-box grid-box--S--6 mb--16"><a class="button button--icon" href="/predictor/nba-basketball-predictions/upcoming/3#scroll-upcoming"><span class="button-content">Games for Dec 3, 2026</span><span class="button-icon"></span></a></div></div></div><div class="mb--36" id="scroll-in-progress"><h2 class="heading-3 mb--08">Games In Progress</h2><table class="table tablesaw tablesaw-swipe mb--16" data-tablesaw-minimap="" data-tablesaw-mode="swipe"><tbody class="table-body"><tr><td class="ta--left"><a href="/predictor/nba-basketball-predictions/fa618029-cd09-5a0c-a32b-daaf36521edc"><time class="time-long" datetime="2026-12-02T00:40:00Z"><span class="tc--blackT ts--down1">12/02/2026</span><br>12:40 AM</time></a></td><td class="ta--left tf--body"><span class="d--ib lh--12">Atlanta Hawks <span class="t--nowrap tc--blackT tf--mono ts--down1">(13-6)</span></span><br /><span class="d--ib lh--12">Miami Heat <span class="t--nowrap tc--blackT tf--mono ts--down1">(12-7)</span></span></td><td class="table-division"><span class="tc--red">43.6%</span><br /><span class="tc--green">56.4%</span></td><td><div class="offshore-sportsbook">+140<br />-160</div><div class="vegas-sportsbook">+130<br />-145</div></td><td><div class="offshore-sportsbook">+3½-105<br />-3½-110</div><div class="vegas-sportsbook">+3-105<br />-3-110</div></td><td class="table-division">235.0</td><td><div class="offshore-sportsbook">o235½-110<br />u235½-110</div><div class="vegas-sportsbook">o236-110<br />u236½-110</div></td><td class="table-division">3rd Q <br /><span class="t--nowrap tc--blackT tf--mono ts--down1">END-</span></td><td>76<br />80</td></tr></tbody></table></div><div class="mb--36" id="scroll-completed"><h2 class="heading-3 mb--08">Completed Games</h2><table class="table tablesaw tablesaw-swipe mb--16" data-tablesaw-minimap="" data-tablesaw-mode="swipe"><tbody class="table-body"><tr><td class="ta--left"><a href="/predictor/nba-basketball-predictions/f4a75967-efbe-57ba-a986-d2a1d4db6a36"><time class="time-long" datetime="2026-12-02T00:10:00Z"><span class="tc--blackT ts--down1">12/02/2026</span><br>12:10 AM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/323-memphis-grizzlies">Memphis Grizzlies</a></span><br /><span class="table-cell--mw d--ib lh--12"><a href="/teams/nba-basketball-ratings/304-philadelphia-76ers">Philadelphia 76ers</a></span></td><td class="table-division"><span class="tc--red">34.8%</span><br /><span class="tc--green">65.2%</span></td><td><div class="offshore-sportsbook">+150<br />-162</div><div class="vegas-sportsbook">+150<br />-170</div></td><td><div class="offshore-sportsbook">+4-110<br />-4-105</div><div class="vegas-sportsbook">+4-110<br />-4-110</div></td><td>97<br />103</td><td class="table-division"><span class="offshore-sportsbook">-0.49890</span><span class="vegas-sportsbook">-0.49182</span></td><td>-0.42836</td></tr></tbody></table><a class="button" href="/predictor/nba-basketball-predictions/completed/2#scroll-completed">Load More Games</a></div><div class="layout-space" id="scroll-season"><div class="heading heading--stack mb--2">`;

const NOW = Date.parse("2026-12-02T02:30:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Jazz vs. Warriors", category: "Sports", closesAt: "2026-12-02T04:00:00Z",
  rules: "In the upcoming NBA game between Jazz and Warriors, originally scheduled for Tuesday, December 1, 2026 at 11:00 PM ET (as of creation of the first market related to the event): If the Jazz win, the market will resolve to \"Jazz\". If the Warriors win, the market will resolve to \"Warriors\".",
  outcomes: [{ label: "Jazz", price: 0.365 }], ...over,
});

test("a DRatings page parses: only the upcoming table, both chances adding to 100%, and the links to other days", () => {
  const p = parseDRatings(DAY1);
  assert.equal(p.day, "2026-12-01");
  assert.equal(p.games.length, 2);
  const g = p.games[0];
  assert.equal(g.a, "Utah Jazz");
  assert.equal(g.b, "Golden State Warriors");
  assert.ok(Math.abs(g.pA - 0.339) < 1e-9 && Math.abs(g.pB - 0.661) < 1e-9);
  assert.equal(g.mlA, "+165");
  assert.equal(g.mlB, "-180");
  assert.equal(g.scoreA, 106.3);
  assert.equal(g.start, "2026-12-02T03:10:00.000Z");
  assert.deepEqual(p.links, [{ day: "2026-12-02", path: "/predictor/nba-basketball-predictions/upcoming/2" }]);
  assert.equal(parseDRatings(DAY2).games.length, 4);
  assert.deepEqual(parseDRatings("<html>Just a moment...</html>"), { day: null, games: [], links: [] });
  assert.deepEqual(parseDRatings(""), { day: null, games: [], links: [] });
  // A row whose chances do not add up is dropped.
  assert.equal(parseDRatings(DAY1.replace("33.9%", "43.9%")).games.length, 1);
});

test("dates as DRatings writes them", () => {
  assert.equal(monthDayYear("December 5, 2026"), "2026-12-05");
  assert.equal(monthDayYear("Dec 12, 2026"), "2026-12-12");
  assert.equal(monthDayYear("Sept 3, 2027"), "2027-09-03");
  assert.equal(monthDayYear("tomorrow"), null);
});

test("NBA team names are matched strictly", () => {
  assert.equal(leagueTeam("Trail Blazers", NBA_TEAMS)?.abbr, "POR");
  assert.equal(leagueTeam("76ers", NBA_TEAMS)?.abbr, "PHI");
  assert.equal(leagueTeam("LA Clippers", NBA_TEAMS)?.abbr, "LAC");
  assert.equal(leagueTeam("Los Angeles L", NBA_TEAMS)?.abbr, "LAL");
  assert.equal(leagueTeam("Los Angeles", NBA_TEAMS), null);
  assert.equal(leagueTeam("Warrior", NBA_TEAMS), null);
  // The page's own names are taken only in full.
  assert.equal(pageTeam("Golden State Warriors", NBA_TEAMS)?.abbr, "GSW");
  assert.equal(pageTeam("Warriors", NBA_TEAMS), null);
});

test("a Polymarket NBA moneyline finds its game and reads as context only", () => {
  const page = parseDRatings(DAY1);
  const { day, stated } = questionDay(q(), NOW);
  assert.equal(day, "2026-12-01");
  assert.equal(stated, true);
  const m = findTeamGame(q(), page, NBA_TEAMS, NOW, stated);
  assert.equal(m?.teamA.abbr, "UTA");
  const read = buildTeamModelRead({ q: q(), m: m!, teams: NBA_TEAMS, id: "dratings-nba", source: "DRatings (NBA model)", league: "NBA", now: NOW })!;
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.equal(read.value, "Utah Jazz 33.9%, Golden State Warriors 66.1%");
  assert.match(read.detail, /Polymarket prices Jazz at 36\.5¢, 2\.6 points above DRatings' 33\.9%/);
  assert.match(read.detail, /not a market/);
  assert.ok(read.url.startsWith("https://www.dratings.com/predictor/nba-basketball-predictions/"));
  // Started games are not read; neither is a game with no date in the question that starts far from its close.
  assert.equal(findTeamGame(q(), page, NBA_TEAMS, Date.parse("2026-12-02T03:15:00Z"), true), null);
  assert.equal(findTeamGame(q({ closesAt: "2026-12-04T04:00:00Z" }), page, NBA_TEAMS, NOW, false), null);
  // An outcome naming neither team gets nothing.
  assert.equal(buildTeamModelRead({ q: q({ outcomes: [{ label: "Over", price: 0.5 }] }), m: m!, teams: NBA_TEAMS, id: "x", source: "x", league: "NBA", now: NOW }), null);
});

test("titles and rules that must not match", () => {
  for (const title of ["Jazz vs. Warriors: O/U 218.5", "Spread: Warriors (-5.5)", "Jazz vs. Warriors: 1H Moneyline", "NBA: 2027 Champion", "NBA: 2026-27 MVP", "Will Lauri Markkanen score 25+ points vs. Warriors?"]) {
    assert.equal(isNbaGame(q({ title })), false, title);
  }
  assert.equal(isNbaGame(q({ rules: "In the upcoming WNBA game between Sky and Fever on December 1, 2026." })), false);
  assert.equal(isNbaGame(q({ category: "Politics" })), false);
  assert.equal(isNbaGame(q()), true);
});

test("the asked day is fetched by the page's own link, checked against its heading, in at most two requests", async () => {
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(String(url));
    const body = /upcoming\/2$/.test(String(url)) ? DAY2 : /nba-basketball-predictions\/$/.test(String(url)) ? DAY1 : "";
    return new Response(body, { status: body ? 200 : 404 });
  }) as typeof fetch;
  try {
    const t = Date.parse("2026-12-02T03:00:00Z");
    const got = await loadDRatingsDay("nba-basketball-predictions", "2026-12-02", t);
    assert.equal(got?.page.day, "2026-12-02");
    assert.deepEqual(asked, ["https://www.dratings.com/predictor/nba-basketball-predictions/", "https://www.dratings.com/predictor/nba-basketball-predictions/upcoming/2"]);
    const reads = await basketballModelReader(q({ title: "Hornets vs. Celtics", closesAt: "2026-12-03T00:30:00Z", rules: "In the upcoming NBA game between Hornets and Celtics, originally scheduled for Wednesday, December 2, 2026 at 7:30 PM ET: If the Hornets win, the market will resolve to \"Hornets\".", outcomes: [{ label: "Hornets", price: 0.165 }] }), t);
    assert.equal(reads.length, 1);
    assert.equal(reads[0].id, "dratings-nba");
    assert.equal(reads[0].value, "Charlotte Hornets 15.4%, Boston Celtics 84.6%");
    assert.equal(asked.length, 2, "kept pages are not asked for again");
    // A day the page cannot give (its heading says another day) gets nothing.
    assert.equal(await loadDRatingsDay("nba-basketball-predictions", "2026-12-04", t), null);
  } finally {
    globalThis.fetch = real;
  }
});

test("the reader stays silent off-topic and never throws", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
  try {
    assert.deepEqual(await basketballModelReader(q({ category: "Politics" }), NOW), []);
    assert.deepEqual(await basketballModelReader(q({ title: "Lakers vs. Clippers", closesAt: "2026-12-20T03:00:00Z", rules: "NBA game on December 19, 2026." }), Date.parse("2026-12-10T00:00:00Z")), []);
    assert.deepEqual(await basketballModelReader({ venue: "kalshi", title: "", category: "", closesAt: null, rules: "", outcomes: [] }, NOW), []);
  } finally {
    globalThis.fetch = real;
  }
});
