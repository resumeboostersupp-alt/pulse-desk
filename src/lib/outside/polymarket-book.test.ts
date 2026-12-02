import { test } from "node:test";
import assert from "node:assert/strict";
import { bookDepth, buildBookRead, sameClose, fmtCents, fmtUsd, matchQuestion, parseBook, searchQuery, shapeEvent, weightText, type PolyMatch } from "./polymarket-book.ts";
import readPolymarketBook from "./polymarket-book.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from gamma-api.polymarket.com/public-search?q=Fed Decision in December (2026-12-01): the open event and an
// old closed one with a title that differs only in case.
const FED_SEARCH = String.raw`{"events": [{"id": "770450", "title": "Fed Decision in December?", "slug": "fed-decision-in-december-20260729232808632", "endDate": "2026-12-10T04:59:00Z", "closed": false, "negRisk": true, "openInterest": 12922434.957705, "volume24hr": 6350032.562251999, "markets": [{"id": "3215005", "question": "Will the Fed decrease interest rates by 50+ bps after the December 2026 meeting?", "groupItemTitle": "50+ bps decrease", "conditionId": "0xb9aee520bf51ac5f00b5c43e54ef9245bc9fcdef866ce8a33025f9a441cc651d", "clobTokenIds": "[\"17640596861394454242836532536014033416733783473450136742726948856144855149507\", \"104236736263775307891497202874191911203963566711959725788584750440530976742193\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": false, "active": true, "bestBid": 0.001, "bestAsk": 0.002, "lastTradePrice": 0.001, "volume24hr": 541382.84}, {"id": "3215006", "question": "Will the Fed decrease interest rates by 25 bps after the December 2026 meeting?", "groupItemTitle": "25 bps decrease", "conditionId": "0xf17ad24eb4ad57926495b114149c765b9b95bc286eadc91cbbfa901ceb10d0b8", "clobTokenIds": "[\"77367448845023382525249480243608609306658725883285195065573683809293972009019\", \"23677896678650147625251750117853328843601853501710889530409633595389256242910\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": false, "active": true, "bestBid": 0.001, "bestAsk": 0.002, "lastTradePrice": 0.001, "volume24hr": 690289.1749999998}, {"id": "3215007", "question": "Will there be no change in Fed interest rates after the December 2026 meeting?", "groupItemTitle": "No change", "conditionId": "0x723822eb2b143cee54c0bd7c1efba322b21f0051984c266df8879c394f1011c0", "clobTokenIds": "[\"42865728742506860386768556888821101266630139112044622335353850919229585308601\", \"8077351031134730167836761678618167504307708651130165095377248922919635337796\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": false, "active": true, "bestBid": 0.015, "bestAsk": 0.016, "lastTradePrice": 0.015, "volume24hr": 1652348.4122579994}, {"id": "3215008", "question": "Will the Fed increase interest rates by 25 bps after the December 2026 meeting?", "groupItemTitle": "25 bps increase", "endDate": "2026-12-09T23:59:00Z", "conditionId": "0x8a4196617dcb703e49d9bb36d3847bf6a75fd364dbd19f8d408ac944bf1a03d8", "clobTokenIds": "[\"111662129652828266889360374468657435151479595863413519836161861837506140152890\", \"94483965432909797688470702512207472940215538148754820061518518664128018848687\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": false, "active": true, "bestBid": 0.939, "bestAsk": 0.94, "lastTradePrice": 0.941, "volume24hr": 1750545.9935839998}, {"id": "3215009", "question": "Will the Fed increase interest rates by 50+ bps after the December 2026 meeting?", "groupItemTitle": "50+ bps increase", "conditionId": "0xa5f8a44504de30fa36fff2406b2b27b3d15476ed50448e4fc3ead4861d8a5e3e", "clobTokenIds": "[\"35090254409399344650860070211816464534198960801264823587796928404808383727584\", \"17037715451587457598270390992151934195448806241696976473961259598235638233970\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": false, "active": true, "bestBid": 0.043, "bestAsk": 0.044, "lastTradePrice": 0.044, "volume24hr": 1715466.1414100004}]}, {"id": "35090", "title": "Fed decision in December?", "slug": "fed-decision-in-december", "closed": true, "negRisk": true, "openInterest": 0, "volume24hr": null, "markets": [{"id": "570360", "question": "Fed decreases interest rates by 50+ bps after December 2025 meeting?", "groupItemTitle": "50+ bps decrease", "conditionId": "0x6903b766f5fda3d5b02f4472a6b4154419e78b7fd126c0b29ce17bb8e20b20cc", "clobTokenIds": "[\"74018646712472971445258547247048869505144598783748525202442089895996249694683\", \"21489772516410038586556744342392982044189999368638682594741395650226594484811\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": true, "active": true, "bestAsk": 0.001, "lastTradePrice": 1}, {"id": "570361", "question": "Fed decreases interest rates by 25 bps after December 2025 meeting?", "groupItemTitle": "25 bps decrease", "conditionId": "0xcb111226a8271fed0c71bb5ec1bd67b2a4fd72f1eb08466e2180b9efa99d3f32", "clobTokenIds": "[\"87769991026114894163580777793845523168226980076553814689875238288185044414090\", \"13411284055273560855537595688801764123705139415061660246624128667183605973730\"]", "outcomes": "[\"Yes\", \"No\"]", "closed": true, "active": true, "bestBid": 0.999, "bestAsk": 1, "lastTradePrice": 1}]}]}`;
// Trimmed from public-search?q=Pacers vs. Cavaliers&events_status=active: the moneyline, a spread and a total.
const GAME_SEARCH = String.raw`{"events": [{"id": "1407266", "title": "Pacers vs. Cavaliers", "slug": "nba-ind-cle-2026-12-01", "endDate": "2026-12-02T00:00:00Z", "closed": false, "negRisk": false, "openInterest": 2430466.456020001, "volume24hr": 3755690.211410001, "markets": [{"id": "7110966", "question": "Pacers vs. Cavaliers", "conditionId": "0xf01d6e0f5405a63c2d36c84fa7605e0e480dcd4fb6fd23a110c42ab7317bbc8c", "clobTokenIds": "[\"81887972939459993189013739504637038314995425228452548428329304235556097901656\", \"21472324680996687106635949634123701910660870286849302024658715047879733772245\"]", "outcomes": "[\"Pacers\", \"Cavaliers\"]", "closed": false, "active": true, "bestBid": 0.49, "bestAsk": 0.5, "lastTradePrice": 0.47, "volume24hr": 2064550.8643990005}, {"id": "7480885", "question": "Spread: Cavaliers (-5.5)", "groupItemTitle": "Spread -5.5", "conditionId": "0xcaae71e79b2dc611319ee9afce2f20a98c87c7cd50445326ebef87c03fb2867b", "clobTokenIds": "[\"46006477429275481312217257228426147852062287062531354263212474862183948481474\", \"35857225221066623798915475153281528233115454279246111991547996356878751169543\"]", "outcomes": "[\"Cavaliers\", \"Pacers\"]", "closed": false, "active": true, "bestBid": 0.3, "bestAsk": 0.32, "lastTradePrice": 0.38, "volume24hr": 11695.550263999998}, {"id": "7480890", "question": "Pacers vs. Cavaliers: O/U 232.5", "groupItemTitle": "O/U 232.5", "conditionId": "0x6dac0a77c5b2b1957b447bd0a81147d9101f9317c064fbfd3c7bb1c76f42268e", "clobTokenIds": "[\"40797172339281576158311877996986848476776951328942937172474642502328002580727\", \"40353470772445311406201926651342970314885394713603118133220492209292104813652\"]", "outcomes": "[\"Over\", \"Under\"]", "closed": false, "active": true, "bestBid": 0.85, "bestAsk": 0.89, "lastTradePrice": 0.55, "volume24hr": 409.278542}]}]}`;
// Trimmed from POST clob.polymarket.com/books for the Pacers token (2026-12-01).
const BOOK = String.raw`{"market": "0xf01d6e0f5405a63c2d36c84fa7605e0e480dcd4fb6fd23a110c42ab7317bbc8c", "asset_id": "81887972939459993189013739504637038314995425228452548428329304235556097901656", "timestamp": "1796175867002", "bids": [{"price": "0.41", "size": "2325.7"}, {"price": "0.42", "size": "16399.08"}, {"price": "0.43", "size": "2934.6"}, {"price": "0.44", "size": "61832.2"}, {"price": "0.45", "size": "13068.6"}, {"price": "0.46", "size": "13026.9"}, {"price": "0.47", "size": "12123.32"}, {"price": "0.48", "size": "3404.31"}], "asks": [{"price": "0.56", "size": "1724"}, {"price": "0.55", "size": "2903.9"}, {"price": "0.54", "size": "10102.9"}, {"price": "0.53", "size": "16985.2"}, {"price": "0.52", "size": "18816"}, {"price": "0.51", "size": "75779"}, {"price": "0.5", "size": "164283.67"}, {"price": "0.49", "size": "1800"}], "tick_size": "0.01"}`;

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "polymarket", title: "Fed Decision in December?", category: "Economy", closesAt: "2026-12-09T23:59:00Z", rules: "",
  outcomes: [{ label: "25 bps increase", price: 0.94 }, { label: "50+ bps increase", price: 0.04 }, { label: "No change", price: 0.015 }], ...over,
});
const GAME_CLOSE = "2026-12-02T00:00:00Z";
const fed = JSON.parse(FED_SEARCH);
const game = JSON.parse(GAME_SEARCH);

test("markets are titled and labelled the way the site lists them", () => {
  const shaped = shapeEvent(game.events[0]);
  assert.ok(shaped);
  const [ml, spread, total] = shaped.markets;
  assert.equal(ml.ownTitle, "Pacers vs. Cavaliers");
  assert.equal(ml.label, "Pacers");
  assert.equal(ml.sideName, "Pacers");
  assert.equal(spread.ownTitle, "Pacers vs. Cavaliers: Spread -5.5");
  assert.equal(spread.label, "Cavaliers");
  assert.equal(total.ownTitle, "Pacers vs. Cavaliers: O/U 232.5");
  assert.equal(total.label, "Over");
  const f = shapeEvent(fed.events[0]);
  assert.ok(f);
  assert.equal(f.markets[3].fieldTitle, "Fed Decision in December?");
  assert.equal(f.markets[3].label, "25 bps increase");
  assert.equal(f.markets[3].ownTitle, "Fed Decision in December?: 25 bps increase");
  assert.equal(f.info.negRisk, true);
  assert.equal(shapeEvent({ id: 1 }), null);
  assert.equal(shapeEvent(null), null);
});

test("a one-winner field matches only on the exact title and labels", () => {
  const m = matchQuestion(q({}), fed);
  assert.ok(m);
  assert.equal(m.market.marketId, "3215008");
  assert.equal(m.market.tokenId.slice(0, 8), "11166212");
  assert.equal(m.event.slug, "fed-decision-in-december-20260729232808632");
  // The old closed event differs only in case: it is not matched, and the open one is not matched to its title.
  assert.equal(matchQuestion(q({ title: "Fed decision in December?" }), fed), null);
  // A label the event does not have.
  assert.equal(matchQuestion(q({ outcomes: [{ label: "25 bps increase", price: 0.9 }, { label: "75 bps cut", price: 0.01 }] }), fed), null);
  // The same question on Kalshi is never read here.
  assert.equal(matchQuestion(q({ venue: "kalshi" }), fed), null);
  // The market as its own question.
  assert.equal(matchQuestion(q({ title: "Fed Decision in December?: 25 bps increase", outcomes: [{ label: "25 bps increase", price: 0.94 }] }), fed)?.market.marketId, "3215008");
});

test("titles that must not match", () => {
  const single = (title: string, label: string) => q({ closesAt: GAME_CLOSE, title, outcomes: [{ label, price: 0.5 }] });
  assert.equal(matchQuestion(single("Pacers vs. Cavaliers", "Cavaliers"), game), null);
  assert.equal(matchQuestion(single("Cavaliers vs. Pacers", "Pacers"), game), null);
  assert.equal(matchQuestion(single("Pacers vs. Cavaliers: Spread -4.5", "Cavaliers"), game), null);
  assert.equal(matchQuestion(single("Pacers vs. Cavaliers: O/U 232.5", "Under"), game), null);
  assert.equal(matchQuestion(single("Will the Pacers beat the Cavaliers?", "Yes"), game), null);
  assert.equal(matchQuestion(single("Fed Decision in December?", "No change"), game), null);
  assert.equal(matchQuestion(single("Pacers vs. Cavaliers", "Pacers"), { nope: 1 }), null);
  // These do match.
  assert.equal(matchQuestion(single("Pacers vs. Cavaliers", "Pacers"), game)?.market.marketId, "7110966");
  assert.equal(matchQuestion(single("Pacers vs. Cavaliers: Spread -5.5", "Cavaliers"), game)?.market.marketId, "7480885");
});

test("the closing time must agree: a rematch or next period with the same title is not this question", () => {
  const single = (closesAt: string | null) => q({ closesAt, title: "Pacers vs. Cavaliers", outcomes: [{ label: "Pacers", price: 0.5 }] });
  assert.equal(matchQuestion(single(GAME_CLOSE), game)?.market.marketId, "7110966");
  // The same title closing two days later (the next meeting of the two teams).
  assert.equal(matchQuestion(single("2026-12-04T00:00:00Z"), game), null);
  // The Fed field closing a month off (January's meeting under a reused title).
  assert.equal(matchQuestion(q({ closesAt: "2027-01-27T19:00:00Z" }), fed), null);
  // No closing time on the question: the title and labels decide alone.
  assert.ok(matchQuestion(single(null), game));
  assert.equal(sameClose("2026-12-02T06:00:00Z", Date.parse(GAME_CLOSE)), true);
  assert.equal(sameClose("2026-12-02T13:00:00Z", Date.parse(GAME_CLOSE)), false);
  assert.equal(sameClose("2026-12-02T00:00:00Z", null), false);
  assert.equal(sameClose("garbage", Date.parse(GAME_CLOSE)), false);
});

test("the same market found twice is no match", () => {
  const twice = { events: [game.events[0], { ...game.events[0], id: "999" }] };
  assert.equal(matchQuestion(q({ closesAt: GAME_CLOSE, title: "Pacers vs. Cavaliers", outcomes: [{ label: "Pacers", price: 0.5 }] }), twice), null);
});

test("search words are the title without its question mark", () => {
  assert.equal(searchQuery(q({})), "Fed Decision in December");
  assert.equal(searchQuery(q({ title: "  Pacers   vs. Cavaliers " })), "Pacers vs. Cavaliers");
});

test("the book's arithmetic", () => {
  const book = parseBook(JSON.parse(BOOK));
  assert.ok(book);
  assert.equal(book.bids[0].price, 0.48);
  assert.equal(book.asks[0].price, 0.49);
  assert.equal(book.time, 1796175867002);
  const d = bookDepth(book);
  assert.ok(d);
  assert.ok(Math.abs(d.mid - 0.485) < 1e-9);
  assert.ok(Math.abs(d.gap - 0.01) < 1e-9);
  // Bids at 47 and 48 cents are within 2 cents of 48.5; offers at 49 and 50.
  assert.ok(Math.abs(d.bidNear - (0.48 * 3404.31 + 0.47 * 12123.32)) < 0.01);
  assert.ok(Math.abs(d.askNear - (0.49 * 1800 + 0.5 * 164283.67)) < 0.01);
  // Up 5 points to 53.5: every offer from 49 to 53 cents. Down to 43.5: every bid from 48 down to 44.
  assert.ok(Math.abs((d.up ?? 0) - 140457.6) < 1);
  assert.ok(Math.abs((d.down ?? 0) - 46411.44) < 1);
  assert.equal(d.upEmpty, false);
  assert.equal(d.downEmpty, false);
  assert.equal(parseBook({ bids: "x" }), null);
  assert.equal(parseBook([]), null);
  // A crossed or one-sided book says nothing.
  assert.equal(bookDepth({ bids: [{ price: 0.6, size: 10 }], asks: [{ price: 0.5, size: 10 }], time: null, tokenId: "" }), null);
  assert.equal(bookDepth({ bids: [], asks: [{ price: 0.5, size: 10 }], time: null, tokenId: "" }), null);
});

test("near the edge a move past 100 is not counted, and a side that runs out is said so", () => {
  const d = bookDepth({ bids: [{ price: 0.97, size: 1000 }, { price: 0.9, size: 100 }], asks: [{ price: 0.98, size: 500 }], time: null, tokenId: "" });
  assert.ok(d);
  assert.equal(d.up, null);
  assert.ok(Math.abs((d.down ?? 0) - 970) < 1e-6);
  assert.equal(d.downEmpty, false);
  const thin = bookDepth({ bids: [{ price: 0.5, size: 100 }], asks: [{ price: 0.51, size: 100 }], time: null, tokenId: "" });
  assert.equal(thin?.upEmpty, true);
  assert.equal(thin?.downEmpty, true);
});

test("plain-words formatting", () => {
  assert.equal(fmtUsd(874.4), "$874");
  assert.equal(fmtUsd(5612), "$5,600");
  assert.equal(fmtUsd(46411), "$46,000");
  assert.equal(fmtUsd(1_234_567), "$1.2 million");
  assert.equal(fmtUsd(12_900_000), "$13 million");
  assert.equal(fmtCents(0.31), "31 cents");
  assert.equal(fmtCents(0.01), "1 cent");
  assert.equal(fmtCents(0.004), "0.4 cents");
  assert.equal(fmtCents(0.939, true), "93.9 cents");
  assert.equal(fmtCents(0.94, true), "94.0 cents");
  assert.match(weightText(900), /thinly backed/);
  assert.match(weightText(2_000_000), /Millions/);
});

test("the read is context only, names the side, and links the event page", () => {
  const match = matchQuestion(q({ closesAt: GAME_CLOSE, title: "Pacers vs. Cavaliers", outcomes: [{ label: "Pacers", price: 0.485 }] }), game) as PolyMatch;
  const book = parseBook(JSON.parse(BOOK));
  assert.ok(book);
  const read = buildBookRead({ question: q({ closesAt: GAME_CLOSE, title: "Pacers vs. Cavaliers", outcomes: [{ label: "Pacers", price: 0.485 }] }), match, book, now: 1796175900000 });
  assert.ok(read);
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.equal(read.id, "polymarket-book");
  assert.equal(read.url, "https://polymarket.com/event/nba-ind-cle-2026-12-01");
  assert.equal(read.value, "about $46,000 would move it 5 points");
  assert.match(read.detail, /Pacers sit 1 cent apart \(48 cents to 49 cents\)/);
  assert.match(read.detail, /snapshot/);
  // A book for some other token is refused.
  assert.equal(buildBookRead({ question: q({}), match, book: { ...book, tokenId: "123" }, now: 1796175900000 }), null);
});

test("the reader does nothing for another venue and never throws", async () => {
  assert.deepEqual(await readPolymarketBook(q({ venue: "kalshi" }), Date.now()), []);
  assert.deepEqual(await readPolymarketBook({} as OutsideQuestion, Date.now()), []);
});
