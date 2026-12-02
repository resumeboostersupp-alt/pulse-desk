import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bookUsable,
  matchFed,
  matchSeason,
  matchSoccer,
  matchVenue,
  parseBook,
  parseFields,
  parseOutcomeMeta,
  readOtherVenues,
  resetCache,
  seasonEndYear,
  stamp,
  teamsAgree,
  toRead,
} from "./other-venues.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from POST https://api.hyperliquid.xyz/info {"type":"outcomeMeta"} (2026-12-02).
const META = {
  outcomes: [
    { outcome: 51848, name: "template fallback", description: "other" },
    { outcome: 1472, name: "template fallback", description: "other" },
    { outcome: 1473, name: "template:sportsTournamentParticipant", description: "participant:Arsenal" },
    { outcome: 1474, name: "template:sportsTournamentParticipant", description: "participant:Manchester City" },
    { outcome: 1475, name: "template:sportsTournamentParticipant", description: "participant:Liverpool" },
    { outcome: 1476, name: "template:sportsTournamentParticipant", description: "participant:Chelsea" },
    { outcome: 1477, name: "template:sportsTournamentParticipant", description: "participant:Manchester United" },
    { outcome: 1478, name: "template:sportsTournamentParticipant", description: "participant:Tottenham Hotspur" },
    { outcome: 51851, name: "template:sportsContestParticipant2", description: "participant:Arsenal" },
    { outcome: 51836, name: "template:sportsContestParticipant2", description: "participant:Manchester City" },
    { outcome: 19989, name: "template:policyRateDecrease", description: "" },
    { outcome: 51838, name: "template:sportsContestParticipant2", description: "participant:Leeds United" },
    { outcome: 19990, name: "template:policyRateIncrease", description: "" },
    { outcome: 51849, name: "template:sportsContestParticipant2", description: "participant:Brentford" },
    { outcome: 19988, name: "template:policyRateNoChange", description: "" },
    { outcome: 52504, name: "template:sportsContestDraw2", description: "" },
    { outcome: 52505, name: "template:sportsContestParticipant2", description: "participant:Real Madrid" },
    { outcome: 52503, name: "template:sportsContestParticipant2", description: "participant:Real Sociedad" },
    { outcome: 51850, name: "template:sportsContestDraw2", description: "" },
    { outcome: 51837, name: "template:sportsContestDraw2", description: "" },
  ],
  questions: [
    { question: 742, name: "template:sportsContestResult", description: "competition:English Premier League|contestType:Match|countedPlay:regulation time, 90 minutes plus stoppage time|officialSource:premierleague.com|participantA:Brentford|participantB:Arsenal|resolutionDeadline:20270302-2015|scheduledStart:20261202-2015|season:2026/27|sport:Soccer|stage:Matchday 13", fallbackOutcome: 51848, namedOutcomes: [51849, 51850, 51851], settledNamedOutcomes: [] },
    { question: 198, name: "template:sportsTournamentWinner", description: "competition:English Premier League|officialSource:English Premier League|resolutionDeadline:20270605-1200|season:2026/2027|sport:football/soccer", fallbackOutcome: 1472, namedOutcomes: [1473, 1474, 1475, 1476, 1477, 1478], settledNamedOutcomes: [] },
    { question: 545, name: "template:policyRateDecision", description: "decisionDeadline:20270127-1900|decisionLabel:December 2026|institution:Federal Open Market Committee|officialSource:Federal Open Market Committee|policyMeasure:the upper bound of the target range for the federal funds rate|scheduledDecision:20261209-1900", fallbackOutcome: 19987, namedOutcomes: [19988, 19989, 19990], settledNamedOutcomes: [] },
    { question: 747, name: "template:sportsContestResult", description: "competition:Spanish La Liga|contestType:Match|countedPlay:regulation time, 90 minutes plus stoppage time|officialSource:laliga.com|participantA:Real Sociedad|participantB:Real Madrid|resolutionDeadline:20270302-1800|scheduledStart:20261202-1800|season:2026/27|sport:Soccer|stage:Matchday 23", fallbackOutcome: 52502, namedOutcomes: [52503, 52504, 52505], settledNamedOutcomes: [] },
    { question: 739, name: "template:sportsContestResult", description: "competition:English Premier League|contestType:Match|countedPlay:regulation time, 90 minutes plus stoppage time|officialSource:premierleague.com|participantA:Manchester City|participantB:Leeds United|resolutionDeadline:20270302-1930|scheduledStart:20261202-1930|season:2026/27|sport:Soccer|stage:Matchday 13", fallbackOutcome: 51835, namedOutcomes: [51836, 51837, 51838], settledNamedOutcomes: [] },
  ],
};

// Trimmed from {"type":"l2Book","coin":"#518510"} (Arsenal to win at Brentford, 2026-12-02).
const BOOK = {
  coin: "#518510",
  time: 1796220007140,
  levels: [
    [
      { px: "0.48703", sz: "376.0", n: 2 }, { px: "0.48702", sz: "2464.0", n: 1 }, { px: "0.48385", sz: "3212.0", n: 1 },
      { px: "0.47916", sz: "54261.0", n: 1 }, { px: "0.129", sz: "70.0", n: 1 },
    ],
    [
      { px: "0.48862", sz: "69.0", n: 1 }, { px: "0.48863", sz: "2347.0", n: 1 }, { px: "0.4918", sz: "3059.0", n: 1 },
      { px: "0.5018", sz: "2000.0", n: 1 }, { px: "0.99975", sz: "28000.0", n: 7 },
    ],
  ],
};

const RULES_EPL =
  "In the upcoming Premier League game between Brentford FC and Arsenal FC, originally scheduled for Wednesday, December 2, 2026 at 3:15 PM ET (as of creation of the first market related to the event):\nIf Brentford FC wins, this market will resolve to \"Yes\".\nOtherwise, this market will resolve to \"No\". This market refers only to the outcome within the first 90 minutes of regular play plus stoppage time.";

const q = (title: string, labels: Array<[string, number | null]>, rules = "", closesAt: string | null = null, category = "Sports"): OutsideQuestion => ({
  venue: "polymarket",
  title,
  category,
  closesAt,
  rules,
  outcomes: labels.map(([label, price]) => ({ label, price })),
});

const LIST = parseOutcomeMeta(META);
const MATCH = q("Brentford FC vs. Arsenal FC", [["Arsenal FC", 0.485], ["Draw (Brentford FC vs. Arsenal FC)", 0.265], ["Brentford FC", 0.245]], RULES_EPL, "2026-12-02T20:15:00Z");
const EARLY = Date.parse("2026-12-02T14:00:00Z");

test("parses the question list and its fields", () => {
  assert.equal(LIST.length, 5);
  const m = LIST.find((h) => h.id === 742)!;
  assert.equal(m.template, "sportsContestResult");
  assert.equal(m.fields.participantB, "Arsenal");
  assert.equal(m.fields.countedPlay, "regulation time, 90 minutes plus stoppage time");
  assert.deepEqual(m.outcomes.map((o) => o.participant), ["Brentford", null, "Arsenal"]);
  assert.deepEqual(parseFields("a:1|b:x:y|bad"), { a: "1", b: "x:y" });
  assert.equal(stamp("20261202-2015"), Date.UTC(2026, 11, 2, 20, 15));
  assert.ok(Number.isNaN(stamp("soon")));
  assert.deepEqual(parseOutcomeMeta("<html>"), []);
  assert.deepEqual(parseOutcomeMeta({ outcomes: 3 }), []);
  const settled = { ...META, questions: [{ ...META.questions[0], settledNamedOutcomes: [51851] }] };
  assert.deepEqual(parseOutcomeMeta(settled), []);
});

test("team names agree on club words only", () => {
  assert.ok(teamsAgree("Brighton & Hove Albion FC", "Brighton"));
  assert.ok(teamsAgree("Club Atlético de Madrid", "Atletico Madrid"));
  assert.ok(teamsAgree("Real Sociedad de Fútbol", "Real Sociedad"));
  assert.ok(teamsAgree("Bayer 04 Leverkusen", "Bayer Leverkusen"));
  assert.ok(teamsAgree("FC Bayern München", "FC Bayern Munich"));
  assert.ok(teamsAgree("Paris Saint-Germain FC", "PSG"));
  assert.ok(teamsAgree("Tottenham", "Tottenham Hotspur"));
  assert.ok(!teamsAgree("Manchester United FC", "Manchester City"));
  assert.ok(!teamsAgree("Real Madrid CF", "Atletico Madrid"));
  assert.ok(!teamsAgree("Leeds United", "Manchester United"));
  assert.ok(!teamsAgree("FC", "AFC"));
});

test("matches a full-time soccer result, all three outcomes", () => {
  const m = matchSoccer(MATCH, LIST)!;
  assert.equal(m.question.id, 742);
  assert.deepEqual(m.picks.map((p) => [p.label, p.outcome.id]), [
    ["Arsenal FC", 51851],
    ["Draw (Brentford FC vs. Arsenal FC)", 51850],
    ["Brentford FC", 51849],
  ]);
  // Kalshi's style: short names and "Tie".
  const k = matchVenue(q("Brentford vs Arsenal", [["Arsenal", 0.49], ["Tie", 0.27], ["Brentford", 0.24]], "If Arsenal wins the Brentford vs Arsenal professional soccer game originally scheduled for Dec 2, 2026 after 90 minutes plus stoppage time…", "2026-12-04T20:15:00Z"), LIST)!;
  assert.equal(k.question.id, 742);
  assert.equal(k.picks.length, 3);
  // Order of the sides does not matter; the date does.
  assert.equal(matchSoccer(q("Arsenal FC vs. Brentford FC", [["Arsenal FC", 0.5]], RULES_EPL, "2026-12-02T20:15:00Z"), LIST)?.question.id, 742);
  // A single outcome whose rules do not say the result counts 90 minutes is not paired.
  assert.equal(matchSoccer(q("Arsenal FC vs. Brentford FC", [["Arsenal FC", 0.5]], "", "2026-12-02T20:15:00Z"), LIST), null);
});

test("refuses soccer questions that are not this full-time result", () => {
  // Must NOT match.
  const half = q("Liverpool FC vs. Sunderland AFC - Halftime Result", [["Liverpool FC", 0.56]], "If Liverpool FC wins within the first 45 minutes…", "2026-12-02T19:30:00Z");
  assert.equal(matchVenue(half, LIST), null);
  assert.equal(matchVenue(q("Brentford FC vs. Arsenal FC - More Markets: Total 2.5", [["Over", 0.5]], RULES_EPL, "2026-12-02T20:15:00Z"), LIST), null);
  assert.equal(matchVenue(q("Brentford FC vs. Arsenal FC", [["Arsenal FC", 0.5]], "If Arsenal wins by more than 1.5 goals…", "2026-12-02T20:15:00Z"), LIST), null);
  // A rematch on another date.
  assert.equal(matchVenue(q("Arsenal FC vs. Brentford FC", [["Arsenal FC", 0.6]], "originally scheduled for Saturday, April 17, 2027", "2027-04-17T14:00:00Z"), LIST), null);
  // Cup rules that count extra time or penalties.
  assert.equal(matchVenue(q("Brentford vs Arsenal", [["Arsenal", 0.5]], "Resolves to the team that advances, including extra time and penalties.", "2026-12-02T20:15:00Z"), LIST), null);
  // Other sports and other clubs.
  assert.equal(matchVenue(q("Lakers vs. Celtics", [["Lakers", 0.5]], "", "2026-12-02T20:15:00Z"), LIST), null);
  assert.equal(matchVenue(q("Manchester United FC vs. Leeds United FC", [["Leeds United FC", 0.3]], "", "2026-12-02T19:30:00Z"), LIST), null);
  assert.equal(matchVenue(q("Will Arsenal win the Champions League?", [["Yes", 0.2], ["No", 0.8]]), LIST), null);
  // Women's sides, a spread as a single outcome, a two-way "who goes through", a club sharing a word with another.
  assert.equal(matchVenue(q("Arsenal Women vs. Brentford Women", [["Arsenal Women", 0.6], ["Draw", 0.2], ["Brentford Women", 0.2]], "December 2, 2026", "2026-12-02T20:15:00Z"), LIST), null);
  assert.equal(matchVenue(q("Brentford FC vs. Arsenal FC: Arsenal FC -1.5", [["Arsenal FC -1.5", 0.2]], RULES_EPL, "2026-12-02T20:15:00Z"), LIST), null);
  assert.equal(matchVenue(q("Brentford FC vs. Arsenal FC", [["Arsenal FC", 0.6], ["Brentford FC", 0.4]], "December 2, 2026", "2026-12-02T20:15:00Z"), LIST), null);
  assert.equal(matchVenue(q("Real Sociedad vs. Real Madrid Castilla", [["Real Madrid Castilla", 0.5], ["Draw", 0.2], ["Real Sociedad", 0.3]], "December 2, 2026", "2026-12-02T18:00:00Z"), LIST), null);
  assert.ok(!teamsAgree("Paris FC", "Paris Saint Germain"));
  assert.ok(!teamsAgree("Inter Miami CF", "Inter"));
  assert.ok(!teamsAgree("Tottenham Hotspur", "San Antonio Spurs"));
  assert.ok(teamsAgree("Spurs", "Tottenham Hotspur"));
  // Kalshi closes its game questions up to two weeks after the game: still the same game.
  assert.equal(matchVenue(q("Brentford vs Arsenal", [["Arsenal", 0.49], ["Tie", 0.27], ["Brentford", 0.24]], "If Arsenal wins the Brentford vs Arsenal professional soccer game originally scheduled for Dec 2, 2026 after 90 minutes plus stoppage time…", "2026-12-16T20:15:00Z"), LIST)?.question.id, 742);
});

test("matches a season winner by competition and season", () => {
  const epl = q("EPL: 2027 Champion", [["Arsenal", 0.745], ["Manchester City", 0.12], ["Tottenham", 0.01], ["Team A", 0], ["Other", 0]], "This market will resolve according to the team that wins the 2026-27 English Premier League (EPL) Championship.", "2027-06-15T03:59:00Z");
  assert.equal(seasonEndYear(epl), 2027);
  const m = matchSeason(epl, LIST)!;
  assert.equal(m.question.id, 198);
  assert.deepEqual(m.picks.map((p) => p.label), ["Arsenal", "Manchester City", "Tottenham"]);
  assert.equal(seasonEndYear(q("Premier League winner 2026-27", [])), 2027);
  // Must NOT match.
  assert.equal(matchSeason(q("EPL: 2026 Champion", [["Arsenal", 0.9]]), LIST), null);
  assert.equal(matchSeason(q("English Premier League Top 4 Finishers (2026-27)", [["Arsenal", 0.99]]), LIST), null);
  assert.equal(matchSeason(q("English Premier League: Top Goalscorer 2026-27", [["Erling Haaland", 0.5]]), LIST), null);
  assert.equal(matchSeason(q("Premier League: Teams relegated (2026-27)", [["Burnley", 0.5]]), LIST), null);
  // Other countries' premier leagues and women's competitions share the words.
  assert.equal(matchSeason(q("Russian Premier League Winner 2026-27", [["Zenit", 0.5], ["Arsenal Tula", 0.01]]), LIST), null);
  assert.equal(matchSeason(q("Women's Champions League Winner 2026-27", [["Arsenal", 0.3]]), LIST), null);
  assert.equal(matchSeason(q("Indian Premier League Winner 2027", [["Mumbai Indians", 0.2]]), LIST), null);
});

test("pairs only 'No change' for a dated Fed decision", () => {
  const fed = q("Fed Decision in December?", [["25 bps decrease", 0.6], ["No change", 0.38], ["50+ bps decrease", 0.01]], "", "2026-12-09T19:00:00Z", "Economics");
  const m = matchFed(fed, LIST)!;
  assert.deepEqual(m.picks.map((p) => [p.label, p.outcome.id]), [["No change", 19988]]);
  // The announcement time is kept, so no chance is given within an hour of it.
  assert.equal(m.startsAt, Date.UTC(2026, 11, 9, 19, 0));
  assert.equal(matchFed(q("Fed decision in Dec 2026?", [["Hold", 0.4]], "", "2026-12-09T19:00:00Z"), LIST)?.picks[0].label, "Hold");
  // Must NOT match.
  assert.equal(matchFed(q("Fed Decision in January?", [["No change", 0.8]], "", "2027-01-27T19:00:00Z"), LIST), null);
  assert.equal(matchFed(q("Fed rate cut by December?", [["Yes", 0.6]], "", "2026-12-31T00:00:00Z"), LIST), null);
  assert.equal(matchFed(q("Fed decisions (Sep–Dec)", [["No change", 0.1]], "", "2026-12-31T00:00:00Z"), LIST), null);
});

test("reads the book and its depth", () => {
  const b = parseBook(BOOK)!;
  assert.equal(b.bid, 0.48703);
  assert.equal(b.ask, 0.48862);
  assert.ok(b.bidDepth > 2000 && b.askDepth > 2000);
  assert.ok(bookUsable(b));
  assert.equal(parseBook({ levels: [[], BOOK.levels[1]] }), null);
  assert.equal(parseBook({ levels: [[{ px: "0.6", sz: "10" }], [{ px: "0.5", sz: "10" }]] }), null);
  assert.equal(parseBook("<html>"), null);
  assert.ok(!bookUsable({ bid: 0.4, ask: 0.5, bidDepth: 9000, askDepth: 9000, at: null }));
  assert.ok(!bookUsable({ bid: 0.48, ask: 0.49, bidDepth: 100, askDepth: 9000, at: null }));
});

test("gives a chance from a usable book before kick-off, none in the last hour", () => {
  const m = matchSoccer(MATCH, LIST)!;
  const b = parseBook(BOOK)!;
  const r = toRead(MATCH, m, m.picks[0], b, EARLY);
  assert.equal(r.id, "hyperliquid-outcomes");
  assert.equal(r.chanceFor, "Arsenal FC");
  assert.equal(r.chance, 0.4878);
  assert.match(r.method!, /middle of the best bid and best ask/);
  assert.match(r.value, /49% \(best bid 48\.7¢, best ask 48\.9¢\)/);
  assert.ok(!/api\./.test(r.url));
  const late = toRead(MATCH, m, m.picks[0], b, Date.parse("2026-12-02T19:30:00Z"));
  assert.equal(late.chance, undefined);
  assert.match(late.detail, /within an hour of the start/);
  const thin = toRead(MATCH, m, m.picks[0], { ...b, askDepth: 50 }, EARLY);
  assert.equal(thin.chance, undefined);
});

test("reader: no request for unrelated questions, [] on failures, three requests at most", async () => {
  const real = globalThis.fetch;
  const calls: string[] = [];
  try {
    resetCache();
    globalThis.fetch = (async () => { calls.push("x"); throw new Error("offline"); }) as typeof fetch;
    assert.deepEqual(await readOtherVenues(q("Will it rain in Paris on Friday?", [["Yes", 0.4]]), EARLY), []);
    assert.equal(calls.length, 0);
    assert.deepEqual(await readOtherVenues(MATCH, EARLY), []);
    // A failed list is kept for two minutes: the next question does not ask again.
    assert.deepEqual(await readOtherVenues(MATCH, EARLY + 1000), []);
    assert.equal(calls.length, 1);
    resetCache();
    calls.length = 0;
    globalThis.fetch = (async () => new Response("<html>challenge</html>", { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch;
    assert.deepEqual(await readOtherVenues(MATCH, EARLY), []);
    resetCache();
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      calls.push(String(init.body));
      const body = JSON.parse(String(init.body));
      const json = body.type === "outcomeMeta" ? META : BOOK;
      return new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const reads = await readOtherVenues(MATCH, EARLY);
    assert.equal(calls.length, 3);
    assert.equal(reads.length, 2);
    assert.equal(reads[0].chanceFor, "Arsenal FC");
    calls.length = 0;
    // With the list kept, three books.
    const again = await readOtherVenues(MATCH, EARLY + 1000);
    assert.equal(calls.length, 3);
    assert.equal(again.length, 3);
  } finally {
    globalThis.fetch = real;
    resetCache();
  }
});
