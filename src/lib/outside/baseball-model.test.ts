import { test } from "node:test";
import assert from "node:assert/strict";
import baseballModelReader, { MLB_TEAMS, isMlbGame } from "./baseball-model.ts";
import { buildTeamModelRead, findTeamGame, leagueTeam, pageTeam, parseDRatings } from "./basketball-model.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://www.dratings.com/predictor/mlb-baseball-predictions/ (2026-12-01): the off-season page, no
// upcoming games, and the last game of the World Series in the completed table.
const OFFSEASON = `<h2 class="heading-3 mb--08">Upcoming Games for December 1, 2026</h2><div class="empty-state mb--16"><span>There are no games on the schedule today.</span></div><div class="grid"><div class="grid-box grid-box--S--6 mb--16"><div class="button button--icon button--icon--reverse button--disabled"><span class="button-content">Games for Nov 30, 2026</span><span class="button-icon"></span></div></div><div class="grid-box grid-box--S--6 mb--16"><div class="button button--icon button--disabled"><span class="button-content">Games for Dec 2, 2026</span><span class="button-icon"></span></div></div></div></div><div class="mb--36" id="scroll-completed"><h2 class="heading-3 mb--08">Completed Games</h2><table class="table tablesaw tablesaw-swipe mb--16" data-tablesaw-minimap="" data-tablesaw-mode="swipe"><tbody class="table-body"><tr><td class="ta--left"><a href="/predictor/mlb-baseball-predictions/10013e30-ba19-52d2-811b-6a922c395dde"><time class="time-long" datetime="2026-10-29T00:08:00Z"><span class="tc--blackT ts--down1">10/29/2026</span><br>12:08 AM</time></a></td><td class="ta--left tf--body"><span class="table-cell--mw d--ib lh--12"><a href="/teams/mlb-baseball-ratings/23-milwaukee-brewers">Milwaukee Brewers</a></span><br /><span class="table-cell--mw d--ib lh--12"><a href="/teams/mlb-baseball-ratings/4-tampa-bay-rays">Tampa Bay Rays</a></span></td><td class="table-division"><span class="tc--green">53.1%</span><br /><span class="tc--red">46.9%</span></td><td><div class="offshore-sportsbook">-134<br />+124</div><div class="vegas-sportsbook">-130<br />+130</div></td><td><div class="offshore-sportsbook">-1½+137<br />+1½-155</div><div class="vegas-sportsbook">-1½+135<br />+1½-145</div></td><td>4<br />1</td><td class="table-division"><span class="offshore-sportsbook">-0.57638</span><span class="vegas-sportsbook">-0.57054</span></td><td>-0.63392</td></tr></tbody></table><a class="button" href="/predictor/mlb-baseball-predictions/completed/2#scroll-completed">Load More Games</a></div><div class="layout-space" id="scroll-season"><div class="heading heading--stack mb--2">`;

// The same page as it read on the eve of that game: the completed table's real row (Brewers at Rays, 2026-10-29
// 00:08 UTC) set under an "Upcoming Games" heading, its finished score taken out.
const ROW = OFFSEASON.match(/<tr>[\s\S]*?<\/tr>/)![0].replace(/<td>4<br \/>1<\/td>/, "");
const UPCOMING = `<h2 class="heading-3 mb--08">Upcoming Games for October 28, 2026</h2><table class="table"><tbody class="table-body">${ROW}</tbody></table><h2 class="heading-3 mb--08">Completed Games</h2>`;

const NOW = Date.parse("2026-10-28T20:00:00Z");
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Brewers vs. Rays", category: "Sports", closesAt: "2026-10-29T00:08:00Z",
  rules: "In the upcoming MLB game between Brewers and Rays, originally scheduled for Wednesday, October 28, 2026 at 8:08 PM ET: If the Brewers win, the market will resolve to \"Brewers\". If the Rays win, the market will resolve to \"Rays\". Extra innings count.",
  outcomes: [{ label: "Brewers", price: 0.55 }], ...over,
});

test("the off-season page has no upcoming games; the completed table is never read as upcoming", () => {
  const p = parseDRatings(OFFSEASON);
  assert.equal(p.day, "2026-12-01");
  assert.deepEqual(p.games, []);
});

test("MLB team names: shared cities match nothing, the Athletics are matched without a city", () => {
  assert.equal(leagueTeam("White Sox", MLB_TEAMS)?.abbr, "CWS");
  assert.equal(leagueTeam("Chicago", MLB_TEAMS), null);
  assert.equal(leagueTeam("New York", MLB_TEAMS), null);
  assert.equal(leagueTeam("Athletics", MLB_TEAMS)?.abbr, "ATH");
  assert.equal(leagueTeam("Blue Jays", MLB_TEAMS)?.abbr, "TOR");
  assert.equal(pageTeam("Milwaukee Brewers", MLB_TEAMS)?.abbr, "MIL");
  assert.equal(pageTeam("Brewers", MLB_TEAMS), null);
});

test("a Polymarket MLB moneyline finds its game and reads as context only", () => {
  const page = parseDRatings(UPCOMING);
  assert.equal(page.games.length, 1);
  const m = findTeamGame(q(), page, MLB_TEAMS, NOW, true);
  assert.equal(m?.teamA.abbr, "MIL");
  const read = buildTeamModelRead({ q: q(), m: m!, teams: MLB_TEAMS, id: "dratings-mlb", source: "DRatings (MLB model)", league: "MLB", now: NOW })!;
  assert.equal(read.chance, undefined);
  assert.equal(read.value, "Milwaukee Brewers 53.1%, Tampa Bay Rays 46.9%");
  assert.match(read.detail, /Polymarket prices Brewers at 55¢, 1\.9 points above DRatings' 53\.1%/);
  assert.match(read.detail, /-130/);
  assert.equal(findTeamGame(q(), page, MLB_TEAMS, Date.parse("2026-10-29T00:10:00Z"), true), null);
});

test("titles and rules that must not match", () => {
  for (const title of ["Brewers vs. Rays: Run Line -1.5", "Brewers vs. Rays: O/U 7.5", "Brewers vs. Rays: First 5 Innings", "MLB World Series Champion 2027", "Will Shohei Ohtani hit a home run vs. Rays?"]) {
    assert.equal(isMlbGame(q({ title })), false, title);
  }
  assert.equal(isMlbGame(q({ rules: "World Baseball Classic: Japan vs USA on March 20, 2027." })), false);
  assert.equal(isMlbGame(q({ category: "Crypto" })), false);
  assert.equal(isMlbGame(q()), true);
});

test("the reader says nothing in the off-season and never throws", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response(OFFSEASON, { status: 200 })) as typeof fetch;
  try {
    const now = Date.parse("2026-12-01T18:00:00Z");
    assert.deepEqual(await baseballModelReader(q({ closesAt: "2026-12-02T00:08:00Z", rules: q().rules.replace("October 28", "December 1") }), now), []);
    globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;
    assert.deepEqual(await baseballModelReader(q({ closesAt: "2027-04-01T00:08:00Z", rules: q().rules.replace("October 28, 2026", "March 31, 2027") }), now), []);
    assert.deepEqual(await baseballModelReader({ venue: "kalshi", title: "", category: "", closesAt: null, rules: "", outcomes: [] }, now), []);
  } finally {
    globalThis.fetch = real;
  }
});
