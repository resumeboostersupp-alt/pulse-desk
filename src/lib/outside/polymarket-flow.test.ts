import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFlowRead, dayTrades, holderSide, parseHolders, parseTrades, tradeFloor, tradeText, HOLDER_LIMIT } from "./polymarket-flow.ts";
import readPolymarketFlow from "./polymarket-flow.ts";
import { matchQuestion, type PolyMatch } from "./polymarket-book.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from gamma-api.polymarket.com/public-search?q=Fed Decision in December (2026-12-01).
const FED_SEARCH = String.raw`{"events": [{"id": "770450", "title": "Fed Decision in December?", "slug": "fed-decision-in-december-20260729232808632", "endDate": "2026-12-10T04:59:00Z", "closed": false, "negRisk": true, "openInterest": 12922434.957705, "volume24hr": 6350032.562251999, "markets": [{"id": "3215005", "question": "Will the Fed decrease interest rates by 50+ bps after the December 2026 meeting?", "groupItemTitle": "50+ bps decrease", "conditionId": "0xb9aee520bf51ac5f00b5c43e54ef9245bc9fcdef866ce8a33025f9a441cc651d", "clobTokenIds": "[\"17640596861394454242836532536014033416733783473450136742726948856144855149507\", \"104236736263775307891497202874191911203963566711959725788584750440530976742193\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": false, "active": true, "bestBid": 0.001, "bestAsk": 0.002, "lastTradePrice": 0.001, "volume24hr": 541382.84}, {"id": "3215006", "question": "Will the Fed decrease interest rates by 25 bps after the December 2026 meeting?", "groupItemTitle": "25 bps decrease", "conditionId": "0xf17ad24eb4ad57926495b114149c765b9b95bc286eadc91cbbfa901ceb10d0b8", "clobTokenIds": "[\"77367448845023382525249480243608609306658725883285195065573683809293972009019\", \"23677896678650147625251750117853328843601853501710889530409633595389256242910\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": false, "active": true, "bestBid": 0.001, "bestAsk": 0.002, "lastTradePrice": 0.001, "volume24hr": 690289.1749999998}, {"id": "3215007", "question": "Will there be no change in Fed interest rates after the December 2026 meeting?", "groupItemTitle": "No change", "conditionId": "0x723822eb2b143cee54c0bd7c1efba322b21f0051984c266df8879c394f1011c0", "clobTokenIds": "[\"42865728742506860386768556888821101266630139112044622335353850919229585308601\", \"8077351031134730167836761678618167504307708651130165095377248922919635337796\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": false, "active": true, "bestBid": 0.015, "bestAsk": 0.016, "lastTradePrice": 0.015, "volume24hr": 1652348.4122579994}, {"id": "3215008", "question": "Will the Fed increase interest rates by 25 bps after the December 2026 meeting?", "groupItemTitle": "25 bps increase", "endDate": "2026-12-09T23:59:00Z", "conditionId": "0x8a4196617dcb703e49d9bb36d3847bf6a75fd364dbd19f8d408ac944bf1a03d8", "clobTokenIds": "[\"111662129652828266889360374468657435151479595863413519836161861837506140152890\", \"94483965432909797688470702512207472940215538148754820061518518664128018848687\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": false, "active": true, "bestBid": 0.939, "bestAsk": 0.94, "lastTradePrice": 0.941, "volume24hr": 1750545.9935839998}, {"id": "3215009", "question": "Will the Fed increase interest rates by 50+ bps after the December 2026 meeting?", "groupItemTitle": "50+ bps increase", "conditionId": "0xa5f8a44504de30fa36fff2406b2b27b3d15476ed50448e4fc3ead4861d8a5e3e", "clobTokenIds": "[\"35090254409399344650860070211816464534198960801264823587796928404808383727584\", \"17037715451587457598270390992151934195448806241696976473961259598235638233970\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": false, "active": true, "bestBid": 0.043, "bestAsk": 0.044, "lastTradePrice": 0.044, "volume24hr": 1715466.1414100004}]}, {"id": "35090", "title": "Fed decision in December?", "slug": "fed-decision-in-december", "closed": true, "negRisk": true, "openInterest": 0, "volume24hr": null, "markets": [{"id": "570360", "question": "Fed decreases interest rates by 50+ bps after December 2025 meeting?", "groupItemTitle": "50+ bps decrease", "conditionId": "0x6903b766f5fda3d5b02f4472a6b4154419e78b7fd126c0b29ce17bb8e20b20cc", "clobTokenIds": "[\"74018646712472971445258547247048869505144598783748525202442089895996249694683\", \"21489772516410038586556744342392982044189999368638682594741395650226594484811\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": true, "active": true, "bestAsk": 0.001, "lastTradePrice": 1}, {"id": "570361", "question": "Fed decreases interest rates by 25 bps after December 2025 meeting?", "groupItemTitle": "25 bps decrease", "conditionId": "0xcb111226a8271fed0c71bb5ec1bd67b2a4fd72f1eb08466e2180b9efa99d3f32", "clobTokenIds": "[\"87769991026114894163580777793845523168226980076553814689875238288185044414090\", \"13411284055273560855537595688801764123705139415061660246624128667183605973730\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": true, "active": true, "bestBid": 0.999, "bestAsk": 1, "lastTradePrice": 1}]}]}`;
// Trimmed from data-api.polymarket.com/v2/holders?condition=<25 bps increase>&limit=1000: three holders per side.
const HOLDERS = String.raw`{"data": [{"token_id": "111662129652828266889360374468657435151479595863413519836161861837506140152890", "holders": [{"proxy_wallet": "0x07046535ff9a910d7343a2c319a3e62234621858", "token_id": "111662129652828266889360374468657435151479595863413519836161861837506140152890", "amount": 505158.94, "outcome_index": 0, "name": "HH168"}, {"proxy_wallet": "0x71ca04d689bc38c5e4dcda8a4d743f279c5a3501", "token_id": "111662129652828266889360374468657435151479595863413519836161861837506140152890", "amount": 435006.588592, "outcome_index": 0, "name": "Ronaldo2100"}, {"proxy_wallet": "0xe639e41094bbeae18f3e6d1790c17299183f082a", "token_id": "111662129652828266889360374468657435151479595863413519836161861837506140152890", "amount": 357264.837801, "outcome_index": 0, "name": "0xe639e41094bbeae18g3e6d1790c17299183f082a"}]}, {"token_id": "94483965432909797688470702512207472940215538148754820061518518664128018848687", "holders": [{"proxy_wallet": "0xa5ef39c3d3e10d0b270233af41cac69796b12966", "token_id": "94483965432909797688470702512207472940215538148754820061518518664128018848687", "amount": 6788261.337317, "outcome_index": 1, "name": "rw0ajdugzw"}, {"proxy_wallet": "0xcb016f2b417f98c88fc91fffe7e69d4a6b1c7dfb", "token_id": "94483965432909797688470702512207472940215538148754820061518518664128018848687", "amount": 202428.0, "outcome_index": 1, "name": "0x7e1f9c90800E42806e242ABC5fcf26B571c79C27-1775842903107"}, {"proxy_wallet": "0xa49becb692927d455924583b5e3e5788246f4c40", "token_id": "94483965432909797688470702512207472940215538148754820061518518664128018848687", "amount": 141486.01, "outcome_index": 1, "name": "sleepy-panda"}]}], "pagination": {"limit": 1000, "offset": 0, "has_more": true}}`;
// Trimmed from data-api.polymarket.com/v2/trades?condition=<25 bps increase>&filter_type=CASH&filter_amount=500.
const TRADES = String.raw`{"data": [{"proxy_wallet": "0x0dd60a6ddeea6f93659789cac7af6a9d12835f62", "side": "BUY", "token_id": "111662129652828266889360374468657435151479595863413519836161861837506140152890", "condition_id": "0x8a4196617dcb703e49d9bb36d3847bf6a75fd364dbd19f8d408ac944bf1a03d8", "size": 1608.46, "price": 0.9409781655, "timestamp": 1796175628, "outcome": "Yes", "outcome_index": 0}, {"proxy_wallet": "0x58b3380f71bd6c706dd398a5e60bde55fa3a653c", "side": "BUY", "token_id": "94483965432909797688470702512207472940215538148754820061518518664128018848687", "condition_id": "0x8a4196617dcb703e49d9bb36d3847bf6a75fd364dbd19f8d408ac944bf1a03d8", "size": 23172.71, "price": 0.0598408775, "timestamp": 1796174815, "outcome": "No", "outcome_index": 1}, {"proxy_wallet": "0xcb8deb73fbdd20b366d51c91e6e2c80365368d08", "side": "SELL", "token_id": "111662129652828266889360374468657435151479595863413519836161861837506140152890", "condition_id": "0x8a4196617dcb703e49d9bb36d3847bf6a75fd364dbd19f8d408ac944bf1a03d8", "size": 1000.0, "price": 0.941, "timestamp": 1796174771, "outcome": "Yes", "outcome_index": 0}, {"proxy_wallet": "0xa66790e2b0075e73c3781ddaf1d0b875a3aaceb3", "side": "BUY", "token_id": "111662129652828266889360374468657435151479595863413519836161861837506140152890", "condition_id": "0x8a4196617dcb703e49d9bb36d3847bf6a75fd364dbd19f8d408ac944bf1a03d8", "size": 3460.65, "price": 0.944, "timestamp": 1796170729, "outcome": "Yes", "outcome_index": 0}], "pagination": {"limit": 1000, "offset": 0, "has_more": true, "next_cursor": null}}`;

const NOW = 1796176000000; // 2026-12-01, a few minutes after the newest trade.
const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "polymarket", title: "Fed Decision in December?", category: "Economy", closesAt: "2026-12-09T23:59:00Z", rules: "",
  outcomes: [{ label: "25 bps increase", price: 0.94 }, { label: "50+ bps increase", price: 0.04 }], ...over,
});
const match = matchQuestion(q({}), JSON.parse(FED_SEARCH)) as PolyMatch;
const YES = "111662129652828266889360374468657435151479595863413519836161861837506140152890";
const NO = "94483965432909797688470702512207472940215538148754820061518518664128018848687";

test("holders parse by token, largest first", () => {
  const g = parseHolders(JSON.parse(HOLDERS));
  assert.deepEqual(g.get(YES), [505158.94, 435006.588592, 357264.837801]);
  assert.equal(g.get(NO)?.[0], 6788261.337317);
  assert.equal(parseHolders({ error: "x" }).size, 0);
});

test("the ten largest holders' share, and when it is only an upper bound", () => {
  const g = new Map([["a", [50, 30, 20]], ["b", [60, 40]]]);
  assert.deepEqual(holderSide(g, "a", "b", false), { top10: 100, total: 100, basis: "exact", holders: 3 });
  const many = Array.from({ length: 20 }, () => 10);
  const cut = new Map([["a", many], ["b", [150, 100]]]);
  // A cut-off list in an ordinary market takes its total from the other side's complete list.
  assert.deepEqual(holderSide(cut, "a", "b", false, 20), { top10: 100, total: 250, basis: "paired", holders: 20 });
  // Not in a linked multi-outcome market, where the sides need not be equal: then it is an upper bound.
  assert.equal(holderSide(cut, "a", "b", true, 20)?.basis, "partial");
  // Nor when the other side's total is smaller than what was already listed.
  assert.equal(holderSide(new Map([["a", many], ["b", [100]]]), "a", "b", false, 20)?.basis, "partial");
  assert.equal(holderSide(g, "zzz", "b", false), null);
  assert.equal(HOLDER_LIMIT, 1000);
});

test("trades parse into dollars, and the day's largest are found", () => {
  const { trades, hasMore } = parseTrades(JSON.parse(TRADES));
  assert.equal(trades.length, 4);
  assert.equal(hasMore, true);
  assert.equal(trades[1].outcome, "No");
  assert.ok(Math.abs(trades[1].usd - 23172.71 * 0.0598408775) < 1e-6);
  const day = dayTrades(trades, hasMore, NOW);
  assert.equal(day.largest[0].outcome, "Yes");
  assert.ok(Math.abs(day.largest[0].usd - 3460.65 * 0.944) < 1e-6);
  // Four trades reaching back less than two hours, with more available: the day is not covered.
  assert.equal(day.coversDay, false);
  assert.ok(day.hoursSeen > 1 && day.hoursSeen < 2);
  // Trades older than a day are not the day's.
  assert.equal(dayTrades(trades, false, NOW + 2 * 86400000).largest.length, 0);
  assert.equal(parseTrades({ data: [{ side: "HOLD", size: 1, price: 0.5, timestamp: 1, outcome: "Yes" }] }).trades.length, 0);
});

test("the cash floor scales with the day's volume", () => {
  assert.equal(tradeFloor(null), 50);
  assert.equal(tradeFloor(10000), 50);
  assert.equal(tradeFloor(1_750_000), 3500);
});

test("trade wording", () => {
  assert.equal(tradeText({ side: "BUY", outcome: "No", shares: 274193.5, price: 0.31, usd: 85000, time: 0 }), "bought $85,000 of No at 31 cents");
  assert.equal(tradeText({ side: "SELL", outcome: "Yes", shares: 1000, price: 0.941, usd: 941, time: 0 }, { Yes: `"Yes" on 25 bps increase` }), `sold $941 of "Yes" on 25 bps increase at 94.1 cents`);
});

test("the read: plain statements, no chance, and the untested-following caveat", () => {
  assert.ok(match);
  const read = buildFlowRead({ question: q({}), match, holders: parseHolders(JSON.parse(HOLDERS)), trades: parseTrades(JSON.parse(TRADES)), floor: 500, now: NOW });
  assert.ok(read);
  assert.equal(read.id, "polymarket-flow");
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.match(read.detail, /has not tested whether following large traders pays/);
  // Five open outcomes: the event's open interest is said to be the event's.
  assert.match(read.detail, /only for the whole event: about \$13 million across the 5 outcomes filed under it\./);
  assert.match(read.detail, /ten largest holders own 100% of the "Yes" on 25 bps increase shares \(3 holders in all\)/);
  assert.match(read.detail, /The largest single trade in the last hour \(the newest 1,000 trades of \$500 or more reach back only that far\) bought \$3,300 of "Yes" on 25 bps increase at 94.4 cents/);
  assert.equal(read.url, "https://polymarket.com/event/fed-decision-in-december-20260729232808632");
  // Nothing fetched: nothing to say.
  assert.equal(buildFlowRead({ question: q({}), match: { ...match, market: { ...match.market, volume24hr: null } }, holders: null, trades: null, floor: 50, now: NOW }), null);
});

test("open interest is called the question's own only when the event holds no other market, open or closed", () => {
  const one = { ...match, event: { ...match.event, openMarkets: 1, allMarkets: 1 } };
  const own = buildFlowRead({ question: q({ outcomes: [{ label: "25 bps increase", price: 0.94 }] }), match: one, holders: null, trades: null, floor: 500, now: NOW });
  assert.match(own?.detail ?? "", /About \$13 million is riding on this question/);
  // One market still open but three closed beside it: their unpaid shares sit in the event's figure.
  const withClosed = { ...match, event: { ...match.event, openMarkets: 1, allMarkets: 4 } };
  const read = buildFlowRead({ question: q({ outcomes: [{ label: "25 bps increase", price: 0.94 }] }), match: withClosed, holders: null, trades: null, floor: 500, now: NOW });
  assert.doesNotMatch(read?.detail ?? "", /riding on this question/);
  assert.match(read?.detail ?? "", /traded on this question\. .*across the 4 questions filed under it, 3 of them already closed\./);
});

test("titles that must not match never reach the data API", () => {
  const search = JSON.parse(FED_SEARCH);
  assert.equal(matchQuestion(q({ title: "Fed Decision in January?" }), search), null);
  assert.equal(matchQuestion(q({ title: "Will the Fed raise rates in December?", outcomes: [{ label: "Yes", price: 0.9 }] }), search), null);
  assert.equal(matchQuestion(q({ outcomes: [{ label: "25 bps hike", price: 0.9 }] }), search), null);
});

test("the reader does nothing for another venue and never throws", async () => {
  assert.deepEqual(await readPolymarketFlow(q({ venue: "kalshi" }), NOW), []);
  assert.deepEqual(await readPolymarketFlow(null as unknown as OutsideQuestion, NOW), []);
});
