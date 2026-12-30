import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSoccerReads, csvCells, fairTriple, fdForms, matchSoccerQuestion, mightApply, normTeam, parseFixturesCsv, sameTeam, sharpest, ukKickoff, type FdMatch } from "./soccer-odds.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from https://football-data.co.uk/fixtures.csv (Last-Modified 2026-12-01 10:38:29 GMT): the real header and
// six of its 43 matches. The closing-odds columns (B365CH ...) are empty before kickoff.
const HEADER = "﻿Div,Date,Time,HomeTeam,AwayTeam,Referee,B365H,B365D,B365A,BFDH,BFDD,BFDA,BVH,BVD,BVA,BWH,BWD,BWA,PPH,PPD,PPA,SKBH,SKBD,SKBA,MaxH,MaxD,MaxA,AvgH,AvgD,AvgA,BFEH,BFED,BFEA,B365>2.5,B365<2.5,Max>2.5,Max<2.5,Avg>2.5,Avg<2.5,BFE>2.5,BFE<2.5,AHh,B365AHH,B365AHA,MaxAHH,MaxAHA,AvgAHH,AvgAHA,BFEAHH,BFEAHA,B365CH,B365CD,B365CA,BFDCH,BFDCD,BFDCA,BVCH,BVCD,BVCA,BWCH,BWCD,BWCA,PPCH,PPCD,PPCA,SKBCH,SKBCD,SKBCA,MaxCH,MaxCD,MaxCA,AvgCH,AvgCD,AvgCA,BFECH,BFECD,BFECA,B365C>2.5,B365C<2.5,MaxC>2.5,MaxC<2.5,AvgC>2.5,AvgC<2.5,BFEC>2.5,BFEC<2.5,AHCh,B365CAHH,B365CAHA,MaxCAHH,MaxCAHA,AvgCAHH,AvgCAHA,BFECAHH,BFECAHA";
const EMPTY_CLOSING = ",".repeat(44);
const ROWS = [
  "E0,02/12/2026,19:30,Hull,Nott'm Forest,C Pawson,3.9,3.5,1.95,4,3.5,1.95,3.75,3.5,1.93,3.8,3.5,1.98,3.8,3.5,1.91,3.8,3.4,1.91,4.1,3.6,1.98,3.8,3.48,1.93,4.1,3.7,2.04,1.91,1.91,1.93,1.91,1.88,1.85,2.02,1.97,0.5,1.88,1.98,1.88,1.98,1.84,1.89,1.93,2.06",
  "E0,02/12/2026,19:30,Man City,Leeds,C Kavanagh,1.62,4.2,5,1.62,4.2,5,1.62,4.1,4.75,1.68,4,4.6,1.6,4.2,5,1.6,4.2,4.8,1.68,4.4,5,1.63,4.14,4.75,1.68,4.5,5.4,1.57,2.38,1.58,2.4,1.56,2.34,1.61,2.54,-1,2.05,1.75,2.05,1.78,2.02,1.73,2.13,1.85",
  "E0,02/12/2026,20:15,Newcastle,Man United,D England,2.25,3.9,2.8,2.3,3.75,2.8,2.25,3.8,2.7,2.25,3.8,2.85,2.25,3.8,2.75,2.25,3.75,2.75,2.32,3.95,2.87,2.26,3.8,2.77,2.38,4,2.96,1.5,2.63,1.5,2.7,1.45,2.62,1.51,2.84,-0.25,2.05,1.8,2.05,1.8,1.97,1.78,2.08,1.9",
  "SC0,02/12/2026,19:45,Dundee,Celtic,J Beaton,7.5,5.5,1.33,8,5,1.3,8,5.25,1.29,8,5.5,1.32,8.5,5.5,1.29,7.5,5.5,1.29,9.4,5.6,1.33,7.96,5.41,1.31,9,6.2,1.34,1.44,2.75,1.45,2.8,1.41,2.75,1.46,2.84,1.5,1.93,1.93,1.93,1.93,1.9,1.83,1.95,1.9",
  "SC0,02/12/2026,19:45,Rangers,Dundee United,S McLean,1.22,6.5,9,1.22,6,9,1.2,6.5,9.5,1.26,6.75,8.5,1.22,7,9.5,1.22,6.25,8.5,1.26,7,10.5,1.22,6.56,9.28,1.28,7,10.5,1.29,3.75,1.29,3.8,1.25,3.66,1.3,4,-2,1.98,1.88,1.98,1.88,1.92,1.82,2,1.9",
  "SP1,02/12/2026,20:30,Barcelona,Ath Madrid,,1.4,5.75,6.25,1.4,5.5,6.5,1.36,5.25,6,1.41,5.5,6.25,1.36,5,6.5,1.36,5.25,6.25,1.41,5.75,6.5,1.38,5.43,6.24,1.43,6,7.2,1.29,3.75,1.29,3.85,1.26,3.65,1.3,4.1,-1.5,1.98,1.88,1.98,1.88,1.91,1.82,2.06,1.92",
].map((r) => r + EMPTY_CLOSING);
const CSV = [HEADER, ...ROWS].join("\r\n");
const FILE_AT = "2026-12-01T10:38:29.000Z";
const NOW = Date.parse("2026-12-02T14:00:00Z");

const matches = parseFixturesCsv(CSV);
const fixtures = matches.map((m, i) => ({ id: String(i), kickoff: m.kickoff, home: m.home, away: m.away, m }));
const byHome = (h: string) => matches.find((m) => m.home === h) as FdMatch;

// Polymarket's rules for this match (2026-12-02 gamma events, tag soccer), first two sentences.
const RULES = "In the upcoming Premier League game between Hull City AFC and Nottingham Forest FC, originally scheduled for Wednesday, December 2, 2026 at 2:30 PM ET (as of creation of the first market related to the event):\nIf Hull City AFC wins, this market will resolve to \"Yes\".\nOtherwise, this market will resolve to \"No\".\nThis market refers only to the outcome within the first 90 minutes of regular play plus stoppage time.";
const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Hull City AFC vs. Nottingham Forest FC", category: "Sports", closesAt: "2026-12-02T19:30:00Z", rules: RULES,
  outcomes: [{ label: "Nottingham Forest FC", price: 0.485 }, { label: "Draw (Hull City AFC vs. Nottingham Forest FC)", price: 0.275 }, { label: "Hull City AFC", price: 0.235 }],
  ...over,
});

test("the fixtures file parses: UK kickoff to UTC, every bookmaker's full set, no closing columns", () => {
  assert.equal(matches.length, 6);
  const hull = byHome("Hull");
  assert.equal(hull.kickoff, "2026-12-02T19:30:00.000Z");
  assert.equal(hull.away, "Nott'm Forest");
  assert.deepEqual(Object.keys(hull.odds).sort(), ["Avg", "B365", "BFD", "BFE", "BV", "BW", "Max", "PP", "SKB"]);
  assert.deepEqual(hull.odds.BFE, { home: 4.1, draw: 3.7, away: 2.04 });
  assert.deepEqual(parseFixturesCsv("<html>no</html>"), []);
  assert.deepEqual(parseFixturesCsv(undefined as unknown as string), []);
  assert.deepEqual(csvCells('a,"b,c",d'), ["a", "b,c", "d"]);
});

test("UK wall-clock times: winter is UTC, summer is one hour ahead", () => {
  assert.equal(ukKickoff("02/12/2026", "19:30"), "2026-12-02T19:30:00.000Z");
  assert.equal(ukKickoff("15/08/2026", "15:00"), "2026-08-15T14:00:00.000Z");
  assert.equal(ukKickoff("15/08/26", "15:00"), "2026-08-15T14:00:00.000Z");
  assert.equal(ukKickoff("2026-08-15", "15:00"), null);
});

test("margin removal: chances add to one, the Betfair Exchange is the sharpest present", () => {
  const f = fairTriple({ home: 4.1, draw: 3.7, away: 2.04 });
  assert.ok(f);
  assert.ok(Math.abs(f.chances.home + f.chances.draw + f.chances.away - 1) < 1e-12);
  assert.ok(Math.abs(f.chances.home - 0.2428) < 0.0005);
  assert.ok(Math.abs(f.overround - 0.00437) < 0.0001);
  assert.equal(fairTriple({ home: 3.2, draw: 3.2, away: 3.2 }), null); // a book well under 100% is not a bookmaker's
  const s = sharpest(byHome("Hull"));
  assert.equal(s?.id, "football-data-exchange");
  // Without the exchange's columns the average of the bookmakers is used, under its own id.
  const noBfe: FdMatch = { ...byHome("Hull"), odds: { ...byHome("Hull").odds } };
  delete noBfe.odds.BFE;
  assert.equal(sharpest(noBfe)?.id, "football-data-average");
});

test("club names: short forms, filler words, and Dundee is never Dundee United", () => {
  assert.equal(normTeam("1. FSV Mainz 05"), "mainz");
  assert.ok(fdForms("Nott'm Forest").includes("nottingham forest"));
  const names = matches.flatMap((m) => [m.home, m.away]);
  assert.ok(sameTeam("Hull City AFC", "Hull", names, fdForms));
  assert.ok(sameTeam("Club Atlético de Madrid", "Ath Madrid", names, fdForms));
  assert.ok(sameTeam("Manchester United FC", "Man United", names, fdForms));
  assert.ok(!sameTeam("Manchester United FC", "Man City", names, fdForms));
  assert.ok(sameTeam("Dundee FC", "Dundee", names, fdForms));
  assert.ok(!sameTeam("Dundee United FC", "Dundee", names, fdForms));
  assert.ok(sameTeam("Dundee United FC", "Dundee United", names, fdForms));
  assert.ok(!sameTeam("Real Madrid CF", "Ath Madrid", names, fdForms));
});

test("a Polymarket three-way match gets one read per outcome with margin-free chances", () => {
  assert.ok(mightApply(q()));
  const hit = matchSoccerQuestion(q(), fixtures, NOW, fdForms);
  assert.ok(hit);
  assert.equal(hit.fixture.home, "Hull");
  assert.deepEqual(hit.picks.map((p) => p.side), ["away", "draw", "home"]);
  const reads = buildSoccerReads(q(), hit.fixture.m, hit.picks, FILE_AT, NOW);
  assert.equal(reads.length, 3);
  for (const r of reads) {
    assert.equal(r.id, "football-data-exchange");
    assert.match(r.method ?? "", /the power method\) to remove the bookmaker's margin/);
    assert.match(r.detail, /refreshed about twice a week/);
    assert.equal(r.asOf, FILE_AT);
    assert.match(r.url, /^https:\/\/www\.football-data\.co\.uk\//);
  }
  assert.deepEqual(reads.map((r) => r.chanceFor), ["Nottingham Forest FC", "Draw (Hull City AFC vs. Nottingham Forest FC)", "Hull City AFC"]);
  assert.ok(reads.every((r) => r.startsAt != null && Date.parse(r.startsAt) > NOW), "algo28: the kick-off the file states goes with the line");
  const sum = reads.reduce((a, r) => a + (r.chance ?? 0), 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok(Math.abs((reads[2].chance ?? 0) - 0.2425) < 0.001);
  assert.match(reads[0].detail, /Hull City AFC: bookmakers 24\.2%, Polymarket 23\.5¢ \(0\.7 points lower\)/);
  // Kalshi-style labels for the same match ("Tie", short names, the date in the rules).
  const kalshi = q({ venue: "kalshi", title: "Hull vs Nottingham Forest", closesAt: "2026-12-04T23:00:00Z", rules: "If Hull wins the Hull vs Nottingham Forest soccer game scheduled for Dec 2, 2026 in regulation time, the market resolves to Yes.", outcomes: [{ label: "Hull City", price: 0.24 }, { label: "Tie", price: 0.27 }, { label: "Nottingham Forest", price: 0.48 }] });
  assert.equal(matchSoccerQuestion(kalshi, fixtures, NOW, fdForms)?.fixture.home, "Hull");
  // Barcelona v Atlético, from Polymarket's long names.
  const barca = q({ title: "FC Barcelona vs. Club Atlético de Madrid", closesAt: "2026-12-02T20:30:00Z", rules: "In the upcoming La Liga game between FC Barcelona and Club Atlético de Madrid, originally scheduled for Wednesday, December 2, 2026 at 3:30 PM ET", outcomes: [{ label: "FC Barcelona", price: 0.695 }, { label: "Draw (FC Barcelona vs. Club Atlético de Madrid)", price: 0.165 }, { label: "Club Atlético de Madrid", price: 0.135 }] });
  assert.equal(matchSoccerQuestion(barca, fixtures, NOW, fdForms)?.fixture.away, "Ath Madrid");
});

test("no chance when the line is too old, kickoff is under an hour away, or the file's age is unknown", () => {
  const hit = matchSoccerQuestion(q(), fixtures, NOW, fdForms);
  assert.ok(hit);
  const old = buildSoccerReads(q(), hit.fixture.m, hit.picks, "2026-11-27T10:00:00Z", NOW);
  assert.equal(old.length, 3);
  assert.ok(old.every((r) => r.chance === undefined && r.chanceFor === undefined && r.method === undefined));
  assert.match(old[0].detail, /more than 96 hours old/);
  const late = Date.parse("2026-12-02T19:00:00Z");
  assert.ok(buildSoccerReads(q(), hit.fixture.m, hit.picks, FILE_AT, late).every((r) => r.chance === undefined));
  assert.ok(buildSoccerReads(q(), hit.fixture.m, hit.picks, null, NOW).every((r) => r.chance === undefined));
  // After kickoff the match is not matched at all.
  assert.equal(matchSoccerQuestion(q(), fixtures, Date.parse("2026-12-02T19:31:00Z"), fdForms), null);
});

test("questions that must NOT match", () => {
  const none = (over: Partial<OutsideQuestion>) => assert.equal(matchSoccerQuestion(q(over), fixtures, NOW, fdForms), null, JSON.stringify(over.title ?? over));
  none({ title: "Hull City AFC vs. Nottingham Forest FC - More Markets" });
  none({ title: "Hull City AFC vs. Nottingham Forest FC: O/U 2.5", outcomes: [{ label: "Over", price: 0.5 }, { label: "Draw", price: 0.1 }, { label: "Under", price: 0.4 }] });
  none({ title: "Will Hull City AFC win the FA Cup?", outcomes: [{ label: "Yes", price: 0.01 }] });
  // A two-leg tie or a cup game settled after extra time is not the 90-minute result.
  none({ rules: "This market will resolve to Hull City AFC if Hull City AFC advances to the next round, including after extra time and penalties." });
  // Same names in another sport, the women's game, and the wrong day.
  none({ category: "Sports", rules: `${RULES} NBA` });
  none({ title: "Hull City AFC Women vs. Nottingham Forest FC Women" });
  none({ rules: RULES.replace("December 2, 2026", "December 9, 2026") });
  // Dundee FC v Celtic is not Rangers v Dundee United.
  none({ title: "Rangers FC vs. Dundee FC", rules: "In the upcoming Scottish Premiership game between Rangers FC and Dundee FC, originally scheduled for Wednesday, December 2, 2026", outcomes: [{ label: "Rangers FC", price: 0.8 }, { label: "Draw (Rangers FC vs. Dundee FC)", price: 0.12 }, { label: "Dundee FC", price: 0.08 }] });
  // Two outcomes only (a two-way "who advances" market).
  none({ outcomes: [{ label: "Hull City AFC", price: 0.4 }, { label: "Nottingham Forest FC", price: 0.6 }] });
  assert.ok(!mightApply(q({ category: "Politics" })));
});
