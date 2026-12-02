import { test } from "node:test";
import assert from "node:assert/strict";
import type { OutsideQuestion } from "./types.ts";
import {
  features,
  gapSentence,
  labelsAgree,
  matchBinary,
  matchMulti,
  multiCandidate,
  pairOutcomes,
  parseSearch,
  searchTerm,
  titlesAgree,
  toRead,
  yesLabel,
  type ManifoldMarket,
} from "./manifold.ts";

// Trimmed from a real https://api.manifold.markets/v0/search-markets response (2026-12-01).
const SEARCH = JSON.parse(`[
 {"id":"C0c9yC6QgN","closeTime":1843430340000,"question":"Will Norsk Hydro's primary aluminum production for calendar year 2027 exceed 2.0 million tonnes?","url":"https://manifold.markets/MikhailTal/will-norsk-hydros-primary-aluminum","probability":0.6987733407418987,"outcomeType":"BINARY","isResolved":false,"uniqueBettorCount":9,"lastBetTime":1795308503496,"token":"MANA"},
 {"id":"bt1","closeTime":1798761540000,"question":"Will Bitcoin exceed $100,000 before December 31, 2026?","url":"https://manifold.markets/x/will-bitcoin-exceed-100000","probability":0.12,"outcomeType":"BINARY","isResolved":false,"uniqueBettorCount":35,"lastBetTime":1796143757607,"token":"MANA"},
 {"id":"uns9C2hQRt","closeTime":1798761540000,"question":"How many Fed rate cuts in 2026?","url":"https://manifold.markets/predyx_markets/how-many-fed-rate-cuts-in-2026","outcomeType":"MULTIPLE_CHOICE","isResolved":false,"uniqueBettorCount":23,"lastBetTime":1796143757607,"token":"MANA"},
 {"id":"cash1","question":"Will Bitcoin exceed $100,000 before December 31, 2026?","url":"https://manifold.markets/x/cash","probability":0.5,"outcomeType":"BINARY","uniqueBettorCount":90,"token":"CASH"}
]`);

const ANSWERS = [
  { text: "0 (0 bps)", probability: 0.9878906301194317 },
  { text: "1 (25 bps)", probability: 0.002979465149314066 },
  { text: "2 (50 bps)", probability: 0.0018973820075623884 },
];

const binaryQ: OutsideQuestion = {
  venue: "Polymarket",
  title: "Will Bitcoin exceed $100,000 before December 31, 2026?",
  category: "Crypto",
  closesAt: "2026-12-31T23:59:00Z",
  rules: "",
  outcomes: [{ label: "Yes", price: 0.3 }, { label: "No", price: 0.7 }],
};

test("parseSearch keeps play-money markets with at least 20 traders, most traders first", () => {
  const markets = parseSearch(SEARCH);
  assert.deepEqual(markets.map((m) => m.id), ["bt1", "uns9C2hQRt"]);
  assert.deepEqual(parseSearch({ error: "x" }), []);
});

test("binary market with the same wording gives a chance for Yes", () => {
  const [btc] = parseSearch(SEARCH);
  const pick = matchBinary(binaryQ, btc);
  assert.ok(pick);
  assert.equal(pick.outcome, "Yes");
  assert.equal(pick.chance, 0.12);
  const read = toRead(binaryQ, pick, Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(read.chanceFor, "Yes");
  assert.match(read.detail, /play-money/);
  assert.match(read.detail, /35 traders/);
  assert.match(read.detail, /18 points lower/);
  assert.match(read.url, /^https:\/\/manifold\.markets\//);
});

test("a different threshold, year or direction must NOT match", () => {
  const [btc] = parseSearch(SEARCH);
  for (const title of [
    "Will Bitcoin exceed $120,000 before December 31, 2026?",
    "Will Bitcoin exceed $100,000 before December 31, 2027?",
    "Will Bitcoin fall below $100,000 before December 31, 2026?",
    "Will Ethereum exceed $100,000 before December 31, 2026?",
    "Will Bitcoin not exceed $100,000 before December 31, 2026?",
  ]) {
    assert.equal(matchBinary({ ...binaryQ, title }, btc), null, title);
  }
});

test("titlesAgree tolerates filler but not extra content words", () => {
  assert.ok(titlesAgree("Who will win the 2028 Republican presidential nomination?", "2028 Republican Presidential Nominee"));
  assert.ok(!titlesAgree("Who will win the 2028 Republican vice presidential nomination?", "2028 Republican Presidential Nominee"));
  assert.ok(!titlesAgree("Who will win the 2028 Republican presidential nomination?", "Who will win the 2028 Democratic presidential nomination?"));
  // A title without a year borrows the close year.
  assert.ok(titlesAgree("Fed rate cuts in December?", "Fed rate cuts in December 2026?", 2026, null));
  assert.ok(!titlesAgree("Fed rate cuts in December?", "Fed rate cuts in December 2026?", 2027, null));
});

test("features reads numbers, years, months and direction", () => {
  const f = features("Will Norsk Hydro's output for 2027 exceed 2.0 million tonnes by March?");
  assert.deepEqual([...f.years], ["2027"]);
  assert.deepEqual([...f.nums], ["2000000"]);
  assert.deepEqual([...f.months], ["march"]);
  assert.equal(f.dir, "up");
});

test("labelsAgree: surnames and initials yes, different people no", () => {
  assert.ok(labelsAgree("JD Vance", "Vance"));
  assert.ok(labelsAgree("J.D. Vance", "JD Vance"));
  assert.ok(labelsAgree("Alexandria Ocasio-Cortez", "A. Ocasio-Cortez"));
  assert.ok(labelsAgree("Democratic", "Democratic Party"));
  assert.ok(!labelsAgree("Donald Trump", "Donald Trump Jr."));
  assert.ok(!labelsAgree("Eric Trump", "Donald Trump"));
  assert.ok(!labelsAgree("1 cut", "2 cuts"));
  assert.deepEqual(pairOutcomes(["Donald Trump", "Eric Trump"], ["Trump"]), []);
});

test("multiple-choice answers map to our outcome labels", () => {
  const mc: ManifoldMarket = { ...(parseSearch(SEARCH)[1]), answers: ANSWERS };
  const q: OutsideQuestion = {
    venue: "Kalshi",
    title: "How many Fed rate cuts in 2026?",
    category: "Economics",
    closesAt: "2026-12-31T00:00:00Z",
    rules: "",
    outcomes: [{ label: "0 (0 bps)", price: 0.97 }, { label: "1 (25 bps)", price: 0.02 }],
  };
  assert.ok(multiCandidate(q, mc));
  const picks = matchMulti(q, mc);
  assert.deepEqual(picks.map((p) => [p.outcome, p.answer]), [["0 (0 bps)", "0 (0 bps)"], ["1 (25 bps)", "1 (25 bps)"]]);
  // A yes/no question on one answer gets that answer's chance.
  const yesNo: OutsideQuestion = { ...q, title: "Fed rate cuts in 2026: 2 (50 bps)?", outcomes: [{ label: "Yes", price: 0.01 }, { label: "No", price: 0.99 }] };
  const one = matchMulti(yesNo, mc);
  assert.equal(one.length, 1);
  assert.equal(one[0].answer, "2 (50 bps)");
  // A different question must not match.
  assert.deepEqual(matchMulti({ ...q, title: "How many Fed rate hikes in 2026?" }, mc), []);
});

test("yesLabel, searchTerm and gapSentence", () => {
  assert.equal(yesLabel(binaryQ), "Yes");
  assert.equal(yesLabel({ ...binaryQ, outcomes: [{ label: "JD Vance", price: 0.3 }, { label: "Marco Rubio", price: 0.2 }] }), null);
  assert.equal(searchTerm("Will Bitcoin exceed $100,000 before December 31, 2026?"), "Bitcoin 100,000 December 31 2026");
  assert.equal(gapSentence(binaryQ, "Yes", 0.33), "");
  assert.match(gapSentence(binaryQ, "Yes", 0.5), /20 points higher/);
});

test("reviewer: a deadline is not a single month, and a comma number is not a year", () => {
  assert.equal(titlesAgree("Will the Fed cut rates in March 2026?", "Will the Fed cut rates by March 2026?"), false);
  assert.equal(titlesAgree("Will the S&P 500 close above 6,000 on Dec 31, 2026?", "Will the Nasdaq 100 close above 6,000 on Dec 31, 2026?"), false);
  assert.equal(titlesAgree("Will the New York Giants win Super Bowl LXI?", "Will the New York Jets win Super Bowl LXI?"), false);
  assert.equal(titlesAgree("Who will Trump nominate as Fed chair?", "What will the Fed decide in December?"), false);
  assert.equal(features("Will gold fall below 2,000 in 2026?").years.has("2000"), false);
  assert.equal(titlesAgree("Will the Fed cut rates by March 2026?", "Will the Fed cut rates by March 2026?"), true);
});

// Audit 2026-12-02: Polymarket stores a game result as one question titled "Pacers vs. Cavaliers" with the single
// outcome "Pacers" (its price is for the Pacers). A Manifold yes/no market titled "Pacers vs. Cavaliers?" cannot
// say which team its "yes" is, so it must not give a chance; a multiple-choice market pairs by team name.
test("audit: a one-side match-up question is never matched by yes", () => {
  const side: OutsideQuestion = { venue: "polymarket", title: "Pacers vs. Cavaliers", category: "Sports", closesAt: "2026-12-02T00:00:00Z", rules: "", outcomes: [{ label: "Pacers", price: 0.395 }] };
  assert.equal(yesLabel(side), null);
  const binary: ManifoldMarket = { id: "b", question: "Pacers vs. Cavaliers", url: "https://manifold.markets/x/b", outcomeType: "BINARY", probability: 0.7, uniqueBettorCount: 30, closeTime: Date.parse("2026-12-02T00:00:00Z") };
  assert.equal(matchBinary(side, binary), null);
  const multi: ManifoldMarket = { ...binary, outcomeType: "MULTIPLE_CHOICE", answers: [{ text: "Cavaliers", probability: 0.62 }, { text: "Pacers", probability: 0.38 }] };
  assert.ok(multiCandidate(side, multi));
  assert.deepEqual(matchMulti(side, multi).map((p) => [p.outcome, p.chance]), [["Pacers", 0.38]]);
  // A spread on the same game is a different question and pairs with nothing.
  assert.deepEqual(matchMulti({ ...side, title: "Pacers vs. Cavaliers: Spread -5.5", outcomes: [{ label: "Cavaliers", price: 0.475 }] }, multi), []);
  // Kalshi's "at" form is a match-up too (verifier, 2026-12-02).
  assert.equal(yesLabel({ ...side, title: "Detroit at Atlanta", outcomes: [{ label: "Detroit", price: 0.55 }] }), null);
  // A plain yes/no question stays one.
  assert.equal(yesLabel({ ...side, title: "Will the U.S. invade Iran before 2027?", outcomes: [{ label: "Will the U.S. invade Iran before 2027?", price: 0.04 }] }), "Will the U.S. invade Iran before 2027?");
});
