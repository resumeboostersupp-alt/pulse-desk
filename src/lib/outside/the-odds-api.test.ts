import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  DAILY_CALLS,
  ENV_NAME,
  clubForms,
  consensus,
  matchTwoWay,
  nameFits,
  namesEpl,
  parseOdds,
  proportional,
  resetOddsApiState,
  routeOf,
  theOddsApiReader,
  uniqueTeam,
} from "./the-odds-api.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 2, 12);
const FAKE_KEY = "fixture-key-0000";

// Shaped exactly as the v4 guide's GET odds example (https://the-odds-api.com/liveapi/guides/v4/), decimal odds.
const book = (key: string, title: string, prices: Array<[string, number]>, at = "2026-12-02T10:00:00Z") => ({
  key, title, last_update: at,
  markets: [{ key: "h2h", last_update: at, outcomes: prices.map(([name, price]) => ({ name, price })) }],
});
const NFL_BODY = [
  {
    id: "bda33adca828c09dc3cac3a856aef176", sport_key: "americanfootball_nfl", sport_title: "NFL",
    commence_time: "2026-12-06T18:00:00Z", home_team: "Tampa Bay Buccaneers", away_team: "Dallas Cowboys",
    bookmakers: [
      book("fanduel", "FanDuel", [["Dallas Cowboys", 3.4], ["Tampa Bay Buccaneers", 1.33]]),
      book("draftkings", "DraftKings", [["Dallas Cowboys", 3.3], ["Tampa Bay Buccaneers", 1.35]]),
      book("betmgm", "BetMGM", [["Dallas Cowboys", 3.25], ["Tampa Bay Buccaneers", 1.36]]),
      // A spread-only book and a book naming a third side are left out.
      { key: "odd", title: "Odd", markets: [{ key: "spreads", outcomes: [{ name: "Dallas Cowboys", price: 1.9 }] }] },
      book("weird", "Weird", [["Dallas Cowboys", 3.4], ["Somebody Else", 1.3]]),
    ],
  },
  {
    id: "e2", sport_key: "americanfootball_nfl", commence_time: "2026-12-07T01:20:00Z", home_team: "Los Angeles Rams", away_team: "Los Angeles Chargers",
    bookmakers: [book("fanduel", "FanDuel", [["Los Angeles Rams", 1.8], ["Los Angeles Chargers", 2.1]])],
  },
  { id: 7, commence_time: "nope" },
];
const EPL_BODY = [
  {
    id: "s1", sport_key: "soccer_epl", commence_time: "2026-12-05T15:00:00Z", home_team: "Tottenham Hotspur", away_team: "Arsenal",
    bookmakers: [
      book("pinnacle", "Pinnacle", [["Tottenham Hotspur", 3.6], ["Arsenal", 2.05], ["Draw", 3.7]]),
      book("williamhill", "William Hill", [["Tottenham Hotspur", 3.5], ["Arsenal", 2.0], ["Draw", 3.6]]),
      book("unibet_eu", "Unibet", [["Tottenham Hotspur", 3.55], ["Arsenal", 2.02], ["Draw", 3.65]]),
    ],
  },
];

const nflQ = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "kalshi",
  title: "Dallas at Tampa Bay",
  category: "Sports",
  closesAt: "2026-12-20T00:00:00Z",
  rules: "If Dallas wins the Dallas at Tampa Bay professional football game (NFL) originally scheduled for Dec 6, 2026, then the market resolves to Yes.",
  outcomes: [{ label: "Tampa Bay", price: 0.7 }, { label: "Dallas", price: 0.3 }],
  ...over,
});
const eplQ: OutsideQuestion = {
  venue: "polymarket",
  title: "Tottenham vs. Arsenal",
  category: "Sports",
  closesAt: "2026-12-05T15:00:00Z",
  rules: "This market refers to the English Premier League game between Tottenham and Arsenal scheduled for December 5, 2026. Resolves on the result after 90 minutes plus stoppage time.",
  outcomes: [{ label: "Arsenal", price: 0.48 }, { label: "Draw", price: 0.26 }, { label: "Tottenham", price: 0.26 }],
};

type Call = { url: string; headers: Record<string, string> };
let calls: Call[] = [];
const realFetch = globalThis.fetch;
function stub(respond: (url: string) => { status: number; body: unknown; headers?: Record<string, string> }) {
  calls = [];
  globalThis.fetch = (async (input: unknown, init?: { headers?: Record<string, string> }) => {
    const url = String(input);
    calls.push({ url, headers: { ...(init?.headers ?? {}) } });
    const r = respond(url);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json", ...(r.headers ?? {}) } });
  }) as typeof fetch;
}
const byUrl = (url: string) => ({ status: 200, body: /soccer_epl/.test(url) ? EPL_BODY : NFL_BODY, headers: { "x-requests-remaining": "480" } });

beforeEach(() => {
  resetOddsApiState();
  delete process.env[ENV_NAME];
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env[ENV_NAME];
});

test("proportional margin removal and the consensus", () => {
  const fair = proportional([3.4, 1.33]);
  assert.ok(fair);
  assert.ok(Math.abs(fair[0] + fair[1] - 1) < 1e-12);
  assert.ok(Math.abs(fair[0] - (1 / 3.4) / (1 / 3.4 + 1 / 1.33)) < 1e-12);
  assert.equal(proportional([1.5, 1.5]), null, "a 133% book is not real");
  assert.equal(proportional([3, 3]), null, "a 67% book is not real");
  const [e] = parseOdds(NFL_BODY, "two");
  assert.equal(e.books.length, 3);
  const c = consensus(e, "two", NOW);
  assert.ok(c);
  assert.deepEqual(c.sides, ["Tampa Bay Buccaneers", "Dallas Cowboys"]);
  const mean = [[3.4, 1.33], [3.3, 1.35], [3.25, 1.36]].map(([a, h]) => (1 / h) / (1 / a + 1 / h)).reduce((x, y) => x + y) / 3;
  assert.ok(Math.abs(c.chances[0] - mean) < 1e-12);
  assert.ok(c.low[0] <= c.chances[0] && c.chances[0] <= c.high[0]);
  // A book last moved more than twelve hours before the fetch is stale.
  assert.equal(consensus(e, "two", Date.parse("2026-12-03T00:00:01Z")), null);
});

test("parsing refuses odd shapes", () => {
  assert.deepEqual(parseOdds(null, "two"), []);
  assert.deepEqual(parseOdds({ message: "x" }, "two"), []);
  assert.equal(parseOdds(NFL_BODY, "two").length, 2);
  const soccer = parseOdds(EPL_BODY, "three");
  assert.equal(soccer[0].books.length, 3);
  // A two-way reading of a three-way book finds no book naming exactly two sides.
  assert.equal(parseOdds(EPL_BODY, "two")[0].books.length, 0);
});

test("routes", () => {
  assert.equal(routeOf(nflQ())?.sport, "americanfootball_nfl");
  assert.equal(routeOf(eplQ)?.sport, "soccer_epl");
  assert.equal(routeOf({ ...eplQ, rules: "Egyptian Premier League match" }), null);
  assert.equal(routeOf({ ...eplQ, rules: "La Liga 2 match" }), null);
  assert.equal(routeOf({ ...eplQ, rules: "Bundesliga match" })?.sport, "soccer_germany_bundesliga");
  assert.equal(routeOf({ ...eplQ, rules: "Brasileirão Serie A match" }), null);
  assert.equal(routeOf({ ...eplQ, rules: "Premier League or Champions League" }), null, "two lists named");
  assert.equal(routeOf({ ...nflQ(), rules: "NCAA men's basketball game" })?.sport, "basketball_ncaab");
  assert.equal(namesEpl("the Premier League"), true);
  assert.equal(namesEpl("Russian Premier League"), false);
});

test("names", () => {
  assert.ok(nameFits("Tampa Bay", "Tampa Bay Buccaneers"));
  assert.ok(nameFits("Buccaneers", "Tampa Bay Buccaneers"));
  assert.ok(!nameFits("Bay", "Tampa Bay Buccaneers"));
  assert.ok(!nameFits("Tampa Buccaneers", "Tampa Bay Buccaneers"));
  const teams = ["Los Angeles Rams", "Los Angeles Chargers", "Dallas Cowboys"];
  assert.equal(uniqueTeam("Los Angeles", teams), null);
  assert.equal(uniqueTeam("Rams", teams), "Los Angeles Rams");
  assert.ok(clubForms("Tottenham Hotspur").includes("tottenham"));
});

test("matching one game, with picks per outcome", () => {
  const events = parseOdds(NFL_BODY, "two");
  const hit = matchTwoWay(nflQ(), events, NOW);
  assert.ok(hit);
  assert.equal(hit.event.id, "bda33adca828c09dc3cac3a856aef176");
  assert.deepEqual(hit.picks.map((p) => p.side), ["Tampa Bay Buccaneers", "Dallas Cowboys"]);
  assert.equal(matchTwoWay(nflQ({ rules: "NFL game scheduled for Dec 13, 2026" }), events, NOW), null, "wrong date");
  assert.equal(matchTwoWay(nflQ({ title: "Los Angeles at Los Angeles" }), events, NOW), null);
  assert.equal(matchTwoWay(nflQ(), events, Date.parse("2026-12-06T18:30:00Z")), null, "already started");
  assert.equal(matchTwoWay(nflQ({ title: "Dallas at Tampa Bay: total points" }), events, NOW), null);
});

test("no key: nothing is asked and nothing is said", async () => {
  stub(byUrl);
  assert.deepEqual(await theOddsApiReader(nflQ(), NOW), []);
  assert.equal(calls.length, 0);
});

test("with a key: one header-borne request per sport, a consensus chance, and no key anywhere in the reads", async () => {
  process.env[ENV_NAME] = FAKE_KEY;
  stub(byUrl);
  const reads = await theOddsApiReader(nflQ(), NOW);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers["x-api-key"], FAKE_KEY);
  assert.ok(!calls[0].url.includes(FAKE_KEY));
  assert.match(calls[0].url, /\/v4\/sports\/americanfootball_nfl\/odds\?regions=us&markets=h2h&oddsFormat=decimal/);
  assert.equal(reads.length, 2);
  const tb = reads.find((r) => r.chanceFor === "Tampa Bay");
  assert.ok(tb && typeof tb.chance === "number" && tb.chance > 0.7 && tb.chance < 0.73);
  assert.ok(!JSON.stringify(reads).includes(FAKE_KEY));
  assert.ok(reads.every((r) => !/api\.the-odds-api\.com/.test(r.url)));
  assert.match(reads[0].method ?? "", /proportion/);
  // Kept for six hours: a second question costs nothing.
  await theOddsApiReader(nflQ({ outcomes: [{ label: "Dallas", price: null }] }), NOW + 3600_000);
  assert.equal(calls.length, 1);
  // A rules text that settles on a margin gets the figures but no chance.
  const ctx = await theOddsApiReader(nflQ({ rules: "NFL game Dec 6, 2026. Tampa Bay wins by more than 3.5 points." }), NOW);
  assert.ok(ctx.length && ctx.every((r) => r.chance === undefined));
});

test("soccer: three-way consensus on the 90-minute result", async () => {
  process.env[ENV_NAME] = FAKE_KEY;
  stub(byUrl);
  const reads = await theOddsApiReader(eplQ, NOW);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /soccer_epl\/odds\?regions=eu/);
  assert.equal(reads.length, 3);
  const total = reads.reduce((a, r) => a + (r.chance ?? 0), 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.equal(reads.find((r) => r.chanceFor === "Draw")?.label.includes("a draw"), true);
});

test("too few books: context only", async () => {
  process.env[ENV_NAME] = FAKE_KEY;
  stub(byUrl);
  const reads = await theOddsApiReader(nflQ({ title: "Chargers at Rams", rules: "NFL game Dec 6, 2026", outcomes: [{ label: "Rams", price: 0.55 }, { label: "Chargers", price: 0.45 }] }), NOW);
  assert.equal(reads.length, 2);
  assert.ok(reads.every((r) => r.chance === undefined));
});

test("a 429 stops the host for good; a low allowance stops it for the month; the daily cap holds", async () => {
  process.env[ENV_NAME] = FAKE_KEY;
  stub(() => ({ status: 429, body: { message: "slow down" } }));
  assert.deepEqual(await theOddsApiReader(nflQ(), NOW), []);
  assert.deepEqual(await theOddsApiReader(eplQ, NOW), []);
  assert.equal(calls.length, 1);

  resetOddsApiState();
  stub((url) => ({ ...byUrl(url), headers: { "x-requests-remaining": "3" } }));
  assert.ok((await theOddsApiReader(nflQ(), NOW)).length > 0, "the answer that reported the low count is still used");
  assert.deepEqual(await theOddsApiReader(eplQ, NOW), []);
  assert.equal(calls.length, 1);

  resetOddsApiState();
  stub(() => ({ status: 500, body: null }));
  for (let i = 0; i < DAILY_CALLS + 5; i++) await theOddsApiReader(nflQ(), NOW + i);
  assert.equal(calls.length, DAILY_CALLS);
});

test("must NOT match: a team not in the game, another league's game, a women's or second-tier match", async () => {
  const events = parseOdds(NFL_BODY, "two");
  // One side is not in the list: no figure for a game that is not there.
  assert.equal(matchTwoWay(nflQ({ title: "Dallas at Houston" }), events, NOW), null);
  // A nickname that fits two teams ("Los Angeles") never picks one of them.
  assert.equal(matchTwoWay(nflQ({ title: "Los Angeles at Tampa Bay" }), events, NOW), null);
  // The same place names in an NBA question are fetched from the NBA list, never answered from the NFL one.
  process.env[ENV_NAME] = FAKE_KEY;
  stub((url) => ({ status: 200, body: /basketball_nba/.test(url) ? [] : NFL_BODY, headers: { "x-requests-remaining": "480" } }));
  const nba = await theOddsApiReader(nflQ({ rules: "If Dallas wins the Dallas at Tampa Bay NBA game scheduled for Dec 6, 2026, resolves Yes." }), NOW);
  assert.deepEqual(nba, []);
  assert.match(calls[0].url, /basketball_nba/);
  // Women's and second-tier matches share club names with the lists here and are refused before any request.
  calls = [];
  assert.deepEqual(await theOddsApiReader({ ...eplQ, rules: "Women's Super League match between Tottenham and Arsenal, December 5, 2026." }, NOW), []);
  assert.deepEqual(await theOddsApiReader({ ...eplQ, rules: "2. Bundesliga match, December 5, 2026." }, NOW), []);
  assert.equal(calls.length, 0);
  // A soccer question that settles on advancing (extra time and penalties) gets nothing from the 90-minute line.
  stub(byUrl);
  assert.deepEqual(await theOddsApiReader({ ...eplQ, title: "Tottenham vs. Arsenal: who will advance?" }, NOW), []);
});

test("questions outside its sports are never fetched for", async () => {
  process.env[ENV_NAME] = FAKE_KEY;
  stub(byUrl);
  assert.deepEqual(await theOddsApiReader({ ...nflQ(), category: "Politics" }, NOW), []);
  assert.deepEqual(await theOddsApiReader({ ...nflQ(), title: "Will the Cowboys make the playoffs?" }, NOW), []);
  assert.equal(calls.length, 0);
});
