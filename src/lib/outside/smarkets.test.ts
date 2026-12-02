import { test } from "node:test";
import assert from "node:assert/strict";
import type { OutsideQuestion } from "./types.ts";
import {
  eventCandidates,
  isPolitics,
  matchContracts,
  midChance,
  parseContracts,
  parseEvents,
  parseMarkets,
  parseQuotes,
  pickMarket,
  toRead,
  yesLabel,
} from "./smarkets.ts";

// Trimmed from real api.smarkets.com/v3 responses (2026-12-01).
const EVENTS = JSON.parse(`{"events":[
 {"bettable":true,"full_slug":"/politics/us/2028/11/07/12-00/2028-presidential-election/2028/09/01/00-00/2028-republican-presidential-nominee","hidden":false,"id":"44766118","name":"2028 Republican Presidential Nominee","state":"upcoming","type":"politics"},
 {"bettable":true,"full_slug":"/politics/us/2028/11/07/12-00/2028-presidential-election/2028/09/01/00-00/2028-democratic-presidential-nominee","hidden":false,"id":"44766117","name":"2028 Democratic Presidential Nominee","state":"upcoming","type":"politics"},
 {"bettable":true,"full_slug":"/politics/us/2028/11/07/12-00/2028-presidential-election/2028/11/07/12-00/2028-presidential-election-winner","hidden":false,"id":"44136686","name":"2028 Presidential Election Winner","state":"upcoming","type":"politics"},
 {"bettable":true,"full_slug":"/politics/europe/france/2027/05/13/00-01/emmanuel-macron-resignation","hidden":false,"id":"44183092","name":"Emmanuel Macron Resignation","state":"upcoming","type":"politics"},
 {"bettable":false,"full_slug":"/politics/uk","hidden":false,"id":"121012","name":"UK","state":"upcoming","type":"generic"}
],"pagination":{"next_page":null}}`);
const MARKETS = JSON.parse(`{"markets":[{"description":"Who will be the Republican candidate for the 2028 US presidential election?","event_id":"44766118","hidden":false,"id":"120236078","name":"Republican Presidential Nominee","state":"open"}]}`);
const CONTRACTS = JSON.parse(`{"contracts":[
 {"hidden":false,"id":"338145577","market_id":"120236078","name":"JD Vance","state_or_outcome":"open"},
 {"hidden":false,"id":"338145578","market_id":"120236078","name":"Marco Rubio","state_or_outcome":"open"},
 {"hidden":false,"id":"338145584","market_id":"120236078","name":"Donald Trump Jr.","state_or_outcome":"open"},
 {"hidden":false,"id":"338145599","market_id":"120236078","name":"Mike Braun","state_or_outcome":"open"}
]}`);
const QUOTES = JSON.parse(`{
 "338145577":{"bids":[{"price":2439,"quantity":6029915},{"price":2381,"quantity":2591761}],"offers":[{"price":2857,"quantity":395842},{"price":2899,"quantity":398183}]},
 "338145578":{"bids":[{"price":2174,"quantity":939326}],"offers":[{"price":2439,"quantity":9744685}]},
 "338145584":{"bids":[{"price":200,"quantity":100000}],"offers":[{"price":263,"quantity":8110530}]},
 "338145599":{"bids":[],"offers":[{"price":20,"quantity":1250000}]}
}`);

const multiQ: OutsideQuestion = {
  venue: "Kalshi",
  title: "Who will win the 2028 Republican presidential nomination?",
  category: "Politics",
  closesAt: "2028-08-31T00:00:00Z",
  rules: "",
  outcomes: [{ label: "JD Vance", price: 0.4 }, { label: "Marco Rubio", price: 0.25 }, { label: "Donald Trump", price: 0.02 }],
};

test("parseEvents keeps bettable events only", () => {
  assert.deepEqual(parseEvents(EVENTS).map((e) => e.id), ["44766118", "44766117", "44136686", "44183092"]);
  assert.deepEqual(parseEvents({ nope: 1 }), []);
});

test("a question with named outcomes finds its event and pairs the choices", () => {
  const events = eventCandidates(multiQ, parseEvents(EVENTS));
  assert.deepEqual(events.map((e) => e.id), ["44766118"]);
  const market = pickMarket(multiQ, events[0], parseMarkets(MARKETS));
  assert.ok(market);
  const hits = matchContracts(multiQ, events[0], market, parseContracts(CONTRACTS));
  // "Donald Trump" must not be paired with "Donald Trump Jr.".
  assert.deepEqual(hits.map((h) => [h.outcome, h.contract.name]), [["JD Vance", "JD Vance"], ["Marco Rubio", "Marco Rubio"]]);
});

test("a yes/no question about one candidate pairs with that choice", () => {
  const q: OutsideQuestion = {
    ...multiQ,
    title: "Will JD Vance be the 2028 Republican presidential nominee?",
    outcomes: [{ label: "Yes", price: 0.4 }, { label: "No", price: 0.6 }],
  };
  const [event] = eventCandidates(q, parseEvents(EVENTS));
  assert.equal(event.id, "44766118");
  const [market] = parseMarkets(MARKETS);
  const hits = matchContracts(q, event, market, parseContracts(CONTRACTS));
  assert.deepEqual(hits.map((h) => [h.outcome, h.contract.name]), [["Yes", "JD Vance"]]);
});

test("other parties, offices and years must NOT match", () => {
  const events = parseEvents(EVENTS);
  for (const title of [
    "Who will win the 2028 Democratic vice presidential nomination?",
    "Who will win the 2032 Republican presidential nomination?",
    "Who will win the 2028 Republican Senate primary in Texas?",
  ]) {
    assert.deepEqual(eventCandidates({ ...multiQ, title }, events), [], title);
  }
  assert.equal(isPolitics({ ...multiQ, category: "Sports", title: "Who will win the Super Bowl?" }), false);
  assert.equal(isPolitics(multiQ), true);
});

test("quotes are basis points of a percent; the chance is the middle of bid and offer", () => {
  const quotes = parseQuotes(QUOTES);
  assert.equal(midChance(quotes.get("338145577")), 0.2648);
  assert.equal(midChance(quotes.get("338145599")), null); // no bid
  assert.equal(midChance({ bid: 1000, offer: 3000 }), null); // too wide
});

test("toRead says real money, the gap and the settlement caveat", () => {
  const [event] = parseEvents(EVENTS);
  const [market] = parseMarkets(MARKETS);
  const [contract] = parseContracts(CONTRACTS);
  const read = toRead(multiQ, event, market, { outcome: "JD Vance", contract }, 0.2648, Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(read.chanceFor, "JD Vance");
  assert.match(read.url, /^https:\/\/smarkets\.com\/event\/44766118\/politics\//);
  assert.match(read.detail, /real money/);
  assert.match(read.detail, /14 points lower/);
  assert.match(read.detail, /settlement rules can differ/);
  assert.ok(read.method);
});

// Audit 2026-12-02: a one-outcome match-up question ("Mamdani vs. Cuomo" priced for "Mamdani") is not a yes/no
// question, so a "Yes" choice elsewhere is never read as its chance.
test("audit: a one-side match-up question is not read through a Yes choice", () => {
  const side: OutsideQuestion = { ...multiQ, title: "Mamdani vs. Cuomo", outcomes: [{ label: "Mamdani", price: 0.8 }] };
  assert.equal(yesLabel(side), null);
  // Kalshi's "at" form is a match-up too (verifier, 2026-12-02).
  assert.equal(yesLabel({ ...side, title: "Detroit at Atlanta", outcomes: [{ label: "Detroit", price: 0.55 }] }), null);
  const event ={ id: "1", name: "Mamdani vs. Cuomo", fullSlug: "" };
  const market = { id: "2", name: "Mamdani vs. Cuomo", description: "Mamdani vs. Cuomo" };
  assert.deepEqual(matchContracts(side, event, market, [{ id: "y", name: "Yes" }, { id: "n", name: "No" }]), []);
  assert.deepEqual(matchContracts(side, event, market, [{ id: "a", name: "Zohran Mamdani" }, { id: "b", name: "Andrew Cuomo" }]).map((h) => [h.outcome, h.contract.name]), [["Mamdani", "Zohran Mamdani"]]);
});
