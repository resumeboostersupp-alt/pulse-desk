import { test } from "node:test";
import assert from "node:assert/strict";
import type { OutsideQuestion } from "./types.ts";
import { contractChance, matchFeed, matchMarket, parseFeed, toRead, yesLabel } from "./predictit.ts";

// Trimmed from a real https://www.predictit.org/api/marketdata/all/ response (2026-12-01).
const FEED = JSON.parse(`{"markets":[
 {"id":8152,"name":"Who will win the 2028 Republican presidential nomination?","shortName":"Republican presidential nominee in 2028?","url":"https://www.predictit.org/markets/detail/8152/Who-will-win-the-2028-Republican-presidential-nomination","status":"Open","contracts":[
  {"id":31925,"name":"JD Vance","shortName":"Vance","status":"Open","lastTradePrice":0.28,"bestBuyYesCost":0.28,"bestSellYesCost":0.27},
  {"id":31930,"name":"Marco Rubio","shortName":"Rubio","status":"Open","lastTradePrice":0.25,"bestBuyYesCost":0.24,"bestSellYesCost":0.22},
  {"id":31931,"name":"Donald Trump Jr.","shortName":"Trump Jr.","status":"Open","lastTradePrice":0.03,"bestBuyYesCost":0.3,"bestSellYesCost":0.01}
 ]},
 {"id":8153,"name":"Who will win the 2028 Democratic presidential nomination?","url":"https://www.predictit.org/markets/detail/8153/x","status":"Open","contracts":[
  {"id":1,"name":"Jon Ossoff","shortName":"Ossoff","status":"Open","lastTradePrice":0.22,"bestBuyYesCost":0.23,"bestSellYesCost":0.21}
 ]},
 {"id":8457,"name":"Will Trump leave office early?","url":"https://www.predictit.org/markets/detail/8457/x","status":"Open","contracts":[
  {"id":2,"name":"Will Trump leave office early?","shortName":"Will Trump leave office early?","status":"Open","lastTradePrice":0.45,"bestBuyYesCost":0.46,"bestSellYesCost":0.44}
 ]},
 {"id":8479,"name":"How many vetoes will Trump issue in 2026?","url":"https://www.predictit.org/markets/detail/8479/x","status":"Open","contracts":[
  {"id":3,"name":"0 vetoes","shortName":"0","status":"Open","lastTradePrice":0.95,"bestBuyYesCost":0.96,"bestSellYesCost":0.94},
  {"id":4,"name":"1 veto","shortName":"1","status":"Open","lastTradePrice":0.09,"bestBuyYesCost":0.06,"bestSellYesCost":0.04}
 ]}
]}`);

const q = (title: string, outcomes: OutsideQuestion["outcomes"]): OutsideQuestion => ({
  venue: "Polymarket", title, category: "Politics", closesAt: "2028-08-31T00:00:00Z", rules: "", outcomes,
});
const YES_NO = [{ label: "Yes", price: 0.6 }, { label: "No", price: 0.4 }];

test("parseFeed keeps open markets and contracts", () => {
  const markets = parseFeed(FEED);
  assert.equal(markets.length, 4);
  assert.equal(markets[0].contracts[0].shortName, "Vance");
  assert.deepEqual(parseFeed(null), []);
});

test("contractChance uses the middle of a tight quote, else the last trade", () => {
  const [nominee] = parseFeed(FEED);
  assert.deepEqual(contractChance(nominee.contracts[0]), { chance: 0.275, how: "mid" });
  assert.deepEqual(contractChance(nominee.contracts[2]), { chance: 0.03, how: "last" });
});

test("named outcomes pair with contracts by full name or surname", () => {
  const markets = parseFeed(FEED);
  const question = q("Who will win the 2028 Republican presidential nomination?", [
    { label: "J.D. Vance", price: 0.4 },
    { label: "Marco Rubio", price: 0.25 },
    { label: "Donald Trump", price: 0.02 },
  ]);
  const match = matchFeed(question, markets);
  assert.ok(match);
  assert.equal(match.market.id, 8152);
  assert.deepEqual(match.hits.map((h) => [h.outcome, h.contract.name]), [["J.D. Vance", "JD Vance"], ["Marco Rubio", "Marco Rubio"]]);
});

test("a yes/no question matches a single-contract market or one choice of a list", () => {
  const markets = parseFeed(FEED);
  const early = matchFeed(q("Will Trump leave office early?", YES_NO), markets);
  assert.equal(early?.market.id, 8457);
  assert.equal(early?.hits[0].outcome, "Yes");
  const vance = matchFeed(q("Will JD Vance win the 2028 Republican presidential nomination?", YES_NO), markets);
  assert.equal(vance?.hits[0].contract.name, "JD Vance");
  const vetoes = matchMarket(q("Will Trump issue 0 vetoes in 2026?", YES_NO), markets[3]);
  assert.equal(vetoes[0]?.contract.name, "0 vetoes");
});

test("different wording, party or count must NOT match", () => {
  const markets = parseFeed(FEED);
  for (const title of [
    "Will Trump leave office before 2027?",
    "Will JD Vance win the 2028 Democratic presidential nomination?",
    "Will JD Vance win the 2028 Republican vice presidential nomination?",
    "Will Trump issue 3 vetoes in 2026?",
    "Will Trump not leave office early?",
  ]) {
    assert.equal(matchFeed(q(title, YES_NO), markets), null, title);
  }
});

test("toRead names the source honestly and flags a gap over 5 points", () => {
  const [nominee] = parseFeed(FEED);
  const question = q("Will JD Vance win the 2028 Republican presidential nomination?", YES_NO);
  const read = toRead(question, nominee, { outcome: "Yes", contract: nominee.contracts[0] }, { chance: 0.275, how: "mid" }, 0);
  assert.equal(read.chanceFor, "Yes");
  assert.equal(read.url, nominee.url);
  assert.match(read.detail, /real-money/);
  assert.match(read.detail, /33 points lower/);
  assert.ok(read.method);
});

// Audit 2026-12-02: the live feed gave "Marine Le Pen" a 50/66-cent quote and a 51-cent last trade, and "David
// Lisnard" a 35-cent ask with no bid and a 30-cent last trade. A last trade is shown, never counted as a chance.
test("audit: a last trade is held inside the quote and is context only, without a chance", () => {
  const wide = { name: "Marine Le Pen", shortName: "Le Pen", lastTradePrice: 0.51, bestBuyYesCost: 0.66, bestSellYesCost: 0.5 };
  assert.deepEqual(contractChance(wide), { chance: 0.51, how: "last" });
  // A share on offer at 35 cents is not worth a 50-cent old trade; one bid at 40 is not worth a 20-cent one.
  assert.deepEqual(contractChance({ ...wide, lastTradePrice: 0.5, bestBuyYesCost: 0.35, bestSellYesCost: null }), { chance: 0.35, how: "last" });
  assert.deepEqual(contractChance({ ...wide, lastTradePrice: 0.2, bestBuyYesCost: null, bestSellYesCost: 0.4 }), { chance: 0.4, how: "last" });
  const market = { id: 8766, name: "Who will win the next French presidential election?", url: "https://www.predictit.org/markets/detail/8766/x", contracts: [wide, { ...wide, name: "David Lisnard", shortName: "Lisnard" }] };
  const question = q("Who will win the next French presidential election?", [{ label: "Marine Le Pen", price: 0.455 }]);
  const read = toRead(question, market, { outcome: "Marine Le Pen", contract: wide }, { chance: 0.51, how: "last" }, 0);
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.match(read.value, /last traded at 51%/);
  assert.match(read.detail, /not counted/);
});

// Audit 2026-12-02: Polymarket stores a game result as one question titled "Pacers vs. Cavaliers" with the single
// outcome "Pacers". A single-contract market with the same title cannot say which side its "yes" is.
test("audit: a one-side match-up question is never paired by yes", () => {
  const side = q("Pacers vs. Cavaliers", [{ label: "Pacers", price: 0.4 }]);
  assert.equal(yesLabel(side), null);
  // Kalshi's "at" form is a match-up too (verifier, 2026-12-02).
  assert.equal(yesLabel(q("Detroit at Atlanta", [{ label: "Detroit", price: 0.55 }])), null);
  const single ={ id: 1, name: "Pacers vs. Cavaliers", url: "https://www.predictit.org/markets/detail/1/x", contracts: [{ name: "Pacers vs. Cavaliers", shortName: "Pacers vs. Cavaliers", lastTradePrice: 0.6, bestBuyYesCost: 0.61, bestSellYesCost: 0.59 }] };
  assert.deepEqual(matchMarket(side, single), []);
  // Two named contracts still pair by name.
  const pair = { ...single, contracts: [{ ...single.contracts[0], name: "Pacers", shortName: "Pacers" }, { ...single.contracts[0], name: "Cavaliers", shortName: "Cavaliers" }] };
  assert.deepEqual(matchMarket(side, pair).map((h) => [h.outcome, h.contract.name]), [["Pacers", "Pacers"]]);
  // "<event>: <outcome>" with a yes/no outcome keeps its yes.
  assert.equal(yesLabel(q("Pacers vs. Cavaliers: Donovan Mitchell: Points O/U 26.5", [{ label: "Donovan Mitchell: Points O/U 26.5", price: 0.5 }])), "Donovan Mitchell: Points O/U 26.5");
  assert.equal(yesLabel(q("Will Trump leave office early?", [{ label: "Will Trump leave office early?", price: 0.4 }])), "Will Trump leave office early?");
});
