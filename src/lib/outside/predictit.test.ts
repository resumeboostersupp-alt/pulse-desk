import { test } from "node:test";
import assert from "node:assert/strict";
import type { OutsideQuestion } from "./types.ts";
import { contractChance, matchFeed, matchMarket, parseFeed, toRead } from "./predictit.ts";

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
